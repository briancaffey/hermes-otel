"""Guards and small paths of :class:`hermes_otel.span_tracker.SpanTracker`:
falsy session ids, a span whose context cannot be read, ``discard`` and a
delegation record whose span is already gone."""

from __future__ import annotations

from hermes_otel import span_tracker as st


class _Broken:
    def get_span_context(self):
        raise RuntimeError("no context")


def test_a_span_whose_context_raises_has_none():
    assert st._context_of(_Broken()) is None
    assert st._context_of(None) is None


def test_falsy_session_ids_are_no_ops():
    t = st.SpanTracker()
    t.end_delegation(None)
    t.register_turn("")
    t.touch_session(None)
    t.remember_context("", object())
    assert t.correlation_span(None) is None
    assert t.get_subagent(None) is None
    assert t.pop_subagent(None) is None
    assert t.pop_swept(None) is None
    assert t.turn_started_at(None) is None
    assert t.get_session_root(None) is None


def test_discard_forgets_without_ending():
    t = st.SpanTracker()
    span = object()
    t.start_span("k", span)
    assert t.discard("k") is span
    assert t.discard("k") is None


def test_swept_turns_are_returned_once():
    t = st.SpanTracker()
    t.mark_swept("s", "m", "cli")
    assert t.pop_swept("s") == ("m", "cli")
    assert t.pop_swept("s") is None


def test_a_delegation_chain_that_loops_on_itself_stops():
    t = st.SpanTracker()
    t.register_turn("child")
    t._subagent_registry["child"] = {"parent_session_id": "child"}
    t.touch_session("child")
    assert t.turn_started_at("child") is not None
