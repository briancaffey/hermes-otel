"""Images in a turn: the call that describes one before the turn starts belongs
to the turn, and every request that carries images says so.

When the chat model cannot read images Hermes describes them with another model
first. That call fires with no session id, before ``on_session_start`` and
``pre_llm_call``.
"""

from __future__ import annotations

import sys

import pytest
from _helpers import parent_span_id, span_by_name

from hermes_otel import span_names as SN
from hermes_otel.hooks import (
    early_turn,
    on_post_api_request,
    on_post_auxiliary_call,
    on_post_llm_call,
    on_pre_api_request,
    on_pre_auxiliary_call,
    on_pre_llm_call,
    on_session_end,
    on_session_start,
)

SID = "s-img"
VISION = "vision-model"
PNG = "data:image/png;base64,AAAA"
JPG = "data:image/jpeg;base64,BBBB"


def _image(url=PNG):
    return {"type": "image_url", "image_url": {"url": url}}


def _ask(*urls):
    return [{"role": "user", "content": [{"type": "text", "text": "look"}, *map(_image, urls)]}]


@pytest.fixture
def gateway(monkeypatch):
    """A process that serves many sessions; the context names the current one."""
    env = {"HERMES_SESSION_ID": SID, "HERMES_SESSION_PLATFORM": "telegram"}
    monkeypatch.setattr(early_turn, "session_env", lambda name: env.get(name, ""))
    monkeypatch.setattr(early_turn, "_bound_session_id", lambda: env.get("HERMES_SESSION_ID", ""))
    monkeypatch.setenv("_HERMES_GATEWAY", "1")
    return env


@pytest.fixture
def cli(monkeypatch):
    """A process that serves one session, whose id is not known at first."""
    env = {}
    monkeypatch.setattr(early_turn, "session_env", lambda name: env.get(name, ""))
    monkeypatch.setattr(early_turn, "_bound_session_id", lambda: "")
    monkeypatch.setattr(early_turn, "_turn_runs_elsewhere", lambda: False)
    monkeypatch.delenv("_HERMES_GATEWAY", raising=False)
    return env


def _describe(request_id="v1", urls=(PNG,), session_id="", task="vision", **post):
    base = dict(
        session_id=session_id,
        turn_id="",
        platform="",
        aux_task=task,
        api_request_id=request_id,
        model=VISION,
        provider="custom",
        started_at=100.0,
    )
    on_pre_auxiliary_call(**base, request_messages=_ask(*urls))
    usage = None if post else {"input_tokens": 700, "output_tokens": 40}
    on_post_auxiliary_call(**base, usage=usage, **post)


def _turn(sid=SID, first=True, start=True, messages=None, platform="cli"):
    if start:
        on_session_start(session_id=sid, model="chat-model", platform=platform)
    on_pre_llm_call(
        session_id=sid,
        user_message="what is this?",
        conversation_history=[],
        is_first_turn=first,
        model="chat-model",
        platform=platform,
    )
    request = dict(
        task_id=sid,
        session_id=sid,
        platform=platform,
        model="chat-model",
        provider="openai",
        base_url="",
        api_mode="chat_completions",
        api_call_count=1,
    )
    messages = messages or [{"role": "user", "content": "what is this?"}]
    on_pre_api_request(
        **request,
        message_count=len(messages),
        tool_count=0,
        approx_input_tokens=10,
        request_char_count=40,
        max_tokens=100,
        request_messages=messages,
    )
    on_post_api_request(
        **request,
        api_duration=0.5,
        finish_reason="stop",
        message_count=len(messages),
        response_model="chat-model",
        usage={"input_tokens": 10, "output_tokens": 5},
        assistant_content_chars=7,
        assistant_tool_call_count=0,
    )
    on_post_llm_call(
        session_id=sid,
        user_message="what is this?",
        assistant_response="a chart",
        conversation_history=[],
        model="chat-model",
        platform=platform,
    )
    on_session_end(
        session_id=sid, completed=True, interrupted=False, model="chat-model", platform=platform
    )


def _named(exporter, name):
    return [s for s in exporter.get_finished_spans() if s.name == name]


def _traces(exporter):
    return {s.context.trace_id for s in exporter.get_finished_spans()}


class TestBeforeTheTurn:
    @pytest.mark.parametrize("start", [True, False], ids=["first-turn", "later-turn"])
    def test_gateway_call_is_in_the_turn(self, inmemory_otel_setup, gateway, start):
        exporter, _ = inmemory_otel_setup
        _describe()
        _turn(start=start, first=start, platform="telegram")

        assert len(_traces(exporter)) == 1
        (turn,) = _named(exporter, SN.TURN)
        (scope,) = _named(exporter, SN.SESSION)
        vision = span_by_name(exporter.get_finished_spans(), SN.chat(VISION))
        logical = next(
            s
            for s in _named(exporter, SN.LOGICAL_LLM_CALL)
            if s.context.span_id == parent_span_id(vision)
        )
        assert parent_span_id(logical) == turn.context.span_id
        assert vision.attributes["session.id"] == SID
        assert vision.attributes["hermes.span.before_turn"] is True
        assert "hermes.span.after_turn" not in vision.attributes
        # The wait for the description is part of the turn.
        assert turn.start_time <= vision.start_time
        assert scope.start_time <= turn.start_time

    def test_turn_is_described_as_any_other(self, inmemory_otel_setup, gateway):
        exporter, _ = inmemory_otel_setup
        _turn(platform="telegram")
        (plain,) = _named(exporter, SN.TURN)
        (plain_scope,) = _named(exporter, SN.SESSION)
        exporter.clear()
        _describe()
        _turn(platform="telegram")
        (turn,) = _named(exporter, SN.TURN)
        (scope,) = _named(exporter, SN.SESSION)

        extra = {k for k in turn.attributes if k.startswith("hermes.turn.auxiliary.")}
        assert extra
        assert set(turn.attributes) - set(plain.attributes) == extra | {"hermes.turn.image_count"}
        assert set(plain.attributes) <= set(turn.attributes)
        assert set(plain_scope.attributes) <= set(scope.attributes)
        assert turn.attributes["gen_ai.request.model"] == "chat-model"
        assert turn.attributes["hermes.turn.auxiliary.input_tokens"] == 700
        assert turn.attributes["gen_ai.usage.input_tokens"] == 10

    def test_several_images_are_one_turn(self, inmemory_otel_setup, gateway):
        exporter, _ = inmemory_otel_setup
        _describe("v1", [PNG])
        _describe("v2", [JPG])
        _turn()
        assert len(_traces(exporter)) == 1
        (turn,) = _named(exporter, SN.TURN)
        assert turn.attributes["hermes.turn.image_count"] == 2
        assert turn.attributes["hermes.turn.auxiliary.api_call_count"] == 2

    def test_failed_description_stays_in_a_turn_that_succeeds(self, inmemory_otel_setup, gateway):
        exporter, _ = inmemory_otel_setup
        _describe(error="503 unavailable", error_type="ServiceUnavailable")
        _turn()
        assert len(_traces(exporter)) == 1
        (turn,) = _named(exporter, SN.TURN)
        assert turn.attributes["hermes.turn.final_status"] == "completed"
        assert turn.attributes["hermes.turn.auxiliary.error_count"] == 1

    def test_the_next_turn_is_its_own_trace(self, inmemory_otel_setup, gateway):
        exporter, _ = inmemory_otel_setup
        _describe()
        _turn()
        _describe("v2", [JPG])
        _turn(start=False, first=False)
        first, second = _named(exporter, SN.TURN)
        assert first.context.trace_id != second.context.trace_id
        assert [t.attributes["hermes.turn.number"] for t in (first, second)] == [1, 2]
        assert [t.attributes["hermes.turn.image_count"] for t in (first, second)] == [1, 1]

    def test_the_call_does_not_take_the_previous_turns_number(self, inmemory_otel_setup, gateway):
        exporter, _ = inmemory_otel_setup
        _turn()
        exporter.clear()
        _describe()
        _turn(first=False, start=False)
        spans = exporter.get_finished_spans()
        call = span_by_name(spans, SN.chat(VISION))
        assert "hermes.turn.number" not in call.attributes
        assert span_by_name(spans, SN.TURN).attributes["hermes.turn.number"] == 2

    def test_two_chats_at_once_do_not_mix(self, inmemory_otel_setup, gateway):
        exporter, _ = inmemory_otel_setup
        _describe("a")
        gateway["HERMES_SESSION_ID"] = "other"
        _describe("b")
        _turn("other")
        _turn(SID)
        by_session = {}
        for span in _named(exporter, SN.TURN) + _named(exporter, SN.chat(VISION)):
            by_session.setdefault(span.attributes["session.id"], set()).add(span.context.trace_id)
        assert {k: len(v) for k, v in by_session.items()} == {SID: 1, "other": 1}

    def test_cli_call_joins_the_turn_that_follows(self, inmemory_otel_setup, cli):
        exporter, _ = inmemory_otel_setup
        # Inherited from the session that launched this process: not this one's.
        cli["HERMES_SESSION_ID"] = "launcher"
        _describe()
        _turn()
        assert len(_traces(exporter)) == 1
        vision = span_by_name(exporter.get_finished_spans(), SN.chat(VISION))
        assert "session.id" not in vision.attributes
        (turn,) = _named(exporter, SN.TURN)
        assert turn.attributes["session.id"] == SID
        assert turn.attributes["hermes.turn.auxiliary.input_tokens"] == 700
        assert turn.attributes["hermes.turn.image_count"] == 1
        for span in exporter.get_finished_spans():
            assert early_turn.PENDING not in map(str, span.attributes.values())

    def test_cli_later_turn_knows_its_session(self, inmemory_otel_setup, cli):
        exporter, _ = inmemory_otel_setup
        _turn()
        exporter.clear()
        cli["HERMES_SESSION_ID"] = SID
        _describe()
        _turn(start=False, first=False)
        assert len(_traces(exporter)) == 1
        assert (
            span_by_name(exporter.get_finished_spans(), SN.chat(VISION)).attributes["session.id"]
            == SID
        )


class TestNoTurn:
    def test_unknown_session_in_a_gateway_stays_apart(self, inmemory_otel_setup, gateway):
        exporter, _ = inmemory_otel_setup
        gateway.clear()
        _describe()
        _turn()
        assert len(_traces(exporter)) == 2

    def test_a_cli_whose_turns_run_in_a_gateway_opens_none(
        self, inmemory_otel_setup, cli, monkeypatch
    ):
        exporter, _ = inmemory_otel_setup
        monkeypatch.setattr(early_turn, "_turn_runs_elsewhere", lambda: True)
        _describe()
        assert not _named(exporter, SN.TURN)
        assert span_by_name(exporter.get_finished_spans(), SN.chat(VISION))

    @pytest.mark.parametrize("newer", [True, False])
    def test_the_install_says_where_cli_turns_run(self, monkeypatch, tmp_path, newer):
        package = tmp_path / "hermes_cli"
        package.mkdir()
        (package / "__init__.py").touch()
        if newer:
            (package / "gateway_agent.py").touch()
        for name in [m for m in sys.modules if m.split(".")[0] == "hermes_cli"]:
            monkeypatch.delitem(sys.modules, name)
        monkeypatch.syspath_prepend(str(tmp_path))
        assert early_turn._turn_runs_elsewhere() is newer
        sys.modules.pop("hermes_cli", None)

    def test_other_tasks_open_no_turn(self, inmemory_otel_setup, gateway):
        exporter, _ = inmemory_otel_setup
        _describe(task="kanban_decomposer")
        assert not _named(exporter, SN.TURN)
        assert span_by_name(exporter.get_finished_spans(), SN.SESSION)

    def test_a_turn_that_never_came_does_not_take_a_later_one(
        self, inmemory_otel_setup, gateway, monkeypatch
    ):
        exporter, _ = inmemory_otel_setup
        _describe()
        monkeypatch.setattr(early_turn, "MAX_GAP_S", -1.0)
        _turn()
        early, turn = _named(exporter, SN.TURN)
        assert early.context.trace_id != turn.context.trace_id
        assert early.attributes["hermes.turn.exit_reason"] == "turn_not_started"
        assert "hermes.turn.image_count" not in turn.attributes


class TestMarks:
    def test_image_sent_to_the_main_model(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        _turn(messages=_ask(PNG, JPG))
        assert (
            span_by_name(exporter.get_finished_spans(), SN.chat("chat-model")).attributes[
                "hermes.request.image_count"
            ]
            == 2
        )
        (turn,) = _named(exporter, SN.TURN)
        assert turn.attributes["hermes.turn.image_count"] == 2

    def test_history_images_are_on_the_request_not_the_turn(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        history = _ask(PNG) + [
            {"role": "assistant", "content": "a chart"},
            {"role": "user", "content": "thanks"},
        ]
        _turn(messages=history)
        chat = span_by_name(exporter.get_finished_spans(), SN.chat("chat-model"))
        assert chat.attributes["hermes.request.image_count"] == 1
        (turn,) = _named(exporter, SN.TURN)
        assert "hermes.turn.image_count" not in turn.attributes

    def test_text_requests_say_nothing(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        _turn()
        for span in exporter.get_finished_spans():
            assert "hermes.request.image_count" not in span.attributes
            assert "hermes.turn.image_count" not in span.attributes


def test_a_call_learned_of_at_its_end_keeps_its_length(inmemory_otel_setup):
    """Hermes skips a hook that is still running for another call, so the second
    of two images opened at once can arrive with its end only."""
    exporter, _ = inmemory_otel_setup
    on_session_start(session_id=SID, model="chat-model", platform="cli")
    on_post_auxiliary_call(
        session_id=SID, aux_task="vision", api_request_id="v9", model=VISION, api_duration=2.5
    )
    vision = span_by_name(exporter.get_finished_spans(), SN.chat(VISION))
    assert (vision.end_time - vision.start_time) / 1e9 == pytest.approx(2.5, abs=0.2)
