"""Checks on what the hermes-otel UIs and tools show for each side's data (#742 to #749).

The checks in ``checks.py`` score the exports themselves. These score the
*reading*: the same export loaded into an in-memory OpenObserve and Phoenix
(``fake_backends``), read back through the real dashboard adapters
(``search``, ``get_trace``, ``logs_search``, ``metrics_query``), and summed by
the plugin's own trace arithmetic and query CLI. Relay's data is the one that
broke in 1.35 (``0 tok`` on every row, every span ``other``, an empty Sessions
view, hermes-otel's metrics under a Relay source, blank log lines); hermes-otel
2.0's own data must read the same as it does in the local store.

Each check works on any export with spans (a fixture, a live run, the synthetic
tree of the unit tests), and skips when the side it reads has none. The
``repo`` ones probe adapter behaviour with data of their own.
"""

from __future__ import annotations

import io
import re
from typing import Any, Dict, List, Optional, Tuple

from .checks import REPO, Outcome, check, failed, oi_role, passed, role, skipped
from .fake_backends import (
    FakeOpenObserve,
    FakePhoenix,
    export_traces,
    oo_log_rows,
    oo_span_rows,
    openobserve_adapter,
    patched_openobserve,
    patched_phoenix,
    phoenix_adapter,
    phoenix_nodes,
    window_s,
)
from .model import Export, Span

_STREAM = "parity"
#: The inspector's input / output keys (``span-model.ts``: the call and tool builders).
INSPECTOR_INPUT_KEYS = (
    "llm.input_messages",
    "input.value",
    "gen_ai.input.messages",
    "gen_ai.tool.call.arguments",
)
INSPECTOR_OUTPUT_KEYS = (
    "llm.output.content",
    "output.value",
    "gen_ai.output.messages",
    "gen_ai.tool.call.result",
)

# ── reading an export through the adapters (memoised per export) ────────

_MEMO: Dict[Tuple[int, str], Any] = {}


def _memo(exp: Export, what: str, build):
    key = (id(exp), what)
    if key not in _MEMO:
        if len(_MEMO) > 64:
            _MEMO.clear()
        _MEMO[key] = (exp, build())  # keep exp alive so its id stays unique
    return _MEMO[key][1]


def _filter() -> Any:
    from hermes_otel.dashboard.backends.base import StructuredFilter

    return StructuredFilter(roots_only=True)


def _card_view(card: Dict[str, Any]) -> Dict[str, Any]:
    """A card as the list row reads it (``rowFromBackend``; ``trace_row_from_card`` in Python)."""
    from hermes_otel.dashboard.backends.shapes import otlp_attrs_to_dict
    from hermes_otel.query_sources import trace_row_from_card

    row = trace_row_from_card(card)
    attrs: Dict[str, Any] = {}
    for ss in card.get("spanSets") or []:
        for sp in ss.get("spans") or []:
            attrs.update(otlp_attrs_to_dict(sp.get("attributes")))
    row["prompt"] = attrs.get("input.value")
    return row


def _oo_reading(exp: Export) -> Optional[Dict[str, Any]]:
    """Cards and trace details of ``exp.spans`` read through the OpenObserve adapter."""
    if not exp.spans:
        return None

    def build() -> Dict[str, Any]:
        from hermes_otel.query_sources import spans_from_otlp

        fake = FakeOpenObserve({("traces", _STREAM): oo_span_rows(exp.spans)})
        adapter = openobserve_adapter(_STREAM)
        lo, hi = window_s(exp.spans)
        traces = export_traces(exp)
        with patched_openobserve(fake):
            page = adapter.search(_filter(), lo, hi, max(50, len(traces) + 1))
            details = {tid: spans_from_otlp(adapter.get_trace(tid)) for tid in traces}
        return {"cards": page.get("traces") or [], "details": details}

    return _memo(exp, "oo", build)


def _px_reading(exp: Export) -> Optional[Dict[str, Any]]:
    """The same through the Phoenix adapter, over the OpenInference view."""
    if not exp.oi_spans:
        return None

    def build() -> Dict[str, Any]:
        from hermes_otel.query_sources import spans_from_otlp

        fake = FakePhoenix(phoenix_nodes(exp.oi_spans))
        adapter = phoenix_adapter()
        lo, hi = window_s(exp.oi_spans)
        tids = sorted({s.trace_id for s in exp.oi_spans})
        with patched_phoenix(fake):
            page = adapter.search(_filter(), lo, hi, max(50, len(tids) + 1))
            details = {tid: spans_from_otlp(adapter.get_trace(tid)) for tid in tids}
        return {"cards": page.get("traces") or [], "details": details}

    return _memo(exp, "px", build)


def _readings(exp: Export) -> Dict[str, Dict[str, Any]]:
    out = {}
    for label, fn in (("openobserve", _oo_reading), ("phoenix", _px_reading)):
        r = fn(exp)
        if r is not None:
            out[label] = r
    return out


def _truth(span: Dict[str, Any]) -> str:
    """The span's role as the harness reads it (``checks.oi_role``: both of
    Relay's projections and hermes-otel's names), independent of the plugin's
    own kind map, which is what some of these checks test."""
    return oi_role(
        Span("", "", str(span.get("name") or ""), attributes=span.get("attributes") or {})
    )


def _call_tokens(spans: List[Dict[str, Any]]) -> float:
    from hermes_otel import semconv as sc
    from hermes_otel.coerce import optional_number

    total = 0.0
    for s in spans:
        if _truth(s) != "provider":
            continue
        a = s.get("attributes") or {}
        total += optional_number(sc.first(a, sc.TOTAL_TOKEN_KEYS)) or 0.0
    return total


def _rows_with_calls(reading: Dict[str, Any]) -> List[Tuple[Dict[str, Any], List[Dict[str, Any]]]]:
    """``(list row, trace spans)`` for every card whose trace holds model calls with tokens."""
    out = []
    for card in reading["cards"]:
        spans = reading["details"].get(str(card.get("traceID") or ""), [])
        if _call_tokens(spans) > 0:
            out.append((_card_view(card), spans))
    return out


def _per_view(relay: Export, test) -> Outcome:
    """Run ``test(row, spans) -> bool`` over the relay rows with model calls, per backend view."""
    readings = _readings(relay)
    if not readings:
        return skipped("no Relay spans to read")
    observed: Dict[str, Any] = {}
    bad_total = 0
    rows_total = 0
    for label, reading in readings.items():
        rows = _rows_with_calls(reading)
        bad = [str(r["traceId"])[:12] for r, spans in rows if not test(r, spans)]
        observed[label] = f"{len(rows) - len(bad)}/{len(rows)}"
        if bad:
            observed[f"{label}_examples"] = bad[:3]
        bad_total += len(bad)
        rows_total += len(rows)
    if not rows_total:
        return skipped("no Relay trace has model calls with tokens", **observed)
    return (passed if not bad_total else failed)(
        f"{rows_total - bad_total} of {rows_total} Relay rows", **observed
    )


# ── #742 the list row reads the model calls when the root has no roll-up ─


@check(
    "ui.relay_trace_tokens_nonzero",
    742,
    "Relay trace rows show tokens (> 0) when the trace's model calls report them",
)
def ui_relay_trace_tokens_nonzero(ours: Export, relay: Export) -> Outcome:
    return _per_view(relay, lambda r, spans: (r.get("tokens") or 0) > 0)


@check("ui.relay_trace_model_present", 742, "Relay trace rows name the model")
def ui_relay_trace_model_present(ours: Export, relay: Export) -> Outcome:
    return _per_view(relay, lambda r, spans: bool(r.get("model")))


def _is_prompt(value: Any) -> bool:
    text = str(value or "").strip()
    return bool(text) and not text.startswith("{")


@check(
    "ui.relay_prompt_preview",
    742,
    "Relay trace rows carry the user's prompt (not Relay's scope input)",
)
def ui_relay_prompt_preview(ours: Export, relay: Export) -> Outcome:
    return _per_view(relay, lambda r, spans: _is_prompt(r.get("prompt")))


def _stats(spans_by_trace: Dict[str, List[Dict[str, Any]]]) -> Dict[str, Any]:
    from hermes_otel.query_cli import compute_stats

    return compute_stats(spans_by_trace)


@check(
    "cli.stats_counts_relay_turns", 742, "otel.py stats counts Relay's turns, sessions and tokens"
)
def cli_stats_counts_relay_turns(ours: Export, relay: Export) -> Outcome:
    readings = _readings(relay)
    if not readings:
        return skipped("no Relay spans to read")
    observed: Dict[str, Any] = {}
    ok = True
    for label, reading in readings.items():
        st = _stats(reading["details"])
        turns_expected = sum(
            1
            for spans in reading["details"].values()
            if any(s.get("name") == "hermes.turn" for s in spans)
        )
        observed[label] = {
            "turns": st["turns"],
            "turns_expected": turns_expected,
            "sessions": st["sessions"],
            "tokens": int(st["tokens"]),
        }
        ok = ok and st["turns"] >= turns_expected > 0 and st["sessions"] > 0 and st["tokens"] > 0
    oo = observed.get("openobserve") or next(iter(observed.values()))
    reason = f"turns {oo['turns']} · sessions {oo['sessions']} · tokens {oo['tokens']}"
    return (passed if ok else failed)(reason, **observed)


# ── #743 kinds and the inspector's panes ────────────────────────────────


@check(
    "ui.relay_span_kinds_classified",
    743,
    "Every Relay span has a kind, none 'other' (both projections)",
)
def ui_relay_span_kinds_classified(ours: Export, relay: Export) -> Outcome:
    from hermes_otel import semconv as sc

    readings = _readings(relay)
    if not readings:
        return skipped("no Relay spans to read")
    observed: Dict[str, Any] = {}
    other_total = spans_total = 0
    for label, reading in readings.items():
        other: Dict[str, int] = {}
        n = 0
        for spans in reading["details"].values():
            for s in spans:
                n += 1
                if sc.span_kind(s.get("name") or "", s.get("attributes")) == "other":
                    name = s.get("name") or "?"
                    other[name] = other.get(name, 0) + 1
        observed[label] = {"spans": n, "other": sum(other.values())}
        if other:
            observed[f"{label}_other_names"] = dict(sorted(other.items())[:5])
        other_total += sum(other.values())
        spans_total += n
    return (passed if not other_total else failed)(
        f"{spans_total - other_total} of {spans_total} Relay spans classified", **observed
    )


@check(
    "ui.relay_io_panes_filled",
    743,
    "Relay model-call and tool spans fill the inspector's input and output panes",
)
def ui_relay_io_panes_filled(ours: Export, relay: Export) -> Outcome:
    from hermes_otel import semconv as sc

    readings = _readings(relay)
    if not readings:
        return skipped("no Relay spans to read")
    observed: Dict[str, Any] = {}
    bad_total = n_total = 0
    for label, reading in readings.items():
        n = 0
        bad: List[str] = []
        for spans in reading["details"].values():
            for s in spans:
                a = s.get("attributes") or {}
                want = {"provider": "api", "tool": "tool"}.get(_truth(s))
                if want is None:
                    continue
                n += 1
                if sc.span_kind(s.get("name") or "", a) != want:
                    bad.append(f"{s.get('name')} (kind)")
                    continue
                if s.get("status") == "ERROR":
                    has = sc.first(a, INSPECTOR_INPUT_KEYS) is not None
                else:
                    has = (
                        sc.first(a, INSPECTOR_INPUT_KEYS) is not None
                        and sc.first(a, INSPECTOR_OUTPUT_KEYS) is not None
                    )
                if not has:
                    bad.append(s.get("name") or "?")
        observed[label] = f"{n - len(bad)}/{n}"
        if bad:
            observed[f"{label}_examples"] = sorted(set(bad))[:3]
        bad_total += len(bad)
        n_total += n
    if not n_total:
        return failed("no Relay span reads as a model call or a tool", **observed)
    return (passed if not bad_total else failed)(
        f"{n_total - bad_total} of {n_total} call and tool spans have both panes", **observed
    )


# ── #744 the local store's arithmetic on the 2.0 tree ────────────────────


def _is_2_0(exp: Export) -> bool:
    """An export on the 2.0 tree (it has ``hermes.turn`` spans). 2.0 reads only
    2.0's names: a 1.x export (the 2026-12-13 fixture's hermes-otel side) is
    skipped by the checks that read our side."""
    return any(s.name == "hermes.turn" for s in exp.spans)


def _own_tokens(spans: List[Span]) -> float:
    """What a trace's turn total must equal: its main-loop model calls (not a
    sub-agent's, not auxiliary ones), whose spans the trace holds."""
    by_id = {s.span_id: s for s in spans}

    def in_child_session(s: Span) -> bool:
        p = by_id.get(s.parent_id or "")
        seen = set()
        while p is not None and p.span_id not in seen:
            seen.add(p.span_id)
            if role(p) == "session" and p.parent_id:
                return True
            if p.name.startswith("subagent."):
                return True
            p = by_id.get(p.parent_id or "")
        return False

    total = 0.0
    for s in spans:
        if role(s) != "provider" or in_child_session(s):
            continue
        if str(s.attr("hermes.query_source") or "") == "auxiliary":
            continue
        try:
            total += float(
                s.attr("gen_ai.usage.total_tokens") or s.attr("llm.token_count.total") or 0
            )
        except (TypeError, ValueError):
            pass
    return total


def _live_dicts(spans: List[Span]) -> List[Dict[str, Any]]:
    return [
        {
            "trace_id": s.trace_id,
            "span_id": s.span_id,
            "parent_span_id": s.parent_id,
            "name": s.name,
            "start_time_unix_nano": s.start_ns,
            "end_time_unix_nano": s.end_ns,
            "status": s.status,
            "attributes": dict(s.attributes),
        }
        for s in spans
    ]


@check(
    "live.tokens_match_chat_spans",
    744,
    "The live summary's tokens per trace equal its main-loop model calls'",
)
def live_tokens_match_chat_spans(ours: Export, relay: Export) -> Outcome:
    from hermes_otel.local_summary import summarize_trace

    if ours.spans and not _is_2_0(ours):
        return skipped("our export is the 1.x tree; 2.0 reads only 2.0 names")

    traces = export_traces(ours)
    if not traces:
        return skipped("no spans of ours")
    bad = []
    n = 0
    for tid, spans in traces.items():
        want = _own_tokens(spans)
        if not want:
            continue
        n += 1
        got = summarize_trace(_live_dicts(spans)).get("tokens") or 0
        if abs(got - want) > 0.5:
            bad.append({"trace": tid[:12], "summary": got, "calls": want})
    if not n:
        return skipped("no trace of ours has model calls with tokens")
    return (passed if not bad else failed)(
        f"{n - len(bad)} of {n} traces match their model calls", traces=n, mismatched=bad[:3]
    )


@check(
    "live.turn_cards_match_backend",
    744,
    "A backend's trace row reads the same tokens, model and session as the local store's",
)
def live_turn_cards_match_backend(ours: Export, relay: Export) -> Outcome:
    from hermes_otel.local_summary import summarize_trace

    if ours.spans and not _is_2_0(ours):
        return skipped("our export is the 1.x tree; 2.0 reads only 2.0 names")

    reading = _oo_reading(ours)
    if reading is None:
        return skipped("no spans of ours")
    traces = export_traces(ours)
    bad = []
    n = 0
    for card in reading["cards"]:
        tid = str(card.get("traceID") or "")
        spans = traces.get(tid)
        if not spans:
            continue
        n += 1
        row = _card_view(card)
        live = summarize_trace(_live_dicts(spans))
        diff = {}
        if abs((row.get("tokens") or 0) - (live.get("tokens") or 0)) > 0.5:
            diff["tokens"] = [row.get("tokens"), live.get("tokens")]
        if (row.get("model") or None) != (live.get("model") or None):
            diff["model"] = [row.get("model"), live.get("model")]
        if (row.get("session") or None) != (live.get("session") or None):
            diff["session"] = [row.get("session"), live.get("session")]
        if diff:
            bad.append({"trace": tid[:12], **diff})
    if not n:
        return skipped("no trace rows of ours")
    return (passed if not bad else failed)(
        f"{n - len(bad)} of {n} rows match the live summary", rows=n, mismatched=bad[:3]
    )


# ── #745 sessions without a session id ──────────────────────────────────


@check(
    "ui.relay_sessions_listed",
    745,
    "The Sessions view lists Relay's traces (the trace stands in for the session)",
)
def ui_relay_sessions_listed(ours: Export, relay: Export) -> Outcome:
    try:
        from hermes_otel.query_sources import sessions_from_rows
    except ImportError:
        return failed("no session grouping for backend rows (otel.py sessions refuses a backend)")

    readings = _readings(relay)
    if not readings:
        return skipped("no Relay spans to read")
    observed: Dict[str, Any] = {}
    ok = True
    for label, reading in readings.items():
        rows = [_card_view(c) for c in reading["cards"]]
        sessions = sessions_from_rows(rows)
        fallback = sum(1 for s in sessions if s.get("fromTrace"))
        observed[label] = {"rows": len(rows), "sessions": len(sessions), "from_trace": fallback}
        ok = ok and bool(rows) and len(sessions) > 0
    first = next(iter(observed.values()))
    return (passed if ok else failed)(
        f"{first['sessions']} sessions from {first['rows']} rows", **observed
    )


# ── #746 metrics scoped to the source's service ─────────────────────────


def _metric_rows(service: str, value: float, ts_us: int) -> List[Dict[str, Any]]:
    common = {
        "service_name": service,
        "aggregation_temporality": "AGGREGATION_TEMPORALITY_CUMULATIVE",
        "is_monotonic": "true",
        "start_time": ts_us * 1000,
        "token_type": "input",
    }
    return [
        dict(common, _timestamp=ts_us, value=0.0),
        dict(common, _timestamp=ts_us + 10_000_000, value=value),
    ]


@check(
    "ui.metrics_scoped_to_service",
    746,
    "A source's metrics are its own service's, not every service in the org",
    source="repo",
)
def ui_metrics_scoped_to_service(ours: Export, relay: Export) -> Outcome:
    t0 = 1_800_000_000
    rows = _metric_rows("hermes-agent", 1000.0, t0 * 1_000_000) + _metric_rows(
        "nemo-relay", 7.0, t0 * 1_000_000
    )
    fake = FakeOpenObserve({("metrics", "gen_ai_client_token_usage_sum"): rows})
    adapter = openobserve_adapter("nemorelay", service_name="nemo-relay")
    with patched_openobserve(fake):
        out = adapter.metrics_query("gen_ai_client_token_usage_sum", t0 - 60, t0 + 120, 60)
    total = sum(v for vals in (out.get("series") or {}).values() for v in vals if v)
    obs = dict(total=total, expected=7.0, queries=[q[:120] for q in fake.queries])
    if abs(total - 7.0) < 1e-6:
        return passed("the Relay source sums only nemo-relay's points (7, not 1007)", **obs)
    return failed(f"the Relay source sums {total:g} (want 7: its own service only)", **obs)


# ── #747 log rows and the logs stream ───────────────────────────────────


@check(
    "ui.relay_log_rows_have_text", 747, "Every Relay log row has a message or an event name to show"
)
def ui_relay_log_rows_have_text(ours: Export, relay: Export) -> Outcome:
    from hermes_otel.dashboard.backends.base import LogFilter

    if not relay.logs:
        return skipped("no Relay log records")
    times = [r.time_ns for r in relay.logs if r.time_ns]
    lo = (min(times) // 1_000_000_000 - 60) if times else 0
    hi = (max(times) // 1_000_000_000 + 60) if times else 2_000_000_000
    fake = FakeOpenObserve({("logs", _STREAM): oo_log_rows(relay.logs)})
    adapter = openobserve_adapter(_STREAM, logs_stream=_STREAM)
    with patched_openobserve(fake):
        rows = adapter.logs_search(LogFilter(), lo, hi, len(relay.logs) + 10)
    blank = [r for r in rows if not (str(r.get("body") or "").strip() or r.get("event_name"))]
    obs = dict(rows=len(rows), blank=len(blank))
    if not rows:
        return failed("the adapter returned no Relay log rows", **obs)
    return (passed if not blank else failed)(
        f"{len(rows) - len(blank)} of {len(rows)} rows have text", **obs
    )


@check(
    "ui.logs_stream_default",
    747,
    "An OpenObserve entry's logs stream defaults to its stream_name",
    source="repo",
)
def ui_logs_stream_default(ours: Export, relay: Export) -> Outcome:
    from hermes_otel.dashboard.backends.base import LogFilter

    fake = FakeOpenObserve({("logs", "nemorelay"): [{"_timestamp": 1, "body": "x"}]})
    adapter = openobserve_adapter("nemorelay")
    with patched_openobserve(fake):
        adapter.logs_search(LogFilter(), 0, 10, 5)
    used = re.findall(r'FROM "?([\w-]+)"?', fake.queries[-1])
    obs = dict(stream_name="nemorelay", logs_stream_queried=used[0] if used else None)
    if used and used[0] == "nemorelay":
        return passed("stream_name: nemorelay reads logs from nemorelay", **obs)
    return failed(f"stream_name: nemorelay reads logs from {used[0] if used else '?'}", **obs)


# ── #748 the query tool and the verification harness ────────────────────


@check(
    "tools.otel_py_tree_renders",
    748,
    "otel.py trace renders both sides with kinds, call tokens and a token total",
)
def tools_otel_py_tree_renders(ours: Export, relay: Export) -> Outcome:
    from hermes_otel.query_render import render_tree

    observed: Dict[str, Any] = {}
    bad: List[str] = []
    n = 0
    views = [("ours", _oo_reading(ours) if _is_2_0(ours) else None), ("relay", _oo_reading(relay))]
    views.append(("relay-phoenix", _px_reading(relay)))
    for side, reading in views:
        if reading is None:
            continue
        for tid, spans in reading["details"].items():
            if _call_tokens(spans) <= 0:
                continue
            n += 1
            buf = io.StringIO()
            render_tree(spans, buf, bars=False)
            text = buf.getvalue()
            calls = sum(1 for s in spans if _truth(s) == "provider")
            if " tokens" not in text.splitlines()[-1] or text.count(" tok") < calls:
                bad.append(f"{side}:{tid[:12]}")
        observed[side] = len(reading["details"])
    if not n:
        return skipped("no trace with model-call tokens on either side")
    return (passed if not bad else failed)(
        f"{n - len(bad)} of {n} trees show call tokens and the total", **observed, bad=bad[:3]
    )


#: 1.x span names as a literal in code (a quoted name, a ``LIKE`` prefix, a regex).
_LEGACY_NAME = re.compile(
    r"""["'](?:api|llm|tool|subagent)\.(?:["'%*\\]|\{|<)|["']agent["']\s*(?:,|\)|:|\])|=~\s*["'](?:api|llm|tool)"""
)


@check(
    "tools.dashboard_verify_pass",
    748,
    "The dashboard-verify harness asserts the 2.0 span names, not 1.x",
    source="repo",
)
def tools_dashboard_verify_pass(ours: Export, relay: Export) -> Outcome:
    root = REPO / "scripts" / "dashboard_verify"
    hits: List[str] = []
    files = sorted(p for p in root.glob("*.py")) + sorted(p for p in root.glob("*.yaml"))
    for p in files:
        for i, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            if _LEGACY_NAME.search(line):
                hits.append(f"{p.name}:{i}")
    obs = dict(files=len(files), legacy_names=hits[:5])
    if not files:
        return skipped("no scripts/dashboard_verify in this tree")
    if hits:
        return failed(f"{len(hits)} 1.x span-name literals in the harness", **obs)
    return passed(
        f"no 1.x span-name literals in {len(files)} harness files (the live run is separate)", **obs
    )


# ── #749 the whole compatibility table ──────────────────────────────────

COMPAT_ROWS = (
    "ui.relay_trace_tokens_nonzero",
    "ui.relay_trace_model_present",
    "ui.relay_prompt_preview",
    "cli.stats_counts_relay_turns",
    "ui.relay_span_kinds_classified",
    "ui.relay_io_panes_filled",
    "live.tokens_match_chat_spans",
    "live.turn_cards_match_backend",
    "ui.relay_sessions_listed",
    "ui.metrics_scoped_to_service",
    "ui.relay_log_rows_have_text",
    "ui.logs_stream_default",
    "tools.otel_py_tree_renders",
)


@check(
    "ui.compat_table_all_pass", 749, "Every row of the UI compatibility table passes on this export"
)
def ui_compat_table_all_pass(ours: Export, relay: Export) -> Outcome:
    from .checks import REGISTRY

    results = {cid: REGISTRY[cid].func(ours, relay) for cid in COMPAT_ROWS}
    failing = sorted(cid for cid, r in results.items() if r.status == "fail")
    ran = [cid for cid, r in results.items() if r.status != "skipped"]
    obs = dict(rows=len(COMPAT_ROWS), ran=len(ran), failing=failing)
    if not ran:
        return skipped("no row of the table could run on this export", **obs)
    if failing:
        return failed(f"{len(failing)} of {len(ran)} rows fail", **obs)
    return passed(f"all {len(ran)} rows that ran pass", **obs)
