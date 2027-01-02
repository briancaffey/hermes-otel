---
sidebar_position: 1
title: hermes-otel 2.0 and NeMo Relay
description: "hermes-otel 2.0 exports the same span tree as NVIDIA NeMo Relay 0.11 and adds to it: the shared tree, the parity checks and results, the known differences, reading Relay's data, running both, and how to reproduce the numbers."
---

# hermes-otel 2.0 and NeMo Relay

Hermes Agent ships with [NVIDIA NeMo Relay](https://hermesagent.com/docs/integrations/nemo-relay), which can export OpenTelemetry on its own. hermes-otel 2.0 is compatible with NeMo Relay 0.11, the version Hermes 1.0 ships, in three measured ways:

- **The same trace shape.** The same span names, nesting and span kinds, and every attribute Relay puts on a model call except `gen_ai.response.id`. Relay's log marks and its one metric keep their names. A query or dashboard written for one export works on the other.
- **They run together.** Both can be on in one Hermes process. Every parity scenario ran that way ([running both](#running-both)).
- **It reads Relay's data.** Hermes Desktop and `otel.py` read traces that Relay wrote ([reading Relay's data](#reading-relays-data-in-desktop)).

On top of the shared tree the plugin [records more](#what-hermes-otel-adds): metrics, logs, a sub-agent's model calls, a status on every span, and redaction. It is not a strict superset. A [short list](#what-nemo-relay-has-that-hermes-otel-does-not) of things is recorded only by Relay, mostly because Hermes passes them to no plugin hook.

The [parity harness](/development/parity) measures this. It runs fixed scenarios through one Hermes process with both on, reads both exports back from Phoenix and OpenObserve, and scores named checks. `make parity-docs` generates every number on this page from the reports in [`parity/reports/`](https://github.com/briancaffey/hermes-otel/tree/main/parity/reports).

[//]: # (generated:parity-source:start)

- Run: one live run of every scenario (28 scored), recorded 2026-12-14T10:00:30+00:00, model `nvidia/nemotron-3.5-lightning-30b-a3b` on provider `nvidia`, hermes-otel from the 2.0 branch (its version field still read 1.35.0; the release sets 2.0.0) with NeMo Relay 0.11 in the same Hermes process.
- Report: `parity/reports/2026-12-14-d5c4baf.json`, scored at commit `891674e-dirty`.
- Config variants: `2026-12-14-72f7d8f-session.json`, `2026-12-14-72f7d8f-chunks.json`, each a run of the four variant scenarios.
- Before: `parity/reports/2026-12-13-baseline-1.35.0.json` (hermes-otel 1.35 on the `parity/fixtures/2026-12-13` recording).

[//]: # (generated:parity-source:end)

## The shared tree

The same turn as recorded by both sides, from the fixture `parity/fixtures/2026-12-14-2.0`. `<model>` replaces the model name.

A turn with one tool call:

[//]: # (generated:parity-tree-single-tool:start)

```text
hermes-otel 2.0                  NeMo Relay 0.11 (gen_ai endpoint)
invoke_agent hermes.session      invoke_agent hermes.session
└─ hermes.turn                   └─ hermes.turn
   ├─ hermes.logical_llm_call       ├─ hermes.logical_llm_call
   │  └─ chat <model>               │  └─ chat <model>
   ├─ execute_tool terminal         ├─ execute_tool terminal
   └─ hermes.logical_llm_call       └─ hermes.logical_llm_call
      └─ chat <model>                  └─ chat <model>
```

[//]: # (generated:parity-tree-single-tool:end)

A turn that delegates to a sub-agent. Both sides put the child's `invoke_agent hermes.session` under the parent's turn. Only hermes-otel records the child's model calls and tools:

[//]: # (generated:parity-tree-subagent-one:start)

```text
hermes-otel 2.0                        NeMo Relay 0.11 (gen_ai endpoint)
invoke_agent hermes.session            invoke_agent hermes.session
└─ hermes.turn                         └─ hermes.turn
   ├─ hermes.logical_llm_call             ├─ hermes.logical_llm_call
   │  └─ chat <model>                     │  └─ chat <model>
   ├─ execute_tool search_files           ├─ execute_tool search_files
   ├─ hermes.logical_llm_call             ├─ hermes.logical_llm_call
   │  └─ chat <model>                     │  └─ chat <model>
   ├─ execute_tool search_files           ├─ execute_tool search_files
   ├─ hermes.logical_llm_call             ├─ hermes.logical_llm_call
   │  └─ chat <model>                     │  └─ chat <model>
   ├─ execute_tool delegate_task          ├─ execute_tool delegate_task
   ├─ invoke_agent hermes.session         ├─ invoke_agent hermes.session
   │  └─ hermes.turn                      │  └─ hermes.turn
   │     ├─ hermes.logical_llm_call       └─ hermes.logical_llm_call
   │     │  └─ chat <model>                  └─ chat <model>
   │     ├─ execute_tool read_file
   │     └─ hermes.logical_llm_call
   │        └─ chat <model>
   └─ hermes.logical_llm_call
      └─ chat <model>
```

[//]: # (generated:parity-tree-subagent-one:end)

| Span | OpenInference kind | OTel span kind | What it is |
|---|---|---|---|
| `invoke_agent hermes.session` | `AGENT` | `INTERNAL` | The trace root. One per turn with the default `trace_scope: turn` |
| `hermes.turn` | `CHAIN` | `INTERNAL` | One user turn |
| `hermes.logical_llm_call` | `CHAIN` | `INTERNAL` | One model step. `hermes.call_role` is `primary` or `auxiliary:<task>` |
| `chat <model>` | `LLM` | `CLIENT` | One request to the provider. A retry is a second `chat` span under the same logical call |
| `execute_tool <tool>` | `TOOL` | `INTERNAL` | One tool call, under the turn |

Relay's `openinference` endpoint sends the same tree under other names (`hermes.session`, `openai.chat_completions`, tools by their plain name). hermes-otel sends one export with both conventions on every span. Each span and its attributes: [Span hierarchy](/architecture/span-hierarchy).

## Results

Each check on the full run and on two configuration variants: `trace_scope: session` and `logs.events.stream_chunks: true`. A variant runs only the four scenarios it needs, so other checks skip there.

The `session` variant's two failures (`tree.depth_match`, `tree.span_count_per_turn`, on gateway-two-turns) are a known limitation: the harness stops the gateway while the session is idle, and the session span is then never exported ([Limitations](/reference/limitations#a-stopped-gateway-loses-an-idle-session-span)).

[//]: # (generated:parity-headline:start)

| Report | pass | fail | skipped |
|---|---|---|---|
| hermes-otel 1.35 (baseline) | 13 | 37 | 11 |
| hermes-otel 2.0, full run | 54 | 0 | 3 |
| hermes-otel 2.0, `session` variant | 42 | 2 | 13 |
| hermes-otel 2.0, `chunks` variant | 45 | 0 | 12 |

[//]: # (generated:parity-headline:end)

[//]: # (generated:parity-checks:start)

| Check | Full run | `session` | `chunks` | Passes when | Observed in the full run |
|---|---|---|---|---|---|
| `tree.names_match` | pass | pass | pass | Every (span, parent) name edge Relay exports also appears in ours | all 6 Relay edges present |
| `tree.depth_match` | pass | fail | pass | Tree depth equals Relay's in scenarios without hermes-otel-only spans | depth equal in all 25 scenarios |
| `tree.span_count_per_turn` | pass | fail | pass | Spans per turn at least Relay's, scenarios without hermes-otel-only spans | spans per turn &gt;= Relay's in all 25 scenarios |
| `tree.tools_under_turn` | pass | pass | pass | Tool spans are children of a span named hermes.turn, as in Relay | all 74 tool spans under hermes.turn |
| `kind.client_on_provider_calls` | pass | pass | pass | Provider-call spans are CLIENT; no other span is | 119 of 119 provider-call spans CLIENT |
| `kind.openinference_kinds_match` | pass | pass | pass | openinference.span.kind per role matches Relay's projection | kinds match on 5 roles |
| `status.never_unset` | pass | pass | pass | Every span of ours has status OK or ERROR | 0 of 384 spans UNSET |
| `tool.name_match` | pass | pass | pass | Relay's execute_tool &lt;tool&gt; spans appear by the same name in ours | all 32 Relay tool span names present |
| `tool.parent_is_turn` | pass | pass | pass | Every tool span's parent is the turn span | 74 of 74 tool spans have the turn as parent |
| `tool.error_marked` | pass | skipped | skipped | A failing tool call's span has status ERROR | 1 of 1 tool spans ERROR in tool-error |
| `tool.parallel_siblings` | pass | skipped | skipped | Parallel tool calls are siblings under the turn | 3 tool spans share the turn as parent |
| `attrs.call_role_values` | pass | pass | pass | hermes.call_role on every logical call, with every value Relay used | all 3 Relay values seen; every logical call carries one |
| `attrs.execution_surface_values` | pass | pass | pass | hermes.execution_surface values per scenario include Relay's | Relay's surfaces present in all 28 scenarios |
| `attrs.provider_present` | pass | pass | pass | Every provider-call span carries hermes.provider | 119 of 119 provider-call spans carry hermes.provider |
| `attrs.session_agent_name` | pass | pass | pass | Top-level session spans name the agent in gen_ai.agent.name (Relay's hermes.session differs on purpose) | 33 session spans name the agent (hermes-agent); Relay sets 'hermes.session', which ours does not copy on purpose |
| `attrs.chat_keys_superset` | pass | pass | pass | Our provider-call spans carry every attribute key of Relay's chat spans | all 19 Relay chat keys present but gen_ai.response.id, which Hermes's hooks do not report |
| `attrs.tool_definitions` | pass | pass | pass | gen_ai.tool.definitions on provider calls (content_capture: full) | tool definitions on 109 provider calls (Relay 95) |
| `attrs.max_tokens` | pass | pass | pass | gen_ai.request.max_tokens wherever Relay has it | max_tokens on 115 provider calls (Relay 101) |
| `attrs.ttfc_on_span` | pass | pass | pass | gen_ai.response.time_to_first_chunk on the provider-call span | time to first chunk on 106 provider calls (Relay 92) |
| `aux.no_orphan_traces` | pass | pass | pass | No trace of ours is rooted at a model call | 0 of 33 traces rooted at a model call |
| `aux.call_role_set` | pass | pass | pass | Auxiliary calls carry hermes.call_role = auxiliary:&lt;task&gt; | 10 of 10 auxiliary calls carry their call role |
| `tokens.per_scenario_ge_relay` | pass | pass | pass | In every scenario both sides recorded, our provider-call tokens are at least Relay's | tokens &gt;= Relay's in all 28 scenarios (26 equal) |
| `coverage.approval_compared` | pass | skipped | skipped | Both approval scenarios reached an approval prompt and both sides recorded the turn | 2 approval scenarios compared |
| `coverage.compaction_compared` | pass | skipped | skipped | The compaction scenario compacted and both sides recorded its compression call | 3 compression calls (Relay 3) |
| `coverage.mcp_compared` | skipped | skipped | skipped | An MCP tool call is recorded by both sides | no MCP scenario in parity/scenarios.json yet; no MCP tool span to compare |
| `subagent.child_session_span` | pass | skipped | skipped | A sub-agent is a child invoke_agent hermes.session (surface subagent) in the parent's trace | 3 child session spans (Relay 3) |
| `subagent.model_calls_complete` | pass | skipped | skipped | Every sub-agent's model calls are recorded under it | 14 model calls under 3 sub-agents (Relay 0) |
| `subagent.tokens_ge_relay` | pass | skipped | skipped | Tokens recorded in sub-agent scenarios are at least Relay's | 249535 tokens (Relay 54820) |
| `scope.gateway_two_turns_one_trace[session]` | skipped | pass | skipped | trace_scope: session puts a two-turn gateway session in one trace | needs the trace_scope: session variant (this export: turn) |
| `scope.turn_default_unchanged` | pass | skipped | pass | With the default trace_scope each gateway turn is its own trace | 2 turns in 2 traces |
| `logs.chunk_records[opt-in]` | skipped | skipped | pass | logs.events.stream_chunks emits trace-correlated llm.chunk records | needs the logs.events.stream_chunks variant, which was off |
| `logs.mark_names_match` | pass | skipped | skipped | Relay's log marks (other than llm.chunk) appear as our event names | all 1 Relay marks present |
| `logs.events_bool_accepted` | pass | pass | pass | logs.events: true is accepted as \{enabled: true\} | logs.events: true turns events on |
| `logs.trace_correlated` | pass | pass | pass | Our session-attributed log records and events carry a trace id | 856 of 856 session records have a trace id |
| `metrics.relay_set_is_subset` | pass | pass | pass | Every metric Relay exports is also one of ours | all 1 Relay metrics present |
| `metrics.ttfc_labels_match` | pass | pass | pass | Our time-to-first-chunk metric has Relay's label keys | all 6 Relay labels present |
| `redaction.api_key_absent` | pass | skipped | skipped | The made-up API key in a prompt is redacted everywhere | the test API key appears 0 times in our export (Relay: 6) |
| `redaction.password_absent` | pass | skipped | skipped | A password=... value in a prompt is redacted everywhere | the test password appears 0 times in our export (Relay: 6) |
| `resource.service_name_configurable` | pass | pass | pass | service_name / HERMES_OTEL_SERVICE_NAME set service.name | service.name is the configured 'hermes-otel-parity' |
| `sink.documented_or_built` | pass | pass | pass | A JSONL event file: built (file_sink) or the Collector's file exporter documented | the Collector's file exporter is documented |
| `harness.baseline_recorded` | pass | pass | pass | A baseline report covering every check is committed | 2026-12-13-baseline-1.35.0.json covers all 57 checks |
| `harness.fixture_mode` | pass | pass | pass | A committed fixture loads with both sides' spans | fixture 2026-12-14-2.0 loads (248 and 205 spans) |
| `ui.relay_trace_tokens_nonzero` | pass | pass | pass | Relay trace rows show tokens (&gt; 0) when the trace's model calls report them | 57 of 57 Relay rows |
| `ui.relay_trace_model_present` | pass | pass | pass | Relay trace rows name the model | 57 of 57 Relay rows |
| `ui.relay_prompt_preview` | pass | pass | pass | Relay trace rows carry the user's prompt (not Relay's scope input) | 57 of 57 Relay rows |
| `cli.stats_counts_relay_turns` | pass | pass | pass | otel.py stats counts Relay's turns, sessions and tokens | turns 32 · sessions 31 · tokens 1021568 |
| `ui.relay_span_kinds_classified` | pass | pass | pass | Every Relay span has a kind, none 'other' (both projections) | 643 of 643 Relay spans classified |
| `ui.relay_io_panes_filled` | pass | pass | pass | Relay model-call and tool spans fill the inspector's input and output panes | 316 of 316 call and tool spans have both panes |
| `live.tokens_match_chat_spans` | pass | pass | pass | The live summary's tokens per trace equal its main-loop model calls' | 31 of 31 traces match their model calls |
| `live.turn_cards_match_backend` | pass | pass | pass | A backend's trace row reads the same tokens, model and session as the local store's | 33 of 33 rows match the live summary |
| `ui.relay_sessions_listed` | pass | pass | pass | The Sessions view lists Relay's traces (the trace stands in for the session) | 31 sessions from 31 rows |
| `ui.metrics_scoped_to_service` | pass | pass | pass | A source's metrics are its own service's, not every service in the org | the Relay source sums only nemo-relay's points (7, not 1007) |
| `ui.relay_log_rows_have_text` | pass | pass | pass | Every Relay log row has a message or an event name to show | 5372 of 5372 rows have text |
| `ui.logs_stream_default` | pass | pass | pass | An OpenObserve entry's logs stream defaults to its stream_name | stream_name: nemorelay reads logs from nemorelay |
| `tools.otel_py_tree_renders` | pass | pass | pass | otel.py trace renders both sides with kinds, call tokens and a token total | 90 of 90 trees show call tokens and the total |
| `tools.dashboard_verify_pass` | pass | pass | pass | The dashboard-verify harness asserts the 2.0 span names, not 1.x | no 1.x span-name literals in 2 harness files (the live run is separate) |
| `ui.compat_table_all_pass` | pass | pass | pass | Every row of the UI compatibility table passes on this export | all 13 rows that ran pass |

[//]: # (generated:parity-checks:end)

How to read the failures:

- `live.turn_cards_match_backend`: one OpenObserve row named no model where the local store named one. The row was a session span opened by an auxiliary call with no turn open. Commit `f100fa8` now gives such spans the call's model; the run was recorded before it. `ui.compat_table_all_pass` fails because it includes that row.
- `skipped`: the run could not evaluate the check. The Observed column gives the reason (no MCP tool span in the recorded export, or the check needs a variant).

### Measured

Per side, over every scored scenario of the full run. The 1.35 columns come from an earlier recording with fewer scenarios: compare columns within a run, not across runs. `secrets_found` counts the test API key and password from the `secret-in-prompt` scenario anywhere in the export, including Relay's separate `full` projection. New reports also record `full_spans` and `full_log_records` for that projection. The committed table and scenario list predate those measurements and the MCP/kanban scenarios.

[//]: # (generated:parity-measures:start)

| Measure | 2.0 hermes-otel | 2.0 Relay | 1.35 hermes-otel | 1.35 Relay |
|---|---|---|---|---|
| spans | 384 | 338 | 107 | 125 |
| traces | 33 | 31 | 16 | 15 |
| max_depth | 6 | 4 | 6 | 4 |
| span_names | 7 | 5 | 7 | 5 |
| oi_kinds | AGENT, CHAIN, GENERAL, LLM, TOOL | AGENT, CHAIN, LLM, TOOL | AGENT, GENERAL, LLM, TOOL | AGENT, CHAIN, LLM, TOOL |
| provider_calls | 119 | 104 | 42 | 35 |
| tool_spans | 74 | 63 | 21 | 18 |
| tokens | 1,216,283 | 1,021,568 | 306,488 | 255,630 |
| log_records | 1,706 | 5,372 | 1,432 | 6,069 |
| log_kinds | 52 | 3 | 38 | 3 |
| metric_families | 27 | 1 | 28 | 1 |
| secrets_found | 0 | 12 | 14 | 8 |

[//]: # (generated:parity-measures:end)

[//]: # (generated:parity-scenarios:start)

<details>
<summary>Spans, depth and tokens per scenario</summary>

| Scenario | spans (ours / Relay) | depth | tokens |
|---|---|---|---|
| approval-deny | 10 / 9 | 4 / 4 | 18,008 / 18,008 |
| approval-once | 10 / 9 | 4 / 4 | 17,969 / 17,969 |
| bad-model | 6 / 6 | 4 / 4 | 0 / 0 |
| big-prompt | 10 / 10 | 4 / 4 | 38,854 / 38,854 |
| compaction | 40 / 40 | 4 / 4 | 247,237 / 247,237 |
| cron-job | 7 / 7 | 4 / 4 | 16,716 / 16,716 |
| file-write-edit | 13 / 13 | 4 / 4 | 35,525 / 35,525 |
| gateway-concurrent | 18 / 18 | 4 / 4 | 35,290 / 35,290 |
| gateway-single | 9 / 9 | 4 / 4 | 17,206 / 17,206 |
| gateway-two-turns | 13 / 12 | 4 / 4 | 25,474 / 25,474 |
| long-output | 7 / 7 | 4 / 4 | 17,411 / 17,411 |
| oneshot-plain | 4 / 4 | 4 / 4 | 8,336 / 8,336 |
| oneshot-tool | 19 / 19 | 4 / 4 | 85,307 / 85,307 |
| parallel-tools | 9 / 9 | 4 / 4 | 17,751 / 17,751 |
| plain-chat | 4 / 4 | 4 / 4 | 8,492 / 8,492 |
| reasoning | 4 / 4 | 4 / 4 | 8,468 / 8,468 |
| resume-three-turns | 15 / 15 | 4 / 4 | 33,794 / 33,794 |
| secret-in-prompt | 7 / 7 | 4 / 4 | 17,000 / 17,000 |
| single-tool | 7 / 7 | 4 / 4 | 16,905 / 16,905 |
| skill-use | 29 / 28 | 4 / 4 | 94,775 / 94,775 |
| subagent-one | 20 / 15 | 6 / 4 | 50,236 / 35,710 |
| subagent-two | 45 / 11 | 6 / 4 | 199,299 / 19,110 |
| todo-tool | 22 / 22 | 4 / 4 | 67,113 / 67,113 |
| tool-error | 7 / 7 | 4 / 4 | 16,905 / 16,905 |
| tool-loop | 22 / 22 | 4 / 4 | 61,341 / 61,341 |
| tool-sequence | 13 / 13 | 4 / 4 | 34,413 / 34,413 |
| unicode | 4 / 4 | 4 / 4 | 9,154 / 9,154 |
| web-fetch | 7 / 7 | 4 / 4 | 17,304 / 17,304 |

</details>

[//]: # (generated:parity-scenarios:end)

## Documented differences

Where the two exports differ on purpose, or because one side cannot see what the other sees. The source is `parity/differences.json`. A check that fails for a listed reason still fails.

[//]: # (generated:parity-differences:start)

| Difference | Which side has more | What differs | Why |
|---|---|---|---|
| `truncated-provider-attempt` | NeMo Relay | A provider response Hermes cuts off at max_tokens (finish_reason length) and retries: Relay's chat span has its usage, output and time to first chunk; ours ends as hermes.span.ended_by superseded, status UNSET, with no usage, output or TTFC. Seen once, on big-prompt in the first full run of 2026-12-13 (Relay 20638 in / 16384 out on that attempt; the scenario's tokens 85323 ours vs 122345 Relay); the final run's big-prompt had no truncated attempt. | Hermes's truncation recovery (agent/turn_truncation.py) runs before the response intake that fires post_api_request and fires no hook of its own, so no plugin hears how the attempt ended. Relay reads the provider response itself. When it happens, status.never_unset, attrs.ttfc_on_span, tokens.per_scenario_ge_relay and ui.relay_io_panes_filled fail on that scenario. |
| `oversized-request-payload` | NeMo Relay | On a long tool loop (todo-tool re-run, 2026-12-13: the last two of 24 calls, 48 messages) ours has no gen_ai.tool.definitions and no gen_ai.request.max_tokens on the chat span; Relay has both. | Hermes hands pre_api_request a sanitised copy of the request and replaces an oversized one with a preview, so the tools and the body's max_tokens are not in it; the agent's own max_tokens kwarg is None when the provider default applies. Relay reads the request it sends. When it happens, attrs.tool_definitions and attrs.max_tokens fail on that scenario. |
| `subagent-model-calls` | hermes-otel | A delegated sub-agent: ours has the child's session &gt; turn &gt; logical call &gt; chat and its tools under the parent's turn; Relay has the child's session and turn and nothing under them. Ours counts the children's tokens: subagent-one 105237 vs 89377, subagent-two 55564 vs 27067 (24 vs 14 spans, depth 6 vs 4). | Relay's runtime does not record the child agent's model calls; the plugin does (#734). |
| `rotated-session-traces` | hermes-otel | A turn in which Hermes rotates the session (compaction with in_place false): Relay starts a new trace per child session, with chat and tool spans directly under a new session root and no turn (compaction: 4 traces, 41 spans); ours keeps every call in the one turn (1 trace, 44 spans), the compression calls as auxiliary:compression logical calls in it. | Relay opens a scope per session id; the plugin keys the turn by the session it started under and follows rotated_from. tree.names_match takes Relay's edges only from traces that have a turn. |
| `one-trace-per-turn` | hermes-otel | A gateway session with two turns: ours is two traces, each with its own session span (default trace_scope turn), 13 spans; Relay is one trace with one session span and two turns, 12 spans. | The default keeps a long-lived gateway session from becoming one unbounded trace. With trace_scope: session (the session variant run) ours is one trace too and the span counts match (38 / 38 over its four scenarios). |
| `idle-session-span-at-gateway-stop` | NeMo Relay | trace_scope: session (the session variant): when the harness stops the gateway with SIGTERM while gateway-two-turns is idle, our session span is never exported; the two turns are one trace under a parent that is missing (depth 3 vs 4, 5.5 vs 6.0 spans per turn on 2026-12-14). Relay exports its session span. | A graceful gateway stop runs on_session_finalize only for sessions with a turn in progress and then exits through os._exit, which skips the plugin's atexit shutdown; Relay's runtime is flushed by Hermes before that exit. tree.depth_match and tree.span_count_per_turn fail in the session variant for this reason. See the limitations page. |
| `plugin-only-spans` | hermes-otel | hermes.approval &lt;pattern&gt; on approval-deny and approval-once (10 vs 9 spans each) and hermes.skill &lt;name&gt; on skill-use (12 vs 11) are ours only. | Relay records the approval and the skill load as attributes or a mark, not spans. |
| `status-on-scope-spans` | hermes-otel | Session, turn and logical-call spans are OK or ERROR on ours (0 of 384 spans UNSET) and UNSET on Relay. | The plugin sets the outcome it knows on every span it ends (#729); Relay sets a status only on calls and tools. |
| `usage-rollups` | hermes-otel | Ours carries gen_ai.usage.* on the turn and session spans (the turn's sums); Relay's scope spans carry none. | Roll-ups let a backend show a turn's tokens without summing its children. On a backend with root_usage: false the exporter strips them from session and turn spans, so a backend that sums every span counts each call once. |
| `skipped-compaction-mark` | NeMo Relay | Relay sends a compaction.attempt mark for a compaction it skipped; ours has no counterpart. A committed compaction is a `compaction` record on both sides (3 each in the final run). | Hermes fires post_compaction only for a committed compaction and no hook for a skipped one; logs.mark_names_match lists such marks under no_hermes_hook. |
| `stream-chunks` | NeMo Relay | llm.chunk: Relay sends one mark per provider chunk by default (5369 in the final run, 322 in the chunks variant); ours only with logs.events.stream_chunks: true, one per text delta Hermes's stream observer delivers (39 in the chunks variant). | Hermes's on_stream_delta reports the text after scrubbing, not each provider chunk, and reasoning deltas only with plugins.stream_reasoning_deltas; per-chunk records are opt-in because a long reply is hundreds of them. |
| `logs-and-metrics` | hermes-otel | Ours sends Hermes's own log lines by logger plus structured events (52 kinds, 1706 records) and 27 metric families; Relay sends its marks and llm.chunk (3 kinds, 5372 records) and 1 metric family. | The plugin bridges Hermes's Python logging and records its own instruments; Relay exports what its runtime marks. |
| `secrets-in-export` | NeMo Relay | The secret-in-prompt probes: 0 found in our export, 12 in Relay's (the API key 6 times, the password 6 times). | The plugin redacts span attributes and log bodies with Hermes's redactor before export; Relay exports the prompt as given. |
| `file-sink` | NeMo Relay | Relay can write its records to a local file itself (ATOF, its own event schema). hermes-otel has no built-in file sink; the NeMo Relay guide documents the OpenTelemetry Collector's file exporter (docker-compose/collector, COLLECTOR_TARGET=file), which writes the plugin's spans, metrics and logs as OTLP-JSON lines. | A file sink in the plugin would duplicate what the Collector already does and would need rotation, retention and its own format; the plugin sends OTLP and leaves storage to whatever receives it (#740). The file is OTLP JSON, one export batch per line, not ATOF's schema, so tools that read ATOF do not read it. |
| `openobserve-cost-columns` | neither | OpenObserve adds gen_ai_usage_cost / gen_ai_usage_cost_status to every chat span on both sides, and fills in gen_ai_usage_*_tokens on a chat span sent without usage. | OpenObserve's own derivation at ingest, not either sender's. The parity model drops the filled-in token columns when Phoenix shows the span with no usage; the cost columns are kept on both sides. |

[//]: # (generated:parity-differences:end)

## What hermes-otel adds

- **Metrics.** Relay sends one metric family, `gen_ai.client.operation.time_to_first_chunk`. hermes-otel sends it with the same labels. It defines 38 instruments in all, 34 of them recorded by default, plus 5 opt-in host metrics. See the [metrics reference](/reference/metrics) for the groups and how to turn them off.
- **Logs.** Hermes's own Python log lines, each with its turn's trace id, and structured events (`logs.events: true`). See [Logs and events](/configuration/logs).
- **A sub-agent's model calls.** Relay records the child's session and turn only. hermes-otel records the child's whole subtree and sums it on the child's session span (`hermes.subagent.usage.*`).
- **Redaction by default.** Span attributes, log bodies and the local store pass through Hermes's redactor and a pass for `password=` pairs. Relay's `pii_redaction` component was not configured in the recorded run, so the table compares defaults. The current harness enables export-only Relay redaction for the fake API-key and password canaries, but no committed live report has measured that configuration yet. See [Privacy](/configuration/privacy).
- **Approval and skill spans:** `hermes.approval <pattern>` and `hermes.skill <name>`. Relay records these as attributes or a mark.
- **A status on every span.** Relay leaves session, turn and logical-call spans `UNSET`.
- **Roll-ups.** The turn and session spans carry the turn's token and cost totals.
- **Session ids on every span** (`session.id`, `gen_ai.conversation.id`).
- **Hermes Desktop**, which reads traces, metrics and logs back from the local store and from backends, Relay's data included ([below](#reading-relays-data-in-desktop)).
- **Per-profile configuration.** Each Hermes profile has its own `hermes_otel.yaml`. Relay's file applies to the whole process.

## What NeMo Relay has that hermes-otel does not

| Relay has | Why hermes-otel does not |
|---|---|
| `gen_ai.response.id` on model calls | Hermes does not pass the response id to `post_api_request`, so no plugin can record it |
| A `compaction.attempt` mark for a skipped compaction | Hermes fires `post_compaction` only for a compaction that happened. A committed compaction is a `compaction` record on both sides |
| Usage and output of a response cut off at `max_tokens` and retried | Hermes's truncation recovery fires no hook. hermes-otel's `chat` span ends as superseded |
| Tool definitions and `max_tokens` on very long tool loops | Hermes passes `pre_api_request` a preview once the request is very large |
| One `llm.chunk` mark per provider chunk, by default | hermes-otel emits `llm.chunk` only with `logs.events.stream_chunks: true`, one per text delta ([cost](/configuration/logs)) |
| Its own event file (ATOF) and trajectories (ATIF) | No built-in file output. Use the Collector ([next section](#an-event-file)) |
| The session span of an idle session when the gateway stops, with `trace_scope: session` only | Hermes flushes Relay before its hard exit and gives plugins no hook for it ([limitations](/reference/limitations)). The default `trace_scope: turn` is not affected |

## Trade-offs {#trade-offs}

Relay runs inside Hermes and reads each request and response itself. hermes-otel is a plugin and sees only what Hermes passes to its hooks. That explains the table above, and no plugin change can close those gaps.

| | NeMo Relay | hermes-otel |
|---|---|---|
| Sees | The provider request and response | What the hooks carry |
| Metrics | 1 family | 27 families in the parity run ([metrics](/reference/metrics)) |
| Logs | Its marks, and one record per streamed chunk | Hermes's log lines with trace ids, and structured events |
| Sub-agents | The child's session and turn | The child's model calls and tools too |
| Secrets in prompts | Exported as written, unless you configure `pii_redaction` | Redacted by default |
| Configuration | One file for the process | One file per profile, a local store, Hermes Desktop |

What the plugin adds has a cost:

- **More data.** More spans, more metric series and more log records are stored by your backend. Reduce them with `disable_spans`, `disable_metrics`, `logs.capture: false` and `content_capture`.
- **Full prompts by default.** `content_capture: full` records every prompt and response ([privacy](/configuration/privacy)).
- **Token totals differ from Relay's on delegated turns.** The plugin counts a sub-agent's calls and Relay does not: 249,535 against 54,820 tokens over the two sub-agent scenarios.
- **Roll-ups can be counted twice.** The turn and session spans carry the turn's totals. For a backend that sums every span, set `root_usage: false` on its entry.
- **The match is with Relay 0.11.** A later Relay may change its span names. The [parity harness](/development/parity) is how a drift is found.

## An event file {#an-event-file}

hermes-otel has no built-in file sink. It sends OTLP; the OpenTelemetry Collector's `file` exporter (collector-contrib, alpha) writes it to disk with rotation. The repository's Collector stack has this as a target:

```bash
COLLECTOR_TARGET=file docker compose -f docker-compose/collector/docker-compose.yaml up -d
# files appear in docker-compose/collector/out/ (COLLECTOR_FILE_DIR to change it)
```

```yaml
# hermes_otel.yaml: send all three signals to the Collector
backends:
  - type: otlp
    name: collector
    endpoint: http://localhost:4448/v1/traces   # /v1/metrics and /v1/logs are derived
    metrics: true
    logs: true
logs:
  capture: true
```

The target file, `docker-compose/collector/targets/file.yaml`, is merged over the stack's base config (the `otlp` receiver and the `memory_limiter` and `batch` processors):

```yaml
exporters:
  file/traces:
    path: /var/lib/otelcol/out/traces.jsonl
    format: json
    rotation:
      max_megabytes: 100
      max_backups: 10
  file/metrics:
    path: /var/lib/otelcol/out/metrics.jsonl
    format: json
    rotation:
      max_megabytes: 100
      max_backups: 10
  file/logs:
    path: /var/lib/otelcol/out/logs.jsonl
    format: json
    rotation:
      max_megabytes: 100
      max_backups: 10
service:
  pipelines:
    traces:
      exporters: [file/traces]
    metrics:
      exporters: [file/metrics]
    logs:
      exporters: [file/logs]
```

For your own Collector, use the same exporters and add `receivers: [otlp]` to each pipeline.

What the files hold:

- **OTLP JSON, one export batch per line.** A line is one OTLP export request (`{"resourceSpans": [...]}` and so on). The Collector's `otlpjsonfile` receiver can replay it into a backend. It is not ATOF; tools that read ATOF do not read it.
- **Everything the plugin exports**, after redaction.
- **Rotation and retention** are exporter settings (`rotation`, `flush_interval`, `group_by`). `append: true` cannot be combined with `rotation`. See the exporter's [README](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/exporter/fileexporter).
- **The Collector writes the file, not Hermes.** If the Collector is down, exports fail and the plugin's `debug.log` says so.

This configuration follows the exporter's README. It was not checked with the Collector's `validate` command. See [Collector](/backends/collector) for the stack's other targets.

## Reading Relay's data in Desktop

[Hermes Desktop](/desktop) reads a backend through an adapter, so it shows spans that hermes-otel did not write. Point a `read_only` entry at Relay's stream or project ([below](#configuring-backends-relay-and-hermes-otel-side-by-side)), or use [`relay_config`](#relay_config-reuse-relays-file).

With Relay's data:

- the trace list shows each trace's model, prompt and token total (summed from the model calls, because Relay's root has no totals);
- the waterfall classifies every Relay span and fills the input and output panes;
- the Sessions view lists each trace as its own session, because Relay's spans carry no session id;
- there is no cost, because Relay records none;
- Phoenix serves no metrics or logs to the readers.

The `ui.*`, `cli.*` and `tools.*` checks above score this.

![Relay-written traces read through the plugin in Hermes Desktop](/img/desktop/relay-read.png)

## Running both

Both were on for every parity run and recorded every turn. Three rules:

- **Keep them apart in the backend.** Give Relay its own `service_name` and its own Phoenix project or OpenObserve stream. hermes-otel reports `service.name=hermes-agent` unless `service_name`, `OTEL_SERVICE_NAME` or `resource_attributes` sets it ([configuration](/configuration/yaml)).
- **Do not set `OTEL_EXPORTER_OTLP_ENDPOINT`** or its per-signal forms. Relay adds an exporter of its own when it sees them, and `OTEL_EXPORTER_OTLP_HEADERS` makes Relay ignore the endpoints in its file.
- **You pay twice:** two exporters, and Relay's record per streamed chunk.

The Relay file for this setup is under [side by side](#configuring-backends-relay-and-hermes-otel-side-by-side).

`hermes doctor` has a "NeMo Relay Plugins" section that says whether Hermes found and applied the file. The harness's own Relay file is written by `parity/setup_home.py`.

### One trace per session, as Relay groups it

Relay makes a whole session one trace. hermes-otel's default, `trace_scope: turn`, makes each turn its own trace, so a long gateway session does not become one unbounded trace and each turn is exported when it ends. To group as Relay does:

```yaml
# hermes_otel.yaml
trace_scope: session
session_idle_timeout_ms: 1800000   # end an idle session span after 30 minutes (the default)
```

The session span then ends when Hermes ends the session, at process exit or after the idle timeout. A backend shows the root and its totals only then. See [Trace scope](/architecture/span-hierarchy#trace-scope).

## Configuring backends: Relay and hermes-otel side by side

Relay reads `plugins.toml`; hermes-otel reads `hermes_otel.yaml`. Relay's file says where it **sends**. hermes-otel's file also says where Hermes Desktop and `otel.py` **read**. With [read and write modes](/configuration/read-write-modes), a hermes-otel entry can read what Relay writes and export nothing (`mode: read_only`).

| Backend | Relay `plugins.toml` endpoint | hermes-otel entry | Tested |
|---|---|---|---|
| Phoenix | `type = "openinference"`, `endpoint = "http://localhost:6006/v1/traces"`, project in `resource_attributes` | `type: phoenix`, `project_name:` Relay's project | yes |
| OpenObserve | `type = "gen_ai"`, `endpoint = "http://localhost:5080/api/default/v1/traces"`, `header_env` Authorization, `headers` stream-name | `type: openobserve`, `stream_name:` Relay's stream | yes |
| Jaeger | `type = "gen_ai"`, `endpoint = "http://localhost:4318/v1/traces"` | `type: jaeger`, `query_port: 16686` | no |
| Langfuse | `type = "gen_ai"`, `endpoint = "http://localhost:3000/api/public/otel/v1/traces"`, `header_env` Authorization | `type: langfuse`, `public_key` / `secret_key` | no |

"Tested" means the parity runs used it. The Jaeger and Langfuse rows use the same keys with another endpoint. Jaeger receives OTLP on one port and serves queries on another, so its entry sets `query_port`.

Relay's file for the two tested backends. Relay does not expand `${VAR}` in its file, so the `Authorization` value comes from the environment variable named in `header_env` (here `OO_BASIC`, holding `Basic <base64 user:password>`):

```toml
# plugins.toml, named by HERMES_NEMO_RELAY_PLUGINS_TOML in the profile's .env
version = 1

[[components]]
kind = "observability"
enabled = true

[components.config]
version = 4

[components.config.opentelemetry]
enabled = true

# Phoenix: OpenInference names
[[components.config.opentelemetry.endpoints]]
type = "openinference"
endpoint = "http://localhost:6006/v1/traces"
transport = "http_binary"
service_name = "nemo-relay-arm"
[components.config.opentelemetry.endpoints.resource_attributes]
"openinference.project.name" = "parity-nemo-relay"

# OpenObserve: GenAI names
[[components.config.opentelemetry.endpoints]]
type = "gen_ai"
endpoint = "http://localhost:5080/api/default/v1/traces"
transport = "http_binary"
service_name = "nemo-relay-arm"
[components.config.opentelemetry.endpoints.header_env]
"Authorization" = "OO_BASIC"
[components.config.opentelemetry.endpoints.headers]
"stream-name" = "parity_nemorelay"
```

hermes-otel reading those, writing nothing:

```yaml
backends:
  - type: phoenix
    name: relay-phoenix
    endpoint: http://localhost:6006/v1/traces
    project_name: parity-nemo-relay
    service_name: nemo-relay-arm
    mode: read_only
  - type: openobserve
    name: relay-openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    stream_name: parity_nemorelay
    service_name: nemo-relay-arm
    user: root@example.com
    password_env: OPENOBSERVE_PASSWORD
    mode: read_only
```

### `relay_config`: reuse Relay's file

`relay_config: true` (or a path) reads Relay's file and adds one `read_only` entry per trace endpoint, named `relay-<type>-<n>`. The two entries above are then not needed. These entries are for the readers only; nothing is exported to them.

The file is found the way Hermes finds it for Relay, first match wins:

1. `HERMES_NEMO_RELAY_PLUGINS_TOML` (`hermes migrate relay` writes it to the profile's `.env`);
2. `$XDG_CONFIG_HOME/nemo-relay/plugins.toml`, or `~/.config/nemo-relay/plugins.toml`;
3. `/etc/nemo-relay/plugins.toml`.

| Relay setting | Becomes |
|---|---|
| `endpoint` | The backend type, inferred only where the query API shares the OTLP host and port: Phoenix (`:6006`), OpenObserve (`/api/<org>/…` or `:5080`), Langfuse (`/api/public/otel`), Uptrace (`:14318`). Any other endpoint (a Collector, Jaeger on `:4318`) shows as **type not inferred** in the Settings and About views; add a `read_only` entry by hand |
| `header_env` | Read from the environment of the reading process (Desktop's backend, the CLI). An unset variable is named in the view. No credential is shown |
| OpenObserve `Basic` header | The adapter's user and password |
| `stream-name` header | `stream_name` |
| Phoenix `openinference.project.name` | `project_name` |
| `service_name` | The entry's `service_name`. If Relay's file sets none, `unknown_service` (Relay's own default), never hermes-otel's service |

Limits:

- Only one file is read. Relay itself merges `/etc/nemo-relay/plugins.toml` over the user file.
- If `OTEL_EXPORTER_OTLP_HEADERS` is set, Relay ignores the endpoints in its file, and these entries point where Relay is not sending.
- OpenObserve metrics are filtered by service. When a metric is empty but the stream holds other services, the chart and `otel.py metrics` name those services, so a wrong `service_name` is visible.
- It needs Python 3.11 (`tomllib`), which every Hermes release requires.

## Reproducing the numbers

You need the local Phoenix and OpenObserve compose stacks, `hermes` on the `PATH` and an NVIDIA API key (see [parity harness](/development/parity)):

```bash
make parity-run                 # all 30 scenarios through one Hermes, both instrumentations on
make parity-report              # score the export; writes parity/reports/<date>-<sha>.json and .md
make parity-run VARIANT=session && make parity-report VARIANT=session   # trace_scope: session
make parity-run VARIANT=chunks  && make parity-report VARIANT=chunks    # logs.events.stream_chunks
make parity-docs                # regenerate this page's tables from the newest report
make parity-report FIXTURE=parity/fixtures/2026-12-14-2.0   # score the committed 2.0 recording, no model
```

A run takes about fifteen minutes of model calls. Each scenario runs once, so numbers change between runs. Compare the two sides within a run, where both saw the same calls. `parity/reports/SUMMARY.md` compares the 1.35 baseline with the 2.0 run.

## Not covered

- No committed live report yet covers the new MCP and kanban scenarios or Relay's `full` endpoint and `pii_redaction` configuration. Unit tests cover their wiring, not live model or backend behavior.
- Relay's ATIF output remains unrun.
- One model on one provider.
- The first comparison, made with hermes-otel 1.34 and 1.35, is in [`experiments/nemo-relay`](https://github.com/briancaffey/hermes-otel/tree/main/experiments/nemo-relay).
