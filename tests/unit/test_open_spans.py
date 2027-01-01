"""The running spans beside the local store's rows (``open_spans``), the
processor that records them, and the two routes the theater reads."""

from __future__ import annotations

import json
import sqlite3
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from opentelemetry.sdk.trace import TracerProvider

from hermes_otel import open_spans
from hermes_otel.dashboard import local_api
from hermes_otel.dashboard.theater import HEAD_CHARS, TAIL_CHARS, shorten, slim
from hermes_otel.local_store import LocalStore


def _span(sid, tid="t1", start=None, **attributes):
    return {
        "trace_id": tid,
        "span_id": sid,
        "parent_span_id": None,
        "name": "hermes.turn",
        "start_time_unix_nano": start or time.time_ns(),
        "attributes": attributes,
    }


@pytest.fixture
def store(tmp_path):
    s = LocalStore(db_path=str(tmp_path / "s.db"))
    s._stop.set()  # the test commits, not the writer thread
    yield s
    s.close()


def _ids(store, trace_id=None):
    return [s["span_id"] for s in store.running(trace_id)]


class TestOpenSpans:
    def test_a_started_span_is_running_until_it_ends(self, store):
        store.span_started("a", lambda: _span("a", start=1))
        store.span_started("b", lambda: _span("b", tid="t2", start=2))
        store.flush()
        assert _ids(store) == ["a", "b"]
        assert _ids(store, "t2") == ["b"]
        assert all(s["open"] is True for s in store.running())
        store.span_ended("a")
        store.flush()
        assert _ids(store) == ["b"]

    def test_a_span_that_ends_before_the_commit_is_never_written(self, store):
        store.span_started("a", lambda: pytest.fail("built for nothing"))
        store.span_ended("a")
        store.flush()
        assert _ids(store) == []

    def test_attributes_set_right_after_opening_are_picked_up(self, store):
        attributes = {}
        store.span_started("a", lambda: _span("a", start=1, **attributes))
        store.flush()
        attributes["input.value"] = "the prompt"
        store.flush()
        assert store.running()[0]["attributes"] == {"input.value": "the prompt"}

    def test_a_snapshot_that_cannot_be_built_does_not_stop_the_finished_rows(self, store):
        def broken():
            raise RuntimeError("dictionary changed size during iteration")

        store.span_started("a", broken)
        store.add_span({**_span("z"), "status": "OK"})
        assert store.flush() == 1
        assert _ids(store) == []

    def test_a_process_that_died_is_not_shown_as_running(self, store, monkeypatch):
        store.span_started("a", lambda: _span("a", start=1))
        store.flush()
        later = time.time_ns() + int((open_spans.STALE_AFTER_S + 1) * 1e9)
        monkeypatch.setattr(open_spans.time, "time_ns", lambda: later)
        assert _ids(store) == []

    def test_the_heartbeat_keeps_a_long_span_running(self, store, monkeypatch):
        store.span_started("a", lambda: _span("a", start=1))
        store.flush()
        later = time.time_ns() + int((open_spans.STALE_AFTER_S + 1) * 1e9)
        monkeypatch.setattr(open_spans.time, "time_ns", lambda: later)
        store.open_spans._beat_at = 0.0
        store.flush()
        assert _ids(store) == ["a"]

    def test_rows_long_dead_are_deleted_by_the_next_writer(self, tmp_path, monkeypatch):
        path = str(tmp_path / "s.db")
        dead, live = LocalStore(db_path=path), LocalStore(db_path=path)
        for s in (dead, live):
            s._stop.set()
        dead.span_started("old", lambda: _span("old", start=1))
        dead.flush()
        later = time.time_ns() + int((open_spans._FORGET_AFTER_S + 1) * 1e9)
        monkeypatch.setattr(open_spans.time, "time_ns", lambda: later)
        live.span_started("new", lambda: _span("new", start=2))
        live.flush()
        with sqlite3.connect(path) as c:
            assert [r[0] for r in c.execute("SELECT span_id FROM open_spans")] == ["new"]
        live.close()
        dead.close()

    def test_closing_the_store_clears_its_own_rows_only(self, tmp_path):
        path = str(tmp_path / "s.db")
        one, two = LocalStore(db_path=path), LocalStore(db_path=path)
        for s, sid in ((one, "a"), (two, "b")):
            s._stop.set()
            s.span_started(sid, lambda sid=sid: _span(sid, start=1))
            s.flush()
        assert sorted(_ids(two)) == ["a", "b"]
        one.close()
        assert _ids(two) == ["b"]
        two.close()

    def test_a_failed_commit_is_tried_again(self, store):
        store.span_started("a", lambda: _span("a", start=1))
        batch = store.open_spans.take()
        store.open_spans.put_back(batch)
        store.flush()
        assert _ids(store) == ["a"]

    def test_a_file_without_the_table_has_nothing_running(self, tmp_path):
        with sqlite3.connect(str(tmp_path / "old.db")) as c:
            assert open_spans.read(c) == []

    def test_clear_forgets_what_is_running(self, store):
        store.span_started("a", lambda: _span("a", start=1))
        store.flush()
        store.clear()
        assert _ids(store) == []


class TestProcessor:
    @pytest.fixture
    def tracer(self, store):
        from hermes_otel.pipeline import _LocalStoreSpanProcessor

        provider = TracerProvider()
        provider.add_span_processor(_LocalStoreSpanProcessor(store))
        return provider.get_tracer("t")

    def test_a_span_moves_from_running_to_finished(self, store, tracer):
        span = tracer.start_span("execute_tool terminal", attributes={"tool.name": "terminal"})
        store.flush()
        (running,) = store.running()
        assert running["name"] == "execute_tool terminal"
        assert running["attributes"]["tool.name"] == "terminal"
        span.end()
        store.flush()
        assert store.running() == []
        (finished,) = store.trace_since(running["trace_id"], 0)
        assert finished["span_id"] == running["span_id"]

    def test_a_running_span_is_redacted_and_has_no_conversation(self, store, tracer):
        secret = "sk-proj-" + "a1B2c3D4" * 6
        tracer.start_span("execute_tool terminal", attributes={"input.value": f"echo {secret}"})
        tracer.start_span("chat m", attributes={"gen_ai.input.messages": "[]", "input.value": "x"})
        store.flush()
        assert secret not in json.dumps(store.running())
        chat = next(s for s in store.running() if s["name"] == "chat m")
        assert chat["attributes"] == {}


class TestRoutes:
    @pytest.fixture
    def client(self, store, monkeypatch):
        monkeypatch.setattr(local_api, "_get_local_store", lambda: store)
        app = FastAPI()
        app.include_router(local_api.router)
        return TestClient(app)

    def test_now_lists_the_running_spans_with_the_servers_clock(self, store, client):
        store.span_started("a", lambda: _span("a"))
        store.flush()
        body = client.get("/local/now").json()
        assert body["live"] is True
        assert [s["span_id"] for s in body["open"]] == ["a"]
        assert abs(body["now_ns"] - time.time_ns()) < 5e9

    def test_a_trace_is_read_from_a_cursor(self, store, client):
        store.add_span({**_span("a"), "status": "OK"})
        store.flush()
        first = client.get("/local/theater/t1").json()
        assert [s["span_id"] for s in first["spans"]] == ["a"]
        again = client.get("/local/theater/t1", params={"since": first["cursor"]}).json()
        assert again["spans"] == [] and again["cursor"] == first["cursor"]
        store.add_span({**_span("b"), "status": "OK"})
        store.flush()
        more = client.get("/local/theater/t1", params={"since": first["cursor"]}).json()
        assert [s["span_id"] for s in more["spans"]] == ["b"]

    def test_an_id_that_is_not_one_is_refused(self, client):
        assert client.get("/local/theater/a%20b").status_code == 400

    def test_without_a_store(self, monkeypatch):
        monkeypatch.setattr(local_api, "_get_local_store", lambda: None)
        app = FastAPI()
        app.include_router(local_api.router)
        c = TestClient(app)
        assert c.get("/local/now").json()["live"] is False
        assert c.get("/local/theater/t1", params={"since": 7}).json()["cursor"] == 7


class TestSlim:
    def test_the_conversation_and_the_duplicates_are_left_out(self):
        tool = slim(
            _span(
                "a", **{"input.value": "{}", "gen_ai.tool.call.arguments": "{}", "tool.name": "x"}
            )
        )
        assert tool["attributes"] == {"gen_ai.tool.call.arguments": "{}", "tool.name": "x"}
        chat = {**_span("b", **{"input.value": "x", "gen_ai.input.messages": "[]", "k": 1})}
        assert slim({**chat, "name": "chat m"})["attributes"] == {"k": 1}

    def test_a_turn_keeps_its_prompt(self):
        assert slim(_span("a", **{"input.value": "hi"}))["attributes"] == {"input.value": "hi"}

    def test_long_text_keeps_its_start_and_its_end(self):
        text = "a" * 9000 + "the end"
        out = shorten(text)
        assert len(out) < HEAD_CHARS + TAIL_CHARS + 60
        assert out.startswith("aaa") and out.endswith("the end") and "left out" in out
        assert shorten("short") == "short"

    def test_a_long_document_still_parses(self):
        result = json.dumps({"output": "x" * 20000, "exit_code": 1})
        out = json.loads(slim(_span("a", r=result))["attributes"]["r"])
        assert out["exit_code"] == 1 and len(out["output"]) < 6000

    def test_a_clipped_document_is_shortened_as_text(self):
        out = slim(_span("a", r='{"output": "' + "x" * 20000))["attributes"]["r"]
        assert out.startswith('{"output"') and len(out) < 6000
