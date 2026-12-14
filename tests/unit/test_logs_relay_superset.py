"""The logs superset of NeMo Relay (#736): ``logs.events: true`` as a boolean,
Relay's mark names for the occurrences Hermes reports (``skill.load``,
``compaction.attempt``, opt-in ``llm.chunk``), and trace ids on every
session-attributed record, including lines logged before the session's first
span and after its last turn."""

from __future__ import annotations

import logging
from unittest.mock import patch

import pytest

import hermes_otel
from hermes_otel import hooks
from hermes_otel import log_events as EV
from hermes_otel import log_handler as lh
from hermes_otel.plugin_config import HermesOtelConfig, normalize_yaml_data, resolve_fields
from hermes_otel.testing import attach_logs


@pytest.fixture()
def logs(inmemory_otel_setup, monkeypatch):
    """A live plugin exporting logs and events to memory; returns (plugin, spans, build)."""
    from helpers.otel_logs import InMemoryLogExporter
    from opentelemetry.sdk._logs.export import SimpleLogRecordProcessor
    from opentelemetry.sdk.resources import Resource

    from hermes_otel import redaction

    monkeypatch.setattr(redaction, "_hermes_resolved", True)
    monkeypatch.setattr(redaction, "_hermes_redactor", None)
    span_exporter, plugin = inmemory_otel_setup

    def build(**fields):
        fields.setdefault("log_events", True)
        plugin.config = HermesOtelConfig(**fields)
        log_exporter = InMemoryLogExporter()
        with patch.object(
            lh,
            "build_log_processors",
            return_value=[(SimpleLogRecordProcessor(log_exporter), object())],
        ):
            attach_logs(plugin, [], resource=Resource.create({"service.name": "t"}))
        return log_exporter

    try:
        yield plugin, span_exporter, build
    finally:
        lh.uninstall_handler(None)


def _named(exporter, name):
    return [r.log_record for r in exporter.get_finished_logs() if r.log_record.event_name == name]


def _start_turn(session_id="s"):
    hooks.on_session_start(session_id=session_id, model="m", platform="cli")
    hooks.on_pre_llm_call(
        session_id=session_id,
        user_message="hi",
        conversation_history=[],
        is_first_turn=True,
        model="m",
        platform="cli",
    )


def _end_turn(session_id="s"):
    hooks.on_session_end(
        session_id=session_id, model="m", platform="cli", completed=True, interrupted=False
    )


def _config(data):
    return resolve_fields(normalize_yaml_data(data, notice=False), warn=True)[0]


class TestEventsBoolean:
    def test_true_is_enabled(self):
        assert _config({"logs": {"events": True}}).log_events is True

    def test_false_is_disabled(self):
        assert _config({"logs": {"events": False}}).log_events is False

    def test_mapping_still_works(self):
        cfg = _config({"logs": {"events": {"enabled": True, "stream_chunks": True}}})
        assert cfg.log_events is True and cfg.log_events_stream_chunks is True

    def test_stream_chunks_is_off_by_default(self):
        assert _config({"logs": {"events": True}}).log_events_stream_chunks is False

    def test_a_string_is_still_refused(self, caplog):
        with caplog.at_level(logging.WARNING, logger="hermes_otel"):
            cfg = _config({"logs": {"events": "yes"}})
        assert cfg.log_events is False
        assert "must be a mapping" in caplog.text

    def test_per_backend_boolean(self):
        from hermes_otel.backend_config import _coerce_backend_log_overrides

        assert _coerce_backend_log_overrides({"events": False}, 0) == {"events": {"enabled": False}}


class TestSkillLoad:
    def test_a_loaded_skill_emits_skill_load_on_the_tool_span(self, logs):
        plugin, spans, build = logs
        exporter = build()
        _start_turn()
        args = {"name": "cmp-inventory-report"}
        hooks.on_pre_tool_call(tool_name="skill_view", args=args, task_id="t", session_id="s")
        hooks.on_post_tool_call(
            tool_name="skill_view",
            args=args,
            result='{"success": true, "content": "..."}',
            task_id="t",
            session_id="s",
        )
        (rec,) = _named(exporter, "skill.load")
        assert rec.attributes["hermes.skill.name"] == "cmp-inventory-report"
        assert rec.attributes["hermes.skill.source"] == "skill_view"
        assert rec.attributes["gen_ai.tool.name"] == "skill_view"
        (tool,) = [s for s in spans.get_finished_spans() if s.name == "execute_tool skill_view"]
        assert rec.span_id == tool.context.span_id

    def test_a_failed_load_emits_nothing(self, logs):
        plugin, spans, build = logs
        exporter = build()
        _start_turn()
        args = {"name": "missing"}
        hooks.on_pre_tool_call(tool_name="skill_view", args=args, task_id="t", session_id="s")
        hooks.on_post_tool_call(
            tool_name="skill_view",
            args=args,
            result='{"success": false, "error": "not found"}',
            task_id="t",
            session_id="s",
        )
        assert _named(exporter, "skill.load") == []


class TestCompactionAttempt:
    def test_a_committed_compaction_that_keeps_the_id(self, logs):
        plugin, spans, build = logs
        exporter = build()
        _start_turn()
        hooks.on_post_compaction(
            session_id="s",
            old_session_id="",
            kind="summarize",
            reason="pre_api",
            before_tokens=120000,
            after_tokens=30000,
            messages_removed=40,
        )
        (rec,) = _named(exporter, "compaction.attempt")
        a = rec.attributes
        assert a["hermes.compaction.outcome"] == "committed"
        assert a["hermes.compaction.kind"] == "summarize"
        assert a["hermes.compaction.before_tokens"] == 120000
        assert "hermes.session.rotated_from" not in a
        assert rec.body == "compaction summarize committed (120000 -> 30000 tokens)"
        assert rec.trace_id  # on the open turn

    def test_a_rotation_names_the_old_id_and_lands_on_the_migrated_turn(self, logs):
        plugin, spans, build = logs
        exporter = build()
        _start_turn("old")
        hooks.on_post_compaction(session_id="new", old_session_id="old", kind="summarize")
        (rec,) = _named(exporter, "compaction.attempt")
        assert rec.attributes["hermes.session.rotated_from"] == "old"
        assert rec.attributes["hermes.session_id"] == "new"
        _end_turn("new")
        (turn,) = [s for s in spans.get_finished_spans() if s.name == "hermes.turn"]
        assert rec.trace_id == turn.context.trace_id

    def test_nothing_when_events_are_off(self, logs):
        plugin, spans, build = logs
        exporter = build(log_events=False)
        _start_turn()
        hooks.on_post_compaction(session_id="s", old_session_id="", kind="summarize")
        assert _named(exporter, "compaction.attempt") == []


class TestStreamChunks:
    def _delta(self, i, **kw):
        base = dict(
            session_id="s",
            turn_id="turn-1",
            iteration=1,
            delta="tok" * (i + 1),
            kind="text",
            model="m",
            provider="openrouter",
            surface="cli",
        )
        base.update(kw)
        hooks.on_stream_delta(**base)

    def test_off_by_default(self, logs):
        plugin, spans, build = logs
        exporter = build()
        _start_turn()
        self._delta(0)
        assert _named(exporter, "llm.chunk") == []

    def test_one_event_per_delta_with_its_index_and_no_text(self, logs):
        plugin, spans, build = logs
        exporter = build(log_events_stream_chunks=True)
        _start_turn()
        for i in range(3):
            self._delta(i)
        self._delta(0, iteration=2)  # a new stream restarts the count
        recs = _named(exporter, "llm.chunk")
        assert [r.attributes["hermes.chunk.index"] for r in recs] == [0, 1, 2, 0]
        first = recs[0].attributes
        assert first["hermes.chunk.kind"] == "text"
        assert first["hermes.chunk.chars"] == 3
        assert first["hermes.turn.id"] == "turn-1" and first["hermes.api.iteration"] == 1
        assert all("tok" not in str(v) for r in recs for v in r.attributes.values())
        assert all(r.trace_id for r in recs)
        # INFO, like Relay's mark: a DEBUG record never passed the default
        # logs.level INFO floor, so the opt-in exported nothing (#754).
        assert recs[0].severity_text == "INFO"
        rules = lh.rules_from_config(HermesOtelConfig())
        assert rules.accepts_logger(EV.SCOPE_NAME, recs[0].severity_number.value)

    def test_needs_events_on(self, logs):
        plugin, spans, build = logs
        exporter = build(log_events=False, log_events_stream_chunks=True)
        _start_turn()
        self._delta(0)
        assert _named(exporter, "llm.chunk") == []


class _Ctx:
    def __init__(self):
        self.hooks = []

    def register_hook(self, name, callback):
        self.hooks.append(name)

    def register_skill(self, *a, **k):
        pass

    def on_unload(self, callback):
        pass


class TestStreamHookRegistration:
    def _register(self, monkeypatch, **fields):
        import sys

        class _T:
            is_enabled = True
            config = HermesOtelConfig(**fields)

            def init(self):
                return True

            def shutdown(self):
                pass

        monkeypatch.setattr("hermes_otel.tracer.tracer_for_home", lambda: _T())
        monkeypatch.setitem(sys.modules, "hermes_cli", None)
        monkeypatch.setitem(sys.modules, "hermes_cli.plugins", None)
        ctx = _Ctx()
        hermes_otel.register(ctx)
        return ctx.hooks

    def test_not_registered_by_default(self, monkeypatch):
        assert "on_stream_delta" not in self._register(monkeypatch)

    def test_registered_with_the_opt_in(self, monkeypatch):
        names = self._register(monkeypatch, log_events=True, log_events_stream_chunks=True)
        assert "on_stream_delta" in names


class TestTraceCorrelation:
    def test_finalize_event_and_line_carry_the_last_turns_ids(self, logs, caplog):
        plugin, spans, build = logs
        exporter = build(capture_logs=True)
        _start_turn()
        _end_turn()
        hooks.on_session_finalize(session_id="s", platform="cli", reason="cli_exit")
        (turn,) = [s for s in spans.get_finished_spans() if s.name == "hermes.turn"]
        (session,) = [s for s in spans.get_finished_spans() if s.name.startswith("invoke_agent")]
        (event,) = _named(exporter, EV.SESSION_FINALIZE)
        # The session span ends after its turn: the latest span of the session.
        assert event.trace_id == turn.context.trace_id
        assert event.span_id == session.context.span_id

    def test_a_line_before_the_first_span_joins_the_trace_that_follows(self, logs):
        plugin, spans, build = logs
        exporter = build(capture_logs=True)
        logging.getLogger("agent.turn_context").info(
            "conversation turn: session=s", extra={"session_tag": " [s]"}
        )
        _start_turn()
        _end_turn()
        (line,) = [
            r.log_record
            for r in exporter.get_finished_logs()
            if str(r.log_record.body).startswith("conversation turn")
        ]
        (session,) = [s for s in spans.get_finished_spans() if s.name.startswith("invoke_agent")]
        assert line.trace_id == session.context.trace_id
        assert line.span_id == session.context.span_id
        assert session.parent is None

    def test_concurrent_sessions_get_their_own_reserved_trace(self, logs):
        plugin, spans, build = logs
        exporter = build(capture_logs=True)
        log = logging.getLogger("agent.turn_context")
        log.info("first line of a", extra={"session_tag": " [a]"})
        log.info("first line of b", extra={"session_tag": " [b]"})
        # Both reservations are held at once; the turns then run one by one
        # (on one test thread a second open turn would nest under the first).
        _start_turn("b")
        _end_turn("b")
        _start_turn("a")
        _end_turn("a")
        roots = {
            s.attributes.get("hermes.session_id") or s.attributes.get("session.id"): s
            for s in spans.get_finished_spans()
            if s.name.startswith("invoke_agent")
        }
        lines = {
            str(r.log_record.body)[-1]: r.log_record
            for r in exporter.get_finished_logs()
            if str(r.log_record.body).startswith("first line")
        }
        assert lines["a"].trace_id == roots["a"].context.trace_id
        assert lines["b"].trace_id == roots["b"].context.trace_id
        assert lines["a"].trace_id != lines["b"].trace_id

    def test_no_reservation_under_a_launcher_parent(self, logs, monkeypatch):
        plugin, spans, build = logs
        build(capture_logs=True)
        plugin.spans.reservations = False
        assert plugin.spans.correlation_span("fresh") is None
