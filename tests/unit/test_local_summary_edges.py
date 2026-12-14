"""Edge cases of :mod:`hermes_otel.local_summary`: empty traces, a session
span without a turn, message shapes and the per-child roll-up."""

from __future__ import annotations

from hermes_otel import local_summary as ls
from hermes_otel import span_names as SN


def _s(sid, name, parent=None, start=0, **attrs):
    return {
        "span_id": sid,
        "name": name,
        "parent_span_id": parent,
        "start_time_unix_nano": start,
        "attributes": attrs,
    }


def test_an_empty_trace_has_no_root_and_no_turns():
    assert ls.root_of([]) == (None, True)
    assert ls.top_level_turns([]) == []


def test_a_session_without_a_turn_is_its_own_card():
    root = _s("r", SN.SESSION)
    assert ls.card_of([root], root) is root


def test_text_that_only_looks_like_json_stays_text():
    assert ls._maybe_json("{not json") == "{not json"
    assert ls._message_text("plain string") is None


def test_parts_may_be_bare_strings():
    msg = {"role": "user", "parts": ["hello", {"type": "text", "content": "world"}]}
    assert ls._message_text(msg) == "hello world"


def test_answer_from_llm_output_content():
    assert ls.call_answer({"llm.output.content": "done"}) == "done"
    assert ls.call_answer({"llm.output.content": "  "}) is None


def _sub(sid, child, tokens=None):
    attrs = {
        "hermes.span_kind": "subagent",
        "hermes.subagent.parent_session_id": "parent",
        "hermes.subagent.child_session_id": child,
    }
    if tokens is not None:
        attrs["hermes.subagent.usage.total_tokens"] = tokens
    return _s(sid, SN.SESSION, "turn", **attrs)


def test_a_child_with_several_session_spans_counts_once_with_its_rollup():
    first, last = _sub("a", "kid"), _sub("b", "kid", tokens=10)
    no_rollup = _sub("c", "kid")
    assert ls.top_level_subagents([first, last, no_rollup]) == [last]


def test_parts_that_carry_no_text_are_skipped():
    msg = {"parts": [{"type": "image"}, {"type": "text", "content": 3}, "ok"]}
    assert ls._message_text(msg) == "ok"


def test_prompt_skips_empty_user_messages_and_non_numbered_keys():
    attrs = {
        "llm.input_messages.0.message.role": "user",
        "llm.input_messages.0.message.content": "first",
        "llm.input_messages.1.message.role": "assistant",
        "llm.input_messages.1.message.content": "reply",
        "llm.input_messages.2.message.role": "user",
        "llm.input_messages.2.message.content": "",
        "llm.input_messages.count": 3,
    }
    assert ls.call_prompt(attrs) == "first"


def test_a_tool_call_list_is_not_shown_as_the_answer():
    """A turn that ended on a tool call records the call list as its output;
    the row shows no answer rather than that JSON."""
    calls = '[{"id": "call-1", "name": "read_file", "arguments": "{\\"path\\": \\"a.csv\\"}"}]'
    root = _s("r", SN.SESSION)
    turn = _s("t", SN.TURN, "r", 1, **{"input.value": "Read a.csv", "output.value": calls})
    row = ls.summarize_trace([root, turn])
    assert row["input"] == "Read a.csv" and row["output"] is None
    assert ls.looks_like_tool_calls(calls) and ls.looks_like_tool_calls(calls[:30])
    assert not ls.looks_like_tool_calls("[1, 2] are the numbers") and not ls.looks_like_tool_calls(
        "The answer is 4"
    )
