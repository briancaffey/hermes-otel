---
sidebar_position: 4
title: "Metrics"
description: "Every metric the plugin emits, grouped by purpose, and how to turn metrics off."
---

# Metrics reference

NeMo Relay exports one metric family: `gen_ai.client.operation.time_to_first_chunk`. hermes-otel defines 38 instruments in `hermes_otel/instruments.py`:

| Group | Count | When it is recorded |
|---|---|---|
| `hermes.*` instruments | 29 | Always. |
| OTel GenAI instruments (`gen_ai.*`) | 5 | Four while `emit_genai_metrics` is `true` (the default). `gen_ai.execute_tool.duration` always: it is the only tool timing. |
| Claude Code twins (`claude_code.*`) | 4 | Only with `metric_name_compat: claude_code` or `both`. |
| Host and GPU metrics | 5 more | Only with `host_metrics: true`. |

With the default config, 34 instruments are recorded. A backend shows an instrument only after it has a point: the export of the newest parity run held 27 metric families. The rest of this page lists the instruments by purpose.

## The metrics most people need

These answer three questions: what it costs, how fast it is, and what fails.

| Metric | What it tells you |
|---|---|
| `hermes.token.usage` | Tokens by model, type and source |
| `hermes.cost.usage` | Hermes's price estimate in USD |
| `hermes.model.usage` | Model calls by model |
| `gen_ai.client.operation.duration` | Model call duration (seconds) |
| `gen_ai.client.operation.time_to_first_chunk` | Time to first streamed chunk (seconds) |
| `gen_ai.execute_tool.duration` | Tool duration by tool (seconds) |
| `hermes.api.error.count` | Failed model calls by error class |

## Turning metrics off

| Setting | Effect |
|---|---|
| `disable_metrics: [ … ]` | The named instruments are never created, recorded or exported, for every destination, the local store included. An entry may be the hook key (`model_usage`), the dotted key (`model.usage`), the OTLP name (`hermes.model.usage`) or the name without `hermes.`. `all` turns off every instrument. An unknown name logs a warning that lists the valid names, and is ignored. A name removed in 2.0 logs a warning that names its replacement. |
| `emit_genai_metrics: false` | Four `gen_ai.*` instruments record nothing. `gen_ai.execute_tool.duration` stays. |
| `metric_name_compat` | `off` (default), `claude_code` or `both`. See [Claude Code compatibility](#claude-code-metric-name-compatibility). |
| A backend's `metrics: false` (or a metrics mode) | That destination gets no metrics. See [read and write modes](/configuration/read-write-modes). |

`disable_metrics: all` does not stop host metrics; `host_metrics` controls those. In the environment, `HERMES_OTEL_DISABLE_METRICS` takes a comma-separated list.

```yaml
# ~/.hermes/hermes_otel.yaml: keep the GenAI set, drop the rest you do not chart
emit_genai_metrics: true
disable_metrics:
  - kanban.dispatch.result
  - hermes.prompt_cache.observations
```

## Export behaviour

- **Destinations.** Metrics go to every destination whose metrics mode writes. Some backend types default to traces only; see [Backends overview](/backends/overview#metrics-and-your-backend).
- **Timing.** The periodic reader exports every `flush_interval_ms` (60 s). The turn-end flush also exports metrics, so a one-shot `hermes -z` run exports once per turn. The turn waits up to `force_flush_wait_ms` (1.5 s) for that flush.
- **Temporality.** Cumulative by default. `metrics_temporality: delta` on a backend entry (or at the top level) switches to delta. The `signoz`, `uptrace` and `elastic` types default to delta. When neither is set, `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` applies. A short run exported as cumulative counts as zero on Datadog and New Relic; use delta there.
- **Buckets.** Every histogram has explicit boundaries: the OTel GenAI lists for seconds (`0.01 … 81.92`) and tokens (`1 … 67,108,864`), `1 s … 2 h` for sessions, approvals and sub-agent runs. `metrics_histogram: exponential` sends base-2 exponential histograms instead. Mimir and SigNoz Cloud do not accept them by default.
- **Labels.** Each instrument has an allow-list of labels; others are dropped. Open-ended labels (`model`, `tool_name`, `skill_name`, `reason`, `role`, `error_type` and their `gen_ai.*` twins) fold into `other` after `metrics_label_limit` distinct values per process (default 100). Every point carries `profile` and the config's [`common_attributes`](/configuration/yaml#which-attributes-reach-which-signal). No metric carries a session id, task id or free text; use spans for that.
- **Provider label.** `provider` has the same value as `gen_ai.provider.name` on spans.
- **Process identity.** Each process has its own `service.instance.id`, so two Hermes processes never write the same series.

## Model usage and cost

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `hermes.model.usage` | Counter | `{message}` | `model`, `provider`, `query_source` | `post_api_request` / `post_auxiliary_call`, one per API call |
| `hermes.token.usage` | Counter | `{token}` | `model`, `provider`, `token_type` = `input` · `output` · `cacheRead` · `cacheCreation` · `reasoning`, `query_source` | `post_api_request` / `post_auxiliary_call` |
| `hermes.cost.usage` | Counter | `USD` | `model`, `provider`, `cost_status` = `actual` · `estimated`, `query_source` | `post_api_request` / `post_auxiliary_call`. Hermes's own price for the call. A call with an unknown price, or on a subscription route, records nothing, so a missing price never reads as `$0` |
| `hermes.message.count` | Counter | `{message}` | `model`, `provider` | `post_llm_call`, one per completed assistant message |
| `hermes.prompt_cache.tokens` | Counter | `{token}` | `model`, `provider`, `api_mode`, `cache_result` = `hit` · `miss` | `post_api_request`, only when the provider reported cache accounting |
| `hermes.prompt_cache.observations` | Counter | `{request}` | `model`, `provider`, `api_mode`, `cache_result` | `post_api_request` |
| `hermes.api.time_to_first_chunk` | Histogram | `s` | `model`, `provider` | `post_api_request` of a streamed call: from Hermes's `started_at` (before any retry) to `first_chunk_at` |

`query_source` is `main` (the agent loop), `subagent` (a delegated child) or `auxiliary` (calls Hermes makes for the agent: titles, compression, MoA, vision). Sum all three for total spend. In a Mixture-of-Agents turn, the facade's usage is under `main` and each reference call is under `auxiliary`, so do not add them for one turn.

`token_type="input"` is the whole prompt. `cacheRead` and `cacheCreation` are parts of it. `reasoning` is part of `output`.

**Prompt-cache hit rate.** `hit + miss` is the whole prompt. Divide counter rates; do not average per-request percentages.

```promql
sum(rate(hermes_prompt_cache_tokens_total{cache_result="hit"}[5m]))
/
sum(rate(hermes_prompt_cache_tokens_total[5m]))
```

## Tools

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `gen_ai.execute_tool.duration` | Histogram | `s` | `gen_ai.tool.name`; `error.type` when the tool failed | `post_tool_call`. Recorded whatever `emit_genai_metrics` says |
| `hermes.commit.count` | Counter | `{commit}` | `platform`, `model` | `post_tool_call` of the terminal tool, when the command ran `git commit` as a word and exited 0. Never the message or the repository. The [`commit` event](/reference/log-events#commit) carries the first line of the message |

## Sessions and turns

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `hermes.session.count` | Counter | `{session}` | `platform` | The first root span this process creates for a session. Later turns of the same session add nothing |
| `hermes.session.turns` | Histogram | `{turn}` | `platform`, `reason` | `on_session_finalize` / `on_session_reset` |
| `hermes.session.duration` | Histogram | `s` | `platform`, `reason` | `on_session_finalize` / `on_session_reset`: first turn to end |
| `hermes.active_time.total` | Counter | `s` | `type` = `cli`, `platform` | `session_end`: the turn's wall-clock time. Hermes has no typing-time signal, so `type` is always `cli` |

## Sub-agents and auxiliary calls

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `hermes.subagent.count` | Counter | `{run}` | `role`, `status` = `ok` · `error`, `child_status` | `subagent_stop` |
| `hermes.subagent.run.duration` | Histogram | `s` | `role` | `subagent_stop` |
| `hermes.auxiliary.count` | Counter | `{request}` | `aux_task` (as Hermes names it, such as `title_generation`, `compression`, `moa_reference`, `vision`; `unknown` when absent), `status`, `model`, `provider` | `post_auxiliary_call`, once per provider attempt ([hooks](/reference/hooks#pre_auxiliary_call--post_auxiliary_call)) |

## Human input and approvals

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `hermes.approval.count` | Counter | `{prompt}` | `choice` | `post_approval_response` |
| `hermes.approval.wait.duration` | Histogram | `s` | `choice` | `post_approval_response`: the wait for a person or guardian |
| `hermes.human_input.count` | Counter | `{request}` | `kind` (`approval`, `clarify`, a password prompt, …), `outcome` | `on_human_input_resolved` |

## Skills, commands and transcription

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `hermes.skill.inferred` | Counter | `{hit}` | `skill_name`, `source` = `skill_view` · `path_match` | `pre_tool_call` |
| `hermes.skill.lifecycle.count` | Counter | `{event}` | `action`, `provenance` (never the skill name) | `on_skill_lifecycle` |
| `hermes.command.count` | Counter | `{command}` | `command` (Hermes's canonical name), `surface` | `pre_command`. Never the arguments |
| `hermes.transcription.count` | Counter | `{request}` | `provider`, `model`, `source` | `pre_transcription`. Never the file path or prompt |

## Kanban

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `hermes.kanban.task.count` | Counter | `{transition}` | `outcome` = `claimed` · `spawned` · `worker_exited` · `stale_claim` · `completed` · `blocked`, `board` | The six kanban hooks ([hooks](/reference/hooks#kanban-board-transitions)). Dispatcher and worker points come from different processes |
| `hermes.kanban.dispatch.count` | Counter | `{tick}` | `outcome` = `ok` · `idle` · `skipped_locked`, `board` | `on_kanban_dispatch_tick`, once per dispatcher pass. Dry runs are not counted |
| `hermes.kanban.dispatch.result` | Counter | `{task}` | `kind` (one value per non-zero `DispatchResult` field, such as `spawned`, `reclaimed`, `crashed`, `timed_out`), `board` | The same hook. Counts only; never task ids, assignees or paths |
| `hermes.kanban.task.updated` | Counter | `{field}` | `field` (name only, never the value), `board` | `on_kanban_task_updated` |

## Errors and retries

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `hermes.api.error.count` | Counter | `{request}` | `error_type`, `status_class` = `2xx` … `5xx` · `network` · `other`, `retryable` = `true` · `false` · `unknown`, `model`, `provider` | `api_request_error` |
| `hermes.retry.count` | Counter | `{attempt}` | `model`, `provider` | `api_request_error`, once per retryable failure |

## Plugin health

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `hermes.span.swept.count` | Counter | `{span}` | `span_kind` (the plugin's internal family key, such as `api` for `chat`, `llm` for `hermes.logical_llm_call`, or the tool name), `reason` = `turn_end` · `session_end` · `turn_failed` · `ttl` · `shutdown` | A child span that was still open was ended by the plugin and marked `hermes.span.ended_by=sweep` ([orphan sweep](/architecture/orphan-sweep)) |

## GenAI convention metrics {#otel-genai-semantic-convention-metrics}

Recorded while `emit_genai_metrics` is `true`, so generic GenAI dashboards work unchanged. `gen_ai.execute_tool.duration` is listed under [Tools](#tools) and does not depend on this switch.

| Metric | Kind | Unit | Labels | Recorded by |
|---|---|---|---|---|
| `gen_ai.client.token.usage` | Histogram | `{token}` | `gen_ai.token.type` = `input` · `output`, `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model` | `post_api_request` |
| `gen_ai.client.operation.duration` | Histogram | `s` | the same, without `gen_ai.token.type`; `error.type` on failures | `post_api_request`, `api_request_error` |
| `gen_ai.client.operation.time_to_first_chunk` | Histogram | `s` | `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model` (Relay's label keys) | A streamed call. The same value as `hermes.api.time_to_first_chunk`; Relay's only metric |
| `gen_ai.agent.token.usage` | Histogram | `{token}` | `gen_ai.token.type`, `gen_ai.operation.name` = `invoke_agent`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model` | `session_end`, one rollup per turn |

`gen_ai.token.type` is only `input` or `output`. Cache and reasoning tokens are on `hermes.token.usage`. `gen_ai.agent.request.duration` is not emitted.

## Claude Code compatibility {#claude-code-metric-name-compatibility}

Teams that run Claude Code often have dashboards built on its `claude_code.*` metrics ([Claude Code monitoring](https://code.claude.com/docs/en/monitoring-usage)). Four of them measure what a `hermes.*` instrument measures.

- `metric_name_compat: claude_code` exports those four under Claude Code's names, units and labels, instead of the `hermes.*` twins.
- `metric_name_compat: both` exports both.
- `off` (default) exports only the `hermes.*` names.

All other instruments are exported in every mode. The local store always records the `hermes.*` names. The walkthrough is [Claude Code dashboards](/guides/claude-code-dashboards).

| Hermes metric | Claude Code metric | Prometheus name | Labels | Notes |
|---|---|---|---|---|
| `hermes.session.count` | `claude_code.session.count` | `claude_code_session_count_total` | `start_type` = `fresh` · `resume` | `fresh` when Hermes fired `session_start` in this process; `resume` when the plugin created the root itself (resumed, gateway or cron turns) |
| `hermes.token.usage` | `claude_code.token.usage` | `claude_code_token_usage_tokens_total` | `type` = `input` · `output` · `cacheRead` · `cacheCreation`, `model`, `query_source` | Claude Code's `input` is the uncached prompt, so the twin records `prompt − cacheRead − cacheCreation`. Reasoning tokens are left out, so the four types sum to the request |
| `hermes.cost.usage` | `claude_code.cost.usage` | `claude_code_cost_usage_USD_total` | `model`, `query_source` | No `cost_status` or `provider` label |
| `hermes.active_time.total` | `claude_code.active_time.total` | `claude_code_active_time_seconds_total` | `type` = `cli` | No `user` (typing) time |

- Not emitted: `claude_code.lines_of_code.count`, `claude_code.commit.count`, `claude_code.pull_request.count`, `claude_code.code_edit_tool.decision`. Hermes gives plugins no diff or edit-decision signal. Commits are counted as `hermes.commit.count`.
- Claude Code's user and organization labels (`user.email`, `user.id`, `organization.id`, …) are not set. Panels grouped by them show Hermes as one series.
- `metric_name_compat_session_id: true` adds `session.id` to the four twins, as Claude Code does. This makes one series per session. No `hermes.*` metric ever carries it.
- The twins keep `profile` and drop `provider`.

## 1.x metric names {#legacy-metric-names}

2.0 replaced three millisecond histograms with seconds histograms. `legacy_metric_names: true` exports the old three again, beside the new ones, for dashboards and alerts that were built on 1.x. It is off by default.

| 1.x metric (`ms`) | Its 2.0 replacement (`s`) | Labels on the 1.x metric |
|---|---|---|
| `hermes.tool.duration` | `gen_ai.execute_tool.duration` | `tool_name`, `gen_ai.tool.name` |
| `hermes.subagent.duration` | `hermes.subagent.run.duration` | `role` |
| `hermes.approval.duration` | `hermes.approval.wait.duration` | `choice` |

- The values, buckets and labels are what 1.x exported, so an old query or threshold works unchanged.
- They are exported only. The local store, Hermes Desktop and `otel.py` use the new names.
- `disable_metrics` accepts the old names and keeps those histograms off.
- See [Migrating to 2.0](/guides/migrating-to-2#removed-metrics).

## Host and GPU metrics

Only with `host_metrics: true`. See [Host & GPU metrics](/configuration/host-metrics).

| Metric | Kind | Unit | Labels |
|---|---|---|---|
| `process.cpu.utilization` | Gauge | `1` | `cpu.mode` = `user` · `system` |
| `system.cpu.utilization` | Gauge | `1` | `cpu.mode` |
| `hw.gpu.utilization` | Gauge | `1` | `hw.id`, `hw.vendor` |
| `hw.gpu.memory.usage` | UpDownCounter | `By` | `hw.id`, `hw.vendor` |
| `hw.power` | Gauge | `W` | `hw.id`, `hw.vendor`, `hw.type=gpu` |

## Names as your backend shows them

Prometheus-style stores replace dots with underscores and add suffixes.

| OTLP name | Prometheus / LGTM / SigNoz | OpenObserve |
|---|---|---|
| `hermes.token.usage` (counter) | `hermes_token_usage_total` | `hermes_token_usage` |
| `gen_ai.client.operation.duration` (histogram, s) | `gen_ai_client_operation_duration_seconds_*` | `gen_ai_client_operation_duration_*` |
| `gen_ai.execute_tool.duration` (histogram, s) | `gen_ai_execute_tool_duration_seconds_*` | `gen_ai_execute_tool_duration_*` |
| `hermes.prompt_cache.tokens` | `hermes_prompt_cache_tokens_total` | `hermes_prompt_cache_tokens` |

Query a histogram by its `_sum`, `_count` or `_bucket` series; the bare name has no series. A Prometheus instant query goes stale about five minutes after the process exits, so widen the range.
