"""Where the query CLI reads from: the local store or a dashboard adapter (#215).

:class:`LocalSource` wraps the SQLite local store, :class:`BackendSource` a
dashboard adapter (Phoenix, Langfuse, Jaeger, …) behind the same seven methods,
so the commands in :mod:`hermes_otel.query_cli` do not care which one answers.
A backend's OTLP JSON is turned into local-store-shaped span dicts here, with
the package's decoders (``dashboard/backends/shapes.py``), so every command
renders both sources through one code path.

Only the standard library is needed for the local store. The adapters need
``pyyaml`` to read the config file, which :func:`_import_backends` checks
before touching them.
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

from . import semconv as _sc
from .coerce import optional_number
from .local_store import LocalStore, _default_db_path
from .local_summary import span_kind
from .severity import python_level

#: The name of the local store as a source (``--source``, the UI's source id).
LOCAL_SOURCE = "local"


class CliError(Exception):
    """A user-facing failure; ``query_cli.main`` prints it and returns 1."""


# ── span normalisation ────────────────────────────────────────────────────


def spans_from_otlp(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    """The adapters' ``{"batches": [...]}`` trace → local-store-shaped span dicts."""
    # Imported here, not at the top: the backends package imports every adapter
    # and (when installed) fastapi, ~0.3 s the local-store path does not pay for.
    from .dashboard.backends.shapes import otlp_attrs_to_dict, otlp_status

    spans: List[Dict[str, Any]] = []
    for batch in payload.get("batches") or payload.get("resourceSpans") or []:
        resource = otlp_attrs_to_dict((batch.get("resource") or {}).get("attributes"))
        for scope in batch.get("scopeSpans") or []:
            for sp in scope.get("spans") or []:
                start = int(sp.get("startTimeUnixNano") or 0)
                end = int(sp.get("endTimeUnixNano") or 0)
                status = sp.get("status") or {}
                # Tempo returns the enum name (``STATUS_CODE_OK``); ``otlp_status``
                # normalises int and name alike.
                code = otlp_status(status.get("code") if isinstance(status, dict) else None)
                attrs = otlp_attrs_to_dict(sp.get("attributes"))
                if resource.get("service.name") and "service.name" not in attrs:
                    attrs["service.name"] = resource["service.name"]
                spans.append(
                    {
                        "trace_id": sp.get("traceId"),
                        "span_id": sp.get("spanId"),
                        "parent_span_id": sp.get("parentSpanId") or None,
                        "name": sp.get("name") or "",
                        "start_time_unix_nano": start,
                        "end_time_unix_nano": end,
                        "duration_ms": (end - start) / 1e6 if start and end else None,
                        "status": {2: "ERROR", 1: "OK"}.get(code.get("code"), "UNSET"),
                        "status_message": (
                            status.get("message") if isinstance(status, dict) else None
                        ),
                        "attributes": attrs,
                    }
                )
    return spans


def trace_row_from_card(card: Dict[str, Any]) -> Dict[str, Any]:
    """A search card (``{"traces": [...]}`` item) → the ``summarize_trace`` shape."""
    from .dashboard.backends.shapes import otlp_attrs_to_dict  # see spans_from_otlp

    attrs: Dict[str, Any] = {}
    for ss in card.get("spanSets") or []:
        for sp in ss.get("spans") or []:
            attrs.update(otlp_attrs_to_dict(sp.get("attributes")))
    start = int(card.get("startTimeUnixNano") or 0)
    dur = optional_number(card.get("durationMs")) or 0.0
    return {
        "traceId": card.get("traceID") or card.get("traceId"),
        "rootName": card.get("rootTraceName") or "",
        "rootKind": span_kind(card.get("rootTraceName") or "", attrs),
        "service": card.get("rootServiceName") or attrs.get("service.name") or "hermes",
        "startNs": start,
        "endNs": start + int(dur * 1e6),
        "durationMs": dur,
        "spanCount": card.get("spanCount"),
        "model": _sc.first(attrs, _sc.MODEL_KEYS),
        "tokens": optional_number(_sc.first(attrs, _sc.TOTAL_TOKEN_KEYS)),
        "cost": optional_number(attrs.get(_sc.COST_KEY)),
        "error": str(attrs.get("status") or "").lower() == "error" or bool(attrs.get("error")),
        "session": _sc.first(attrs, _sc.SESSION_KEYS),
        "turn": optional_number(attrs.get("hermes.turn.number")),
        "turnCount": optional_number(attrs.get("hermes.session.turn_count")),
        "platform": attrs.get("hermes.platform"),
    }


def sessions_from_rows(rows: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Trace rows grouped into session rows, newest last activity first (#745).

    The Python twin of ``groupBySession`` in ``dashboard-ui/src/core/lib.ts``.
    A row with no session id (NeMo Relay's spans carry none) is a session of
    its own, keyed by its trace id and marked ``fromTrace`` so a view can say
    so. Tokens and cost are each row's turn totals, so nothing counts twice.
    A row's turns are its ``turnCount`` (the session span's
    ``hermes.session.turn_count``: with ``trace_scope: session`` one trace
    holds every turn), else one.
    """
    by: Dict[str, Dict[str, Any]] = {}
    for r in rows:
        tid = str(r.get("traceId") or "")
        sid = r.get("session")
        key = str(sid) if sid else tid
        if not key:
            continue
        start = int(r.get("startNs") or 0)
        end = int(r.get("endNs") or start)
        row = by.setdefault(
            key,
            {
                "session": key,
                "fromTrace": not sid,
                "turns": 0,
                "spans": 0,
                "errors": 0,
                "tokens": None,
                "cost": None,
                "toolCalls": None,
                "startNs": start,
                "endNs": end,
                "model": r.get("model"),
                "platform": r.get("platform"),
                "traceIds": [],
            },
        )
        row["turns"] += int(r.get("turnCount") or 0) or 1
        n = r.get("spanCount")
        row["spans"] = None if n is None or row["spans"] is None else row["spans"] + int(n)
        if r.get("error"):
            row["errors"] += 1
        for k in ("tokens", "cost"):
            if r.get(k) is not None:
                row[k] = (row[k] or 0) + r[k]
        row["startNs"] = min(row["startNs"], start)
        row["endNs"] = max(row["endNs"], end)
        row["traceIds"].append(tid)
    return sorted(by.values(), key=lambda x: x["endNs"], reverse=True)


# ── sources ───────────────────────────────────────────────────────────────


class LocalSource:
    """Queries over the SQLite local store."""

    label = "local"

    def __init__(self, store: LocalStore):
        self.store = store

    def traces(
        self, f: argparse.Namespace, start_ns: Optional[int], end_ns: Optional[int]
    ) -> List[Dict[str, Any]]:
        res = self.store.query_traces(
            start_ns=start_ns,
            end_ns=end_ns,
            session=f.session or None,
            status=f.status or None,
            name=f.name or None,
            text=f.text or None,
            limit=f.limit,
            min_duration_ms=f.min_duration or None,
            model=f.model or None,
            tool=f.tool or None,
        )
        return res.get("traces") or []

    def trace_spans(self, trace_id: str) -> List[Dict[str, Any]]:
        return self.store.trace(trace_id).get("spans") or []

    def trace_ids_with_prefix(
        self, prefix: str, start_ns: Optional[int], end_ns: Optional[int]
    ) -> List[Dict[str, Any]]:
        """Every stored trace whose id starts with ``prefix``; the window does not apply."""
        return self.store.trace_ids_with_prefix(prefix)

    def spans_for_traces(self, ids: Sequence[str]) -> Dict[str, List[Dict[str, Any]]]:
        return self.store.spans_for_traces(list(ids))

    def sessions(
        self, start_ns: Optional[int], end_ns: Optional[int], limit: int
    ) -> List[Dict[str, Any]]:
        return (
            self.store.sessions(start_ns=start_ns, end_ns=end_ns, limit=limit).get("sessions") or []
        )

    def metric_names(self, start_s: int, end_s: int) -> List[Dict[str, Any]]:
        return self.store.metric_names()

    def metric_buckets(
        self, name: str, start_s: int, end_s: int, bucket_s: int, group_by: Optional[str], agg: str
    ) -> Dict[str, Any]:
        return self.store.metric_buckets(
            name, int(start_s * 1e9), int(end_s * 1e9), bucket_s, group_by, agg
        )

    def logs(
        self, f: argparse.Namespace, start_ns: Optional[int], end_ns: Optional[int]
    ) -> List[Dict[str, Any]]:
        return self.store.query_logs(
            trace_id=f.trace or None,
            session=f.session or None,
            level_min=python_level(f.level, 0) or None,
            logger=f.logger or None,
            text=f.text or None,
            start_ns=start_ns,
            end_ns=end_ns,
            limit=f.limit,
            event_name=getattr(f, "event", None) or None,
            events_only=bool(getattr(f, "events_only", False)),
        )


def _import_backends():
    """The dashboard's ``backends`` package, imported the way ``plugin_api.py`` does.

    The tests replace this function on this module to inject fake adapters;
    ``query_cli`` calls it through the module for that reason.
    """
    from . import yaml_compat

    if not yaml_compat.available():
        raise CliError(
            "backend queries read the config file with a YAML library, which this interpreter lacks. "
            "Run the script with the interpreter Hermes uses (`hermes --version` prints the "
            "install directory; use its venv/bin/python) or `pip install pyyaml`."
        )
    # Relative to this package, never as a top-level ``backends`` module.
    from .dashboard import backends

    return backends


class BackendSource:
    """Queries through a dashboard adapter (Phoenix, Langfuse, Jaeger, …)."""

    def __init__(self, adapter: Any, label: str):
        self.adapter = adapter
        self.label = label

    def traces(
        self, f: argparse.Namespace, start_ns: Optional[int], end_ns: Optional[int]
    ) -> List[Dict[str, Any]]:
        backends = _import_backends()
        attr_equals: Dict[str, str] = {}
        if f.model:
            attr_equals["llm.model_name"] = f.model
        if f.session:
            attr_equals["hermes.session_id"] = f.session
        if f.tool:
            attr_equals["tool.name"] = f.tool
        sf = backends.base.StructuredFilter(
            name_regex=f.name or None,
            attr_equals=attr_equals,
            min_duration_ms=int(f.min_duration) if f.min_duration else None,
            status=f.status or None,
            free_text=f.text or None,
            roots_only=not f.tool,
        )
        start_s = int((start_ns or 0) / 1e9) or int(time.time() - 3600)
        end_s = int((end_ns or 0) / 1e9) or int(time.time())
        res = self.adapter.search(sf, start_s, end_s, f.limit)
        return [trace_row_from_card(c) for c in (res.get("traces") or [])]

    def trace_spans(self, trace_id: str) -> List[Dict[str, Any]]:
        return spans_from_otlp(self.adapter.get_trace(trace_id) or {})

    #: Traces listed to resolve a shortened id: a backend has no prefix lookup.
    PREFIX_SCAN_LIMIT = 500

    def trace_ids_with_prefix(
        self, prefix: str, start_ns: Optional[int], end_ns: Optional[int]
    ) -> List[Dict[str, Any]]:
        """Traces of the window whose id starts with ``prefix``.

        A backend looks a trace up by its whole id, so the prefix is matched
        against what a ``traces`` listing of the same window returns.
        """
        f = argparse.Namespace(
            session=None,
            status=None,
            name=None,
            text=None,
            limit=self.PREFIX_SCAN_LIMIT,
            min_duration=None,
            model=None,
            tool=None,
        )
        return [
            t
            for t in self.traces(f, start_ns, end_ns)
            if str(t.get("traceId") or "").lower().startswith(prefix)
        ]

    def spans_for_traces(self, ids: Sequence[str]) -> Dict[str, List[Dict[str, Any]]]:
        return {t: self.trace_spans(t) for t in ids}

    #: Traces read to build a backend's session list.
    SESSION_SCAN_LIMIT = 500

    def sessions(
        self, start_ns: Optional[int], end_ns: Optional[int], limit: int
    ) -> List[Dict[str, Any]]:
        """The window's trace rows grouped by session (a backend has no session
        index); a trace without a session id is its own session (#745)."""
        f = argparse.Namespace(
            session=None,
            status=None,
            name=None,
            text=None,
            limit=self.SESSION_SCAN_LIMIT,
            min_duration=None,
            model=None,
            tool=None,
        )
        return sessions_from_rows(self.traces(f, start_ns, end_ns))[: int(limit)]

    def metric_names(self, start_s: int, end_s: int) -> List[Dict[str, Any]]:
        if not getattr(self.adapter, "supports_metrics", False):
            raise CliError(f"backend {self.label!r} does not serve metrics; use the local store")
        return self.adapter.metric_names(start_s, end_s)

    def metric_buckets(
        self, name: str, start_s: int, end_s: int, bucket_s: int, group_by: Optional[str], agg: str
    ) -> Dict[str, Any]:
        if not getattr(self.adapter, "supports_metrics", False):
            raise CliError(f"backend {self.label!r} does not serve metrics; use the local store")
        return self.adapter.metrics_query(name, start_s, end_s, bucket_s, group_by, agg)

    def logs(
        self, f: argparse.Namespace, start_ns: Optional[int], end_ns: Optional[int]
    ) -> List[Dict[str, Any]]:
        if not getattr(self.adapter, "supports_logs", False):
            raise CliError(f"backend {self.label!r} does not serve logs; use the local store")
        backends = _import_backends()
        lf = backends.base.LogFilter(
            trace_id=f.trace or None,
            session=f.session or None,
            min_level=python_level(f.level, 0),
            logger=f.logger or None,
            text=f.text or None,
            event_name=getattr(f, "event", None) or None,
            events_only=bool(getattr(f, "events_only", False)),
        )
        start_s = int((start_ns or 0) / 1e9) or int(time.time() - 3600)
        end_s = int((end_ns or 0) / 1e9) or int(time.time())
        return self.adapter.logs_search(lf, start_s, end_s, f.limit)


def _check_local_store_readable() -> None:
    """Refuse the local store when its mode does not let the readers read it
    (``local_store.enabled: false`` or ``write_only``); ``--db`` bypasses this."""
    try:
        from .plugin_config import load_config_with_sources

        cfg = load_config_with_sources(warn=False)[0]
    except Exception:  # pragma: no cover: the defaults read the store
        return
    if not cfg.local_store_reads():
        raise CliError(
            f"the local store is {cfg.local_store_effective_mode()} (local_store.mode / "
            "local_store.enabled): the readers do not read it. Pass --db to read the file anyway."
        )


def open_local_store(db_path: Optional[str]) -> LocalStore:
    """The local store file for reading: ``--db``, else where the config puts
    it. Opened read-only: a reader never trims or migrates the file (2.0)."""
    try:
        from .local_store_registry import configured_path

        path = configured_path(db_path)
    except Exception:  # pragma: no cover
        path = db_path or _default_db_path()
    if not Path(path).exists():
        raise CliError(
            f"no local store at {path}. Run one Hermes turn with the plugin enabled, or set "
            "HERMES_OTEL_LOCAL_STORE_PATH / --db to the file (local_store.enabled must be true)."
        )
    return LocalStore(db_path=path, read_only=True)


def resolve_source(args: argparse.Namespace) -> Any:
    """``--source local`` (default) → :class:`LocalSource`, else a backend adapter.

    ``live``, the 1.x name of the local store, is refused with the new name
    rather than looked up as a backend called ``live``."""
    wanted = (getattr(args, "source", None) or LOCAL_SOURCE).strip()
    if wanted.lower() == "live":
        raise CliError("--source live was renamed in 2.0: use --source local (the local store)")
    if wanted.lower() == LOCAL_SOURCE:
        if not getattr(args, "db", None):
            _check_local_store_readable()
        return LocalSource(open_local_store(getattr(args, "db", None)))
    backends = _import_backends()
    try:
        adapter, configured, cfg_path, _pin = backends.resolve_adapter(wanted)
    except KeyError as e:
        raise CliError(f"no configured backend named {wanted!r}; configured: {e.args[0]}")
    if adapter is None:
        raise CliError(
            f"backend {wanted!r} has no query adapter; the local store or the backend UI are the options"
        )
    from .dashboard.backends import entry_modes

    modes = entry_modes(getattr(adapter, "cfg", None) or {})
    if not any(m in ("read_write", "read_only") for m in modes.values()):
        raise CliError(
            f"backend {wanted!r} is not readable (mode: {', '.join(f'{k} {v}' for k, v in modes.items())})"
        )
    return BackendSource(adapter, wanted)
