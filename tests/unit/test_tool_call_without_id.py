"""Tool calls Hermes reports with no ``tool_call_id`` (#759).

Hermes can send the session id as ``task_id``, the same for every call, so
two calls in flight at once must not share one span.
"""

from __future__ import annotations

from hermes_otel.hooks import (
    on_post_tool_call,
    on_pre_tool_call,
    on_session_end,
    on_session_start,
    on_transform_terminal_output,
)

SID = "local-3833d7e4aae57429e956fec568e57f07e35e01f4bc8d30cd4093c0f3f654104f"


def _turn(exporter, calls, finish_order=None, tool="patch", **extra):
    on_session_start(session_id=SID, model="gpt-4", platform="cli")
    for target in calls:
        on_pre_tool_call(tool_name=tool, args={"path": target}, task_id=SID, session_id=SID)
    for target in finish_order or calls:
        on_post_tool_call(
            tool_name=tool,
            args={"path": target},
            result='{"success": true, "path": "%s"}' % target,
            task_id=SID,
            session_id=SID,
            status="success",
            **extra,
        )
    on_session_end(session_id=SID, completed=True, interrupted=False, model="gpt-4", platform="cli")
    return [s for s in exporter.get_finished_spans() if s.name == f"execute_tool {tool}"]


def test_parallel_calls_each_keep_their_span_and_status(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    spans = _turn(exporter, ["a.rs", "b.rs"])
    assert len(spans) == 2
    assert [s.status.status_code.name for s in spans] == ["OK", "OK"]
    assert all("hermes.span.ended_by" not in s.attributes for s in spans)
    assert all(s.attributes["hermes.tool.outcome"] == "completed" for s in spans)


def test_a_call_ends_the_span_that_its_arguments_started(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    spans = _turn(exporter, ["a.rs", "b.rs", "c.rs"], finish_order=["c.rs", "a.rs", "b.rs"])
    assert len(spans) == 3
    for span in spans:
        assert span.attributes["hermes.tool.target"] in span.attributes["output.value"]


def test_identical_calls_pair_oldest_first(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    spans = _turn(exporter, ["a.rs", "a.rs"])
    assert [s.status.status_code.name for s in spans] == ["OK", "OK"]


def test_nothing_is_left_pending_after_the_calls_end(inmemory_otel_setup):
    exporter, plugin = inmemory_otel_setup
    _turn(exporter, ["a.rs", "b.rs"])
    assert not plugin.spans.pending_tool_calls


def test_a_call_with_no_pre_hook_still_gets_one_span(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    on_session_start(session_id=SID, model="gpt-4", platform="cli")
    on_post_tool_call(
        tool_name="patch",
        args={"path": "a.rs"},
        result='{"error": "refused"}',
        task_id=SID,
        session_id=SID,
        status="error",
    )
    on_session_end(session_id=SID, completed=True, interrupted=False, model="gpt-4", platform="cli")
    spans = [s for s in exporter.get_finished_spans() if s.name == "execute_tool patch"]
    assert len(spans) == 1
    assert spans[0].status.status_code.name == "ERROR"


def test_terminal_output_size_reaches_the_call_without_an_id(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    on_session_start(session_id=SID, model="gpt-4", platform="cli")
    args = {"command": "seq 1 5"}
    on_pre_tool_call(tool_name="terminal", args=args, task_id=SID, session_id=SID)
    on_transform_terminal_output(
        command="seq 1 5", output="1\n2\n3\n4\n5\n", returncode=0, task_id=SID, session_id=SID
    )
    on_post_tool_call(
        tool_name="terminal",
        args=args,
        result='{"output": "1\\n2\\n3\\n4\\n5", "exit_code": 0, "error": null}',
        task_id=SID,
        session_id=SID,
        status="success",
    )
    on_session_end(session_id=SID, completed=True, interrupted=False, model="gpt-4", platform="cli")
    span = [s for s in exporter.get_finished_spans() if s.name == "execute_tool terminal"][0]
    assert span.attributes.get("hermes.terminal.returncode") == 0


def test_a_tool_call_id_is_still_the_key(inmemory_otel_setup):
    exporter, plugin = inmemory_otel_setup
    on_session_start(session_id=SID, model="gpt-4", platform="cli")
    on_pre_tool_call(tool_name="patch", args={}, task_id=SID, session_id=SID, tool_call_id="call-1")
    assert plugin.spans.get_span("patch:call-1") is not None
    assert not plugin.spans.pending_tool_calls


def test_the_session_id_is_not_reported_as_a_call_id(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    spans = _turn(exporter, ["a.rs"])
    assert "gen_ai.tool.call.id" not in spans[0].attributes


def test_a_task_id_of_its_own_is_still_the_call_id(inmemory_otel_setup):
    exporter, _ = inmemory_otel_setup
    on_session_start(session_id=SID, model="gpt-4", platform="cli")
    on_pre_tool_call(tool_name="patch", args={}, task_id="task-7", session_id=SID)
    on_post_tool_call(
        tool_name="patch", args={}, result="{}", task_id="task-7", session_id=SID, status="success"
    )
    on_session_end(session_id=SID, completed=True, interrupted=False, model="gpt-4", platform="cli")
    span = [s for s in exporter.get_finished_spans() if s.name == "execute_tool patch"][0]
    assert span.attributes["gen_ai.tool.call.id"] == "task-7"


def test_a_call_swept_before_it_ended_does_not_take_the_next_one(inmemory_otel_setup):
    exporter, plugin = inmemory_otel_setup
    on_session_start(session_id=SID, model="gpt-4", platform="cli")
    on_pre_tool_call(tool_name="patch", args={"path": "a.rs"}, task_id=SID, session_id=SID)
    on_session_end(session_id=SID, completed=True, interrupted=False, model="gpt-4", platform="cli")
    spans = _turn(exporter, ["a.rs"])
    assert [s.status.status_code.name for s in spans][-1] == "OK"
    assert spans[-1].attributes["hermes.tool.outcome"] == "completed"
    assert not plugin.spans.pending_tool_calls
