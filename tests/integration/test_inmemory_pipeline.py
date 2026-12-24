"""Integration tests using InMemorySpanExporter to verify the full
hook -> span -> export pipeline without any network I/O."""

import json
from dataclasses import replace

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


class TestToolSpanExport:
    def test_tool_span_exports_with_correct_attributes(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup

        on_pre_tool_call(tool_name="bash", args={"cmd": "ls"}, task_id="t1")
        on_post_tool_call(tool_name="bash", args={"cmd": "ls"}, result="file.txt", task_id="t1")

        spans = exporter.get_finished_spans()
        assert len(spans) == 1
        span = spans[0]
        assert span.name == "execute_tool bash"
        attrs = dict(span.attributes)
        assert attrs["tool.name"] == "bash"
        assert attrs["gen_ai.tool.name"] == "bash"
        assert attrs["gen_ai.tool.call.id"] == "t1"
        assert attrs["gen_ai.tool.call.arguments"] == '{"cmd": "ls"}'
        # Single-level JSON: one json.loads reaches the original text
        # (a plain-text result is a JSON string, not raw text).
        assert json.loads(attrs["gen_ai.tool.call.result"]) == "file.txt"
        assert attrs["openinference.span.kind"] == "TOOL"
        assert "file.txt" in attrs["output.value"]

    def test_tool_error_span_has_error_status(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup

        on_pre_tool_call(tool_name="bash", args={"cmd": "rm"}, task_id="t1")
        on_post_tool_call(
            tool_name="bash",
            args={"cmd": "rm"},
            result='{"error": "permission denied"}',
            task_id="t1",
        )

        spans = exporter.get_finished_spans()
        assert len(spans) == 1
        span = spans[0]
        from opentelemetry.trace import StatusCode

        assert span.status.status_code == StatusCode.ERROR

    def test_tool_success_span_has_ok_status(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup

        on_pre_tool_call(tool_name="bash", args={}, task_id="t1")
        on_post_tool_call(tool_name="bash", args={}, result="done", task_id="t1")

        span = exporter.get_finished_spans()[0]
        from opentelemetry.trace import StatusCode

        assert span.status.status_code == StatusCode.OK

    def test_tool_content_aliases_respect_capture_previews(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = replace(plugin.config, capture_previews=False)

        on_pre_tool_call(
            tool_name="bash",
            args={"cmd": "secret"},
            task_id="t1",
            session_id="s1",
        )
        on_post_tool_call(
            tool_name="bash",
            args={"cmd": "secret"},
            result="secret output",
            task_id="t1",
            session_id="s1",
        )

        span = exporter.get_finished_spans()[0]
        attrs = dict(span.attributes)
        assert attrs["gen_ai.tool.name"] == "bash"
        assert attrs["gen_ai.tool.call.id"] == "t1"
        assert "input.value" not in attrs
        assert "output.value" not in attrs
        assert "gen_ai.tool.call.arguments" not in attrs
        assert "gen_ai.tool.call.result" not in attrs


def _end(session_id="s1"):
    on_session_end(
        session_id=session_id, completed=True, interrupted=False, model="gpt-4", platform="cli"
    )


class TestTurnIoExport:
    """2.0 (#728): what the 1.x ``llm.*`` span recorded is on ``hermes.turn``."""

    def test_turn_carries_the_turn_io(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup

        on_pre_llm_call(
            session_id="s1",
            user_message="hello",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
        )
        on_post_llm_call(
            session_id="s1",
            user_message="hello",
            assistant_response="hi there",
            conversation_history=[],
            model="gpt-4",
            platform="cli",
        )

        _end()
        spans = exporter.get_finished_spans()
        assert [s.name for s in spans] == ["hermes.turn", "invoke_agent hermes.session"]
        span = spans[0]
        attrs = dict(span.attributes)
        assert attrs["openinference.span.kind"] == "CHAIN"
        assert attrs["input.value"] == "hello"
        assert attrs["output.value"] == "hi there"
        assert attrs["gen_ai.input.messages"] == (
            '[{"role": "user", "parts": [{"type": "text", "content": "hello"}]}]'
        )
        assert attrs["gen_ai.output.messages"] == (
            '[{"role": "assistant", "parts": [{"type": "text", "content": "hi there"}],'
            ' "finish_reason": "stop"}]'
        )

    def test_turn_output_message_carries_the_last_api_finish_reason(self, inmemory_otel_setup):
        """post_llm_call has no finish_reason; the turn's output message takes
        the one the turn's last API attempt reported (#647)."""
        exporter, plugin = inmemory_otel_setup
        common = dict(task_id="t1", session_id="s1", platform="cli", model="gpt-4")
        on_pre_llm_call(
            session_id="s1",
            user_message="write a long essay",
            conversation_history=[],
            is_first_turn=True,
            model="gpt-4",
            platform="cli",
        )
        on_pre_api_request(
            **common,
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            message_count=1,
            tool_count=0,
            approx_input_tokens=10,
            request_char_count=40,
            max_tokens=16,
        )
        on_post_api_request(
            **common,
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            api_duration=0.5,
            finish_reason="length",
            message_count=1,
            response_model="gpt-4",
            usage={"prompt_tokens": 10, "output_tokens": 16, "total_tokens": 26},
            assistant_content_chars=9,
            assistant_tool_call_count=0,
        )
        on_post_llm_call(
            session_id="s1",
            user_message="write a long essay",
            assistant_response="Once upon",
            conversation_history=[],
            model="gpt-4",
            platform="cli",
        )
        _end()
        llm = next(s for s in exporter.get_finished_spans() if s.name == "hermes.turn")
        out = json.loads(llm.attributes["gen_ai.output.messages"])
        assert out == [
            {
                "role": "assistant",
                "parts": [{"type": "text", "content": "Once upon"}],
                "finish_reason": "length",
            }
        ]


class TestApiSpanExport:
    def test_api_span_exports_with_token_counts(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup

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
            max_tokens=1024,
        )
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
            usage={"prompt_tokens": 100, "output_tokens": 50, "total_tokens": 150},
            assistant_content_chars=200,
            assistant_tool_call_count=0,
        )

        spans = exporter.get_finished_spans()
        assert len(spans) == 1
        span = spans[0]
        assert span.name == "chat gpt-4"
        attrs = dict(span.attributes)
        # Dual conventions
        assert attrs["llm.token_count.prompt"] == 100
        assert attrs["gen_ai.usage.input_tokens"] == 100
        assert attrs["llm.token_count.completion"] == 50
        assert attrs["gen_ai.usage.output_tokens"] == 50

    def test_api_span_exports_reasoning_tokens(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup

        on_pre_api_request(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="o3",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            message_count=5,
            tool_count=0,
            approx_input_tokens=500,
            request_char_count=2000,
            max_tokens=1024,
        )
        on_post_api_request(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="o3",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            api_duration=0.5,
            finish_reason="stop",
            message_count=5,
            response_model="o3",
            # reasoning_tokens is a subset of output_tokens (the thinking portion).
            usage={
                "prompt_tokens": 100,
                "output_tokens": 80,
                "total_tokens": 180,
                "reasoning_tokens": 60,
            },
            assistant_content_chars=200,
            assistant_tool_call_count=0,
        )

        spans = exporter.get_finished_spans()
        assert len(spans) == 1
        attrs = dict(spans[0].attributes)
        assert attrs["llm.token_count.completion_details.reasoning"] == 60
        assert attrs["gen_ai.usage.reasoning.output_tokens"] == 60
        # Total stays input + output; reasoning is not double-counted.
        assert attrs["gen_ai.usage.total_tokens"] == 180
        assert attrs["gen_ai.usage.output_tokens"] == 80


class TestSessionSpanExport:
    def test_session_span_exports(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup

        on_session_start(session_id="s1", model="gpt-4", platform="api_server")
        on_session_end(
            session_id="s1",
            completed=True,
            interrupted=False,
            model="gpt-4",
            platform="api_server",
        )

        spans = exporter.get_finished_spans()
        assert len(spans) == 2
        span, session = spans
        assert span.name == "hermes.turn"
        assert session.name == "invoke_agent hermes.session"
        assert span.parent.span_id == session.context.span_id
        s_attrs = dict(session.attributes)
        assert s_attrs["openinference.span.kind"] == "AGENT"
        assert s_attrs["gen_ai.operation.name"] == "invoke_agent"
        assert s_attrs["hermes.execution_surface"] == "api_server"
        assert s_attrs["gen_ai.conversation.id"] == "s1"
        attrs = dict(span.attributes)
        assert attrs["openinference.span.kind"] == "CHAIN"
        assert attrs["hermes.execution_surface"] == "api_server"
        assert attrs["hermes.session.completed"] is True
        assert attrs["gen_ai.operation.name"] == "invoke_agent"
        assert attrs["gen_ai.agent.name"] == "hermes-agent"
        assert attrs["gen_ai.conversation.id"] == "s1"
        assert attrs["wandb.thread_id"] == "s1"
        assert attrs["wandb.is_turn"] is True
