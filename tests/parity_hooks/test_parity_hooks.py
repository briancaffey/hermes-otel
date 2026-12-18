"""The 2.0 span tree scored against NeMo Relay (#728-#734, #732), without a model.

The parity scenarios are replayed through the real hook functions
(``parity_hooks/scenarios.py``), the spans the plugin exported are loaded with
``parity.model.from_sdk_spans`` and every tree / kind / tool / attribute /
auxiliary / sub-agent check of ``parity/checks.py`` must pass against Relay's
half of the committed 2026-12-13 recording.
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path

import pytest
from parity_hooks.scenarios import run_all

from hermes_otel import span_names as SN
from parity import checks
from parity.model import from_sdk_spans, load_fixture

REPO = Path(__file__).resolve().parents[2]
FIXTURE = REPO / "parity" / "fixtures" / "2026-12-13"
BROKEN = ("approval-deny", "approval-once", "compaction")

REQUIRED = (
    "tree.names_match",
    "tree.depth_match",
    "tree.span_count_per_turn",
    "tree.tools_under_turn",
    "kind.client_on_provider_calls",
    "kind.openinference_kinds_match",
    "status.never_unset",
    "tool.name_match",
    "tool.parent_is_turn",
    "tool.error_marked",
    "tool.parallel_siblings",
    "attrs.call_role_values",
    "attrs.execution_surface_values",
    "attrs.provider_present",
    "attrs.session_agent_name",
    "attrs.tool_definitions",
    "attrs.max_tokens",
    "attrs.ttfc_on_span",
    "aux.no_orphan_traces",
    "aux.call_role_set",
    "subagent.child_session_span",
    "subagent.model_calls_complete",
    "subagent.tokens_ge_relay",
)


@pytest.fixture(scope="module")
def relay():
    _ours, relay = load_fixture(FIXTURE)
    return relay.without(BROKEN)


@pytest.fixture
def ours(inmemory_otel_setup):
    exporter, _plugin = inmemory_otel_setup
    tags = run_all(exporter)
    return from_sdk_spans(exporter.get_finished_spans(), scenario=lambda s: tags.get(s.trace_id))


@pytest.mark.parametrize("check_id", REQUIRED)
def test_check_passes_against_relay(ours, relay, check_id):
    result = checks.run_check(check_id, ours, relay)
    assert result.status == checks.PASS, (result.reason, result.observed)


def _tree(ours, scenario):
    spans = [s for s in ours.spans if s.scenario == scenario]
    tree = checks.Tree(spans)
    return spans, tree


def _render(spans, tree):
    roots = [s for s in spans if not s.parent_id or tree.parent(s) is None]
    lines = []

    def walk(span, depth):
        lines.append("  " * depth + checks.norm(span.name))
        for child in tree.children.get(span.span_id, []):
            walk(child, depth + 1)

    for root in roots:
        walk(root, 0)
    return lines


def test_single_tool_tree(ours):
    spans, tree = _tree(ours, "single-tool")
    assert _render(spans, tree) == [
        "invoke_agent hermes.session",
        "  hermes.turn",
        "    hermes.logical_llm_call",
        "      chat <model>",
        "    execute_tool <tool>",
        "    hermes.logical_llm_call",
        "      chat <model>",
    ]
    assert {s.status for s in spans} == {"OK"}
    kinds = {checks.role(s): s.kind for s in spans}
    assert kinds == {
        "session": "INTERNAL",
        "turn": "INTERNAL",
        "logical": "INTERNAL",
        "provider": "CLIENT",
        "tool": "INTERNAL",
    }


def test_bad_model_is_one_logical_call_with_three_attempts(ours):
    spans, tree = _tree(ours, "bad-model")
    logical = [s for s in spans if s.name == SN.LOGICAL_LLM_CALL]
    assert len(logical) == 1
    attempts = tree.children[logical[0].span_id]
    assert len(attempts) == 3 and {a.status for a in attempts} == {"ERROR"}
    assert logical[0].status == "ERROR"
    assert {s.status for s in spans if checks.role(s) in ("turn", "session")} == {"ERROR"}


def test_subagent_tree(ours):
    spans, tree = _tree(ours, "subagent-two")
    children = [s for s in spans if s.name == SN.SESSION and s.parent_id]
    assert len(children) == 2
    for child in children:
        assert tree.parent(child).name == SN.TURN
        assert child.attr("hermes.execution_surface") == "subagent"
        assert child.attr("hermes.subagent.role") == "leaf"
        assert child.attr("hermes.subagent.status") == "completed"
        names = Counter(checks.norm(d.name) for d in tree.descendants(child))
        assert names["hermes.turn"] == 1 and names["chat <model>"] == 2


def test_subagent_with_two_turns_gets_two_session_spans(ours):
    spans, _tree_ = _tree(ours, "subagent-one")
    children = [s for s in spans if s.name == SN.SESSION and s.parent_id]
    assert len(children) == 2
    # The delegation's outcome lands on the last one, the start attributes on both.
    assert [c.attr("hermes.subagent.status") for c in children].count("completed") == 1
    assert all(c.attr("hermes.subagent.child_session_id") == "s-sub1-child" for c in children)


def test_auxiliary_calls(ours):
    spans, tree = _tree(ours, "gateway-two-turns")
    aux = [s for s in spans if s.attr("hermes.call_role") == "auxiliary:title_generation"]
    logical = [s for s in aux if s.name == SN.LOGICAL_LLM_CALL]
    assert len(logical) == 1 and tree.parent(logical[0]).name == SN.TURN
    spans, tree = _tree(ours, "aux-no-turn")
    roots = [s for s in spans if not s.parent_id]
    assert roots and all(r.name == SN.SESSION for r in roots)
    assert len([r for r in roots if r.attr("hermes.auxiliary.task")]) == 2


def test_surfaces_and_triggers(ours):
    surfaces = {
        s.scenario: s.attr("hermes.execution_surface")
        for s in ours.spans
        if s.name == SN.TURN and not s.attr("hermes.session.is_subagent")
    }
    assert surfaces["gateway-two-turns"] == "api_server"
    assert surfaces["cron-job"] == "cron"
    assert surfaces["plain-chat"] == "cli"


def test_chat_keys_superset_but_cost(ours, relay):
    """Every Relay ``chat`` key of the recording is on our provider calls, except
    the cost pair (priced by Hermes's ``agent.usage_pricing``, absent without
    Hermes) and the documented hook gaps (#732)."""
    result = checks.run_check("attrs.chat_keys_superset", ours, relay)
    assert set(result.observed["missing"]) <= {"gen_ai.usage.cost", "gen_ai.usage.cost_status"}
    assert set(result.observed["hook_gaps"]) == {"gen_ai.response.id"}


def test_provider_call_attributes_from_what_hermes_sends(ours):
    """max_tokens from the request body (Hermes passes max_tokens=None), tool
    names in Relay's shape, time to first chunk in seconds (#732)."""
    import json

    chat = next(
        s for s in ours.spans if s.scenario == "plain-chat" and checks.role(s) == "provider"
    )
    assert chat.attr("gen_ai.request.max_tokens") == 16384
    tools = json.loads(chat.attr("gen_ai.tool.definitions"))
    assert tools[0] == {"type": "function", "name": "delegate_task"}
    assert chat.attr("gen_ai.response.time_to_first_chunk") == pytest.approx(0.25)
    assert chat.attr("hermes.api.ttfc_ms") == pytest.approx(250.0)
    assert chat.attr("gen_ai.response.id") is None


@pytest.fixture
def ours_with_metrics(inmemory_otel_with_metrics):
    exporter, reader, _plugin = inmemory_otel_with_metrics
    tags = run_all(exporter)
    return from_sdk_spans(
        exporter.get_finished_spans(),
        scenario=lambda s: tags.get(s.trace_id),
        metrics_data=reader.get_metrics_data(),
    )


def test_relay_metrics_are_a_subset_of_ours(ours_with_metrics, relay):
    result = checks.run_check("metrics.relay_set_is_subset", ours_with_metrics, relay)
    assert result.status == checks.PASS, (result.reason, result.observed)


def test_ttfc_metric_has_relays_labels(ours_with_metrics, relay):
    """The fixture kept no metric labels; Relay's live export of 2026-12-13
    labelled the histogram with these four keys (#737)."""
    from dataclasses import replace

    from parity.model import Metric

    labels = frozenset(
        {
            "gen_ai.operation.name",
            "gen_ai.provider.name",
            "gen_ai.request.model",
            "gen_ai.response.model",
        }
    )
    relay = replace(
        relay, metrics={checks.TTFC_METRIC: Metric(name=checks.TTFC_METRIC, label_keys=labels)}
    )
    result = checks.run_check("metrics.ttfc_labels_match", ours_with_metrics, relay)
    assert result.status == checks.PASS, (result.reason, result.observed)


@pytest.mark.parametrize("check_id", ["redaction.api_key_absent", "redaction.password_absent"])
def test_secrets_in_the_prompt_are_redacted_on_export(inmemory_otel_setup, relay, check_id):
    """What the exporters receive (the pipeline's redact_span) carries neither
    made-up credential of ``secret-in-prompt``; the raw spans carried both (#738)."""
    from hermes_otel.pipeline import redact_span

    exporter, _plugin = inmemory_otel_setup
    tags = run_all(exporter, only=["secret-in-prompt"])
    raw = exporter.get_finished_spans()
    tag = lambda s: tags.get(s.trace_id)  # noqa: E731
    before = from_sdk_spans(raw, scenario=tag)
    assert checks.run_check(check_id, before, relay).status == checks.FAIL
    after = from_sdk_spans([redact_span(s) for s in raw], scenario=tag)
    result = checks.run_check(check_id, after, relay)
    assert result.status == checks.PASS, (result.reason, result.observed)


# ── logs (#736) ─────────────────────────────────────────────────────────


def _sdk_log(rec):
    """An SDK log record as parity's LogRecord."""
    from parity.model import LogRecord

    r = rec.log_record
    return LogRecord(
        name=r.event_name or None,
        logger=getattr(rec, "instrumentation_scope", None) and rec.instrumentation_scope.name,
        trace_id=format(r.trace_id, "032x") if r.trace_id else None,
        span_id=format(r.span_id, "016x") if r.span_id else None,
        severity=r.severity_text,
        body=r.body,
        attributes=dict(r.attributes or {}),
    )


@pytest.fixture
def ours_with_logs(inmemory_otel_setup, monkeypatch):
    """The scenarios with logs.capture, logs.events and logs.events.stream_chunks on."""
    from unittest.mock import patch

    from helpers.otel_logs import InMemoryLogExporter
    from opentelemetry.sdk._logs.export import SimpleLogRecordProcessor
    from opentelemetry.sdk.resources import Resource

    from hermes_otel import log_handler as lh
    from hermes_otel import redaction
    from hermes_otel.plugin_config import HermesOtelConfig
    from hermes_otel.testing import attach_logs

    monkeypatch.setattr(redaction, "_hermes_resolved", True)
    monkeypatch.setattr(redaction, "_hermes_redactor", None)
    exporter, plugin = inmemory_otel_setup
    plugin.config = HermesOtelConfig(
        capture_logs=True, log_events=True, log_events_stream_chunks=True
    )
    logs = InMemoryLogExporter()
    with patch.object(
        lh, "build_log_processors", return_value=[(SimpleLogRecordProcessor(logs), object())]
    ):
        attach_logs(plugin, [], resource=Resource.create({"service.name": "t"}))
    try:
        tags = run_all(exporter)
        records = [_sdk_log(r) for r in logs.get_finished_logs()]
    finally:
        lh.uninstall_handler(None)
    meta = {
        "variants": {"logs.events.enabled": True, "logs.events.stream_chunks": True},
        "logs_sampled": False,
    }
    return from_sdk_spans(
        exporter.get_finished_spans(),
        scenario=lambda s: tags.get(s.trace_id),
        logs=records,
        meta=meta,
    )


@pytest.mark.parametrize(
    "check_id",
    [
        "logs.events_bool_accepted",
        "logs.mark_names_match",
        "logs.trace_correlated",
        "logs.chunk_records[opt-in]",
    ],
)
def test_logs_checks_pass_against_relay(ours_with_logs, check_id):
    _ours, relay = load_fixture(FIXTURE)  # every Relay mark, the broken scenarios' too
    result = checks.run_check(check_id, ours_with_logs, relay)
    assert result.status == checks.PASS, (result.reason, result.observed)


def test_the_first_line_of_a_session_is_in_its_trace(ours_with_logs):
    """Hermes logs a turn's first line before the first hook; it carries the
    ids reserved for the session span that follows (#736)."""
    lines = [r for r in ours_with_logs.logs if str(r.body).startswith("conversation turn")]
    assert lines and all(r.trace_id for r in lines)
    traces = {s.trace_id for s in ours_with_logs.spans}
    assert {r.trace_id for r in lines} <= traces


# ── trace scope (#735) ──────────────────────────────────────────────────


@pytest.mark.parametrize(
    "scope, check_id",
    [
        ("session", "scope.gateway_two_turns_one_trace[session]"),
        ("turn", "scope.turn_default_unchanged"),
    ],
)
def test_trace_scope_checks(inmemory_otel_setup, relay, scope, check_id):
    from hermes_otel.plugin_config import HermesOtelConfig

    exporter, plugin = inmemory_otel_setup
    plugin.config = HermesOtelConfig(trace_scope=scope)
    tags = run_all(exporter, only=["gateway-two-turns"])
    ours = from_sdk_spans(
        exporter.get_finished_spans(),
        scenario=lambda s: tags.get(s.trace_id),
        meta={"variants": {"trace_scope": scope}},
    )
    result = checks.run_check(check_id, ours, relay)
    assert result.status == checks.PASS, (result.reason, result.observed)
