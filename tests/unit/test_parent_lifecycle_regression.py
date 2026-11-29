"""Parent selection must survive copied contexts and independently completed hooks."""

import contextvars
from unittest.mock import MagicMock

import pytest

from hermes_otel.hooks.llm import _api_span_key
from hermes_otel.span_tracker import SpanTracker


def test_known_session_never_inherits_another_sessions_context_parent():
    tracker = SpanTracker()
    parent = MagicMock()
    tracker.push_parent(parent, session_id="other-session")
    assert tracker.get_current_parent("new-session") is None


def test_cross_context_turn_end_does_not_reuse_ended_parent():
    tracker = SpanTracker()
    root = MagicMock()
    first_context = contextvars.Context()
    end_context = contextvars.Context()
    first_context.run(tracker.push_parent, root, session_id="session")
    end_context.run(tracker.pop_parent, session_id="session")
    assert first_context.run(tracker.get_current_parent, "session") is None


def test_copied_context_push_does_not_mutate_original_stack():
    tracker = SpanTracker()
    root, child = MagicMock(), MagicMock()
    original = contextvars.Context()
    original.run(tracker.push_parent, root)
    copied = original.copy()
    copied.run(tracker.push_parent, child)
    assert original.run(tracker.get_current_parent) is root
    assert copied.run(tracker.get_current_parent) is child


def test_ending_swept_child_restores_active_session_parent():
    tracker = SpanTracker()
    root, child = MagicMock(), MagicMock()
    tracker.start_span("session:s", root)
    tracker.push_parent(root, session_id="s")
    tracker.start_span("api:request", child)
    tracker.push_parent(child, session_id="s")
    contextvars.Context().run(tracker.end_span, "api:request")
    assert tracker.get_current_parent("s") is root
    child.end.assert_called_once()
    root.end.assert_not_called()


def test_out_of_order_parent_pop_does_not_remove_other_request():
    tracker = SpanTracker()
    root, first, second = MagicMock(), MagicMock(), MagicMock()
    for span in (root, first, second):
        tracker.push_parent(span, session_id="s")
    tracker.pop_parent(session_id="s", span=first)
    assert tracker.get_current_parent("s") is second
    tracker.pop_parent(session_id="s", span=second)
    assert tracker.get_current_parent("s") is root


@pytest.mark.parametrize("session_id", [None, "s"])
def test_specific_pop_preserves_other_context_parents(session_id):
    tracker = SpanTracker()
    first, second = MagicMock(), MagicMock()
    tracker.push_parent(first, session_id=session_id)
    tracker.push_parent(second, session_id=session_id)
    if session_id:
        # Simulate a terminal callback that already balanced the shared stack.
        contextvars.Context().run(tracker.pop_parent, session_id=session_id)
        contextvars.Context().run(tracker.pop_parent, session_id=session_id)
    tracker.pop_parent(session_id=session_id, span=first)
    assert tracker.get_current_parent() is second


def test_specific_pop_prunes_context_stack_without_a_session_stack():
    """A terminal hook pops its own span even when the session's stack was
    already balanced by a sibling callback on another thread; leaving the span
    on this context's stack would let the next session inherit it."""
    tracker = SpanTracker()
    root = MagicMock()
    tracker.push_parent(root)
    tracker.pop_parent(session_id="other-session", span=root)
    assert tracker.get_current_parent() is None


def test_end_span_removes_root_without_erasing_other_local_parent():
    tracker = SpanTracker()
    root, other = MagicMock(), MagicMock()
    tracker.start_span("session:s", root)
    tracker.push_parent(root, session_id="s")
    tracker.push_parent(other)
    tracker.end_span("session:s")
    assert tracker.get_current_parent() is other
    assert tracker.get_current_parent("s") is None
    assert tracker.get_session_root("s") is None
    root.end.assert_called_once()
    other.end.assert_not_called()


@pytest.mark.parametrize(
    ("task_id", "payload", "expected"),
    [
        ("task", {"api_request_id": "request"}, "api:request"),
        ("task", {}, "api:task"),
        (None, {"api_request_id": "request"}, "api:request"),
        (None, {}, None),
        ("task", {"api_request_id": ""}, "api:task"),
    ],
)
def test_request_key_prefers_request_identity_and_preserves_legacy_fallback(
    task_id, payload, expected
):
    assert _api_span_key(task_id, payload) == expected
