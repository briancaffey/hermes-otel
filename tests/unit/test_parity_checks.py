"""The parity harness (parity/, #727): loaders, the recorded 1.35 baseline, and checks that can pass.

The baseline table below is what every check says about the committed
2026-12-13 recording (hermes-otel 1.x against NeMo Relay 0.11). Export checks
read only the fixture, so their result is fixed. The ``repo`` checks probe this
working tree (``logs.events_bool_accepted``, ``resource.service_name_configurable``,
``sink.documented_or_built``, ``harness.*``): the issue that makes one of them
pass updates its row here and in ``parity/reports/2026-12-13-baseline-1.35.0.json``.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import InMemoryMetricReader
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import SpanKind, Status, StatusCode, set_span_in_context

from parity import checks, report
from parity.model import (
    Export,
    LogRecord,
    Metric,
    canon,
    from_sdk_spans,
    load_fixture,
    load_live,
    undot,
)

REPO = Path(__file__).resolve().parents[2]
FIXTURE = REPO / "parity" / "fixtures" / "2026-12-13"
BASELINE_REPORT = REPO / "parity" / "reports" / "2026-12-13-baseline-1.35.0.json"
#: The scenarios the 2026-12-13 recording left out (its meta.json says so).
BROKEN = ("approval-deny", "approval-once", "compaction")
#: The scenarios parity/scenarios.json marks known broken today (#754 fixed all three).
KNOWN_BROKEN_NOW = ()

#: check id -> (status, the leading words of the reason)
BASELINE = {
    "tree.names_match": ("fail", "0 of 6 Relay edges present"),
    "tree.depth_match": ("fail", "depth differs in 9 of 10 scenarios"),
    "tree.span_count_per_turn": ("fail", "fewer spans per turn in 10 of 10 scenarios"),
    "tree.tools_under_turn": ("fail", "0 of 21 tool spans under hermes.turn"),
    "kind.client_on_provider_calls": ("fail", "0 of 42 provider-call spans CLIENT"),
    "kind.openinference_kinds_match": ("fail", "wrong kind on logical, turn; no session span"),
    "status.never_unset": ("pass", "0 of 107 spans UNSET"),
    "tool.name_match": ("fail", "0 of 15 Relay tool span names present"),
    "tool.parent_is_turn": ("fail", "0 of 21 tool spans have the turn as parent"),
    "tool.error_marked": ("pass", "1 of 1 tool spans ERROR in tool-error"),
    "tool.parallel_siblings": ("fail", "3 tool spans share one parent"),
    "attrs.call_role_values": ("fail", "0 of 2 Relay values seen"),
    "attrs.execution_surface_values": ("fail", "Relay's surfaces missing in 13 of 13 scenarios"),
    "attrs.provider_present": ("pass", "42 of 42 provider-call spans carry hermes.provider"),
    "attrs.session_agent_name": ("skipped", "no top-level session spans in our export"),
    "attrs.chat_keys_superset": ("fail", "2 of 19 Relay chat keys missing"),
    "attrs.tool_definitions": ("fail", "tool definitions on 0 provider calls against Relay's 34"),
    "attrs.max_tokens": ("fail", "max_tokens on 1 provider calls against Relay's 35"),
    "attrs.ttfc_on_span": ("fail", "time to first chunk on 0 provider calls against Relay's 31"),
    "aux.no_orphan_traces": ("skipped", "this export kept only traces matched to a scenario"),
    "aux.call_role_set": ("fail", "0 of 1 auxiliary calls carry their call role"),
    "tokens.per_scenario_ge_relay": ("pass", "tokens >= Relay's in all 13 scenarios (11 equal)"),
    "coverage.approval_compared": ("skipped", "no approval scenario in this export"),
    "coverage.compaction_compared": ("skipped", "no compaction scenario in this export"),
    "coverage.mcp_compared": ("skipped", "no MCP scenario in this export"),
    "subagent.child_session_span": ("fail", "0 child session spans against Relay's 4"),
    "subagent.model_calls_complete": ("pass", "7 model calls under 3 sub-agents (Relay 0)"),
    "subagent.tokens_ge_relay": ("pass", "101578 tokens (Relay 50720)"),
    "scope.gateway_two_turns_one_trace[session]": ("skipped", "needs the trace_scope: session"),
    "scope.turn_default_unchanged": ("pass", "2 turns in 2 traces"),
    "logs.chunk_records[opt-in]": ("skipped", "needs the logs.events.stream_chunks variant"),
    "logs.mark_names_match": ("fail", "0 of 1 Relay marks present"),
    "logs.events_bool_accepted": ("pass", "logs.events: true turns events on"),
    "logs.trace_correlated": ("fail", "44 of 48 session records (a sample) have a trace id"),
    "metrics.relay_set_is_subset": ("fail", "1 of 1 Relay metrics missing"),
    "metrics.ttfc_labels_match": ("skipped", "this export does not record metric labels"),
    "redaction.api_key_absent": ("pass", "the test API key appears 0 times"),
    "redaction.password_absent": ("fail", "the test password appears 14 time(s)"),
    # Probed on the working tree (the fixture records no service_name variant):
    # 2.0 passes where the committed 1.35 baseline failed (#739).
    "resource.service_name_configurable": (
        "pass",
        "service_name and HERMES_OTEL_SERVICE_NAME both set service.name",
    ),
    # Probed on the working tree: guides/nemo-relay.md documents the Collector's
    # file exporter since #740, where the committed 1.35 baseline failed.
    "sink.documented_or_built": ("pass", "the Collector's file exporter is documented"),
    "harness.baseline_recorded": ("pass", "2026-12-13-baseline-1.35.0.json covers all"),
    "harness.fixture_mode": ("pass", "fixture 2026-12-14-2.0 loads (248 and 205 spans)"),
    # Milestone B (#742-#749): the plugin's readers (adapters, live summary,
    # otel.py) run on the fixture's data, so these follow the working tree.
    # The fixture's hermes-otel side is the 1.x tree, which 2.0 does not read.
    "ui.relay_trace_tokens_nonzero": ("pass", "26 of 26 Relay rows"),
    "ui.relay_trace_model_present": ("pass", "26 of 26 Relay rows"),
    "ui.relay_prompt_preview": ("pass", "26 of 26 Relay rows"),
    "cli.stats_counts_relay_turns": ("pass", "turns 16 · sessions 15 · tokens 255630"),
    "ui.relay_span_kinds_classified": ("pass", "229 of 229 Relay spans classified"),
    "ui.relay_io_panes_filled": ("pass", "97 of 97 call and tool spans have both panes"),
    "live.tokens_match_chat_spans": ("skipped", "our export is the 1.x tree"),
    "live.turn_cards_match_backend": ("skipped", "our export is the 1.x tree"),
    "ui.relay_sessions_listed": ("pass", "15 sessions from 15 rows"),
    "ui.metrics_scoped_to_service": ("pass", "the Relay source sums only nemo-relay's points"),
    "ui.relay_log_rows_have_text": ("pass", "7 of 7 rows have text"),
    "ui.logs_stream_default": ("pass", "stream_name: nemorelay reads logs from nemorelay"),
    "tools.otel_py_tree_renders": ("pass", "28 of 28 trees show call tokens and the total"),
    "tools.dashboard_verify_pass": ("pass", "no 1.x span-name literals in 2 harness files"),
    "ui.compat_table_all_pass": ("pass", "all 11 rows that ran pass"),
}

#: Checks the fixture cannot decide, so they probe the working tree: their status
#: follows the code, not the committed 1.35 baseline report.
FROM_THE_TREE = (
    {
        "resource.service_name_configurable",
        "logs.events_bool_accepted",
        "sink.documented_or_built",
    }
    | {cid for cid in BASELINE if cid.split(".", 1)[0] in ("ui", "cli", "live", "tools")}
    | {
        # The docs checks read the tree too. Their baseline rows were scored on the
        # hermes-otel-v1.35.0 tree (see the report's first line), so they differ
        # from today's tree by design.
        cid
        for cid in checks.REGISTRY
        if cid.startswith("docs.")
    }
)

#: Every check id named in the "Parity checks for this issue" lists of #727 to #749.
ISSUE_CHECK_IDS = {
    727: {"harness.baseline_recorded", "harness.fixture_mode"},
    728: {
        "tree.names_match",
        "tree.depth_match",
        "tree.span_count_per_turn",
        "tree.tools_under_turn",
        "attrs.session_agent_name",
    },
    729: {"kind.client_on_provider_calls", "kind.openinference_kinds_match", "status.never_unset"},
    730: {"tool.name_match", "tool.parent_is_turn", "tool.error_marked", "tool.parallel_siblings"},
    731: {"attrs.call_role_values", "attrs.execution_surface_values", "attrs.provider_present"},
    732: {"attrs.chat_keys_superset", "attrs.tool_definitions", "attrs.max_tokens", "attrs.ttfc_on_span"},
    733: {"aux.no_orphan_traces", "aux.call_role_set"},
    734: {"subagent.child_session_span", "subagent.model_calls_complete", "subagent.tokens_ge_relay"},
    735: {"scope.gateway_two_turns_one_trace[session]", "scope.turn_default_unchanged"},
    736: {"logs.chunk_records[opt-in]", "logs.mark_names_match", "logs.events_bool_accepted", "logs.trace_correlated"},
    737: {"metrics.relay_set_is_subset", "metrics.ttfc_labels_match"},
    738: {"redaction.api_key_absent", "redaction.password_absent"},
    739: {"resource.service_name_configurable"},
    740: {"sink.documented_or_built"},
    742: {"ui.relay_trace_tokens_nonzero", "ui.relay_trace_model_present", "ui.relay_prompt_preview", "cli.stats_counts_relay_turns"},
    743: {"ui.relay_span_kinds_classified", "ui.relay_io_panes_filled"},
    744: {"live.tokens_match_chat_spans", "live.turn_cards_match_backend"},
    745: {"ui.relay_sessions_listed"},
    746: {"ui.metrics_scoped_to_service"},
    747: {"ui.relay_log_rows_have_text", "ui.logs_stream_default"},
    748: {"tools.otel_py_tree_renders", "tools.dashboard_verify_pass"},
    749: {"ui.compat_table_all_pass"},
    750: {"docs.parity_page_matches_report"},
    751: {"docs.migration_names_complete"},
    752: {"docs.no_v1_names_outside_migration", "docs.site_builds"},
    754: {
        "tokens.per_scenario_ge_relay",
        "coverage.approval_compared",
        "coverage.compaction_compared",
        "coverage.mcp_compared",
    },
}  # fmt: skip


@pytest.fixture(scope="module", autouse=True)
def _no_site_build():
    """``docs.site_builds`` runs ``npm run build`` when ``website/node_modules``
    is installed. Here it always reports what a checkout without it reports,
    so these tests take the same time and give the same counts either way.
    ``tests/unit/test_docs_checks.py`` covers the check itself."""
    patch = pytest.MonkeyPatch()
    patch.setattr(
        checks, "website_build", lambda repo: checks.skipped("not built in the unit tests")
    )
    yield
    patch.undo()


@pytest.fixture(scope="module")
def fixture_exports():
    return load_fixture(FIXTURE)


@pytest.fixture(scope="module")
def baseline(fixture_exports):
    ours, relay = fixture_exports
    return {r.id: r for r in checks.run_all(ours, relay, exclude_scenarios=BROKEN)}


# ── the registry ────────────────────────────────────────────────────────


def test_every_issue_check_id_is_registered_with_its_issue():
    for issue, ids in ISSUE_CHECK_IDS.items():
        for cid in ids:
            assert cid in checks.REGISTRY, cid
            assert checks.REGISTRY[cid].issue == issue, cid
    assert set(checks.REGISTRY) == set().union(*ISSUE_CHECK_IDS.values())


def test_known_broken_scenarios_come_from_scenarios_json():
    broken = report.known_broken()
    assert set(broken) == set(KNOWN_BROKEN_NOW)
    assert all(reason for reason in broken.values())
    assert set(load_fixture(FIXTURE)[0].meta["known_broken"]) == set(BROKEN)
    data = json.loads((REPO / "parity" / "scenarios.json").read_text(encoding="utf-8"))
    assert len(data["scenarios"]) == 30
    ids = {s["id"] for s in data["scenarios"]}
    assert {"mcp-tool", "kanban"} <= ids
    assert set(data["quick"]) <= ids and len(data["quick"]) == 8


# ── the recorded baseline ───────────────────────────────────────────────


@pytest.mark.parametrize("check_id", sorted(BASELINE))
def test_baseline_on_the_fixture(baseline, check_id):
    status, reason = BASELINE[check_id]
    got = baseline[check_id]
    assert (got.status, got.reason[: len(reason)]) == (status, reason), got.reason


def test_baseline_observed_numbers(baseline):
    assert baseline["kind.client_on_provider_calls"].observed["client"] == 0
    assert baseline["kind.client_on_provider_calls"].observed["relay_client"] == 35
    assert baseline["attrs.chat_keys_superset"].observed["missing"] == [
        "gen_ai.response.time_to_first_chunk",
        "gen_ai.tool.definitions",
    ]
    # No Hermes hook carries a response id: reported, not counted as missing (#732).
    assert list(baseline["attrs.chat_keys_superset"].observed["hook_gaps"]) == [
        "gen_ai.response.id"
    ]
    assert baseline["status.never_unset"].observed["relay_unset"] == 72
    assert baseline["tree.names_match"].observed["missing"] == [
        "chat <model> <- hermes.logical_llm_call",
        "execute_tool <tool> <- hermes.turn",
        "hermes.logical_llm_call <- hermes.turn",
        "hermes.turn <- invoke_agent hermes.session",
        "invoke_agent hermes.session <- <root>",
        "invoke_agent hermes.session <- hermes.turn",
    ]
    assert baseline["redaction.api_key_absent"].observed["relay"] > 0


def test_committed_baseline_report_matches(baseline):
    data = json.loads(BASELINE_REPORT.read_text(encoding="utf-8"))
    assert {c["id"]: c["status"] for c in data["checks"] if c["id"] not in FROM_THE_TREE} == {
        cid: r.status for cid, r in baseline.items() if cid not in FROM_THE_TREE
    }
    assert data["source"] == {"kind": "fixture", "path": "parity/fixtures/2026-12-13"}


# ── loaders ─────────────────────────────────────────────────────────────


def test_load_fixture(fixture_exports):
    ours, relay = fixture_exports
    assert (len(ours.spans), len(relay.spans)) == (115, 134)
    assert (len(ours.oi_spans), len(relay.oi_spans)) == (115, 113)
    assert ours.source == relay.source == "fixture"
    assert ours.meta["variants"]["content_capture"] == "full"
    assert ours.meta["unmatched_traces_dropped"] and ours.meta["logs_sampled"]
    assert set(ours.scenarios()) == set(relay.scenarios())
    assert len(ours.scenarios()) == 14
    chat = next(s for s in relay.spans if s.name.startswith("chat "))
    assert chat.kind == "CLIENT"
    assert "gen_ai.request.max_tokens" in chat.attributes
    assert chat.resource["service.name"] == "nemo-relay-arm"
    api = next(s for s in ours.spans if s.name.startswith("api."))
    assert api.kind == "INTERNAL" and api.status == "OK"
    assert api.attr("gen_ai.usage.input_tokens") is not None
    assert api.attr("gen_ai_usage_input_tokens") == api.attr("gen_ai.usage.input_tokens")
    assert api.oi_kind == "LLM"
    session_oi = next(s for s in relay.oi_spans if s.name == "hermes.session")
    assert session_oi.oi_kind == "AGENT"
    assert "gen_ai_client_operation_time_to_first_chunk" in relay.metrics
    assert relay.metrics["gen_ai_client_operation_time_to_first_chunk"].label_keys is None
    assert len(ours.metrics) == 28
    assert relay.log_counts["llm.chunk"] == 6064
    assert ours.meta["log_records"] == 1432


def test_load_fixture_missing_directory(tmp_path):
    with pytest.raises(FileNotFoundError):
        load_fixture(tmp_path / "nope")


def test_undot_and_canon():
    vocab = {"gen_ai_request_max_tokens": "gen_ai.request.max_tokens"}
    assert undot("gen_ai_request_max_tokens", vocab) == "gen_ai.request.max_tokens"
    assert undot("hermes_call_role", {}) == "hermes.call_role"
    assert undot("gen_ai_response_time_to_first_chunk", {}) == "gen_ai.response.time_to_first_chunk"
    assert canon("a.b_c") == "a_b_c"


def _write_live(tmp_path: Path) -> Path:
    """A live-format experiment directory built from fixture rows."""
    exp = tmp_path / "exp"
    data = exp / "data"
    data.mkdir(parents=True)
    token = "abc123"
    for arm in ("hermesotel", "nemorelay"):
        rows = json.loads((FIXTURE / f"{arm}.oo_traces.json").read_text(encoding="utf-8"))
        kept = [dict(r) for r in rows if r["_scenario"] in ("plain-chat", "single-tool")]
        for r in kept:
            r.pop("_scenario")
        # an unmatched trace (no marker): a lone model call
        lone = dict(kept[0], trace_id="f" * 32, span_id="e" * 16, reference_parent_span_id="")
        for k in [k for k in lone if "messages" in k]:
            lone.pop(k)
        kept.append(lone)
        (data / f"oo_traces_{arm}.json").write_text(json.dumps(kept), encoding="utf-8")
        px = json.loads((FIXTURE / f"{arm}.phoenix.json").read_text(encoding="utf-8"))
        px = [dict(r) for r in px if r["_scenario"] in ("plain-chat", "single-tool")]
        for r in px:
            r.pop("_scenario")
        (data / f"phoenix_{arm}.json").write_text(json.dumps(px), encoding="utf-8")
        logs = json.loads((FIXTURE / f"{arm}.logs.sample.json").read_text(encoding="utf-8"))
        (data / f"oo_logs_{arm}.json").write_text(json.dumps(logs), encoding="utf-8")
    metrics = {
        "gen_ai_client_operation_time_to_first_chunk_bucket": [
            {"__name__": "x", "value": 1, "gen_ai_request_model": "m", "service_name": "nemo"}
        ]
    }
    (data / "oo_metrics_nemorelay.json").write_text(json.dumps(metrics), encoding="utf-8")
    (data / "oo_metrics_hermesotel.json").write_text(json.dumps({}), encoding="utf-8")
    # The fixture's markers carry the 2026-12-13 token.
    blob = json.dumps(
        json.loads((FIXTURE / "nemorelay.oo_traces.json").read_text(encoding="utf-8"))
    )
    run = blob.split("CMP-plain-chat-", 1)[1][:6]
    manifest = {
        "token": token,
        "turns": [
            {"scenario": "plain-chat", "marker": f"CMP-plain-chat-{run}"},
            {"scenario": "single-tool", "marker": f"CMP-single-tool-{run}"},
        ],
    }
    (exp / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    meta = {"variants": {"trace_scope": "turn", "service_name": "hermes-otel-parity"}}
    (exp / "parity_meta.json").write_text(json.dumps(meta), encoding="utf-8")
    return exp


def test_load_live(tmp_path):
    ours, relay = load_live(_write_live(tmp_path))
    assert ours.source == "live"
    assert set(ours.scenarios()) == {"plain-chat", "single-tool"}
    assert set(relay.scenarios()) == {"plain-chat", "single-tool"}
    assert sum(1 for s in ours.spans if s.scenario is None) == 1
    assert ours.meta["unmatched_traces_dropped"] is False
    assert ours.meta["variants"]["service_name"] == "hermes-otel-parity"
    ttfc = relay.metrics["gen_ai_client_operation_time_to_first_chunk"]
    assert ttfc.label_keys == frozenset({"gen_ai_request_model"})
    assert ttfc.points == 1
    assert ours.log_counts and ours.logs
    # The lone model call is an orphan trace, now visible.
    result = checks.run_check("aux.no_orphan_traces", ours, relay)
    assert result.status == "fail" and result.observed["orphan_traces"] == 1
    # Exported service.name is hermes-agent, not the configured value.
    result = checks.run_check("resource.service_name_configurable", ours, relay)
    assert result.status == "fail" and result.observed["evidence"] == "export"


def test_load_live_needs_an_export(tmp_path):
    with pytest.raises(FileNotFoundError):
        load_live(tmp_path)


def test_load_live_includes_relay_full_projection_and_pii_probe_counts(tmp_path):
    exp = _write_live(tmp_path)
    data = exp / "data"
    rows = json.loads((FIXTURE / "nemorelay.oo_traces.json").read_text(encoding="utf-8"))
    row = dict(next(r for r in rows if r.get("_scenario") == "plain-chat"))
    row.pop("_scenario", None)
    row.update(trace_id="a" * 32, span_id="b" * 16, operation_name="hermes.session")
    row["nemo_relay_model_name"] = "test-model"
    (data / "oo_traces_nemorelay_full.json").write_text(json.dumps([row]), encoding="utf-8")
    (data / "oo_logs_nemorelay_full.json").write_text(
        json.dumps(
            [
                {
                    "event_name": "skill.load",
                    "trace_id": row["trace_id"],
                    "body": checks.API_KEY_PROBE + " " + checks.PASSWORD_PROBE,
                }
            ]
        ),
        encoding="utf-8",
    )

    ours, relay = load_live(exp)
    assert hasattr(relay, "full_spans")
    assert len(relay.full_spans) == 1
    assert relay.full_spans[0].scenario == "plain-chat"
    assert len(relay.full_logs) == 1
    measured = checks.measures(ours, relay)
    assert measured["relay"]["full_spans"] == 1
    assert measured["relay"]["full_log_records"] == 1
    relay.full_spans.clear()
    relay.full_logs.clear()
    without_full = checks.measures(ours, relay)
    assert measured["relay"]["secrets_found"] - without_full["relay"]["secrets_found"] == 2
    assert "pii_secrets_found" not in measured["relay"]


def test_from_sdk_spans_with_plugin_spans(inmemory_otel_setup):
    from hermes_otel.hooks import (
        on_post_api_request,
        on_post_llm_call,
        on_post_tool_call,
        on_pre_api_request,
        on_pre_llm_call,
        on_pre_tool_call,
        on_session_end,
        on_session_start,
    )

    exporter, _ = inmemory_otel_setup
    on_session_start(session_id="s1", model="gpt-4", platform="cli")
    on_pre_llm_call(session_id="s1", user_message="hi", conversation_history=[], is_first_turn=True, model="gpt-4", platform="cli")  # fmt: skip
    on_pre_api_request(task_id="t1", session_id="s1", platform="cli", model="gpt-4", provider="openai", base_url="", api_mode="chat", api_call_count=1, message_count=1, tool_count=1, approx_input_tokens=10, request_char_count=10, max_tokens=64)  # fmt: skip
    on_pre_tool_call(tool_name="terminal", args={}, task_id="tool1")
    on_post_tool_call(tool_name="terminal", args={}, result="ok", task_id="tool1")
    on_post_api_request(task_id="t1", session_id="s1", platform="cli", model="gpt-4", provider="openai", base_url="", api_mode="chat", api_call_count=1, api_duration=0.1, finish_reason="stop", message_count=1, response_model="gpt-4", usage={"prompt_tokens": 5, "output_tokens": 2, "total_tokens": 7}, assistant_content_chars=3, assistant_tool_call_count=1)  # fmt: skip
    on_post_llm_call(session_id="s1", user_message="hi", assistant_response="ok", conversation_history=[], model="gpt-4", platform="cli")  # fmt: skip
    on_session_end(
        session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="cli"
    )

    ours = from_sdk_spans(exporter.get_finished_spans(), scenario="single-tool")
    assert ours.source == "memory"
    # The 2.0 tree (#728): session > turn > logical call > chat, the tool under the turn.
    roles = sorted(checks.role(s) for s in ours.spans)
    assert roles == ["logical", "provider", "session", "tool", "turn"]
    assert all(s.scenario == "single-tool" for s in ours.spans)
    kinds = {checks.role(s): s.kind for s in ours.spans}
    assert kinds["provider"] == "CLIENT" and kinds["turn"] == "INTERNAL"
    tree = checks.Tree(ours.spans)
    depth = {checks.role(s): tree.depth(s) for s in ours.spans}
    assert depth == {"session": 1, "turn": 2, "logical": 3, "tool": 3, "provider": 4}
    result = checks.run_check("kind.client_on_provider_calls", ours, Export("relay", "memory"))
    assert result.status == "pass"


# ── synthetic 2.0 trees: every check can pass ───────────────────────────

MODEL = "nvidia/m"
SURFACE = {"gateway-two-turns": "api_server"}


def _chat(relay: bool, *, aux: str = "") -> tuple:
    attrs = {
        "gen_ai.operation.name": "chat",
        "gen_ai.request.model": MODEL,
        "gen_ai.provider.name": "nvidia",
        "hermes.provider": "nvidia",
        "gen_ai.request.max_tokens": 1024,
        "gen_ai.response.time_to_first_chunk": 0.2,
        "gen_ai.tool.definitions": "[]",
        "gen_ai.usage.input_tokens": 100 if relay else 120,
        "gen_ai.usage.output_tokens": 10,
        "gen_ai.usage.total_tokens": 110 if relay else 130,
        "gen_ai.input.messages": json.dumps(
            [{"role": "user", "parts": [{"type": "text", "content": "list the files"}]}]
        ),
        "gen_ai.output.messages": json.dumps(
            [{"role": "assistant", "parts": [{"type": "text", "content": "done"}]}]
        ),
        "openinference.span.kind": "LLM",
    }
    if relay:
        attrs["hermes.relay.schema_version"] = "1"
    if aux:
        attrs["hermes.auxiliary.task"] = aux
        if not relay:
            attrs["hermes.query_source"] = "auxiliary"
    return (f"chat {MODEL}", SpanKind.CLIENT, attrs, [])


def _logical(relay: bool, role: str = "primary") -> tuple:
    attrs = {"hermes.call_role": role, "openinference.span.kind": "CHAIN"}
    aux = role.split(":", 1)[1] if role.startswith("auxiliary:") else ""
    return ("hermes.logical_llm_call", SpanKind.INTERNAL, attrs, [_chat(relay, aux=aux)])


def _tool(name: str, error: bool = False) -> tuple:
    attrs = {
        "gen_ai.tool.name": name,
        "gen_ai.tool.call.arguments": "{}",
        "gen_ai.tool.call.result": "ok",
        "openinference.span.kind": "TOOL",
    }
    if error:
        attrs["_status"] = "ERROR"
    return (f"execute_tool {name}", SpanKind.INTERNAL, attrs, [])


def _approval(choice: str) -> tuple:
    """hermes-otel's approval span (Relay has none)."""
    attrs = {"hermes.approval.choice": choice, "openinference.span.kind": "CHAIN"}
    return ("hermes.approval recursive delete", SpanKind.INTERNAL, attrs, [])


def _turn(relay: bool, children: list) -> tuple:
    return ("hermes.turn", SpanKind.INTERNAL, {"openinference.span.kind": "CHAIN"}, children)


def _session(relay: bool, surface: str, turns: list) -> tuple:
    attrs = {
        "hermes.execution_surface": surface,
        "openinference.span.kind": "AGENT",
        "gen_ai.agent.name": "hermes.session" if relay else "hermes-agent",
    }
    if relay:
        attrs["gen_ai.usage.total_tokens"] = 0  # Relay's session span sums nothing (#742)
    else:
        # hermes-otel's root carries its turns' own main-loop totals.
        attrs["gen_ai.usage.total_tokens"] = 130 * sum(
            1
            for turn in turns
            for name, _k, a, _c in turn[3]
            if name == "hermes.logical_llm_call" and a["hermes.call_role"] == "primary"
        )
    return ("invoke_agent hermes.session", SpanKind.INTERNAL, attrs, turns)


def _scenarios(relay: bool, session_scope: bool = False) -> dict:
    """scenario id -> list of root span specs (one per trace)."""
    r = relay
    child = _session(r, "subagent", [_turn(r, [_logical(r)])])
    gw_turns = [
        _turn(r, [_logical(r), _logical(r, "auxiliary:title_generation")]),
        _turn(r, [_logical(r)]),
    ]
    if relay or session_scope:
        gateway = [_session(r, "api_server", gw_turns)]
    else:
        gateway = [_session(r, "api_server", [t]) for t in gw_turns]
    return {
        "single-tool": [_session(r, "cli", [_turn(r, [_logical(r), _tool("terminal"), _logical(r)])])],
        "tool-error": [_session(r, "cli", [_turn(r, [_logical(r), _tool("terminal", error=not r), _logical(r)])])],
        "parallel-tools": [_session(r, "cli", [_turn(r, [_logical(r)] + [_tool("read_file") for _ in range(3)] + [_logical(r)])])],
        "subagent-one": [_session(r, "cli", [_turn(r, [_logical(r), _tool("delegate_task"), child, _logical(r)])])],
        "secret-in-prompt": [_session(r, "cli", [_turn(r, [_logical(r)])])],
        "gateway-two-turns": gateway,
        "approval-deny": [_session(r, "api_server", [_turn(r, [_logical(r)] + ([] if r else [_approval("deny")]) + [_logical(r)])])],
        "approval-once": [_session(r, "api_server", [_turn(r, [_logical(r)] + ([] if r else [_approval("once")]) + [_tool("terminal"), _logical(r)])])],
        "compaction": [_session(r, "cli", [_turn(r, [_logical(r), _tool("terminal"), _logical(r, "auxiliary:compression"), _logical(r)])])],
        "mcp-tool": [_session(r, "cli", [_turn(r, [_logical(r), _tool("mcp__parity__parity_receipt"), _logical(r)])])],
    }  # fmt: skip


def _record(specs: dict, relay: bool, service: str) -> list:
    exporter = InMemorySpanExporter()
    provider = TracerProvider(resource=Resource.create({"service.name": service}))
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    tracer = provider.get_tracer("parity-test")

    def emit(spec, parent, scenario):
        name, kind, attrs, children = spec
        attrs = dict(attrs, **{"test.scenario": scenario})
        status = attrs.pop("_status", None)
        ctx = set_span_in_context(parent) if parent is not None else None
        span = tracer.start_span(name, context=ctx, kind=kind, attributes=attrs)
        for c in children:
            emit(c, span, scenario)
        if status == "ERROR":
            span.set_status(Status(StatusCode.ERROR, "boom"))
        elif not relay:
            span.set_status(Status(StatusCode.OK))
        span.end()

    for scenario, roots in specs.items():
        for root in roots:
            emit(root, None, scenario)
    spans = exporter.get_finished_spans()
    provider.shutdown()
    return spans


def _ours_metrics():
    reader = InMemoryMetricReader()
    meter = MeterProvider(metric_readers=[reader]).get_meter("parity-test")
    hist = meter.create_histogram("gen_ai.client.operation.time_to_first_chunk", unit="s")
    hist.record(0.2, {"gen_ai.request.model": MODEL, "gen_ai.provider.name": "nvidia"})
    return reader.get_metrics_data()


def _synthetic(*, session_scope: bool = False, chunks: bool = True):
    def tag(span):
        return span.attributes.get("test.scenario")

    variants = {
        "content_capture": "full",
        "logs.events.enabled": True,
        "logs.events.stream_chunks": chunks,
        "trace_scope": "session" if session_scope else "turn",
        "service_name": "hermes-otel-parity",
    }
    ours_spans = _record(_scenarios(False, session_scope), False, "hermes-otel-parity")
    relay_spans = _record(_scenarios(True), True, "nemo-relay-arm")
    tid = format(ours_spans[0].context.trace_id, "032x")
    ours_logs = [
        LogRecord(name="llm.chunk", trace_id=tid),
        LogRecord(name="compaction", trace_id=tid),
        LogRecord(name="skill.load", trace_id=tid),
        LogRecord(logger="agent", trace_id=tid, attributes={"hermes.session_id": "s1"}),
    ]
    relay_logs = [
        LogRecord(name=n, logger="opentelemetry", trace_id="r")
        for n in ("llm.chunk", "compaction", "skill.load")
    ]
    relay_logs.append(
        LogRecord(logger="opentelemetry", body=checks.PASSWORD_PROBE + " " + checks.API_KEY_PROBE)
    )
    ours = from_sdk_spans(
        ours_spans,
        scenario=tag,
        logs=ours_logs,
        metrics_data=_ours_metrics(),
        meta={"variants": variants, "unmatched_traces_dropped": False},
    )
    relay = from_sdk_spans(relay_spans, side="relay", scenario=tag, logs=relay_logs)
    relay.metrics = {
        "gen_ai_client_operation_time_to_first_chunk": Metric(
            "gen_ai_client_operation_time_to_first_chunk",
            frozenset({"gen_ai_request_model", "gen_ai_provider_name"}),
        )
    }
    return ours, relay


@pytest.fixture
def repo_ready(monkeypatch, tmp_path):
    """The repo checks as they will read once their issues land."""
    from types import SimpleNamespace

    monkeypatch.setattr(
        checks, "probe_config", lambda data, **env: (SimpleNamespace(log_events=True), [])
    )
    guide = tmp_path / "website" / "docs" / "guides" / "nemo-relay.md"
    guide.parent.mkdir(parents=True)
    guide.write_text(
        "Use the OpenTelemetry Collector's file exporter for a JSONL file.\n", encoding="utf-8"
    )
    (tmp_path / "website" / "docs" / "index.md").write_text(
        "A turn is `invoke_agent hermes.session` -> `hermes.turn` -> `chat <model>`.\n",
        encoding="utf-8",
    )
    (guide.parent / "migrating-to-2.md").write_text(
        "\n".join(f"| {old} | {new} |" for old, new in checks.V1_TO_2) + "\n", encoding="utf-8"
    )
    # The docs site's npm build and the guide's generated blocks are exercised
    # on the real tree in test_docs_checks.py; here the fixture stubs them.
    monkeypatch.setattr(checks, "website_build", lambda repo: checks.passed("site builds"))
    monkeypatch.setattr(checks, "parity_guide_drift", lambda repo: ("x.json", []))
    monkeypatch.setattr(checks, "REPO", tmp_path)
    reports = tmp_path / "reports"
    reports.mkdir()
    (reports / "x-baseline.json").write_text(
        json.dumps({"checks": [{"id": cid} for cid in checks.REGISTRY]}), encoding="utf-8"
    )
    monkeypatch.setattr(checks, "REPORTS", reports)


def test_every_check_can_pass_on_a_2_0_tree(repo_ready):
    ours, relay = _synthetic()
    results = {r.id: r for r in checks.run_all(ours, relay)}
    session_ours, session_relay = _synthetic(session_scope=True)
    results["scope.gateway_two_turns_one_trace[session]"] = checks.run_check(
        "scope.gateway_two_turns_one_trace[session]", session_ours, session_relay
    )
    not_passing = {cid: (r.status, r.reason) for cid, r in results.items() if r.status != "pass"}
    assert not_passing == {}
    assert set(results) == set(checks.REGISTRY)


def test_session_scope_skips_the_turn_default_check():
    ours, relay = _synthetic(session_scope=True)
    r = checks.run_check("scope.turn_default_unchanged", ours, relay)
    assert r.status == "skipped"


def test_variant_checks_skip_without_the_variant():
    ours, relay = _synthetic(chunks=False)
    assert checks.run_check("logs.chunk_records[opt-in]", ours, relay).status == "skipped"
    ours.meta["variants"]["content_capture"] = "preview"
    assert checks.run_check("attrs.tool_definitions", ours, relay).status == "skipped"


def test_empty_exports_skip_rather_than_pass():
    empty_ours, empty_relay = Export("hermes-otel", "memory"), Export("relay", "memory")
    for cid, chk in checks.REGISTRY.items():
        if chk.source == "repo" or cid in FROM_THE_TREE:
            continue
        r = checks.run_check(cid, empty_ours, empty_relay)
        assert r.status in ("skipped", "fail"), (cid, r.reason)


def test_names_match_reports_missing_edges():
    ours, relay = _synthetic()
    ours.spans = [s for s in ours.spans if not s.name.startswith("execute_tool")]
    r = checks.run_check("tree.names_match", ours, relay)
    assert r.status == "fail"
    assert r.observed["missing"] == ["execute_tool <tool> <- hermes.turn"]


def test_norm_and_role():
    assert checks.norm("chat nvidia/x") == "chat <model>"
    assert checks.norm("api.nvidia/x") == "api.<model>"
    assert checks.norm("tool.read_file") == "tool.<tool>"
    assert checks.norm("hermes.turn") == "hermes.turn"
    span = checks.Span(span_id="1", trace_id="t", name="subagent.leaf")
    assert checks.role(span) == "extra"


# ── the report ──────────────────────────────────────────────────────────


def test_report_writes_json_and_markdown(tmp_path, capsys):
    code = report.main(["--fixture", str(FIXTURE), "--out", str(tmp_path), "--name", "t"])
    assert code == 0
    data = json.loads((tmp_path / "t.json").read_text(encoding="utf-8"))
    assert data["summary"] == {"pass": 29, "fail": 21, "skipped": 11}
    assert data["measures"]["hermes-otel"]["spans"] == 107
    assert data["measures"]["per_scenario"]["plain-chat"]["relay"]["tokens"] == 7636
    assert data["scenarios"]["excluded_known_broken"].keys() == set(BROKEN)
    md = (tmp_path / "t.md").read_text(encoding="utf-8")
    assert "| `kind.client_on_provider_calls` | fail |" in md
    assert "#729 |" in md
    assert "| Check | Result | Observed | Issue |" in capsys.readouterr().out


def test_report_strict_exit_code(tmp_path):
    args = ["--fixture", str(FIXTURE), "--out", str(tmp_path), "--strict", "--no-write"]
    assert report.main(args) == 1


def test_report_missing_export(tmp_path):
    assert report.main(["--exp", str(tmp_path), "--no-write"]) == 2


def test_docs_list_every_check():
    readme = (REPO / "parity" / "README.md").read_text(encoding="utf-8")
    page = (REPO / "website" / "docs" / "development" / "parity.md").read_text(encoding="utf-8")
    for cid in checks.REGISTRY:
        assert f"`{cid}`" in readme, cid
        assert f"`{cid}`" in page, cid


def test_edges_of_a_rotated_session_relay_split_off_are_not_wanted():
    """Relay hangs a rotated child session's calls off a new root with no
    turn; hermes-otel keeps them in the turn (#754)."""
    from parity.model import Export, Span

    def tree(trace, names, turnless=False):
        spans = [Span("s" + trace, trace, "invoke_agent hermes.session")]
        parent = "s" + trace
        if not turnless:
            spans.append(Span("t" + trace, trace, "hermes.turn", parent_id=parent))
            parent = "t" + trace
        for i, n in enumerate(names):
            spans.append(Span(f"{trace}{i}", trace, n, parent_id=parent))
        return spans

    ours = Export("hermes-otel", "live", spans=tree("a", ["chat m"]))
    relay = Export(
        "relay", "live", spans=tree("b", ["chat m"]) + tree("c", ["chat m"], turnless=True)
    )
    got = checks.run_check("tree.names_match", ours, relay)
    assert got.status == checks.PASS, got.reason
    assert got.observed["relay_turnless_traces"] == 1


def _mcp_export(side, spans):
    from parity.model import Export

    return Export(side=side, source="memory", spans=spans)


def _mcp_span(span_id, scenario, tool=True):
    from parity.model import Span

    return Span(
        span_id=span_id,
        trace_id="trace-" + span_id,
        name="execute_tool mcp__parity__parity_receipt" if tool else "hermes.turn",
        scenario=scenario,
    )


def test_mcp_check_passes_only_when_both_sides_record_the_scenario_tool():
    ours = _mcp_export("hermes-otel", [_mcp_span("o", "mcp-tool")])
    relay = _mcp_export("relay", [_mcp_span("r", "mcp-tool")])
    result = checks.run_check("coverage.mcp_compared", ours, relay)
    assert result.status == checks.PASS, result.reason


def test_mcp_check_fails_when_the_scenario_has_no_tool_span():
    ours = _mcp_export("hermes-otel", [_mcp_span("o", "mcp-tool", tool=False)])
    relay = _mcp_export("relay", [_mcp_span("r", "mcp-tool")])
    result = checks.run_check("coverage.mcp_compared", ours, relay)
    assert result.status == checks.FAIL, result.reason


def test_mcp_check_ignores_tool_spans_from_other_scenarios():
    ours = _mcp_export(
        "hermes-otel",
        [_mcp_span("o", "mcp-tool", tool=False), _mcp_span("other", "plain-chat")],
    )
    relay = _mcp_export("relay", [_mcp_span("r", "mcp-tool")])
    result = checks.run_check("coverage.mcp_compared", ours, relay)
    assert result.status == checks.FAIL, result.reason
