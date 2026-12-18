"""The orphan sweep's TTL measures idleness, not turn length.

A turn that is still firing hooks when it passes ``root_span_ttl_ms`` used to
have its root finalized, and every span it emitted afterwards became its own
one-span trace with no session id. These tests back-date a turn through the
public ``plugin.register_turn(session_id, started_at=...)`` seam, which also
resets the turn's last activity, and then drive hooks the way Hermes does.
"""

import time

from opentelemetry.trace import StatusCode

from hermes_otel.hooks import (
    on_post_tool_call,
    on_pre_api_request,
    on_pre_llm_call,
    on_pre_tool_call,
    on_session_end,
    on_session_start,
    on_subagent_start,
)
from hermes_otel.plugin_config import HermesOtelConfig

_TTL_MS = 1_000
_OLD = 10.0  # seconds, ten times the TTL


def _pre_tool(session_id: str, call_id: str) -> None:
    on_pre_tool_call(
        session_id=session_id,
        tool_name="terminal",
        args={"command": "true"},
        task_id="task",
        tool_call_id=call_id,
    )


def _post_tool(session_id: str, call_id: str) -> None:
    on_post_tool_call(
        session_id=session_id,
        tool_name="terminal",
        args={"command": "true"},
        result="ok",
        task_id="task",
        tool_call_id=call_id,
    )


def _pre_api(session_id: str, task_id: str) -> None:
    on_pre_api_request(
        task_id=task_id,
        session_id=session_id,
        platform="cli",
        model="gpt-4",
        provider="openai",
        base_url="",
        api_mode="chat",
        api_call_count=1,
        message_count=5,
        tool_count=0,
        approx_input_tokens=500,
        request_char_count=2000,
        max_tokens=0,
    )


def _timed_out(spans) -> list:
    return [s for s in spans if s.attributes.get("hermes.turn.final_status") == "timed_out"]


def _backdate(plugin, session_id: str) -> None:
    plugin.register_turn(session_id, started_at=time.perf_counter() - _OLD)


class TestTtlMeasuresIdleness:
    def test_a_turn_older_than_the_ttl_with_recent_activity_is_not_swept(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=_TTL_MS)

        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        _pre_tool("s1", "c1")
        _backdate(plugin, "s1")  # the turn began long ago and has been quiet since
        _post_tool("s1", "c1")  # ... until this tool finished, just now

        # Another session's hook is what runs the sweep.
        on_session_start(session_id="other", model="gpt-4", platform="cli")

        assert plugin.sweep_expired_turns() == []
        assert _timed_out(exporter.get_finished_spans()) == []

    def test_spans_after_the_ttl_stay_children_of_the_turn_root(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=_TTL_MS)

        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        _pre_tool("s1", "c1")
        _backdate(plugin, "s1")
        _post_tool("s1", "c1")
        # Each of these runs the sweep before it opens its span.
        _pre_api("s1", "t1")
        _pre_tool("s1", "c2")
        _post_tool("s1", "c2")
        on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )

        spans = exporter.get_finished_spans()
        assert [s.name for s in spans if s.parent is None] == ["invoke_agent hermes.session"]
        roots = [s for s in spans if s.name == "hermes.turn"]
        assert len(roots) == 1
        root = roots[0]
        assert root.attributes.get("hermes.turn.final_status") == "completed"
        assert {s.context.trace_id for s in spans} == {root.context.trace_id}
        late_tool = [s for s in spans if s.name == "execute_tool terminal"][-1]
        assert late_tool.attributes.get("session.id") == "s1"

    def test_a_span_start_counts_as_activity(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=_TTL_MS)

        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        _backdate(plugin, "s1")
        plugin.start_span("execute_tool terminal", "terminal:c1", kind="tool", session_id="s1")

        assert plugin.sweep_expired_turns() == []

    def test_a_turn_with_no_hook_activity_is_still_swept(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=_TTL_MS)

        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        _pre_tool("s1", "c1")
        _post_tool("s1", "c1")
        _backdate(plugin, "s1")  # nothing since

        assert plugin.sweep_expired_turns() == ["s1"]
        (root,) = _timed_out(exporter.get_finished_spans())
        assert root.name == "hermes.turn"
        assert root.status.status_code == StatusCode.OK

    def test_an_open_child_span_alone_does_not_keep_an_idle_turn(self, inmemory_otel_setup):
        """A tool whose post hook never comes must not pin the turn for ever."""
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=_TTL_MS)

        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        _pre_tool("s1", "c1")
        _backdate(plugin, "s1")

        assert plugin.sweep_expired_turns() == ["s1"]
        tool = next(s for s in exporter.get_finished_spans() if s.name == "execute_tool terminal")
        assert tool.attributes.get("hermes.span.sweep_reason") == "ttl"

    def test_a_delegated_child_keeps_its_waiting_parent_alive(self, inmemory_otel_setup):
        """The parent fires no hook while ``delegate_task`` runs the child."""
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=_TTL_MS)

        on_session_start(session_id="parent", model="gpt-4", platform="cli")
        on_subagent_start(
            parent_session_id="parent", child_session_id="child", child_role="r", child_goal="g"
        )
        on_session_start(session_id="child", model="gpt-4", platform="cli")
        _pre_tool("child", "c1")
        _backdate(plugin, "parent")
        _backdate(plugin, "child")
        _post_tool("child", "c1")

        assert plugin.sweep_expired_turns() == []
        assert _timed_out(exporter.get_finished_spans()) == []


class TestDelegationTtlMeasuresIdleness:
    def test_child_activity_refreshes_the_delegation(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(subagent_span_ttl_ms=_TTL_MS)

        on_session_start(session_id="parent", model="gpt-4", platform="cli")
        on_subagent_start(
            parent_session_id="parent", child_session_id="child", child_role="r", child_goal="g"
        )
        on_session_start(session_id="child", model="gpt-4", platform="cli")
        _pre_tool("child", "c1")
        record = plugin.spans.get_subagent("child")
        plugin.spans.register_subagent("child", record, started_at=time.perf_counter() - _OLD)
        _post_tool("child", "c1")

        assert plugin.sweep_expired_delegations() == []

    def test_a_silent_delegation_is_still_swept(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(subagent_span_ttl_ms=_TTL_MS)

        on_session_start(session_id="parent", model="gpt-4", platform="cli")
        on_subagent_start(
            parent_session_id="parent", child_session_id="child", child_role="r", child_goal="g"
        )
        record = plugin.spans.get_subagent("child")
        plugin.spans.register_subagent("child", record, started_at=time.perf_counter() - _OLD)

        assert plugin.sweep_expired_delegations() == ["child"]
        swept = next(
            s
            for s in exporter.get_finished_spans()
            if s.attributes.get("hermes.span_kind") == "subagent"
        )
        assert swept.attributes.get("hermes.subagent.swept") is True


class TestSpansAfterARealSweep:
    def _sweep(self, plugin) -> None:
        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        _backdate(plugin, "s1")
        assert plugin.sweep_expired_turns() == ["s1"]

    def test_late_spans_share_one_reopened_root(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=_TTL_MS)
        self._sweep(plugin)

        _pre_tool("s1", "c1")
        _post_tool("s1", "c1")
        _pre_api("s1", "t1")
        on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )

        spans = exporter.get_finished_spans()
        assert len([s for s in spans if s.parent is None]) == 2
        roots = [s for s in spans if s.name == "hermes.turn"]
        assert len(roots) == 2
        swept, reopened = roots
        assert swept.attributes.get("hermes.turn.final_status") == "timed_out"
        assert reopened.attributes.get("hermes.turn.resumed_after_sweep") is True
        assert reopened.attributes.get("hermes.session.synthesized") is True
        assert reopened.attributes.get("session.id") == "s1"
        assert reopened.attributes.get("llm.model_name") == swept.attributes.get("llm.model_name")
        late = [s for s in spans if s.name in ("execute_tool terminal", "chat gpt-4")]
        assert len(late) == 2
        for span in late:
            assert span.parent is not None
            assert span.context.trace_id == reopened.context.trace_id
            assert span.attributes.get("session.id") == "s1"

    def test_the_next_turn_of_a_swept_session_is_not_marked_resumed(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=_TTL_MS)
        self._sweep(plugin)

        on_pre_llm_call(
            session_id="s1",
            user_message="next",
            conversation_history=[],
            is_first_turn=False,
            model="gpt-4",
            platform="cli",
        )
        _pre_tool("s1", "c1")
        _post_tool("s1", "c1")
        on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )

        roots = [s for s in exporter.get_finished_spans() if s.parent is None]
        assert len(roots) == 2
        assert "hermes.turn.resumed_after_sweep" not in roots[1].attributes

    def test_a_session_that_was_never_swept_gets_no_root_from_a_stray_tool(
        self, inmemory_otel_setup
    ):
        exporter, plugin = inmemory_otel_setup

        _pre_tool("stray", "c1")
        _post_tool("stray", "c1")

        assert [s.name for s in exporter.get_finished_spans()] == ["execute_tool terminal"]
