"""Commands, targets and error text are cut at 500 characters; a secret at the
cut is masked first, on spans, on the turn roll-ups and in the status text."""

import json

import pytest

from hermes_otel.hooks import (
    on_api_request_error,
    on_post_auxiliary_call,
    on_post_tool_call,
    on_pre_api_request,
    on_pre_auxiliary_call,
    on_pre_tool_call,
    on_session_end,
    on_session_start,
    on_subagent_start,
    on_subagent_stop,
)
from hermes_otel.redaction import redact_content

SECRET = "ghp_" + "Z" * 36
# The cut falls after 9 and after 19 characters of the secret: too few for the
# export pass, which ``_exported`` applies, to recognise what is left.
LEADS = (490, 480)


def _spans(exporter):
    return exporter.get_finished_spans()


def _exported(text):
    return redact_content(text)


def _assert_masked(text):
    assert text and "ZZZZZ" not in _exported(text), text[-60:]


@pytest.mark.parametrize("lead", LEADS)
def test_tool_command_target_error_and_turn_rollups(inmemory_otel_setup, lead):
    exporter, _ = inmemory_otel_setup
    text = "a" * lead + " " + SECRET + " end"
    on_session_start(session_id="s", model="m", platform="cli")
    for call, args in (("c1", {"command": text}), ("c2", {"path": "/" + text[1:]})):
        ids = {"task_id": "t", "session_id": "s", "tool_call_id": call}
        on_pre_tool_call(tool_name="x", args=args, **ids)
        on_post_tool_call(
            tool_name="x", args=args, result=json.dumps({"error": text}), status="error", **ids
        )
    on_session_end(session_id="s", completed=True, interrupted=False, model="m", platform="cli")

    tools = [s for s in _spans(exporter) if s.name == "execute_tool x"]
    turn = next(s for s in _spans(exporter) if s.name == "hermes.turn")
    _assert_masked(tools[0].attributes["hermes.tool.command"])
    _assert_masked(tools[1].attributes["hermes.tool.target"])
    for span in tools:
        _assert_masked(span.attributes["error.message"])
        _assert_masked(span.status.description)
    _assert_masked(turn.attributes["hermes.turn.tool_commands"])
    _assert_masked(turn.attributes["hermes.turn.tool_targets"])


@pytest.mark.parametrize("lead", LEADS)
def test_model_auxiliary_and_subagent_errors(inmemory_otel_setup, lead):
    exporter, _ = inmemory_otel_setup
    text = "a" * lead + " " + SECRET + " end"
    on_session_start(session_id="s", model="m", platform="cli")
    call = {"task_id": "t", "session_id": "s", "platform": "cli", "model": "m", "provider": "p"}
    on_pre_api_request(api_call_count=1, **call)
    on_api_request_error(
        retry_count=5, max_retries=5, retryable=False, error={"type": "E", "message": text}, **call
    )
    aux = {"aux_task": "title", "session_id": "s", "model": "m", "api_request_id": "r1"}
    on_pre_auxiliary_call(**aux)
    on_post_auxiliary_call(error=text, error_type="E", **aux)
    child = {"parent_session_id": "s", "child_session_id": "kid", "child_role": "worker"}
    on_subagent_start(child_goal="g", **child)
    on_subagent_stop(child_summary=text, child_status="error", **child)
    on_session_end(session_id="s", completed=False, interrupted=False, model="m", platform="cli")

    texts = []
    for span in _spans(exporter):
        texts.append(span.status.description or "")
        texts.extend(v for v in span.attributes.values() if isinstance(v, str))
    assert len([t for t in texts if t.startswith("aaaa")]) >= 3
    for value in texts:
        assert "ZZZZZ" not in _exported(value), value[-60:]
