"""Replay unfinished/reentrant requests and multi-context turn boundaries."""

import contextvars

from hermes_otel.hooks import (
    on_api_request_error,
    on_post_api_request,
    on_post_llm_call,
    on_pre_api_request,
    on_pre_llm_call,
    on_session_end,
    on_session_start,
)


def start_request(request_id):
    on_pre_api_request(
        task_id="shared-task",
        session_id="s",
        platform="cli",
        model="test-model",
        provider="test",
        base_url="",
        api_mode="chat",
        api_call_count=1,
        message_count=1,
        tool_count=0,
        approx_input_tokens=1,
        request_char_count=1,
        max_tokens=10,
        api_request_id=request_id,
    )


def finish_request(request_id):
    on_post_api_request(
        task_id="shared-task",
        session_id="s",
        platform="cli",
        model="test-model",
        provider="test",
        base_url="",
        api_mode="chat",
        api_call_count=1,
        api_duration=0.01,
        finish_reason="stop",
        message_count=1,
        response_model="test-model",
        usage={},
        assistant_content_chars=1,
        assistant_tool_call_count=0,
        api_request_id=request_id,
    )


def start_turn(first):
    on_pre_llm_call(
        session_id="s",
        user_message="synthetic test",
        conversation_history=[],
        is_first_turn=first,
        model="test-model",
        platform="cli",
    )


def finish_turn():
    on_post_llm_call(
        session_id="s",
        user_message="synthetic test",
        assistant_response="test reply",
        conversation_history=[],
        model="test-model",
        platform="cli",
    )
    on_session_end(
        session_id="s",
        completed=True,
        interrupted=False,
        model="test-model",
        platform="cli",
    )


def assert_complete_trees(spans):
    by_id = {span.context.span_id: span for span in spans}
    for span in spans:
        if span.parent is None:
            continue
        assert span.parent.span_id in by_id, f"missing parent of {span.name}"
        parent = by_id[span.parent.span_id]
        assert span.start_time <= parent.end_time, f"ended parent of {span.name}"


def test_unfinished_request_is_exported_and_next_turn_has_fresh_trace(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    start_context, end_context = contextvars.Context(), contextvars.Context()
    start_context.run(on_session_start, session_id="s", model="test-model", platform="cli")
    start_context.run(start_turn, True)
    start_context.run(start_request, "unfinished-request")
    # Hermes retries or re-enters before the old request's terminal hook arrives.
    start_context.run(start_request, "finished-request")
    end_context.run(finish_request, "finished-request")
    end_context.run(finish_turn)
    start_context.run(start_turn, False)
    start_context.run(start_request, "next-turn-request")
    end_context.run(finish_request, "next-turn-request")
    end_context.run(finish_turn)
    spans = exporter.get_finished_spans()
    assert len([s for s in spans if s.name == "api.test-model"]) == 3
    agents = [s for s in spans if s.name == "agent"]
    assert len(agents) == 2
    assert all(s.parent is None for s in agents)
    assert len({s.context.trace_id for s in agents}) == 2
    assert_complete_trees(spans)


def test_requests_complete_out_of_order_without_losing_parent(inmemory_otel_setup):
    exporter, plugin = inmemory_otel_setup
    on_session_start(session_id="s", model="test-model", platform="cli")
    start_turn(True)
    start_request("first-request")
    start_request("second-request")
    finish_request("first-request")
    third = plugin.start_span("tool.synthetic", "tool:synthetic", session_id="s")
    plugin.end_span("tool:synthetic")
    finish_request("second-request")
    finish_turn()
    spans = exporter.get_finished_spans()
    apis = [s for s in spans if s.name == "api.test-model"]
    assert len(apis) == 2
    tool = next(s for s in spans if s.name == "tool.synthetic")
    second = max(apis, key=lambda s: s.start_time)
    assert tool.parent.span_id == second.context.span_id
    assert_complete_trees(spans)


def test_retry_ends_the_superseded_attempt(inmemory_otel_setup):
    """A retried request is a new physical attempt: the first one's span must be
    closed (and exported) when the retry starts, not left on the parent stack."""
    exporter, _ = inmemory_otel_setup
    on_session_start(session_id="s", model="test-model", platform="cli")
    start_turn(True)
    start_request("attempt-1")
    start_request("attempt-2")
    finish_request("attempt-2")
    finish_turn()
    spans = exporter.get_finished_spans()
    apis = sorted((s for s in spans if s.name == "api.test-model"), key=lambda s: s.start_time)
    assert len(apis) == 2, "the superseded attempt was never exported"
    assert apis[0].status.status_code.name == "ERROR"
    assert apis[0].attributes.get("hermes.api.superseded") is True
    assert apis[1].attributes.get("hermes.api.superseded") is not True
    assert_complete_trees(spans)


def test_turn_started_while_the_previous_turn_runs_gets_its_own_trace(inmemory_otel_setup):
    """A second message can start a turn while the first is still in flight; the
    new turn must be a root of its own trace instead of nesting in the old one."""
    exporter, plugin = inmemory_otel_setup
    on_session_start(session_id="s", model="test-model", platform="cli")
    start_turn(True)
    start_request("turn-one-request")
    on_session_start(session_id="s", model="test-model", platform="cli")
    start_turn(False)
    start_request("turn-two-request")
    finish_request("turn-two-request")
    finish_request("turn-one-request")
    finish_turn()
    spans = exporter.get_finished_spans()
    agents = [s for s in spans if s.name == "agent"]
    assert len(agents) == 2
    assert all(s.parent is None for s in agents), "a turn root inherited another turn's span"
    assert len({s.context.trace_id for s in agents}) == 2
    assert_complete_trees(spans)


def test_replayed_gateway_trace_keeps_one_root_per_turn(inmemory_otel_setup):
    """Structural replay of the live pa-hermes trace tr-95e7319e1 (2026-11-30 00:53 local).

    Turn 6 ran its tool loop, its first API request was retried, and turn 8
    started while turn 6 was still in flight. Live, that produced one trace with
    turns 6 and 8, ten spans parented to an attempt that was never exported, and
    a blank turn. The same sequence must now give one root per turn, both
    attempts exported, and no missing parent.
    """
    exporter, _ = inmemory_otel_setup
    on_session_start(session_id="s", model="test-model", platform="cli")
    start_turn(True)
    # turn 6: first attempt is retried before it finishes
    start_request("turn6-attempt-1")
    start_request("turn6-attempt-2")
    finish_request("turn6-attempt-2")
    # tool loop continues while the turn is still running
    start_request("turn6-attempt-3")
    finish_request("turn6-attempt-3")
    # the next user message starts turn 8 while turn 6 is still in flight
    on_session_start(session_id="s", model="test-model", platform="cli")
    start_turn(False)
    start_request("turn8-attempt-1")
    finish_request("turn8-attempt-1")
    # both turns come to an end, turn 6 last
    start_request("turn6-attempt-4")
    finish_request("turn6-attempt-4")
    finish_turn()
    finish_turn()
    spans = exporter.get_finished_spans()
    agents = [s for s in spans if s.name == "agent"]
    assert len(agents) == 2
    assert all(s.parent is None for s in agents), "a turn root inherited another turn's span"
    assert len({s.context.trace_id for s in agents}) == 2, "two turns share one trace"
    apis = sorted((s for s in spans if s.name == "api.test-model"), key=lambda s: s.start_time)
    assert len(apis) == 5, "an attempt was dropped"
    assert [s.attributes.get("hermes.api.superseded") is True for s in apis] == [
        True,
        False,
        False,
        False,
        False,
    ]
    assert_complete_trees(spans)


def test_request_error_closes_matching_request_not_sibling(inmemory_otel_setup):
    exporter, plugin = inmemory_otel_setup
    on_session_start(session_id="s", model="test-model", platform="cli")
    start_turn(True)
    start_request("failed-request")
    start_request("successful-request")
    on_api_request_error(
        task_id="shared-task",
        api_request_id="failed-request",
        session_id="s",
        model="test-model",
        provider="test",
        error={"type": "TimeoutError", "message": "test"},
    )
    finish_request("successful-request")
    finish_turn()
    spans = exporter.get_finished_spans()
    apis = sorted((s for s in spans if s.name == "api.test-model"), key=lambda s: s.start_time)
    assert len(apis) == 2
    assert apis[0].status.status_code.name == "ERROR"
    assert apis[1].status.status_code.name == "OK"
    assert_complete_trees(spans)
