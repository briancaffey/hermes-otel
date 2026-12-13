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
from hermes_otel.session_state import DelegationTotals, SessionState
from hermes_otel.span_tracker import SpanTracker

OLD, NEW = "20261128_000000_aaaaaa", "20261128_000000_bbbbbb"
THIRD = "20261128_000000_cccccc"


def _pre_llm(session_id, first_turn):
    hooks.on_pre_llm_call(
        session_id=session_id,
        user_message="hi",
        conversation_history=[],
        is_first_turn=first_turn,
        model="m",
        platform="cli",
    )


def _api_args(session_id):
    return dict(
        task_id="task-1",
        session_id=session_id,
        platform="cli",
        model="m",
        provider="p",
        base_url="",
        api_mode="chat",
        api_call_count=1,
        message_count=1,
    )


def _pre_api(session_id):
    hooks.on_pre_api_request(
        **_api_args(session_id),
        tool_count=0,
        approx_input_tokens=1,
        request_char_count=1,
        max_tokens=1,
    )


def _post_api(session_id):
    hooks.on_post_api_request(
        **_api_args(session_id),
        api_duration=0.1,
        finish_reason="stop",
        response_model="m",
        usage={"input_tokens": 1, "output_tokens": 1},
        assistant_content_chars=1,
        assistant_tool_call_count=0,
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
        old_root = plugin.spans.get_span(f"turn:{OLD}")
        old_scope = plugin.spans.get_span(f"turn:{OLD}")
        ttl = plugin.spans.turn_started_at(OLD)
        assert old_root is not None and ttl is not None

        on_post_compaction(
            session_id=NEW,
            old_session_id=OLD,
            kind="summarize",
            reason="post_tool",
            before_tokens=100000,
            after_tokens=20000,
            messages_removed=40,
        )

        # The root was re-keyed, not recreated.
        assert plugin.spans.get_span(f"turn:{OLD}") is None
        assert plugin.spans.get_span(f"turn:{NEW}") is old_root
        # ...and so was its session span.
        assert plugin.spans.get_span(f"turn:{NEW}") is old_scope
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
        roots = [s for s in finished if s.name == "hermes.turn"]
        # One root for the whole rotated turn — not a timed-out one plus a
        # fresh one.
        assert len(roots) == 1
        root = roots[0]
        attrs = dict(root.attributes)
        assert attrs["session.id"] == NEW
        assert attrs["hermes.session_id"] == NEW
        assert attrs["hermes.session.rotated"] is True
        assert attrs["hermes.session.rotated_from"] == OLD
        assert attrs["hermes.session.rotation_count"] == 1
        assert attrs["hermes.compaction.kind"] == "summarize"
        assert attrs["hermes.compaction.reason"] == "post_tool"
        assert attrs["hermes.compaction.before_tokens"] == 100000
        assert attrs["hermes.compaction.after_tokens"] == 20000
        assert attrs["hermes.compaction.messages_removed"] == 40
        assert attrs["hermes.turn.final_status"] == "completed"

        # Everything the turn produced is one trace, under one session span.
        assert all(s.context.trace_id == root.context.trace_id for s in finished)
        (scope,) = [s for s in finished if s.name == "invoke_agent hermes.session"]
        assert root.parent.span_id == scope.context.span_id

    def test_a_turn_that_rotates_twice_keeps_its_first_id(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        hooks.on_session_start(session_id=OLD, model="m", platform="cli")
        _pre_llm(OLD, True)

        on_post_compaction(
            session_id=NEW, old_session_id=OLD, kind="summarize", reason="post_tool", after_tokens=1
        )
        on_post_compaction(
            session_id=THIRD, old_session_id=NEW, kind="summarize", reason="pre_api", after_tokens=2
        )
        _post_llm(THIRD)
        hooks.on_session_end(
            session_id=THIRD, completed=True, interrupted=False, model="m", platform="cli"
        )

        finished = exporter.get_finished_spans()
        (root,) = [s for s in finished if s.name == "hermes.turn"]
        attrs = dict(root.attributes)
        assert attrs["session.id"] == THIRD
        assert attrs["hermes.session.rotated_from"] == OLD  # where the root opened
        assert attrs["hermes.session.rotation_count"] == 2
        assert attrs["hermes.compaction.reason"] == "pre_api"  # the latest one
        assert attrs["hermes.compaction.after_tokens"] == 2
        assert attrs["hermes.turn.final_status"] == "completed"
        assert sorted(s.name for s in finished) == ["hermes.turn", "invoke_agent hermes.session"]
        assert plugin.spans.active_count() == 0

    def test_a_rotated_turn_that_times_out_is_swept_whole(self, inmemory_otel_setup):
        """The sweep walks the turn's active-key set: a key left under the
        retired id's name would leave its span open for ever."""
        exporter, plugin = inmemory_otel_setup
        hooks.on_session_start(session_id=OLD, model="m", platform="cli")
        _pre_llm(OLD, True)
        _pre_api(OLD)
        on_post_compaction(session_id=NEW, old_session_id=OLD, kind="summarize", reason="post_tool")

        plugin._finalize_orphan(NEW, reason="ttl")

        finished = {s.name: dict(s.attributes) for s in exporter.get_finished_spans()}
        assert finished["hermes.logical_llm_call"]["hermes.span.ended_by"] == "sweep"
        assert finished["chat m"]["hermes.span.ended_by"] == "sweep"
        assert finished["hermes.turn"]["hermes.turn.final_status"] == "timed_out"
        assert "invoke_agent hermes.session" in finished
        assert plugin.spans.active_count() == 0

    def test_the_turn_reads_as_idle_once_its_llm_call_ended(self, inmemory_otel_setup):
        _, plugin = inmemory_otel_setup
        hooks.on_session_start(session_id=OLD, model="m", platform="cli")
        _pre_llm(OLD, True)
        _pre_api(OLD)
        on_post_compaction(session_id=NEW, old_session_id=OLD, kind="summarize", reason="post_tool")
        assert plugin.spans.idle_since(NEW) is None  # the model call is in flight

        _post_api(NEW)

        assert plugin.spans.idle_since(NEW) is not None

    def test_summarizer_calls_under_the_retired_id_count_in_the_turn(self, inmemory_otel_setup):
        """Hermes names the id the turn started under on the summarizer's
        auxiliary hooks for the whole turn, also after the rotation."""
        exporter, plugin = inmemory_otel_setup
        hooks.on_session_start(session_id=OLD, model="m", platform="cli")
        _pre_llm(OLD, True)
        on_post_compaction(session_id=NEW, old_session_id=OLD, kind="summarize", reason="post_tool")

        for request in ("aux-1", "aux-2"):
            hooks.on_pre_auxiliary_call(
                aux_task="compression", session_id=OLD, model="m", api_request_id=request
            )
            hooks.on_post_auxiliary_call(
                aux_task="compression",
                session_id=OLD,
                model="m",
                api_request_id=request,
                usage={"input_tokens": 100, "output_tokens": 10},
            )
        on_post_compaction(
            session_id=THIRD, old_session_id=NEW, kind="summarize", reason="post_tool"
        )
        _post_llm(THIRD)
        hooks.on_session_end(
            session_id=THIRD, completed=True, interrupted=False, model="m", platform="cli"
        )

        finished = exporter.get_finished_spans()
        (root,) = [s for s in finished if s.name == "hermes.turn"]
        assert dict(root.attributes)["hermes.turn.auxiliary.api_call_count"] == 2
        aux = [s for s in finished if s.name == "chat m"]
        assert len(aux) == 2
        logical = {s.context.span_id: s for s in finished if s.name == "hermes.logical_llm_call"}
        for span in aux:
            # inside the turn, not beside it: turn > logical call > chat
            assert logical[span.parent.span_id].parent.span_id == root.context.span_id
            assert dict(span.attributes)["session.id"] == NEW  # the id that held the turn
        assert plugin.sessions.peek(OLD) is None  # nothing re-created under the retired id

    def test_no_rotation_when_the_session_id_was_kept(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        hooks.on_session_start(session_id=OLD, model="m", platform="cli")
        _pre_llm(OLD, True)
        root = plugin.spans.get_span(f"turn:{OLD}")

        # In-place compaction: the id is kept, old_session_id is "".
        on_post_compaction(session_id=OLD, old_session_id="", kind="summarize", reason="post_tool")

        assert plugin.spans.get_span(f"turn:{OLD}") is root
        assert plugin.sessions.previous_session(OLD) is None
        _post_llm(OLD)
        hooks.on_session_end(
            session_id=OLD, completed=True, interrupted=False, model="m", platform="cli"
        )
        root_span = next(s for s in exporter.get_finished_spans() if s.name == "hermes.turn")
        assert "hermes.session.rotated" not in dict(root_span.attributes)

    def test_without_in_flight_state_it_is_harmless(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        on_post_compaction(session_id=NEW, old_session_id=OLD, kind="summarize", reason="post_tool")
        assert plugin.spans.get_span(f"turn:{NEW}") is None
        assert plugin.spans.get_span(f"turn:{OLD}") is None
        assert tuple(exporter.get_finished_spans()) == ()

    def test_collision_with_live_state_fails_open(self, inmemory_otel_setup):
        _, plugin = inmemory_otel_setup
        hooks.on_session_start(session_id=OLD, model="m", platform="cli")
        _pre_llm(OLD, True)
        hooks.on_session_start(session_id=NEW, model="m", platform="cli")
        _pre_llm(NEW, True)
        root = plugin.spans.get_span(f"turn:{OLD}")
        root_new = plugin.spans.get_span(f"turn:{NEW}")

        # The handler is void and fail-open; the behavior is in the state.
        on_post_compaction(session_id=NEW, old_session_id=OLD)
        assert plugin.spans.get_span(f"turn:{OLD}") is root  # untouched
        assert plugin.spans.get_span(f"turn:{NEW}") is root_new  # untouched
        assert plugin.sessions.previous_session(NEW) is None  # no chain recorded


class TestSpanTrackerMigrate:
    def test_rekeys_session_scoped_span_keys(self):
        t = SpanTracker()
        root, llm, skill = object(), object(), object()
        t.start_span(f"turn:{OLD}", root)
        t.push_parent(root, OLD)
        t.start_span(f"logical:{OLD}", llm)
        t.push_parent(llm, OLD)
        t.start_span(f"skill:{OLD}:obsidian", skill)
        t.register_skill_span(OLD, "obsidian", key=f"skill:{OLD}:obsidian")
        t.register_turn(OLD)
        approval = object()
        t.start_span(f"approval:{OLD}:call-1", approval)
        t.mark_started(f"approval:{OLD}:call-1")
        t.start_span("api:task-1", object())  # keyed by task id: stays
        for key in (
            f"turn:{OLD}",
            f"logical:{OLD}",
            f"skill:{OLD}:obsidian",
            f"approval:{OLD}:call-1",
            "api:task-1",
        ):
            t.link_key(OLD, key)

        assert t.migrate_session(OLD, NEW) is True

        assert t.get_span(f"approval:{NEW}:call-1") is approval
        assert t.pop_started(f"approval:{NEW}:call-1") is not None
        assert t.pop_started(f"approval:{OLD}:call-1") is None
        assert t.get_span("api:task-1") is not None

        assert t.get_span(f"turn:{OLD}") is None
        assert t.get_span(f"turn:{NEW}") is root
        assert t.get_span(f"logical:{OLD}") is None
        assert t.get_span(f"logical:{NEW}") is llm
        assert t.get_span(f"skill:{OLD}:obsidian") is None
        assert t.get_span(f"skill:{NEW}:obsidian") is skill
        assert t.pop_skill_spans(OLD) == {}
        assert t.pop_skill_spans(NEW) == {"obsidian": f"skill:{NEW}:obsidian"}
        assert t.turn_started_at(OLD) is None
        assert t.turn_started_at(NEW) is not None
        # The successor's parent stack carries the whole in-flight nesting.
        assert [id(s) for s in t._session_parent_stacks[NEW]] == [id(root), id(llm)]
        # The sweep reads the turn's active keys by their new names.
        assert t.pop_session_keys(NEW) == {
            f"turn:{NEW}",
            f"logical:{NEW}",
            f"skill:{NEW}:obsidian",
            f"approval:{NEW}:call-1",
            "api:task-1",
        }

    def test_guards(self):
        t = SpanTracker()
        assert t.migrate_session("", NEW) is False
        assert t.migrate_session(OLD, "") is False
        assert t.migrate_session(OLD, OLD) is False
        # Nothing under the old id.
        assert t.migrate_session(OLD, NEW) is False
        # The successor already has in-flight state: refuse, move nothing.
        t.start_span(f"turn:{OLD}", object())
        t.start_span(f"turn:{NEW}", object())
        assert t.migrate_session(OLD, NEW) is False
        assert t.get_span(f"turn:{OLD}") is not None
        assert t.get_span(f"turn:{NEW}") is not None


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

    def test_moves_the_session_level_bookkeeping(self):
        s = SessionState()
        s.next_turn(OLD)
        s.first_root(OLD)  # stamps first-seen and the counted flag
        s.pop(OLD)  # the turn ended: only the session-level records remain
        first_seen = s.first_seen(OLD)
        context, totals = object(), DelegationTotals(api_call_count=3)
        s.remember_root_context(OLD, context)
        s.remember_turn_id(OLD, "turn-7")
        s.add_delegation_subtree(OLD, totals)
        s.remember_session_key("telegram:42", OLD)
        s.remember_session_key("telegram:43", "another-session")

        assert s.migrate(OLD, NEW) is True

        assert s.turn_number(OLD) == 0 and s.turn_number(NEW) == 1
        assert s.first_seen(OLD) is None and s.first_seen(NEW) == first_seen
        assert s.root_context(OLD) is None and s.root_context(NEW) is context
        assert s.last_turn_id(OLD) == "" and s.last_turn_id(NEW) == "turn-7"
        assert s.pop_delegation(OLD) is None
        assert s.pop_delegation(NEW).api_call_count == 3
        assert s.session_for_key("telegram:42") == NEW
        assert s.session_for_key("telegram:43") == "another-session"

    def test_a_retired_id_resolves_to_its_last_successor(self):
        s = SessionState()
        s.get_or_create(OLD)
        assert s.current_id(OLD) == OLD
        assert s.migrate(OLD, NEW) is True
        assert s.migrate(NEW, THIRD) is True
        assert s.current_id(OLD) == THIRD
        assert s.current_id(NEW) == THIRD
        assert s.current_id(THIRD) == THIRD
        assert s.current_id("unrelated") == "unrelated"
        # The session's true end forgets the aliases with everything else.
        s.drop_session(THIRD)
        assert s.current_id(OLD) == NEW
        assert s.current_id(NEW) == NEW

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
