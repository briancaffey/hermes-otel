"""Compaction rotation (``post_compaction``): an in-flight turn survives the
session id changing under it.

When Hermes commits a full compaction it may retire the session id mid-turn:
the conversation continues under a new id and ``post_compaction`` fires once,
naming both ids. Without the migration the turn's root span and TTL record
stay under the retired id — the sweep finalizes the root as ``timed_out`` and
the successor's first LLM call synthesizes a second root, orphaning the spans
in between (the 86 orphaned child-session spans observed in Phoenix).
``on_post_compaction`` re-keys the in-flight state so the same root closes the
turn as ``completed`` under the new id.
"""

from hermes_otel import hooks
from hermes_otel.hooks import on_post_compaction
from hermes_otel.session_state import SessionState
from hermes_otel.span_tracker import SpanTracker

OLD, NEW = "20261128_000000_aaaaaa", "20261128_000000_bbbbbb"


def _pre_llm(session_id, first_turn):
    hooks.on_pre_llm_call(
        session_id=session_id,
        user_message="hi",
        conversation_history=[],
        is_first_turn=first_turn,
        model="m",
        platform="cli",
    )


def _post_llm(session_id, response="ok"):
    hooks.on_post_llm_call(
        session_id=session_id,
        user_message="hi",
        assistant_response=response,
        conversation_history=[],
        model="m",
        platform="cli",
    )


class TestOnPostCompaction:
    def test_in_flight_turn_migrates_to_the_successor(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup

        hooks.on_session_start(session_id=OLD, model="m", platform="cli")
        _pre_llm(OLD, True)
        old_root = plugin.spans.get_span(f"session:{OLD}")
        ttl = plugin.spans.turn_started_at(OLD)
        assert old_root is not None and ttl is not None

        on_post_compaction(
            session_id=NEW,
            old_session_id=OLD,
            kind="summarize",
            reason="threshold",
            before_tokens=100000,
            after_tokens=20000,
            messages_removed=40,
        )

        # The root was re-keyed, not recreated.
        assert plugin.spans.get_span(f"session:{OLD}") is None
        assert plugin.spans.get_span(f"session:{NEW}") is old_root
        # The turn registry moved, TTL preserved.
        assert plugin.spans.turn_started_at(OLD) is None
        assert plugin.spans.turn_started_at(NEW) == ttl
        # The successor is chained to the retired session.
        assert plugin.sessions.previous_session(NEW) == OLD

        # The turn continues under the new id: the LLM call that was in
        # flight ends via the successor's post_llm_call (its key was
        # re-keyed), then the next call nests under the same root.
        _post_llm(NEW, "compact and go on")
        _pre_llm(NEW, False)
        _post_llm(NEW, "continuation")
        hooks.on_session_end(
            session_id=NEW, completed=True, interrupted=False, model="m", platform="cli"
        )

        finished = exporter.get_finished_spans()
        roots = [s for s in finished if s.name == "agent"]
        # One root for the whole rotated turn — not a timed-out one plus a
        # fresh one.
        assert len(roots) == 1
        root = roots[0]
        attrs = dict(root.attributes)
        assert attrs["session.id"] == NEW
        assert attrs["hermes.session_id"] == NEW
        assert attrs["hermes.session.rotated"] is True
        assert attrs["hermes.session.rotated_from"] == OLD
        assert attrs["hermes.compaction.kind"] == "summarize"
        assert attrs["hermes.compaction.reason"] == "threshold"
        assert attrs["hermes.compaction.before_tokens"] == 100000
        assert attrs["hermes.compaction.after_tokens"] == 20000
        assert attrs["hermes.compaction.messages_removed"] == 40
        assert attrs["hermes.turn.final_status"] == "completed"

        # Everything the turn produced is one trace, nested under the root.
        assert all(s.context.trace_id == root.context.trace_id for s in finished)
        llm_spans = [s for s in finished if s.name == "llm.m"]
        assert len(llm_spans) == 2
        for s in llm_spans:
            assert s.parent.span_id == root.context.span_id

    def test_no_rotation_when_the_session_id_was_kept(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        hooks.on_session_start(session_id=OLD, model="m", platform="cli")
        _pre_llm(OLD, True)
        root = plugin.spans.get_span(f"session:{OLD}")

        # In-place compaction: the id is kept, old_session_id is "".
        on_post_compaction(session_id=OLD, old_session_id="", kind="summarize", reason="threshold")

        assert plugin.spans.get_span(f"session:{OLD}") is root
        assert plugin.sessions.previous_session(OLD) is None
        _post_llm(OLD)
        hooks.on_session_end(
            session_id=OLD, completed=True, interrupted=False, model="m", platform="cli"
        )
        root_span = next(s for s in exporter.get_finished_spans() if s.name == "agent")
        assert "hermes.session.rotated" not in dict(root_span.attributes)

    def test_without_in_flight_state_it_is_harmless(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        on_post_compaction(session_id=NEW, old_session_id=OLD, kind="summarize", reason="threshold")
        assert plugin.spans.get_span(f"session:{NEW}") is None
        assert plugin.spans.get_span(f"session:{OLD}") is None
        assert tuple(exporter.get_finished_spans()) == ()

    def test_collision_with_live_state_fails_open(self, inmemory_otel_setup):
        _, plugin = inmemory_otel_setup
        hooks.on_session_start(session_id=OLD, model="m", platform="cli")
        _pre_llm(OLD, True)
        hooks.on_session_start(session_id=NEW, model="m", platform="cli")
        _pre_llm(NEW, True)
        root = plugin.spans.get_span(f"session:{OLD}")
        root_new = plugin.spans.get_span(f"session:{NEW}")

        # The handler is void and fail-open; the behavior is in the state.
        on_post_compaction(session_id=NEW, old_session_id=OLD)
        assert plugin.spans.get_span(f"session:{OLD}") is root  # untouched
        assert plugin.spans.get_span(f"session:{NEW}") is root_new  # untouched
        assert plugin.sessions.previous_session(NEW) is None  # no chain recorded


class TestSpanTrackerMigrate:
    def test_rekeys_session_scoped_span_keys(self):
        t = SpanTracker()
        root, llm, skill = object(), object(), object()
        t.start_span(f"session:{OLD}", root)
        t.push_parent(root, OLD)
        t.start_span(f"llm:{OLD}", llm)
        t.push_parent(llm, OLD)
        t.start_span(f"skill:{OLD}:obsidian", skill)
        t.register_skill_span(OLD, "obsidian", key=f"skill:{OLD}:obsidian")
        t.register_turn(OLD)

        assert t.migrate_session(OLD, NEW) is True

        assert t.get_span(f"session:{OLD}") is None
        assert t.get_span(f"session:{NEW}") is root
        assert t.get_span(f"llm:{OLD}") is None
        assert t.get_span(f"llm:{NEW}") is llm
        assert t.get_span(f"skill:{OLD}:obsidian") is None
        assert t.get_span(f"skill:{NEW}:obsidian") is skill
        assert t.pop_skill_spans(OLD) == {}
        assert t.pop_skill_spans(NEW) == {"obsidian": f"skill:{NEW}:obsidian"}
        assert t.turn_started_at(OLD) is None
        assert t.turn_started_at(NEW) is not None
        # The successor's parent stack carries the whole in-flight nesting.
        assert [id(s) for s in t._session_parent_stacks[NEW]] == [id(root), id(llm)]

    def test_guards(self):
        t = SpanTracker()
        assert t.migrate_session("", NEW) is False
        assert t.migrate_session(OLD, "") is False
        assert t.migrate_session(OLD, OLD) is False
        # Nothing under the old id.
        assert t.migrate_session(OLD, NEW) is False
        # The successor already has in-flight state: refuse, move nothing.
        t.start_span(f"session:{OLD}", object())
        t.start_span(f"session:{NEW}", object())
        assert t.migrate_session(OLD, NEW) is False
        assert t.get_span(f"session:{OLD}") is not None
        assert t.get_span(f"session:{NEW}") is not None


class TestSessionStateMigrate:
    def test_moves_the_aggregator_and_counters_and_chains(self):
        s = SessionState()
        s.get_or_create(OLD)
        assert s.first_root(OLD) is True  # populate the "counted" flag
        s.next_turn(OLD)
        s.next_turn(OLD)
        s.peek(OLD).turn_summary.add_api_call()
        before = s.turn_number(OLD)

        assert s.migrate(OLD, NEW) is True

        assert s.peek(OLD) is None
        ps = s.peek(NEW)
        assert ps is not None
        assert ps.turn_summary.api_call_count == 1
        assert s.turn_number(NEW) == before  # the counter moved, not reset
        assert s.previous_session(NEW) == OLD
        assert s.first_root(NEW) is False  # already counted as OLD

    def test_guards(self):
        s = SessionState()
        assert s.migrate("", NEW) is False
        assert s.migrate(OLD, "") is False
        assert s.migrate(OLD, OLD) is False
        assert s.migrate(OLD, NEW) is False  # nothing to move
        s.get_or_create(OLD)
        s.get_or_create(NEW)
        assert s.migrate(OLD, NEW) is False
        assert s.peek(OLD) is not None  # untouched
        assert s.previous_session(NEW) is None


class TestHookRegistration:
    def test_post_compaction_is_in_the_table(self):
        names = [name for name, _ in hooks.HOOKS]
        assert "post_compaction" in names
        callback = hooks.HOOKS[names.index("post_compaction")][1]
        assert callback is on_post_compaction
        assert "on_post_compaction" in hooks.__all__
