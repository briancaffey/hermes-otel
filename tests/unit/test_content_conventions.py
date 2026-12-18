"""``content_conventions``: the full prompt and response in one convention (#697).

By default a ``chat`` span carries the request and the response twice: in
the OTel GenAI shape (``gen_ai.input.messages`` / ``gen_ai.output.messages``)
and in OpenInference's (``input.value`` / ``output.value``). ``genai`` and
``openinference`` keep one of the two, and only drop a copy where the other
one holds the same content.
"""

from __future__ import annotations

import json
import logging

import pytest

from hermes_otel import hooks
from hermes_otel import span_names as SN
from hermes_otel.plugin_config import (
    CONTENT_CONVENTIONS,
    HermesOtelConfig,
    load_config,
)

MESSAGES = [
    {"role": "system", "content": "You are Hermes."},
    {"role": "user", "content": "what is in orders.csv? " + "x" * 3000},
]
TOOL_CALLS = [
    {
        "id": "call_1",
        "type": "function",
        "function": {"name": "terminal", "arguments": '{"command": "wc -l orders.csv"}'},
    }
]
GENAI_INPUT = ("gen_ai.input.messages",)
GENAI_OUTPUT = ("gen_ai.output.messages",)
OI_INPUT = ("input.value", "input.mime_type")
OI_OUTPUT = ("output.value", "output.mime_type")


def _pre(session_id="s", task="t1", **extra):
    base = dict(
        task_id=task,
        session_id=session_id,
        platform="cli",
        model="m",
        provider="openrouter",
        base_url="",
        api_mode="chat",
        api_call_count=1,
        message_count=2,
        tool_count=0,
        approx_input_tokens=1,
        request_char_count=1,
        max_tokens=1,
        request_messages=MESSAGES,
    )
    base.update(extra)
    return base


def _post(session_id="s", task="t1", *, content="hello", tool_calls=None, **extra):
    message = {"role": "assistant", "content": content}
    if tool_calls:
        message["tool_calls"] = tool_calls
    base = dict(
        task_id=task,
        session_id=session_id,
        platform="cli",
        model="m",
        provider="openrouter",
        base_url="",
        api_mode="chat",
        api_call_count=1,
        message_count=2,
        response_model="m",
        api_duration=0.2,
        usage={"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
        finish_reason="tool_calls" if tool_calls else "stop",
        assistant_content_chars=len(content or ""),
        assistant_tool_call_count=len(tool_calls or []),
        response={"assistant_message": message},
    )
    base.update(extra)
    return base


@pytest.fixture()
def turn(inmemory_otel_setup):
    """Run one turn with one model call under a config; returns its spans by family."""
    exporter, plugin = inmemory_otel_setup

    def run(cfg: HermesOtelConfig, *, pre=None, post=None):
        hooks.on_session_finalize(session_id="s")  # a second run starts clean
        exporter.clear()
        plugin.config = cfg
        hooks.on_session_start(session_id="s", model="m", platform="cli")
        hooks.on_pre_llm_call(
            session_id="s",
            user_message="what is in orders.csv?",
            conversation_history=[],
            is_first_turn=True,
            model="m",
            platform="cli",
        )
        hooks.on_pre_api_request(**(pre or _pre()))
        hooks.on_post_api_request(**(post or _post()))
        hooks.on_pre_tool_call(
            tool_name="terminal",
            args={"command": "wc -l orders.csv"},
            task_id="t1",
            session_id="s",
            tool_call_id="call_1",
        )
        hooks.on_post_tool_call(
            tool_name="terminal",
            args={"command": "wc -l orders.csv"},
            result='{"output": "42 orders.csv", "exit_code": 0}',
            task_id="t1",
            session_id="s",
            tool_call_id="call_1",
        )
        hooks.on_post_llm_call(
            session_id="s",
            user_message="what is in orders.csv?",
            assistant_response="42 lines",
            conversation_history=[],
            model="m",
            platform="cli",
        )
        hooks.on_session_end(session_id="s", completed=True, interrupted=False, model="m")
        hooks.on_session_finalize(session_id="s")
        spans = {}
        for span in exporter.get_finished_spans():
            # by family: api (chat), llm (logical call), tool, agent (the turn)
            family = SN.family(span.name) or {SN.TURN: "agent"}.get(span.name, span.name)
            spans.setdefault(family, dict(span.attributes))
        return spans

    return run


class TestApiSpan:
    def test_both_is_the_default_and_writes_each_copy(self, turn):
        api = turn(HermesOtelConfig())["api"]
        for key in GENAI_INPUT + GENAI_OUTPUT + OI_INPUT + OI_OUTPUT:
            assert key in api, key

    def test_genai_keeps_the_gen_ai_copy_only(self, turn):
        api = turn(HermesOtelConfig(content_conventions="genai"))["api"]
        for key in OI_INPUT + OI_OUTPUT:
            assert key not in api, key
        assert json.loads(api["gen_ai.input.messages"])[1]["parts"][0]["content"].startswith(
            "what is in orders.csv?"
        )
        assert json.loads(api["gen_ai.output.messages"])[0]["parts"][0]["content"] == "hello"

    def test_openinference_keeps_the_input_output_value_copy_only(self, turn):
        api = turn(HermesOtelConfig(content_conventions="openinference"))["api"]
        for key in GENAI_INPUT + GENAI_OUTPUT:
            assert key not in api, key
        assert json.loads(api["input.value"]) == MESSAGES
        assert api["input.mime_type"] == "application/json"
        assert api["output.value"] == "hello" and api["output.mime_type"] == "text/plain"

    @pytest.mark.parametrize("mode", CONTENT_CONVENTIONS)
    def test_the_size_scalars_are_the_same_in_every_mode(self, turn, mode):
        api = turn(HermesOtelConfig(content_conventions=mode))["api"]
        assert api["hermes.content.input_chars"] == len(json.dumps(MESSAGES, ensure_ascii=False))
        assert api["hermes.content.output_chars"] == len("hello")

    @pytest.mark.parametrize("mode", CONTENT_CONVENTIONS)
    def test_everything_that_is_not_content_is_untouched(self, turn, mode):
        """Model, provider, usage and finish reason stay in both conventions."""
        api = turn(HermesOtelConfig(content_conventions=mode))["api"]
        assert api["gen_ai.request.model"] == "m" and api["llm.model_name"] == "m"
        assert api["gen_ai.usage.input_tokens"] == 10 and api["llm.token_count.prompt"] == 10
        assert list(api["gen_ai.response.finish_reasons"]) == ["stop"]

    @pytest.mark.parametrize("mode", ("genai", "openinference"))
    def test_one_copy_is_about_half_the_content(self, turn, mode):
        def content_chars(attrs):
            keys = GENAI_INPUT + GENAI_OUTPUT + ("input.value", "output.value")
            return sum(len(attrs[k]) for k in keys if k in attrs)

        both = content_chars(turn(HermesOtelConfig())["api"])
        one = content_chars(turn(HermesOtelConfig(content_conventions=mode))["api"])
        assert 0.4 * both < one < 0.6 * both


class TestOnlyADuplicateIsDropped:
    """A key goes only where the other convention holds the same content."""

    def test_system_instructions_stay_in_openinference_mode(self, turn):
        """Instructions sent apart from the message list are in neither
        ``input.value`` nor ``gen_ai.input.messages``: this is their only copy."""
        api = turn(
            HermesOtelConfig(content_conventions="openinference"),
            pre=_pre(
                request_messages=[{"role": "user", "content": "hi"}],
                system_prompt="You are Hermes.",
            ),
        )["api"]
        assert json.loads(api["gen_ai.system_instructions"]) == [
            {"type": "text", "content": "You are Hermes."}
        ]
        assert "You are Hermes." not in api["input.value"]
        assert "gen_ai.input.messages" not in api

    def test_system_instructions_stay_in_genai_mode(self, turn):
        api = turn(
            HermesOtelConfig(content_conventions="genai"),
            pre=_pre(
                request_messages=[{"role": "user", "content": "hi"}],
                system_prompt="You are Hermes.",
            ),
        )["api"]
        assert "gen_ai.system_instructions" in api and "input.value" not in api

    def test_tool_calls_alone_are_the_output_value(self, turn):
        api = turn(
            HermesOtelConfig(content_conventions="openinference"),
            post=_post(content="", tool_calls=TOOL_CALLS),
        )["api"]
        assert "gen_ai.output.messages" not in api
        assert json.loads(api["output.value"]) == TOOL_CALLS
        assert api["output.mime_type"] == "application/json"

    def test_text_with_tool_calls_keeps_the_gen_ai_reply_in_openinference_mode(self, turn):
        """``output.value`` is the text; the tool calls the same reply made are
        in ``gen_ai.output.messages`` only, so that copy is not a duplicate."""
        api = turn(
            HermesOtelConfig(content_conventions="openinference"),
            post=_post(content="Counting the lines.", tool_calls=TOOL_CALLS),
        )["api"]
        assert api["output.value"] == "Counting the lines."
        parts = json.loads(api["gen_ai.output.messages"])[0]["parts"]
        assert [p["type"] for p in parts] == ["text", "tool_call"]
        assert "gen_ai.input.messages" not in api  # the request still has one copy

    def test_text_with_tool_calls_in_genai_mode_has_one_copy(self, turn):
        api = turn(
            HermesOtelConfig(content_conventions="genai"),
            post=_post(content="Counting the lines.", tool_calls=TOOL_CALLS),
        )["api"]
        assert "output.value" not in api
        assert len(json.loads(api["gen_ai.output.messages"])[0]["parts"]) == 2

    def test_genai_mode_keeps_output_value_when_there_is_no_gen_ai_reply(self, monkeypatch):
        """If the GenAI message cannot be built, ``output.value`` is the only copy."""
        from types import SimpleNamespace

        from hermes_otel.hooks import api_call

        monkeypatch.setattr(api_call, "output_message_json", lambda *a, **k: None)
        tracer = SimpleNamespace(config=HermesOtelConfig(content_conventions="genai"))
        attrs = api_call.full_response_attributes(
            tracer, api_call.HookPayload(_post(content="hello")), "stop"
        )
        assert attrs["output.value"] == "hello" and "gen_ai.output.messages" not in attrs


class TestOtherSpansAreUntouched:
    """The turn, ``execute_tool`` and session spans carry previews, not the full
    content, and readers of either convention use them: they keep both."""

    @pytest.mark.parametrize("mode", ("genai", "openinference"))
    def test_llm_tool_and_root_spans_keep_both_conventions(self, turn, mode):
        base = turn(HermesOtelConfig())
        spans = turn(HermesOtelConfig(content_conventions=mode))
        content = (
            "input.value",
            "output.value",
            "gen_ai.input.messages",
            "gen_ai.output.messages",
            "gen_ai.tool.call.arguments",
            "gen_ai.tool.call.result",
        )
        # 2.0: the 1.x llm span's content is on the turn (#728).
        for family in ("tool", "agent"):
            before = {k for k in base[family] if k in content}
            after = {k for k in spans[family] if k in content}
            assert before == after, family
            assert before, family
        assert spans["tool"]["input.value"] == spans["tool"]["gen_ai.tool.call.arguments"]

    def test_preview_mode_has_no_full_content_to_choose_between(self, turn):
        cfg = HermesOtelConfig(
            content_capture="preview",
            capture_full_prompts=False,
            capture_full_responses=False,
            content_conventions="genai",
        )
        api = turn(cfg)["api"]
        for key in GENAI_INPUT + GENAI_OUTPUT + OI_INPUT + OI_OUTPUT:
            assert key not in api, key


class TestConfig:
    def test_default_is_both(self):
        cfg = HermesOtelConfig()
        assert cfg.content_conventions == "both"
        assert cfg.emits_genai_content() and cfg.emits_openinference_content()

    def test_each_mode_answers_for_its_convention(self):
        genai = HermesOtelConfig(content_conventions="genai")
        oi = HermesOtelConfig(content_conventions="openinference")
        assert genai.emits_genai_content() and not genai.emits_openinference_content()
        assert oi.emits_openinference_content() and not oi.emits_genai_content()

    @pytest.mark.parametrize(
        "raw, expected",
        [
            ("genai", "genai"),
            ("GenAI", "genai"),
            ("gen_ai", "genai"),
            ("openinference", "openinference"),
            ("open_inference", "openinference"),
            ("OpenInference", "openinference"),
            ("both", "both"),
        ],
    )
    def test_yaml_spellings(self, tmp_path, raw, expected):
        path = tmp_path / "hermes_otel.yaml"
        path.write_text(f'content_conventions: "{raw}"\n', encoding="utf-8")
        assert load_config(path).content_conventions == expected

    def test_env_var_wins_over_yaml(self, tmp_path, monkeypatch):
        path = tmp_path / "hermes_otel.yaml"
        path.write_text('content_conventions: "genai"\n', encoding="utf-8")
        monkeypatch.setenv("HERMES_OTEL_CONTENT_CONVENTIONS", "openinference")
        assert load_config(path).content_conventions == "openinference"

    def test_an_unknown_value_falls_back_to_both_with_a_warning(self, tmp_path, caplog):
        path = tmp_path / "hermes_otel.yaml"
        path.write_text('content_conventions: "langfuse"\n', encoding="utf-8")
        with caplog.at_level(logging.WARNING):
            cfg = load_config(path)
        assert cfg.content_conventions == "both"
        assert any("content_conventions" in r.getMessage() for r in caplog.records)

    def test_the_setting_changes_the_config_fingerprint(self):
        assert (
            HermesOtelConfig().fingerprint()
            != HermesOtelConfig(content_conventions="genai").fingerprint()
        )
