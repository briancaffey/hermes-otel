"""OpenTelemetry tracer for Hermes plugin.

Provides a singleton tracer manager that fans out spans/metrics to one or more
collector backends (Phoenix, Langfuse, SigNoz, Jaeger, Tempo, LGTM, Uptrace,
OpenObserve, Parseable, or any other OTLP-compatible collector via the ``otlp`` type).
When multiple backends are configured the SDK's TracerProvider holds one
``BatchSpanProcessor`` per backend — each processor owns its own background
worker thread, so no single slow collector can block the agent's hot path or
delay export to the others. A shared ``MeterProvider`` similarly fans metrics
out via one ``PeriodicExportingMetricReader`` per backend that supports them.

This module owns :class:`HermesOTelPlugin` (init / shutdown, span start / end,
``record_metric``, ``emit_event``, the session facade) and the singleton. The
plugin holds three objects and delegates nothing (#506):

- ``pipeline`` — the :class:`.pipeline.Pipeline` ``build_pipeline`` wired
  (providers, processors, readers, meter, instruments, logger provider),
  ``None`` until ``init()`` succeeds; ``is_enabled`` is its presence;
- ``host_metrics`` — the :class:`.host_bridge.HostMetrics` sampler wiring,
  when ``config.host_metrics`` is on;
- ``flusher`` — the :class:`.flush.Flusher` behind the turn-end flush.

:mod:`.instruments` holds the metric table, Views and temporality;
:mod:`.pipeline` the providers, processor classes and Resource.
"""

from __future__ import annotations

import atexit
import contextlib
import functools
import os
import sys
import threading
import time
import types
from contextvars import ContextVar
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from . import backends as _backends
from . import span_names as SN
from .backend_config import BackendConfig
from .backend_specs import ENV_PRIORITY
from .backends import _ResolvedBackend
from .debug_utils import (
    close_debug_log,
    debug_log,
    install_sdk_log_forwarding,
    logger,
    remove_sdk_log_forwarding,
)
from .flush import Flusher
from .hermes_home import resolve_hermes_home, resolve_profile_name
from .host_bridge import HostMetrics
from .instruments import (
    _CAPPED_LABELS,
    _INSTRUMENTS,
    COMPAT_SESSION_LABEL,
)
from .local_store import warn_old_store_files
from .pipeline import _OTEL_AVAILABLE, Pipeline, build_pipeline
from .plugin_config import SHORT_FINGERPRINT_CHARS, HermesOtelConfig, load_config
from .semconv import SESSION_ROLLUP_PREFIXES, turn_describing_attributes
from .session_state import PerSession, SessionState
from .severity import severity_number
from .span_tracker import (
    SpanTracker,
    logical_key,
    session_scope_key,
    superseded_attributes,
    sweep_attributes,
    turn_key,
)

try:
    from opentelemetry.trace import (
        INVALID_SPAN,
        INVALID_SPAN_CONTEXT,
        NonRecordingSpan,
        SpanKind,
        Status,
        StatusCode,
        set_span_in_context,
    )
except ImportError:  # pragma: no cover — plugin is unusable without OTel
    # If OTel itself is missing we short-circuit via is_enabled=False before
    # ever returning this; the None is just to keep module-level references valid.
    INVALID_SPAN = None  # type: ignore[assignment]


# The ``span_kind`` label of ``hermes.span.swept.count`` keeps its 1.x values
# (#728): the logical call stands where the ``llm.*`` span stood, and an
# auxiliary call's spans count as ``aux`` as the 1.x span did.
_SWEPT_LABELS = {"logical": "llm", "auxlogical": "aux", "auxsession": "aux"}


def _swept_label(key: str) -> str:
    prefix = key.split(":", 1)[0]
    return _SWEPT_LABELS.get(prefix, prefix)


class HermesOTelPlugin:
    """OpenTelemetry tracer manager for the Hermes plugin.

    Holds the :class:`Pipeline` that owns its ``TracerProvider`` /
    ``MeterProvider`` / ``LoggerProvider`` (installed as the OTel globals the
    first time: the SDK allows setting each global exactly once per process).
    ``init()`` is idempotent by configuration fingerprint (#484): a second
    call with the same effective config keeps the live pipeline, one with a
    different config flushes and shuts the previous pipeline down first, so a
    plugin reload or a reconfigure never leaves orphaned exporter threads
    behind nor loses buffered spans. All hooks share this instance via the
    module-level ``get_tracer()``.
    """

    _instance: Optional["HermesOTelPlugin"] = None

    # OpenInference semantic convention values — Phoenix recognizes these
    _KIND_MAP = {
        "tool": "TOOL",
        "llm": "LLM",
        "general": "GENERAL",
        SN.AGENT_KIND: "AGENT",
        "chain": "CHAIN",
    }
    # Traceloop's ``TraceloopSpanKindValues`` (openllmetry's
    # opentelemetry-semantic-conventions-ai): lowercase ``workflow`` / ``task``
    # / ``agent`` / ``tool`` / ``unknown``. It has no LLM kind — model spans are
    # recognised by their ``gen_ai.*`` attributes — so ``llm`` and ``general``
    # both map to ``task`` (#382).
    _TRACELOOP_KIND_MAP = {
        "tool": "tool",
        "llm": "task",
        "general": "task",
        SN.AGENT_KIND: SN.AGENT_KIND,
        "chain": "workflow",
    }

    def __init__(self, config: Optional[HermesOtelConfig] = None):
        # Span registry: active spans, the per-session parent stacks, the
        # skill / approval / sub-agent records and the turn registry the
        # orphan sweep reads.
        self.spans = SpanTracker()
        # Per-session aggregators for hook callbacks (token totals, I/O,
        # turn summary). Owned here so tests that
        # re-create the tracer singleton automatically get a fresh set.
        self.sessions = SessionState()
        # The export pipeline (providers, processors, readers, meter,
        # instruments, logger provider): None until init() succeeds.
        self.pipeline: Optional[Pipeline] = None
        # Host metrics sampler (CPU / GPU) wiring, when config.host_metrics is
        # on: started after the pipeline is up, stopped at shutdown.
        self.host_metrics: Optional[HostMetrics] = None
        # The background turn-end flush's worker and pending flag.
        self.flusher = Flusher()
        # Config, and the fingerprint of the config the live pipeline was
        # built from (``HermesOtelConfig.fingerprint``; None without one).
        self.config: HermesOtelConfig = config if config is not None else load_config()
        self.config_fingerprint: Optional[str] = None
        # Pipelines whose providers are shut down but whose shared local-store
        # release failed. Keep them reachable so a later shutdown/atexit call
        # can retry without treating a dead pipeline as active.
        self._pending_local_store_releases: List[Pipeline] = []
        # The home and profile this instance serves. Captured here, while the
        # profile's scope is active (Hermes imports the plugin once per
        # profile, inside that profile's home override), so a multiplexed
        # gateway stamps every profile's spans and metrics with its own name
        # and background threads (which do not inherit the override) never
        # need to resolve it again (#70).
        self.hermes_home: Path = resolve_hermes_home()
        self._label_values: Dict[str, set] = {}
        self._label_cap_logged: set = set()
        self.profile_name: str = resolve_profile_name()
        # Guards against double-registering the atexit flush handler when
        # init() is called multiple times (e.g. in tests / plugin reload).
        self._atexit_registered: bool = False
        # The plugin's source as this instance was built from it, and the
        # timer that ends a deferred unload (``release``).
        self.code_signature: str = _code_signature()
        self._release_timer: Optional[threading.Timer] = None

    # ── Initialization entry point ───────────────────────────────────────

    def init(self, endpoint: str = None) -> bool:
        """Build the pipeline for the configured backends, then start the
        host-metrics sampler if enabled.

        Idempotent by fingerprint (#484): when a pipeline is already up
        (plugin reload, reconfigure, tests) and ``config`` (plus the explicit
        ``endpoint``) fingerprints the same as the one it was built from, the
        call is a no-op that returns ``is_enabled``; a different fingerprint
        flushes and shuts the old pipeline down (``shutdown()``: open spans
        ended, every processor flushed) and builds the new one, logging both
        short fingerprints. Exporter threads and log handlers never stack up,
        and an unchanged reload never loses a buffered span to a rebuild.
        """
        fingerprint = self.config.fingerprint(endpoint=endpoint)
        if self.pipeline is not None:
            short = fingerprint[:SHORT_FINGERPRINT_CHARS]
            if fingerprint == self.config_fingerprint:
                debug_log(f"init: config unchanged ({short}); keeping the live pipeline")
                return self.is_enabled
            previous = (self.config_fingerprint or "")[:SHORT_FINGERPRINT_CHARS] or "?"
            logger.info(
                f"[hermes-otel] config changed ({previous} → {short}): flushing and "
                "rebuilding the pipeline"
            )
            self.shutdown()
        self._label_values = {}
        self._label_cap_logged = set()
        self.hermes_home = resolve_hermes_home()
        self.profile_name = resolve_profile_name()
        # Debug mode also captures what the SDK's exporters log (#167).
        install_sdk_log_forwarding()
        if self.config.enabled:
            warn_old_store_files(self.hermes_home, self.config.local_store_path)
        try:
            backends = self._writers_or_none(self._resolve_backends(endpoint))
            pipeline = (
                None
                if backends is None
                else build_pipeline(
                    self.config,
                    backends,
                    self.profile_name,
                    tracker=self.spans,
                    context_resolver=self.active_span_for_logs,
                )
            )
        except Exception as e:
            # A process that is already exiting (``hermes chat -q`` failing
            # before its first hook) cannot start the SDK's worker threads:
            # nothing would be recorded anyway, so say so in the debug log only.
            if sys.is_finalizing() or "interpreter shutdown" in str(e):
                debug_log(f"init: skipped, the interpreter is shutting down ({e})")
                return False
            # The plugin fails open: a bug in pipeline init disables telemetry
            # for this process, with its traceback in the log, and Hermes keeps
            # running. Configuration errors are reported (and return False)
            # before this point; only unexpected exceptions land here.
            logger.error("[hermes-otel] ✗ pipeline init failed", exc_info=True)
            return False
        if pipeline is None:
            return False
        self.pipeline = pipeline
        self.config_fingerprint = fingerprint
        # A launcher that parents the session span (kanban's TRACEPARENT,
        # HERMES_OTEL_TRACEPARENT) fixes its trace id: ids reserved for log
        # correlation could not be used, so none are (#736).
        self.spans.reservations = not (
            os.environ.get("HERMES_KANBAN_TASK", "").strip()
            or (self.config.remote_parent and os.environ.get("HERMES_OTEL_TRACEPARENT", "").strip())
        )
        self._register_atexit_flush()
        if self.config.host_metrics:
            self.host_metrics = HostMetrics(
                self.config,
                meter=pipeline.meter,
                local_store_active=pipeline.local_store_active,
                local_store=pipeline.local_store,
            )
            self.host_metrics.start()
        return True

    def shutdown(self) -> None:
        """Flush and tear the pipeline down. Idempotent; never raises.

        Ends any still-open spans, force-flushes every processor, stops the
        host-metrics sampler, shuts the pipeline down (its worker threads
        exit, the log handler is detached and the logger level it lowered
        restored), drops all per-session state and forgets the pipeline.
        ``init()`` may be called again afterwards. Registered with ``atexit``
        on first init.
        """
        # End whatever is still open first so it reaches the exporters, then
        # flush, then stop the workers.
        self._unpark()
        debug_log(f"shutdown: begin (flush pending={self.flusher.pending.is_set()})")
        pipeline = self.pipeline
        with contextlib.suppress(Exception):
            # trace_scope: session: a session span left open between turns
            # ends with the process, and says so (#735).
            for sid in self.spans.idle_scopes(-1.0):
                self.end_session_scope(sid, "process_exit")
        with contextlib.suppress(Exception):
            self.spans.end_all(attributes=sweep_attributes("shutdown"))
        with contextlib.suppress(Exception):
            self.flusher.wait(timeout_s=2.0)
            if pipeline is not None:
                pipeline.force_flush()
        self.flusher.shutdown()
        if self.host_metrics is not None:
            self.host_metrics.stop()
            self.host_metrics = None
        # Retry earlier failed releases only after the current pipeline has
        # shut down: a pipeline built after a failed release shares that store
        # (the registry kept it), so closing it first would refuse the final
        # records this pipeline's providers emit while they drain.
        pending_releases, self._pending_local_store_releases = (
            self._pending_local_store_releases,
            [],
        )
        if pipeline is not None:
            if not pipeline.shutdown(self.config.log_attach_logger):
                self._pending_local_store_releases.append(pipeline)
        for pending in pending_releases:
            if not pending.release_local_store():
                self._pending_local_store_releases.append(pending)
        self.spans.end_all()
        self.spans.clear_turns()
        self.sessions.clear()
        self.pipeline = None
        self.config_fingerprint = None
        remove_sdk_log_forwarding()
        close_debug_log()

    # ── Unload (plugin reload) ───────────────────────────────────────────

    def release(self) -> None:
        """The plugin's unload callback. Never raises.

        Hermes unloads every plugin and registers it again whenever any plugin
        is installed, enabled or updated in the process (a forced discovery),
        and it imports the package afresh for the new registration. With
        nothing open this is ``shutdown()``: the pipeline is flushed and the
        local store released, as an uninstall needs. With spans open (a turn
        is running) the tracer is parked instead, pipeline and spans intact,
        for the registration that follows to take over
        (:func:`tracer_for_home`): shutting down here would end the turn's
        spans mid-flight and lose its tokens, time to first chunk and status.
        A parked tracer nobody claims within :data:`RELOAD_GRACE_S` (the
        plugin was disabled or removed) shuts down then.
        """
        try:
            open_spans = self.spans.active_count() if self.pipeline is not None else 0
            if open_spans:
                key = _home_key(self.hermes_home)
                timer = threading.Timer(RELOAD_GRACE_S, self._release_expired)
                timer.daemon = True
                with _parked_lock():
                    previous, self._release_timer = self._release_timer, timer
                    _parked()[key] = self
                if previous is not None:
                    previous.cancel()
                timer.start()
                debug_log(
                    f"unload: {open_spans} span(s) open; parked for a reload "
                    f"(shutdown in {RELOAD_GRACE_S:.0f} s if none follows)"
                )
                return
        except Exception as e:
            debug_log(f"unload: could not park ({e!r}); shutting down")
        self.shutdown()

    def _release_expired(self) -> None:
        """The grace period ran out with the tracer still parked: shut down."""
        with _parked_lock():
            if _parked().get(_home_key(self.hermes_home)) is not self:
                return  # claimed by a reload, or already shut down
        debug_log("unload: no reload followed; shutting down")
        self.shutdown()

    def _unpark(self) -> bool:
        """Leave the parked table and stop the grace timer; True when parked."""
        with _parked_lock():
            timer, self._release_timer = self._release_timer, None
            table = _parked()
            keys = [k for k, parked in table.items() if parked is self]
            for key in keys:
                del table[key]
        if timer is not None:
            timer.cancel()
        return bool(keys)

    def same_build_as_now(self) -> bool:
        """True when the plugin's source and the home's configuration are what
        this tracer's pipeline was built from: a reload has nothing new to load."""
        try:
            return (
                self.pipeline is not None
                and self.code_signature == _code_signature()
                and self.config_fingerprint == load_config().fingerprint()
            )
        except Exception:
            return False

    def _resolve_backends(self, endpoint: str = None) -> Optional[List[_ResolvedBackend]]:
        """The backends to build the pipeline for, or ``None`` when there is
        nothing to do (OTel missing, disabled, no valid backend and no local store).

        Resolution order:
          1. ``config.backends`` non-empty → every valid entry (fan-out); with
             none valid, local-store-only like step 3.
          2. Explicit ``endpoint`` arg → single Phoenix backend.
          3. Legacy env-var detection (single backend, first match wins, in
             the order of ``backend_specs.ENV_PRIORITY``); with none set and
             the local store on, ``[]`` (local-store-only).
        """
        if not _OTEL_AVAILABLE:
            logger.error("[hermes-otel] ✗ OpenTelemetry packages not available")
            return None

        if not self.config.enabled:
            logger.info("[hermes-otel] Disabled via config (enabled=false)")
            return None

        # 1. Multi-backend fan-out from yaml config.
        if self.config.backends:
            backends: List[_ResolvedBackend] = []
            for bc in self.config.backends:
                try:
                    rb = _backends.resolve(bc, self.config.mode)
                except Exception as e:
                    logger.warning(f"[hermes-otel] ✗ backend {bc.type!r} skipped: {e}")
                    continue
                if rb is not None:
                    backends.append(rb)
                    if bc.traces is False and rb.is_off():
                        logger.warning(
                            f"[hermes-otel] ⚠ {rb.display_name}: traces: false turns this backend "
                            "off in 2.0 (in 1.x it could still be read). To read it without "
                            "exporting to it, set mode: read_only "
                            "(see /guides/migrating-to-2#modes-and-false)"
                        )
            if not backends:
                logger.warning("[hermes-otel] ✗ config.backends had no valid entries")
                # Same as an empty config (#610): the local store keeps the
                # dashboard working, so one bad entry does not hide the turn.
                return self._local_store_only_or_none()
            return backends

        # 2. Explicit endpoint arg → single Phoenix backend.
        if endpoint:
            return [
                _backends.resolve(
                    BackendConfig(type="phoenix", endpoint=endpoint), self.config.mode
                )
            ]

        # 3. Legacy env-var detection (single backend).
        return self._backends_from_env()

    def _backends_from_env(self) -> Optional[List[_ResolvedBackend]]:
        """First-match-wins single-backend resolution from environment variables.

        Delegates to :mod:`backends` for resolution and hands the fully
        resolved backend on intact, so env-configured backends keep their
        logs support, per-signal headers and resource attributes exactly
        like ``backends:`` entries do (#90).
        """
        rb = _backends.resolve_from_env(self.config.mode)
        if rb is None:
            # Vendor SDK credentials that used to select a backend on their own
            # are ignored without an OTEL_* opt-in (#255); say so, once, so the
            # switch to local-store-only mode is not silent (#259).
            for hint in _backends.env_opt_in_hints():
                logger.info("[hermes-otel] %s", hint)
            live = self._local_store_only_or_none()
            if live is None:
                types = ", ".join(ENV_PRIORITY)
                logger.warning(
                    "[hermes-otel] ✗ No backend configured (set OTEL_<TYPE>_ENDPOINT and the "
                    f"type's credentials for one of: {types}; or define 'backends:' in "
                    "hermes_otel.yaml)"
                )
            return live
        return [rb]

    def _writers_or_none(
        self, backends: Optional[List[_ResolvedBackend]]
    ) -> Optional[List[_ResolvedBackend]]:
        """The backends the pipeline exports to, or ``None`` when nothing at all
        is written (2.0 modes): every backend ``read_only`` or off and the local
        store not written. Then no pipeline is built and no hook registers, so
        a read-only install (NeMo Relay writes, the Dashboard reads) costs the
        agent nothing; the readers open the destinations on their own."""
        if backends is None:
            return None
        writers = [b for b in backends if b.writes_anything()]
        for b in backends:
            if not b.writes_anything():
                state = (
                    "off, neither exported to nor read"
                    if b.is_off()
                    else "read_only, nothing exported to it"
                )
                logger.info(f"[hermes-otel] {b.display_name}: {state}")
        if writers or self.config.local_store_writes():
            return writers
        logger.info(
            "[hermes-otel] nothing to write (every destination is read_only or off): no export "
            "pipeline and no hooks; the Dashboard, the Desktop page and otel.py still read"
        )
        return None

    def _local_store_only_or_none(self) -> Optional[List[_ResolvedBackend]]:
        """``[]`` (a local-store-only pipeline) when the local store is on, else ``None``.

        With no usable external backend the in-process local store still gives
        a working dashboard, so the plugin stays enabled and its hooks register.
        """
        if not self.config.local_store_writes():
            return None
        logger.info(
            "[hermes-otel] No OTLP backend configured — running in "
            "local-store-only mode (in-process dashboard store)."
        )
        return []

    # ── Events ───────────────────────────────────────────────────────────

    def emit_event(
        self,
        name: str,
        body: str,
        attributes: Dict[str, Any],
        *,
        severity: str = "INFO",
        session_id: Optional[str] = None,
        span: Any = None,
    ) -> bool:
        """Emit one structured event (#267) on the plugin's own log scope.

        No-op unless ``logs.events.enabled`` is on and a log pipeline exists.
        The record carries the trace context of *span* (default: the session's
        innermost open span) so the enricher attributes it as ``context``,
        plus the session attributes; it is then redacted like any record.
        Never raises.
        """
        provider = self.pipeline.logger_provider if self.pipeline is not None else None
        if not self.config.log_events or provider is None:
            return False
        try:
            from . import log_events as _ev

            attrs = _ev.strip_none(attributes)
            # The OTLP ``event_name`` field is dropped by some backends
            # (OpenObserve keeps no column for it), so the name travels as an
            # attribute too; the adapters read either (#268).
            attrs.setdefault("event.name", name)
            if session_id:
                attrs.setdefault("hermes.session_id", str(session_id))
                attrs.setdefault("gen_ai.conversation.id", str(session_id))
                if span is None:
                    span = self.spans.correlation_span(str(session_id))
            context = set_span_in_context(span) if span is not None else None
            otel_logger = provider.get_logger(_ev.SCOPE_NAME, self.plugin_version)
            from opentelemetry._logs import LogRecord, SeverityNumber

            # ``Logger.emit(record)`` is the form every supported SDK has; the
            # keyword form (``emit(event_name=..., body=...)``) is newer than
            # the 1.35 floor. ``LogRecord(event_name=...)`` exists since 1.35.
            now = time.time_ns()
            record = LogRecord(
                timestamp=now,
                observed_timestamp=now,
                context=context,
                severity_text=severity,
                severity_number=SeverityNumber(severity_number(severity, 9)),
                body=body,
                attributes=attrs,
                event_name=name,
            )
            otel_logger.emit(record)
            return True
        except Exception as exc:  # telemetry must never raise into the agent
            debug_log(f"event {name} not emitted: {type(exc).__name__}: {exc}")
            return False

    @property
    def plugin_version(self) -> Optional[str]:
        """The plugin's own version (``plugin.yaml``), for the events scope."""
        cached = getattr(self, "_plugin_version_cache", None)
        if cached is not None:
            return cached or None
        try:
            import re as _re

            text = (Path(__file__).resolve().parent / "plugin.yaml").read_text(encoding="utf-8")
            m = _re.search(r"^version:\s*[\"']?([^\"'\n]+)", text, _re.M)
            self._plugin_version_cache = m.group(1).strip() if m else ""
        except Exception:
            self._plugin_version_cache = ""
        return self._plugin_version_cache or None

    def active_span_for_logs(self) -> Optional[Tuple[str, Any]]:
        """``(session_id, span)`` a log record written now should be correlated with.

        The innermost open span of the single session with a turn in flight
        (its root when nothing is nested), else ``None``: with several sessions
        active a line is left unattributed rather than attributed wrongly, the
        policy the local store's handler already follows (#186).
        """
        try:
            found = self.spans.single_active_session()
        except Exception:
            return None
        if not found:
            return None
        session_id, root = found
        span = self.spans.get_current_parent(str(session_id)) or root
        return str(session_id), span

    # ── Metrics ──────────────────────────────────────────────────────────

    def _bound_labels(self, attributes: Dict[str, Any]) -> Dict[str, Any]:
        """Fold an open-ended label's values past ``metrics_label_limit`` into ``other``."""
        limit = int(getattr(self.config, "metrics_label_limit", 100) or 0)
        if limit <= 0:
            return attributes
        seen = self._label_values
        for key in _CAPPED_LABELS.intersection(attributes):
            value = str(attributes[key])
            known = seen.setdefault(key, set())
            if value in known:
                continue
            if len(known) < limit:
                known.add(value)
            else:
                attributes[key] = "other"
                if key not in self._label_cap_logged:
                    self._label_cap_logged.add(key)
                    debug_log(
                        f"metric label {key!r} reached metrics_label_limit={limit}; "
                        "further values fold into 'other'"
                    )
        return attributes

    def record_metric(self, name: str, value: float, attributes: dict = None):
        """Record one point for the hook-side key ``name`` (see ``_INSTRUMENTS``).

        One pipeline: the spec decides whether the point is recorded at all
        (``InstrumentSpec.recorded``: the GenAI gate and the compat family,
        applied here once rather than at every call site), the labels are
        built and capped, the local store gets the point under the OTLP name
        (so the dashboard and the backends agree, with no MeterProvider at
        all on the zero-config path), and the spec applies the value to the
        instrument when it is exported (``exported``: the exclusive compat
        mode keeps a replaced ``hermes.*`` instrument out of the OTLP export
        while the local store still sees it). Compat points never reach the
        local store. A key missing from the table is dropped with a debug line.
        """
        spec = _INSTRUMENTS.get(name)
        if spec is None:
            debug_log(f"record_metric: unknown metric key {name!r} dropped")
            return
        pipeline = self.pipeline
        if pipeline is None or not spec.recorded(self.config):
            return
        # ``profile`` is a bounded label (one value per plugin instance), so
        # a backend can split every series by agent (#70), and the config's
        # ``common_attributes`` are constant per process too (#480); the
        # hook's own labels win over both. A session id is Claude Code's
        # standard metric attribute and nobody else's: it survives only on a
        # compat instrument, and only when the user opted in.
        attributes = {
            "profile": self.profile_name,
            **(self.config.common_attributes or {}),
            **(attributes or {}),
        }
        session_label = attributes.pop(COMPAT_SESSION_LABEL, None)
        if spec.compat and session_label and self.config.metric_name_compat_session_id:
            attributes[COMPAT_SESSION_LABEL] = str(session_label)
        attributes = self._bound_labels(attributes)
        if pipeline.local_store_active and not spec.compat and not spec.legacy:
            with contextlib.suppress(Exception):  # never break the hot path
                # This tracer's own store: a process can hold one per home (#720).
                store = pipeline.local_store
                if store is None:
                    from .local_store_registry import get_local_store

                    store = get_local_store()
                if store is not None:
                    store.add_metric(spec.name, value, attributes, time.time_ns())

        instrument = pipeline.instruments.get(name) if pipeline.meter else None
        if instrument is None or not spec.exported(name, self.config):
            return
        with contextlib.suppress(Exception):  # never break the hot path
            spec.apply(instrument, value, dict(attributes))

    # ── Spans ────────────────────────────────────────────────────────────

    def start_span(
        self,
        name: str,
        key: str,
        kind: str = "general",
        attributes: dict = None,
        session_id: Optional[str] = None,
        parent: Any = None,
        links: Optional[list] = None,
        sweep_with_turn: bool = True,
        family: Optional[str] = None,
        client: bool = False,
        start_time: Optional[int] = None,
    ):
        """Create and track a new span.

        A span whose family is in ``config.disable_spans`` (#479) is tracked
        as a ``NonRecordingSpan`` carrying its parent's context: the hooks
        set attributes on it and end it as usual (no-ops), it never reaches a
        processor, and a child opened under it parents to the nearest
        recording ancestor.

        Args:
            session_id: When provided, the span key is linked to this session
                        so the orphan sweep can finalize it if the session
                        goes quiet for root_span_ttl_ms, and the start counts
                        as activity for that session. ``session_id`` still
                        picks the parent to nest under.
            sweep_with_turn: ``False`` keeps the span out of the session's
                        turn sweep: a delegation span outlives the turn that
                        opened it and has its own TTL (#392).
            family: The span's ``disable_spans`` family when it is not the
                    one ``span_names.family`` gives for ``name`` (the
                    auxiliary call's spans, a sub-agent's session span).
            client: OTel span kind ``CLIENT`` (a provider request, #729);
                    every other span is ``INTERNAL``.
            start_time: When the operation began (epoch ns), for one learned
                    of only when it ended; now when ``None``.
            parent: Explicit parent span to nest under, overriding the
                    session-keyed parent stack. Used for sub-agent delegation,
                    where a child's root span must nest under the delegation
                    span opened in the *parent* session (a different stack).
            links: Optional list of ``opentelemetry.trace.Link`` objects to
                   attach at span creation (links can't be added later). Used
                   as the cross-process fallback for sub-agent correlation when
                   a live parent span isn't available to nest under.
        """
        pipeline = self.pipeline
        if pipeline is None:
            return INVALID_SPAN

        self._end_superseded(key)

        if session_id:
            # Activity for the sweep's idle TTL, whatever the span's family.
            self.spans.touch_session(session_id)
            if sweep_with_turn:
                self.spans.link_key(session_id, key)

        if not pipeline.tracer:
            return INVALID_SPAN

        try:
            attrs = dict(attributes or {})

            # Dual convention: OpenInference (Phoenix) and Traceloop (openllmetry,
            # opentelemetry-mcp) each get their own vocabulary (#382).
            attrs["openinference.span.kind"] = self._KIND_MAP.get(kind, "GENERAL")
            attrs["traceloop.span.kind"] = self._TRACELOOP_KIND_MAP.get(kind, "unknown")

            # Check for active parent — an explicit ``parent`` wins (sub-agent
            # delegation), otherwise prefer the session-keyed stack so nesting
            # survives hermes' cross-thread hook dispatch.
            effective_parent = (
                parent if parent is not None else self.spans.get_current_parent(session_id)
            )
            span_ctx = None
            if effective_parent is not None and hasattr(effective_parent, "get_span_context"):
                span_ctx = set_span_in_context(effective_parent)

            if (family or SN.family(name)) in self.config.disable_spans:
                span = NonRecordingSpan(
                    effective_parent.get_span_context()
                    if span_ctx is not None
                    else INVALID_SPAN_CONTEXT
                )
                debug_log(f"start_span: {name} (key={key}) not recorded: family disabled")
            else:
                span = pipeline.tracer.start_span(
                    name,
                    attributes=attrs,
                    context=span_ctx,
                    links=links,
                    kind=SpanKind.CLIENT if client else SpanKind.INTERNAL,
                    start_time=start_time,
                )
                debug_log(f"start_span: {name} (key={key}, kind={kind})")
            self.spans.start_span(key, span)
            return span
        except Exception as e:
            debug_log(f"Error starting span '{name}': {e}")
            return INVALID_SPAN

    def _end_superseded(self, key: str) -> None:
        """End the span still open under ``key`` before the key is reused (#701).

        Hermes retries some provider requests without a terminal hook for the
        attempt it gave up on (a recovery that runs before the error is
        classified, a truncated tool call), so ``pre_api_request`` fires again
        under the same key. The registry would drop the first span unended:
        never exported, yet still on the parent stack, so the retry and every
        later span of the turn would name a parent no backend received. It is
        ended here instead, marked ``hermes.span.ended_by=superseded`` with no
        status (the plugin was not told how the attempt went), and taken off
        the parent stacks so the new span nests where the old one did.
        """
        stale = self.spans.get_span(key)
        if stale is None:
            return
        self.spans.remove_parent(stale)
        self.end_span(key, attributes=superseded_attributes())
        debug_log(f"start_span: key={key} was still open; ended as superseded")

    def end_span(
        self,
        key: str,
        attributes: dict = None,
        status: str = None,
        error_message: str = None,
        end_time: Optional[int] = None,
    ):
        """End a tracked span by its key (at ``end_time`` epoch ns when given)."""
        try:
            # Just enqueue: the BatchSpanProcessor exports asynchronously;
            # on_session_end / atexit flush when data needs to be visible.
            self.spans.end_span(
                key,
                attributes=attributes,
                status=status,
                error_message=error_message,
                end_time=end_time,
            )
            self.spans.unlink_key(key)
            debug_log(f"end_span: key={key}")
        except Exception as e:
            debug_log(f"Error ending span (key={key}): {e}")

    # ── Turn registry (orphan sweep) ─────────────────────────────────────

    def register_turn(self, session_id: str, started_at: Optional[float] = None) -> None:
        """Record the start time of a session for TTL tracking (see ``SpanTracker``)."""
        self.spans.register_turn(session_id, started_at)

    def unregister_turn(self, session_id: str) -> None:
        """Remove a session from the turn registry (normal end)."""
        self.spans.unregister_turn(session_id)

    def sweep_expired_turns(self) -> list:
        """Finalize every open turn that has been idle for root_span_ttl_ms.

        Idle means no span started or ended for the session (or for a child
        it delegated to) in that time; how long the turn has been running does
        not matter. Returns the list of finalized session_ids (useful for
        tests).
        """
        expired = self.spans.expired_turns(self.config.root_span_ttl_ms / 1000.0)
        for sid in expired:
            self._finalize_orphan(sid)
        self.sweep_expired_delegations()
        # trace_scope: session: a swept turn leaves its session span open; the
        # span itself ends only after session_idle_timeout_ms without a turn.
        self.sweep_idle_sessions()
        return expired

    def sweep_expired_delegations(self) -> list:
        """Close delegation spans whose ``subagent_stop`` never arrived and
        whose child has been silent for ``subagent_span_ttl_ms``; returns
        their child session ids."""
        expired = self.spans.expired_delegations(self.config.subagent_span_ttl_ms / 1000.0)
        for child in expired:
            self.spans.pop_subagent(child)
            self.spans.end_delegation(child)
            self.sessions.pop_delegation(child)
            self.end_span(
                f"subagent:{child}", attributes={"hermes.subagent.swept": True}, status="ok"
            )
        return expired

    def close_failed_turn(self, session_id: str) -> bool:
        """Close a turn left open because every API attempt failed (#467).

        Hermes fires neither post_llm_call nor on_session_end on that path, so
        in a gateway the session's next message would otherwise land in the
        failed turn's trace. Called from pre_llm_call; returns True when a
        stale failed turn was closed (as failed, with its open children).
        """
        ps = self.sessions.peek(session_id)
        if ps is None or not ps.last_api_failed:
            return False
        if not self.spans.has_span(turn_key(session_id)):
            return False
        self._finalize_orphan(session_id, reason="turn_failed")
        self.unregister_turn(session_id)
        return True

    def migrate_session(self, old_id: str, new_id: str) -> bool:
        """Move a retired session's in-flight turn to its successor.

        Called from the ``post_compaction`` hook: Hermes commits a compaction
        by rotating the session id mid-turn and names both ids. Everything
        still in flight — the turn's root span, parent stacks, turn registry,
        aggregator, counters — is re-keyed to the successor instead of being
        left under the retired id for the TTL sweep to finalize as
        ``timed_out`` (with the successor's own spans orphaned, because the
        root that would have parented them vanished). The same root span
        closes the turn, as ``completed``, when the turn ends. Returns True
        when anything was moved.
        """
        moved = self.spans.migrate_session(old_id, new_id)
        moved = self.sessions.migrate(old_id, new_id) or moved
        if moved:
            debug_log(f"session {old_id} rotated to {new_id}; in-flight turn state migrated")
        return moved

    def end_leftover_children(self, session_id: str, reason: str) -> int:
        """End every child span still open under ``session_id`` and say why (#477).

        A tool whose ``post_tool_call`` never fired, a ``chat`` span cut by a
        stream abort or an approval that timed out used to stay open past
        the turn's end: never exported until shutdown, and exported with no
        trace of what happened. Each one is ended with status OK (a sweep is
        not an error of the operation) and ``hermes.span.ended_by=sweep`` +
        ``hermes.span.sweep_reason=<reason>``, and counted in
        ``hermes.span.swept.count``. Ends children before the root so the
        root still contains them. Returns how many were ended.
        """
        session_key = turn_key(session_id)
        step_key = logical_key(session_id)
        # An open model step whose requests all finished ends with the outcome
        # of its last attempt (#728); one cut mid-request is swept like the
        # request, after it, so it still contains it.
        ps = self.sessions.peek(session_id)
        if not (ps is not None and ps.chat_keys):
            self.end_logical_call(session_id)
        keys = sorted(self.spans.pop_session_keys(session_id), key=lambda k: k == step_key)
        swept = 0
        for key in keys:
            span = self.spans.get_span(key)
            if key == session_key or span is None:
                continue
            # A disabled family's span (#479) is ended too, so the registry
            # forgets it, but nothing was exported: it is not a swept span.
            recording = not hasattr(span, "is_recording") or span.is_recording()
            self.end_span(key, attributes=sweep_attributes(reason), status="ok")
            if not recording:
                continue
            self.record_metric("span_swept", 1, {"span_kind": _swept_label(key), "reason": reason})
            swept += 1
        if ps is not None:
            ps.chat_keys.clear()
        if swept:
            debug_log(f"swept {swept} leftover span(s) of session={session_id}: {reason}")
        return swept

    def end_skill_spans(
        self, session_id: str, result_status: str, end_time: Optional[int] = None
    ) -> None:
        """Close the ``hermes.skill <name>`` windows opened this turn (``skill_spans``).

        Called before the root is ended so they close as its children;
        overlapping skills each get their own close. Status is OK: a skill
        being active is never itself an error; the turn's outcome rides on
        ``hermes.skill.result_status``.
        """
        if not self.config.skill_spans:
            return
        for _name, key in self.spans.pop_skill_spans(session_id).items():
            self.end_span(
                key,
                attributes={"hermes.skill.result_status": result_status},
                status="ok",
                end_time=end_time,
            )

    def _finalize_orphan(self, session_id: str, reason: str = "ttl") -> None:
        """End any still-active spans for a timed-out session.

        Marks the session span (if present) with `hermes.turn.final_status=timed_out`
        and status OK (per PRD: timeouts must not inflate error rates).
        """
        # End the turn's children first (chat, tool, logical calls) so the
        # turn ends last and contains them in the hierarchy.
        session_key = turn_key(session_id)
        self.end_leftover_children(session_id, reason)

        if self.spans.has_span(session_key):
            # A turn the gateway stopped (agent_loop_stopped) whose end never
            # arrived is interrupted, not timed out (#396); one whose every
            # API attempt failed and whose end never came is failed (#467).
            ps = self.sessions.peek(session_id) or PerSession()
            attributes, status, error_message = (
                ({"hermes.turn.final_status": "interrupted"}, "ok", None)
                if ps.stop_reason
                else ps.api_failure_close("timed_out")
            )
            # Hermes reported no turn_exit_reason, so the plugin says how the
            # root was closed. The turn may only be quiet and resume later, so
            # the value does not claim that it ended.
            if attributes.get("hermes.turn.final_status") == "timed_out":
                attributes["hermes.turn.exit_reason"] = (
                    "turn_not_started" if self.sessions.is_early(session_id) else "swept_idle"
                )
            self.end_turn(
                session_id, attributes=attributes, status=status, error_message=error_message
            )
            if reason == "ttl":
                # The turn may only have been quiet (one operation longer than
                # the TTL): a span that still arrives for it reopens a root.
                self.spans.mark_swept(session_id, ps.model, ps.platform)
        # Drop the expired session's parent stack, skill spans, delegation
        # record and aggregator — the sweep is a safety net and later hooks
        # rebuild state. The ContextVar stack is deliberately untouched: it
        # belongs to whichever session runs in the *calling* context (#105).
        self.spans.drop_session(session_id)
        self.sessions.pop(session_id)
        self.sessions.clear_early(session_id)

    # ── The turn's scopes: session, turn, logical call (#728) ─────────────

    def start_session_scope(
        self,
        session_id: str,
        attributes: Dict[str, Any],
        *,
        parent: Any = None,
        links: Optional[list] = None,
    ):
        """Open the ``invoke_agent hermes.session`` span a turn nests under.

        One per turn: the trace stays one per turn, the session span its root
        (or the child of whatever the launcher named: a kanban claim, a remote
        parent). It is not on the parent stack (the turn is the stack's
        bottom) and not in the turn's sweep set: :meth:`end_turn` ends it, and
        is the only place that does.
        """
        if self.session_scoped:
            # trace_scope: session (#735): the session's span, still open from
            # an earlier turn, takes this turn too.
            open_scope = self.spans.get_span(session_scope_key(session_id))
            if open_scope is not None:
                self.spans.scope_busy(session_id)
                return open_scope
        reserved = self.spans.pop_reserved(session_id)
        gen = self.spans.id_generator
        use = (
            gen.use(reserved.trace_id, reserved.span_id)
            if reserved is not None and gen is not None and parent is None
            else contextlib.nullcontext()
        )
        with use:
            return self.start_span(
                name=SN.SESSION,
                key=session_scope_key(session_id),
                kind=SN.AGENT_KIND,
                attributes=attributes,
                session_id=session_id,
                parent=parent,
                links=links,
                sweep_with_turn=False,
            )

    #: Turn attributes the session span repeats: the usage and cost roll-up.
    _SESSION_ROLLUP_PREFIXES = SESSION_ROLLUP_PREFIXES

    def end_turn(
        self,
        session_id: str,
        attributes: Optional[dict] = None,
        status: Optional[str] = None,
        error_message: Optional[str] = None,
        end_time: Optional[int] = None,
    ) -> None:
        """End the session's ``hermes.turn`` span, then its session scope.

        Every path that closes a turn comes here (``on_session_end``, finalize
        and reset, the orphan sweep), so the session span always ends with its
        turn and with the turn's status, number and usage roll-up. A delegated child's
        session span belongs to the delegation (``subagent:<child id>``): it
        takes the roll-up and stays open until ``subagent_stop`` or the
        child's next turn.
        """
        attrs = dict(attributes or {})
        turn = self.spans.get_span(turn_key(session_id))
        number = attrs.get("hermes.turn.number")
        if number is None and turn is not None:
            number = (getattr(turn, "attributes", None) or {}).get("hermes.turn.number")
        self.end_span(
            turn_key(session_id),
            attributes=attrs,
            status=status,
            error_message=error_message,
            end_time=end_time,
        )
        rollup = {k: v for k, v in attrs.items() if k.startswith(self._SESSION_ROLLUP_PREFIXES)}
        if number is not None:
            rollup["hermes.turn.number"] = number
        scope = session_scope_key(session_id)
        if self.session_scoped and self.spans.has_span(scope):
            self._fold_turn_into_session(scope, rollup, status, error_message)
            self.spans.mark_scope_idle(session_id)
            return
        if self.spans.has_span(scope):
            # trace_scope: turn: the session span wraps exactly this turn, so it
            # can say what the turn was (model, provider, prompt, answer). A
            # backend's trace list, model filter and free-text search read the
            # root; without these the 2.0 root lists as "no model" there.
            rollup = {**turn_describing_attributes(turn), **rollup}
            self.end_span(
                scope,
                attributes=rollup,
                status=status or "ok",
                error_message=error_message,
                end_time=end_time,
            )
            return
        record = self.spans.get_subagent(session_id) or {}
        span = record.get("span")
        if span is not None and rollup:
            with contextlib.suppress(Exception):
                span.set_attributes(rollup)

    # ── trace_scope: session (#735) ──────────────────────────────────────

    @property
    def session_scoped(self) -> bool:
        """True with ``trace_scope: session``: the session span outlives its turns."""
        return getattr(self.config, "trace_scope", "turn") == "session"

    def _fold_turn_into_session(
        self, scope_key: str, rollup: Dict[str, Any], status: Optional[str], error: Optional[str]
    ) -> None:
        """Add an ended turn to the session span that stays open: numeric usage
        and cost sum across the turns, the rest is the latest turn's; the turn
        count goes up by one, and a failed turn marks the span ERROR (an
        explicit OK at the end never hides it, see :meth:`end_session_scope`)."""
        span = self.spans.get_span(scope_key)
        if span is None:
            return
        current = dict(getattr(span, "attributes", None) or {})
        folded: Dict[str, Any] = {}
        for key, value in rollup.items():
            prev = current.get(key)
            numeric = isinstance(value, (int, float)) and not isinstance(value, bool)
            if (
                numeric
                and key != "hermes.turn.number"
                and isinstance(prev, (int, float))
                and not isinstance(prev, bool)
            ):
                folded[key] = round(prev + value, 9) if isinstance(value, float) else prev + value
            else:
                folded[key] = value
        folded["hermes.session.turn_count"] = int(current.get("hermes.session.turn_count") or 0) + 1
        with contextlib.suppress(Exception):
            span.set_attributes(folded)
            if status == "error":
                span.set_status(Status(StatusCode.ERROR, error or ""))

    def end_session_scope(
        self, session_id: str, reason: str, *, end_time: Optional[int] = None
    ) -> bool:
        """End a session span ``trace_scope: session`` kept open, saying why
        (``finalize``, ``reset``, ``idle_timeout``). Its status is ERROR when a
        turn failed, else OK. Returns False when none was open."""
        key = session_scope_key(session_id)
        span = self.spans.get_span(key)
        self.spans.scope_busy(session_id)
        if span is None:
            return False
        failed = False
        with contextlib.suppress(Exception):
            failed = span.status.status_code == StatusCode.ERROR
        self.end_span(
            key,
            attributes={"hermes.session.end_reason": reason},
            status=None if failed else "ok",
            end_time=end_time,
        )
        return True

    def sweep_idle_sessions(self) -> list:
        """End the session spans (``trace_scope: session``) that have had no
        turn for ``session_idle_timeout_ms``; returns their session ids."""
        idle = self.spans.idle_scopes(self.config.session_idle_timeout_ms / 1000.0)
        for sid in idle:
            self.end_session_scope(sid, "idle_timeout")
        return idle

    def end_logical_call(
        self,
        session_id: Optional[str],
        failed: Optional[bool] = None,
        error_type: str = "",
        *,
        if_idle: bool = False,
    ) -> bool:
        """End the session's open ``hermes.logical_llm_call``, if any.

        Its status is its last attempt's: ERROR when that attempt failed (the
        retries gave up), else OK. ``failed`` overrides what the session's
        aggregator says (``on_session_end`` has already drained it). With
        ``if_idle`` the call stays open while one of its requests is in
        flight. Returns True when a call was ended.
        """
        if not session_id:
            return False
        key = logical_key(session_id)
        if not self.spans.has_span(key):
            return False
        ps = self.sessions.peek(session_id)
        if if_idle and ps is not None and ps.chat_keys:
            return False
        if ps is not None:
            ps.chat_keys.clear()
        if failed is None:
            failed = bool(ps is not None and ps.last_api_failed)
            error_type = error_type or (ps.last_error_type if ps is not None else "")
        self.end_span(
            key,
            status="error" if failed else "ok",
            error_message=(error_type or "model call failed") if failed else None,
        )
        return True

    # ── Lifecycle ────────────────────────────────────────────────────────

    def _register_atexit_flush(self) -> None:
        """Register a single atexit hook that flushes and shuts the pipeline down.

        Idempotent across multiple init() calls (plugin reload, tests). atexit
        runs LIFO, so this fires before the SDK's own per-processor hooks.
        """
        if self._atexit_registered:
            return
        atexit.register(self.shutdown)
        self._atexit_registered = True

    @property
    def is_enabled(self) -> bool:
        return self.pipeline is not None


# The tracer of the process's first, and usually only, Hermes home. The test
# helpers install theirs here (``hermes_otel.testing.install_singleton``).
_tracer = None
# One tracer per Hermes home (#720). A multiplexed gateway serves several
# profiles from one process. Loaded from each profile's plugin directory, this
# package is imported once per profile, so each copy has its own ``_tracer``.
# Loaded through the ``hermes_agent.plugins`` entry point it is imported once
# for the process and ``register()`` runs once per profile on the same module:
# without this table the first profile's tracer (its config, backends, live
# store and ``service.name``) would serve every profile.
_tracers: Dict[str, "HermesOTelPlugin"] = {}
_tracers_lock = threading.Lock()
# The tracer the running hook was registered for (``bind_tracer``). A hook
# fires on whatever thread Hermes dispatches it from, with or without the
# profile's home override, so the hook carries its tracer instead of looking
# the home up again.
_bound_tracer: ContextVar[Optional["HermesOTelPlugin"]] = ContextVar(
    "hermes_otel_bound_tracer", default=None
)


#: How long an unloaded tracer with open spans waits for its home to register
#: again before it shuts down. A reload registers within the same discovery
#: pass (0.3 s measured on Hermes 1.1.3); this only bounds a real unload.
RELOAD_GRACE_S = 30.0

# Tracers unloaded with spans open, by home (``HermesOTelPlugin.release``).
# Hermes drops this package from ``sys.modules`` and imports it again on a
# reload, so the table cannot be a global of this module: it lives in a module
# of its own that no plugin loader owns.
_PARKED_MODULE = "_hermes_otel_parked"


def _parked_state() -> dict:
    module = sys.modules.get(_PARKED_MODULE)
    if module is None:
        module = sys.modules.setdefault(_PARKED_MODULE, types.ModuleType(_PARKED_MODULE))
    return module.__dict__


def _parked() -> Dict[str, Any]:
    """home key -> the tracer parked for it (of any import of this package)."""
    return _parked_state().setdefault("tracers", {})


def _parked_lock() -> Any:
    return _parked_state().setdefault("lock", threading.RLock())


def _code_signature() -> str:
    """The plugin's source as it is on disk now: the package directory, how
    many modules it has and the newest one's mtime. Two tracers with the same
    signature run the same code, whichever import of the package made them."""
    root = Path(__file__).resolve().parent
    count = newest = 0
    try:
        for path in root.rglob("*.py"):
            count += 1
            newest = max(newest, path.stat().st_mtime_ns)
    except OSError:
        return f"{root}:?"
    return f"{root}:{count}:{newest}"


def _claim_parked(key: str) -> Optional[Any]:
    """The tracer parked for ``key`` if a reload can keep it, else ``None``.

    A parked tracer of another build (the plugin was updated, or the home's
    configuration changed) is shut down here, its open spans ended with the
    ``shutdown`` sweep marker, and the caller builds a new one.
    """
    with _parked_lock():
        parked = _parked().get(key)
    if parked is None:
        return None
    parked._unpark()
    if parked.same_build_as_now():
        debug_log(f"reload: keeping the live tracer ({parked.spans.active_count()} span(s) open)")
        return parked
    debug_log("reload: the plugin or its configuration changed; rebuilding")
    parked.shutdown()
    return None


def get_tracer() -> HermesOTelPlugin:
    """The tracer for the caller: the one the running hook is bound to, else
    the process's first (created on first use)."""
    bound = _bound_tracer.get()
    if bound is not None:
        return bound
    global _tracer
    if _tracer is None:
        _tracer = HermesOTelPlugin()
    return _tracer


def bound_tracer() -> Optional[HermesOTelPlugin]:
    """The tracer the running hook is bound to, or ``None`` outside a hook."""
    return _bound_tracer.get()


def tracer_for_home() -> HermesOTelPlugin:
    """The tracer of the Hermes home in force for the caller (``register()``).

    The first home takes the process's ``_tracer``; any other home gets a
    tracer of its own, created here inside that home's scope so its config,
    profile name and files resolve to that home. Registering a home again
    (a plugin reload) returns the tracer it already has: from this module's
    table, or, when Hermes imported the package afresh for the reload, the
    one the previous import parked with a turn still running
    (``HermesOTelPlugin.release``), so that turn's spans stay open and end
    where their own hooks end them.
    """
    global _tracer
    key = _home_key(resolve_hermes_home())
    with _tracers_lock:
        parked = _claim_parked(key)
        if _tracer is None or all(t is not _tracer for t in _tracers.values()):
            # No tracer yet, or one this table has not seen (installed by a
            # test, or made by ``get_tracer()`` first): it serves this home,
            # and whatever the table held belonged to a tracer since replaced.
            _tracers.clear()
            if _tracer is None:
                _tracer = parked if parked is not None else HermesOTelPlugin()
            _tracers[key] = _tracer
            return _tracer
        tracer = _tracers.get(key)
        if tracer is None:
            tracer = _tracers[key] = parked if parked is not None else HermesOTelPlugin()
        return tracer


def _home_key(home: Path) -> str:
    """One key per home directory, however the path was spelled."""
    try:
        return str(Path(home).expanduser().resolve())
    except OSError:
        return str(home)


def bind_tracer(tracer: HermesOTelPlugin, callback: Callable[..., Any]) -> Callable[..., Any]:
    """``callback`` as a hook that runs with ``tracer`` as its ``get_tracer()``."""

    @functools.wraps(callback)
    def bound(*args: Any, **kwargs: Any) -> Any:
        token = _bound_tracer.set(tracer)
        try:
            return callback(*args, **kwargs)
        finally:
            _bound_tracer.reset(token)

    return bound
