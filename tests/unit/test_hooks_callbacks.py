"""Tests for all 8 hook callbacks in hooks.py with mocked tracer."""

import json
import time
from unittest.mock import MagicMock

import pytest

from hermes_otel.hooks import (
    on_post_api_request,
    on_post_llm_call,
    on_post_tool_call,
    on_pre_api_request,
    on_pre_llm_call,
    on_pre_tool_call,
    on_session_end,
    on_session_start,
)


class TestOnSessionStart:
    def test_creates_session_and_turn_spans(self, mock_tracer):
        on_session_start(session_id="s1", model="gpt-4", platform="api_server")
        mock_tracer.start_session_scope.assert_called_once()
        scope_attrs = mock_tracer.start_session_scope.call_args[0][1]
        assert scope_attrs["hermes.execution_surface"] == "api_server"
        assert scope_attrs["gen_ai.operation.name"] == "invoke_agent"
        mock_tracer.start_span.assert_called_once()
        call_kwargs = mock_tracer.start_span.call_args[1]
        assert call_kwargs["name"] == "hermes.turn"
        assert call_kwargs["key"] == "turn:s1"
        assert call_kwargs["kind"] == "chain"
        assert call_kwargs["parent"] is mock_tracer.start_session_scope.return_value

    def test_cron_turn_says_cron(self, mock_tracer):
        on_session_start(session_id="s1", model="gpt-4", platform="cli", session_type="cron")
        call_kwargs = mock_tracer.start_span.call_args[1]
        assert call_kwargs["name"] == "hermes.turn"
        assert call_kwargs["attributes"]["hermes.span_kind"] == "cron"

    def test_pushes_parent(self, mock_tracer):
        span = MagicMock()
        mock_tracer.start_span.return_value = span
        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        mock_tracer.spans.push_parent.assert_called_once_with(span, session_id="s1")

    def test_records_session_count_metric(self, mock_tracer):
        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        mock_tracer.record_metric.assert_any_call("session_count", 1, {"platform": "cli"})
        # The Claude Code twin (#485) rides on the same decision; record_metric
        # drops it unless metric_name_compat is on.
        mock_tracer.record_metric.assert_any_call(
            "claude_code.session.count", 1, {"start_type": "fresh", "session.id": "s1"}
        )
        assert mock_tracer.record_metric.call_count == 2

    def test_includes_session_attributes(self, mock_tracer):
        on_session_start(session_id="s1", model="gpt-4o", platform="telegram")
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert attrs["session_id"] == "s1"
        assert "correlation.id" not in attrs  # Hermes passes none; nothing is invented (#154)
        assert attrs["llm.model_name"] == "gpt-4o"
        # The platform is not a provider (#153): it has its own key and the
        # provider attributes stay absent until an API call reports one.
        assert attrs["hermes.platform"] == "telegram"
        assert "llm.provider" not in attrs
        assert "gen_ai.provider.name" not in attrs
        assert "gen_ai.system" not in attrs
        assert attrs["gen_ai.conversation.id"] == "s1"
        assert attrs["gen_ai.operation.name"] == "invoke_agent"
        assert attrs["gen_ai.request.model"] == "gpt-4o"

    def test_incoming_correlation_id_wins(self, mock_tracer):
        on_session_start(
            session_id="s1",
            model="gpt-4o",
            platform="telegram",
            correlation_id="corr-123",
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert attrs["correlation.id"] == "corr-123"
        assert mock_tracer.sessions.peek("s1").correlation_id == "corr-123"

    def test_includes_cron_job_id(self, mock_tracer):
        on_session_start(session_id="s1", model="gpt-4", platform="cli", job_id="j123")
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert attrs["hermes.cron.job_id"] == "j123"

    def test_cron_job_id_from_the_cron_session_id(self, mock_tracer):
        """Hermes passes no job id; its scheduler names the session cron_<job>_<stamp>."""
        on_session_start(session_id="cron_eaa1d152fa2e_20261013_210945", model="m", platform="cron")
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert attrs["hermes.cron.job_id"] == "eaa1d152fa2e"

    def test_no_cron_job_id_on_an_ordinary_session(self, mock_tracer):
        on_session_start(session_id="20261013_210419_e2ebf6", model="m", platform="cli")
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert "hermes.cron.job_id" not in attrs

    def test_noop_when_disabled(self, disabled_tracer):
        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        disabled_tracer.start_span.assert_not_called()


class TestOnSessionEnd:
    def test_pops_parent_and_ends_the_turn(self, mock_tracer):
        on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )
        mock_tracer.spans.pop_parent.assert_called_once()
        mock_tracer.end_turn.assert_called_once()
        assert mock_tracer.end_turn.call_args[0][0] == "s1"

    def test_status_ok_when_completed(self, mock_tracer):
        on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )
        call_kwargs = mock_tracer.end_turn.call_args[1]
        assert call_kwargs["status"] == "ok"

    def test_status_ok_when_interrupted(self, mock_tracer):
        on_session_end(
            session_id="s1", completed=False, interrupted=True, model="gpt-4", platform="cli"
        )
        call_kwargs = mock_tracer.end_turn.call_args[1]
        assert call_kwargs["status"] == "ok"

    def test_status_error_when_neither(self, mock_tracer):
        on_session_end(
            session_id="s1", completed=False, interrupted=False, model="gpt-4", platform="cli"
        )
        call_kwargs = mock_tracer.end_turn.call_args[1]
        assert call_kwargs["status"] == "error"

    def test_rolls_up_session_usage(self, mock_tracer):
        ps = mock_tracer.sessions.get_or_create("s1")
        ps.usage.update(
            {
                "prompt_tokens": 100,
                "completion_tokens": 50,
                "total_tokens": 150,
                "cache_read_tokens": 20,
                "cache_write_tokens": 10,
                "reasoning_tokens": 15,
            }
        )
        ps.usage_updated = True
        on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )
        attrs = mock_tracer.end_turn.call_args[1]["attributes"]
        assert attrs["llm.token_count.prompt"] == 100
        assert attrs["llm.token_count.completion"] == 50
        assert attrs["gen_ai.usage.input_tokens"] == 100
        assert attrs["gen_ai.usage.output_tokens"] == 50
        assert attrs["llm.token_count.prompt_details.cache_read"] == 20
        assert attrs["gen_ai.usage.cache_creation_input_tokens"] == 10
        # Reasoning tokens roll up to the session span (subset of output).
        assert attrs["llm.token_count.completion_details.reasoning"] == 15
        assert attrs["gen_ai.usage.reasoning.output_tokens"] == 15
        # Verify cleanup — PerSession popped from registry.
        assert mock_tracer.sessions.peek("s1") is None

    def test_rolls_up_session_io(self, mock_tracer):
        ps = mock_tracer.sessions.get_or_create("s1")
        ps.io = {"input": "hello", "output": "world"}
        ps.io_captured = True
        on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )
        attrs = mock_tracer.end_turn.call_args[1]["attributes"]
        assert attrs["input.value"] == "hello"
        assert attrs["output.value"] == "world"
        assert mock_tracer.sessions.peek("s1") is None

    def test_a_never_buffered_session_ends_like_an_empty_one(self, mock_tracer):
        """First no hook buffered anything for ``s1``, then it holds an untouched
        PerSession. Both roots get the same attributes (#509): the empty
        aggregator is the null object the end drains when none exists."""
        for _ in range(2):
            on_session_end(
                session_id="s1",
                completed=False,
                interrupted=False,
                model="gpt-4",
                platform="cli",
                failed=True,
                turn_exit_reason="error",
            )
            mock_tracer.sessions.get_or_create("s1")
        first, second = (c[1]["attributes"] for c in mock_tracer.end_turn.call_args_list)
        assert first == second
        assert first["hermes.turn.final_status"] == "failed"
        assert first["hermes.session.failed"] is True
        assert first["hermes.turn.exit_reason"] == "error"
        assert not {k for k in first if k.startswith(("gen_ai.usage.", "hermes.cost."))}

    def test_noop_when_disabled(self, disabled_tracer):
        on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )
        disabled_tracer.end_span.assert_not_called()


class TestOnPreToolCall:
    def test_creates_tool_span(self, mock_tracer):
        on_pre_tool_call(tool_name="bash", args={"cmd": "ls"}, task_id="t1")
        mock_tracer.start_span.assert_called_once()
        kw = mock_tracer.start_span.call_args[1]
        assert kw["name"] == "execute_tool bash"
        assert kw["key"] == "bash:t1"
        assert kw["kind"] == "tool"

    def test_sets_tool_attributes(self, mock_tracer):
        on_pre_tool_call(tool_name="bash", args={"cmd": "ls"}, task_id="t1")
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert attrs["tool.name"] == "bash"
        assert attrs["gen_ai.tool.name"] == "bash"
        assert '"cmd"' in attrs["input.value"]

    def test_full_mcp_args_follow_preview_privacy_gate(self, mock_tracer):
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(
            capture_previews=False,
            capture_full_prompts=True,
        )
        on_pre_tool_call(
            tool_name="mcp_honeycomb_run_query",
            args={"secret": "token"},
            task_id="t1",
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert "input.value" not in attrs
        assert "gen_ai.tool.call.arguments" not in attrs

    def test_records_start_time(self, mock_tracer):
        on_pre_tool_call(tool_name="bash", args={}, task_id="t1")
        assert mock_tracer.spans.has_started("bash:t1")

    def test_uses_tool_call_id_for_key_and_attribute(self, mock_tracer):
        on_pre_tool_call(tool_name="bash", args={}, task_id="task-1", tool_call_id="call-1")
        assert mock_tracer.start_span.call_args[1]["key"] == "bash:call-1"
        assert mock_tracer.start_span.call_args[1]["attributes"]["gen_ai.tool.call.id"] == "call-1"
        assert mock_tracer.spans.has_started("bash:call-1")

    def test_noop_when_disabled(self, disabled_tracer):
        on_pre_tool_call(tool_name="bash", args={}, task_id="t1")
        disabled_tracer.start_span.assert_not_called()


class TestOnPostToolCall:
    def test_ends_tool_span(self, mock_tracer):
        mock_tracer.spans.mark_started("bash:t1", time.perf_counter() - 2.0)
        on_post_tool_call(tool_name="bash", args={}, result="output", task_id="t1")
        mock_tracer.end_span.assert_called_once()
        assert mock_tracer.end_span.call_args[0][0] == "bash:t1"

    def test_sets_output_attribute(self, mock_tracer):
        mock_tracer.spans.mark_started("bash:t1", time.perf_counter() - 2.0)
        on_post_tool_call(tool_name="bash", args={}, result="file.txt", task_id="t1")
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["output.value"] == "file.txt"

    def test_full_mcp_result_follows_preview_privacy_gate(self, mock_tracer):
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(
            capture_previews=False,
            capture_full_responses=True,
        )
        mock_tracer.spans.mark_started("mcp_honeycomb_run_query:t1", time.perf_counter() - 2.0)
        on_post_tool_call(
            tool_name="mcp_honeycomb_run_query",
            args={},
            result='{"secret": "token"}',
            task_id="t1",
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert "output.value" not in attrs
        assert "gen_ai.tool.call.result" not in attrs

    def test_status_ok_on_success(self, mock_tracer):
        mock_tracer.spans.mark_started("bash:t1", time.perf_counter() - 2.0)
        on_post_tool_call(tool_name="bash", args={}, result="ok", task_id="t1")
        kw = mock_tracer.end_span.call_args[1]
        assert kw["status"] == "ok"

    def test_status_error_on_error_result(self, mock_tracer):
        mock_tracer.spans.mark_started("bash:t1", time.perf_counter() - 2.0)
        on_post_tool_call(tool_name="bash", args={}, result='{"error": "boom"}', task_id="t1")
        kw = mock_tracer.end_span.call_args[1]
        assert kw["status"] == "error"
        assert "boom" in (kw.get("error_message") or "")

    def test_records_tool_duration_metric(self, mock_tracer, monkeypatch):
        # A freshly booted runner has a small perf_counter: the duration must
        # come from the same clock for start and end, never a constant.
        now = [5.0]
        monkeypatch.setattr(time, "perf_counter", lambda: now[0])
        on_pre_tool_call(tool_name="bash", args={}, task_id="t1")
        now[0] = 7.5
        on_post_tool_call(tool_name="bash", args={}, result="ok", task_id="t1")
        # Seconds, and the 1.x ms twin (dropped by record_metric unless
        # legacy_metric_names is on).
        calls = {c.args[0]: c.args for c in mock_tracer.record_metric.call_args_list}
        assert set(calls) == {"tool_duration_s", "tool_duration"}
        assert calls["tool_duration_s"][2] == {"gen_ai.tool.name": "bash"}
        assert calls["tool_duration_s"][1] == pytest.approx(2.5)
        assert calls["tool_duration"][1] == pytest.approx(2500.0)
        assert calls["tool_duration"][2] == {"tool_name": "bash", "gen_ai.tool.name": "bash"}

    def test_cleans_up_start_time(self, mock_tracer):
        mock_tracer.spans.mark_started("bash:t1", time.perf_counter() - 2.0)
        on_post_tool_call(tool_name="bash", args={}, result="ok", task_id="t1")
        assert not mock_tracer.spans.has_started("bash:t1")

    @pytest.mark.parametrize(
        "hook_status, expected",
        [
            ("ok", "completed"),
            ("error", "error"),
            ("blocked", "blocked"),
            ("timeout", "timeout"),
            ("cancelled", "cancelled"),
            ("", "completed"),
        ],
    )
    def test_hermes_status_maps_onto_outcome_taxonomy(self, mock_tracer, hook_status, expected):
        # Hermes' post_tool_call status vocabulary is ok/error/blocked/timeout/
        # cancelled; the documented hermes.tool.outcome values stay
        # completed/error/timeout/blocked/cancelled.
        on_post_tool_call(
            tool_name="bash", args={}, result='{"output": "x"}', task_id="t1", status=hook_status
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == expected

    @pytest.mark.parametrize("result_status", ["partial", "timeout", "blocked"])
    def test_success_status_defers_to_result_reported_status(self, mock_tracer, result_status):
        # Hermes only ever says ``ok`` for a call that did not error; a tool that
        # reports its own status in the result keeps it (README: "explicit
        # ``status`` field from the result, lowercased").
        on_post_tool_call(
            tool_name="bash",
            args={},
            result=f'{{"status": "{result_status}"}}',
            task_id="t1",
            status="ok",
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == result_status

    @pytest.mark.parametrize(
        "label, error_text",
        [
            ("hardline floor", "BLOCKED (hardline): fork bomb. Do not retry."),
            ("deny-rule floor", "BLOCKED: this command matches the user-defined deny rule '*x*'."),
            ("stdin password guard", "BLOCKED: piping detected. Do not pipe passwords."),
            ("human denial", "BLOCKED: User denied this command. Do not retry."),
            ("approval timeout", "BLOCKED: Command timed out without user response."),
        ],
    )
    def test_terminal_block_envelope_is_blocked_not_error(self, mock_tracer, label, error_text):
        # Hermes' terminal tool returns every governance block as
        # {"error": "BLOCKED...", "status": "blocked"} and derives hook
        # status="error" from the error key (#106). The explicit result
        # status is the precise signal.
        result = json.dumps(
            {"output": "", "exit_code": -1, "error": error_text, "status": "blocked"}
        )
        on_post_tool_call(
            tool_name="terminal", args={}, result=result, task_id="t1", status="error"
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == "blocked", label

    def test_coarse_error_without_result_status_stays_error(self, mock_tracer):
        on_post_tool_call(
            tool_name="terminal", args={}, result='{"error": "boom"}', task_id="t1", status="error"
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == "error"

    @pytest.mark.parametrize(
        "label, error_text, blocked_by",
        [
            (
                "deny-rule floor",
                "BLOCKED: this command matches the user-defined deny rule '*x*'.",
                "deny_rule",
            ),
            ("hardline floor", "BLOCKED (hardline): fork bomb. Do not retry.", "hardline"),
            (
                "stdin password guard",
                "BLOCKED: piping detected. Do not pipe passwords into the password prompt.",
                "stdin_password_guard",
            ),
        ],
    )
    def test_floor_block_carries_blocked_by_provenance(
        self, mock_tracer, label, error_text, blocked_by
    ):
        # Floors bypass the approval hooks, so the tool span is the only
        # place the provenance can live (#78 follow-up review).
        result = json.dumps(
            {"output": "", "exit_code": -1, "error": error_text, "status": "blocked"}
        )
        on_post_tool_call(
            tool_name="terminal", args={}, result=result, task_id="t1", status="error"
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == "blocked", label
        assert attrs["hermes.tool.blocked_by"] == blocked_by, label
        assert attrs["hermes.tool.decided_by"] == "hard_floor", label

    @pytest.mark.parametrize(
        "label, error_text",
        [
            ("human denial", "BLOCKED: User denied this command. Do not retry."),
            ("approval timeout", "BLOCKED: Command timed out without user response."),
            ("unclassifiable block", "BLOCKED: something else entirely"),
        ],
    )
    def test_non_floor_block_carries_no_provenance(self, mock_tracer, label, error_text):
        # Over-matching guard (#78 review): anything not positively a floor
        # must not carry blocked_by/decided_by — no false attribution.
        result = json.dumps(
            {"output": "", "exit_code": -1, "error": error_text, "status": "blocked"}
        )
        on_post_tool_call(
            tool_name="terminal", args={}, result=result, task_id="t1", status="error"
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == "blocked", label
        assert "hermes.tool.blocked_by" not in attrs, label
        assert "hermes.tool.decided_by" not in attrs, label

    def test_error_outcome_never_carries_provenance(self, mock_tracer):
        # A governance word inside an ordinary error must not mint a floor.
        on_post_tool_call(
            tool_name="terminal",
            args={},
            result='{"error": "hardline: boom", "status": "error"}',
            task_id="t1",
            status="error",
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == "error"
        assert "hermes.tool.blocked_by" not in attrs

    def test_specific_hook_status_beats_result_status(self, mock_tracer):
        on_post_tool_call(
            tool_name="terminal",
            args={},
            result='{"error": "x", "status": "blocked"}',
            task_id="t1",
            status="timeout",
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == "timeout"

    def test_non_success_lifecycle_status_wins_over_result(self, mock_tracer):
        on_post_tool_call(
            tool_name="bash",
            args={},
            result='{"status": "completed"}',
            task_id="t1",
            status="timeout",
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == "timeout"

    def test_result_status_wins_when_hook_status_absent(self, mock_tracer):
        on_post_tool_call(tool_name="bash", args={}, result='{"status": "timeout"}', task_id="t1")
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["hermes.tool.outcome"] == "timeout"

    def test_uses_tool_call_id_to_end_matching_span(self, mock_tracer):
        mock_tracer.spans.mark_started("bash:call-1", time.perf_counter() - 2.0)
        on_post_tool_call(
            tool_name="bash",
            args={},
            result="output",
            task_id="task-1",
            tool_call_id="call-1",
        )
        assert mock_tracer.end_span.call_args[0][0] == "bash:call-1"
        assert mock_tracer.end_span.call_args[1]["attributes"]["gen_ai.tool.call.id"] == "call-1"

    def test_noop_when_disabled(self, disabled_tracer):
        on_post_tool_call(tool_name="bash", args={}, result="ok", task_id="t1")
        disabled_tracer.end_span.assert_not_called()


class TestOnPreLlmCall:
    def test_records_the_input_on_the_turn_and_opens_no_span(self, mock_tracer):
        # The turn is open (normal first-turn flow: on_session_start ran first).
        turn = mock_tracer.spans._active_spans["turn:s1"] = MagicMock()

        on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
        )
        # 2.0 (#728): no llm.* span; the turn carries what it recorded.
        mock_tracer.start_span.assert_not_called()
        recorded = {c.args[0]: c.args[1] for c in turn.set_attribute.call_args_list}
        assert recorded["input.value"] == "hello"
        assert "correlation.id" not in recorded  # none passed, none invented (#154)

    def test_reuses_session_correlation_id_on_child_span(self, mock_tracer):
        mock_tracer.spans._active_spans["session:s1"] = MagicMock()
        mock_tracer.sessions.get_or_create("s1").correlation_id = "corr-123"

        on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert attrs["correlation.id"] == "corr-123"

    def test_session_state_uses_full_session_id_for_correlation(self, mock_tracer):
        # No root yet, so pre_llm_call synthesizes one: _start_session_span is
        # the one writer of correlation_id, keyed by the full session id.
        long_session_id = "s" * 250

        on_pre_llm_call(
            session_id=long_session_id,
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
            correlation_id="corr-123",
        )

        assert mock_tracer.sessions.peek(long_session_id).correlation_id == "corr-123"
        assert mock_tracer.sessions.peek(long_session_id[:200]) is None

    def test_pushes_parent(self, mock_tracer):
        mock_tracer.spans._active_spans["session:s1"] = MagicMock()

        span = MagicMock()
        mock_tracer.start_span.return_value = span
        on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
        )
        mock_tracer.spans.push_parent.assert_called_once_with(span, session_id="s1")

    def test_lazy_creates_session_span_on_continuation_turn(self, mock_tracer):
        """Turn 2+ has no active session span — hooks.py synthesizes one."""
        # No session span in _active_spans → lazy-create path fires.
        on_pre_llm_call(
            session_id="s1",
            user_message="hi",
            conversation_history=[],
            is_first_turn=False,
            model="gpt-4",
            platform="cli",
        )
        # One start_span call: the synthesized turn, under its session span.
        assert mock_tracer.start_span.call_count == 1
        mock_tracer.start_session_scope.assert_called_once()
        first_kw = mock_tracer.start_span.call_args_list[0][1]
        assert first_kw["name"] == "hermes.turn"
        assert first_kw["key"] == "turn:s1"
        assert first_kw["attributes"].get("hermes.session.synthesized") is True

    def test_captures_first_input_in_session_io(self, mock_tracer):
        on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
        )
        assert mock_tracer.sessions.peek("s1").io["input"] == "hello"

    def test_does_not_overwrite_existing_session_io(self, mock_tracer):
        ps = mock_tracer.sessions.get_or_create("s1")
        ps.io = {"input": "first", "output": ""}
        ps.io_captured = True
        on_pre_llm_call(
            session_id="s1",
            user_message="second",
            conversation_history=[],
            is_first_turn=False,
            model="gpt-4",
            platform="cli",
        )
        assert mock_tracer.sessions.peek("s1").io["input"] == "first"

    def test_returns_none(self, mock_tracer):
        result = on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
        )
        assert result is None

    def test_sender_id_not_captured_by_default(self, mock_tracer):
        on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="discord",
            sender_id="123456789012345678",
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert "hermes.sender.id" not in attrs
        assert "user.id" not in attrs
        assert mock_tracer.sessions.peek("s1").sender_id == ""

    def test_sender_id_captured_as_platform_prefixed_user_id_when_enabled(self, mock_tracer):
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(capture_sender_id=True)
        turn = mock_tracer.spans._active_spans["turn:s1"] = MagicMock()
        on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="discord",
            sender_id="123456789012345678",
        )
        attrs = {c.args[0]: c.args[1] for c in turn.set_attribute.call_args_list}
        assert attrs["hermes.sender.id"] == "123456789012345678"
        assert attrs["user.id"] == "discord:123456789012345678"
        ps = mock_tracer.sessions.peek("s1")
        assert ps.sender_id == "123456789012345678"
        assert ps.user_id == "discord:123456789012345678"

    def test_empty_sender_id_is_ignored_when_enabled(self, mock_tracer):
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(capture_sender_id=True)
        on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
            sender_id="",
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert "hermes.sender.id" not in attrs
        assert "user.id" not in attrs
        assert mock_tracer.sessions.peek("s1").sender_id == ""

    def test_noop_when_disabled(self, disabled_tracer):
        on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
        )
        disabled_tracer.start_span.assert_not_called()


class TestOnPostLlmCall:
    def test_records_the_output_on_the_turn_and_ends_nothing(self, mock_tracer):
        turn = mock_tracer.spans._active_spans["turn:s1"] = MagicMock()
        on_post_llm_call(
            session_id="s1",
            user_message="hello",
            assistant_response="hi",
            conversation_history=[],
            model="gpt-4",
            platform="cli",
        )
        mock_tracer.spans.pop_parent.assert_not_called()
        mock_tracer.end_span.assert_not_called()
        recorded = {c.args[0]: c.args[1] for c in turn.set_attribute.call_args_list}
        assert recorded["output.value"] == "hi"

    def test_captures_last_output_in_session_io(self, mock_tracer):
        ps = mock_tracer.sessions.get_or_create("s1")
        ps.io = {"input": "hello", "output": ""}
        ps.io_captured = True
        on_post_llm_call(
            session_id="s1",
            user_message="hello",
            assistant_response="goodbye",
            conversation_history=[],
            model="gpt-4",
            platform="cli",
        )
        assert mock_tracer.sessions.peek("s1").io["output"] == "goodbye"

    def test_records_message_count_metric(self, mock_tracer):
        on_post_llm_call(
            session_id="s1",
            user_message="hello",
            assistant_response="hi",
            conversation_history=[],
            model="gpt-4",
            platform="cli",
        )
        # No API call reported a provider yet; the platform is not one (#153).
        mock_tracer.record_metric.assert_called_once_with("message_count", 1, {"model": "gpt-4"})

    def test_noop_when_disabled(self, disabled_tracer):
        on_post_llm_call(
            session_id="s1",
            user_message="hello",
            assistant_response="hi",
            conversation_history=[],
            model="gpt-4",
            platform="cli",
        )
        disabled_tracer.end_span.assert_not_called()


class TestPerCategoryPreviewCaps:
    """preview_max_chars is the sole governor; per-category fields override it."""

    def test_tool_input_cap_governs(self, mock_tracer):
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(tool_input_preview_max_chars=10)
        on_pre_tool_call(tool_name="bash", args={"cmd": "x" * 200}, task_id="t1")
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert len(attrs["input.value"]) <= 10

    def test_tool_output_cap_governs(self, mock_tracer):
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(tool_output_preview_max_chars=15)
        mock_tracer.spans.mark_started("bash:t1", time.perf_counter() - 2.0)
        on_post_tool_call(tool_name="bash", args={}, result="y" * 200, task_id="t1")
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert len(attrs["output.value"]) <= 15

    def test_llm_input_cap_governs(self, mock_tracer):
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(llm_input_preview_max_chars=20)
        turn = mock_tracer.spans._active_spans["turn:s1"] = MagicMock()
        on_pre_llm_call(
            session_id="s1",
            user_message="u" * 300,
            conversation_history=[],
            model="m",
            platform="cli",
            is_first_turn=True,
        )
        attrs = {c.args[0]: c.args[1] for c in turn.set_attribute.call_args_list}
        assert len(attrs["input.value"]) <= 20

    def test_llm_output_cap_governs(self, mock_tracer):
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(llm_output_preview_max_chars=12)
        turn = mock_tracer.spans._active_spans["turn:s1"] = MagicMock()
        on_post_llm_call(
            session_id="s1",
            user_message="hi",
            assistant_response="r" * 300,
            conversation_history=[],
            model="m",
            platform="cli",
        )
        attrs = {c.args[0]: c.args[1] for c in turn.set_attribute.call_args_list}
        assert len(attrs["output.value"]) <= 12

    def test_preview_max_chars_fallback_when_specific_unset(self, mock_tracer):
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(preview_max_chars=25)
        on_pre_tool_call(tool_name="bash", args={"cmd": "z" * 200}, task_id="t2")
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert len(attrs["input.value"]) <= 25

    def test_specific_cap_exceeds_global(self, mock_tracer):
        """A per-category cap larger than preview_max_chars is honored."""
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(
            preview_max_chars=50, tool_output_preview_max_chars=5000
        )
        mock_tracer.spans.mark_started("bash:t3", time.perf_counter() - 2.0)
        long_result = "w" * 200
        on_post_tool_call(tool_name="bash", args={}, result=long_result, task_id="t3")
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        # Should be 200 (full), not clipped to 50
        assert len(attrs["output.value"]) == 200


class TestOnPreApiRequest:
    def test_creates_api_span(self, mock_tracer):
        on_pre_api_request(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="gpt-4",
            provider="openai",
            base_url="https://api.openai.com",
            api_mode="chat",
            api_call_count=1,
            message_count=5,
            tool_count=2,
            approx_input_tokens=500,
            request_char_count=2000,
            max_tokens=1024,
        )
        mock_tracer.start_span.assert_called_once()
        kw = mock_tracer.start_span.call_args[1]
        assert kw["name"] == "chat gpt-4"
        assert kw["key"] == "api:t1"
        assert kw["kind"] == "llm"

    def test_is_not_pushed_as_a_parent(self, mock_tracer):
        span = MagicMock()
        mock_tracer.start_span.return_value = span
        on_pre_api_request(
            task_id="t1",
            session_id="s1",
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
        # 2.0: tools run after the step, under the turn (#730).
        mock_tracer.spans.push_parent.assert_not_called()

    def test_includes_metadata_attributes(self, mock_tracer):
        on_pre_api_request(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="gpt-4",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            message_count=10,
            tool_count=0,
            approx_input_tokens=500,
            request_char_count=2000,
            max_tokens=2048,
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert attrs["llm.model_name"] == "gpt-4"
        assert attrs["llm.provider"] == "openai"
        assert attrs["llm.request.message_count"] == 10
        assert attrs["llm.request.max_tokens"] == 2048
        assert attrs["gen_ai.conversation.id"] == "s1"
        assert attrs["gen_ai.operation.name"] == "chat"
        assert attrs["gen_ai.request.model"] == "gpt-4"
        assert attrs["gen_ai.provider.name"] == "openai"
        assert attrs["gen_ai.system"] == "openai"

    def test_includes_standard_request_params(self, mock_tracer):
        on_pre_api_request(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="gpt-4",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            message_count=10,
            tool_count=0,
            approx_input_tokens=500,
            request_char_count=2000,
            max_tokens=2048,
            temperature=0.2,
            top_p=0.9,
            stream=True,
            reasoning_effort="high",
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert attrs["gen_ai.request.max_tokens"] == 2048
        assert attrs["gen_ai.request.temperature"] == 0.2
        assert attrs["gen_ai.request.top_p"] == 0.9
        assert attrs["gen_ai.request.stream"] is True
        assert attrs["gen_ai.request.reasoning.level"] == "high"

    def test_includes_session_user_id_when_available(self, mock_tracer):
        ps = mock_tracer.sessions.get_or_create("s1")
        ps.sender_id = "U0B074344DP"
        ps.user_id = "slack:U0B074344DP"
        on_pre_api_request(
            task_id="t1",
            session_id="s1",
            platform="slack",
            model="gpt-4",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            message_count=10,
            tool_count=0,
            approx_input_tokens=500,
            request_char_count=2000,
            max_tokens=2048,
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert attrs["hermes.sender.id"] == "U0B074344DP"
        assert attrs["user.id"] == "slack:U0B074344DP"

    def test_noop_when_disabled(self, disabled_tracer):
        on_pre_api_request(
            task_id="t1",
            session_id="s1",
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
        disabled_tracer.start_span.assert_not_called()


class TestOnPostApiRequest:
    def _call_post_api(self, mock_tracer, usage=None, **overrides):
        defaults = dict(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="gpt-4",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            api_duration=0.5,
            finish_reason="stop",
            message_count=5,
            response_model="gpt-4",
            usage=usage or {},
            assistant_content_chars=100,
            assistant_tool_call_count=0,
        )
        defaults.update(overrides)
        on_post_api_request(**defaults)

    def test_ends_the_chat_span_and_pops_nothing(self, mock_tracer):
        self._call_post_api(mock_tracer)
        mock_tracer.spans.pop_parent.assert_not_called()
        mock_tracer.end_span.assert_called_once()
        assert mock_tracer.end_span.call_args[0][0] == "api:t1"

    def test_dual_convention_token_attributes(self, mock_tracer):
        usage = {
            "prompt_tokens": 100,
            "output_tokens": 50,
            "total_tokens": 150,
        }
        self._call_post_api(mock_tracer, usage=usage)
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        # OpenInference (Phoenix)
        assert attrs["llm.token_count.prompt"] == 100
        assert attrs["llm.token_count.completion"] == 50
        assert attrs["llm.token_count.total"] == 150
        # OTel GenAI (Langfuse)
        assert attrs["gen_ai.usage.input_tokens"] == 100
        assert attrs["gen_ai.usage.output_tokens"] == 50
        assert attrs["gen_ai.usage.total_tokens"] == 150
        assert attrs["gen_ai.conversation.id"] == "s1"
        assert attrs["gen_ai.operation.name"] == "chat"
        assert attrs["gen_ai.response.model"] == "gpt-4"
        assert attrs["gen_ai.provider.name"] == "openai"
        assert attrs["gen_ai.system"] == "openai"

    def test_cache_token_attributes(self, mock_tracer):
        usage = {
            "prompt_tokens": 100,
            "output_tokens": 50,
            "total_tokens": 150,
            "cache_read_tokens": 30,
            "cache_write_tokens": 15,
        }
        self._call_post_api(mock_tracer, usage=usage)
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["llm.token_count.prompt_details.cache_read"] == 30
        assert attrs["gen_ai.usage.cache_read.input_tokens"] == 30
        assert attrs["gen_ai.usage.cache_read_input_tokens"] == 30
        assert attrs["llm.token_count.prompt_details.cache_write"] == 15
        assert attrs["gen_ai.usage.cache_creation.input_tokens"] == 15
        assert attrs["gen_ai.usage.cache_creation_input_tokens"] == 15

    def test_session_usage_rollup(self, mock_tracer):
        usage = {"prompt_tokens": 100, "output_tokens": 50, "total_tokens": 150}
        self._call_post_api(mock_tracer, usage=usage)
        ps = mock_tracer.sessions.peek("s1")
        assert ps.usage["prompt_tokens"] == 100
        assert ps.usage["completion_tokens"] == 50
        assert ps.usage["total_tokens"] == 150
        assert ps.usage_updated is True

    def test_session_usage_accumulates(self, mock_tracer):
        usage = {"prompt_tokens": 100, "output_tokens": 50, "total_tokens": 150}
        self._call_post_api(mock_tracer, usage=usage)
        self._call_post_api(mock_tracer, usage=usage, task_id="t2")
        assert mock_tracer.sessions.peek("s1").usage["prompt_tokens"] == 200

    def test_records_duration_attribute(self, mock_tracer):
        self._call_post_api(mock_tracer, api_duration=1.234)
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["llm.response.duration_ms"] == 1234.0

    def test_records_token_metrics(self, mock_tracer):
        usage = {"prompt_tokens": 100, "output_tokens": 50, "total_tokens": 150}
        self._call_post_api(mock_tracer, usage=usage)
        metric_calls = [c for c in mock_tracer.record_metric.call_args_list]
        metric_names = [c[0][0] for c in metric_calls]
        assert "token_usage" in metric_names
        assert "model_usage" in metric_names

    def test_noop_when_disabled(self, disabled_tracer):
        on_post_api_request(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="gpt-4",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            api_duration=0.5,
            finish_reason="stop",
            message_count=5,
            response_model="gpt-4",
            usage={},
            assistant_content_chars=100,
            assistant_tool_call_count=0,
        )
        disabled_tracer.end_span.assert_not_called()


def _reply(content: str) -> dict:
    """``response`` as Hermes sends it: the sanitised assistant message inside."""
    return {"assistant_message": {"role": "assistant", "content": content, "tool_calls": []}}


class TestFullCaptureFlags:
    """content_capture: full (the default) writes the whole prompt and response,
    once per convention, onto the api.* span; preview mode writes nothing there."""

    def _pre_kwargs(self, **extra):
        base = dict(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="gpt-4",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            message_count=2,
            tool_count=0,
            approx_input_tokens=10,
            request_char_count=40,
            max_tokens=0,
        )
        base.update(extra)
        return base

    def _post_kwargs(self, **extra):
        base = dict(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="gpt-4",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            api_duration=0.1,
            finish_reason="stop",
            message_count=2,
            response_model="gpt-4",
            usage={},
            assistant_content_chars=5,
            assistant_tool_call_count=0,
        )
        base.update(extra)
        return base

    @staticmethod
    def _preview_mode():
        from hermes_otel.plugin_config import HermesOtelConfig

        return HermesOtelConfig(
            content_capture="preview", capture_full_prompts=False, capture_full_responses=False
        )

    def test_pre_skips_prompt_attrs_in_preview_mode(self, mock_tracer):
        mock_tracer.config = self._preview_mode()
        on_pre_api_request(
            **self._pre_kwargs(
                request_messages=[{"role": "user", "content": "hello"}],
                system_prompt="you are helpful",
            )
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert "gen_ai.input.messages" not in attrs
        assert "gen_ai.system_instructions" not in attrs
        assert "input.value" not in attrs

    def test_pre_skips_prompt_attrs_when_previews_off(self, mock_tracer):
        """capture_previews=false (content_capture: off) beats a stray full flag."""
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(capture_previews=False, capture_full_prompts=True)
        on_pre_api_request(**self._pre_kwargs(request_messages=[{"role": "user", "content": "hi"}]))
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert "gen_ai.input.messages" not in attrs and "input.value" not in attrs

    def test_pre_writes_full_prompt_once_per_convention(self, mock_tracer):
        """Default config: the whole list lands in gen_ai.input.messages and
        input.value and nowhere else (#74), with its size as a scalar."""
        import json as _json

        huge = "x" * 5000  # well past preview_max_chars (1200)
        messages = [
            {"role": "system", "content": "sys"},
            {"role": "user", "content": huge},
        ]
        on_pre_api_request(
            **self._pre_kwargs(request_messages=messages, system_prompt="the-system-prompt")
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        # The list already carries a system message, so it is not repeated
        # in gen_ai.system_instructions (backends would show it twice).
        assert "gen_ai.system_instructions" not in attrs
        assert attrs["input.mime_type"] == "application/json"
        # gen_ai.* uses the GenAI parts schema; input.value keeps the raw list.
        assert _json.loads(attrs["gen_ai.input.messages"]) == [
            {"role": "system", "parts": [{"type": "text", "content": "sys"}]},
            {"role": "user", "parts": [{"type": "text", "content": huge}]},
        ]
        assert _json.loads(attrs["input.value"]) == messages
        assert attrs["hermes.content.input_chars"] == len(attrs["input.value"])
        assert "llm.input_messages" not in attrs
        assert "llm.system_prompt" not in attrs
        assert "hermes.preview.input.truncated" not in attrs

    def test_pre_handles_empty_messages(self, mock_tracer):
        on_pre_api_request(**self._pre_kwargs(request_messages=[], system_prompt=""))
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert "gen_ai.input.messages" not in attrs
        assert "gen_ai.system_instructions" not in attrs

    def test_pre_prefers_raw_request_messages_over_sanitised_body(self, mock_tracer):
        """Hermes sends both ``request_messages`` (raw, uncapped) and
        ``request["body"]["messages"]`` (sanitised: strings capped at 8,000
        chars, 1,000 past HERMES_PLUGIN_PAYLOAD_MAX_CHARS, ending in
        ``...[truncated N chars]``). Full capture must take the raw list.
        """
        import json as _json

        full = "s" * 14_000
        raw = [{"role": "system", "content": full}, {"role": "user", "content": "hi"}]
        clipped = [
            {"role": "system", "content": full[:1000] + "...[truncated 13000 chars]"},
            {"role": "user", "content": "hi"},
        ]
        on_pre_api_request(
            **self._pre_kwargs(
                request={"method": "POST", "body": {"messages": clipped}},
                request_messages=raw,
            )
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert _json.loads(attrs["input.value"]) == raw
        assert "[truncated" not in attrs["input.value"]
        assert "[truncated" not in attrs["gen_ai.input.messages"]

    def test_pre_leading_system_message_is_not_repeated(self, mock_tracer):
        """Hermes sends the system prompt as the leading message: it stays in
        gen_ai.input.messages and is not duplicated into gen_ai.system_instructions."""
        import json as _json

        messages = [
            {"role": "system", "content": "You are Hermes."},
            {"role": "user", "content": "hello"},
        ]
        on_pre_api_request(**self._pre_kwargs(request_messages=messages))
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert "gen_ai.system_instructions" not in attrs
        assert _json.loads(attrs["gen_ai.input.messages"])[0] == {
            "role": "system",
            "parts": [{"type": "text", "content": "You are Hermes."}],
        }

    def test_pre_explicit_system_prompt_without_system_message(self, mock_tracer):
        """An explicit system_prompt sent apart from the history is the
        gen_ai.system_instructions value."""
        import json as _json

        on_pre_api_request(
            **self._pre_kwargs(
                request_messages=[{"role": "user", "content": "hi"}],
                system_prompt="You are Hermes.",
            )
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert _json.loads(attrs["gen_ai.system_instructions"]) == [
            {"type": "text", "content": "You are Hermes."}
        ]

    def test_pre_derives_system_prompt_from_responses_api_instructions(self, mock_tracer):
        import json as _json

        on_pre_api_request(
            **self._pre_kwargs(
                request={"method": "POST", "body": {"instructions": "Be brief.", "input": []}},
                request_messages=[{"role": "user", "content": "hi"}],
            )
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert _json.loads(attrs["gen_ai.system_instructions"]) == [
            {"type": "text", "content": "Be brief."}
        ]

    def test_pre_falls_back_to_sanitised_body_when_raw_absent(self, mock_tracer):
        import json as _json

        messages = [{"role": "user", "content": "hi"}]
        on_pre_api_request(
            **self._pre_kwargs(request={"method": "POST", "body": {"messages": messages}})
        )
        attrs = mock_tracer.start_span.call_args[1]["attributes"]
        assert _json.loads(attrs["input.value"]) == messages

    def test_post_writes_full_response_from_real_core_shape(self, mock_tracer):
        """Hermes sends the raw ``assistant_message`` object; its text and tool
        calls become one assistant message in gen_ai.output.messages."""
        import json as _json
        from types import SimpleNamespace

        tc = SimpleNamespace(
            id="call_1",
            type="function",
            function=SimpleNamespace(name="tool_search", arguments='{"query":"x"}'),
        )
        assistant_message = SimpleNamespace(content="here is my answer", tool_calls=[tc])
        on_post_api_request(**self._post_kwargs(assistant_message=assistant_message))
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["output.value"] == "here is my answer"
        assert attrs["output.mime_type"] == "text/plain"
        msgs = _json.loads(attrs["gen_ai.output.messages"])
        assert msgs == [
            {
                "role": "assistant",
                "parts": [
                    {"type": "text", "content": "here is my answer"},
                    {
                        "type": "tool_call",
                        "name": "tool_search",
                        "id": "call_1",
                        "arguments": {"query": "x"},
                    },
                ],
                "finish_reason": "stop",
            }
        ]
        assert attrs["hermes.content.output_chars"] == len("here is my answer")
        assert "llm.output.content" not in attrs and "llm.output.tool_calls" not in attrs

    def test_post_skips_response_attrs_in_preview_mode(self, mock_tracer):
        mock_tracer.config = self._preview_mode()
        on_post_api_request(**self._post_kwargs(response=_reply("the full response")))
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert "gen_ai.output.messages" not in attrs
        assert "output.value" not in attrs

    def test_post_writes_full_response_by_default(self, mock_tracer):
        big_response = "answer " * 500  # > preview_max_chars
        on_post_api_request(**self._post_kwargs(response=_reply(big_response)))
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["output.value"] == big_response
        assert "gen_ai.output.messages" in attrs
        assert attrs["output.mime_type"] == "text/plain"

    def test_post_tool_calls_only_become_the_output_value(self, mock_tracer):
        import json as _json
        from types import SimpleNamespace

        tc = SimpleNamespace(
            id="call_1",
            type="function",
            function=SimpleNamespace(name="web_search", arguments='{"q":"x"}'),
        )
        on_post_api_request(
            **self._post_kwargs(assistant_message=SimpleNamespace(content="", tool_calls=[tc]))
        )
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert attrs["output.mime_type"] == "application/json"
        assert _json.loads(attrs["output.value"])[0]["function"]["name"] == "web_search"
        msgs = _json.loads(attrs["gen_ai.output.messages"])
        assert [p["type"] for p in msgs[0]["parts"]] == ["tool_call"]
        assert msgs[0]["parts"][0]["id"] == "call_1"

    def test_flags_independent(self, mock_tracer):
        """Prompts full with responses explicitly off keeps responses as previews."""
        from hermes_otel.plugin_config import HermesOtelConfig

        mock_tracer.config = HermesOtelConfig(capture_full_responses=False)
        on_post_api_request(**self._post_kwargs(response=_reply("hi")))
        attrs = mock_tracer.end_span.call_args[1]["attributes"]
        assert "gen_ai.output.messages" not in attrs
