"""NeMo Relay's OTLP exporters as ``read_only`` backends (``relay_config``, 2.0).

NeMo Relay (Hermes' native telemetry) keeps its export settings in its own
``plugins.toml``. With ``relay_config: true`` (or a path) the readers (the
Dashboard tab, the Desktop page, ``otel.py``, the MCP query config) add one
``read_only`` backend entry per Relay trace endpoint, so the UI reads what
Relay wrote without the user repeating the endpoint and credentials. The
export pipeline never sees these entries: nothing is ever written to them.

What Relay's file says, and what it does not:

* ``[[components.config.opentelemetry.endpoints]]`` carries ``endpoint``,
  ``transport``, ``service_name``, ``type`` (the projection: ``openinference``,
  ``gen_ai``, not the backend kind), ``headers`` (inline values),
  ``header_env`` (header -> the NAME of an environment variable) and
  ``resource_attributes``.
* It names the address Relay sends to, never the kind of backend there or
  where its query API lives. The kind is inferred from the endpoint only where
  ingest and query share a host and port (Phoenix :6006, OpenObserve's
  ``/api/<org>/``, Langfuse's ``/api/public/otel``, Uptrace :14318); any other
  endpoint (a Collector or Jaeger on :4318, Tempo) is reported as "type not
  inferred" and the user adds a ``read_only`` entry by hand.

The file is found the way Hermes points Relay at it: ``HERMES_NEMO_RELAY_PLUGINS_TOML``
(set in the profile's ``.env`` by ``hermes migrate relay``), then the user file
(``$XDG_CONFIG_HOME/nemo-relay/plugins.toml`` or ``~/.config/nemo-relay/plugins.toml``),
then ``/etc/nemo-relay/plugins.toml``. Only that one file is read; Relay itself
merges the system file over the user file, which this reader does not.

No secret is stored or shown: ``header_env`` names are resolved from the
environment when an adapter is built, and the settings view reports only the
name, type, endpoint and mode of each entry. Needs ``tomllib`` (Python 3.11+,
which every Hermes release requires); on an older interpreter the option is
reported as unavailable.
"""

from __future__ import annotations

import base64
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlsplit

ENV_VAR = "HERMES_NEMO_RELAY_PLUGINS_TOML"
_ON = ("true", "1", "yes", "on")

#: endpoint -> backend type, for the backends whose read API shares the OTLP
#: ingest host and port (the only ones a Relay endpoint can stand for).
_PATH_RULES: Tuple[Tuple[str, str], ...] = (
    (r"/api/[^/]+/v1/(traces|logs|metrics)$", "openobserve"),
    (r"/api/public/otel(/v1/traces)?$", "langfuse"),
)
_PORT_RULES: Dict[int, str] = {6006: "phoenix", 5080: "openobserve", 14318: "uptrace"}

#: The ``service_name`` NeMo Relay exports under when its endpoint sets none
#: (``OpenTelemetryEndpointConfig.service_name`` in nemo_relay 0.11.3).
RELAY_DEFAULT_SERVICE = "unknown_service"


def infer_type(endpoint: str) -> Optional[str]:
    """The backend type a Relay endpoint points at, or ``None`` when the URL
    alone cannot tell (a generic collector port such as 4318)."""
    try:
        parts = urlsplit(endpoint)
    except ValueError:
        return None
    path = (parts.path or "").rstrip("/")
    for pattern, backend_type in _PATH_RULES:
        if re.search(pattern, path):
            return backend_type
    try:
        port = parts.port
    except ValueError:
        return None
    return _PORT_RULES.get(port) if port else None


def candidate_paths() -> List[Path]:
    """Where Relay's file is looked for, in order."""
    out: List[Path] = []
    env = os.environ.get(ENV_VAR, "").strip()
    if env:
        out.append(Path(env).expanduser())
    xdg = os.environ.get("XDG_CONFIG_HOME", "").strip()
    base = Path(xdg).expanduser() if xdg else Path.home() / ".config"
    out.append(base / "nemo-relay" / "plugins.toml")
    out.append(Path("/etc/nemo-relay/plugins.toml"))
    return out


def find_file(setting: Any) -> Tuple[Optional[Path], str]:
    """``(path, why)`` for a ``relay_config`` value: ``""`` is off, ``true``
    searches :func:`candidate_paths`, anything else is a path."""
    text = str(setting or "").strip()
    if not text or text.lower() in ("false", "0", "no", "off"):
        return None, "relay_config is not set"
    if text.lower() in _ON:
        for p in candidate_paths():
            if p.is_file():
                return p, f"found at {p}"
        looked = ", ".join(str(p) for p in candidate_paths())
        return None, f"no NeMo Relay plugins file found (looked at: {looked})"
    p = Path(text).expanduser()
    return (p, f"given as {p}") if p.is_file() else (None, f"relay_config file {p} does not exist")


def _load_toml(path: Path) -> Dict[str, Any]:
    try:
        import tomllib  # type: ignore[import-not-found]
    except ModuleNotFoundError as exc:  # Python < 3.11
        raise RuntimeError(
            "reading NeMo Relay's file needs Python 3.11 or newer (tomllib)"
        ) from exc
    with open(path, "rb") as fh:
        return tomllib.load(fh)


def trace_endpoints(doc: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Every trace endpoint of every enabled observability component, as written."""
    out: List[Dict[str, Any]] = []
    for comp in doc.get("components") or []:
        if not isinstance(comp, dict) or comp.get("kind") != "observability":
            continue
        if comp.get("enabled") is False:
            continue
        otel = ((comp.get("config") or {}).get("opentelemetry")) or {}
        if not isinstance(otel, dict) or otel.get("enabled") is False:
            continue
        for ep in otel.get("endpoints") or []:
            if isinstance(ep, dict) and isinstance(ep.get("endpoint"), str):
                out.append(ep)
    return out


def _basic_credentials(value: str) -> Optional[Tuple[str, str]]:
    """``(user, password)`` from a ``Basic <base64>`` header value, else ``None``."""
    m = re.match(r"^\s*basic\s+(\S+)\s*$", value or "", re.I)
    if not m:
        return None
    try:
        user, _, password = base64.b64decode(m.group(1)).decode("utf-8").partition(":")
    except Exception:
        return None
    return (user, password) if user and password else None


def _headers(ep: Dict[str, Any]) -> Tuple[Dict[str, str], List[str]]:
    """The endpoint's headers with ``header_env`` resolved; the names of
    variables that were not set come back in the second list."""
    headers = {str(k): str(v) for k, v in (ep.get("headers") or {}).items()}
    missing: List[str] = []
    for header, var in (ep.get("header_env") or {}).items():
        value = os.environ.get(str(var))
        if value:
            headers[str(header)] = value
        else:
            missing.append(str(var))
    return headers, missing


def entries_from_file(path: Path) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """``(entries, report)``: one ``read_only`` backend entry (the yaml shape
    the dashboard reads) per trace endpoint whose type could be inferred, and
    one report row per endpoint (name, endpoint, type or why not, mode).
    Credentials go only into the entries, never into the report."""
    doc = _load_toml(path)
    entries: List[Dict[str, Any]] = []
    report: List[Dict[str, Any]] = []
    for i, ep in enumerate(trace_endpoints(doc)):
        endpoint = ep["endpoint"]
        backend_type = infer_type(endpoint)
        name = f"relay-{backend_type or 'endpoint'}-{i + 1}"
        row: Dict[str, Any] = {
            "name": name,
            "endpoint": endpoint,
            "type": backend_type,
            "projection": ep.get("type"),
            "service_name": ep.get("service_name"),
            "mode": "read_only",
            "origin": "relay",
        }
        if backend_type is None:
            row["note"] = (
                "type not inferred from the endpoint; add a read_only backends: entry "
                "with this endpoint's query address and type"
            )
            report.append(row)
            continue
        headers, missing = _headers(ep)
        entry: Dict[str, Any] = {
            "type": backend_type,
            "name": name,
            "endpoint": endpoint,
            "mode": "read_only",
            "relay": True,
        }
        # Always set: without it the adapters fall back to hermes-otel's own
        # service.name and a Relay source would read hermes-otel's metrics.
        entry["service_name"] = str(ep.get("service_name") or RELAY_DEFAULT_SERVICE)
        if not ep.get("service_name"):
            row["service_name"] = RELAY_DEFAULT_SERVICE
            row["note"] = (
                f"no service_name in Relay's file: read as {RELAY_DEFAULT_SERVICE!r}, "
                "the name Relay exports under by default"
            )
        project = (ep.get("resource_attributes") or {}).get("openinference.project.name")
        if backend_type == "phoenix" and project:
            entry["project_name"] = str(project)
        if backend_type == "openobserve":
            stream = headers.pop("stream-name", None)
            if stream:
                entry["stream_name"] = stream
            creds = _basic_credentials(headers.pop("Authorization", ""))
            if creds:
                entry["user"], entry["password"] = creds
        if headers:
            entry["headers"] = headers
        if missing:
            unset = "environment variable(s) not set: " + ", ".join(missing)
            row["note"] = f"{row['note']}; {unset}" if row.get("note") else unset
        entries.append(entry)
        report.append(row)
    return entries, report


def load(setting: Any) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """``(entries, status)`` for a ``relay_config`` value. Never raises:
    a missing file, a parse error or an old interpreter is in ``status``."""
    path, why = find_file(setting)
    status: Dict[str, Any] = {"setting": str(setting or ""), "path": str(path) if path else None}
    if path is None:
        status["error" if str(setting or "").strip() else "note"] = why
        return [], status
    try:
        entries, report = entries_from_file(path)
    except Exception as exc:
        status["error"] = f"{path}: {type(exc).__name__}: {exc}"
        return [], status
    status["endpoints"] = report
    return entries, status


def relay_destinations(cfg: Any) -> List[Dict[str, Any]]:
    """The settings view's destination rows for ``cfg.relay_config`` (no secrets)."""
    setting = getattr(cfg, "relay_config", "") or ""
    if not str(setting).strip():
        return []
    _entries, status = load(setting)
    rows: List[Dict[str, Any]] = []
    for ep in status.get("endpoints") or []:
        inferred = ep.get("type") is not None
        rows.append(
            {
                "kind": "backend",
                "name": ep["name"],
                "type": ep.get("type") or "unknown",
                "enabled": inferred,
                "mode": "read_only",
                # read_only for every signal; which ones a reader can serve
                # is the adapter's (the Dashboard's /status says per entry).
                "signals": {
                    s: {"written": False, "readable": inferred}
                    for s in ("traces", "metrics", "logs")
                },
                "rows": None,
                "size_bytes": None,
                "path": ep.get("endpoint"),
                "origin": "relay",
                "note": ep.get("note"),
            }
        )
    if status.get("error"):
        rows.append(
            {
                "kind": "backend",
                "name": "relay_config",
                "type": "unknown",
                "enabled": False,
                "mode": "off",
                "signals": {},
                "rows": None,
                "size_bytes": None,
                "path": status.get("path"),
                "origin": "relay",
                "note": status["error"],
            }
        )
    return rows
