"""Local store hardening (#291): ok means no errors, partial traces, exact-ish
model filter, LIKE escaping, kinds, sessions paging, flush re-queue, corrupt
file, in-place migration, host-sample cap, trim on open.
"""

from __future__ import annotations

import sqlite3
import threading

from helpers.local_store import NOW  # noqa: E402
from helpers.local_store import span as _span  # noqa: E402

from hermes_otel import local_store as ls
from hermes_otel import local_store_registry as reg
from hermes_otel.local_store import HOST_SAMPLE_MAX_ROWS, SCHEMA_VERSION, LocalStore
from hermes_otel.local_summary import root_of, summarize_trace, trace_totals


class TestStatusAndPartial:
    def test_ok_means_no_error_span_in_the_trace(self, store):
        store.add_span(_span("bad", "execute_tool terminal", "c", "r", status="ERROR"))
        store.add_span(_span("bad", "agent", "r", None))
        store.add_span(_span("good", "agent", "r2", None))
        assert [t["traceId"] for t in store.query_traces(status="ok")["traces"]] == ["good"]
        assert [t["traceId"] for t in store.query_traces(status="error")["traces"]] == ["bad"]

    def test_in_flight_trace_is_partial_not_a_child(self, store):
        early = _span(
            "t", "chat m", "a1", "l", {"gen_ai.usage.total_tokens": 10}, NOW - 9_000_000_000
        )
        late = _span("t", "chat m", "a2", "l", {"gen_ai.usage.total_tokens": 20})
        tool = _span("t", "execute_tool x", "c", "l", start=NOW - 5_000_000_000)
        store.add_span(late)
        store.add_span(tool)
        store.add_span(early)
        (row,) = store.query_traces()["traces"]
        assert row["partial"] is True
        assert row["rootName"] == "chat m" and row["tokens"] == 30  # api sum, not one call
        root, partial = root_of([late, tool, early])
        assert partial and root is early
        assert trace_totals([late, early])["tokens"] == 30
        store.add_span(_span("t", "agent", "l", None, {"gen_ai.usage.total_tokens": 30}))
        (row,) = store.query_traces()["traces"]
        assert row["partial"] is False and row["rootName"] == "agent"
        assert store.trace("t")["trace"]["partial"] is False

    def test_summarize_single_orphan(self):
        s = summarize_trace([_span("t", "execute_tool x", "c", "missing")])
        assert s["partial"] is True and s["rootName"] == "execute_tool x"


class TestFilters:
    def test_model_matches_the_attribute_not_the_prompt(self, store):
        store.add_span(
            _span(
                "a",
                "agent",
                "r",
                None,
                {"gen_ai.request.model": "claude-x", "output.value": "we talked about gpt-4"},
            )
        )
        store.add_span(_span("b", "agent", "r2", None, {"llm.model_name": "openai/gpt-4o"}))
        assert [t["traceId"] for t in store.query_traces(model="gpt-4")["traces"]] == ["b"]
        assert store.query_traces(model="claude")["total"] == 1

    def test_like_wildcards_are_literal(self, store):
        store.add_span(
            _span("a", "execute_tool read_file", "r", None, {"input.value": "100% done"})
        )
        store.add_span(_span("b", "execute_tool readXfile", "r2", None, {"input.value": "plain"}))
        assert store.query_traces(name="read_file")["total"] == 1
        assert store.query_traces(text="100%")["total"] == 1
        assert store.query_traces(text="%")["total"] == 1
        store.add_log({"body": "50% there", "time_unix_nano": NOW})
        store.add_log({"body": "nothing", "time_unix_nano": NOW})
        assert len(store.query_logs(text="%")) == 1

    def test_kind_other_and_attribute_kinds(self, store):
        store.add_span(_span("a", "mcp.ping", "r", None))
        store.add_span(_span("b", "x", "r2", None, {"hermes.span_kind": "skill"}))
        store.add_span(_span("c", "hermes.approval rm", "r3", None))
        store.add_span(_span("d", "execute_tool x", "r4", None))
        store.add_span(
            _span("e", "human_input.clarify", "r5", None, {"hermes.span_kind": "human_input"})
        )
        assert [t["traceId"] for t in store.query_traces(kind="other")["traces"]] == ["a"]
        assert [t["traceId"] for t in store.query_traces(kind="skill")["traces"]] == ["b"]
        assert [t["traceId"] for t in store.query_traces(kind="approval")["traces"]] == ["c"]
        assert store.query_traces(kind="tool")["total"] == 1
        assert [t["traceId"] for t in store.query_traces(kind="human_input")["traces"]] == ["e"]

    def test_offset_past_the_end_and_has_more(self, store):
        for i in range(3):
            store.add_span(_span(f"t{i}", "agent", f"r{i}", None, start=NOW - (i + 2) * 10**9))
        page = store.query_traces(limit=2)
        assert len(page["traces"]) == 2 and page["has_more"] is True
        last = store.query_traces(limit=2, offset=2)
        assert len(last["traces"]) == 1 and last["has_more"] is False
        assert store.query_traces(limit=2, offset=99) == {
            "traces": [],
            "total": 3,
            "has_more": False,
            "next_before_ns": None,
        }

    def test_keyset_cursor_survives_a_newer_trace_between_pages(self, store):
        for i in (3, 2, 1):  # t3 oldest … t1 newest
            store.add_span(_span(f"t{i}", "agent", f"r{i}", None, start=NOW - i * 10**10))
        page1 = store.query_traces(limit=1)
        assert [t["traceId"] for t in page1["traces"]] == ["t1"] and page1["has_more"]
        assert page1["next_before_ns"] == NOW - 10**10
        # A newer turn lands between page 1 and page 2: an offset page would
        # show t1 again; the cursor page does not.
        store.add_span(_span("t0", "agent", "r0", None, start=NOW - 5 * 10**9))
        page2 = store.query_traces(limit=1, before_ns=page1["next_before_ns"])
        assert [t["traceId"] for t in page2["traces"]] == ["t2"] and page2["has_more"]
        assert page2["total"] == 4  # total ignores the cursor
        page3 = store.query_traces(limit=1, before_ns=page2["next_before_ns"])
        assert [t["traceId"] for t in page3["traces"]] == ["t3"] and not page3["has_more"]
        page4 = store.query_traces(limit=1, before_ns=page3["next_before_ns"])
        assert page4["traces"] == [] and page4["next_before_ns"] is None
        # Nothing skipped, nothing repeated across the three pages.
        seen = [t["traceId"] for p in (page1, page2, page3) for t in p["traces"]]
        assert seen == ["t1", "t2", "t3"]


class TestSessions:
    def test_every_session_counted_newest_first_with_has_more(self, store):
        for i in range(5):
            store.add_span(
                _span(
                    f"t{i}",
                    "agent",
                    f"r{i}",
                    None,
                    {"hermes.session_id": f"s{i}"},
                    start=NOW - (i + 2) * 10**9,
                    end=NOW - (i + 1) * 10**9,
                )
            )
        out = store.sessions(limit=2)
        assert [s["session"] for s in out["sessions"]] == ["s0", "s1"] and out["has_more"]
        assert store.sessions(limit=10)["has_more"] is False


class TestBuckets:
    def test_every_aggregation_and_missing_group_attribute(self, store):
        base = NOW - 10 * 60 * 10**9
        base -= base % (60 * 10**9)
        for v, attrs in ((1, {"m": "a"}), (3, {"m": "a"}), (5, {})):
            store.add_metric("x", v, attrs, base + 1)
        for agg, want in (("sum", 9.0), ("count", 3.0), ("avg", 3.0), ("max", 5.0), ("last", 5.0)):
            out = store.metric_buckets("x", base, base + 60 * 10**9, 60, agg=agg)
            assert out["series"]["_"][0] == want, agg
        grouped = store.metric_buckets("x", base, base + 60 * 10**9, 60, group_by="m")
        assert set(grouped["series"]) == {"a", "—"}


class TestDurability:
    def test_terminal_close_keeps_failed_batch_retryable(self, tmp_path):
        path = str(tmp_path / "terminal-lock.db")
        store = LocalStore(db_path=path)
        store._stop.set()  # keep the repro on this thread
        store._conn().execute("PRAGMA busy_timeout=50")
        other = sqlite3.connect(path)
        other.execute("BEGIN EXCLUSIVE")
        try:
            store.add_span(_span("t", "agent", "r", None))

            assert store.close() is False
            assert store._closed is False
            assert store.stats()["pending"] == 1

            other.rollback()
            other.close()
            assert store.flush() == 1
            assert store.stats()["spans"] == 1
            assert store.close() is True
        finally:
            try:
                other.rollback()
            except sqlite3.Error:
                pass
            other.close()
            store.close()

    def test_commit_failure_holds_the_batch(self, tmp_path):
        path = str(tmp_path / "locked.db")
        s = LocalStore(db_path=path)
        try:
            s._stop.set()  # flush on this thread only (no writer thread, no 3 s wait)
            s._conn().execute("PRAGMA busy_timeout=50")
            other = sqlite3.connect(path)
            other.execute("BEGIN EXCLUSIVE")
            s.add_span(_span("t", "agent", "r", None))
            assert s.flush() == 0
            assert s.stats()["pending"] == 1 and "locked" in s.stats()["write_error"].lower()
            other.rollback()
            other.close()
            assert s.flush() == 1
            st = s.stats()
            assert st["spans"] == 1 and "pending" not in st and "write_error" not in st
        finally:
            s.close()

    def test_held_rows_are_bounded(self, tmp_path, monkeypatch):
        monkeypatch.setattr(ls, "MAX_PENDING_ROWS", 10)
        path = str(tmp_path / "locked.db")
        s = LocalStore(db_path=path)
        try:
            s._stop.set()
            s._conn().execute("PRAGMA busy_timeout=20")
            other = sqlite3.connect(path)
            other.execute("BEGIN EXCLUSIVE")
            for i in range(30):
                s.add_span(_span("t", str(i), f"r{i}", None))
                s.flush()
            assert s.stats()["pending"] <= 10
            other.rollback()
            other.close()
            s.flush()
            assert [x["name"] for x in s.spans(limit=1)] == ["29"]  # the newest survived
        finally:
            s.close()

    def test_corrupt_file_is_reported_not_hidden(self, tmp_path):
        path = tmp_path / "corrupt.db"
        path.write_bytes(b"this is not a sqlite file" * 100)
        s = LocalStore(db_path=str(path))
        try:
            st = s.stats()
            assert st["spans"] == 0 and "open_error" in st
            assert "DatabaseError" in st["open_error"] or "not a database" in st["open_error"]
            s.add_span(_span("t", "agent", "r", None))  # never raises
            s.flush()
        finally:
            s.close()

    def test_read_failure_answers_empty_and_logs_once(self, tmp_path, monkeypatch):
        """Every reader goes through ``_read`` (#518): a file that turns bad
        after the store opened answers the empty envelope and says why in the
        debug log, once, instead of failing silently."""
        logged = []
        monkeypatch.setattr("hermes_otel.debug_utils.debug_log", lambda msg: logged.append(msg))
        path = tmp_path / "live.db"
        s = LocalStore(db_path=str(path))
        s.add_span(_span("t", "agent", "r", None))
        s.flush()
        # Drop only the current connection: ``close()`` is terminal now, so
        # corruption must be exercised through the reconnect path directly.
        s._local.conn.close()
        s._local.conn = None
        with s._conns_lock:
            s._conns.clear()
        path.write_bytes(b"this is not a sqlite file" * 100)
        assert s.query_traces() == {
            "traces": [],
            "total": 0,
            "has_more": False,
            "next_before_ns": None,
        }
        assert len(logged) == 1
        assert logged[0].startswith(f"local store: read from {path} failed (DatabaseError")
        assert s.spans() == [] and s.cursor() == 0  # the others answer empty too
        s.close()


class TestMigration:
    def _v2_file(self, path, version=2):
        c = sqlite3.connect(path)
        c.execute(
            "CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL,"
            " ts INTEGER NOT NULL, data TEXT NOT NULL, trace_id TEXT, span_id TEXT,"
            " parent_span_id TEXT, session_id TEXT, name TEXT, status TEXT, start_ns INTEGER,"
            " end_ns INTEGER, duration_ms REAL, level INTEGER, logger TEXT, value REAL)"
        )
        c.execute(
            "INSERT INTO events(kind, ts, data, trace_id, span_id, name, status, start_ns)"
            " VALUES('span', ?, ?, 't', 'r', 'agent', 'OK', ?)",
            (NOW, '{"trace_id": "t", "span_id": "r", "name": "agent", "attributes": {}}', NOW),
        )
        c.execute(f"PRAGMA user_version={version}")
        c.commit()
        c.close()

    def test_v2_is_kept_and_stamped_v3(self, tmp_path):
        path = str(tmp_path / "v2.db")
        self._v2_file(path)
        s = LocalStore(db_path=path)
        try:
            assert s.stats()["spans"] == 1 and s.query_traces()["total"] == 1
            assert int(sqlite3.connect(path).execute("PRAGMA user_version").fetchone()[0]) == 3
        finally:
            s.close()

    def test_newer_file_is_read_but_never_restamped(self, tmp_path):
        path = str(tmp_path / "v9.db")
        self._v2_file(path, version=SCHEMA_VERSION + 6)
        s = LocalStore(db_path=path)
        try:
            assert s.stats()["spans"] == 1
            assert (
                int(sqlite3.connect(path).execute("PRAGMA user_version").fetchone()[0])
                == SCHEMA_VERSION + 6
            )
        finally:
            s.close()


class TestBounds:
    def test_trim_on_open_bounds_a_file_nobody_trimmed(self, tmp_path):
        path = str(tmp_path / "grow.db")
        w = LocalStore(db_path=path, max_rows=1000)
        for i in range(30):  # fewer than 64: never trimmed by the writer
            w.add_span(_span(f"t{i}", "agent", f"r{i}", None))
        w.close()
        r = LocalStore(db_path=path, max_rows=10)
        try:
            assert r.stats()["spans"] == 10
            assert r.spans(limit=1)[0]["name"] == "agent" and r.query_traces()["total"] == 10
        finally:
            r.close()

    def test_host_samples_cannot_evict_turn_metrics(self, tmp_path):
        s = LocalStore(db_path=str(tmp_path / "h.db"), max_rows=50)
        try:
            for i in range(5):
                s.add_metric("hermes.token.usage", 10, {"token_type": "input"}, NOW - i)
            for i in range(400):
                s.add_metric("process.cpu.utilization", 0.5, {}, NOW + i)
                s.add_metric("hw.gpu.utilization", 0.2, {}, NOW + i)
            s.flush()
            names = {n["name"]: n["count"] for n in s.metric_names()}
            assert names["hermes.token.usage"] == 5
            assert names["process.cpu.utilization"] + names["hw.gpu.utilization"] <= (
                HOST_SAMPLE_MAX_ROWS + 2 * 64
            )
        finally:
            s.close()

    def test_reader_uses_the_configured_limits(self, tmp_path, monkeypatch):
        monkeypatch.setattr(reg, "_LOCAL_STORE", None)
        monkeypatch.setattr(reg, "_STORES_BY_PATH", {})
        monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_PATH", str(tmp_path / "cfg.db"))
        monkeypatch.setattr(
            reg,
            "_configured_limits",
            lambda: {"max_rows": 123, "retention_hours": 0},
        )
        st = reg.get_local_store_for_home()
        try:
            assert st is not None and st.max_rows == 123 and st.retention_ns == 0
        finally:
            st.close()

    def test_configured_limits_read_the_plugin_config(self, tmp_path, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_MAX_ROWS", "77")
        monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_RETENTION_HOURS", "2")
        assert reg._configured_limits() == {
            "max_rows": 77,
            "retention_hours": 2.0,
            "read_only": False,
        }

    def test_read_only_mode_reaches_the_reader(self, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_MODE", "read_only")
        assert reg._configured_limits()["read_only"] is True


class TestCloseWindow:
    def test_row_arriving_during_close_reaches_the_terminal_flush(self, tmp_path):
        """A row queued while close() is in flight is drained, not dropped (#671).

        Refusing every write once closing began lost this row; keeping it
        lets the terminal flush write it.
        """
        db_path = str(tmp_path / "window.db")
        s = LocalStore(db_path=db_path)
        entered = threading.Event()
        release = threading.Event()
        real_flush = s._flush_pending

        def slow_flush(*args, **kwargs):
            entered.set()
            assert release.wait(timeout=5.0)
            return real_flush(*args, **kwargs)

        s._flush_pending = slow_flush
        closer = threading.Thread(target=s.close, name="close-window")
        closer.start()
        assert entered.wait(timeout=5.0)
        s.add_span({"name": "during-close"})
        assert len(s._pending) == 1
        release.set()
        closer.join(timeout=5.0)
        assert not closer.is_alive()
        conn = sqlite3.connect(db_path)
        try:
            rows = conn.execute("SELECT COUNT(*) FROM events").fetchone()[0]
        finally:
            conn.close()
        assert rows == 1
        assert s.dropped_after_close == 0

    def test_row_after_close_is_refused_and_counted(self, tmp_path):
        """Post-close rows cannot be kept; the drop is counted, not silent."""
        s = LocalStore(db_path=str(tmp_path / "after.db"))
        assert s.close() is True
        s.add_span({"name": "too-late"})
        assert s.dropped_after_close == 1

    def test_final_empty_check_and_closed_transition_are_atomic(self, tmp_path):
        """A row cannot slip between the final queue check and ``_closed``."""
        s = LocalStore(db_path=str(tmp_path / "atomic-finalize.db"))
        original_lock = s._pending_lock
        final_check_released = threading.Event()
        inserted = threading.Event()

        class GateLock:
            def __init__(self):
                self.close_releases = 0

            def __enter__(self):
                original_lock.acquire()
                return self

            def __exit__(self, *_exc):
                original_lock.release()
                if threading.current_thread().name == "atomic-closer":
                    self.close_releases += 1
                    if self.close_releases == 2:
                        final_check_released.set()
                        assert inserted.wait(timeout=5.0)

        s._pending_lock = GateLock()
        close_result = []
        closer = threading.Thread(
            target=lambda: close_result.append(s.close()), name="atomic-closer"
        )
        closer.start()
        assert final_check_released.wait(timeout=5.0)
        s.add_span({"name": "at-finalize"})
        inserted.set()
        closer.join(timeout=5.0)

        assert not closer.is_alive()
        assert close_result == [True]
        assert s._pending == []
        assert s.dropped_after_close == 0

    def test_public_flush_cannot_race_terminal_finalization(self, tmp_path):
        """A public flush cannot requeue rows after close reports success."""
        s = LocalStore(db_path=str(tmp_path / "flush-finalize.db"))
        terminal_drained = threading.Event()
        allow_close = threading.Event()
        public_flush_in_conn = threading.Event()
        release_public_flush = threading.Event()
        close_done = threading.Event()
        real_flush = s._flush_pending
        real_conn = s._conn

        def gated_flush(*args, **kwargs):
            result = real_flush(*args, **kwargs)
            if threading.current_thread().name == "terminal-closer":
                terminal_drained.set()
                assert allow_close.wait(timeout=5.0)
            return result

        def gated_conn(*args, **kwargs):
            if threading.current_thread().name == "public-flush":
                public_flush_in_conn.set()
                assert release_public_flush.wait(timeout=5.0)
            return real_conn(*args, **kwargs)

        s._flush_pending = gated_flush
        s._conn = gated_conn
        close_result = []

        def close_store():
            close_result.append(s.close())
            close_done.set()

        closer = threading.Thread(target=close_store, name="terminal-closer")
        closer.start()
        assert terminal_drained.wait(timeout=5.0)
        s.add_span({"name": "between-terminal-flush-and-finalize"})
        public = threading.Thread(target=s.flush, name="public-flush")
        public.start()

        raced = public_flush_in_conn.wait(timeout=0.2)
        allow_close.set()
        if raced:
            assert close_done.wait(timeout=5.0)
            release_public_flush.set()
        closer.join(timeout=5.0)
        public.join(timeout=5.0)

        assert not closer.is_alive() and not public.is_alive()
        assert close_result == [True]
        assert s._pending == []

    def test_failed_close_retries_after_transient_error(self, tmp_path):
        """A bounded failed close leaves the row for a later successful close."""
        s = LocalStore(db_path=str(tmp_path / "retry.db"))
        s.add_span({"name": "transient"})
        original_flush = s._flush_pending
        calls = {"n": 0}

        def failing_once(*, allow_closed=False):
            calls["n"] += 1
            if calls["n"] > 1:
                return 0
            s.last_write_error = "sqlite3: simulated transient failure"
            return 0

        s._flush_pending = failing_once
        assert s.close() is False
        assert s._closed is False
        assert s._pending
        s._flush_pending = original_flush
        assert s.close() is True
        assert s._pending == []

    def test_close_does_not_block_forever_on_another_threads_flush_lock(self, tmp_path):
        """Cross-thread flush lock contention is visible, not an infinite wait."""
        s = LocalStore(db_path=str(tmp_path / "held-flush.db"))
        entered = threading.Event()
        release = threading.Event()
        real_flush = s._flush_pending

        def held(*, allow_closed=False):
            entered.set()
            assert release.wait(timeout=5.0)
            return real_flush(allow_closed=allow_closed)

        s._flush_pending = held
        flusher = threading.Thread(target=s.flush, name="foreign-flush")
        flusher.start()
        assert entered.wait(timeout=5.0)

        closer = threading.Thread(target=s.close, name="held-closer")
        closer.start()
        assert closer.is_alive()
        release.set()
        flusher.join(timeout=5.0)
        closer.join(timeout=5.0)

        assert not flusher.is_alive() and not closer.is_alive()

    def test_close_fails_when_terminal_flush_lock_times_out(self, tmp_path):
        """A close that never got the flush lock must not report success.

        The foreign holder may have already taken a batch out of ``_pending``;
        closing successfully would let a failed commit requeue that batch into
        a closed store, where it can never be written.
        """
        s = LocalStore(db_path=str(tmp_path / "lock-timeout.db"))
        s.close_lock_timeout_s = 0.05
        assert s._flush_lock.acquire()
        try:
            result = []
            closer = threading.Thread(
                target=lambda: result.append(s.close()), name="timeout-closer"
            )
            closer.start()
            closer.join(timeout=10.0)
        finally:
            s._flush_lock.release()

        assert not closer.is_alive()
        assert result == [False]
        assert s._closed is False
        assert s.close() is True
