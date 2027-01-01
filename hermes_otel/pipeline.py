"""The export pipeline: the Resource, one ``BatchSpanProcessor`` per backend
behind the common-attributes, local-store and MCP-ping-filter processors, one metric reader per
backend that takes metrics, and the logs pipeline.

:func:`build_pipeline` wires it all from the config and the resolved backends
and returns one :class:`Pipeline` (providers, processors, readers, meter,
instruments, logger provider) with ``force_flush()`` and ``shutdown()``;
``HermesOTelPlugin`` holds that object and nothing else of the pipeline
(#506). The OTLP exporter classes are imported here: tests that stub them
patch ``hermes_otel.pipeline``.
"""

from __future__ import annotations

import contextlib
import functools
import os
import threading
import time
import uuid
import weakref
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from . import span_names as SN
from .backend_specs import spec_for
from .backends import SignalTarget, _ResolvedBackend
from .debug_utils import debug_log, logger
from .headers_helper import RefreshingSession
from .helpers import DEFAULT_SERVICE_NAME, named_profile, package_version
from .instruments import (
    _INSTRUMENTS,
    metric_preferred_aggregation,
    metric_temporality_map,
    metric_views,
)
from .otlp_transport import create_exporter
from .pipeline_env import (
    host_arch,
    is_usage_key,
    os_type,
    without_otlp_header_env,
    without_usage_keys,
)
from .plugin_config import content_mode, effective_export_batch_size
from .redaction import redact_value
from .semconv import SENSITIVE_ATTRIBUTES
from .severity import python_level

try:
    from opentelemetry import metrics, trace
    from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    from opentelemetry.sdk.metrics import MeterProvider
    from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import Event, ReadableSpan, SpanProcessor, TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor, SpanExporter, SpanExportResult
    from opentelemetry.sdk.trace.id_generator import RandomIdGenerator
    from opentelemetry.trace import Status

    _OTEL_AVAILABLE = True
except ImportError as e:  # pragma: no cover — plugin is unusable without OTel
    _OTEL_AVAILABLE = False
    logger.warning(
        f"[hermes-otel] OpenTelemetry import error: {e}. Run: pip install "
        "opentelemetry-api opentelemetry-sdk opentelemetry-exporter-otlp-proto-http"
    )


# One id per process, generated at import: two Hermes processes exporting to
# the same backend get distinct Resources and therefore distinct series.
_SERVICE_INSTANCE_ID = str(uuid.uuid4())

# Env vars the Hermes kanban dispatcher sets on a worker -> resource attribute.
# Only these three: the dispatcher also exports the DB and workspace paths and
# the claim lock, which are a private layout and a token, not identity.
_KANBAN_ENV_ATTRS = (
    ("HERMES_KANBAN_TASK", "hermes.kanban.task_id"),
    ("HERMES_KANBAN_BOARD", "hermes.kanban.board"),
    ("HERMES_KANBAN_RUN_ID", "hermes.kanban.run_id"),
)


def _set_global_once(api_module: Any, kind: str, provider: Any) -> bool:
    """Install ``provider`` as the OTel global iff no real provider is set yet.

    ``opentelemetry.trace.set_tracer_provider`` / ``metrics.set_meter_provider``
    accept exactly one call per process (a ``Once``); a second call logs an
    SDK warning and keeps the first provider. Returns True when installed.
    """
    try:
        getter = getattr(api_module, f"get_{kind}_provider")
        setter = getattr(api_module, f"set_{kind}_provider")
        current = getter()
        # Unset globals are proxy objects (``ProxyTracerProvider`` in trace,
        # ``_ProxyMeterProvider`` in metrics); anything else is a real provider.
        if not type(current).__name__.lstrip("_").startswith("Proxy"):
            debug_log(f"global {kind} provider already set; keeping ours private")
            return False
        setter(provider)
        return True
    except Exception as e:  # pragma: no cover — never block init on this
        debug_log(f"could not set global {kind} provider: {e}")
        return False


def _attr_value(v: Any) -> Any:
    """Make a span attribute value JSON-friendly for the local store."""
    if isinstance(v, (list, tuple)):
        return [str(x) for x in v]
    return v


def _serialize_span(span: Any) -> Dict[str, Any]:
    """Compact dict for the local store: the trace tree + attributes."""
    ctx = span.get_span_context()
    parent = getattr(span, "parent", None)
    start = span.start_time or 0
    end = span.end_time or 0
    try:
        status = span.status.status_code.name  # OK / ERROR / UNSET
    except Exception:
        status = "UNSET"
    return {
        "trace_id": format(ctx.trace_id, "032x"),
        "span_id": format(ctx.span_id, "016x"),
        "parent_span_id": format(parent.span_id, "016x") if parent is not None else None,
        "name": span.name,
        "start_time_unix_nano": start,
        "end_time_unix_nano": end,
        "duration_ms": round((end - start) / 1e6, 3) if (end and start) else None,
        "status": status,
        "attributes": {k: _attr_value(v) for k, v in (span.attributes or {}).items()},
    }


_redacted_lock = threading.Lock()
# span -> (omit, its redacted copy). The local store's processor and every backend's exporter see
# the same span object, so the redactor runs once per span however many
# backends there are; weak keys drop an entry when the SDK lets the span go.
_redacted: "weakref.WeakKeyDictionary[Any, Any]" = weakref.WeakKeyDictionary()
# Cached for a span with nothing to mask. Caching the span itself would make the
# value hold its own weak key alive, and the entry would never be dropped.
_UNCHANGED = object()


def _redact_attrs(attrs: Any, omit: frozenset = frozenset()) -> Optional[Dict[str, Any]]:
    """*attrs* without the *omit* names and with :data:`SENSITIVE_ATTRIBUTES`
    redacted, or None when nothing changed."""
    out: Optional[Dict[str, Any]] = None
    for key, value in (attrs or {}).items():
        if key in omit:
            if out is None:
                out = dict(attrs)
            del out[key]
            continue
        if key not in SENSITIVE_ATTRIBUTES:
            continue
        redacted = redact_value(value)
        if redacted is not value and redacted != value:
            if out is None:
                out = dict(attrs)
            out[key] = redacted
    return out


def _span_id(span: Any) -> str:
    return format(span.get_span_context().span_id, "016x")


#: The conversation a model call was sent. It is on the finished span; a
#: running one is described without it, because it can be megabytes that would
#: be redacted and written again for every call while nobody reads them.
_CONVERSATION_ATTRIBUTES = frozenset(
    {
        "input.value",
        "gen_ai.input.messages",
        "gen_ai.system_instructions",
        "gen_ai.tool.definitions",
    }
)


def serialize_open_span(span: Any, omit: frozenset = frozenset()) -> Dict[str, Any]:
    """A span that has not ended, as the local store keeps it, redacted like a
    finished one. Never cached: its attributes are still being set."""
    out = _serialize_span(span)
    if out["name"].startswith("chat "):
        omit = omit | _CONVERSATION_ATTRIBUTES
    attrs = _redact_attrs(out["attributes"], omit)
    if attrs is not None:
        out["attributes"] = attrs
    return out


def _redact_status(status: Any, omit: frozenset) -> Any:
    """*status* with its description redacted, or emptied when error text is
    omitted (the description is the same text as ``error.message``)."""
    description = getattr(status, "description", None)
    if not description:
        return status
    kept = "" if "error.message" in omit else redact_value(description)
    if kept == description:
        return status
    return Status(status_code=status.status_code, description=kept)


def _redact_span_uncached(span: Any, omit: frozenset = frozenset()) -> Any:
    attrs = _redact_attrs(getattr(span, "attributes", None), omit)
    events = list(getattr(span, "events", None) or ())
    events_changed = False
    for i, ev in enumerate(events):
        ev_attrs = _redact_attrs(getattr(ev, "attributes", None), omit)
        if ev_attrs is not None:
            events[i] = Event(ev.name, ev_attrs, ev.timestamp)
            events_changed = True
    status = _redact_status(span.status, omit)
    if attrs is None and not events_changed and status is span.status:
        return span
    return ReadableSpan(
        name=span.name,
        context=span.get_span_context(),
        parent=span.parent,
        resource=span.resource,
        attributes=attrs if attrs is not None else span.attributes,
        events=events,
        links=span.links,
        kind=span.kind,
        status=status,
        start_time=span.start_time,
        end_time=span.end_time,
        instrumentation_scope=getattr(span, "instrumentation_scope", None),
    )


def redact_span(span: Any, omit: frozenset = frozenset()) -> Any:
    """The span with secrets masked in its content attributes, event
    attributes and status description, and without the *omit* attributes.

    Only :data:`semconv.SENSITIVE_ATTRIBUTES` are masked; ids, model names
    and numbers pass through. *omit* is ``HermesOtelConfig.omitted_attributes()``:
    those names are removed from the span and its events, and the status
    description is emptied with ``error.message`` (#669). A span with nothing
    to change is returned as the same object. The result is cached per span
    (*omit* is fixed for the life of a pipeline), so the local store and every
    backend share one pass. Masking fails open, like the log formatter: on
    failure the span goes out unmasked. Omission does not: a span that cannot
    be rebuilt while something is omitted is dropped rather than exported with
    the text an operator switched off.
    """
    if not _OTEL_AVAILABLE:
        return span
    try:
        with _redacted_lock:
            cached = _redacted.get(span)
        # A cached result counts only for the same *omit*: a pass that omitted
        # nothing must never stand in for one that omits something.
        if cached is not None and cached[0] == omit:
            return span if cached[1] is _UNCHANGED else cached[1]
        out = _redact_span_uncached(span, omit)
        with _redacted_lock:
            _redacted[span] = (omit, _UNCHANGED if out is span else out)
        return out
    except Exception:
        return None if omit else span


#: The spans whose token usage repeats their model calls' (2.0, #728): the
#: session span (a delegated child's too) and the turn. The logical call and
#: the session span an auxiliary call opens carry none; ``chat <model>`` carries
#: the only first-hand counts.
_USAGE_ROLLUP_NAMES = frozenset((SN.SESSION, SN.TURN))


def _is_usage_rollup_span(span: Any) -> bool:
    """True for a span whose ``gen_ai.usage.*`` / ``llm.token_count.*`` are a
    roll-up of its model calls: the session and turn spans by name, and any
    AGENT-kind span (the 1.x ``agent`` / ``cron`` root) that carries usage."""
    attrs = getattr(span, "attributes", None) or {}
    if not any(is_usage_key(k) for k in attrs):
        return False
    return (
        getattr(span, "name", None) in _USAGE_ROLLUP_NAMES
        or attrs.get("openinference.span.kind") == "AGENT"
    )


def strip_root_usage(spans: Any) -> Any:
    """``spans`` with every roll-up span (session, turn, any AGENT-kind span)
    rebuilt without its usage attributes, so a backend that sums usage over
    every span counts each model call once.

    Spans that carry no roll-up are passed through as the same objects; the
    sequence keeps its order. Pure, so the per-backend wrapper and its tests
    share it.
    """
    if not _OTEL_AVAILABLE or not any(_is_usage_rollup_span(sp) for sp in spans):
        return spans
    out = []
    for sp in spans:
        if not _is_usage_rollup_span(sp):
            out.append(sp)
            continue
        kept = without_usage_keys(sp.attributes or {})
        out.append(
            ReadableSpan(
                name=sp.name,
                context=sp.get_span_context(),
                parent=sp.parent,
                resource=sp.resource,
                attributes=kept,
                events=sp.events,
                links=sp.links,
                kind=sp.kind,
                status=sp.status,
                start_time=sp.start_time,
                end_time=sp.end_time,
                instrumentation_scope=sp.instrumentation_scope,
            )
        )
    return out


def is_mcp_keepalive_ping(span: Any) -> bool:
    """True for a finished MCP ``ping`` request span that did not fail.

    Matches on the SDK's ``mcp.method.name`` attribute, with the span name as
    a fallback, so it is robust to either changing on its own.
    """
    attrs = getattr(span, "attributes", None) or {}
    if attrs.get("mcp.method.name") != "ping" and getattr(span, "name", None) != "MCP send ping":
        return False
    code = getattr(getattr(span, "status", None), "status_code", None)
    return getattr(code, "name", None) != "ERROR"


#: The requests an MCP client sends a server to keep a connection up, not to do
#: an agent's work: the keepalive, the handshake (``server/discover`` on the
#: newer protocol) and the tool listing.
MCP_TRAFFIC_METHODS = frozenset({"ping", "initialize", "server/discover", "tools/list"})


def is_mcp_connection_traffic(span: Any) -> bool:
    """True for a finished MCP connection request sent outside a turn, failed or not.

    Outside a turn means the span has no parent: the same request made while
    an agent is working sits under that work and is kept.
    """
    if getattr(span, "parent", None) is not None:
        return False
    attrs = getattr(span, "attributes", None) or {}
    method = attrs.get("mcp.method.name")
    if method is None:
        name = getattr(span, "name", None) or ""
        method = name[len("MCP send ") :] if name.startswith("MCP send ") else None
    return method in MCP_TRAFFIC_METHODS


class _DelegatingExporter:
    """Base for the per-backend exporter wrappers: ``shutdown`` and
    ``force_flush`` go to the wrapped exporter, subclasses own ``export``."""

    def __init__(self, inner: Any) -> None:
        self._inner = inner

    def shutdown(self) -> None:
        self._inner.shutdown()

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        flush = getattr(self._inner, "force_flush", None)
        return flush(timeout_millis) if flush else True


class _LoggingExporter(_DelegatingExporter):
    """Delegating exporter that records every batch's outcome in the debug log.

    The batch processors swallow the exporter's result; the SDK only logs
    failures to its own logger. One line per batch (``export Phoenix: 12
    span(s) -> SUCCESS``) makes "did my spans leave the process, and did
    the backend take them?" answerable from ``debug.log`` alone (#167).

    ``label`` names the backend (``"SigNoz logs"`` for its log exporter),
    ``unit`` what a batch holds (``span`` / ``record``), ``failure`` the
    result returned when the wrapped exporter raises instead of returning.
    """

    def __init__(self, inner: Any, label: str, *, unit: str, failure: Any) -> None:
        super().__init__(inner)
        self._label = label
        self._unit = unit
        self._failure = failure

    def export(self, batch: Any) -> Any:
        count = len(batch) if hasattr(batch, "__len__") else "?"
        try:
            result = self._inner.export(batch)
        except Exception as e:  # pragma: no cover — exporter raised instead of returning
            debug_log(
                f"export {self._label}: {count} {self._unit}(s) -> FAILURE "
                f"({type(e).__name__}: {e})"
            )
            return self._failure
        debug_log(
            f"export {self._label}: {count} {self._unit}(s) -> {getattr(result, 'name', result)}"
        )
        return result


if _OTEL_AVAILABLE:

    class _ContentRedactingExporter(_DelegatingExporter, SpanExporter):
        """Redact content attributes and drop the omitted ones before export; :func:`redact_span` caches the result per span, so this pass is shared with the local store and every other backend."""

        def __init__(self, inner: Any, omit: frozenset = frozenset()) -> None:
            super().__init__(inner)
            self._omit = omit

        def export(self, spans: Any) -> Any:
            out = [redact_span(span, self._omit) for span in spans]
            return self._inner.export([span for span in out if span is not None])

    class _RootUsageStrippingExporter(_DelegatingExporter, SpanExporter):
        """Delegating exporter that drops the token roll-up from the session and turn spans.

        The plugin puts the turn's usage total on the session span and the
        turn as well as on each model call. Backends that compute
        trace-level usage by summing every span (Opik, LangWatch) then show
        three times the real tokens, and Opik inflates its estimated cost the
        same way. Bound to one backend's exporter, this wrapper rebuilds each
        roll-up span without ``gen_ai.usage.*`` / ``llm.token_count.*``
        (``hermes.cost.*`` and everything else stay) so only that backend's
        copy changes; every other exporter and the local store still get the
        roll-up (#327).
        """

        def export(self, spans: Any) -> Any:
            return self._inner.export(strip_root_usage(spans))

    class _LocalStoreSpanProcessor(SpanProcessor):
        """SpanProcessor that mirrors spans into the in-process LocalStore: what
        is running now when they start, the finished span when they end."""

        def __init__(self, store: Any, omit: frozenset = frozenset()) -> None:
            self._store = store
            self._omit = omit

        def on_start(self, span: Any, parent_context: Any = None) -> None:  # noqa: D401
            try:
                self._store.span_started(_span_id(span), functools.partial(self._build_open, span))
            except Exception:  # pragma: no cover — never break span creation
                pass

        def on_drop(self, span: Any) -> None:
            """The span ended and a filter kept it out: it is only no longer running."""
            try:
                self._store.span_ended(_span_id(span))
            except Exception:  # pragma: no cover
                pass

        def _build_open(self, span: Any) -> Dict[str, Any]:
            return serialize_open_span(span, self._omit)

        def _build(self, span: Any) -> Optional[Dict[str, Any]]:
            redacted = redact_span(span, self._omit)
            return _serialize_span(redacted) if redacted is not None else None

        def on_end(self, span: Any) -> None:
            try:
                # Redaction and conversion run on the store's writer thread
                # (2.0): span.end() on the agent's thread only queues. A
                # finished span is read-only, so building it later sees the
                # same values.
                self._store.add_span_deferred(functools.partial(self._build, span))
                self._store.span_ended(_span_id(span))
                if getattr(span, "parent", None) is None:
                    # A root span ending is the end of a turn. Commit now rather
                    # than on the writer thread's next tick: a one-shot process
                    # (`hermes -z`) exits without running atexit, and the turn's
                    # last spans would otherwise never reach the file (#215).
                    self._store.flush()
            except Exception:  # pragma: no cover — never break the SDK export path
                pass

        def shutdown(self) -> None:
            # Pipeline.shutdown owns the shared store and releases it after
            # the logger provider has drained its final records (#671).
            return None

        def force_flush(self, timeout_millis: int = 30000) -> bool:
            try:
                self._store.flush()
            except Exception:  # pragma: no cover
                pass
            return True

    class _MCPPingFilterProcessor(SpanProcessor):
        """Delegating SpanProcessor that drops successful MCP keepalive ``ping`` spans.

        MCP Python SDK 2.x (Hermes v0.21.0+) instruments every outbound JSON-RPC
        request with a CLIENT span on the *global* TracerProvider — the one this
        plugin installs. Hermes sends ``ping`` on every idle keepalive interval,
        per MCP connection, so each one surfaces as a standalone single-span
        ``MCP send ping`` trace that carries no agent activity (#62). Skipping
        them at ``on_end`` keeps them out of the OTLP exporters *and* the local
        dashboard store alike. Pings that failed (``StatusCode.ERROR``) are
        passed through — that is the one case where the span is diagnostic.
        """

        def __init__(self, inner: SpanProcessor, pings: bool = True, traffic: bool = False) -> None:
            self._inner = inner
            self._pings = pings
            #: ``suppress_mcp_traffic_spans``: every connection request sent
            #: outside a turn goes, failed ones included.
            self._traffic = traffic

        def on_start(self, span: Any, parent_context: Any = None) -> None:
            self._inner.on_start(span, parent_context=parent_context)

        def on_end(self, span: Any) -> None:
            if (self._pings and is_mcp_keepalive_ping(span)) or (
                self._traffic and is_mcp_connection_traffic(span)
            ):
                drop = getattr(self._inner, "on_drop", None)
                if drop is not None:
                    drop(span)
                return
            self._inner.on_end(span)

        def shutdown(self) -> None:
            self._inner.shutdown()

        def force_flush(self, timeout_millis: int = 30000) -> bool:
            return self._inner.force_flush(timeout_millis)

    class CommonAttributesProcessor(SpanProcessor):
        """SpanProcessor that stamps ``common_attributes`` on every span (#480).

        One ``on_start`` for the whole process, so the hooks never carry the
        keys and third-party spans on the plugin's provider (MCP, httpx) get
        them too. A key the span already has is left alone: the plugin's own
        attributes always win, as they do on log records and metric points.
        """

        def __init__(self, attributes: Dict[str, Any]) -> None:
            self._attributes = dict(attributes)

        def on_start(self, span: Any, parent_context: Any = None) -> None:
            try:
                present = span.attributes or {}
                for key, value in self._attributes.items():
                    if key not in present:
                        span.set_attribute(key, value)
            except Exception:  # pragma: no cover — never break span creation
                pass

        def on_end(self, span: Any) -> None:
            pass

        def shutdown(self) -> None:
            pass

        def force_flush(self, timeout_millis: int = 30000) -> bool:
            return True

else:  # pragma: no cover — plugin is unusable without OTel
    _LocalStoreSpanProcessor = None  # type: ignore[assignment, misc]
    _MCPPingFilterProcessor = None  # type: ignore[assignment, misc]
    CommonAttributesProcessor = None  # type: ignore[assignment, misc]


# ── ids reserved ahead of a span (#736) ───────────────────────────────


class ReservableIdGenerator(RandomIdGenerator if _OTEL_AVAILABLE else object):  # type: ignore[misc]
    """Random ids, except that a span started inside :meth:`use` gets ids
    reserved earlier with :meth:`reserve`.

    Hermes logs a turn's first lines before the hook that opens its session
    span. The log processor reserves that span's ids then, stamps the lines
    with them, and the session span is started with the same ids, so the lines
    belong to the trace that follows (``SpanTracker.correlation_span``). The
    SDK asks for a trace id only for a span without a valid parent; a session
    span started under a parent keeps the parent's trace id, which is why
    reservations are off whenever a launcher supplies one.
    """

    def __init__(self) -> None:
        self._local = threading.local()

    def reserve(self) -> tuple:
        return RandomIdGenerator.generate_trace_id(self), RandomIdGenerator.generate_span_id(self)

    @contextlib.contextmanager
    def use(self, trace_id: int, span_id: int):
        self._local.ids = [trace_id, span_id]
        try:
            yield
        finally:
            self._local.ids = None

    def _take(self, index: int) -> int:
        ids = getattr(self._local, "ids", None)
        if ids and ids[index]:
            value, ids[index] = ids[index], 0
            return value
        return 0

    def generate_trace_id(self) -> int:
        return self._take(0) or RandomIdGenerator.generate_trace_id(self)

    def generate_span_id(self) -> int:
        return self._take(1) or RandomIdGenerator.generate_span_id(self)


# ── the Resource ───────────────────────────────────────────────────────


def _service_identity(config: Any, profile_name: str) -> Dict[str, Any]:
    """Process identity (OTel semconv) and the Hermes profile (#70).

    ``service.instance.id`` is what keeps two Hermes processes on one host
    (gateway + dashboard, two profiles) from writing the same metric series;
    without it their independent cumulative counters interleave into one
    sawtooth (#79). With ``service_name_from_profile`` a named profile is its
    own service in the ``hermes-agent`` namespace, so a fleet shows one service
    per profile (#395). The namespace is only set then: OTLP-to-Prometheus
    folds it into ``job`` (``hermes-agent/hermes-agent``), which would rename
    every metric series of a plain install.

    ``service.name`` (#739), first that is set: ``OTEL_SERVICE_NAME`` (the OTel
    SDK variable, which the SDK itself would let our explicit value override),
    the ``service_name`` setting (``HERMES_OTEL_SERVICE_NAME``), the profile
    name, ``hermes-agent``. ``resource_attributes: {service.name: ...}`` is
    applied after this and still wins over all of them.
    """
    profile_service = named_profile(profile_name) if config.service_name_from_profile else ""
    explicit = os.environ.get("OTEL_SERVICE_NAME", "").strip() or (
        str(getattr(config, "service_name", None) or "").strip()
    )
    if explicit:
        profile_service = ""
    attrs: Dict[str, Any] = {
        "service.name": explicit or profile_service or DEFAULT_SERVICE_NAME,
        "service.instance.id": _SERVICE_INSTANCE_ID,
        "process.pid": os.getpid(),
    }
    if profile_service:
        attrs["service.namespace"] = DEFAULT_SERVICE_NAME
    pkg_version = package_version()
    if pkg_version:
        attrs["service.version"] = pkg_version
    attrs["hermes.profile"] = profile_name
    return attrs


def _platform(config: Any, profile_name: str) -> Dict[str, Any]:
    """The platform, so a fleet can split by OS and CPU architecture (#476)."""
    return {k: v for k, v in (("os.type", os_type()), ("host.arch", host_arch())) if v}


def _kanban_identity(config: Any, profile_name: str) -> Dict[str, Any]:
    """Kanban worker identity: the dispatcher exports these into a worker's
    environment, so everything a card's run emits can be joined back to the
    card and to the attempt. Keyed on the task: Hermes pins the current board
    into HERMES_KANBAN_BOARD at the start of EVERY chat (hermes-agent #20074),
    so the board alone does not mark a worker."""
    if not os.getenv("HERMES_KANBAN_TASK", "").strip():
        return {}
    values = ((attr, os.getenv(env, "").strip()) for env, attr in _KANBAN_ENV_ATTRS)
    return {attr: value for attr, value in values if value}


def _project(config: Any, profile_name: str) -> Dict[str, Any]:
    """The OpenInference project (Phoenix et al.), from the config or ``OTEL_PROJECT_NAME``."""
    name = config.project_name or os.getenv("OTEL_PROJECT_NAME", "").strip()
    return {"openinference.project.name": name} if name else {}


def _host_name(config: Any, profile_name: str) -> Dict[str, Any]:
    """``host.name`` lets the host/GPU series join the traces they were sampled
    alongside (and a Collector's hostmetrics series, if one runs too)."""
    if not config.host_metrics:
        return {}
    try:
        import socket

        return {"host.name": socket.gethostname()}
    except Exception:  # pragma: no cover — never block init on this
        return {}


#: The attributes every Resource starts from, before the user's overlay.
_RESOURCE_CONTRIBUTORS = (_service_identity, _platform, _kanban_identity)


def build_resource(
    config: Any, profile_name: str, backends: Optional[List[_ResolvedBackend]] = None
) -> "Resource":
    """The process's Resource, lowest precedence first: the contributors, the
    config's ``resource_attributes`` (which may override any of them), each
    backend's own attributes (a value that disagrees with a configured one
    fails init), then the project name; ``host.name`` only when nothing set
    it. A backend's ``required_resource_attributes`` (Weave's routing) must be
    present by then, from either overlay."""
    attrs: Dict[str, Any] = {}
    for contribute in _RESOURCE_CONTRIBUTORS:
        attrs.update(contribute(config, profile_name))
    attrs.update(config.resource_attributes or {})
    for b in backends or []:
        for key, value in (b.resource_attributes or {}).items():
            existing = attrs.get(key)
            if existing is not None and str(existing) != str(value):
                raise ValueError(
                    f"{b.display_name} resource attribute {key!r} conflicts with "
                    f"configured value {existing!r}"
                )
            attrs[key] = value
    for b in backends or []:
        spec = spec_for(b.type)
        missing = spec.missing_resource_attributes(attrs) if spec is not None else []
        if missing:
            raise ValueError(
                f"{b.display_name} requires {', '.join(missing)} as resource attributes "
                f"(set them under resource_attributes or on the {b.type} backend entry)"
            )
    attrs.update(_project(config, profile_name))
    if not attrs.get("host.name"):
        attrs.update(_host_name(config, profile_name))
    return Resource.create(attrs)


# ── the pipeline object ────────────────────────────────────────────────


@dataclass
class Pipeline:
    """Everything one ``init()`` wires, as one object the plugin holds.

    The providers are the plugin's own (independent of the OTel globals,
    which can only be set once per process; see :func:`build_pipeline`).
    ``span_processors`` and ``metric_readers`` are the OTLP fan-out, one per
    backend; ``instruments`` the metric table on ``meter``; ``local_store_active``
    whether the in-process local store is attached and ``local_store`` the exact
    store owned by this pipeline. A test may build one
    from stand-ins (``hermes_otel.testing.attach_pipeline``): with no
    ``tracer_provider`` the processors and readers are shut down one by one.
    """

    resource: Any = None
    tracer_provider: Any = None
    tracer: Any = None
    span_processors: List[Any] = field(default_factory=list)
    metric_readers: List[Any] = field(default_factory=list)
    meter_provider: Any = None
    meter: Any = None
    instruments: Dict[str, Any] = field(default_factory=dict)
    logger_provider: Any = None
    log_processors: List[Any] = field(default_factory=list)
    #: The resolved Hermes home the log handler serves (``install_handler``'s ``home``).
    log_home: Optional[str] = None
    local_store_active: bool = False
    local_store: Any = None
    # Reachability probe (#481): the thread and its results, filled shortly
    # after init; [] until then or when the probe is off.
    probe_thread: Any = None
    probe_results: List[Any] = field(default_factory=list)

    def force_flush(self, timeout_millis: int = 2000, providers: bool = True) -> None:
        """Force export of buffered spans (and, with ``providers``, metrics and logs).

        Synchronous. Called on process shutdown via atexit so a graceful exit
        loses nothing; the turn-end flush goes through :class:`flush.Flusher`
        instead. Per-span flushing is deliberately NOT done — it would defeat
        the whole purpose of the BatchSpanProcessor queue.
        """
        for processor in list(self.span_processors):
            with contextlib.suppress(Exception):
                processor.force_flush(timeout_millis=timeout_millis)
        if providers:
            self.force_flush_providers(timeout_millis)

    def force_flush_providers(self, timeout_millis: int = 2000) -> None:
        """Flush the metric and log providers (their readers export synchronously).

        One thread per metric reader: ``MeterProvider.force_flush`` walks the
        readers in order and each export blocks for up to the exporter's
        deadline (10 s) when its backend is down, so with several backends
        configured and one of them unreachable a one-shot ``hermes -z`` exits
        before the reachable backends get their only export. Verified on
        2026-10-06 with an 11-backend config, four of them down: traces and
        logs landed on the local stacks, no metric point ever did.
        """
        readers = list(self.metric_readers)
        if self.meter_provider and len(readers) > 1:
            threads = []
            for reader in readers:

                def flush_one(r=reader) -> None:
                    with contextlib.suppress(Exception):
                        r.force_flush(timeout_millis=timeout_millis)

                t = threading.Thread(
                    target=flush_one, name="hermes-otel-flush-metrics", daemon=True
                )
                t.start()
                threads.append(t)
            deadline = time.monotonic() + max(0.05, timeout_millis / 1000.0)
            for t in threads:
                t.join(timeout=max(0.0, deadline - time.monotonic()))
        elif self.meter_provider:
            with contextlib.suppress(Exception):
                self.meter_provider.force_flush(timeout_millis=timeout_millis)
        if self.logger_provider:
            with contextlib.suppress(Exception):
                self.logger_provider.force_flush(timeout_millis=timeout_millis)

    def shutdown(self, attach_logger: Optional[str] = None) -> bool:
        """Stop every worker thread and detach the log handler. Never raises.

        Shutting a provider down shuts every attached processor down (the
        local store's, the MCP filter wrappers', the OTLP batchers'); the
        handler ``attach_logger`` names (``config.log_attach_logger``) is
        uninstalled, restoring the logger level it lowered.
        """
        for obj in (self.tracer_provider, self.meter_provider, self.logger_provider):
            if obj is not None:
                with contextlib.suppress(Exception):
                    obj.shutdown()
        if self.tracer_provider is None:
            for obj in list(self.span_processors) + list(self.metric_readers):
                with contextlib.suppress(Exception):
                    obj.shutdown()
        if self.logger_provider is not None:
            with contextlib.suppress(Exception):
                from . import log_handler

                log_handler.uninstall_handler(attach_logger, self.log_home)
        return self.release_local_store()

    def release_local_store(self) -> bool:
        """Release the shared local store, retaining the handle on failure."""
        if not self.local_store_active or self.local_store is None:
            return True
        try:
            from .local_store_registry import release_local_store

            if not release_local_store(self.local_store):
                return False
        except Exception:
            return False
        self.local_store = None
        self.local_store_active = False
        return True


# ── traces + metrics ───────────────────────────────────────────────────


def exporter_kwargs(target: SignalTarget, label: str) -> Dict[str, Any]:
    """``endpoint`` and ``headers`` for one OTLP/HTTP exporter and, when the
    backend mints its headers with a ``headers_helper``, the ``session`` that
    re-mints them and retries the batch once on a 401/403 (#483). Without a
    helper the call is exactly ``(endpoint=, headers=)``, as before."""
    kwargs: Dict[str, Any] = {"endpoint": target.endpoint, "headers": target.headers}
    if target.headers_helper is not None:
        kwargs["session"] = RefreshingSession(target.headers_helper, label)
    return kwargs


def _build_exporter(signal: str, b: _ResolvedBackend, config: Any) -> Any:
    """``b``'s exporter for ``signal``, wrapped the way the pipeline attaches
    it: a ``BatchSpanProcessor`` for traces, a ``PeriodicExportingMetricReader``
    for metrics. Endpoint and headers come from :meth:`_ResolvedBackend.target`,
    the exporter class (OTLP/HTTP, or gRPC with its TLS credentials, #469) from
    :func:`otlp_transport.create_exporter`.

    Logs are built by :func:`log_handler.build_log_processors` from the same
    ``target`` rule, on the ``LoggerProvider`` :func:`init_logs_pipeline` makes.
    """
    target = b.target(signal, config.headers)
    if signal == "traces":
        with without_otlp_header_env():
            inner: Any = create_exporter(
                b, "traces", OTLPSpanExporter, **exporter_kwargs(target, b.display_name)
            )
        inner = _ContentRedactingExporter(inner, config.omitted_attributes())
        if not b.root_usage:
            # This backend sums usage over every span (#327).
            inner = _RootUsageStrippingExporter(inner)
            debug_log(f"root usage stripped for {b.display_name}")
        return BatchSpanProcessor(
            _LoggingExporter(inner, b.display_name, unit="span", failure=SpanExportResult.FAILURE),
            max_queue_size=config.span_batch_max_queue_size,
            schedule_delay_millis=config.span_batch_schedule_delay_ms,
            max_export_batch_size=effective_export_batch_size(config),
            export_timeout_millis=config.span_batch_export_timeout_ms,
        )
    temporality = b.metrics_temporality or config.metrics_temporality
    with without_otlp_header_env():
        exporter = create_exporter(
            b,
            "metrics",
            OTLPMetricExporter,
            **exporter_kwargs(target, f"{b.display_name} metrics"),
            preferred_temporality=metric_temporality_map(temporality),
            preferred_aggregation=metric_preferred_aggregation(config.metrics_histogram),
        )
    if temporality:
        debug_log(f"metrics temporality for {b.display_name}: {temporality}")
    return PeriodicExportingMetricReader(exporter, export_interval_millis=config.flush_interval_ms)


def build_pipeline(
    config: Any,
    backends: List[_ResolvedBackend],
    profile_name: str,
    *,
    tracker: Any = None,
    context_resolver: Any = None,
) -> Optional[Pipeline]:
    """Wire one TracerProvider to all backends + a shared MeterProvider.

    Each backend gets its own ``BatchSpanProcessor`` (independent worker
    thread, independent queue) so a slow or unreachable collector cannot
    delay span enqueue or starve the others. Metrics fan out the same
    way: one ``PeriodicExportingMetricReader`` per backend that supports
    metrics, attached to a single shared ``MeterProvider``. One backend
    whose exporter fails to build is logged and skipped; the others proceed.
    ``tracker`` and ``context_resolver`` are the span registry and the
    single-active-session resolver the log records are correlated with.

    Returns ``None`` when nothing could be wired: a configuration error in
    the Resource, or neither an OTLP backend nor the local store active.
    """
    try:
        resource = build_resource(config, profile_name, backends)
    except ValueError as e:
        # Conflicting or missing resource attributes (build_resource says
        # which): a configuration error the pipeline cannot start without.
        logger.error(f"[hermes-otel] ✗ pipeline init failed: {e}")
        return None
    pipeline = Pipeline(resource=resource)

    provider_kwargs: Dict[str, Any] = {"resource": resource}
    if config.sample_rate is not None:
        from opentelemetry.sdk.trace.sampling import ParentBased, TraceIdRatioBased

        provider_kwargs["sampler"] = ParentBased(TraceIdRatioBased(config.sample_rate))
    id_generator = ReservableIdGenerator()
    provider_kwargs["id_generator"] = id_generator
    provider = TracerProvider(**provider_kwargs)
    if tracker is not None:
        tracker.id_generator = id_generator

    def _attach(processor: Any) -> None:
        # Every processor sits behind the same MCP keepalive filter so
        # the OTLP backends and the local store agree on what a
        # trace list looks like. See _MCPPingFilterProcessor.
        if config.suppress_mcp_ping_spans or config.suppress_mcp_traffic_spans:
            processor = _MCPPingFilterProcessor(
                processor,
                pings=config.suppress_mcp_ping_spans,
                traffic=config.suppress_mcp_traffic_spans,
            )
        provider.add_span_processor(processor)

    # ``common_attributes`` go on before any processor sees a span, so the
    # local store and every backend read the same stamped span (#480).
    if config.common_attributes:
        provider.add_span_processor(CommonAttributesProcessor(config.common_attributes))

    # In-process local store for the zero-config dashboard. Added ahead of
    # the OTLP processors; it renders the agent's activity even with no OTLP
    # backend configured — install the plugin, open the tab, see traces.
    if config.local_store_writes() and _LocalStoreSpanProcessor is not None:
        from .local_store_registry import get_writer_for_home

        store = get_writer_for_home(
            max_rows=config.local_store_max_rows,
            retention_hours=config.local_store_retention_hours,
            path=config.local_store_path or None,
        )
        if store is not None:
            _attach(_LocalStoreSpanProcessor(store, config.omitted_attributes()))
            pipeline.local_store_active = True
            pipeline.local_store = store
            # The local store's log sink is wired in init_logs_pipeline (same provider
            # as the OTLP exporters, #265).

    for b in backends:
        for signal in b.enabled_signals():
            if signal == "logs":
                continue  # built on the LoggerProvider in init_logs_pipeline
            try:
                built = _build_exporter(signal, b, config)
            except Exception as e:
                # One backend failing must not stop the others.
                logger.error(f"[hermes-otel] ✗ {b.display_name} {signal} init failed: {e}")
                if signal == "traces":
                    break  # its metrics reader and its ✓ line go with it
                continue
            if signal == "traces":
                _attach(built)
                pipeline.span_processors.append(built)
            else:
                pipeline.metric_readers.append(built)
        else:
            logger.info(f"[hermes-otel] ✓ {b.display_name} at {b.endpoint}{b.describe_signals()}")

    # Proceed when *either* an OTLP backend or the local store is active.
    # (Local-store-only = the zero-config dashboard with no external collector.)
    if not pipeline.span_processors and not pipeline.local_store_active:
        return None

    # The OTel globals can be set once per process: on a re-init the
    # SDK keeps the old (now shut down) provider and logs "Overriding of
    # current TracerProvider is not allowed". So the tracer / meter we
    # use always come from OUR provider objects; the globals are set
    # only while still unset, for third-party code that instruments
    # through them.
    pipeline.tracer_provider = provider
    _set_global_once(trace, "tracer", provider)
    pipeline.tracer = provider.get_tracer("hermes-otel-plugin")

    if pipeline.metric_readers:
        pipeline.meter_provider = MeterProvider(
            resource=resource,
            metric_readers=pipeline.metric_readers,
            views=metric_views(
                config.metrics_histogram,
                common=config.common_attributes or (),
                disabled=config.disable_metrics,
            ),
        )
        _set_global_once(metrics, "meter", pipeline.meter_provider)
        pipeline.meter = pipeline.meter_provider.get_meter("hermes-otel-plugin")
        pipeline.instruments = create_instruments(pipeline.meter, config)
        debug_log(f"Metrics initialized for {len(pipeline.metric_readers)} backend(s)")
    if config.disable_metrics:
        logger.info("[hermes-otel] disabled metrics: %s", ", ".join(config.disable_metrics))
    if config.disable_spans:
        logger.info("[hermes-otel] disabled span families: %s", ", ".join(config.disable_spans))

    init_logs_pipeline(
        pipeline, config, backends, tracker=tracker, context_resolver=context_resolver
    )

    mode = content_mode(config)
    if mode == "off":
        logger.warning(
            "[hermes-otel] ⚠ content_capture=off — prompts, tool I/O and responses are not recorded"
        )
    elif mode == "full":
        logger.info(
            "[hermes-otel] ✓ content_capture=full — complete prompts and responses on every "
            "chat span (set content_capture: preview or off to reduce)"
        )
        if config.content_conventions != "both":
            kept = (
                "gen_ai.input.messages / gen_ai.output.messages"
                if config.content_conventions == "genai"
                else "input.value / output.value"
            )
            logger.info(
                "[hermes-otel] ✓ content_conventions=%s — one copy of each prompt and "
                "response on model-call spans (%s)",
                config.content_conventions,
                kept,
            )
    left_out = [
        label
        for label, captured in (
            ("tool commands", config.capture_tool_command),
            ("tool targets", config.capture_tool_target),
            ("error messages", config.capture_error_message),
        )
        if not captured
    ]
    if left_out:
        logger.warning("[hermes-otel] ⚠ not recorded: %s", ", ".join(left_out))
    if len(pipeline.span_processors) > 1:
        logger.info(
            f"[hermes-otel] ✓ Multi-backend fan-out active "
            f"({len(pipeline.span_processors)} collectors, "
            f"{len(pipeline.metric_readers)} with metrics)"
        )
    if pipeline.local_store_active:
        logger.info(
            "[hermes-otel] ✓ Local store active"
            + ("" if pipeline.span_processors else " (no OTLP backend — local-store-only)")
        )
    if config.probe_backends and backends:
        # One TCP connect per endpoint on a background thread (#481): a
        # dead backend is said so at startup instead of 30 s later inside
        # the batch worker. Never gates an export.
        from .probe import start_probe

        def _report(results):
            pipeline.probe_results = results
            for r in results:
                (logger.info if r.ok else logger.warning)(r.line())
                debug_log(r.line())

        pipeline.probe_thread = start_probe(backends, _report)
    return pipeline


def create_instruments(meter: Any, config: Any) -> Dict[str, Any]:
    """Every instrument in ``_INSTRUMENTS``, created on ``meter``, by hook-side key.

    One that fails to create is left out rather than aborting the rest;
    ``record_metric`` skips keys without an instrument. Only the specs
    ``InstrumentSpec.enabled`` admits are created: a compatibility family
    that is switched off (``metric_name_compat``, #485) is left out.
    """
    instruments: Dict[str, Any] = {}
    for key, spec in _INSTRUMENTS.items():
        if not spec.enabled(config):
            continue
        try:
            factory = meter.create_histogram if spec.kind == "histogram" else meter.create_counter
            instruments[key] = factory(spec.name, unit=spec.unit, description=spec.description)
        except Exception as e:  # pragma: no cover — defensive
            logger.warning(f"[hermes-otel] could not create metric {spec.name}: {e}")
    return instruments


# ── logs ───────────────────────────────────────────────────────────────


def _resolved_home() -> Optional[str]:
    """The Hermes home in force, spelled as Hermes stamps it on a log record."""
    try:
        from .hermes_home import resolve_hermes_home

        return str(resolve_hermes_home().expanduser().resolve())
    except Exception:  # pragma: no cover: a home that cannot be resolved takes every record
        return None


def init_logs_pipeline(
    pipeline: Pipeline,
    config: Any,
    backends: List[_ResolvedBackend],
    *,
    tracker: Any = None,
    context_resolver: Any = None,
) -> None:
    """Wire a :class:`LoggerProvider` onto ``pipeline`` when ``capture_logs`` or
    ``log_events`` is on (the stdlib handler only with ``capture_logs``).

    One provider carries the enrichment processor, the local store sink
    (when ``pipeline.local_store_active``) and one exporter per log-capable
    backend (#265). Skipped silently when both are off, with a warning when
    the SDK logs module is unavailable; with no log-capable backend the local
    store alone still gets the records. Failures in individual backend
    exporters are logged but do not block pipeline init.
    """
    capture = bool(config.capture_logs)
    events = bool(config.log_events)
    if not (capture or events):
        return

    from . import log_handler

    if not log_handler._LOGS_AVAILABLE:
        logger.warning(
            "[hermes-otel] ⚠ logs.capture / logs.events are on but the OTel logs SDK or its "
            "logging handler is unavailable; install the plugin's requirements.txt (from "
            "opentelemetry-sdk 1.46 the handler comes from opentelemetry-instrumentation-logging) "
            "to enable logs"
        )
        return

    rules = log_handler.rules_from_config(config)
    batch = {
        "schedule_delay_ms": config.log_batch_schedule_delay_ms,
        "max_queue_size": config.log_batch_max_queue_size,
        "max_export_batch_size": config.log_batch_max_export_batch_size,
        "export_timeout_ms": config.log_batch_export_timeout_ms,
    }
    processors = log_handler.build_log_processors(
        backends,
        config.headers,
        batch=batch,
        rules=rules,
        content_mode=content_mode(config),
        preview_chars=config.preview_max_chars,
    )
    local_store = None
    if pipeline.local_store_active:
        local_store = pipeline.local_store  # this home's own (#720)
        if local_store is None:
            try:
                from .local_store_registry import get_local_store

                local_store = get_local_store(create=False)
            except Exception:  # pragma: no cover
                local_store = None
    if not processors:
        backend_types = ", ".join(b.type for b in backends) or "none"
        what = "logs.capture" if capture else "logs.events"
        if local_store is None:
            logger.warning(
                f"[hermes-otel] ⚠ {what} is on but no configured backend "
                f"accepts OTLP logs ({backend_types}); add a signoz/otlp backend "
                f"or set logs: true on an existing entry"
            )
            return
        logger.info(
            f"[hermes-otel] Logs → local store only (no configured backend accepts "
            f"OTLP logs: {backend_types})"
        )

    level = python_level(config.log_level)
    # The local store has its own log floor (``local_store.log_min_level``, INFO by
    # default) so Hermes's DEBUG firehose cannot evict useful lines from
    # the bounded buffer; OTLP keeps ``log_level``.
    local_level = max(level, python_level(config.local_store_log_min_level))
    # One process can serve several homes: each home's handler takes the
    # records logged under it, and leaves the other homes' handlers in place.
    pipeline.log_home = _resolved_home()
    pipeline.logger_provider = log_handler.install_handler(
        resource=pipeline.resource,
        processors=processors,
        level=level,
        attach_logger=config.log_attach_logger,
        context_resolver=context_resolver,
        tracker=tracker,
        local_store=local_store,
        local_min_level=local_level,
        rules=rules,
        max_attribute_length=config.log_max_attribute_length,
        attach_handler=capture,
        common_attributes=config.common_attributes,
        home=pipeline.log_home,
    )
    if pipeline.logger_provider is None:
        return

    pipeline.log_processors = [p for p, _b in processors]
    if processors:
        sinks = f"{len(processors)} backend(s){', local store' if local_store is not None else ''}"
        if capture:
            target = config.log_attach_logger or "root"
            logger.info(
                f"[hermes-otel] ✓ Logs → {sinks} "
                f"(attached to {target}, level={config.log_level.upper()}"
                f"{', events on' if events else ''})"
            )
        else:
            logger.info(f"[hermes-otel] ✓ Log events → {sinks} (stdlib logs not captured)")
