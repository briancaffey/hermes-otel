---
sidebar_position: 6
title: "Parity harness"
description: "A repeatable, scored comparison of hermes-otel's export with NeMo Relay's: one Hermes, both instrumentations, named checks with pass, fail or skipped."
---

# Parity harness

hermes-otel 2.0 exports a superset of what NVIDIA NeMo Relay exports for Hermes ([hermes-otel and NeMo Relay](/guides/nemo-relay)). `parity/` measures this the same way every time. A fixed set of scenarios runs through one scratch Hermes home with both instrumentations on. Both exports are read back from a local Phoenix and OpenObserve. Each named check scores pass, fail or skipped, with the numbers behind it. Nothing in `parity/` is installed with the plugin.

## Running it

```bash
make parity-report FIXTURE=parity/fixtures/2026-12-13   # the committed recording, no model needed
make parity-run QUICK=1    # eight scenarios through a live Hermes
make parity-run            # all 28 scenarios, about 15 minutes of model calls
make parity-report         # score the live export
make parity                # both
```

A live run needs:

- the Phoenix (:6006) and OpenObserve (:5080) stacks from `docker-compose/`;
- `hermes` on the `PATH`;
- an NVIDIA API key. The `NVIDIA_API_KEY` line of `PARITY_ENV` (default `~/.hermes/profiles/minimal/.env`) is copied into the scratch home.

The experiment directory is `$PARITY_DIR` (default `.parity/` in the repository root).

Each report goes to `parity/reports/<date>-<short sha>.json`, with a Markdown table next to it. `STRICT=1` makes `parity-report` exit non-zero when a check that ran failed. `make parity-docs` regenerates the tables of [hermes-otel 2.0 and NeMo Relay](/guides/nemo-relay) from the newest full-run report (`parity/docs_tables.py`). `tests/unit/test_parity_docs_tables.py` fails when that page has drifted.

## The checks

| Group | Checks |
|---|---|
| Harness | `harness.baseline_recorded`, `harness.fixture_mode` |
| Span tree | `tree.names_match`, `tree.depth_match`, `tree.span_count_per_turn`, `tree.tools_under_turn` |
| Kind and status | `kind.client_on_provider_calls`, `kind.openinference_kinds_match`, `status.never_unset` |
| Tool spans | `tool.name_match`, `tool.parent_is_turn`, `tool.error_marked`, `tool.parallel_siblings` |
| Identifying attributes | `attrs.call_role_values`, `attrs.execution_surface_values`, `attrs.provider_present` |
| Agent name | `attrs.session_agent_name` (hermes-otel keeps the real agent name and does not copy Relay's `hermes.session`) |
| Provider-call attributes | `attrs.chat_keys_superset`, `attrs.tool_definitions`, `attrs.max_tokens`, `attrs.ttfc_on_span` |
| Auxiliary calls | `aux.no_orphan_traces`, `aux.call_role_set` |
| Scenario coverage | `tokens.per_scenario_ge_relay`, `coverage.approval_compared`, `coverage.compaction_compared`, `coverage.mcp_compared` |
| Sub-agents | `subagent.child_session_span`, `subagent.model_calls_complete`, `subagent.tokens_ge_relay` |
| Trace scope | `scope.gateway_two_turns_one_trace[session]`, `scope.turn_default_unchanged` |
| Logs | `logs.chunk_records[opt-in]`, `logs.mark_names_match`, `logs.events_bool_accepted`, `logs.trace_correlated` |
| Metrics | `metrics.relay_set_is_subset`, `metrics.ttfc_labels_match` |
| Redaction | `redaction.api_key_absent`, `redaction.password_absent` |
| Resource | `resource.service_name_configurable` |
| Event file | `sink.documented_or_built` |
| Reading Relay's traces | `ui.relay_trace_tokens_nonzero`, `ui.relay_trace_model_present`, `ui.relay_prompt_preview`, `cli.stats_counts_relay_turns` |
| Span kinds and panes | `ui.relay_span_kinds_classified`, `ui.relay_io_panes_filled` |
| Live view | `live.tokens_match_chat_spans`, `live.turn_cards_match_backend` |
| Sessions | `ui.relay_sessions_listed` |
| Metrics scope | `ui.metrics_scoped_to_service` |
| Log rows | `ui.relay_log_rows_have_text`, `ui.logs_stream_default` |
| Query tools | `tools.otel_py_tree_renders`, `tools.dashboard_verify_pass` |
| Compatibility table | `ui.compat_table_all_pass` |
| Documentation | `docs.parity_page_matches_report`, `docs.migration_names_complete`, `docs.no_v1_names_outside_migration`, `docs.site_builds` |

The `ui.*`, `cli.*`, `tools.*` and `live.*` checks score the plugin's readers (the backend adapters, the local store, `otel.py`). They run the same check on hermes-otel's data and on Relay's.

The rule is "superset": hermes-otel may have spans, attributes and metrics that Relay does not, but everything Relay exports must have a counterpart. A check that cannot be evaluated from its export reports skipped, with the reason. Checks marked `[session]` or `[opt-in]` are skipped unless the run used that configuration.

The baseline is the 2026-12-13 recording scored against 1.35.0: `parity/reports/2026-12-13-baseline-1.35.0.md`. `tests/unit/test_parity_checks.py` pins it and shows that each check can pass on a synthetic 2.0 tree.

The [parity README](https://github.com/briancaffey/hermes-otel/blob/main/parity/README.md) explains each check, the fixture's limits, and how to add a scenario or a check.
