"""Local store v2: indexed columns, server-side queries, retention, migration (#184)."""

from __future__ import annotations

import sqlite3

from helpers.local_store import NOW  # noqa: E402
from helpers.local_store import span as _span  # noqa: E402

from hermes_otel.local_store import SCHEMA_VERSION, LocalStore
from hermes_otel.local_summary import span_kind, summarize_trace, trace_totals


class TestSchema:
    def test_columns_are_extracted_and_indexed(self, store):
        store.add_span(
            _span("t1", "hermes.turn", "r", None, {"hermes.session_id": "s1"}, status="ERROR")
        )
        store.flush()  # rows are batched (#91); a raw connection sees committed rows only
        c = sqlite3.connect(store.db_path)
        row = c.execute(
            "SELECT trace_id, span_id, session_id, name, status, start_ns, end_ns FROM events"
        ).fetchone()
        assert row == (
            "t1",
            "r",
            "s1",
            "hermes.turn",
            "ERROR",
            NOW - 2_000_000_000,
            NOW - 1_000_000_000,
        )
        assert int(c.execute("PRAGMA user_version").fetchone()[0]) == SCHEMA_VERSION
        plan = c.execute(
            "EXPLAIN QUERY PLAN SELECT seq FROM events WHERE kind='span' AND session_id='s1'"
        ).fetchall()
        assert any("ix_events_kind_session" in str(p) for p in plan), plan
        plan = c.execute(
            "EXPLAIN QUERY PLAN SELECT seq FROM events WHERE kind='span' AND trace_id='t1'"
        ).fetchall()
        assert any("ix_events_kind_trace" in str(p) for p in plan), plan

    def test_v1_file_is_recreated(self, tmp_path):
        path = str(tmp_path / "old.db")
        c = sqlite3.connect(path)
        c.execute(
            "CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, ts INTEGER NOT NULL, data TEXT NOT NULL)"
        )
        c.execute("INSERT INTO events(kind, ts, data) VALUES('span', 1, '{}')")
        c.commit()
        c.close()
        s = LocalStore(db_path=path)
        try:
            assert s.stats()["spans"] == 0
            s.add_span(_span("t", "hermes.turn", "r", None))
            assert s.stats()["spans"] == 1 and s.cursor() == 1
        finally:
            s.close()

    def test_retention_by_age(self, tmp_path):
        s = LocalStore(db_path=str(tmp_path / "r.db"), retention_hours=1)
        try:
            old = NOW - 2 * 3600 * 1_000_000_000
            s.add_span(_span("old", "agent", "r0", None, start=old, end=old + 1))
            for i in range(64):  # trimming runs every 64 writes
                s.add_span(_span(f"t{i}", "agent", f"r{i}", None))
            assert s.query_traces(trace_id="old")["total"] == 0
            assert s.query_traces(trace_id="t3")["total"] == 1
        finally:
            s.close()


class TestHelpers:
    def test_trace_totals_counts_once(self):
        spans = [
            _span("t", "chat m", "a1", "l", {"gen_ai.usage.total_tokens": 10}),
            _span("t", "chat m", "a2", "l", {"gen_ai.usage.total_tokens": 20}),
            _span("t", "hermes.logical_llm_call", "l", "r", {"gen_ai.usage.total_tokens": 30}),
            _span("t", "hermes.turn", "r", None, {"gen_ai.usage.total_tokens": 30}),
        ]
        assert trace_totals(spans) == {"tokens": 30.0, "cost": None}
        spans[-1]["attributes"] = {}
        assert trace_totals(spans)["tokens"] == 30.0  # api spans only, llm mirror ignored

    def test_trace_totals_leave_auxiliary_api_spans_out(self):
        # An auxiliary attempt (#389) is an api.* span too, but the turn's
        # totals are the main loop's; the root reports it as
        # hermes.turn.auxiliary.* instead.
        spans = [
            _span("t", "chat m", "a1", "r", {"gen_ai.usage.total_tokens": 10}),
            _span(
                "t",
                "api.cheap",
                "x1",
                "r",
                {"gen_ai.usage.total_tokens": 999, "hermes.query_source": "auxiliary"},
            ),
            _span("t", "hermes.turn", "r", None, {}),
        ]
        assert trace_totals(spans)["tokens"] == 10.0

    def test_summarize_trace(self):
        spans = [
            _span("t", "execute_tool terminal", "x", "r", status="ERROR"),
            _span(
                "t",
                "hermes.turn",
                "r",
                None,
                {"hermes.session_id": "s", "gen_ai.request.model": "m", "hermes.turn.number": 3},
            ),
        ]
        s = summarize_trace(spans)
        assert s["rootName"] == "hermes.turn" and s["rootKind"] == "agent" and s["error"] is True
        assert s["session"] == "s" and s["model"] == "m" and s["turn"] == 3 and s["spanCount"] == 2

    def test_a_rotated_turn_is_listed_under_the_root_session(self):
        """Compaction with in_place false gives the turn the child session's
        id; the row, like a backend's, names the root's session (#754)."""
        spans = [
            _span("t", "invoke_agent hermes.session", "r", None, {"hermes.session_id": "old"}),
            _span(
                "t",
                "hermes.turn",
                "u",
                "r",
                {"hermes.session_id": "new", "hermes.session.rotated_from": "old"},
            ),
        ]
        assert summarize_trace(spans)["session"] == "old"

    def test_summarize_trace_previews_the_root_content(self):
        long = "x" * 600
        s = summarize_trace(
            [
                _span(
                    "t",
                    "hermes.turn",
                    "r",
                    None,
                    {"input.value": "  hello  ", "output.value": long},
                )
            ]
        )
        assert s["input"] == "hello" and s["output"] == "x" * 240

    def test_summarize_trace_marks_a_turn_hermes_ran_on_its_own(self):
        assert summarize_trace([_span("t", "hermes.turn", "r", None, {"hermes.turn.fork": True})])[
            "fork"
        ]
        assert not summarize_trace([_span("t", "hermes.turn", "r", None, {})])["fork"]

    def test_summarize_trace_has_no_preview_without_content(self):
        s = summarize_trace([_span("t", "hermes.turn", "r", None, {"input.value": "  "})])
        assert s["input"] is None and s["output"] is None
        # A turn in flight has no root span, so there is nothing to preview.
        partial = summarize_trace(
            [_span("t", "execute_tool x", "c", "missing", {"input.value": "args"})]
        )
        assert partial["partial"] is True and partial["input"] is None

    def test_span_kind(self):
        assert (
            span_kind("chat gpt") == "api"
            and span_kind("x", {"hermes.span_kind": "cron"}) == "cron"
        )
        assert span_kind("x", {"hermes.span_kind": "approval"}) == "approval"


class TestQueries:
    def test_traces_group_and_order(self, store):
        store.add_span(
            _span(
                "t1", "hermes.turn", "r1", None, start=NOW - 9_000_000_000, end=NOW - 8_000_000_000
            )
        )
        store.add_span(_span("t2", "execute_tool x", "c2", "r2"))
        store.add_span(_span("t2", "hermes.turn", "r2", None))
        out = store.query_traces(limit=10)
        assert [t["traceId"] for t in out["traces"]] == ["t2", "t1"] and out["total"] == 2
        assert out["traces"][0]["spanCount"] == 2

    def test_metric_buckets_group_by(self, store):
        base = NOW - 100_000_000_000
        base -= base % 60_000_000_000  # bucket-aligned so the four points land in two buckets
        for i in range(4):
            store.add_metric(
                "token_usage",
                10,
                {"token_type": "input" if i < 2 else "output"},
                base + i * 30_000_000_000,
            )
        out = store.metric_buckets(
            "token_usage", base, base + 120_000_000_000, 60, group_by="token_type"
        )
        assert out["series"]["input"] == [20.0, None, None] and out["series"]["output"] == [
            None,
            20.0,
            None,
        ]
        assert store.metric_names() == [
            {"name": "token_usage", "count": 4, "lastTs": base + 90_000_000_000}
        ]

    def test_metric_buckets_count_every_stored_row(self, store):
        base = NOW - NOW % 60_000_000_000
        store.add_metric("m", 3, {}, base)
        store.add_metric("m", "not a number", {}, base + 1_000_000_000)  # stored valueless
        out = store.metric_buckets("m", base, base + 60_000_000_000, 60)
        assert out["name"] == "m" and out["agg"] == "sum" and out["bucketS"] == 60
        assert out["series"] == {"_": [3.0, None]} and out["points"] == 2

    def test_logs_and_loggers(self, store):
        store.add_log(
            {
                "level": "INFO",
                "logger": "a",
                "body": "one",
                "time_unix_nano": NOW - 3,
                "trace_id": "t",
            }
        )
        store.add_log(
            {
                "level": "WARNING",
                "logger": "b",
                "body": "two",
                "time_unix_nano": NOW - 2,
                "trace_id": "t",
                "session_id": "s",
            }
        )
        assert [l["body"] for l in store.query_logs(trace_id="t")] == ["two", "one"]
        assert [l["body"] for l in store.query_logs(level_min=30)] == ["two"]
        assert [l["body"] for l in store.query_logs(session="s")] == ["two"]
        assert [x["logger"] for x in store.loggers()] == ["a", "b"] or [
            x["logger"] for x in store.loggers()
        ] == ["b", "a"]


class TestLogAttribution:
    """Log lines are attributed to the single active session via the tracker (#186)."""

    def _root(self, trace_id: int):
        class Ctx:
            pass

        class Root:
            attributes = {"hermes.platform": "cli"}

            def get_span_context(self):
                c = Ctx()
                c.trace_id = trace_id
                c.span_id = trace_id & 0xFFFF
                c.trace_flags = 1
                return c

        return Root()

    def _emit(self, store, tracker, logger_name, msg):
        """One record through the real provider: enricher first, then the live sink."""
        import logging

        from helpers.otel_logs import logging_handler
        from opentelemetry.sdk._logs import LoggerProvider
        from opentelemetry.sdk.resources import Resource

        from hermes_otel.log_handler import HermesLogProcessor, LocalStoreLogProcessor

        def resolve():
            found = tracker.single_active_session()
            if not found:
                return None
            sid, root = found
            return str(sid), tracker.get_current_parent(str(sid)) or root

        provider = LoggerProvider(resource=Resource.create({}))
        provider.add_log_record_processor(HermesLogProcessor(resolve=resolve, tracker=tracker))
        provider.add_log_record_processor(LocalStoreLogProcessor(store))
        handler = logging_handler(level=logging.INFO, logger_provider=provider)
        lg = logging.getLogger(f"test.live.{logger_name}")
        previous = (lg.propagate, lg.level)
        lg.propagate = False
        lg.setLevel(logging.INFO)
        lg.addHandler(handler)
        try:
            lg.info(msg)
        finally:
            lg.removeHandler(handler)
            lg.propagate, lg.level = previous

    def test_one_active_session_attributes_the_line(self, store):
        from hermes_otel.span_tracker import SpanTracker

        tracker = SpanTracker()
        tracker.push_parent(self._root(0xABC), session_id="sess-1")
        self._emit(store, tracker, "agent.loop", "hello")
        (rec,) = store.logs()
        assert rec["session_id"] == "sess-1"
        assert rec["trace_id"] == format(0xABC, "032x")
        assert rec["attributes"]["hermes.log.attribution"] == "single_session"
        assert [l["body"] for l in store.query_logs(session="sess-1")] == ["hello"]

    def test_two_active_sessions_stay_unattributed(self, store):
        from hermes_otel.span_tracker import SpanTracker

        tracker = SpanTracker()
        tracker.push_parent(self._root(1), session_id="a")
        tracker.push_parent(self._root(2), session_id="b")
        self._emit(store, tracker, "x", "ambiguous")
        (rec,) = store.logs()
        assert rec["session_id"] is None and rec["trace_id"] is None
        assert "hermes.log.attribution" not in rec["attributes"]
        assert tracker.single_active_session() is None
        tracker.pop_parent(session_id="b")
        assert tracker.single_active_session()[0] == "a"
