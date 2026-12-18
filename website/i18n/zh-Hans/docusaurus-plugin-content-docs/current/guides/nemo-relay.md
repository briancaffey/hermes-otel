---
sidebar_position: 1
title: hermes-otel 2.0 与 NeMo Relay
description: "hermes-otel 2.0 导出与 NVIDIA NeMo Relay 0.11 相同的 span 树，并在其上补充更多数据：共同的树、对等检查及结果、已知差异、读取 Relay 的数据、同时运行两者，以及如何复现这些数字。"
---

# hermes-otel 2.0 与 NeMo Relay

Hermes Agent 自带 [NVIDIA NeMo Relay](https://hermesagent.com/docs/integrations/nemo-relay)，它可以自行导出 OpenTelemetry。hermes-otel 2.0 与 NeMo Relay 0.11（Hermes 1.0 自带的版本）兼容，体现在三个经过测量的方面：

- **相同的 trace 形状。** 相同的 span 名称、嵌套关系和 span kind，以及 Relay 放在模型调用上的每个属性，`gen_ai.response.id` 除外。Relay 的日志标记（mark）和它唯一的一个指标保留原名。为其中一份导出编写的查询或仪表盘，在另一份上同样可用。
- **两者可以同时运行。** 两者可以在同一个 Hermes 进程中同时开启。每个对等场景都是这样运行的（[同时运行两者](#running-both)）。
- **可以读取 Relay 的数据。** Hermes Desktop 和 `otel.py` 可以读取 Relay 写入的 trace（[读取 Relay 的数据](#reading-relays-data-in-desktop)）。

在共同的树之上，插件[记录得更多](#what-hermes-otel-adds)：指标、日志、子智能体的模型调用、每个 span 上的状态，以及脱敏。它不是严格的超集。有[少数内容](#what-nemo-relay-has-that-hermes-otel-does-not)只有 Relay 记录，主要是因为 Hermes 没有把它们传给任何插件钩子。

[对等测试框架](/development/parity)负责衡量这一点。它在同一个 Hermes 进程中同时开启两者，运行固定的场景，从 Phoenix 和 OpenObserve 读回两份导出，并按具名检查项打分。`make parity-docs` 根据 [`parity/reports/`](https://github.com/briancaffey/hermes-otel/tree/main/parity/reports) 中的报告生成本页的每个数字。

[//]: # (generated:parity-source:start)

- Run: one live run of every scenario (28 scored), recorded 2026-12-14T10:00:30+00:00, model `nvidia/nemotron-3.5-lightning-30b-a3b` on provider `nvidia`, hermes-otel from the 2.0 branch (its version field still read 1.35.0; the release sets 2.0.0) with NeMo Relay 0.11 in the same Hermes process.
- Report: `parity/reports/2026-12-14-d5c4baf.json`, scored at commit `891674e-dirty`.
- Config variants: `2026-12-14-72f7d8f-session.json`, `2026-12-14-72f7d8f-chunks.json`, each a run of the four variant scenarios.
- Before: `parity/reports/2026-12-13-baseline-1.35.0.json` (hermes-otel 1.35 on the `parity/fixtures/2026-12-13` recording).

[//]: # (generated:parity-source:end)

## 共同的树 {#the-shared-tree}

以下是双方记录的同一轮次，来自 fixture `parity/fixtures/2026-12-14-2.0`。`<model>` 代替模型名称。

一个包含一次工具调用的轮次：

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

一个委派给子智能体的轮次。双方都把子智能体的 `invoke_agent hermes.session` 放在父轮次之下。只有 hermes-otel 记录子智能体的模型调用和工具：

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

| Span | OpenInference kind | OTel span kind | 含义 |
|---|---|---|---|
| `invoke_agent hermes.session` | `AGENT` | `INTERNAL` | trace（链路追踪）的根。在默认的 `trace_scope: turn` 下每个轮次一个 |
| `hermes.turn` | `CHAIN` | `INTERNAL` | 一个用户轮次 |
| `hermes.logical_llm_call` | `CHAIN` | `INTERNAL` | 一个模型步骤。`hermes.call_role` 为 `primary` 或 `auxiliary:<task>` |
| `chat <model>` | `LLM` | `CLIENT` | 对提供方的一次请求。重试是同一逻辑调用下的第二个 `chat` span |
| `execute_tool <tool>` | `TOOL` | `INTERNAL` | 一次工具调用，位于轮次之下 |

Relay 的 `openinference` 端点以其他名称发送同一棵树（`hermes.session`、`openai.chat_completions`，工具使用其原名）。hermes-otel 只发送一份导出，每个 span 上同时带有两套约定。各 span 及其属性见 [Span 层级](/architecture/span-hierarchy)。

## 结果 {#results}

每个检查项在完整运行和两个配置变体上的结果，两个变体分别是 `trace_scope: session` 和 `logs.events.stream_chunks: true`。变体只运行它需要的四个场景，因此其他检查项在变体中被跳过。

`session` 变体的两项失败（gateway-two-turns 上的 `tree.depth_match` 和 `tree.span_count_per_turn`）是已知限制：测试工具在会话空闲时停止网关，会话 span 因此永远不会被导出（[限制](/reference/limitations#a-stopped-gateway-loses-an-idle-session-span)）。

[//]: # (generated:parity-headline:start)

| Report | pass | fail | skipped |
|---|---|---|---|
| hermes-otel 1.35 (baseline) | 13 | 34 | 10 |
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

如何解读失败项：

- `live.turn_cards_match_backend`：有一行 OpenObserve 记录没有模型名，而本地存储中有。该行是一个在没有打开轮次时由辅助调用打开的会话 span。提交 `f100fa8` 现在会把调用的模型赋给这类 span；本次运行记录于该提交之前。`ui.compat_table_all_pass` 失败是因为它包含了这一行。
- `skipped`：本次运行无法评估该检查项。Observed 列给出原因（尚无 MCP 场景，或该检查项需要某个变体）。

### 测量值 {#measured}

按每一方统计，覆盖完整运行中每个计分场景。1.35 的列来自更早的一次录制，场景更少：请在同一次运行内比较各列，不要跨运行比较。`secrets_found` 统计 `secret-in-prompt` 场景中的测试 API key 和密码在导出中任何位置出现的次数。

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

## 已记录的差异 {#documented-differences}

两份导出有意不同之处，或一方看不到另一方所见内容之处。来源是 `parity/differences.json`。因列出的原因而失败的检查项仍然算失败。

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

## hermes-otel 额外提供的内容 {#what-hermes-otel-adds}

- **指标。** Relay 发送一个指标族 `gen_ai.client.operation.time_to_first_chunk`。hermes-otel 以相同的标签发送它。hermes-otel 共定义 38 个 instrument，其中 34 个默认记录，另有 5 个需手动开启的主机指标。分组及关闭方式见[指标参考](/reference/metrics)。
- **日志。** Hermes 自身的 Python 日志行（每行带有所属轮次的 trace id），以及结构化事件（`logs.events: true`）。见[日志与事件](/configuration/logs)。
- **子智能体的模型调用。** Relay 只记录子智能体的会话和轮次。hermes-otel 记录子智能体的整个子树，并在子智能体的会话 span 上汇总（`hermes.subagent.usage.*`）。
- **默认脱敏。** Span 属性、日志正文和本地存储都会经过 Hermes 的脱敏器，以及一道针对 `password=` 键值对的处理。测试框架中没有配置 Relay 的 `pii_redaction` 组件，因此这里比较的是默认行为。见[隐私](/configuration/privacy)。
- **审批和技能 span：** `hermes.approval <pattern>` 和 `hermes.skill <name>`。Relay 把它们记录为属性或标记。
- **每个 span 都有状态。** Relay 让会话、轮次和逻辑调用 span 保持 `UNSET`。
- **汇总值。** 轮次和会话 span 带有该轮次的 token 和费用总计。
- **每个 span 都有会话 id**（`session.id`、`gen_ai.conversation.id`）。
- **Hermes Desktop**，它从本地存储和后端读回 trace、指标和日志，包括 Relay 的数据（[见下文](#reading-relays-data-in-desktop)）。
- **按配置档（profile）配置。** 每个 Hermes 配置档有自己的 `hermes_otel.yaml`。Relay 的文件作用于整个进程。

## NeMo Relay 有而 hermes-otel 没有的内容 {#what-nemo-relay-has-that-hermes-otel-does-not}

| Relay 有 | hermes-otel 为何没有 |
|---|---|
| 模型调用上的 `gen_ai.response.id` | Hermes 不把响应 id 传给 `post_api_request`，因此任何插件都无法记录它 |
| 跳过的压缩对应的 `compaction.attempt` 标记 | Hermes 只在压缩实际发生时触发 `post_compaction`。已提交的压缩在双方都是一条 `compaction` 记录 |
| 在 `max_tokens` 处被截断并重试的响应的用量和输出 | Hermes 的截断恢复不触发任何钩子。hermes-otel 的 `chat` span 以 superseded 结束 |
| 超长工具循环中的工具定义和 `max_tokens` | 请求过大时，Hermes 传给 `pre_api_request` 的是预览 |
| 默认每个提供方分块一个 `llm.chunk` 标记 | hermes-otel 只在 `logs.events.stream_chunks: true` 时发出 `llm.chunk`，每个文本增量一条（[开销](/configuration/logs)） |
| 自己的事件文件（ATOF）和轨迹（ATIF） | 没有内置的文件输出。请使用 Collector（[下一节](#an-event-file)） |
| 网关停止时空闲会话的会话 span，仅在 `trace_scope: session` 时 | Hermes 在强制退出前会刷新 Relay，但没有为插件提供相应的钩子（[限制](/reference/limitations)）。默认的 `trace_scope: turn` 不受影响 |

## 取舍 {#trade-offs}

Relay 运行在 Hermes 内部，自己读取每个请求和响应。hermes-otel 是插件，只能看到 Hermes 传给钩子的内容。上表的差异由此而来，插件本身的任何改动都无法弥补这些差距。

| | NeMo Relay | hermes-otel |
|---|---|---|
| 能看到 | 提供方的请求和响应 | 钩子携带的内容 |
| 指标 | 1 个指标族 | 对等运行中为 27 个指标族（[指标](/reference/metrics)） |
| 日志 | 它的标记，以及每个流式分块一条记录 | 带 trace id 的 Hermes 日志行，以及结构化事件 |
| 子智能体 | 子会话和子轮次 | 还包括子智能体的模型调用和工具 |
| 提示词中的密钥 | 原样导出，除非配置了 `pii_redaction` | 默认脱敏 |
| 配置 | 整个进程一个文件 | 每个 profile 一个文件、本地存储、Hermes Desktop |

插件额外记录的内容有代价：

- **数据更多。** 后端要存储更多的 span、指标序列和日志记录。可以用 `disable_spans`、`disable_metrics`、`logs.capture: false` 和 `content_capture` 减少。
- **默认记录完整提示词。** `content_capture: full` 记录每条提示词和回复（[隐私](/configuration/privacy)）。
- **在有委派的轮次上，token 总数与 Relay 不同。** 插件统计子智能体的调用，Relay 不统计：两个子智能体场景合计 249,535 对 54,820 个 token。
- **汇总值可能被重复计数。** 轮次 span 和会话 span 带有该轮次的总数。如果后端会对每个 span 求和，请在该后端条目上设置 `root_usage: false`。
- **对齐的是 Relay 0.11。** 之后的 Relay 版本可能更改 span 名称。[对等测试框架](/development/parity)用于发现这种偏差。

## 事件文件 {#an-event-file}

hermes-otel 没有内置的文件 sink。它发送 OTLP；OpenTelemetry Collector 的 `file` 导出器（collector-contrib，alpha）把数据写入磁盘并支持轮转。仓库的 Collector 栈把它作为一个 target：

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

target 文件 `docker-compose/collector/targets/file.yaml` 会合并到栈的基础配置之上（`otlp` 接收器，以及 `memory_limiter` 和 `batch` 处理器）：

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

如果使用自己的 Collector，请使用相同的导出器，并在每个 pipeline 中加上 `receivers: [otlp]`。

文件内容：

- **OTLP JSON，每行一个导出批次。** 一行是一个 OTLP 导出请求（`{"resourceSpans": [...]}` 等）。Collector 的 `otlpjsonfile` 接收器可以把它重放到后端。它不是 ATOF；读取 ATOF 的工具无法读取它。
- **插件导出的全部内容**，在脱敏之后。
- **轮转和保留**是导出器的设置（`rotation`、`flush_interval`、`group_by`）。`append: true` 不能与 `rotation` 同时使用。见该导出器的 [README](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/exporter/fileexporter)。
- **写文件的是 Collector，不是 Hermes。** 如果 Collector 停止运行，导出会失败，插件的 `debug.log` 会记录这一点。

此配置依据该导出器的 README 编写，未用 Collector 的 `validate` 命令检查过。栈的其他 target 见 [Collector](/backends/collector)。

## 在 Desktop 中读取 Relay 的数据 {#reading-relays-data-in-desktop}

[Hermes Desktop](/desktop) 通过适配器读取后端，因此能显示并非 hermes-otel 写入的 span。把一个 `read_only` 条目指向 Relay 的 stream 或 project（[见下文](#configuring-backends-relay-and-hermes-otel-side-by-side)），或使用 [`relay_config`](#relay_config-reuse-relays-file)。

对于 Relay 的数据：

- trace 列表显示每个 trace 的模型、提示词和 token 总计（由模型调用求和得出，因为 Relay 的根 span 没有总计）；
- 瀑布图为每个 Relay span 分类，并填充输入和输出窗格；
- 会话视图把每个 trace 列为一个独立会话，因为 Relay 的 span 不带会话 id；
- 没有费用，因为 Relay 不记录费用；
- Phoenix 不向读取器提供指标或日志。

上面的 `ui.*`、`cli.*` 和 `tools.*` 检查项对此进行打分。

![在 Hermes Desktop 中通过插件读取的 Relay 写入的 trace](/img/desktop/relay-read.png)

## 同时运行两者 {#running-both}

每次对等运行中两者都处于开启状态，并记录了每个轮次。三条规则：

- **在后端中把两者分开。** 给 Relay 单独的 `service_name`，以及单独的 Phoenix project 或 OpenObserve stream。除非 `service_name`、`OTEL_SERVICE_NAME` 或 `resource_attributes` 另行设置，hermes-otel 上报 `service.name=hermes-agent`（[配置](/configuration/yaml)）。
- **不要设置 `OTEL_EXPORTER_OTLP_ENDPOINT`** 或其按信号区分的形式。Relay 看到它们时会额外添加一个自己的导出器，而 `OTEL_EXPORTER_OTLP_HEADERS` 会让 Relay 忽略其文件中的端点。
- **你要付出两份开销：** 两个导出器，以及 Relay 为每个流式分块生成的一条记录。

此设置所用的 Relay 文件见[并排配置](#configuring-backends-relay-and-hermes-otel-side-by-side)。

`hermes doctor` 有一个 "NeMo Relay Plugins" 部分，说明 Hermes 是否找到并应用了该文件。测试框架自己的 Relay 文件由 `parity/setup_home.py` 写入。

### 像 Relay 那样每个会话一个 trace {#one-trace-per-session-as-relay-groups-it}

Relay 把整个会话作为一个 trace。hermes-otel 的默认值 `trace_scope: turn` 让每个轮次成为独立的 trace，这样长时间运行的网关会话不会变成一个无限增长的 trace，并且每个轮次结束时即被导出。如需像 Relay 那样分组：

```yaml
# hermes_otel.yaml
trace_scope: session
session_idle_timeout_ms: 1800000   # end an idle session span after 30 minutes (the default)
```

这样会话 span 在 Hermes 结束会话时才结束，即进程退出时或空闲超时之后。后端只有到那时才会显示根 span 及其总计。见 [Trace 范围](/architecture/span-hierarchy#trace-scope)。

## 配置后端：Relay 与 hermes-otel 并排 {#configuring-backends-relay-and-hermes-otel-side-by-side}

Relay 读取 `plugins.toml`；hermes-otel 读取 `hermes_otel.yaml`。Relay 的文件说明它**发送**到哪里。hermes-otel 的文件还说明 Hermes Desktop 和 `otel.py` 从哪里**读取**。借助[读写模式](/configuration/read-write-modes)，hermes-otel 条目可以读取 Relay 写入的内容而不导出任何数据（`mode: read_only`）。

| 后端 | Relay `plugins.toml` 端点 | hermes-otel 条目 | 已测试 |
|---|---|---|---|
| Phoenix | `type = "openinference"`、`endpoint = "http://localhost:6006/v1/traces"`，project 放在 `resource_attributes` 中 | `type: phoenix`，`project_name:` 为 Relay 的 project | 是 |
| OpenObserve | `type = "gen_ai"`、`endpoint = "http://localhost:5080/api/default/v1/traces"`、`header_env` Authorization、`headers` stream-name | `type: openobserve`，`stream_name:` 为 Relay 的 stream | 是 |
| Jaeger | `type = "gen_ai"`、`endpoint = "http://localhost:4318/v1/traces"` | `type: jaeger`、`query_port: 16686` | 否 |
| Langfuse | `type = "gen_ai"`、`endpoint = "http://localhost:3000/api/public/otel/v1/traces"`、`header_env` Authorization | `type: langfuse`、`public_key` / `secret_key` | 否 |

"已测试"表示对等运行使用过它。Jaeger 和 Langfuse 两行使用相同的键，只是端点不同。Jaeger 在一个端口接收 OTLP，在另一个端口提供查询，因此其条目要设置 `query_port`。

两个已测试后端对应的 Relay 文件如下。Relay 不会展开文件中的 `${VAR}`，因此 `Authorization` 的值取自 `header_env` 中指定的环境变量（这里是 `OO_BASIC`，内容为 `Basic <base64 user:password>`）：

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

hermes-otel 读取这些数据，但不写入任何内容：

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

### `relay_config`：复用 Relay 的文件 {#relay_config-reuse-relays-file}

`relay_config: true`（或一个路径）会读取 Relay 的文件，并为每个 trace 端点添加一个 `read_only` 条目，命名为 `relay-<type>-<n>`。这样就不需要上面那两个条目了。这些条目只供读取器使用；不会向它们导出任何数据。

查找文件的方式与 Hermes 为 Relay 查找的方式相同，先匹配者优先：

1. `HERMES_NEMO_RELAY_PLUGINS_TOML`（`hermes migrate relay` 把它写入配置档的 `.env`）；
2. `$XDG_CONFIG_HOME/nemo-relay/plugins.toml`，或 `~/.config/nemo-relay/plugins.toml`；
3. `/etc/nemo-relay/plugins.toml`。

| Relay 设置 | 转换为 |
|---|---|
| `endpoint` | 后端类型，仅在查询 API 与 OTLP 共用主机和端口时推断：Phoenix（`:6006`）、OpenObserve（`/api/<org>/…` 或 `:5080`）、Langfuse（`/api/public/otel`）、Uptrace（`:14318`）。其他端点（Collector、`:4318` 上的 Jaeger）在 Settings 和 About 视图中显示为 **type not inferred**；请手动添加一个 `read_only` 条目 |
| `header_env` | 从读取进程（Desktop 的后端、CLI）的环境中读取。未设置的变量会在视图中列出名称。不会显示任何凭据 |
| OpenObserve `Basic` header | 适配器的用户名和密码 |
| `stream-name` header | `stream_name` |
| Phoenix `openinference.project.name` | `project_name` |
| `service_name` | 条目的 `service_name`。如果 Relay 的文件没有设置，则为 `unknown_service`（Relay 自己的默认值），绝不会是 hermes-otel 的 service |

限制：

- 只读取一个文件。Relay 自身会把 `/etc/nemo-relay/plugins.toml` 合并到用户文件之上。
- 如果设置了 `OTEL_EXPORTER_OTLP_HEADERS`，Relay 会忽略其文件中的端点，这些条目指向的就不是 Relay 实际发送的位置。
- OpenObserve 的指标按 service 过滤。当某个指标为空但 stream 中有其他 service 的数据时，图表和 `otel.py metrics` 会列出这些 service，因此错误的 `service_name` 一眼可见。
- 需要 Python 3.11（`tomllib`），每个 Hermes 版本都要求这一版本。

## 复现这些数字 {#reproducing-the-numbers}

你需要本地的 Phoenix 和 OpenObserve compose 栈、`PATH` 中的 `hermes`，以及一个 NVIDIA API key（见[对等测试框架](/development/parity)）：

```bash
make parity-run                 # all 28 scenarios through one Hermes, both instrumentations on
make parity-report              # score the export; writes parity/reports/<date>-<sha>.json and .md
make parity-run VARIANT=session && make parity-report VARIANT=session   # trace_scope: session
make parity-run VARIANT=chunks  && make parity-report VARIANT=chunks    # logs.events.stream_chunks
make parity-docs                # regenerate this page's tables from the newest report
make parity-report FIXTURE=parity/fixtures/2026-12-14-2.0   # score the committed 2.0 recording, no model
```

一次运行大约需要十五分钟的模型调用。每个场景只运行一次，因此不同运行之间数字会变化。请在同一次运行内比较双方，因为双方看到的是相同的调用。`parity/reports/SUMMARY.md` 比较了 1.35 基线和 2.0 运行。

## 未覆盖的内容 {#not-covered}

- 没有场景使用 MCP 工具或 kanban 看板。
- 未运行 Relay 的 `full` 端点类型、其 `pii_redaction` 组件及其 ATOF 和 ATIF 输出。
- 只有一个提供方上的一个模型。
- 最初的对比（使用 hermes-otel 1.34 和 1.35）见 [`experiments/nemo-relay`](https://github.com/briancaffey/hermes-otel/tree/main/experiments/nemo-relay)。
