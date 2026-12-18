"""An ERROR span says why (#760, #761)."""

from __future__ import annotations

import pytest

from hermes_otel.hooks import (
    on_api_request_error,
    on_post_tool_call,
    on_pre_api_request,
    on_pre_tool_call,
    on_session_end,
    on_session_start,
)
from hermes_otel.hooks.tools import _error_text
from hermes_otel.pipeline import _serialize_span

SID = "20261215_223140_repro"


@pytest.mark.parametrize(
    "result, expected",
    [
        ({"error": "boom"}, "boom"),
        ({"error": None, "message": "not allowed"}, "not allowed"),
        ({"output": "--- a\n+++ b\n-x\n+y\n", "exit_code": 1, "error": None}, "exit 1: +y"),
        (
            {"output": "[Command timed out after 180s]", "exit_code": 124, "error": None},
            "exit 124: [Command timed out after 180s]",
        ),
        ({"output": "", "exit_code": 2, "error": None}, "exit 2"),
        ({"output": "\n\n", "returncode": 2}, "exit 2"),
        ({"output": "fine", "exit_code": 0, "error": None}, ""),
        ({"output": "x", "exit_code": True}, ""),
        ({"error": {"code": 7}}, '{"code": 7}'),
        ({}, ""),
    ],
)
def test_error_text(result, expected):
    assert _error_text(result) == expected


def _terminal(exporter, result):
    on_session_start(session_id=SID, model="gpt-4", platform="cli")
    args = {"command": "diff -u a b"}
    on_pre_tool_call(tool_name="terminal", args=args, task_id="tc1", session_id=SID)
    on_post_tool_call(
        tool_name="terminal",
        args=args,
        result=result,
        task_id="tc1",
        session_id=SID,
        status="error",
    )
    on_session_end(session_id=SID, completed=True, interrupted=False, model="gpt-4", platform="cli")
    return [s for s in exporter.get_finished_spans() if s.name == "execute_tool terminal"][0]


def test_a_nonzero_exit_with_a_null_error_has_a_message(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    span = _terminal(exporter, '{"output": "--- a\\n+++ b\\n", "exit_code": 1, "error": null}')
    assert span.status.status_code.name == "ERROR"
    assert span.attributes["error.message"] == "exit 1: +++ b"
    assert span.status.description == "exit 1: +++ b"


def test_an_error_with_nothing_to_say_stays_without_a_message(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    span = _terminal(exporter, "{}")
    assert span.status.status_code.name == "ERROR"
    assert "error.message" not in span.attributes


def test_a_failed_provider_call_carries_its_text_on_the_span(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    on_session_start(session_id=SID, model="gpt-4", platform="cli")
    on_pre_api_request(task_id="t1", session_id=SID, model="gpt-4", provider="openai")
    on_api_request_error(
        task_id="t1",
        session_id=SID,
        model="gpt-4",
        provider="openai",
        error={"type": "RateLimitError", "message": "429: slow down"},
        status_code=429,
        retryable=True,
    )
    on_session_end(
        session_id=SID, completed=False, interrupted=False, model="gpt-4", platform="cli"
    )
    span = [s for s in exporter.get_finished_spans() if s.name == "chat gpt-4"][0]
    assert span.status.status_code.name == "ERROR"
    assert span.attributes["error.message"] == "429: slow down"
    assert _serialize_span(span)["attributes"]["error.message"] == "429: slow down"
