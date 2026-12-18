"""``trace_scope: turn | session`` (#735): one trace per turn by default; with
``session`` the session span stays open across the session's turns and ends on
finalize or reset, at process exit, or after ``session_idle_timeout_ms``."""

from __future__ import annotations

import threading
import time

import pytest
from parity_hooks.scenarios import Turn

from hermes_otel import hooks
from hermes_otel import span_names as SN
from hermes_otel.plugin_config import HermesOtelConfig, normalize_yaml_data, resolve_fields


def _sessions(exporter, sid=None):
    out = [s for s in exporter.get_finished_spans() if s.name == SN.SESSION]
    if sid is not None:
        out = [s for s in out if s.attributes.get("session.id") == sid]
    return out


def _turns(exporter, sid):
    return [
        s
        for s in exporter.get_finished_spans()
        if s.name == SN.TURN and s.attributes.get("session.id") == sid
    ]


def _turn(sid, n, *, first, platform="api_server", tools=0):
    t = Turn(sid, f"{sid}-t{n}", platform=platform, first=first)
    t.model_step(tool_calls=tools)
    for i in range(tools):
        t.tool("terminal", f"{sid}-{n}-call-{i}")
    if tools:
        t.model_step()
    t.end()


@pytest.fixture()
def scoped(inmemory_otel_setup):
    exporter, plugin = inmemory_otel_setup

    def use(**fields):
        plugin.config = HermesOtelConfig(**fields)
        return exporter

    return plugin, use


class TestConfig:
    def test_default_is_turn(self):
        assert HermesOtelConfig().trace_scope == "turn"

    def test_yaml_and_env(self, monkeypatch):
        cfg = resolve_fields(normalize_yaml_data({"trace_scope": "Session"}, notice=False))[0]
        assert cfg.trace_scope == "session"
        monkeypatch.setenv("HERMES_OTEL_TRACE_SCOPE", "turn")
        monkeypatch.setenv("HERMES_OTEL_SESSION_IDLE_TIMEOUT_MS", "5000")
        cfg = resolve_fields(normalize_yaml_data({"trace_scope": "session"}, notice=False))[0]
        assert cfg.trace_scope == "turn" and cfg.session_idle_timeout_ms == 5000

    def test_unknown_value_keeps_the_default(self):
        cfg = resolve_fields(normalize_yaml_data({"trace_scope": "forever"}, notice=False))[0]
        assert cfg.trace_scope == "turn"


class TestTurnScope:
    def test_each_turn_is_its_own_trace(self, scoped):
        plugin, use = scoped
        exporter = use()
        _turn("s-gw", 1, first=True)
        _turn("s-gw", 2, first=False, tools=1)
        sessions = _sessions(exporter, "s-gw")
        turns = _turns(exporter, "s-gw")
        assert len(sessions) == 2 and len(turns) == 2
        assert len({t.context.trace_id for t in turns}) == 2
        assert all("hermes.session.end_reason" not in s.attributes for s in sessions)
        assert not plugin.spans.idle_scopes(-1.0)

    def test_the_session_span_describes_its_one_turn(self, scoped):
        # A backend's list, model filter and free-text search read the root.
        from hermes_otel.semconv import TURN_DESCRIBING_KEYS

        _, use = scoped
        exporter = use()
        _turn("s-desc", 1, first=True, tools=1)
        (session,) = _sessions(exporter, "s-desc")
        (turn,) = _turns(exporter, "s-desc")
        copied = {k: turn.attributes[k] for k in TURN_DESCRIBING_KEYS if k in turn.attributes}
        assert copied.get("llm.model_name")
        for key, value in copied.items():
            assert session.attributes.get(key) == value, key


class TestSessionScope:
    def test_the_session_span_keeps_no_turn_model(self, scoped):
        # Several turns may differ, so no one turn describes the span.
        _, use = scoped
        exporter = use(trace_scope="session")
        _turn("s-many", 1, first=True)
        _turn("s-many", 2, first=False)
        hooks.on_session_finalize(session_id="s-many", platform="api_server")
        (session,) = _sessions(exporter, "s-many")
        assert "llm.model_name" not in session.attributes

    def test_two_turns_one_trace_ended_by_finalize(self, scoped):
        plugin, use = scoped
        exporter = use(trace_scope="session")
        _turn("s-gw", 1, first=True)
        _turn("s-gw", 2, first=False, tools=1)
        assert _sessions(exporter, "s-gw") == []  # still open between turns
        turns = _turns(exporter, "s-gw")
        assert len(turns) == 2 and len({t.context.trace_id for t in turns}) == 1
        hooks.on_session_finalize(session_id="s-gw", platform="api_server", reason="expired")
        (session,) = _sessions(exporter, "s-gw")
        assert {t.parent.span_id for t in turns} == {session.context.span_id}
        a = session.attributes
        assert a["hermes.session.end_reason"] == "finalize"
        assert a["hermes.session.turn_count"] == 2
        assert a["hermes.turn.number"] == 2
        per_turn = [t.attributes.get("gen_ai.usage.input_tokens") for t in turns]
        assert a["gen_ai.usage.input_tokens"] == sum(per_turn)
        assert session.status.status_code.name == "OK"

    def test_reset_ends_the_old_session_span(self, scoped):
        plugin, use = scoped
        exporter = use(trace_scope="session")
        _turn("s-old", 1, first=True, platform="cli")
        hooks.on_session_reset(old_session_id="s-old", new_session_id="s-new", reason="/new")
        (session,) = _sessions(exporter, "s-old")
        assert session.attributes["hermes.session.end_reason"] == "reset"

    def test_idle_timeout_ends_the_span_and_the_next_turn_opens_a_new_trace(self, scoped):
        plugin, use = scoped
        exporter = use(trace_scope="session", session_idle_timeout_ms=60_000)
        _turn("s-gw", 1, first=True)
        assert plugin.sweep_idle_sessions() == []  # not idle long enough
        plugin.spans.mark_scope_idle("s-gw", since=time.perf_counter() - 61)
        assert plugin.sweep_idle_sessions() == ["s-gw"]
        (first,) = _sessions(exporter, "s-gw")
        assert first.attributes["hermes.session.end_reason"] == "idle_timeout"
        _turn("s-gw", 2, first=False)
        hooks.on_session_finalize(session_id="s-gw", platform="api_server", reason="expired")
        second = [s for s in _sessions(exporter, "s-gw") if s is not first]
        assert len(second) == 1 and second[0].context.trace_id != first.context.trace_id

    def test_the_orphan_sweep_closes_the_turn_and_leaves_the_session_to_the_timeout(self, scoped):
        plugin, use = scoped
        exporter = use(trace_scope="session", root_span_ttl_ms=1000, session_idle_timeout_ms=60_000)
        t = Turn("s-stuck", "stuck-t1", platform="api_server")
        t.model_step()
        plugin.spans.register_turn("s-stuck", started_at=time.perf_counter() - 5)
        assert plugin.sweep_expired_turns() == ["s-stuck"]
        (turn,) = _turns(exporter, "s-stuck")
        assert turn.attributes["hermes.turn.final_status"] == "timed_out"
        assert _sessions(exporter, "s-stuck") == []  # the session span waits for the timeout
        plugin.spans.mark_scope_idle("s-stuck", since=time.perf_counter() - 61)
        plugin.sweep_expired_turns()
        (session,) = _sessions(exporter, "s-stuck")
        assert session.attributes["hermes.session.end_reason"] == "idle_timeout"

    def test_an_open_turn_is_never_idle(self, scoped):
        plugin, use = scoped
        use(trace_scope="session", session_idle_timeout_ms=1)
        _turn("s-gw", 1, first=True)
        Turn("s-gw", "s-gw-t2", platform="api_server", first=False)  # turn 2 open
        plugin.spans.mark_scope_idle("s-gw", since=time.perf_counter() - 10)
        assert plugin.sweep_idle_sessions() == []

    def test_a_resumed_session_without_on_session_start(self, scoped):
        """A session resumed in this process fires no on_session_start: its
        synthesized first turn opens the span and the next turns join it."""
        plugin, use = scoped
        exporter = use(trace_scope="session")
        for n in (1, 2, 3):
            _turn("s-resume", n, first=False, platform="cli")
        hooks.on_session_finalize(session_id="s-resume", platform="cli", reason="cli_exit")
        turns = _turns(exporter, "s-resume")
        (session,) = _sessions(exporter, "s-resume")
        assert len(turns) == 3
        assert {t.context.trace_id for t in turns} == {session.context.trace_id}
        assert session.attributes["hermes.session.turn_count"] == 3

    def test_a_gateway_serving_several_sessions_at_once(self, scoped):
        plugin, use = scoped
        exporter = use(trace_scope="session")
        order = [("s-a", 1, True), ("s-b", 1, True), ("s-a", 2, False), ("s-b", 2, False)]
        for sid, n, first in order:  # each turn on its own thread, as the gateway runs them
            th = threading.Thread(target=_turn, args=(sid, n), kwargs={"first": first})
            th.start()
            th.join()
        for sid in ("s-a", "s-b"):
            hooks.on_session_finalize(session_id=sid, platform="api_server", reason="expired")
        traces = {}
        for sid in ("s-a", "s-b"):
            (session,) = _sessions(exporter, sid)
            turns = _turns(exporter, sid)
            assert len(turns) == 2
            assert {t.context.trace_id for t in turns} == {session.context.trace_id}
            assert session.attributes["hermes.session.turn_count"] == 2
            traces[sid] = session.context.trace_id
        assert traces["s-a"] != traces["s-b"]

    def test_a_failed_turn_marks_the_session_error(self, scoped):
        plugin, use = scoped
        exporter = use(trace_scope="session")
        t = Turn("s-bad", "bad-t1", platform="cli")
        t.failed_step(attempts=1)
        hooks.on_session_finalize(session_id="s-bad", platform="cli", reason="cli_exit")
        (session,) = _sessions(exporter, "s-bad")
        assert session.status.status_code.name == "ERROR"
        assert session.attributes["hermes.session.end_reason"] == "finalize"

    def test_process_exit_ends_the_open_session_span(self, scoped):
        plugin, use = scoped
        exporter = use(trace_scope="session")
        _turn("s-gw", 1, first=True)
        plugin.shutdown()
        (session,) = _sessions(exporter, "s-gw")
        assert session.attributes["hermes.session.end_reason"] == "process_exit"


class TestLocalStoreSessionRows:
    """The local store's session row counts every turn once and every model call
    once in both scopes (one trace per turn, or one trace per session)."""

    @pytest.mark.parametrize("scope", ["turn", "session"])
    def test_turns_and_tokens(self, scoped, tmp_path, scope):
        from hermes_otel.local_store import LocalStore
        from hermes_otel.pipeline import _serialize_span

        _plugin, use = scoped
        exporter = use(trace_scope=scope)
        for n in (1, 2, 3):
            _turn("s-res", n, first=n == 1, tools=1 if n == 1 else 0)
        hooks.on_session_finalize(session_id="s-res", platform="api_server", reason="expired")
        spans = exporter.get_finished_spans()
        store = LocalStore(db_path=str(tmp_path / "live.db"))
        try:
            for s in spans:
                store.add_span(_serialize_span(s))
            store.flush()
            (row,) = store.sessions()["sessions"]
        finally:
            store.close()
        chat = sum(
            s.attributes.get("gen_ai.usage.total_tokens") or 0
            for s in spans
            if s.name.startswith(SN.CHAT + " ")
        )
        assert row["turns"] == 3
        assert row["tokens"] == chat


class TestBackendSessionRows:
    """A backend card is the trace's root alone. With ``trace_scope: session``
    one trace holds every turn, so the session row reads the session span's
    ``hermes.session.turn_count`` (a card attribute) instead of counting one
    turn per trace. ``groupBySession`` in ``dashboard-ui/src/core/lib.ts`` is
    the TypeScript twin (``dashboard-ui/test/sessions-group.test.ts``)."""

    @pytest.mark.parametrize("scope", ["turn", "session"])
    def test_turns_counted_from_cards(self, scoped, scope):
        from hermes_otel.dashboard.backends.shapes import card_attrs, card_row
        from hermes_otel.query_sources import sessions_from_rows, trace_row_from_card

        _plugin, use = scoped
        exporter = use(trace_scope=scope)
        for n in (1, 2, 3):
            _turn("s-card", n, first=n == 1, tools=1 if n == 1 else 0)
        hooks.on_session_finalize(session_id="s-card", platform="api_server", reason="expired")
        roots = [s for s in exporter.get_finished_spans() if s.parent is None]
        assert len(roots) == (3 if scope == "turn" else 1)
        rows = [
            trace_row_from_card(
                card_row(
                    format(r.context.trace_id, "032x"),
                    span_id=format(r.context.span_id, "016x"),
                    name=r.name,
                    attrs=card_attrs(dict(r.attributes), r.name),
                    start_ns=r.start_time,
                    duration_ms=(r.end_time - r.start_time) / 1e6,
                )
            )
            for r in roots
        ]
        (row,) = sessions_from_rows(rows)
        assert row["turns"] == 3
        assert len(row["traceIds"]) == len(roots)
