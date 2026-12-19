"""Integration tests for the orphan-turn sweep (TTL-based cleanup).

Tests inject backdated start times via the public
``plugin.register_turn(session_id, started_at=...)`` seam rather than
writing to the tracker's turn registry directly — so the tests stay
robust to internal-state refactors.
"""

import time

from _helpers import span_by_name as _span_by_name

from hermes_otel.hooks import (
    on_api_request_error,
    on_pre_api_request,
    on_session_start,
)
from hermes_otel.plugin_config import HermesOtelConfig


class TestOrphanSweep:
    def test_session_finalized_with_timed_out_status(self, inmemory_otel_setup):
        """A session older than root_span_ttl_ms gets finalized as timed_out."""
        exporter, plugin = inmemory_otel_setup
        # The smallest TTL the config accepts (#487: 0 is out of range), so
        # any age past a millisecond expires.
        plugin.config = HermesOtelConfig(root_span_ttl_ms=1)

        on_session_start(session_id="s_dead", model="gpt-4", platform="cli")
        # Don't call on_session_end — simulate a dropped end hook.
        time.sleep(0.005)

        # Now fire an unrelated pre_* hook on a different session — this is
        # what the PRD expects to trigger the sweep.
        on_session_start(session_id="s_live", model="gpt-4", platform="cli")

        spans = exporter.get_finished_spans()
        # The dead session must be finalized (exported).
        timed_out_spans = [
            s for s in spans if s.attributes.get("hermes.turn.final_status") == "timed_out"
        ]
        assert len(timed_out_spans) == 1
        # Must be status OK, not ERROR, so error dashboards aren't polluted.
        from opentelemetry.trace import StatusCode

        assert timed_out_spans[0].status.status_code == StatusCode.OK
        # A root Hermes never closed has no turn_exit_reason to report — the
        # sweep names the reason itself, so timed-out turns are analyzable.
        assert timed_out_spans[0].attributes.get("hermes.turn.exit_reason") == "turn_timeout"

    def test_swept_turn_whose_api_failed_closes_failed_without_timeout_reason(
        self, inmemory_otel_setup
    ):
        """A turn whose last API attempt failed is failed, not timed_out — and
        keeps the existing attribute set (no turn_timeout on a failed root)."""
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=1)

        on_session_start(session_id="s_fail", model="gpt-4", platform="cli")
        on_pre_api_request(
            task_id="t1",
            session_id="s_fail",
            platform="cli",
            model="gpt-4",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            message_count=5,
            tool_count=0,
            approx_input_tokens=500,
            request_char_count=2000,
            max_tokens=0,
        )
        on_api_request_error(
            task_id="t1",
            session_id="s_fail",
            platform="cli",
            model="gpt-4",
            provider="openai",
            api_duration=0.5,
            status_code=500,
            retry_count=5,
            max_retries=5,
            retryable=False,
            reason="server error",
            error={"type": "APIError", "message": "boom"},
        )
        time.sleep(0.005)
        # An unrelated hook triggers the sweep.
        on_session_start(session_id="s_live", model="gpt-4", platform="cli")

        spans = exporter.get_finished_spans()
        failed = [s for s in spans if s.attributes.get("hermes.turn.final_status") == "failed"]
        assert len(failed) == 1
        # The failed root keeps its existing attribute set: the sweep adds
        # the timeout reason only to roots that closed as timed_out.
        assert "hermes.turn.exit_reason" not in failed[0].attributes

    def test_sweep_finalizes_sub_spans_for_same_session(self, inmemory_otel_setup):
        """A session with active llm/api/tool sub-spans all get finalized."""
        exporter, plugin = inmemory_otel_setup
        # Use a realistic TTL + back-date the registry entry so we don't
        # accidentally finalize the session we just started.
        plugin.config = HermesOtelConfig(root_span_ttl_ms=1_000)

        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        on_pre_api_request(
            task_id="t1",
            session_id="s1",
            platform="cli",
            model="gpt-4",
            provider="openai",
            base_url="",
            api_mode="chat",
            api_call_count=1,
            message_count=5,
            tool_count=0,
            approx_input_tokens=500,
            request_char_count=2000,
            max_tokens=0,
        )

        # Back-date the turn — simulate 10s passed without a post hook.
        plugin.register_turn("s1", started_at=time.perf_counter() - 10.0)

        # Trigger the sweep directly (bypasses needing an unrelated hook).
        plugin.sweep_expired_turns()

        spans = exporter.get_finished_spans()
        names = [s.name for s in spans]
        # Both the agent (session) span and the orphaned api span must have
        # been finalized by the sweep.
        assert "hermes.turn" in names and "invoke_agent hermes.session" in names
        assert "chat gpt-4" in names
        # And the turn span carries the timed_out status.
        agent = _span_by_name(spans, "hermes.turn")
        assert agent.attributes.get("hermes.turn.final_status") == "timed_out"

    def test_sweep_does_not_expire_young_sessions(self, inmemory_otel_setup):
        """With a large TTL, the sweep is a no-op."""
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=3_600_000)

        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        on_session_start(session_id="s2", model="gpt-4", platform="cli")

        # Two session-starts of different sessions should NOT finalize each other.
        spans = exporter.get_finished_spans()
        assert len(spans) == 0

    def test_normal_end_path_unregisters(self, inmemory_otel_setup):
        """on_session_end removes the TTL entry so it can't be swept later."""
        from hermes_otel.hooks import on_session_end

        _, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(root_span_ttl_ms=1)

        on_session_start(session_id="s1", model="gpt-4", platform="cli")
        on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )

        # A subsequent sweep is a no-op — the entry was unregistered.
        assert plugin.sweep_expired_turns() == []


class TestSweepSessionIsolation:
    def test_one_expired_one_alive(self, inmemory_otel_setup):
        """Only the expired session is finalized; the live one keeps running."""
        exporter, plugin = inmemory_otel_setup

        # Start a session with a huge TTL, then shrink the TTL artificially
        # to finalize only the old one.
        plugin.config = HermesOtelConfig(root_span_ttl_ms=3_600_000)
        on_session_start(session_id="old", model="gpt-4", platform="cli")

        # Now swap in a tiny TTL and back-date the "old" turn via the
        # public register_turn seam so only it is past the threshold.
        plugin.config = HermesOtelConfig(root_span_ttl_ms=100)
        plugin.register_turn("old", started_at=time.perf_counter() - 10.0)

        # Start a new session — its pre_* hook will trigger the sweep.
        on_session_start(session_id="new", model="gpt-4", platform="cli")

        # Only "old" gets finalized; "new" stays registered and alive.
        # We verify via the exported spans, not by inspecting internal state.
        spans = exporter.get_finished_spans()
        timed_out = [
            s for s in spans if s.attributes.get("hermes.turn.final_status") == "timed_out"
        ]
        assert len(timed_out) == 1
        # "new" session never finalizes → sweep_expired_turns returns [].
        assert plugin.sweep_expired_turns() == []
