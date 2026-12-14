---
sidebar_position: 4
title: hermes-otel 2.0 and NeMo Relay
description: "hermes-otel 2.0 exports the same span tree as NVIDIA NeMo Relay 0.11 for Hermes Agent and adds to it: the shared tree, the parity checks and their results, the documented differences, what each side has that the other does not, reading Relay's data in the Dashboard, running both, an event file through the Collector, and how to reproduce every number."
---

# hermes-otel 2.0 and NeMo Relay: parity and what is added

Hermes Agent ships with [NVIDIA NeMo Relay](https://hermesagent.com/docs/integrations/nemo-relay), which can export OpenTelemetry on its own. hermes-otel is a Hermes plugin that does the same job from Hermes's lifecycle hooks. From 2.0 on, hermes-otel's export is a **superset** of what NeMo Relay 0.11 exports for Hermes: the same span names, nesting and span kinds, every attribute Relay puts on a model call (with one exception Hermes does not report to plugins, below), Relay's log marks and its one metric, plus what the plugin records on top.

"Superset" is measured, not asserted. The [parity harness](/development/parity) runs a fixed set of scenarios once through a single Hermes process with both instrumentations on, reads both exports back from Phoenix and OpenObserve, and scores named checks pass, fail or skipped. Every number on this page is generated from the committed reports in [`parity/reports/`](https://github.com/briancaffey/hermes-otel/tree/main/parity/reports) by `make parity-docs`; none is typed in.

[//]: # (generated:parity-source:start)

- Run: one live run of every scenario (28 scored), recorded 2026-12-14T01:31:18+00:00, model `nvidia/nemotron-3.5-lightning-30b-a3b` on provider `nvidia`, hermes-otel from the 2.0 branch (its version field still read 1.35.0; the release sets 2.0.0) with NeMo Relay 0.11 in the same Hermes process.
- Report: `parity/reports/2026-12-13-9d8e212.json`, scored at commit `9d8e212`.
- Config variants: `2026-12-13-3771e2b-session.json`, `2026-12-13-3771e2b-chunks.json`, each a run of the four variant scenarios.
- Before: `parity/reports/2026-12-13-baseline-1.35.0.json` (hermes-otel 1.35 on the `parity/fixtures/2026-12-13` recording).

[//]: # (generated:parity-source:end)

## The shared tree

The same turn recorded by both, drawn from the 2.0 fixture (`parity/fixtures/2026-12-13-2.0`, a trimmed copy of the final run). The model name is replaced by `<model>`; tool names are as recorded.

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

A turn that delegates to a sub-agent. Both sides put the child's `invoke_agent hermes.session` under the parent's turn, next to the `execute_tool delegate_task` call; only hermes-otel records the child's own model calls and tools under it:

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
   ├─ execute_tool search_files           ├─ execute_tool search_files
   ├─ hermes.logical_llm_call             ├─ hermes.logical_llm_call
   │  └─ chat <model>                     │  └─ chat <model>
   ├─ execute_tool terminal               ├─ execute_tool terminal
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
| `invoke_agent hermes.session` | `AGENT` | `INTERNAL` | The trace root; with the default `trace_scope: turn`, one per turn |
| `hermes.turn` | `CHAIN` | `INTERNAL` | One user turn |
| `hermes.logical_llm_call` | `CHAIN` | `INTERNAL` | One model step; `hermes.call_role` is `primary` or `auxiliary:<task>` |
| `chat <model>` | `LLM` | `CLIENT` | One HTTP round-trip to the provider; a retry is a second `chat` span under the same logical call |
| `execute_tool <tool>` | `TOOL` | `INTERNAL` | One tool call, under the turn |

Relay's `openinference` endpoint sends the same tree under other names (`hermes.session`, `hermes.turn`, `hermes.logical_llm_call`, `openai.chat_completions`, and tools under their plain name); the harness reads Relay's GenAI export for the tree and its OpenInference export for the kinds. hermes-otel sends one export that carries both conventions on every span. The full description of each span and its attributes is on [Span hierarchy](/architecture/span-hierarchy).

## Results

Each check, as scored on the full run and on the two configuration variants (a run with `trace_scope: session`, and one with `logs.events.stream_chunks: true`). A variant runs only the four scenarios it needs, so checks about other scenarios skip there.

[//]: # (generated:parity-headline:start)

| Report | pass | fail | skipped |
|---|---|---|---|
| hermes-otel 1.35 (baseline) | 13 | 34 | 10 |
| hermes-otel 2.0, full run | 52 | 2 | 3 |
| hermes-otel 2.0, `session` variant | 44 | 0 | 13 |
| hermes-otel 2.0, `chunks` variant | 45 | 0 | 12 |

[//]: # (generated:parity-headline:end)

[//]: # (generated:parity-checks:start)

| Check | Full run | `session` | `chunks` | Passes when | Observed in the full run |
|---|---|---|---|---|---|
| `tree.names_match` | pass | pass | pass | Every (span, parent) name edge Relay exports also appears in ours | all 6 Relay edges present |
| `tree.depth_match` | pass | pass | pass | Tree depth equals Relay's in scenarios without hermes-otel-only spans | depth equal in all 25 scenarios |
| `tree.span_count_per_turn` | pass | pass | pass | Spans per turn at least Relay's, scenarios without hermes-otel-only spans | spans per turn &gt;= Relay's in all 25 scenarios |
| `tree.tools_under_turn` | pass | pass | pass | Tool spans are children of a span named hermes.turn, as in Relay | all 62 tool spans under hermes.turn |
| `kind.client_on_provider_calls` | pass | pass | pass | Provider-call spans are CLIENT; no other span is | 108 of 108 provider-call spans CLIENT |
| `kind.openinference_kinds_match` | pass | pass | pass | openinference.span.kind per role matches Relay's projection | kinds match on 5 roles |
| `status.never_unset` | pass | pass | pass | Every span of ours has status OK or ERROR | 0 of 350 spans UNSET |
| `tool.name_match` | pass | pass | pass | Relay's execute_tool &lt;tool&gt; spans appear by the same name in ours | all 31 Relay tool span names present |
| `tool.parent_is_turn` | pass | pass | pass | Every tool span's parent is the turn span | 62 of 62 tool spans have the turn as parent |
| `tool.error_marked` | pass | skipped | skipped | A failing tool call's span has status ERROR | 1 of 1 tool spans ERROR in tool-error |
| `tool.parallel_siblings` | pass | skipped | skipped | Parallel tool calls are siblings under the turn | 3 tool spans share the turn as parent |
| `attrs.call_role_values` | pass | pass | pass | hermes.call_role on every logical call, with every value Relay used | all 3 Relay values seen; every logical call carries one |
| `attrs.execution_surface_values` | pass | pass | pass | hermes.execution_surface values per scenario include Relay's | Relay's surfaces present in all 28 scenarios |
| `attrs.provider_present` | pass | pass | pass | Every provider-call span carries hermes.provider | 108 of 108 provider-call spans carry hermes.provider |
| `attrs.session_agent_name` | pass | pass | pass | Top-level session spans name the agent in gen_ai.agent.name (Relay's hermes.session differs on purpose) | 33 session spans name the agent (hermes-agent); Relay sets 'hermes.session', which ours does not copy on purpose |
| `attrs.chat_keys_superset` | pass | pass | pass | Our provider-call spans carry every attribute key of Relay's chat spans | all 19 Relay chat keys present but gen_ai.response.id, which Hermes's hooks do not report |
| `attrs.tool_definitions` | pass | pass | pass | gen_ai.tool.definitions on provider calls (content_capture: full) | tool definitions on 96 provider calls (Relay 90) |
| `attrs.max_tokens` | pass | pass | pass | gen_ai.request.max_tokens wherever Relay has it | max_tokens on 102 provider calls (Relay 96) |
| `attrs.ttfc_on_span` | pass | pass | pass | gen_ai.response.time_to_first_chunk on the provider-call span | time to first chunk on 93 provider calls (Relay 87) |
| `aux.no_orphan_traces` | pass | pass | pass | No trace of ours is rooted at a model call | 0 of 33 traces rooted at a model call |
| `aux.call_role_set` | pass | pass | pass | Auxiliary calls carry hermes.call_role = auxiliary:&lt;task&gt; | 12 of 12 auxiliary calls carry their call role |
| `tokens.per_scenario_ge_relay` | pass | pass | pass | In every scenario both sides recorded, our provider-call tokens are at least Relay's | tokens &gt;= Relay's in all 28 scenarios (26 equal) |
| `coverage.approval_compared` | pass | skipped | skipped | Both approval scenarios reached an approval prompt and both sides recorded the turn | 2 approval scenarios compared |
| `coverage.compaction_compared` | pass | skipped | skipped | The compaction scenario compacted and both sides recorded its compression call | 5 compression calls (Relay 5) |
| `coverage.mcp_compared` | skipped | skipped | skipped | An MCP tool call is recorded by both sides | no MCP scenario in parity/scenarios.json yet; no MCP tool span to compare |
| `subagent.child_session_span` | pass | skipped | skipped | A sub-agent is a child invoke_agent hermes.session (surface subagent) in the parent's trace | 3 child session spans (Relay 3) |
| `subagent.model_calls_complete` | pass | skipped | skipped | Every sub-agent's model calls are recorded under it | 6 model calls under 3 sub-agents (Relay 0) |
| `subagent.tokens_ge_relay` | pass | skipped | skipped | Tokens recorded in sub-agent scenarios are at least Relay's | 160801 tokens (Relay 116444) |
| `scope.gateway_two_turns_one_trace[session]` | skipped | pass | skipped | trace_scope: session puts a two-turn gateway session in one trace | needs the trace_scope: session variant (this export: turn) |
| `scope.turn_default_unchanged` | pass | skipped | pass | With the default trace_scope each gateway turn is its own trace | 2 turns in 2 traces |
| `logs.chunk_records[opt-in]` | skipped | skipped | pass | logs.events.stream_chunks emits trace-correlated llm.chunk records | needs the logs.events.stream_chunks variant, which was off |
| `logs.mark_names_match` | pass | skipped | skipped | Relay's log marks (other than llm.chunk) appear as our event names | all 2 Relay marks present |
| `logs.events_bool_accepted` | pass | pass | pass | logs.events: true is accepted as \{enabled: true\} | logs.events: true turns events on |
| `logs.trace_correlated` | pass | pass | pass | Our session-attributed log records and events carry a trace id | 815 of 815 session records have a trace id |
| `metrics.relay_set_is_subset` | pass | pass | pass | Every metric Relay exports is also one of ours | all 1 Relay metrics present |
| `metrics.ttfc_labels_match` | pass | pass | pass | Our time-to-first-chunk metric has Relay's label keys | all 6 Relay labels present |
| `redaction.api_key_absent` | pass | skipped | skipped | The made-up API key in a prompt is redacted everywhere | the test API key appears 0 times in our export (Relay: 6) |
| `redaction.password_absent` | pass | skipped | skipped | A password=... value in a prompt is redacted everywhere | the test password appears 0 times in our export (Relay: 6) |
| `resource.service_name_configurable` | pass | pass | pass | service_name / HERMES_OTEL_SERVICE_NAME set service.name | service.name is the configured 'hermes-otel-parity' |
| `sink.documented_or_built` | pass | pass | pass | A JSONL event file: built (file_sink) or the Collector's file exporter documented | the Collector's file exporter is documented |
| `harness.baseline_recorded` | pass | pass | pass | A baseline report covering every check is committed | 2026-12-13-baseline-1.35.0.json covers all 57 checks |
| `harness.fixture_mode` | pass | pass | pass | A committed fixture loads with both sides' spans | fixture 2026-12-13-2.0 loads (208 and 186 spans) |
| `ui.relay_trace_tokens_nonzero` | pass | pass | pass | Relay trace rows show tokens (&gt; 0) when the trace's model calls report them | 64 of 64 Relay rows |
| `ui.relay_trace_model_present` | pass | pass | pass | Relay trace rows name the model | 64 of 64 Relay rows |
| `ui.relay_prompt_preview` | pass | pass | pass | Relay trace rows carry the user's prompt (not Relay's scope input) | 64 of 64 Relay rows |
| `cli.stats_counts_relay_turns` | pass | pass | pass | otel.py stats counts Relay's turns, sessions and tokens | turns 35 · sessions 34 · tokens 975406 |
| `ui.relay_span_kinds_classified` | pass | pass | pass | Every Relay span has a kind, none 'other' (both projections) | 616 of 616 Relay spans classified |
| `ui.relay_io_panes_filled` | pass | pass | pass | Relay model-call and tool spans fill the inspector's input and output panes | 303 of 303 call and tool spans have both panes |
| `live.tokens_match_chat_spans` | pass | pass | pass | The live summary's tokens per trace equal its main-loop model calls' | 31 of 31 traces match their model calls |
| `live.turn_cards_match_backend` | fail | pass | pass | A backend's trace row reads the same tokens, model and session as the local store's | 32 of 33 rows match the live summary |
| `ui.relay_sessions_listed` | pass | pass | pass | The Sessions view lists Relay's traces (the trace stands in for the session) | 34 sessions from 34 rows |
| `ui.metrics_scoped_to_service` | pass | pass | pass | A source's metrics are its own service's, not every service in the org | the Relay source sums only nemo-relay's points (7, not 1007) |
| `ui.relay_log_rows_have_text` | pass | pass | pass | Every Relay log row has a message or an event name to show | 5180 of 5180 rows have text |
| `ui.logs_stream_default` | pass | pass | pass | An OpenObserve entry's logs stream defaults to its stream_name | stream_name: nemorelay reads logs from nemorelay |
| `tools.otel_py_tree_renders` | pass | pass | pass | otel.py trace renders both sides with kinds, call tokens and a token total | 97 of 97 trees show call tokens and the total |
| `tools.dashboard_verify_pass` | pass | pass | pass | The dashboard-verify harness asserts the 2.0 span names, not 1.x | no 1.x span-name literals in 2 harness files (the live run is separate) |
| `ui.compat_table_all_pass` | fail | pass | pass | Every row of the UI compatibility table passes on this export | 1 of 13 rows fail |

[//]: # (generated:parity-checks:end)

How to read the failures:

- `sink.documented_or_built` failed on every run until this page documented the Collector's file exporter ([An event file](#an-event-file) below). The report above is the final run's export rescored with this page in place; every other check has the result it had when the run was first scored (`2026-12-13-c7cc726.json`), and the measures are unchanged.
- `live.turn_cards_match_backend` compares the OpenObserve adapter's trace rows with the Dashboard's local store for the same traces. One row named no model where the local store named one: a session span opened by an auxiliary call with no turn open (a compression pass Hermes cancelled), which carried no model on its root. Commit `f100fa8` gives such session spans the call's model; the run was recorded shortly before it, and no live run has been made since. `ui.compat_table_all_pass` fails because it includes that row.
- `skipped` means the check could not be evaluated from that run, with the reason in the Observed column: no MCP scenario exists yet, and the `[session]` and `[opt-in]` checks need their variant.

### Measured

Per side, over every scored scenario of the full run. The 1.35 columns are hermes-otel 1.35 and Relay on the first recording of 2026-12-13, which scored fewer scenarios, so compare the columns within a run rather than across runs. `secrets_found` counts the occurrences of the made-up API key and password from the `secret-in-prompt` scenario anywhere in the export.

[//]: # (generated:parity-measures:start)

| Measure | 2.0 hermes-otel | 2.0 Relay | 1.35 hermes-otel | 1.35 Relay |
|---|---|---|---|---|
| spans | 350 | 325 | 107 | 125 |
| traces | 33 | 34 | 16 | 15 |
| max_depth | 6 | 4 | 6 | 4 |
| span_names | 7 | 5 | 7 | 5 |
| oi_kinds | AGENT, CHAIN, GENERAL, LLM, TOOL | AGENT, CHAIN, LLM, TOOL | AGENT, GENERAL, LLM, TOOL | AGENT, CHAIN, LLM, TOOL |
| provider_calls | 108 | 101 | 42 | 35 |
| tool_spans | 62 | 59 | 21 | 18 |
| tokens | 1,019,763 | 975,406 | 306,488 | 255,630 |
| log_records | 1,566 | 5,180 | 1,432 | 6,069 |
| log_kinds | 52 | 3 | 38 | 3 |
| metric_families | 30 | 1 | 28 | 1 |
| secrets_found | 0 | 12 | 14 | 8 |

[//]: # (generated:parity-measures:end)

[//]: # (generated:parity-scenarios:start)

<details>
<summary>Spans, depth and tokens per scenario</summary>

| Scenario | spans (ours / Relay) | depth | tokens |
|---|---|---|---|
| approval-deny | 10 / 9 | 4 / 4 | 17,303 / 17,303 |
| approval-once | 10 / 9 | 4 / 4 | 17,217 / 17,217 |
| bad-model | 6 / 6 | 4 / 4 | 0 / 0 |
| big-prompt | 7 / 7 | 4 / 4 | 32,261 / 32,261 |
| compaction | 44 / 41 | 4 / 4 | 242,951 / 242,951 |
| cron-job | 7 / 7 | 4 / 4 | 16,568 / 16,568 |
| file-write-edit | 10 / 10 | 4 / 4 | 25,903 / 25,903 |
| gateway-concurrent | 21 / 21 | 4 / 4 | 43,232 / 43,232 |
| gateway-single | 9 / 9 | 4 / 4 | 16,912 / 16,912 |
| gateway-two-turns | 13 / 12 | 4 / 4 | 25,349 / 25,349 |
| long-output | 7 / 7 | 4 / 4 | 35,416 / 35,416 |
| oneshot-plain | 4 / 4 | 4 / 4 | 8,208 / 8,208 |
| oneshot-tool | 7 / 7 | 4 / 4 | 16,542 / 16,542 |
| parallel-tools | 9 / 9 | 4 / 4 | 17,104 / 17,104 |
| plain-chat | 4 / 4 | 4 / 4 | 8,269 / 8,269 |
| reasoning | 4 / 4 | 4 / 4 | 8,269 / 8,269 |
| resume-three-turns | 15 / 15 | 4 / 4 | 33,087 / 33,087 |
| secret-in-prompt | 7 / 7 | 4 / 4 | 16,933 / 16,933 |
| single-tool | 7 / 7 | 4 / 4 | 16,665 / 16,665 |
| skill-use | 12 / 11 | 4 / 4 | 25,626 / 25,626 |
| subagent-one | 26 / 21 | 6 / 4 | 105,237 / 89,377 |
| subagent-two | 24 / 14 | 6 / 4 | 55,564 / 27,067 |
| todo-tool | 31 / 31 | 4 / 4 | 98,639 / 98,639 |
| tool-error | 7 / 7 | 4 / 4 | 16,606 / 16,606 |
| tool-loop | 22 / 22 | 4 / 4 | 60,269 / 60,269 |
| tool-sequence | 13 / 13 | 4 / 4 | 34,026 / 34,026 |
| unicode | 4 / 4 | 4 / 4 | 8,804 / 8,804 |
| web-fetch | 7 / 7 | 4 / 4 | 16,803 / 16,803 |

</details>

[//]: # (generated:parity-scenarios:end)

## Documented differences

Where the two exports of the same turns differ on purpose, or because one side cannot see what the other sees. The list is `parity/differences.json`, as embedded in the report. A check that fails for a reason listed here still fails; the list explains, it does not excuse.

[//]: # (generated:parity-differences:start)

| Difference | Which side has more | What differs | Why |
|---|---|---|---|
| `truncated-provider-attempt` | NeMo Relay | A provider response Hermes cuts off at max_tokens (finish_reason length) and retries: Relay's chat span has its usage, output and time to first chunk; ours ends as hermes.span.ended_by superseded, status UNSET, with no usage, output or TTFC. Seen once, on big-prompt in the first full run of 2026-12-13 (Relay 20638 in / 16384 out on that attempt; the scenario's tokens 85323 ours vs 122345 Relay); the final run's big-prompt had no truncated attempt. | Hermes's truncation recovery (agent/turn_truncation.py) runs before the response intake that fires post_api_request and fires no hook of its own, so no plugin hears how the attempt ended. Relay reads the provider response itself. When it happens, status.never_unset, attrs.ttfc_on_span, tokens.per_scenario_ge_relay and ui.relay_io_panes_filled fail on that scenario. |
| `oversized-request-payload` | NeMo Relay | On a long tool loop (todo-tool re-run, 2026-12-13: the last two of 24 calls, 48 messages) ours has no gen_ai.tool.definitions and no gen_ai.request.max_tokens on the chat span; Relay has both. | Hermes hands pre_api_request a sanitised copy of the request and replaces an oversized one with a preview, so the tools and the body's max_tokens are not in it; the agent's own max_tokens kwarg is None when the provider default applies. Relay reads the request it sends. When it happens, attrs.tool_definitions and attrs.max_tokens fail on that scenario. |
| `subagent-model-calls` | hermes-otel | A delegated sub-agent: ours has the child's session &gt; turn &gt; logical call &gt; chat and its tools under the parent's turn; Relay has the child's session and turn and nothing under them. Ours counts the children's tokens: subagent-one 105237 vs 89377, subagent-two 55564 vs 27067 (24 vs 14 spans, depth 6 vs 4). | Relay's runtime does not record the child agent's model calls; the plugin does (#734). |
| `rotated-session-traces` | hermes-otel | A turn in which Hermes rotates the session (compaction with in_place false): Relay starts a new trace per child session, with chat and tool spans directly under a new session root and no turn (compaction: 4 traces, 41 spans); ours keeps every call in the one turn (1 trace, 44 spans), the compression calls as auxiliary:compression logical calls in it. | Relay opens a scope per session id; the plugin keys the turn by the session it started under and follows rotated_from. tree.names_match takes Relay's edges only from traces that have a turn. |
| `one-trace-per-turn` | hermes-otel | A gateway session with two turns: ours is two traces, each with its own session span (default trace_scope turn), 13 spans; Relay is one trace with one session span and two turns, 12 spans. | The default keeps a long-lived gateway session from becoming one unbounded trace. With trace_scope: session (the session variant run) ours is one trace too and the span counts match (38 / 38 over its four scenarios). |
| `plugin-only-spans` | hermes-otel | hermes.approval &lt;pattern&gt; on approval-deny and approval-once (10 vs 9 spans each) and hermes.skill &lt;name&gt; on skill-use (12 vs 11) are ours only. | Relay records the approval and the skill load as attributes or a mark, not spans. |
| `status-on-scope-spans` | hermes-otel | Session, turn and logical-call spans are OK or ERROR on ours (0 of 350 spans UNSET) and UNSET on Relay. | The plugin sets the outcome it knows on every span it ends (#729); Relay sets a status only on calls and tools. |
| `usage-rollups` | hermes-otel | Ours carries gen_ai.usage.* on the turn and session spans (the turn's sums); Relay's scope spans carry none. | Roll-ups let a backend show a turn's tokens without summing its children. On a backend with root_usage: false the exporter strips them from session and turn spans, so a backend that sums every span counts each call once. |
| `skipped-compaction-mark` | NeMo Relay | Relay sends a compaction.attempt mark for a compaction it skipped; ours has no counterpart. A committed compaction is a `compaction` record on both sides (3 each in the final run). | Hermes fires post_compaction only for a committed compaction and no hook for a skipped one; logs.mark_names_match lists such marks under no_hermes_hook. |
| `stream-chunks` | NeMo Relay | llm.chunk: Relay sends one mark per provider chunk by default (5176 in the final run, 364 in the chunks variant); ours only with logs.events.stream_chunks: true, one per text delta Hermes's stream observer delivers (31 in the chunks variant). | Hermes's on_stream_delta reports the text after scrubbing, not each provider chunk, and reasoning deltas only with plugins.stream_reasoning_deltas; per-chunk records are opt-in because a long reply is hundreds of them. |
| `logs-and-metrics` | hermes-otel | Ours sends Hermes's own log lines by logger plus structured events (52 kinds, 1566 records) and 30 metric families; Relay sends its marks and llm.chunk (3 kinds, 5180 records) and 1 metric family. | The plugin bridges Hermes's Python logging and records its own instruments; Relay exports what its runtime marks. |
| `secrets-in-export` | NeMo Relay | The secret-in-prompt probes: 0 found in our export, 12 in Relay's (the API key 6 times, the password 6 times). | The plugin redacts span attributes and log bodies with Hermes's redactor before export; Relay exports the prompt as given. |
| `file-sink` | NeMo Relay | Relay can write its records to a local file itself (ATOF, its own event schema). hermes-otel has no built-in file sink; the NeMo Relay guide documents the OpenTelemetry Collector's file exporter (docker-compose/collector, COLLECTOR_TARGET=file), which writes the plugin's spans, metrics and logs as OTLP-JSON lines. | A file sink in the plugin would duplicate what the Collector already does and would need rotation, retention and its own format; the plugin sends OTLP and leaves storage to whatever receives it (#740). The file is OTLP JSON, one export batch per line, not ATOF's schema, so tools that read ATOF do not read it. |
| `openobserve-cost-columns` | neither | OpenObserve adds gen_ai_usage_cost / gen_ai_usage_cost_status to every chat span on both sides, and fills in gen_ai_usage_*_tokens on a chat span sent without usage. | OpenObserve's own derivation at ingest, not either sender's. The parity model drops the filled-in token columns when Phoenix shows the span with no usage; the cost columns are kept on both sides. |

[//]: # (generated:parity-differences:end)

## What hermes-otel adds

Everything below is in hermes-otel's export and not in Relay's. The measured counts are in the table above.

- **Metrics.** Relay sends one metric family, `gen_ai.client.operation.time_to_first_chunk`. hermes-otel sends that one with the same labels, plus token usage, operation and tool durations, cost, sessions, turns, sub-agents, skills, approvals, retries and prompt-cache instruments. See the [metrics reference](/reference/metrics).
- **Logs.** Hermes's own Python log lines, by logger, each with the trace id of the turn it belongs to, and structured events (`logs.events: true`) for turns, tool calls, sessions, sub-agents, compaction and skill loads. Relay's log records are its marks and one `llm.chunk` record per streamed chunk. See [Logs and events](/configuration/logs).
- **A sub-agent's model calls.** Relay records the child agent's session and turn spans but not its model calls or tools, so its token totals for a run with sub-agents are short by the child's work. hermes-otel records the child's whole subtree under the parent's turn, and sums it on the child's session span (`hermes.subagent.usage.*`).
- **Redaction by default.** Span attributes, log bodies and the local store go through Hermes's own redactor plus a pass for `password=`-style pairs before export. Relay exported the test prompt's key and password as given; it has a `pii_redaction` component, which the harness did not configure, so this compares the defaults. See [Privacy](/configuration/privacy).
- **Approval and skill spans.** `hermes.approval <pattern>` covers the time a dangerous command waits for a human, and `hermes.skill <name>` the time a loaded skill is in use. Relay records the approval as attributes and the skill load as a mark.
- **A status on every span.** Session, turn and logical-call spans end `OK` or `ERROR`; Relay leaves them `UNSET` and sets a status only on model calls and tools. A failed tool call is `ERROR` on hermes-otel's side.
- **Roll-ups.** The turn and session spans carry the turn's token and cost totals, so a backend can show a turn's tokens without summing its children.
- **Session ids on every span** (`session.id`, `gen_ai.conversation.id`), so a backend can group turns into sessions.
- **The Dashboard tab and the Desktop page**, which read traces, metrics and logs back from more than twenty backends, Relay's data included (below). See [Dashboard](/dashboard) and [Desktop](/desktop).
- **Per-profile configuration.** Each Hermes profile has its own `hermes_otel.yaml`; Relay's file applies to the whole process.

## What NeMo Relay has that hermes-otel does not

- **`gen_ai.response.id` on model calls.** Relay reads the provider response itself. Hermes does not pass the response id to the `post_api_request` hook, so no plugin can record it. `attrs.chat_keys_superset` lists it under `hook_gaps`.
- **A mark for a skipped compaction.** Relay sends `compaction.attempt` when Hermes considers compacting and does not. Hermes fires `post_compaction` only for a compaction that happened and no hook for a skipped one. A compaction that happens is a `compaction` record on both sides.
- **The outcome of a response cut off at `max_tokens`.** When Hermes truncates a response and retries, Relay's `chat` span has the attempt's usage and output; hermes-otel's ends as superseded, without them, because Hermes's truncation recovery fires no hook (`truncated-provider-attempt` above).
- **Tool definitions and `max_tokens` on very long tool loops.** Hermes hands `pre_api_request` a preview instead of the request once the request is very large, so the plugin does not see them there (`oversized-request-payload` above).
- **Per-chunk records by default.** Relay sends one `llm.chunk` mark per provider chunk. hermes-otel sends one per text delta only with `logs.events.stream_chunks: true`, because a long reply is hundreds of records.
- **An event file of its own.** Relay can write its records to a local file in its own event format (ATOF) and trajectories (ATIF). hermes-otel has no built-in file output; the next section shows how to get an equivalent file of OTLP data from the Collector.

## An event file {#an-event-file}

hermes-otel deliberately has no built-in file sink. The plugin sends OTLP and leaves storage to whatever receives it; a file writer inside the plugin would repeat what the OpenTelemetry Collector already does, with rotation and retention to maintain. To keep a local file of everything the plugin exports, put the Collector in front of it and use the Collector's `file` exporter (collector-contrib; alpha for traces, metrics and logs).

The repository's Collector stack has this as a target:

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
capture_logs: true
```

The target file, `docker-compose/collector/targets/file.yaml`, merged on top of the stack's base config (which defines the `otlp` receiver and the `memory_limiter` and `batch` processors):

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

For a Collector of your own, the whole configuration is the same exporters with a receiver and the pipelines' `receivers: [otlp]`:

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: localhost:4318
processors:
  batch: {}
# exporters: as above, with paths of your choice
service:
  pipelines:
    traces:  {receivers: [otlp], processors: [batch], exporters: [file/traces]}
    metrics: {receivers: [otlp], processors: [batch], exporters: [file/metrics]}
    logs:    {receivers: [otlp], processors: [batch], exporters: [file/logs]}
```

What the files hold, and how they differ from Relay's ATOF file:

- **OTLP JSON, one export batch per line.** Each line is one JSON object of the OTLP export request (`{"resourceSpans": [...]}`, `{"resourceMetrics": [...]}` or `{"resourceLogs": [...]}`), so one line can hold many spans or records. Any OTLP-JSON reader can load it, and the Collector's `otlpjsonfile` receiver can replay it into a backend. It is not ATOF's schema; a tool that reads ATOF does not read it.
- **Everything the plugin exports**, after redaction: spans, metrics and logs, not only lifecycle events.
- **Rotation and retention** are the exporter's settings: `rotation` (size-based, `max_megabytes`, `max_backups`, `max_days`), `flush_interval`, and `group_by` to write one file per value of a resource attribute such as `service.name`. `append: true` cannot be combined with `rotation`. The exporter's [README](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/exporter/fileexporter) has every option.
- **Another process.** The file is written by the Collector, not by Hermes; if the Collector is down, the plugin's exports to it fail and the plugin's `debug.log` says so.

The configuration follows the file exporter's README in collector-contrib; it has not been run through the Collector image's `validate` command in this repository. See [Collector](/backends/collector) for the stack's other targets.

## Reading Relay's data in the Dashboard

The [Dashboard tab](/dashboard) and the [Desktop page](/desktop) read from a backend through an adapter, so they show spans that hermes-otel did not write. Point a backend entry at Relay's stream or project:

```yaml
# hermes_otel.yaml
backends:
  - type: openobserve
    name: nemo-relay-openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    user: root@example.com
    password_env: OPENOBSERVE_PASSWORD
    stream_name: nemorelay      # the stream Relay's traces go to; logs are read from it too
```

The `ui.*`, `cli.*` and `tools.*` rows of the results table score this: they run the OpenObserve and Phoenix adapters, the local store and `otel.py` over Relay's data and over hermes-otel's. With Relay's data the trace list shows each trace's model, prompt preview and token total (Relay puts no totals on its root, so the reader sums its model calls); the waterfall classifies every Relay span and fills the input and output panes; the Sessions view lists each Relay trace as a session of its own, because Relay's spans carry no session id; the metrics view charts only the configured service; and every Relay log row has text to show.

A NeMo Relay trace list read from OpenObserve:

![The Dashboard's trace list reading NeMo Relay's OpenObserve stream](/img/nemo-relay/relay-oo-traces.jpg)

A two-turn gateway session from NeMo Relay (one trace, two turns), read from OpenObserve:

![A NeMo Relay trace in the Dashboard waterfall](/img/nemo-relay/relay-oo-waterfall.jpg)

The same Dashboard reading Relay's Phoenix project:

![The Dashboard's trace list reading NeMo Relay's Phoenix project](/img/nemo-relay/relay-phoenix-traces.jpg)

A hermes-otel 2.0 trace from the same run, for comparison:

![A hermes-otel 2.0 trace in the Dashboard waterfall](/img/nemo-relay/hermesotel-oo-waterfall.jpg)

The waterfall folds a logical call that holds a single `chat` attempt into that `chat` row, on both sides, so these screenshots show no `hermes.logical_llm_call` rows.

## Running both

They do not conflict: both were on for every parity run, and every turn was recorded by both. Three things to know:

- **Keep them apart in the backend.** Give Relay its own `service_name` and its own Phoenix project or OpenObserve stream. hermes-otel reports `service.name=hermes-agent` unless `service_name`, `OTEL_SERVICE_NAME` or `resource_attributes` says otherwise (see [Configuration](/configuration/yaml)); the parity runs set it to `hermes-otel-parity`.
- **Do not set `OTEL_EXPORTER_OTLP_ENDPOINT`** (or the per-signal forms) in the environment. In the 1.35 experiment Relay added a GenAI exporter of its own when it saw them, and `OTEL_EXPORTER_OTLP_HEADERS` made Relay skip the endpoints in its file.
- **You pay twice:** two exporters, and in Relay's case a log record per streamed chunk.

A minimal Relay file for Phoenix and OpenObserve:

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
service_name = "hermes-relay"

[components.config.opentelemetry.endpoints.resource_attributes]
"openinference.project.name" = "hermes-relay"

# OpenObserve: GenAI names
[[components.config.opentelemetry.endpoints]]
type = "gen_ai"
endpoint = "http://localhost:5080/api/default/v1/traces"
transport = "http_binary"
service_name = "hermes-relay"

[components.config.opentelemetry.endpoints.header_env]
"Authorization" = "OO_BASIC"      # an env var holding "Basic <base64 user:password>"

[components.config.opentelemetry.endpoints.headers]
"stream-name" = "nemorelay"
```

`hermes doctor` has a "NeMo Relay Plugins" section that says whether the file was found and applied. The harness's own Relay file is `parity/setup_home.py`'s `relay-plugins.toml`.

### One trace per session, as Relay groups it

Relay's root is a session object, so a gateway session with two turns is one Relay trace. hermes-otel's default, `trace_scope: turn`, makes each turn its own trace (each with its own `invoke_agent hermes.session` root), so a long-lived gateway session does not become one unbounded trace and each turn is exported as soon as it ends. To group exactly as Relay does:

```yaml
# hermes_otel.yaml
trace_scope: session
session_idle_timeout_ms: 1800000   # end an idle session span after 30 minutes (the default)
```

The `session` variant run scores `scope.gateway_two_turns_one_trace[session]` with this setting. The session span ends when Hermes ends the session, at process exit or after the idle timeout, and a backend shows the root and its totals only then. See [Trace scope](/architecture/span-hierarchy#trace-scope).

## Configuring backends: Relay and hermes-otel side by side

Relay and hermes-otel each have their own exporter configuration: Relay reads its `plugins.toml`, hermes-otel reads `hermes_otel.yaml`. Relay's file names where it **sends**; hermes-otel's file also says where it **reads** (the Dashboard, the Desktop page, `otel.py`). With [read and write modes](/configuration/read-write-modes) one hermes-otel entry can read what Relay writes and export nothing (`mode: read_only`), or the two can write side by side.

Every Relay key below is one the experiment's working file (`experiments/nemo-relay/relay-plugins.example.toml`) or the parity harness's file uses. Phoenix and OpenObserve were run that way in every parity run; the Jaeger and Langfuse rows use the same keys with another endpoint and **were not run**.

| Backend | Relay `plugins.toml` endpoint | hermes-otel entry | Tested |
|---|---|---|---|
| Phoenix | `type = "openinference"`, `endpoint = "http://localhost:6006/v1/traces"`, project in `resource_attributes` | `type: phoenix`, `project_name:` Relay's project | yes |
| OpenObserve | `type = "gen_ai"`, `endpoint = "http://localhost:5080/api/default/v1/traces"`, `header_env` Authorization, `headers` stream-name | `type: openobserve`, `stream_name:` Relay's stream | yes |
| Jaeger | `type = "gen_ai"`, `endpoint = "http://localhost:4318/v1/traces"` | `type: jaeger`, `query_port: 16686` | no |
| Langfuse | `type = "gen_ai"`, `endpoint = "http://localhost:3000/api/public/otel/v1/traces"`, `header_env` Authorization | `type: langfuse`, `public_key` / `secret_key` | no |

Relay's side, for the two that were run (the header value is an environment variable holding `Basic <base64 user:password>`, because Relay does not expand `${VAR}` in the file):

```toml
[[components.config.opentelemetry.endpoints]]
type = "openinference"
endpoint = "http://localhost:6006/v1/traces"
transport = "http_binary"
service_name = "nemo-relay-arm"
[components.config.opentelemetry.endpoints.resource_attributes]
"openinference.project.name" = "parity-nemo-relay"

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

hermes-otel reading those, writing nothing to them:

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

For Jaeger, Relay sends to the OTLP port and hermes-otel reads the query API on another port, so the entry names it: `query_port: 16686`.

### `relay_config`: reuse Relay's file

`relay_config: true` (or a path) makes the readers add one `read_only` entry per trace endpoint in Relay's file, named `relay-<type>-<n>`, so the two endpoints above need no `backends:` entries at all. The file is found as Hermes points Relay at it: `HERMES_NEMO_RELAY_PLUGINS_TOML` (which `hermes migrate relay` writes to the profile's `.env`), then `~/.config/nemo-relay/plugins.toml` (or under `$XDG_CONFIG_HOME`), then `/etc/nemo-relay/plugins.toml`.

- The backend type is inferred from the endpoint only where the query API shares the OTLP host and port: Phoenix (`:6006`), OpenObserve (`/api/<org>/…` or `:5080`), Langfuse (`/api/public/otel`) and Uptrace (`:14318`). Any other endpoint, a Collector or Jaeger on `:4318` for one, is listed in the Settings and About views as **type not inferred**, with a note to add a `read_only` entry by hand.
- `header_env` is resolved from the environment of the process that reads (the dashboard, the CLI). An OpenObserve `Basic` header becomes the adapter's user and password; a `stream-name` header becomes `stream_name`; a Phoenix `openinference.project.name` becomes `project_name`; Relay's `service_name` becomes the entry's; when Relay's file sets none, the entry reads `unknown_service`, Relay's own default (`OpenTelemetryEndpointConfig` in nemo_relay 0.11.3), never hermes-otel's service. When an OpenObserve metric comes back empty but its stream holds samples of other services, the chart and `otel.py metrics` name those services so a wrong `service_name` shows. A variable that is not set is named in the view. No credential is shown.
- Nothing is exported to these entries: they never reach the export pipeline.
- Only one file is read. Relay itself merges `/etc/nemo-relay/plugins.toml` over the user file; `relay_config` reads the first it finds. If `OTEL_EXPORTER_OTLP_HEADERS` is set, Relay ignores the endpoints in its file, and these entries then point where Relay is not sending.
- Plugins run in the Hermes process with no sandbox (`plugins.isolation: in_process` by default), so reading the file needs no extra permission. It needs Python 3.11 (`tomllib`), which every Hermes release requires.

Read with `relay_config` against the parity run's Relay data in the local Phoenix and OpenObserve (2026-12-14), the Traces view listed Relay's traces from both, each card with the model and a token total summed from the model calls (`hermes.card.usage_source = model_calls`; the same 68 099 input tokens from both backends for one three-call trace); the detail showed every span (`hermes.session`, `openai.chat_completions`, `terminal` in Phoenix; `invoke_agent hermes.session`, `chat …`, `execute_tool terminal` in OpenObserve) with tokens on each model call. What is missing: no cost (Relay records none), no session id on any span (the Sessions view shows each trace as a session of its own), and Phoenix serves no metrics or logs to the readers. On the OpenObserve entry the log search returned rows carrying the Relay trace ids, and the metric list answered from the same organisation.

## Reproducing the numbers

Everything above comes from the harness in `parity/`. With the local Phoenix and OpenObserve compose stacks up, `hermes` on the `PATH` and an NVIDIA API key (see the [parity harness](/development/parity) page):

```bash
make parity-run                 # all 28 scenarios through one Hermes, both instrumentations on
make parity-report              # score the export; writes parity/reports/<date>-<sha>.json and .md
make parity-run VARIANT=session && make parity-report VARIANT=session   # trace_scope: session
make parity-run VARIANT=chunks  && make parity-report VARIANT=chunks    # logs.events.stream_chunks
make parity-docs                # regenerate this page's tables from the newest report
make parity-report FIXTURE=parity/fixtures/2026-12-13-2.0   # score the committed 2.0 recording, no model
```

A run takes about fifteen minutes of model calls on one NVIDIA-hosted model, and each scenario runs once, so numbers move between runs: a model that calls a tool one more time adds spans on both sides. The comparison holds within a run, where both sides saw the same calls. `parity/reports/SUMMARY.md` compares the 1.35 baseline with the 2.0 run.

## Not covered

- No scenario uses an MCP tool or the kanban board.
- Relay's `full` endpoint type, its `pii_redaction` component and its ATOF and ATIF outputs were not run.
- One model on one provider; each scenario ran once per run.
- The record of the first comparison, made with hermes-otel 1.34 and 1.35 before 2.0, is kept in [`experiments/nemo-relay`](https://github.com/briancaffey/hermes-otel/tree/main/experiments/nemo-relay).
