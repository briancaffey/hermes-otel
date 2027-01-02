"""The local-store routes of the dashboard tab (``/local/*``, #184).

The gateway writes turns into a SQLite file the dashboard opens in its own
process; these routes read it. ``plugin_api`` includes this router, so the
URLs are unchanged.
"""

from __future__ import annotations

import time
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query

from hermes_otel.dashboard.backends.paging import LOG_PAGE_SLACK, log_page
from hermes_otel.dashboard.route_helpers import check_bucket_count, plugin_module, window_ns
from hermes_otel.dashboard.theater import slim_all

router = APIRouter()


def _get_local_store():
    """Return the LocalStore for the request's Hermes home, or None.

    The dashboard runs in a SEPARATE process from the gateway: it opens the
    shared SQLite file itself (``create=True``) and reads what the gateway
    writes. The store follows the profile of the request (#70): a dashboard
    serving several profiles reads each one's own file. ``None`` when the
    plugin's local store (``hermes_otel.local_store_registry``) cannot be
    imported or the store cannot be created (:func:`_no_store_reason` says which).
    """
    mod = plugin_module("local_store_registry")
    if mod is None:
        return None
    if _unreadable_reason() is not None:
        return None
    return mod.get_local_store_for_home(create=True)


def _unreadable_reason() -> Optional[str]:
    """Why the readers must not open the local store (2.0 modes), else None:
    ``local_store.enabled: false`` or a ``write_only`` mode."""
    mod = plugin_module("plugin_config")
    if mod is None:
        return None
    try:
        cfg = mod.load_config_with_sources(warn=False)[0]
    except Exception:  # pragma: no cover: the defaults read the store
        return None
    if cfg.local_store_reads():
        return None
    mode = cfg.local_store_effective_mode()
    if mode == "off":
        return "the local store is switched off (local_store.enabled: false)"
    return f"the local store is {mode}: the readers do not open it (local_store.mode)"


def _no_store_reason() -> Dict[str, Any]:
    """Why :func:`_get_local_store` returned ``None``: the store is not
    readable in its mode, the module did not import, or it did and creating
    the store raised (#616)."""
    unreadable = _unreadable_reason()
    if unreadable is not None:
        return {"reason": unreadable, "readable": False}
    mod = plugin_module("local_store_registry")
    if mod is None:
        return {
            "reason": "the hermes_otel.local_store_registry module could not be imported by the dashboard"
        }
    failure = mod.create_error_for_home()
    if failure is None:
        return {"reason": "the local store could not be created"}
    path, error = failure
    return {"reason": f"the local store {path} could not be created: {error}", "path": path}


@router.get("/local/status")
def local_status() -> Dict[str, Any]:
    """Whether the local store can be read, and its current fill.

    ``live: false`` names the real cause: the ``hermes_otel.local_store_registry``
    module could not be imported, creating the store raised, or the file could
    not be opened or initialised (``open_error``). An empty but healthy store is ``live: true`` with zero
    rows; ``local_store_enabled: false`` on the gateway shows up as a store that
    never fills, which the Settings tab reports.
    """
    store = _get_local_store()
    if store is None:
        return {"live": False, **_no_store_reason()}
    stats = store.stats()
    if stats.get("open_error"):
        return {
            "live": False,
            "reason": f"local store {store.db_path} could not be opened: {stats['open_error']}",
            "path": store.db_path,
            **stats,
        }
    return {"live": True, "path": store.db_path, **stats}


@router.get("/local/spans")
def local_spans(
    since: int = Query(0, ge=0, description="Return items with seq > since"),
    limit: int = Query(500, ge=1, le=5000),
) -> Dict[str, Any]:
    store = _get_local_store()
    if store is None:
        return {"live": False, "spans": [], "cursor": 0}
    return {"live": True, "spans": store.spans(since=since, limit=limit), "cursor": store.cursor()}


@router.get("/local/metrics")
def local_metrics(
    since: int = Query(0, ge=0),
    limit: int = Query(2000, ge=1, le=10000),
) -> Dict[str, Any]:
    store = _get_local_store()
    if store is None:
        return {"live": False, "metrics": [], "cursor": 0}
    return {
        "live": True,
        "metrics": store.metrics(since=since, limit=limit),
        "cursor": store.cursor(),
    }


@router.get("/local/logs")
def local_logs(
    since: int = Query(0, ge=0),
    limit: int = Query(2000, ge=1, le=10000),
) -> Dict[str, Any]:
    store = _get_local_store()
    if store is None:
        return {"live": False, "logs": [], "cursor": 0}
    return {"live": True, "logs": store.logs(since=since, limit=limit), "cursor": store.cursor()}


# ── local store: server-side queries (#184) ───────────────────────────────
#
# The cursor endpoints above ship raw rows for the streaming views. These
# filter, group and bucket in SQLite so the browser gets one page of results
# (traces, sessions, buckets, log lines) instead of the whole buffer.


@router.get("/local/traces")
def local_traces(
    lookback_hours: float = Query(1.0, gt=0, le=8760),
    start_s: Optional[int] = Query(None, ge=0),
    end_s: Optional[int] = Query(None, ge=0),
    session: str = Query(""),
    status: str = Query("", description="'ok' or 'error'"),
    name: str = Query("", description="substring of a span name"),
    kind: str = Query("", description="agent, cron, tool, llm, api, subagent, approval"),
    text: str = Query("", description="substring anywhere in a span's attributes"),
    trace_id: str = Query(""),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    min_duration_ms: Optional[int] = Query(None, ge=0),
    model: str = Query("", description="substring of the model name"),
    tool: str = Query("", description="tool name (execute_tool <name> spans)"),
    before_ns: int = Query(
        0, ge=0, description="Keyset cursor: only traces that started strictly before this"
    ),
) -> Dict[str, Any]:
    """One row per trace, newest start first. Page with ``before_ns`` =
    the previous page's ``next_before_ns`` (``offset`` still works)."""
    store = _get_local_store()
    if store is None:
        return {"live": False, "traces": [], "total": 0, "has_more": False, "next_before_ns": None}
    start_ns, end_ns = window_ns(lookback_hours, start_s, end_s)
    out = store.query_traces(
        min_duration_ms=min_duration_ms or None,
        model=model.strip() or None,
        tool=tool.strip() or None,
        start_ns=start_ns,
        end_ns=end_ns,
        session=session.strip() or None,
        status=status.strip().lower() or None,
        name=name.strip() or None,
        kind=kind.strip().lower() or None,
        text=text.strip() or None,
        trace_id=trace_id.strip() or None,
        limit=limit,
        offset=offset,
        before_ns=before_ns or None,
    )
    return {"live": True, **out}


@router.get("/local/traces/{trace_id}")
def local_trace(trace_id: str) -> Dict[str, Any]:
    if not trace_id or not trace_id.replace("-", "").isalnum():
        raise HTTPException(status_code=400, detail="Invalid trace id")
    store = _get_local_store()
    if store is None:
        return {"live": False, "trace": None, "spans": []}
    out = store.trace(trace_id)
    if out["trace"] is None:
        raise HTTPException(status_code=404, detail="Trace not in the local store")
    return {"live": True, **out}


# ── local store: what is running now ──────────────────────────────────────


@router.get("/local/now")
def local_now() -> Dict[str, Any]:
    """Every span running at this moment, oldest first, in every process that
    writes this store. ``now_ns`` is the server's clock: a browser on another
    machine times a running span against it, not against its own."""
    store = _get_local_store()
    if store is None:
        return {"live": False, "open": [], "now_ns": time.time_ns()}
    return {"live": True, "open": slim_all(store.running()), "now_ns": time.time_ns()}


@router.get("/local/theater/{trace_id}")
def local_theater(
    trace_id: str,
    since: int = Query(0, ge=0, description="Only spans that finished after this cursor"),
    limit: int = Query(600, ge=1, le=2000),
) -> Dict[str, Any]:
    """One trace as it runs: the spans that finished since the last call, the
    ones running now, and the ``cursor`` for the next call. Long text is
    shortened and the conversation left out (``dashboard/theater.py``)."""
    if not trace_id or not trace_id.replace("-", "").isalnum():
        raise HTTPException(status_code=400, detail="Invalid trace id")
    store = _get_local_store()
    if store is None:
        return {"live": False, "spans": [], "open": [], "cursor": since, "now_ns": time.time_ns()}
    # The running ones first: a span that ends between the two reads is then in
    # both answers, and the reader keeps the finished one.
    running = store.running(trace_id)
    spans = store.trace_since(trace_id, since=since, limit=limit)
    return {
        "live": True,
        "spans": slim_all(spans),
        "open": slim_all(running),
        "cursor": max([since, *(int(s["seq"]) for s in spans)]),
        "now_ns": time.time_ns(),
    }


@router.get("/local/sessions")
def local_sessions(
    lookback_hours: float = Query(24.0, gt=0, le=8760),
    limit: int = Query(50, ge=1, le=500),
) -> Dict[str, Any]:
    store = _get_local_store()
    if store is None:
        return {"live": False, "sessions": []}
    start_ns, end_ns = window_ns(lookback_hours, None, None)
    return {"live": True, **store.sessions(start_ns=start_ns, end_ns=end_ns, limit=limit)}


@router.get("/local/metrics/names")
def local_metric_names() -> Dict[str, Any]:
    store = _get_local_store()
    if store is None:
        return {"live": False, "names": []}
    return {"live": True, "names": store.metric_names()}


@router.get("/local/metrics/query")
def local_metrics_query(
    name: str = Query(..., min_length=1),
    group_by: str = Query("", description="attribute to split series by"),
    agg: str = Query("sum", pattern="^(sum|count|avg|max|last)$"),
    lookback_hours: float = Query(1.0, gt=0, le=8760),
    start_s: Optional[int] = Query(None, ge=0),
    end_s: Optional[int] = Query(None, ge=0),
    bucket_s: int = Query(15, ge=1, le=86400),
) -> Dict[str, Any]:
    start_ns, end_ns = window_ns(lookback_hours, start_s, end_s)
    check_bucket_count(start_ns, end_ns, bucket_s)
    store = _get_local_store()
    if store is None:
        return {"live": False, "buckets": [], "series": {}}
    return {
        "live": True,
        **store.metric_buckets(
            name, start_ns, end_ns, bucket_s, group_by=group_by.strip() or None, agg=agg
        ),
    }


@router.get("/local/logs/search")
def local_logs_search(
    trace_id: str = Query(""),
    span_id: str = Query("", description="Only lines logged while this span was current"),
    session: str = Query(""),
    min_level: int = Query(0, ge=0, le=50),
    logger: str = Query(""),
    text: str = Query(""),
    lookback_hours: float = Query(1.0, gt=0, le=8760),
    limit: int = Query(300, ge=1, le=2000),
    before_ns: int = Query(0, ge=0),
    events_only: bool = Query(False, description="Only rows with an event_name (logs.events)"),
    event_name: str = Query("", description="Exactly this event (implies events_only)"),
    start_s: Optional[int] = Query(
        None, ge=0, description="Window start (unix s); overrides lookback"
    ),
    end_s: Optional[int] = Query(None, ge=0, description="Window end (unix s); default now"),
) -> Dict[str, Any]:
    store = _get_local_store()
    if store is None:
        return {"live": False, "logs": [], "next_before_ns": None, "has_more": False}
    start_ns, end_ns = window_ns(lookback_hours, start_s, end_s)
    rows = store.query_logs(
        trace_id=trace_id.strip() or None,
        span_id=span_id.strip() or None,
        session=session.strip() or None,
        level_min=min_level or None,
        logger=logger.strip() or None,
        text=text.strip() or None,
        start_ns=start_ns,
        end_ns=end_ns,
        limit=limit + LOG_PAGE_SLACK,
        before_ns=before_ns or None,
        events_only=events_only,
        event_name=event_name.strip() or None,
    )
    return {"live": True, **log_page(rows, limit)}


@router.get("/local/loggers")
def local_loggers() -> Dict[str, Any]:
    store = _get_local_store()
    if store is None:
        return {"live": False, "loggers": []}
    return {"live": True, "loggers": store.loggers()}
