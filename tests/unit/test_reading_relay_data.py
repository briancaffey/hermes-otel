"""Reading NeMo Relay's data, and hermes-otel 2.0's, in the plugin's readers
(milestone B, #742 to #747): the live summary's roll-up fallback, the session
fallback, the adapters' card fill, the metrics scope and the log rows."""

from __future__ import annotations

import json

from helpers.local_store import span as _span

from hermes_otel import semconv as sc
from hermes_otel.dashboard.backends import openobserve, phoenix
from hermes_otel.dashboard.backends.base import StructuredFilter, finish_log_row
from hermes_otel.dashboard.backends.shapes import (
    CARD_USAGE_SOURCE,
    SpanRow,
    card_attrs,
    card_needs_calls,
    card_row,
    fill_from_calls,
    otlp_attrs_to_dict,
)
from hermes_otel.local_summary import (
    call_prompt,
    calls_summary,
    looks_like_scope_value,
    summarize_trace,
    top_level_turns,
    trace_totals,
)
from hermes_otel.query_cli import compute_stats
from hermes_otel.query_sources import sessions_from_rows

NS = 1_000_000_000

GENAI_PROMPT = json.dumps(
    [
        {"role": "system", "parts": [{"type": "text", "content": "be brief"}]},
        {"role": "user", "parts": [{"type": "text", "content": "list the files"}]},
    ]
)


def _relay_trace(tid: str = "t", *, scope: str = '{"cwd": "/w"}') -> list:
    """Relay's GenAI tree: a session root with ``total_tokens = 0`` and its
    scope JSON as input, a turn, a logical call and two model calls."""
    return [
        _span(
            tid,
            "invoke_agent hermes.session",
            "s",
            None,
            {"gen_ai.usage.total_tokens": 0, "input.value": scope},
            start=1 * NS,
        ),
        _span(tid, "hermes.turn", "u", "s", {"input.value": scope}, start=2 * NS),
        _span(tid, "hermes.logical_llm_call", "l1", "u", {"hermes.call_role": "primary"}),
        _span(
            tid,
            "chat m1",
            "c1",
            "l1",
            {
                "gen_ai.request.model": "m1",
                "gen_ai.usage.total_tokens": 100,
                "gen_ai.usage.input_tokens": 90,
                "gen_ai.usage.output_tokens": 10,
                "gen_ai.input.messages": GENAI_PROMPT,
            },
            start=3 * NS,
        ),
        _span(
            tid,
            "chat m1",
            "c2",
            "l1",
            {
                "gen_ai.request.model": "m1",
                "gen_ai.usage.total_tokens": 50,
                "gen_ai.output.messages": json.dumps(
                    [{"role": "assistant", "parts": [{"type": "text", "content": "two files"}]}]
                ),
            },
            start=4 * NS,
        ),
    ]


class TestLiveSummaryRollup:
    def test_a_zero_root_total_falls_back_to_the_model_calls(self):
        assert trace_totals(_relay_trace())["tokens"] == 150.0

    def test_a_root_total_wins_over_the_calls(self):
        spans = _relay_trace()
        spans[0]["attributes"]["gen_ai.usage.total_tokens"] = 400
        assert trace_totals(spans)["tokens"] == 400.0

    def test_a_turn_with_no_call_keeps_its_zero(self):
        spans = [
            _span("t", "invoke_agent hermes.session", "s", None, {}),
            _span("t", "hermes.turn", "u", "s", {"gen_ai.usage.total_tokens": 0}),
        ]
        assert trace_totals(spans)["tokens"] == 0.0

    def test_openinference_calls_count(self):
        spans = [
            _span("t", "hermes.session", "s", None, {"openinference.span.kind": "AGENT"}),
            _span(
                "t",
                "openai.chat_completions",
                "c",
                "s",
                {"openinference.span.kind": "LLM", "llm.token_count.total": 70},
            ),
        ]
        assert trace_totals(spans)["tokens"] == 70.0

    def test_summary_reads_the_calls_for_prompt_answer_and_model(self):
        s = summarize_trace(_relay_trace())
        assert s["rootName"] == "invoke_agent hermes.session"
        assert s["tokens"] == 150.0 and s["model"] == "m1"
        assert s["input"] == "list the files" and s["output"] == "two files"
        assert s["turns"] == 1

    def test_scope_json_is_not_a_prompt(self):
        assert looks_like_scope_value('{"cwd": "/w"}') and looks_like_scope_value({"a": 1})
        assert not looks_like_scope_value("hello {there}")

    def test_session_scope_counts_every_turn(self):
        spans = _relay_trace()
        spans.append(_span("t", "hermes.turn", "u2", "s", {}, start=5 * NS))
        assert len(top_level_turns(spans)) == 2

    def test_prompt_shapes(self):
        assert call_prompt({"gen_ai.input.messages": GENAI_PROMPT}) == "list the files"
        flat = {
            "llm.input_messages.0.message.role": "system",
            "llm.input_messages.0.message.content": "be brief",
            "llm.input_messages.1.message.role": "user",
            "llm.input_messages.1.message.content": "hi there",
        }
        assert call_prompt(flat) == "hi there"
        oi = json.dumps([{"message": {"role": "user", "content": "oi prompt"}}])
        assert call_prompt({"llm.input_messages": oi}) == "oi prompt"
        assert call_prompt({"input.value": "plain text"}) is None

    def test_auxiliary_calls_are_left_out(self):
        spans = _relay_trace()
        spans[3]["attributes"]["hermes.query_source"] = "auxiliary"
        assert calls_summary(spans)["total"] == 50.0


class TestStatsAndSessions:
    def test_stats_count_relay_turns_and_trace_sessions(self):
        st = compute_stats({"t1": _relay_trace("t1"), "t2": _relay_trace("t2")})
        assert st["turns"] == 2 and st["sessions"] == 2 and st["sessions_from_traces"] == 2
        assert st["tokens"] == 300

    def test_sessions_from_rows_groups_and_falls_back_to_the_trace(self):
        rows = [
            {"traceId": "a", "session": "s1", "startNs": 1, "endNs": 2, "tokens": 5},
            {"traceId": "b", "session": "s1", "startNs": 3, "endNs": 9, "tokens": 7},
            {"traceId": "c", "session": None, "startNs": 4, "endNs": 5, "tokens": None},
        ]
        out = sessions_from_rows(rows)
        assert [r["session"] for r in out] == ["s1", "c"]
        assert out[0]["turns"] == 2 and out[0]["tokens"] == 12 and not out[0]["fromTrace"]
        assert out[1]["fromTrace"] and out[1]["traceIds"] == ["c"] and out[1]["tokens"] is None


def _rows(spans: list) -> list:
    return [
        SpanRow(
            s["trace_id"],
            s["span_id"],
            s["parent_span_id"],
            s["name"],
            start_ns=s["start_time_unix_nano"],
            end_ns=s["end_time_unix_nano"],
            attrs=s["attributes"],
        )
        for s in spans
    ]


def _card(row: SpanRow) -> dict:
    return card_row(
        row.trace_id,
        span_id=row.span_id,
        name=row.name,
        attrs=card_attrs(row.attrs, row.name),
        start_ns=row.start_ns,
        duration_ms=1,
    )


def _card_attrs(card: dict) -> dict:
    return otlp_attrs_to_dict(card["spanSets"][0]["spans"][0]["attributes"])


class TestCardFill:
    def test_a_relay_card_is_filled_from_its_calls(self):
        rows = _rows(_relay_trace())
        card = _card(rows[0])
        assert card_needs_calls(card)
        fill_from_calls(card, rows)
        a = _card_attrs(card)
        assert a["gen_ai.usage.total_tokens"] == 150 and a[CARD_USAGE_SOURCE] == "model_calls"
        assert a["gen_ai.usage.input_tokens"] == 90 and a["llm.model_name"] == "m1"
        assert a["input.value"] == "list the files" and a["output.value"] == "two files"
        assert not card_needs_calls(card)

    def test_a_card_with_tokens_model_and_prompt_needs_nothing(self):
        root = SpanRow(
            "t",
            "s",
            None,
            "invoke_agent hermes.session",
            start_ns=0,
            end_ns=1,
            attrs={"gen_ai.usage.total_tokens": 9, "llm.model_name": "m", "input.value": "hi"},
        )
        assert not card_needs_calls(_card(root))


class _FakeHTTP:
    def __init__(self, responder):
        self.bodies = []
        self.responder = responder

    def __call__(self, url, body, headers=None, timeout=None):
        self.bodies.append(body)
        return self.responder(body)


def _oo_row(s: dict) -> dict:
    row = {
        "trace_id": s["trace_id"],
        "span_id": s["span_id"],
        "reference_parent_span_id": s["parent_span_id"] or "",
        "operation_name": s["name"],
        "start_time": s["start_time_unix_nano"],
        "end_time": s["end_time_unix_nano"],
        "duration": 1000,
    }
    for k, v in s["attributes"].items():
        row[k.replace(".", "_")] = v
    return row


def _oo_adapter(**extra):
    cfg = {
        "type": "openobserve",
        "endpoint": "http://localhost:5080/api/default/v1/traces",
        "user": "u",
        "password": "p",
        **extra,
    }
    return openobserve.OpenObserveAdapter(cfg)


class TestOpenObserve:
    def test_one_extra_query_fills_the_relay_card(self, monkeypatch):
        rows = [_oo_row(s) for s in _relay_trace()]

        def respond(body):
            sql = body["query"]["sql"]
            if "GROUP BY" in sql:
                return {"hits": []}
            if "'hermes.turn'" in sql:
                return {"hits": [r for r in rows if r["operation_name"] == "hermes.turn"]}
            if "'chat %'" in sql:
                return {"hits": [r for r in rows if r["operation_name"].startswith("chat ")]}
            return {"hits": rows[:1]}

        fake = _FakeHTTP(respond)
        monkeypatch.setattr(openobserve, "http_post_json", fake)
        (card,) = _oo_adapter().search(StructuredFilter(), 0, 10, 5)["traces"]
        a = _card_attrs(card)
        assert a["gen_ai.usage.total_tokens"] == 150 and a["llm.model_name"] == "m1"
        assert a["input.value"] == "list the files"
        calls = [b for b in fake.bodies if "'chat %'" in b["query"]["sql"]]
        assert len(calls) == 1 and "trace_id IN ('t')" in calls[0]["query"]["sql"]

    def test_a_complete_page_makes_no_call_query(self, monkeypatch):
        root = _oo_row(
            _span(
                "t",
                "invoke_agent hermes.session",
                "s",
                None,
                {"gen_ai.usage.total_tokens": 9, "llm.model_name": "m", "input.value": "hi"},
            )
        )
        fake = _FakeHTTP(
            lambda body: {"hits": [] if "GROUP BY" in body["query"]["sql"] else [root]}
        )
        monkeypatch.setattr(openobserve, "http_post_json", fake)
        _oo_adapter().search(StructuredFilter(), 0, 10, 5)
        assert not any("'chat %'" in b["query"]["sql"] for b in fake.bodies)

    def test_metrics_are_scoped_to_the_service(self, monkeypatch):
        fake = _FakeHTTP(lambda body: {"hits": []})
        monkeypatch.setattr(openobserve, "http_post_json", fake)
        _oo_adapter(service_name="nemo-relay").metrics_query("m_sum", 0, 60, 60)
        assert "WHERE service_name = 'nemo-relay'" in fake.bodies[0]["query"]["sql"]

    def test_logs_default_to_the_trace_stream(self):
        assert _oo_adapter(stream_name="nemorelay")._log_stream() == "nemorelay"
        assert _oo_adapter(stream_name="x", logs_stream="y")._log_stream() == "y"
        assert _oo_adapter()._log_stream() == "default"
        assert _oo_adapter(stream_name="nemorelay").status()["logs_stream"] == "nemorelay"


def _px_node(s: dict) -> dict:
    from datetime import datetime, timezone

    def iso(ns):
        return datetime.fromtimestamp(ns / NS, tz=timezone.utc).isoformat()

    kinds = {"hermes.session": "agent", "openai.chat_completions": "llm", "hermes.turn": "chain"}
    return {
        "spanId": s["span_id"],
        "name": s["name"],
        "spanKind": kinds.get(s["name"], "unknown"),
        "statusCode": "OK",
        "latencyMs": 1,
        "startTime": iso(s["start_time_unix_nano"]),
        "endTime": iso(s["end_time_unix_nano"]),
        "parentId": s["parent_span_id"],
        "attributes": json.dumps(s["attributes"]),
        "context": {"traceId": s["trace_id"], "spanId": s["span_id"]},
        "trace": {"numSpans": 3},
    }


class TestPhoenix:
    def test_one_extra_query_fills_the_relay_card(self, monkeypatch):
        spans = [
            _span("t", "hermes.session", "s", None, {"input": {"value": '{"cwd": "/w"}'}}),
            _span("t", "hermes.turn", "u", "s", {}),
            _span(
                "t",
                "openai.chat_completions",
                "c",
                "u",
                {
                    "openinference": {"span": {"kind": "LLM"}},
                    "llm": {
                        "model_name": "m2",
                        "token_count": {"total": 42},
                        "input_messages": [{"message": {"role": "user", "content": "phx q"}}],
                    },
                },
            ),
        ]
        nodes = [_px_node(s) for s in spans]

        def respond(body):
            q = body.get("query", "")
            fc = (body.get("variables") or {}).get("filterCondition") or ""
            if "__type" in q:
                return {"data": {"__type": {"fields": []}}}
            if fc.startswith("trace_id in"):
                picked = [n for n in nodes if n["name"] != "hermes.session"]
            else:
                picked = nodes[:1]
            return {
                "data": {"node": {"name": "p", "spans": {"edges": [{"node": n} for n in picked]}}}
            }

        fake = _FakeHTTP(respond)
        monkeypatch.setattr(phoenix, "http_post_json", fake)
        a = phoenix.PhoenixAdapter(
            {"type": "phoenix", "endpoint": "http://localhost:6006", "project_name": "p"}
        )
        a._project_id_cache = "P1"
        (card,) = a.search(StructuredFilter(), 0, 10, 5)["traces"]
        attrs = _card_attrs(card)
        assert attrs["gen_ai.usage.total_tokens"] == 42 and attrs["llm.model_name"] == "m2"
        assert attrs["input.value"] == "phx q"
        extra = [
            b
            for b in fake.bodies
            if str((b.get("variables") or {}).get("filterCondition", "")).startswith("trace_id in")
        ]
        assert len(extra) == 1
        assert "span_kind == 'LLM'" in extra[0]["variables"]["filterCondition"]


class TestLogRows:
    def test_a_relay_mark_names_the_row(self):
        row = finish_log_row({"body": ""}, {"nemo_relay_mark_name": "llm.chunk"})
        assert row["event_name"] == "llm.chunk"
        assert row["attributes"]["nemo_relay_mark_name"] == "llm.chunk"

    def test_an_explicit_event_name_wins(self):
        row = finish_log_row({"event_name": "x"}, {"nemo_relay.mark.name": "y"})
        assert row["event_name"] == "x"


def test_openinference_kinds_fall_back_by_attribute():
    assert sc.span_kind("terminal", {"openinference.span.kind": "TOOL"}) == "tool"
    assert sc.span_kind("openai.chat_completions", {}) == "api"
    assert sc.span_kind("hermes.session", {}) == "session"
    assert sc.span_kind("some.chain", {"openinference.span.kind": "CHAIN"}) == "other"
