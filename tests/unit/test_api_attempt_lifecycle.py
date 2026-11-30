"""Bookkeeping behind a retried API attempt, and the ``as_root`` turn.

Hermes fires ``pre_api_request`` once per physical attempt but the terminal
hook once, so the attempt a retry replaces must be remembered at pre-time and
closed by the retry's terminal hook. A turn that starts while the previous turn
of the session is still in flight must instead be created as a trace root.

These tests pin that bookkeeping, including the exact span the closing hook
ends and the log line that says which pair was closed.
"""

from unittest.mock import MagicMock

from hermes_otel import testing
from hermes_otel.hooks import llm as llm_hooks
from hermes_otel.hooks.llm import _close_superseded_attempt
from hermes_otel.tracer import SpanTracker


class TestRememberApiSpan:
    def test_an_incomplete_attempt_is_not_remembered(self):
        tracker = SpanTracker()
        assert tracker.remember_api_span("task", None) is None
        assert tracker.remember_api_span(None, "api:a") is None
        assert tracker._api_task_keys == {}
        assert tracker._api_superseded == {}

    def test_a_retry_supersedes_the_previous_attempt(self):
        tracker = SpanTracker()
        assert tracker.remember_api_span("task", "api:1") is None
        assert tracker.remember_api_span("task", "api:2") == "api:1"
        # handed to the retry's terminal hook exactly once
        assert tracker.take_superseded("api:2") == "api:1"
        assert tracker.take_superseded("api:2") is None

    def test_remembering_the_same_attempt_twice_supersedes_nothing(self):
        tracker = SpanTracker()
        tracker.remember_api_span("task", "api:1")
        assert tracker.remember_api_span("task", "api:1") is None
        assert tracker.take_superseded("api:1") is None


class TestForgetApiSpan:
    def test_forget_drops_only_the_task_that_owned_that_key(self):
        tracker = SpanTracker()
        tracker.remember_api_span("a", "api:1")
        tracker.remember_api_span("b", "api:2")
        tracker.forget_api_span("api:1")
        assert tracker._api_task_keys == {"b": "api:2"}

    def test_forget_drops_the_superseded_entry_of_that_key(self):
        tracker = SpanTracker()
        tracker.remember_api_span("task", "api:1")
        tracker.remember_api_span("task", "api:2")  # superseded[api:2] = api:1
        tracker.forget_api_span("api:2")
        assert tracker._api_superseded == {}

    def test_ending_a_span_forgets_the_task_that_owned_it(self):
        tracker = SpanTracker()
        tracker.start_span("api:1", MagicMock())
        tracker.remember_api_span("task", "api:1")
        tracker.end_span("api:1")
        assert tracker._api_task_keys == {}


class TestCloseSupersededAttempt:
    def test_ends_the_older_attempt_as_a_superseded_error(self):
        tracker = SpanTracker()
        tracer = MagicMock()
        tracer.spans = tracker
        tracker.remember_api_span("task", "api:1")
        tracker.remember_api_span("task", "api:2")

        _close_superseded_attempt(tracer, "api:2")

        args, kwargs = tracer.end_span.call_args
        assert args == ("api:1",)
        assert kwargs["status"] == "error"
        assert kwargs["attributes"] == {"hermes.api.superseded": True}
        assert kwargs["error_message"] == "superseded by a retry of the same request"
        # the superseded entry was consumed
        assert tracker.take_superseded("api:2") is None

    def test_without_a_superseded_attempt_it_ends_nothing(self):
        tracer = MagicMock()
        tracer.spans = SpanTracker()
        _close_superseded_attempt(tracer, "api:1")
        tracer.end_span.assert_not_called()

    def test_logs_which_attempt_closed_which(self, monkeypatch):
        tracker = SpanTracker()
        tracer = MagicMock()
        tracer.spans = tracker
        tracker.remember_api_span("task", "api:1")
        tracker.remember_api_span("task", "api:2")
        lines = []
        monkeypatch.setattr(llm_hooks, "debug_log", lines.append)

        _close_superseded_attempt(tracer, "api:2")

        assert any("api:1" in line and "api:2" in line for line in lines)


def test_as_root_starts_a_new_trace_despite_a_live_parent():
    pipe = testing.build_inmemory_plugin()
    try:
        plugin = pipe.plugin
        parent = plugin.start_span("agent", "session:s1", kind="agent", session_id="s1")
        plugin.spans.push_parent(parent, session_id="s1")

        root = plugin.start_span(
            "agent", "session:s1:turn2", kind="agent", session_id="s1", as_root=True
        )

        assert root.parent is None, "as_root joined the live parent's trace"
    finally:
        pipe.shutdown()
