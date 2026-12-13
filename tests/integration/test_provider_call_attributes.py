"""Provider-call attributes NeMo Relay sends: tool definitions, max tokens and
time to first chunk on the ``chat`` span, from what Hermes's hooks carry (#732)."""

from __future__ import annotations

import json

import pytest
from _helpers import span_by_name
from helpers.turns import api_request_kwargs, api_response_kwargs

from hermes_otel.hooks import (
    on_post_api_request,
    on_post_auxiliary_call,
    on_pre_api_request,
    on_pre_auxiliary_call,
    on_session_end,
    on_session_start,
)
from hermes_otel.hooks.api_call import HookPayload
from hermes_otel.plugin_config import HermesOtelConfig

CHAT_TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "terminal",
            "description": "Run a shell command",
            "parameters": {"type": "object", "properties": {"command": {"type": "string"}}},
        },
    },
    {"type": "function", "function": {"name": "read_file"}},
    {"_truncated_items": 3},
]


def _turn(sid="s", *, request=None, max_tokens=None, **post):
    on_session_start(session_id=sid, model="gpt-4", platform="cli")
    on_pre_api_request(
        **api_request_kwargs(sid, "t1", max_tokens=max_tokens, request=request or {})
    )
    on_post_api_request(**api_response_kwargs(sid, "t1", **post))
    on_session_end(session_id=sid, completed=True, interrupted=False, model="gpt-4", platform="cli")


def _chat(exporter):
    return span_by_name(exporter.get_finished_spans(), "chat gpt-4").attributes


class TestToolDefinitions:
    def test_names_by_default(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        _turn(request={"body": {"tools": CHAT_TOOLS}})
        defs = json.loads(_chat(exporter)["gen_ai.tool.definitions"])
        assert defs == [
            {"type": "function", "name": "terminal"},
            {"type": "function", "name": "read_file"},
        ]

    def test_full_adds_description_and_parameters(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(tool_definitions="full")
        _turn(request={"body": {"tools": CHAT_TOOLS}})
        defs = json.loads(_chat(exporter)["gen_ai.tool.definitions"])
        assert defs[0]["description"] == "Run a shell command"
        assert defs[0]["parameters"]["properties"]["command"] == {"type": "string"}
        assert "description" not in defs[1]

    @pytest.mark.parametrize(
        "config",
        [
            HermesOtelConfig(tool_definitions="off"),
            HermesOtelConfig(
                content_capture="preview", capture_full_prompts=False, capture_full_responses=False
            ),
            HermesOtelConfig(content_capture="off", capture_previews=False),
        ],
    )
    def test_off_or_not_full_capture(self, inmemory_otel_setup, config):
        exporter, plugin = inmemory_otel_setup
        plugin.config = config
        _turn(request={"body": {"tools": CHAT_TOOLS}})
        assert "gen_ai.tool.definitions" not in _chat(exporter)

    def test_absent_when_hermes_sent_a_truncated_request(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        _turn(request={"_truncated": True, "preview": '{"method": "POST"'})
        assert "gen_ai.tool.definitions" not in _chat(exporter)

    def test_responses_and_anthropic_shapes(self):
        payload = HookPayload(
            {
                "request": {
                    "body": {
                        "tools": [
                            {"type": "function", "name": "a", "parameters": {"x": 1}},
                            {"name": "b", "input_schema": {"y": 2}},
                            "junk",
                            {"type": "function", "function": {}},
                        ]
                    }
                }
            }
        )
        assert json.loads(payload.tool_definitions("full")) == [
            {"type": "function", "name": "a", "parameters": {"x": 1}},
            {"type": "function", "name": "b", "parameters": {"y": 2}},
        ]
        assert payload.tool_definitions("off") is None
        assert HookPayload({}).tool_definitions("names") is None

    def test_on_auxiliary_calls(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        base = dict(aux_task="compression", model="m", provider="p", api_request_id="r1")
        on_pre_auxiliary_call(**base, request={"body": {"tools": CHAT_TOOLS, "max_tokens": 64}})
        on_post_auxiliary_call(**base, api_duration=0.1, finish_reason="stop")
        attrs = span_by_name(exporter.get_finished_spans(), "chat m").attributes
        assert json.loads(attrs["gen_ai.tool.definitions"])[0]["name"] == "terminal"
        assert attrs["gen_ai.request.max_tokens"] == 64


class TestMaxTokens:
    def test_hermes_cap_wins(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        _turn(max_tokens=2048, request={"body": {"max_tokens": 16384}})
        assert _chat(exporter)["gen_ai.request.max_tokens"] == 2048

    @pytest.mark.parametrize(
        "body",
        [{"max_tokens": 16384}, {"max_completion_tokens": "16384"}, {"max_output_tokens": 16384}],
    )
    def test_from_the_request_body(self, inmemory_otel_setup, body):
        exporter, _ = inmemory_otel_setup
        _turn(request={"body": body})
        attrs = _chat(exporter)
        assert attrs["gen_ai.request.max_tokens"] == 16384
        assert attrs["llm.request.max_tokens"] == 16384

    @pytest.mark.parametrize(
        "body", [{}, {"max_tokens": True}, {"max_tokens": "x"}, {"max_tokens": 0}]
    )
    def test_absent_when_nothing_usable(self, inmemory_otel_setup, body):
        exporter, _ = inmemory_otel_setup
        _turn(request={"body": body})
        assert "gen_ai.request.max_tokens" not in _chat(exporter)


class TestTimeToFirstChunk:
    def test_seconds_next_to_milliseconds(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        _turn(started_at=1000.0, first_chunk_at=1000.35, api_duration=1.2)
        attrs = _chat(exporter)
        assert attrs["gen_ai.response.time_to_first_chunk"] == pytest.approx(0.35)
        assert attrs["hermes.api.ttfc_ms"] == pytest.approx(350.0)

    def test_absent_when_not_streamed(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        _turn(started_at=1000.0)
        assert "gen_ai.response.time_to_first_chunk" not in _chat(exporter)


class TestResponseId:
    def test_from_the_response_payload_when_hermes_sends_one(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        _turn(response={"id": "chatcmpl-1", "model": "gpt-4"})
        assert _chat(exporter)["gen_ai.response.id"] == "chatcmpl-1"

    def test_absent_when_hermes_sends_none(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        _turn(response={"model": "gpt-4"})
        assert "gen_ai.response.id" not in _chat(exporter)


class TestTimeToFirstChunkMetric:
    """``gen_ai.client.operation.time_to_first_chunk``, Relay's one metric (#737)."""

    def test_recorded_in_seconds_with_relays_labels(self, inmemory_otel_with_metrics):
        from _helpers import get_metric, metric_points

        _, reader, _ = inmemory_otel_with_metrics
        _turn(started_at=1000.0, first_chunk_at=1000.4, response_model="gpt-4-0613")
        metric = get_metric(reader, "gen_ai.client.operation.time_to_first_chunk")
        assert metric is not None and metric.unit == "s"
        (point,) = metric_points(metric)
        assert point.sum == pytest.approx(0.4)
        assert {k: v for k, v in point.attributes.items() if k.startswith("gen_ai.")} == {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.model": "gpt-4",
            "gen_ai.response.model": "gpt-4-0613",
        }
        # The hermes.* twin stays.
        assert get_metric(reader, "hermes.api.time_to_first_chunk") is not None

    def test_not_recorded_for_a_non_streamed_call_or_without_genai_metrics(
        self, inmemory_otel_with_metrics
    ):
        from _helpers import get_metric

        _, reader, plugin = inmemory_otel_with_metrics
        _turn(started_at=1000.0)
        assert get_metric(reader, "gen_ai.client.operation.time_to_first_chunk") is None
        plugin.config = HermesOtelConfig(emit_genai_metrics=False)
        _turn("s2", started_at=1000.0, first_chunk_at=1000.4)
        assert get_metric(reader, "gen_ai.client.operation.time_to_first_chunk") is None
        assert get_metric(reader, "hermes.api.time_to_first_chunk") is not None
