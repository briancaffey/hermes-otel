"""Backend resolution for hermes-otel.

Converts declarative :class:`~hermes_otel.backend_config.BackendConfig`
objects (from ``config.yaml``) **or** environment variables into
ready-to-wire :class:`_ResolvedBackend` instances. Each
``_ResolvedBackend`` carries exactly what the OTLP pipeline needs:
endpoint URL, ready-to-send headers (with auth already baked in), and
the display name used in startup logs.

The module is intentionally stateless — no per-call cache, no mutation
of the plugin, no OTel SDK imports. The exporters are built in
``pipeline.py``; this module decides *what* to wire.

Every per-type fact (display name, signals, env opt-in, credentials and
their fallback variables, endpoint variable and default host, auth header,
temporality and root-usage presets) is the type's
:class:`~hermes_otel.backend_specs.BackendSpec`. A resolver,
``_resolve_<type>(bc, spec)``, decides only what the spec cannot say: the
URL(s) and headers (a :class:`_Wire`); :func:`resolve` builds the
``_ResolvedBackend`` from the spec and that. Plain OTLP types (an endpoint,
at most one auth header) share :func:`_resolve_plain`; ``_RESOLVERS`` holds
the ones with bespoke URL or header rules.
"""

from __future__ import annotations

import base64
import dataclasses
import os
import re
import urllib.parse
from dataclasses import dataclass
from dataclasses import field as dc_field
from typing import Any, Callable, Dict, List, NamedTuple, Optional, Sequence, Tuple

from . import modes as _modes
from .backend_config import BackendConfig
from .backend_specs import BY_TYPE, ENV_PRIORITY, SPECS, BackendSpec, spec_for
from .backend_specs import KNOWN_TYPES as SPEC_KNOWN_TYPES
from .headers_helper import HeadersHelper, headers_helper_for
from .pipeline_env import derive_signal_endpoint
from .plugin_config import normalize_temporality


def traces_url(endpoint: str) -> str:
    """``<base>/v1/traces`` from an OTLP base, a per-signal URL or a slash-terminated
    spelling: the one normalisation every plain OTLP resolver applies."""
    base = re.sub(r"/v1/(traces|metrics|logs)$", "", endpoint.strip().rstrip("/")).rstrip("/")
    return f"{base}/v1/traces"


def _set(name: str) -> bool:
    return bool(os.getenv(name, "").strip())


def vendor_credentials_without_opt_in() -> List[Tuple[str, List[str], Tuple[str, ...]]]:
    """Types whose vendor credentials are in the environment but whose
    ``OTEL_*`` opt-in is not: ``[(type, present_vendor_vars, opt_in_vars)]``.

    Env-var mode deliberately ignores these (``BackendSpec.env_opt_in``, #255);
    the caller turns the list into a one-line notice so the silence is
    explained (#259).
    """
    out: List[Tuple[str, List[str], Tuple[str, ...]]] = []
    for spec in SPECS:
        if not spec.env_opt_in or any(_set(name) for name in spec.env_opt_in):
            continue
        present: List[str] = []
        for group in spec.vendor_credentials:
            hit = next((name for name in group if _set(name)), None)
            if hit is None:
                present = []
                break
            present.append(hit)
        if present:
            out.append((spec.type, present, spec.env_opt_in))
    return out


def env_opt_in_hints() -> List[str]:
    """Human-readable version of :func:`vendor_credentials_without_opt_in`."""
    hints: List[str] = []
    for backend_type, present, opt_in in vendor_credentials_without_opt_in():
        label = BY_TYPE[backend_type].display_name
        hints.append(
            f"{' and '.join(present)} {'is' if len(present) == 1 else 'are'} set, but env-var mode "
            f"only exports to {label} when one of {', '.join(opt_in)} is also set "
            f"(or {backend_type} is listed under backends:); not exporting."
        )
    return hints


class SignalTarget(NamedTuple):
    """Where one signal's exporter sends and what it sends it with. ``headers``
    already include what ``headers_helper`` minted; the helper itself rides
    along so the exporter's session can re-mint them on a 401/403 (#483)."""

    endpoint: str
    headers: Optional[Dict[str, str]]
    headers_helper: Optional[HeadersHelper] = None


# The OTLP signals in pipeline order; ``supports_<signal>`` /
# ``<signal>_endpoint`` / ``<signal>_headers`` on :class:`_ResolvedBackend`.
SIGNALS = ("traces", "metrics", "logs")


@dataclass
class _ResolvedBackend:
    """A backend ready to wire into the OTLP pipeline.

    ``headers`` may already include backend-specific auth (e.g. Langfuse
    Basic Auth, SigNoz ingestion key); :meth:`target` merges them over the
    global ``config.headers`` when the pipeline constructs each exporter.
    """

    type: str
    endpoint: str
    display_name: str = "OTLP"
    headers: Optional[Dict[str, str]] = None
    metrics_headers: Optional[Dict[str, str]] = None
    logs_headers: Optional[Dict[str, str]] = None
    # Full per-signal URLs when a backend keeps its signals on different
    # hosts or paths (VictoriaMetrics' three stores, #366, or an entry's own
    # ``metrics_endpoint`` / ``logs_endpoint``, #607); ``None`` means derive
    # ``/v1/metrics`` / ``/v1/logs`` from the traces URL (gRPC: the one target).
    metrics_endpoint: Optional[str] = None
    logs_endpoint: Optional[str] = None
    supports_traces: bool = True
    supports_metrics: bool = True
    supports_logs: bool = False
    resource_attributes: Optional[Dict[str, str]] = None
    # Per-backend log settings from the entry's ``logs:`` mapping (#266).
    log_overrides: Optional[Dict[str, Any]] = None
    # ``cumulative`` / ``delta`` for this backend's metric reader; ``None`` =
    # the top-level ``metrics_temporality`` or the SDK default (#233).
    metrics_temporality: Optional[str] = None
    # Whether the session span keeps its token roll-up on the way
    # to this backend; ``False`` strips it for this exporter only (#327).
    root_usage: bool = True
    # The entry's ``headers_helper`` (#483), shared by the three signals'
    # exporters so one process mints for all and one cache serves them.
    headers_helper: Optional[HeadersHelper] = None
    # The OTLP transport and its TLS settings (#469); ``grpc`` only on a
    # generic ``type: otlp`` entry. :func:`otlp_transport.create_exporter`
    # picks the exporter class and channel credentials from these.
    protocol: str = "http/protobuf"
    insecure: Optional[bool] = None
    certificate_file: Optional[str] = None
    client_key_file: Optional[str] = None
    client_certificate_file: Optional[str] = None
    # Per signal, the read/write mode (2.0, :mod:`modes`); the ``supports_*``
    # flags above are its write half.
    modes: Dict[str, str] = dc_field(default_factory=dict)

    def writes_anything(self) -> bool:
        """Whether the pipeline exports any signal to this backend."""
        return bool(self.enabled_signals())

    def is_off(self) -> bool:
        """Neither exported to nor read, judged on the signals the type takes:
        a Jaeger entry with ``traces: false`` is off, although the metrics and
        logs it never had still resolve to the read half of the default."""
        takes = [s for s, taken in signal_support(self.type).items() if taken]
        return not self.writes_anything() and _modes.overall(self.modes, takes) == _modes.OFF

    def target(self, signal: str, global_headers: Optional[Dict[str, str]] = None) -> SignalTarget:
        """The endpoint and headers to build ``signal``'s exporter with.

        Headers: the global ``headers:`` first, this backend's own on top, so
        on a conflict the backend wins (its headers carry resolver-built auth
        such as Langfuse's ``Authorization`` or ``x-honeycomb-team``, which a
        global header must never clobber), then what ``headers_helper``
        minted on top of both: the helper is the live credential (#483); its
        first run happens here, so a helper that fails skips the entry at
        init. ``metrics_headers`` / ``logs_headers`` set, even empty, replace
        ``headers`` for that signal: GreptimeDB's trace pipeline header must
        not reach the other signals (#363). ``None`` when nothing is
        configured; the pipeline then builds the exporter inside
        :func:`pipeline_env.without_otlp_header_env` so the SDK cannot fill
        the gap from the shell (#472).

        Endpoint: the per-signal URL when the backend names one (#366), else
        ``/v1/<signal>`` next to the traces URL; a gRPC backend serves every
        signal on the one target (#469).
        """
        own = self.headers
        endpoint = self.endpoint
        if signal != "traces":
            per_signal = getattr(self, f"{signal}_headers")
            own = per_signal if per_signal is not None else own
            endpoint = getattr(self, f"{signal}_endpoint") or (
                self.endpoint
                if self.protocol == "grpc"
                else derive_signal_endpoint(self.endpoint, signal)
            )
        merged: Dict[str, str] = dict(global_headers or {})
        merged.update(own or {})
        if self.headers_helper is not None:
            merged.update(self.headers_helper.headers())
        return SignalTarget(endpoint, merged or None, self.headers_helper)

    def enabled_signals(self) -> Tuple[str, ...]:
        """The signals this backend receives, in :data:`SIGNALS` order."""
        return tuple(s for s in SIGNALS if getattr(self, f"supports_{s}"))

    def describe_signals(self) -> str:
        """The startup banner's suffix, leading space included: ``""`` when
        traces and metrics are on, else the exported signals named (``"
        (traces only)"``, ``" (traces + logs)"``, ``" (metrics only)"``,
        ``" (logs only)"``, ``" (metrics + logs)"``), and ``" (read only:
        nothing exported)"`` for a backend that exports nothing (#608)."""
        if not self.supports_traces:
            exported = [s for s in ("metrics", "logs") if getattr(self, f"supports_{s}")]
            if not exported:
                return " (read only: nothing exported)"
            return f" ({exported[0]} only)" if len(exported) == 1 else " (metrics + logs)"
        if self.supports_metrics:
            return ""
        return " (traces + logs)" if self.supports_logs else " (traces only)"


@dataclass
class _Wire:
    """What a resolver decides for one entry: where each signal goes and the
    headers it carries. :func:`resolve` adds everything the manifest knows."""

    endpoint: str
    headers: Optional[Dict[str, str]] = None
    metrics_headers: Optional[Dict[str, str]] = None
    logs_headers: Optional[Dict[str, str]] = None
    metrics_endpoint: Optional[str] = None
    logs_endpoint: Optional[str] = None
    resource_attributes: Optional[Dict[str, str]] = None


# ── Shared helpers ─────────────────────────────────────────────────────────


@dataclass(frozen=True)
class SecretChoice:
    """Which source supplied a credential: ``inline`` (the entry), ``env``
    (the entry's ``<field>_env``), ``fallback`` (a vendor env var) or ``None``
    (nothing set); ``env_name`` is the variable read for the last two."""

    value: Optional[str] = None
    origin: Optional[str] = None
    env_name: Optional[str] = None


def choose_secret(
    inline: Optional[str],
    env_name: Optional[str],
    fallback_envs: Sequence[str],
) -> SecretChoice:
    """The first available secret: inline > named env > fallback envs. The
    one precedence rule the resolvers and the Settings tab share."""
    if inline:
        v = inline.strip()
        if v:
            return SecretChoice(v, "inline")
    if env_name:
        v = os.getenv(env_name, "").strip()
        if v:
            return SecretChoice(v, "env", env_name)
    for name in fallback_envs:
        v = os.getenv(name, "").strip()
        if v:
            return SecretChoice(v, "fallback", name)
    return SecretChoice()


def _secret(bc: BackendConfig, spec: BackendSpec, field: str) -> Optional[str]:
    """``bc.<field>``, else the variable ``bc.<field>_env`` names, else the
    spec's fallback variables for the field (``BackendSpec.credentials``)."""
    return choose_secret(
        getattr(bc, field), getattr(bc, f"{field}_env", None), spec.fallback_envs(field)
    ).value


def _basic_auth(bc: BackendConfig, spec: BackendSpec) -> Optional[str]:
    """``Basic <base64 user:password>`` when both resolve, else ``None``."""
    user = _secret(bc, spec, "user")
    pw = _secret(bc, spec, "password")
    if user and pw:
        return "Basic " + base64.b64encode(f"{user}:{pw}".encode()).decode()
    return None


def _has_helper(bc: BackendConfig) -> bool:
    """Whether the entry names a ``headers_helper``: the helper mints the auth
    header itself, so a resolver that requires a static credential accepts the
    entry without one and leaves its header out (#583)."""
    return bool((bc.headers_helper or "").strip())


def helper_stands_in_for_credential(bc: BackendConfig) -> bool:
    """Whether the entry resolves only because its ``headers_helper`` mints the
    auth header: the same entry without the helper is refused. False for a
    type whose credential is optional (OpenLIT, SigNoz OSS, a Basic-auth proxy
    in front of VictoriaTraces): there the helper may print a tenant or routing
    header and nothing says it authenticates. The helper is not run."""
    if not _has_helper(bc):
        return False
    try:
        resolve(dataclasses.replace(bc, headers_helper=None, headers_helper_timeout_ms=None))
    except ValueError:
        return True
    return False


def _endpoint(bc: BackendConfig, spec: BackendSpec) -> str:
    """The entry's ``endpoint``, else ``spec.endpoint_env`` and the vendor
    fallbacks, else the host for ``region`` when the spec has several, else
    ``spec.default_endpoint``; ``""`` when nothing names one. An unknown
    region is an error unless the spec has a default host for it."""
    ep = bc.endpoint or ""
    names = ((spec.endpoint_env,) if spec.endpoint_env else ()) + spec.endpoint_env_fallbacks
    for name in names:
        ep = ep or os.getenv(name, "")
    if not ep and spec.region_endpoints:
        region = (bc.region or "us").strip().lower()
        ep = spec.region_endpoints.get(region) or spec.default_endpoint or ""
        if not ep:
            raise ValueError(
                f"{spec.type} region must be one of {sorted(spec.region_endpoints)}, "
                f"got {bc.region!r}"
            )
    return (ep or spec.default_endpoint or "").strip()


def _required_endpoint(bc: BackendConfig, spec: BackendSpec) -> str:
    ep = _endpoint(bc, spec)
    if not ep:
        hint = f" (or set {spec.endpoint_env})" if spec.endpoint_env else ""
        raise ValueError(f"{spec.type} requires endpoint{hint}")
    return ep


def _auth_header(bc: BackendConfig, spec: BackendSpec) -> Dict[str, str]:
    """The one header ``spec.auth`` describes, or ``{}`` when nothing resolves
    and the header is optional or the entry's ``headers_helper`` mints it."""
    auth = spec.auth
    if auth is None:
        return {}
    if auth.scheme == "Basic":
        value = _basic_auth(bc, spec)
    else:
        value = _secret(bc, spec, auth.field)
        if value and auth.scheme:
            value = f"{auth.scheme} {value}"
    if value:
        return {auth.name: value}
    if auth.required and not _has_helper(bc):
        names = " / ".join(spec.fallback_envs(auth.field))
        raise ValueError(
            f"{spec.type} requires {auth.field} / {auth.field}_env"
            + (f" (or set {names})" if names else "")
        )
    return {}


# ── Per-backend resolvers ──────────────────────────────────────────────────


def _resolve_plain(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """A plain OTLP/HTTP type: the endpoint (required unless the spec has a
    default host), normalised to ``/v1/traces`` when the spec says so, and the
    one auth header the spec declares; the entry's ``headers`` win."""
    ep = _required_endpoint(bc, spec)
    if spec.normalize_endpoint:
        ep = traces_url(ep)
    headers = _auth_header(bc, spec)
    headers.update(bc.headers or {})
    return _Wire(ep, headers or None)


_LANGFUSE_OTEL_PATH = "/api/public/otel"


def langfuse_traces_url(endpoint: str) -> str:
    """Normalise a Langfuse ``endpoint`` to the full OTLP traces URL.

    The OTLP/HTTP span exporter posts to exactly the URL it is given, so a
    Langfuse endpoint must end in ``/api/public/otel/v1/traces``. Accept the
    three forms people actually write and complete them:

    * ``https://host`` / ``https://host/`` → ``https://host/api/public/otel/v1/traces``
    * ``https://host/api/public/otel``     → ``…/api/public/otel/v1/traces``
    * ``https://host/api/public/otel/v1/traces`` → unchanged

    Before this, a root URL or the ``/api/public/otel`` form (the one the docs
    used to show) posted to the wrong path and every export died with a 405
    that only the ``opentelemetry`` logger saw.
    """
    ep = endpoint.strip().rstrip("/")
    if ep.endswith("/v1/traces"):
        return ep
    if ep.endswith(_LANGFUSE_OTEL_PATH):
        return ep + "/v1/traces"
    parsed = urllib.parse.urlsplit(ep)
    if parsed.path in ("", "/"):
        return ep + _LANGFUSE_OTEL_PATH + "/v1/traces"
    # Some other path (a reverse proxy prefix): trust it but complete the
    # standard suffix if it is missing.
    return ep + "/v1/traces"


def _resolve_langfuse(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    pub = _secret(bc, spec, "public_key")
    sec = _secret(bc, spec, "secret_key")
    if not (pub and sec) and not _has_helper(bc):
        raise ValueError("langfuse requires public_key and secret_key")
    ep = _endpoint(bc, spec)
    if not ep:
        base = (bc.base_url or os.getenv("LANGFUSE_BASE_URL", "")).strip().rstrip("/")
        root = base if base else "https://cloud.langfuse.com"
        ep = f"{root}/api/public/otel/v1/traces"
    ep = langfuse_traces_url(ep)
    headers = {"x-langfuse-ingestion-version": "4"}
    if pub and sec:
        auth = base64.b64encode(f"{pub}:{sec}".encode()).decode()
        headers["Authorization"] = f"Basic {auth}"
    headers.update(bc.headers or {})
    return _Wire(ep, headers)


# GreptimeDB's OTLP prefix and the pipeline its trace ingest requires.
_GREPTIME_OTLP_PREFIX = "/v1/otlp"
_GREPTIME_TRACE_PIPELINE = "greptime_trace_v1"
_GREPTIME_PIPELINE_HEADER = "X-Greptime-Pipeline-Name"


def _resolve_greptime(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve a GreptimeDB backend (standalone or cluster, OTLP/HTTP, all three
    signals).

    GreptimeDB ingests OTLP under ``/v1/otlp``: ``/v1/otlp/v1/traces``,
    ``/v1/otlp/v1/metrics`` and ``/v1/otlp/v1/logs`` on its HTTP port (4000
    upstream, 4398 in the bundled stack). ``endpoint`` is required (no default
    host); a bare origin, the ``/v1/otlp`` prefix or any of the three full URLs
    all resolve to the traces URL, and :meth:`_ResolvedBackend.target`
    derives the other two from it.

    Headers: traces **must** carry ``X-Greptime-Pipeline-Name:
    greptime_trace_v1`` (the only pipeline the trace model accepts; without it
    the batch is rejected). Metrics and logs do not take it (a pipeline name on
    the logs route would select a log pipeline of that name), so they get their
    own header sets; a pipeline header under ``headers:`` replaces the default on
    traces and is kept off the other two. ``db`` / ``db_env`` (fallback ``OTEL_GREPTIME_DB``) sets
    ``X-Greptime-DB-Name``; unset means the server default, ``public``. Basic
    auth from ``user`` + ``password`` (fallbacks ``OTEL_GREPTIME_USER`` /
    ``OTEL_GREPTIME_PASSWORD``) when the server runs with a user provider;
    omitted entirely when neither resolves, which is what a local stack wants.

    Signals: traces, metrics and logs all on by default. GreptimeDB stores
    cumulative and delta points as sent (no preset) and rejects exponential
    histograms, which the plugin does not emit by default.
    """
    ep = _required_endpoint(bc, spec).rstrip("/")
    ep = re.sub(r"/v1/(traces|metrics|logs)$", "", ep).rstrip("/")
    if ep.endswith(_GREPTIME_OTLP_PREFIX):
        ep = ep[: -len(_GREPTIME_OTLP_PREFIX)].rstrip("/")
    ep = f"{ep}{_GREPTIME_OTLP_PREFIX}/v1/traces"

    common: Dict[str, str] = {}
    db = _secret(bc, spec, "db")
    if db:
        common["X-Greptime-DB-Name"] = db
    basic = _basic_auth(bc, spec)
    if basic:
        common["Authorization"] = basic
    # A user-supplied pipeline header (another trace model, e.g. v2) replaces
    # the default on traces and, like the default, never reaches metrics or
    # logs (#606); header names match case-insensitively.
    pipeline = _GREPTIME_TRACE_PIPELINE
    for name, value in (bc.headers or {}).items():
        if name.lower() == _GREPTIME_PIPELINE_HEADER.lower():
            pipeline = value
        else:
            common[name] = value
    trace_headers = {_GREPTIME_PIPELINE_HEADER: pipeline, **common}
    return _Wire(ep, trace_headers, metrics_headers=dict(common), logs_headers=dict(common))


_VICTORIA_TRACES_PATH = "/insert/opentelemetry/v1/traces"
_VICTORIA_METRICS_PATH = "/opentelemetry/v1/metrics"
_VICTORIA_LOGS_PATH = "/insert/opentelemetry/v1/logs"


def _victoria_url(raw: str, path: str) -> str:
    """An origin, or the full ingest URL, of one Victoria store → that store's
    OTLP URL. Any ``/insert/opentelemetry/v1/<signal>``, ``/opentelemetry/v1/<signal>``
    or ``/v1/<signal>`` tail is replaced by the store's own path."""
    base = re.sub(r"(/insert)?(/opentelemetry)?/v1/(traces|metrics|logs)$", "", raw.rstrip("/"))
    return f"{base.rstrip('/')}{path}"


def _resolve_victoria(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve the VictoriaMetrics family: VictoriaTraces, VictoriaMetrics and
    VictoriaLogs, three single-binary stores with one OTLP/HTTP route each.

    ``endpoint`` is VictoriaTraces (``:10428``, traces land on
    ``/insert/opentelemetry/v1/traces``); ``metrics_endpoint`` is
    VictoriaMetrics (``:8428``, ``/opentelemetry/v1/metrics``) and
    ``logs_endpoint`` VictoriaLogs (``:9428``, ``/insert/opentelemetry/v1/logs``).
    Each takes an origin or the full URL, also via ``OTEL_VICTORIA_ENDPOINT``,
    ``OTEL_VICTORIA_METRICS_ENDPOINT`` and ``OTEL_VICTORIA_LOGS_ENDPOINT``. The
    three stores are separate processes, so a signal whose store is not named
    is simply off: there is no host to derive it on (``resolve()`` reads that
    from the per-signal endpoints, ``signals_from_resolver``).

    Headers: none upstream. Basic auth from ``user`` + ``password`` (fallbacks
    ``OTEL_VICTORIA_USER`` / ``OTEL_VICTORIA_PASSWORD``) when the stores run
    with ``-httpAuth.*``. Logs carry ``VL-Stream-Fields: service.name`` so
    VictoriaLogs keys its streams on the service, not on every resource
    attribute (``service.instance.id`` changes with every Hermes process);
    ``headers`` can override it.

    Signals: traces on; metrics and logs on when their store is named.
    VictoriaMetrics stores cumulative points natively (no preset); exponential
    histograms become its ``vmrange`` histograms.
    """
    ep = _endpoint(bc, spec)
    if not ep:
        raise ValueError(
            "victoria requires endpoint (VictoriaTraces; or set OTEL_VICTORIA_ENDPOINT)"
        )
    traces = _victoria_url(ep, _VICTORIA_TRACES_PATH)
    m_ep = (bc.metrics_endpoint or os.getenv(spec.metrics_endpoint_env or "", "")).strip()
    l_ep = (bc.logs_endpoint or os.getenv(spec.logs_endpoint_env or "", "")).strip()
    metrics_url = _victoria_url(m_ep, _VICTORIA_METRICS_PATH) if m_ep else None
    logs_url = _victoria_url(l_ep, _VICTORIA_LOGS_PATH) if l_ep else None

    if bc.metrics is True and not metrics_url:
        raise ValueError("victoria metrics need metrics_endpoint (VictoriaMetrics)")
    if bc.logs is True and not logs_url:
        raise ValueError("victoria logs need logs_endpoint (VictoriaLogs)")

    common: Dict[str, str] = {}
    basic = _basic_auth(bc, spec)
    if basic:
        common["Authorization"] = basic
    common.update(bc.headers or {})
    log_headers = {"VL-Stream-Fields": "service.name", **common}
    return _Wire(
        traces,
        dict(common),
        metrics_headers=dict(common),
        logs_headers=log_headers,
        metrics_endpoint=metrics_url,
        logs_endpoint=logs_url,
    )


_AGENTA_OTLP_PATH = "/api/otlp/v1/traces"


def _resolve_agenta(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve an Agenta backend (self-hosted or Agenta Cloud, traces only).

    Agenta ingests OTLP traces at ``/api/otlp/v1/traces`` (protobuf only) and
    nothing else: no metrics or logs routes. ``endpoint`` is the origin of a
    self-hosted stack (``http://localhost:3060`` for the bundled one), or the
    full ingest URL; without one the cloud host for ``region`` (``us`` default,
    ``eu``) is used, so a cloud key alone is enough.

    Auth: ``Authorization: ApiKey <project key>`` from ``api_key`` /
    ``api_key_env`` (fallbacks ``OTEL_AGENTA_API_KEY``, ``AGENTA_API_KEY``, the
    SDK's variable). The key is scoped to one project and routes the spans
    there; a missing key skips the entry at startup instead of a 401 per batch.

    Signals: traces only.
    """
    ep = re.sub(r"(/api)?(/otlp)?(/v1/traces)?/?$", "", _endpoint(bc, spec).rstrip("/"))
    ep = f"{ep}{_AGENTA_OTLP_PATH}"
    key = _secret(bc, spec, "api_key")
    if not key and not _has_helper(bc):
        raise ValueError(
            "agenta requires api_key / api_key_env (a project API key; or set OTEL_AGENTA_API_KEY)"
        )
    headers: Dict[str, str] = {"Authorization": f"ApiKey {key}"} if key else {}
    headers.update(bc.headers or {})
    return _Wire(ep, headers)


def openobserve_traces_url(endpoint: str, org: str) -> str:
    """The OpenObserve traces URL for ``endpoint``: a bare origin (empty or
    ``/`` path) becomes ``<origin>/api/<org>/v1/traces``, since the exporter
    posts to exactly the URL it is given and the origin answers 405 (#582);
    any URL with a path is kept as given."""
    ep = endpoint.strip()
    parts = urllib.parse.urlsplit(ep)
    if parts.path.strip("/"):
        return ep
    return urllib.parse.urlunsplit(
        (parts.scheme, parts.netloc, f"/api/{org}/v1/traces", parts.query, "")
    )


def _resolve_openobserve(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve OpenObserve (all-in-one traces/metrics/logs backend).

    Auth model: HTTP Basic using the admin email + password (or any user
    created in the UI), plus an optional ``stream-name`` header that
    routes ingested data into a named stream (defaults to ``default``).
    The endpoint URL embeds the org in its path, e.g.
    ``http://localhost:5080/api/default/v1/traces``; a bare origin is
    completed with ``org`` (``OTEL_OPENOBSERVE_ORG``, default ``default``).
    An entry with a ``headers_helper`` needs no user/password: the helper
    mints ``Authorization`` (#583).
    """
    org = (bc.org or os.getenv("OTEL_OPENOBSERVE_ORG", "") or "default").strip()
    ep = openobserve_traces_url(_required_endpoint(bc, spec), org)
    basic = _basic_auth(bc, spec)
    if not basic and not _has_helper(bc):
        raise ValueError("openobserve requires user and password")
    stream = (bc.stream_name or os.getenv("OTEL_OPENOBSERVE_STREAM", "") or "default").strip()
    headers: Dict[str, str] = {"stream-name": stream}
    if basic:
        headers["Authorization"] = basic
    headers.update(bc.headers or {})
    return _Wire(ep, headers)


def _resolve_parseable(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve Parseable direct OTLP/HTTP ingest for all three signals."""
    ep = _required_endpoint(bc, spec)
    key = _secret(bc, spec, "api_key")
    if not key and not _has_helper(bc):
        raise ValueError("parseable requires api_key")

    traces_dataset = (
        bc.traces_dataset or os.getenv("PARSEABLE_TRACES_DATASET", "") or "hermes-traces"
    ).strip()
    metrics_dataset = (
        bc.metrics_dataset or os.getenv("PARSEABLE_METRICS_DATASET", "") or "hermes-metrics"
    ).strip()
    logs_dataset = (
        bc.logs_dataset or os.getenv("PARSEABLE_LOGS_DATASET", "") or "hermes-logs"
    ).strip()

    common = {"X-API-Key": key} if key else {}
    trace_headers = {**common, "X-P-Stream": traces_dataset, "X-P-Log-Source": "otel-traces"}
    metric_headers = {**common, "X-P-Stream": metrics_dataset, "X-P-Log-Source": "otel-metrics"}
    log_headers = {**common, "X-P-Stream": logs_dataset, "X-P-Log-Source": "otel-logs"}
    for signal_headers in (trace_headers, metric_headers, log_headers):
        signal_headers.update(bc.headers or {})
    return _Wire(ep, trace_headers, metrics_headers=metric_headers, logs_headers=log_headers)


def _resolve_honeycomb(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve Honeycomb (SaaS, OTLP/HTTP — traces + metrics + logs).

    Auth model: the API key travels in the ``x-honeycomb-team`` header. An
    optional ``dataset`` is sent as ``x-honeycomb-dataset``; ``region``
    (``us``|``eu``) selects the base endpoint when one isn't given explicitly.

    Endpoint: defaults to the US ingest host (or EU for ``region: eu``) with the
    ``/v1/traces`` suffix the OTLP pipeline expects (``spec.region_endpoints``).
    :meth:`_ResolvedBackend.target` rewrites that suffix to ``/v1/metrics`` and
    ``/v1/logs``, which matches Honeycomb's per-signal path scheme exactly.

    Dataset routing: ``x-honeycomb-dataset`` is honored only by Honeycomb
    Classic keys (where it's required for every signal). Modern "Environments"
    keys ignore it — traces route by ``service.name`` and metrics go to the
    environment's default ``Metrics`` dataset (verified live; see
    ``website/docs/backends/honeycomb.md``). The plugin sends ``dataset`` on
    all three exporters via one merged header set, which is correct for
    Classic and a harmless no-op for modern keys; leave ``dataset`` unset on a
    modern key.
    """
    key = _secret(bc, spec, "api_key")
    if not key and not _has_helper(bc):
        raise ValueError(
            "honeycomb requires api_key (or set OTEL_HONEYCOMB_API_KEY / HONEYCOMB_API_KEY)"
        )
    ep = _endpoint(bc, spec)
    headers: Dict[str, str] = {"x-honeycomb-team": key} if key else {}
    dataset = (bc.dataset or "").strip()
    if dataset:
        headers["x-honeycomb-dataset"] = dataset
    headers.update(bc.headers or {})
    return _Wire(ep, headers)


def _langsmith_traces_url(ep: str) -> str:
    """``.../otel/v1/traces`` from an API base, an ``/otel`` base or a full URL.

    ``LANGSMITH_ENDPOINT`` is the SDK's API base (``https://api.smith.langchain.com``);
    the OTLP routes live under ``/otel`` on the same host."""
    base = re.sub(r"/v1/(traces|metrics|logs)$", "", ep.strip().rstrip("/")).rstrip("/")
    if not base.endswith("/otel"):
        base = f"{base}/otel"
    return f"{base}/v1/traces"


def _resolve_datadog(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve Datadog (SaaS or FedRAMP site, OTLP/HTTP — traces + metrics + logs).

    Auth: the API key travels in ``dd-api-key`` on every signal. Traces also
    carry ``dd-otlp-source: llmobs`` so they land in Agent Observability; the
    metric and log intakes do not read that header, so it goes on traces only.

    Endpoint: the site host for ``region`` (``us`` / ``us1`` default, ``us3``,
    ``us5``, ``eu``, ``ap1``, ``ap2``, ``uk1``, ``gov``) with ``/v1/traces``; the
    pipeline derives ``/v1/metrics`` and ``/v1/logs`` from it. Metrics use
    delta temporality (the spec's preset): Datadog's metric intake rejects
    cumulative points.
    """
    key = _secret(bc, spec, "api_key")
    if not key and not _has_helper(bc):
        raise ValueError("datadog requires api_key (or set OTEL_DATADOG_API_KEY / DD_API_KEY)")
    ep = _endpoint(bc, spec)
    extra = dict(bc.headers or {})
    common: Dict[str, str] = {"dd-api-key": key} if key else {}
    trace_headers = {**common, "dd-otlp-source": "llmobs", **extra}
    signal_headers = {**common, **extra}
    return _Wire(
        ep,
        trace_headers or None,
        metrics_headers=signal_headers or None,
        logs_headers=signal_headers or None,
    )


def _resolve_langsmith(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve LangSmith (SaaS, OTLP/HTTP — traces only).

    LangSmith accepts OTLP traces at ``<api base>/otel/v1/traces`` with the
    API key in ``x-api-key`` and the target project in ``Langsmith-Project``.
    Until 1.26 the plugin drove LangSmith's run-tree HTTP API instead, selected
    by ``LANGSMITH_TRACING=true`` and outside the ``backends:`` fan-out; that
    path is gone (#415) and ``LANGSMITH_TRACING`` selects nothing. The vendor
    variables (``LANGSMITH_API_KEY``, ``LANGSMITH_PROJECT``,
    ``LANGSMITH_ENDPOINT``) still fill in values once the entry or the
    ``OTEL_LANGSMITH_*`` opt-in names the backend (#255). ``region`` (``us``
    default, ``eu``) picks the host when no endpoint is given.
    """
    key = _secret(bc, spec, "api_key")
    if not key and not _has_helper(bc):
        raise ValueError(
            "langsmith requires api_key (or set OTEL_LANGSMITH_API_KEY / LANGSMITH_API_KEY)"
        )
    ep = _langsmith_traces_url(_endpoint(bc, spec))
    headers: Dict[str, str] = {"x-api-key": key} if key else {}
    project = _secret(bc, spec, "project")
    if project:
        headers["Langsmith-Project"] = project
    headers.update(bc.headers or {})
    return _Wire(ep, headers)


# Valid data-stream name component (Elastic's own rule for
# ``data_stream.dataset`` / ``data_stream.namespace``): lowercase letters,
# digits, '_' and '.', at most 100 characters. '-' is NOT allowed — a full
# stream name is ``<type>-<dataset>-<namespace>`` and is split on '-', so a
# '-' inside a component would make the name unparseable; EDOT silently
# rewrites it to '_'. Dots are fine and Elastic uses them itself
# (``generic.otel``); the collector's ``otel`` mapping mode appends ``.otel``
# to whatever dataset is sent, so ``dataset: hermes_otel`` lands in
# ``traces-hermes_otel.otel-<namespace>``.
_ELASTIC_DS_COMPONENT = re.compile(r"[a-z0-9_.]{1,100}")


def _resolve_elastic(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve an Elastic OTLP backend (Elastic Cloud mOTLP or self-hosted EDOT).

    Auth model: Elastic's managed OTLP endpoint (mOTLP) authenticates with an
    API key in the standard ``Authorization`` header, but with the ``ApiKey``
    scheme — ``Authorization: ApiKey <key>`` — not ``Bearer``. A key is
    optional: a self-hosted EDOT Collector on your own network typically runs
    without auth, so when no key resolves the header is omitted entirely.

    Endpoint: required (no default) — Elastic's is either the cloud project's
    mOTLP URL (``https://<hash>.apm.<region>.gcp.elastic-cloud.com:443``, one
    endpoint for all signals) or your EDOT Collector's OTLP/HTTP address. A
    bare base URL is given the ``/v1/traces`` suffix the pipeline expects;
    :meth:`_ResolvedBackend.target` derives the ``/v1/metrics`` and
    ``/v1/logs`` variants from it. Endpoint and header are the plain rules
    (``spec.normalize_endpoint`` / ``spec.auth``).

    Data streams: optional ``dataset`` / ``namespace`` fields are copied to
    the ``data_stream.dataset`` / ``data_stream.namespace`` Resource
    attributes, which Elasticsearch data-stream routing keys off. When unset,
    Elastic defaults the dataset per signal (``traces``, ``metrics``,
    ``logs``). Both attributes land on the plugin's single shared Resource,
    so every configured backend receives them; two elastic entries with
    different values conflict at init.
    """
    wire = _resolve_plain(bc, spec)
    resource_attrs: Dict[str, str] = {}
    for field, attr in (("dataset", "data_stream.dataset"), ("namespace", "data_stream.namespace")):
        value = getattr(bc, field)
        if not value:
            continue
        if not _ELASTIC_DS_COMPONENT.fullmatch(value):
            raise ValueError(
                f"elastic {field} {value!r} is not a valid data-stream component "
                "(lowercase letters, digits, '_' and '.' only, no '-'; max 100 chars)"
            )
        resource_attrs[attr] = value
    return dataclasses.replace(wire, resource_attributes=resource_attrs or None)


def _resolve_mlflow(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve an MLflow tracking server (OTLP/HTTP traces only, MLflow >= 3.6).

    MLflow ingests spans at ``/v1/traces`` and routes them by the mandatory
    ``x-mlflow-experiment-id`` header (400 without it). ``experiment_id``
    defaults to ``"0"``, the built-in Default experiment, and can come from
    ``experiment_id_env`` / ``OTEL_MLFLOW_EXPERIMENT_ID`` /
    ``MLFLOW_EXPERIMENT_ID``. ``workspace`` adds ``X-MLFLOW-WORKSPACE``.

    Auth: optional. A tracking token from ``api_key`` / ``api_key_env`` /
    ``OTEL_MLFLOW_API_KEY`` / ``MLFLOW_TRACKING_TOKEN`` travels as
    ``Authorization: Bearer <token>``; a plain local server needs none.

    Signals: traces only. The server has no ``/v1/metrics`` or ``/v1/logs``
    router (404), so both default off; MLflow derives token usage and cost
    from the span attributes itself.
    """
    ep = traces_url(_required_endpoint(bc, spec))
    experiment = _secret(bc, spec, "experiment_id")
    headers: Dict[str, str] = {"x-mlflow-experiment-id": str(experiment or "0").strip()}
    workspace = (bc.workspace or "").strip()
    if workspace:
        headers["X-MLFLOW-WORKSPACE"] = workspace
    token = _secret(bc, spec, "api_key")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    headers.update(bc.headers or {})
    return _Wire(ep, headers)


_OPIK_OTEL_PATH = "/api/v1/private/otel"


def _opik_traces_url(endpoint: str) -> str:
    """Normalise an Opik ``endpoint`` to the full OTLP traces URL.

    Opik ingests on a vendor path, ``<base>/api/v1/private/otel/v1/traces``.
    Accept the forms people write (the UI base, the SDK's ``…/api`` URL
    override, the ``…/api/v1/private/otel`` prefix, or the full traces URL)
    and complete them.
    """
    ep = endpoint.strip().rstrip("/")
    ep = re.sub(r"/v1/(traces|metrics|logs)$", "", ep).rstrip("/")
    if ep.endswith(_OPIK_OTEL_PATH):
        return ep + "/v1/traces"
    if ep.endswith("/api"):
        return ep + "/v1/private/otel/v1/traces"
    return ep + _OPIK_OTEL_PATH + "/v1/traces"


def _resolve_opik(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve Comet Opik (cloud or self-hosted, OTLP/HTTP traces only).

    Endpoint: the Opik base URL (self-host ``http://localhost:5173``, cloud
    ``https://www.comet.com/opik``) or any of the forms ``_opik_traces_url``
    accepts; defaults to the cloud host when unset. Also via
    ``OTEL_OPIK_ENDPOINT`` or the SDK's ``OPIK_URL_OVERRIDE``.

    Headers: cloud needs ``Authorization: <api key>`` (the bare key, no
    ``Bearer``) and ``Comet-Workspace``; ``projectName`` picks the project on
    both editions and falls back to Opik's "Default Project" when absent. A
    self-hosted deployment works without any of them, so every header is
    optional and omitted when nothing resolves. Values come from ``api_key`` /
    ``api_key_env`` / ``OTEL_OPIK_API_KEY`` / ``OPIK_API_KEY``, ``workspace`` /
    ``OPIK_WORKSPACE`` and ``project`` / ``project_env`` / ``OPIK_PROJECT_NAME``.

    Signals: traces only. The backend resource declares ``/traces`` alone;
    ``/metrics`` and ``/logs`` under the same prefix answer 404.
    """
    ep = _opik_traces_url(_endpoint(bc, spec))
    headers: Dict[str, str] = {}
    key = _secret(bc, spec, "api_key")
    if key:
        headers["Authorization"] = key
    workspace = _secret(bc, spec, "workspace")
    if workspace:
        headers["Comet-Workspace"] = workspace
    project = _secret(bc, spec, "project")
    if project:
        headers["projectName"] = project
    headers.update(bc.headers or {})
    return _Wire(ep, headers)


_LANGWATCH_OTEL_PATH = "/api/otel"


def _langwatch_traces_url(endpoint: str) -> str:
    """Normalise a LangWatch ``endpoint`` to the full OTLP traces URL.

    LangWatch serves OTLP under ``/api/otel``: accept the base URL, the
    ``/api/otel`` prefix, or a full per-signal URL, and complete to
    ``<base>/api/otel/v1/traces`` (metrics and logs are derived from it).
    """
    ep = endpoint.strip().rstrip("/")
    ep = re.sub(r"/v1/(traces|metrics|logs)$", "", ep).rstrip("/")
    if not ep.endswith(_LANGWATCH_OTEL_PATH):
        ep = ep + _LANGWATCH_OTEL_PATH
    return ep + "/v1/traces"


def _resolve_langwatch(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve LangWatch (cloud or self-hosted, OTLP/HTTP, all three signals).

    Endpoint: the LangWatch base (self-host ``http://localhost:5560``, cloud
    ``https://app.langwatch.ai``, the default) or any form
    ``_langwatch_traces_url`` accepts. Also via ``OTEL_LANGWATCH_ENDPOINT`` or
    the SDK's ``LANGWATCH_ENDPOINT``.

    Auth: a project API key (``sk-lw-…``) is required and travels as
    ``Authorization: Bearer <key>`` (``api_key`` / ``api_key_env`` /
    ``OTEL_LANGWATCH_API_KEY`` / ``LANGWATCH_API_KEY``). A service key needs
    ``X-Project-Id`` as well: ``project`` / ``project_env`` /
    ``LANGWATCH_PROJECT_ID``.

    Signals: traces, metrics and logs all on (``/api/otel/v1/{traces,metrics,
    logs}`` exist and store; verified against the compose stack).
    """
    key = _secret(bc, spec, "api_key")
    if not key and not _has_helper(bc):
        raise ValueError(
            "langwatch requires api_key (or set OTEL_LANGWATCH_API_KEY / LANGWATCH_API_KEY)"
        )
    ep = _langwatch_traces_url(_endpoint(bc, spec))
    headers: Dict[str, str] = {"Authorization": f"Bearer {key}"} if key else {}
    project = _secret(bc, spec, "project")
    if project:
        headers["X-Project-Id"] = project
    headers.update(bc.headers or {})
    return _Wire(ep, headers)


def _resolve_latitude(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve Latitude (cloud ingest or self-hosted ingest service, traces only).

    Endpoint: the ingest service base, ``http://localhost:3002`` for the
    bundled stack, or the cloud ``https://ingest.latitude.so`` (the default).
    Also via ``OTEL_LATITUDE_ENDPOINT`` / ``LATITUDE_INGEST_URL``. A bare base
    gets ``/v1/traces``.

    Auth and routing: ``Authorization: Bearer <api key>`` (``api_key`` /
    ``api_key_env`` / ``OTEL_LATITUDE_API_KEY`` / ``LATITUDE_API_KEY``) and the
    mandatory ``X-Latitude-Project`` header from ``project`` / ``project_env``
    / ``LATITUDE_PROJECT``: spans without a project are rejected, so both are
    required here and a missing one skips the entry at startup with a clear
    message.

    Signals: traces only (the ingest service has /v1/traces and health
    routes only).
    """
    key = _secret(bc, spec, "api_key")
    if not key and not _has_helper(bc):
        raise ValueError(
            "latitude requires api_key (or set OTEL_LATITUDE_API_KEY / LATITUDE_API_KEY)"
        )
    project = _secret(bc, spec, "project")
    if not project:
        raise ValueError(
            "latitude requires project (the project slug for X-Latitude-Project; "
            "or set LATITUDE_PROJECT)"
        )
    ep = traces_url(_endpoint(bc, spec))
    headers: Dict[str, str] = {"X-Latitude-Project": project}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    headers.update(bc.headers or {})
    return _Wire(ep, headers)


_WEAVE_DEFAULT_ENDPOINT = "https://trace.wandb.ai/otel/v1/traces"


def _weave_endpoint_from_base(base_url: Optional[str]) -> str:
    """Build Weave's OTLP traces endpoint from a W&B base URL."""
    base = (base_url or "").strip().rstrip("/")
    if not base:
        return _WEAVE_DEFAULT_ENDPOINT
    if base.endswith("/v1/traces"):
        return base
    if base.endswith("/otel") or base.endswith("/traces/otel"):
        return f"{base}/v1/traces"
    if "trace.wandb.ai" in base:
        return f"{base}/otel/v1/traces"
    # Dedicated Cloud / Self-Managed use the org host plus the /traces prefix.
    return f"{base}/traces/otel/v1/traces"


def _resolve_weave(bc: BackendConfig, spec: BackendSpec) -> _Wire:
    """Resolve W&B Weave's dedicated OTLP trace ingest endpoint.

    Weave authenticates trace ingest with the ``wandb-api-key`` header and
    routes spans by OTel Resource attributes: ``wandb.entity`` and
    ``wandb.project``. The latter can be supplied either on this backend entry
    (``entity`` / ``project``) or globally via ``resource_attributes``.
    """
    key = _secret(bc, spec, "api_key")
    if not key and not _has_helper(bc):
        raise ValueError("weave requires api_key (or set OTEL_WEAVE_API_KEY / WANDB_API_KEY)")
    ep = _endpoint(bc, spec)
    if not ep:
        ep = _weave_endpoint_from_base(
            bc.base_url or os.getenv("OTEL_WEAVE_BASE_URL", "") or os.getenv("WANDB_BASE_URL", "")
        )
    headers: Dict[str, str] = {"wandb-api-key": key} if key else {}
    headers.update(bc.headers or {})

    resource_attrs: Dict[str, str] = {}
    entity = _secret(bc, spec, "entity")
    project = _secret(bc, spec, "project")
    if entity:
        resource_attrs["wandb.entity"] = entity
    if project:
        resource_attrs["wandb.project"] = project
    return _Wire(ep, headers, resource_attributes=resource_attrs or None)


#: Types with bespoke URL or header rules; every other type is ``_resolve_plain``.
_RESOLVERS: Dict[str, Callable[[BackendConfig, BackendSpec], _Wire]] = {
    "langsmith": _resolve_langsmith,
    "langfuse": _resolve_langfuse,
    "greptime": _resolve_greptime,
    "victoria": _resolve_victoria,
    "agenta": _resolve_agenta,
    "openobserve": _resolve_openobserve,
    "parseable": _resolve_parseable,
    "honeycomb": _resolve_honeycomb,
    "datadog": _resolve_datadog,
    "weave": _resolve_weave,
    "elastic": _resolve_elastic,
    "mlflow": _resolve_mlflow,
    "opik": _resolve_opik,
    "langwatch": _resolve_langwatch,
    "latitude": _resolve_latitude,
}


# ── Public API ─────────────────────────────────────────────────────────────


#: Canonical types and their aliases (``hyperdx`` → ``clickstack``).
KNOWN_TYPES = SPEC_KNOWN_TYPES
assert KNOWN_TYPES >= frozenset(_RESOLVERS), sorted(frozenset(_RESOLVERS) - KNOWN_TYPES)


def display_name(backend_type: str) -> str:
    """The human name of a backend type (``signoz`` → ``SigNoz``); an alias names
    its canonical type (``hyperdx`` → ``ClickStack``)."""
    spec = spec_for(backend_type)
    if spec is not None:
        return spec.display_name
    t = (backend_type or "").strip().lower()
    return t.capitalize() or "OTLP"


def signal_support(backend_type: str) -> Dict[str, bool]:
    """Which OTLP signals a backend type accepts when the entry sets no override:
    every type takes traces; ``metrics`` and ``logs`` are the spec's. An explicit
    ``traces`` / ``metrics`` / ``logs`` on the entry still wins over this table,
    which is what the Settings tab uses to tell "off because unsupported" from
    "off by choice".
    """
    spec = spec_for(backend_type)
    if spec is None:
        return {"traces": True, "metrics": True, "logs": False}
    return {"traces": True, "metrics": spec.metrics, "logs": spec.logs}


def signal_modes(bc: BackendConfig, default_mode: Optional[str] = None) -> Dict[str, str]:
    """Per signal, the entry's read/write mode (:mod:`modes`): its per-signal
    value (a mode, or the 1.x boolean), else its ``mode``, else ``default_mode``
    (the top-level ``mode``). A signal the type does not take by default is
    exported only when the entry names it."""
    spec = spec_for(bc.type)
    support = signal_support(spec.type if spec is not None else bc.type or "")
    overrides = {
        s: (getattr(bc, f"{s}_mode", None) or getattr(bc, s, None)) for s in _modes.SIGNALS
    }
    return _modes.entry_modes(bc.mode, overrides, default_mode, support)


def _signals(
    bc: BackendConfig,
    spec: Optional[BackendSpec],
    wire: Optional[_Wire],
    default_mode: Optional[str] = None,
) -> Dict[str, bool]:
    """Which signals the entry exports: those whose mode writes
    (:func:`signal_modes`). For a ``signals_from_resolver`` type a signal is
    also off when the resolver named no endpoint for it (Victoria: the store
    is not configured)."""
    modes = signal_modes(bc, default_mode)
    out = {s: _modes.writes(modes[s]) for s in _modes.SIGNALS}
    if wire is not None and spec is not None and spec.signals_from_resolver:
        out["metrics"] = out["metrics"] and wire.metrics_endpoint is not None
        out["logs"] = out["logs"] and wire.logs_endpoint is not None
    return out


def signals_for(bc: BackendConfig, default_mode: Optional[str] = None) -> Dict[str, bool]:
    """Which signals this entry exports (:func:`_signals`). A type whose
    resolver decides (Victoria: a signal is on only when its store is named)
    is asked; if that entry cannot resolve, the plain rule answers."""
    spec = spec_for(bc.type)
    wire = None
    if spec is not None and spec.signals_from_resolver:
        try:
            wire = _RESOLVERS.get(spec.type, _resolve_plain)(bc, spec)
        except ValueError:
            pass
    return _signals(bc, spec, wire, default_mode)


_SDK_TEMPORALITY_ENV = "OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE"


def _entry_temporality(bc: BackendConfig, *, warn: bool = True) -> Tuple[Optional[str], str]:
    """The entry's own ``metrics_temporality`` (validated), else the type's preset."""
    t = (bc.type or "").strip().lower()
    entry = normalize_temporality(
        bc.metrics_temporality, where=f"backends[{bc.name or t}].metrics_temporality", warn=warn
    )
    if entry:
        return entry, "entry"
    spec = spec_for(t)
    if spec is not None and spec.temporality:
        return spec.temporality, "type preset"
    return None, ""


def temporality_for(bc: BackendConfig, top_level: Optional[str]) -> Tuple[str, str]:
    """``(temporality, which rule set it)`` for this backend's metric reader:
    the entry, the type preset, the top-level ``metrics_temporality``, the
    SDK's own env var, or the SDK default (``cumulative``)."""
    value, source = _entry_temporality(bc, warn=False)
    if value:
        return value, source
    if top_level:
        return str(top_level).strip().lower(), "top-level metrics_temporality"
    # With no preference passed, the OTLP exporter reads the SDK's own env var.
    env_pref = os.getenv(_SDK_TEMPORALITY_ENV, "").strip().lower()
    if env_pref:
        return env_pref, _SDK_TEMPORALITY_ENV
    return "cumulative", "SDK default"


def _entry_endpoint(raw: Optional[str]) -> Optional[str]:
    """An entry's ``metrics_endpoint`` / ``logs_endpoint``, stripped; ``None``
    when unset or blank."""
    value = (raw or "").strip()
    return value or None


def resolve(bc: BackendConfig, default_mode: Optional[str] = None) -> _ResolvedBackend:
    """Resolve a declared ``BackendConfig`` into a ready-to-wire backend.

    The resolver builds the endpoint and headers; an entry's own
    ``metrics_endpoint`` / ``logs_endpoint`` is used verbatim for that signal
    when the resolver sets none (every type but Victoria, gRPC included, #607).
    The display name, signals,
    temporality and root-usage presets come from the type's
    :class:`BackendSpec` (an explicit field on the entry wins). An alias
    (``hyperdx``) resolves as its canonical type. Raises :class:`ValueError`
    if required fields are missing or the backend type is unknown.
    """
    spec = spec_for(bc.type)
    if spec is None:
        raise ValueError(f"unknown backend type {bc.type!r}")
    if bc.protocol not in ("http/protobuf", "grpc"):
        raise ValueError(f"unsupported OTLP protocol {bc.protocol!r}; use http/protobuf or grpc")
    if bc.protocol == "grpc" and spec.type != "otlp":
        raise ValueError("protocol: grpc requires a generic type: otlp backend")
    if bc.protocol == "grpc" and (bc.headers_helper or "").strip():
        # The 401/403 re-mint rides the HTTP exporter's requests session;
        # a gRPC channel has none, so a helper's token would silently expire.
        raise ValueError("headers_helper needs protocol: http/protobuf; gRPC cannot refresh it")
    wire = _RESOLVERS.get(spec.type, _resolve_plain)(bc, spec)
    signals = _signals(bc, spec, wire, default_mode)
    return _ResolvedBackend(
        modes=signal_modes(bc, default_mode),
        type=spec.type,
        endpoint=wire.endpoint,
        display_name=bc.name or spec.display_name,
        headers=wire.headers,
        metrics_headers=wire.metrics_headers,
        logs_headers=wire.logs_headers,
        metrics_endpoint=wire.metrics_endpoint or _entry_endpoint(bc.metrics_endpoint),
        logs_endpoint=wire.logs_endpoint or _entry_endpoint(bc.logs_endpoint),
        supports_traces=signals["traces"],
        supports_metrics=signals["metrics"],
        supports_logs=signals["logs"],
        resource_attributes=wire.resource_attributes,
        log_overrides=dict(bc.log_overrides) if bc.log_overrides else None,
        metrics_temporality=_entry_temporality(bc)[0],
        root_usage=bc.root_usage if bc.root_usage is not None else spec.root_usage,
        headers_helper=headers_helper_for(bc),
        protocol=bc.protocol,
        insecure=bc.insecure,
        certificate_file=bc.certificate_file,
        client_key_file=bc.client_key_file,
        client_certificate_file=bc.client_certificate_file,
    )


def resolve_from_env(default_mode: Optional[str] = None) -> Optional[_ResolvedBackend]:
    """Try each backend in ``ENV_PRIORITY`` order; return the first one whose
    required env vars are fully satisfied (a type with an ``env_opt_in`` needs
    one of those variables set first, #255). Returns ``None`` when no backend
    qualifies — the caller should then log a helpful message.
    """
    for backend_type in ENV_PRIORITY:
        spec = BY_TYPE[backend_type]
        if spec.env_opt_in and not any(_set(name) for name in spec.env_opt_in):
            continue
        try:
            rb = resolve(BackendConfig(type=backend_type), default_mode)
        except ValueError:
            continue
        # No ``resource_attributes`` overlay in env-var mode: a type that routes
        # by resource attributes must find them in the environment too.
        if not spec.missing_resource_attributes(rb.resource_attributes or {}):
            return rb
    return None
