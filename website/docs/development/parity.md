---
sidebar_position: 8
title: "Parity harness"
description: "A repeatable, scored comparison of hermes-otel's export with NeMo Relay's: one Hermes, both instrumentations, named checks with pass, fail or skipped."
---

# Parity harness

hermes-otel 2.0 changes its span tree so that it is a superset of what NVIDIA NeMo Relay exports for Hermes (see [hermes-otel and NeMo Relay](/guides/nemo-relay) for the comparison that started it). `parity/` in the repository measures that the same way every time: a fixed set of scenarios runs once through one scratch Hermes home with both instrumentations on, both exports are read back from the local Phoenix and OpenObserve, and each named check is scored pass, fail or skipped with the numbers behind it.

It is development tooling: nothing in `parity/` is installed with the plugin.

## Running it

```bash
make parity-report FIXTURE=parity/fixtures/2026-12-13   # the committed recording, no model needed
make parity-run QUICK=1    # eight scenarios through a live Hermes
make parity-run            # all 28 scenarios, about 15 minutes of model calls
make parity-report         # score the live export
make parity                # both
```

A live run needs the Phoenix (:6006) and OpenObserve (:5080) compose stacks from `docker-compose/`, `hermes` on the `PATH`, and an NVIDIA API key: the `NVIDIA_API_KEY` line of `PARITY_ENV` (default `~/.hermes/profiles/minimal/.env`) is copied into the scratch home. The experiment directory is `$PARITY_DIR`, default `.parity/` in the repository root.

Each report is written to `parity/reports/<date>-<short sha>.json` with a Markdown table next to it. `make parity-docs` regenerates the tables of [hermes-otel 2.0 and NeMo Relay](/guides/nemo-relay) from the newest full-run report (`parity/docs_tables.py`); `tests/unit/test_parity_docs_tables.py` fails when the page has drifted. `STRICT=1` makes `parity-report` exit non-zero when a check that ran failed.

## What the checks measure

The checks are named in the issues of the 2.0 milestones, each issue listing the ones it must turn from fail to pass without another regressing:

| Group | Checks | Issue |
|---|---|---|
| Harness | `harness.baseline_recorded`, `harness.fixture_mode` | #727 |
| Span tree | `tree.names_match`, `tree.depth_match`, `tree.span_count_per_turn`, `tree.tools_under_turn` | #728 |
| Kind and status | `kind.client_on_provider_calls`, `kind.openinference_kinds_match`, `status.never_unset` | #729 |
| Tool spans | `tool.name_match`, `tool.parent_is_turn`, `tool.error_marked`, `tool.parallel_siblings` | #730 |
| Identifying attributes | `attrs.call_role_values`, `attrs.execution_surface_values`, `attrs.provider_present` | #731 |
| Agent name | `attrs.session_agent_name` (ours keeps the real agent name; Relay's `hermes.session` is not copied, on purpose) | #728 |
| Provider-call attributes | `attrs.chat_keys_superset`, `attrs.tool_definitions`, `attrs.max_tokens`, `attrs.ttfc_on_span` | #732 |
| Auxiliary calls | `aux.no_orphan_traces`, `aux.call_role_set` | #733 |
| Scenario coverage | `tokens.per_scenario_ge_relay`, `coverage.approval_compared`, `coverage.compaction_compared`, `coverage.mcp_compared` | #754 |
| Sub-agents | `subagent.child_session_span`, `subagent.model_calls_complete`, `subagent.tokens_ge_relay` | #734 |
| Trace scope | `scope.gateway_two_turns_one_trace[session]`, `scope.turn_default_unchanged` | #735 |
| Logs | `logs.chunk_records[opt-in]`, `logs.mark_names_match`, `logs.events_bool_accepted`, `logs.trace_correlated` | #736 |
| Metrics | `metrics.relay_set_is_subset`, `metrics.ttfc_labels_match` | #737 |
| Redaction | `redaction.api_key_absent`, `redaction.password_absent` | #738 |
| Resource | `resource.service_name_configurable` | #739 |
| Event file | `sink.documented_or_built` | #740 |
| Reading Relay's traces | `ui.relay_trace_tokens_nonzero`, `ui.relay_trace_model_present`, `ui.relay_prompt_preview`, `cli.stats_counts_relay_turns` | #742 |
| Span kinds and panes | `ui.relay_span_kinds_classified`, `ui.relay_io_panes_filled` | #743 |
| Live view | `live.tokens_match_chat_spans`, `live.turn_cards_match_backend` | #744 |
| Sessions | `ui.relay_sessions_listed` | #745 |
| Metrics scope | `ui.metrics_scoped_to_service` | #746 |
| Log rows | `ui.relay_log_rows_have_text`, `ui.logs_stream_default` | #747 |
| Query tools | `tools.otel_py_tree_renders`, `tools.dashboard_verify_pass` | #748 |
| Compatibility table | `ui.compat_table_all_pass` | #749 |

The checks from #742 on score the plugin's readers (the dashboard's backend adapters, the local store, `otel.py`) by running the same checks on hermes-otel's data and on Relay's through the adapter API.

"Superset" is the rule throughout: hermes-otel may have spans, attributes and metrics Relay does not, but everything Relay exports must have a counterpart. A check that cannot be evaluated from the export it was given reports skipped with the reason; checks marked `[session]` or `[opt-in]` are skipped unless the run used that configuration.

The baseline is the 2026-12-13 recording scored against 1.35.0: `parity/reports/2026-12-13-baseline-1.35.0.md`. The unit tests in `tests/unit/test_parity_checks.py` pin it and show that each check can pass on a synthetic 2.0 tree.

The [parity README](https://github.com/briancaffey/hermes-otel/blob/main/parity/README.md) has what each check means in detail, the fixture's limits, and how to add a scenario or a check.
