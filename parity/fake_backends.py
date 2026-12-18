"""In-memory OpenObserve and Phoenix that answer the dashboard adapters' queries (#749).

The ``ui.*`` checks score what the hermes-otel Dashboard and Desktop show for a
recorded export, through the real adapter code (``search``, ``get_trace``,
``logs_search``, ``metrics_query``), without a backend. These fakes stand in
for the HTTP layer only: :class:`FakeOpenObserve` evaluates the small SQL
dialect the OpenObserve adapter writes over a list of stream rows, and
:class:`FakePhoenix` answers the Phoenix adapter's GraphQL documents over a
list of span nodes. Rows are rebuilt from a parity :class:`~parity.model.Export`
(attribute dots back to OpenObserve's underscores), so a fixture, a live export
and a synthetic test tree all go through the same path.

Only what the adapters send is understood; anything else raises, so a query
shape the fake does not know fails loudly instead of answering empty.
"""

from __future__ import annotations

import contextlib
import json
import re
from typing import Any, Callable, Dict, Iterable, Iterator, List, Mapping, Optional, Sequence

from .model import Export, LogRecord, Span

# ── rows rebuilt from an Export ─────────────────────────────────────────

_OO_STATUS = {"OK": 1, "ERROR": 2}
_OO_KIND = {"INTERNAL": "1", "SERVER": "2", "CLIENT": "3", "PRODUCER": "4", "CONSUMER": "5"}


def _col(key: str) -> str:
    return key.replace(".", "_")


def oo_span_rows(spans: Iterable[Span]) -> List[Dict[str, Any]]:
    """OpenObserve trace-stream rows for ``spans`` (the columns its ingest writes)."""
    rows = []
    for s in spans:
        start = int(s.start_ns or 0)
        end = int(s.end_ns or start)
        row: Dict[str, Any] = {_col(k): v for k, v in s.attributes.items() if v is not None}
        row.update(
            {
                "_timestamp": start // 1000,
                "trace_id": s.trace_id,
                "span_id": s.span_id,
                "reference_parent_span_id": s.parent_id or "",
                "operation_name": s.name,
                "start_time": start,
                "end_time": end,
                "duration": max(0, end - start) // 1000,
                "status_code": _OO_STATUS.get(s.status, 0),
                "status_message": "",
                "span_kind": _OO_KIND.get(str(s.kind or "INTERNAL"), "1"),
                "service_name": str(s.resource.get("service.name") or ""),
            }
        )
        rows.append(row)
    return rows


_MARK_KEYS = ("nemo_relay.mark.name", "nemo_relay_mark_name")


def oo_log_rows(logs: Iterable[LogRecord], service: str = "") -> List[Dict[str, Any]]:
    """OpenObserve log-stream rows for ``logs``. A record whose name came from
    Relay's mark attribute keeps it there, as OpenObserve stores it."""
    rows = []
    for r in logs:
        row: Dict[str, Any] = {_col(k): v for k, v in r.attributes.items() if v is not None}
        has_mark = any(k in r.attributes for k in _MARK_KEYS)
        row.update(
            {
                "_timestamp": int(r.time_ns or 0) // 1000,
                "trace_id": r.trace_id or "",
                "span_id": r.span_id or "",
                "severity": r.severity or "INFO",
                "instrumentation_library_name": r.logger or "",
                "service_name": service,
            }
        )
        if r.body not in (None, ""):
            row["body"] = r.body
        if r.name and not has_mark:
            row["event_name"] = r.name
        rows.append(row)
    return rows


def _iso(ns: int) -> str:
    from datetime import datetime, timezone

    return datetime.fromtimestamp(ns / 1e9, tz=timezone.utc).isoformat()


def phoenix_nodes(spans: Sequence[Span]) -> List[Dict[str, Any]]:
    """Phoenix ``Span`` nodes for an OpenInference view (``Export.oi_spans``)."""
    per_trace: Dict[str, int] = {}
    children: Dict[str, int] = {}
    for s in spans:
        per_trace[s.trace_id] = per_trace.get(s.trace_id, 0) + 1
        if s.parent_id:
            children[s.parent_id] = children.get(s.parent_id, 0) + 1
    nodes = []
    for s in spans:
        a = s.attributes
        start = int(s.start_ns or 0)
        end = int(s.end_ns or start)
        nodes.append(
            {
                "spanId": s.span_id,
                "name": s.name,
                "latencyMs": max(0, end - start) / 1e6,
                "statusCode": s.status,
                "statusMessage": "",
                "startTime": _iso(start),
                "endTime": _iso(end),
                "parentId": s.parent_id,
                "spanKind": str(a.get("openinference.span.kind") or "unknown").lower(),
                "attributes": json.dumps(a, default=str),
                "context": {"traceId": s.trace_id, "spanId": s.span_id},
                "input": {"value": a.get("input.value"), "mimeType": a.get("input.mime_type")},
                "output": {"value": a.get("output.value"), "mimeType": a.get("output.mime_type")},
                "tokenCountTotal": a.get("llm.token_count.total") or 0,
                "tokenCountPrompt": a.get("llm.token_count.prompt"),
                "tokenCountCompletion": a.get("llm.token_count.completion"),
                "numChildSpans": children.get(s.span_id, 0),
                "trace": {"numSpans": per_trace[s.trace_id]},
            }
        )
    return nodes


# ── a small SQL evaluator for the OpenObserve adapter ───────────────────

_TOKEN = re.compile(
    r"\s*(?:(?P<str>'(?:[^']|'')*')|(?P<num>-?\d+(?:\.\d+)?)|(?P<op>!=|>=|<=|=|<|>|\(|\)|,)"
    r"|(?P<word>[A-Za-z_][A-Za-z0-9_.]*|\"[^\"]+\"))"
)


def _tokens(text: str) -> List[tuple]:
    out, pos = [], 0
    text = text.strip()
    while pos < len(text):
        m = _TOKEN.match(text, pos)
        if not m or m.end() == pos:
            raise ValueError(f"fake OpenObserve cannot parse {text[pos:]!r}")
        pos = m.end()
        if m.group("str") is not None:
            out.append(("str", m.group("str")[1:-1].replace("''", "'")))
        elif m.group("num") is not None:
            num = m.group("num")
            out.append(("num", float(num) if "." in num else int(num)))
        elif m.group("op") is not None:
            out.append(("op", m.group("op")))
        else:
            out.append(("word", m.group("word").strip('"')))
    return out


def _like(pattern: str) -> "re.Pattern[str]":
    out, i = [], 0
    while i < len(pattern):
        c = pattern[i]
        if c == "\\" and i + 1 < len(pattern):
            out.append(re.escape(pattern[i + 1]))
            i += 2
            continue
        out.append(".*" if c == "%" else "." if c == "_" else re.escape(c))
        i += 1
    return re.compile("^" + "".join(out) + "$", re.DOTALL)


class _Where:
    """``expr := term (OR term)*``, ``term := factor (AND factor)*``."""

    def __init__(self, text: str):
        self.toks = _tokens(text)
        self.i = 0
        self.tree = self._expr()
        if self.i != len(self.toks):
            raise ValueError(f"fake OpenObserve: trailing tokens in {text!r}")

    def _peek(self, *words: str) -> bool:
        if self.i >= len(self.toks):
            return False
        kind, val = self.toks[self.i]
        return (kind == "word" and str(val).upper() in words) or (kind == "op" and val in words)

    def _take(self) -> tuple:
        tok = self.toks[self.i]
        self.i += 1
        return tok

    def _expr(self) -> Callable[[Mapping[str, Any]], bool]:
        parts = [self._term()]
        while self._peek("OR"):
            self._take()
            parts.append(self._term())
        return lambda r: any(p(r) for p in parts)

    def _term(self) -> Callable[[Mapping[str, Any]], bool]:
        parts = [self._factor()]
        while self._peek("AND"):
            self._take()
            parts.append(self._factor())
        return lambda r: all(p(r) for p in parts)

    def _value(self) -> Any:
        kind, val = self._take()
        if kind not in ("str", "num"):
            raise ValueError(f"fake OpenObserve: expected a value, got {val!r}")
        return val

    def _factor(self) -> Callable[[Mapping[str, Any]], bool]:
        if self._peek("NOT"):
            self._take()
            inner = self._factor()
            return lambda r: not inner(r)
        if self._peek("("):
            self._take()
            inner = self._expr()
            self._take()  # ")"
            return inner
        kind, left = self._take()
        if kind == "num":  # ``1=1``
            self._take()
            right = self._value()
            return lambda r: left == right
        col = str(left)
        if self._peek("IS"):
            self._take()
            negate = self._peek("NOT")
            if negate:
                self._take()
            self._take()  # NULL
            return lambda r: (r.get(col) is not None) if negate else (r.get(col) is None)
        if self._peek("LIKE"):
            self._take()
            pat = _like(self._value())
            return lambda r: r.get(col) is not None and bool(pat.match(str(r.get(col))))
        if self._peek("IN"):
            self._take()
            self._take()  # "("
            vals = [self._value()]
            while self._peek(","):
                self._take()
                vals.append(self._value())
            self._take()  # ")"
            return lambda r: r.get(col) in vals
        _, op = self._take()
        right = self._value()

        def cmp(r: Mapping[str, Any]) -> bool:
            v = r.get(col)
            if v is None:
                return False
            if isinstance(right, (int, float)) and not isinstance(v, (int, float)):
                try:
                    v = float(v)
                except (TypeError, ValueError):
                    return False
            if isinstance(right, str):
                v = str(v)
            return {
                "=": v == right,
                "!=": v != right,
                ">=": v >= right,
                "<=": v <= right,
                ">": v > right,
                "<": v < right,
            }[op]

        return cmp


_SQL = re.compile(
    r"^SELECT (?P<select>.+?) FROM \"?(?P<stream>[\w-]+)\"?(?: WHERE (?P<where>.+?))?"
    r"(?: GROUP BY (?P<group>[\w_]+))?(?: ORDER BY (?P<order>[\w_]+) (?P<dir>ASC|DESC))?"
    r"(?: LIMIT (?P<limit>\d+))?\s*$",
    re.DOTALL,
)


class FakeOpenObserve:
    """Stream rows by ``(type, name)``; :meth:`post` is ``http_post_json``."""

    def __init__(self, streams: Mapping[tuple, List[Dict[str, Any]]]):
        self.streams = {k: list(v) for k, v in streams.items()}
        self.queries: List[str] = []

    def post(self, url: str, body: Any, headers: Any = None, timeout: float = 0) -> Any:
        m = re.search(r"type=(\w+)", url)
        stream_type = m.group(1) if m else "traces"
        q = body["query"]
        sql = " ".join(q["sql"].split())
        self.queries.append(sql)
        p = _SQL.match(sql)
        if not p:
            raise ValueError(f"fake OpenObserve cannot parse {sql!r}")
        rows = self.streams.get((stream_type, p.group("stream")), [])
        lo, hi = int(q.get("start_time") or 0), int(q.get("end_time") or 0)
        rows = [r for r in rows if (not hi or lo <= int(r.get("_timestamp") or 0) <= hi)]
        if p.group("where"):
            pred = _Where(p.group("where")).tree
            rows = [r for r in rows if pred(r)]
        if p.group("group"):
            key = p.group("group")
            counts: Dict[Any, int] = {}
            for r in rows:
                counts[r.get(key)] = counts.get(r.get(key), 0) + 1
            if "COUNT(*) AS n" in p.group("select"):
                rows = [{key: k, "n": n} for k, n in counts.items()]
            else:
                raise ValueError(f"fake OpenObserve: unsupported grouping in {sql!r}")
        if p.group("order"):
            col = p.group("order")
            rows = sorted(rows, key=lambda r: r.get(col) or 0, reverse=p.group("dir") == "DESC")
        if p.group("limit"):
            rows = rows[: int(p.group("limit"))]
        return {"hits": [dict(r) for r in rows]}

    def get(self, url: str, headers: Any = None, timeout: float = 0) -> Any:
        m = re.search(r"/streams/([\w-]+)/schema", url)
        if m:
            names = {k for r in self.streams.get(("traces", m.group(1)), []) for k in r}
            return {"schema": [{"name": n} for n in sorted(names)]}
        if url.rstrip("/").endswith("streams?type=metrics"):
            return {
                "list": [
                    {"name": name, "stats": {"doc_num": len(rows)}}
                    for (kind, name), rows in self.streams.items()
                    if kind == "metrics"
                ]
            }
        raise ValueError(f"fake OpenObserve: unknown GET {url}")


@contextlib.contextmanager
def patched_openobserve(fake: FakeOpenObserve) -> Iterator[None]:
    from unittest import mock

    from hermes_otel.dashboard.backends import openobserve

    with (
        mock.patch.object(openobserve, "http_post_json", fake.post),
        mock.patch.object(openobserve, "http_get_json", fake.get),
    ):
        yield


def openobserve_adapter(stream: str = "default", **extra: Any) -> Any:
    from hermes_otel.dashboard.backends.openobserve import OpenObserveAdapter

    cfg = {
        "type": "openobserve",
        "name": f"fake-{stream}",
        "endpoint": "http://fake-openobserve:5080/api/default/v1/traces",
        "user": "fake@example.com",
        "password": "fake",
        "stream_name": stream,
    }
    cfg.update(extra)
    return OpenObserveAdapter(cfg)


# ── Phoenix GraphQL ─────────────────────────────────────────────────────


class _Ns:
    def __init__(self, **kw: Any):
        self.__dict__.update(kw)


class FakePhoenix:
    """One project of span nodes; :meth:`post` is ``http_post_json``."""

    def __init__(self, nodes: List[Dict[str, Any]], project: str = "fake-project"):
        self.nodes = nodes
        self.project = project
        self.queries: List[Dict[str, Any]] = []

    def _where(self, fc: Optional[str]) -> Callable[[Dict[str, Any]], bool]:
        if not fc:
            return lambda n: True
        code = compile(fc, "<filterCondition>", "eval")

        def pred(n: Dict[str, Any]) -> bool:
            ns = {
                "parent_id": n.get("parentId"),
                "trace_id": n["context"]["traceId"],
                "span_id": n.get("spanId"),
                "name": n.get("name"),
                "span_kind": str(n.get("spanKind") or "").upper(),
                "status_code": n.get("statusCode"),
                "latency_ms": n.get("latencyMs"),
                "input": _Ns(value=(n.get("input") or {}).get("value") or ""),
            }
            return bool(eval(code, {"__builtins__": {}}, ns))  # noqa: S307 (own fixture data)

        return pred

    def post(self, url: str, body: Any, headers: Any = None, timeout: float = 0) -> Any:
        query, var = body.get("query") or "", body.get("variables") or {}
        self.queries.append({"query": query, "variables": var})
        if "__type" in query:
            args = [{"name": n} for n in ("first", "timeRange", "filterCondition", "sort")]
            return {"data": {"__type": {"fields": [{"name": "spans", "args": args}]}}}
        if "projects(" in query:
            node = {"id": "P1", "name": self.project, "hasTraces": True}
            return {"data": {"projects": {"edges": [{"node": node}]}}}
        if "GetTrace" in query:
            spans = [n for n in self.nodes if n["context"]["traceId"] == var.get("traceId")]
            trace = (
                {
                    "traceId": var.get("traceId"),
                    "numSpans": len(spans),
                    "spans": {
                        "pageInfo": {"hasNextPage": False},
                        "edges": [{"node": n} for n in spans],
                    },
                }
                if spans
                else None
            )
            return {"data": {"node": {"name": self.project, "trace": trace}}}
        if "SearchSpans" in query:
            pred = self._where(var.get("filterCondition"))
            tr = var.get("timeRange") or {}
            lo, hi = tr.get("start") or "", tr.get("end") or ""
            hits = [
                n
                for n in self.nodes
                if pred(n) and (not lo or lo <= n["startTime"]) and (not hi or n["startTime"] < hi)
            ]
            hits.sort(key=lambda n: n["startTime"], reverse=True)
            hits = hits[: int(var.get("first") or 50)]
            return {
                "data": {
                    "node": {
                        "name": self.project,
                        "spans": {"edges": [{"node": n} for n in hits]},
                    }
                }
            }
        raise ValueError("fake Phoenix: unknown GraphQL document")


@contextlib.contextmanager
def patched_phoenix(fake: FakePhoenix) -> Iterator[None]:
    from unittest import mock

    from hermes_otel.dashboard.backends import base, phoenix

    base.clear_probe_caches()
    with mock.patch.object(phoenix, "http_post_json", fake.post):
        yield
    base.clear_probe_caches()


def phoenix_adapter(project: str = "fake-project") -> Any:
    from hermes_otel.dashboard.backends.phoenix import PhoenixAdapter

    return PhoenixAdapter(
        {
            "type": "phoenix",
            "name": "fake-phoenix",
            "endpoint": "http://fake-phoenix:6006/v1/traces",
            "project_name": project,
        }
    )


def window_s(spans: Iterable[Span]) -> tuple:
    """A search window (unix s) that holds every span."""
    starts = [s.start_ns for s in spans if s.start_ns]
    if not starts:
        return 0, 1
    return min(starts) // 1_000_000_000 - 60, max(starts) // 1_000_000_000 + 3600


def export_traces(exp: Export) -> Dict[str, List[Span]]:
    out: Dict[str, List[Span]] = {}
    for s in exp.spans:
        out.setdefault(s.trace_id, []).append(s)
    return out
