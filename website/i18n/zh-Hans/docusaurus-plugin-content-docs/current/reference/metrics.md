---
sidebar_position: 4
title: "指标"
description: "插件发出的每个指标，按用途分组，以及如何关闭指标。"
---

# 指标参考 {#metrics-reference}

NeMo Relay 导出一个指标族：`gen_ai.client.operation.time_to_first_chunk`。hermes-otel 在 `hermes_otel/instruments.py` 中定义了 38 个仪器：

| 分组 | 数量 | 何时记录 |
|---|---|---|
| `hermes.*` 仪器 | 29 | 始终记录。 |
| OTel GenAI 仪器（`gen_ai.*`） | 5 | 其中四个在 `emit_genai_metrics` 为 `true`（默认）时记录。`gen_ai.execute_tool.duration` 始终记录：它是唯一的工具耗时。 |
| Claude Code 对应指标（`claude_code.*`） | 4 | 仅在 `metric_name_compat: claude_code` 或 `both` 时。 |
| 主机和 GPU 指标 | 另外 5 个 | 仅在 `host_metrics: true` 时。 |

在默认配置下记录 34 个仪器。仪器只有在有了数据点之后才会在后端显示：最近一次对等测试运行的导出中有 27 个指标族。本页其余部分按用途列出各仪器。

## 大多数人需要的指标 {#the-metrics-most-people-need}

它们回答三个问题：花了多少、有多快、什么失败了。

| 指标 | 告诉你什么 |
|---|---|
| `hermes.token.usage` | 按模型、类型和来源统计的 token |
| `hermes.cost.usage` | Hermes 以 USD 计的价格估算 |
| `hermes.model.usage` | 按模型统计的模型调用 |
| `gen_ai.client.operation.duration` | 模型调用时长（秒） |
| `gen_ai.client.operation.time_to_first_chunk` | 首个流式分块耗时（秒） |
| `gen_ai.execute_tool.duration` | 按工具统计的工具时长（秒） |
| `hermes.api.error.count` | 按错误类别统计的失败模型调用 |

## 关闭指标 {#turning-metrics-off}

| 设置 | 效果 |
|---|---|
| `disable_metrics: [ … ]` | 指定的仪器从不创建、记录或导出，对所有目的地（包括本地存储）都是如此。条目可以是钩子键（`model_usage`）、点分键（`model.usage`）、OTLP 名称（`hermes.model.usage`）或去掉 `hermes.` 的名称。`all` 关闭所有仪器。未知名称会记录一条列出有效名称的警告，并被忽略。2.0 中移除的名称会记录一条指明其替代项的警告。 |
| `emit_genai_metrics: false` | 四个 `gen_ai.*` 仪器不记录任何内容。`gen_ai.execute_tool.duration` 照常记录。 |
| `metric_name_compat` | `off`（默认）、`claude_code` 或 `both`。见 [Claude Code 兼容](#claude-code-metric-name-compatibility)。 |
| 后端的 `metrics: false`（或某个指标模式） | 该目的地不接收指标。见[读写模式](/configuration/read-write-modes)。 |

`disable_metrics: all` 不会停止主机指标；它们由 `host_metrics` 控制。在环境变量中，`HERMES_OTEL_DISABLE_METRICS` 接受逗号分隔的列表。

```yaml
# ~/.hermes/hermes_otel.yaml：保留 GenAI 指标集，去掉不需要绘图的其余指标
emit_genai_metrics: true
disable_metrics:
  - kanban.dispatch.result
  - hermes.prompt_cache.observations
```

## 导出行为 {#export-behaviour}

- **目的地。** 指标发往每个指标模式允许写入的目的地。有些后端类型默认只接收 trace（链路追踪）；见[后端概览](/backends/overview#metrics-and-your-backend)。
- **时机。** 周期性读取器每 `flush_interval_ms`（60 s）导出一次。轮次结束时的刷新也会导出指标，因此一次性的 `hermes -z` 运行每个轮次导出一次。轮次最多等待该刷新 `force_flush_wait_ms`（1.5 s）。
- **时间性。** 默认为 cumulative。后端条目（或顶层）上的 `metrics_temporality: delta` 切换为 delta。`signoz`、`uptrace` 和 `elastic` 类型默认为 delta。两者都未设置时，适用 `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE`。以 cumulative 导出的短时运行在 Datadog 和 New Relic 上会计为零；在那里请使用 delta。
- **分桶。** 每个直方图都有显式边界：秒使用 OTel GenAI 列表（`0.01 … 81.92`），token 使用（`1 … 67,108,864`），会话、审批和子智能体运行使用 `1 s … 2 h`。`metrics_histogram: exponential` 改为发送以 2 为底的指数直方图。Mimir 和 SigNoz Cloud 默认不接受它们。
- **标签。** 每个仪器都有一个标签白名单；其他标签被丢弃。开放取值的标签（`model`、`tool_name`、`skill_name`、`reason`、`role`、`error_type` 及其 `gen_ai.*` 对应标签）在每个进程超过 `metrics_label_limit` 个不同取值（默认 100）后归入 `other`。每个数据点都带有 `profile` 和配置中的 [`common_attributes`](/configuration/yaml#which-attributes-reach-which-signal)。没有任何指标携带会话 id、任务 id 或自由文本；这些请用 span。
- **提供方标签。** `provider` 的值与 span 上的 `gen_ai.provider.name` 相同。
- **进程标识。** 每个进程有自己的 `service.instance.id`，因此两个 Hermes 进程永远不会写入同一序列。

## 模型用量和费用 {#model-usage-and-cost}

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `hermes.model.usage` | Counter | `{message}` | `model`、`provider`、`query_source` | `post_api_request` / `post_auxiliary_call`，每次 API 调用一次 |
| `hermes.token.usage` | Counter | `{token}` | `model`、`provider`、`token_type` = `input` · `output` · `cacheRead` · `cacheCreation` · `reasoning`、`query_source` | `post_api_request` / `post_auxiliary_call` |
| `hermes.cost.usage` | Counter | `USD` | `model`、`provider`、`cost_status` = `actual` · `estimated`、`query_source` | `post_api_request` / `post_auxiliary_call`。Hermes 自己给出的该次调用价格。价格未知或走订阅路线的调用不记录任何内容，因此缺失的价格永远不会显示为 `$0` |
| `hermes.message.count` | Counter | `{message}` | `model`、`provider` | `post_llm_call`，每条完成的助手消息一次 |
| `hermes.prompt_cache.tokens` | Counter | `{token}` | `model`、`provider`、`api_mode`、`cache_result` = `hit` · `miss` | `post_api_request`，仅当提供方报告了缓存统计时 |
| `hermes.prompt_cache.observations` | Counter | `{request}` | `model`、`provider`、`api_mode`、`cache_result` | `post_api_request` |
| `hermes.api.time_to_first_chunk` | Histogram | `s` | `model`、`provider` | 流式调用的 `post_api_request`：从 Hermes 的 `started_at`（在任何重试之前）到 `first_chunk_at` |

`query_source` 为 `main`（智能体循环）、`subagent`（委派的子智能体）或 `auxiliary`（Hermes 为智能体发起的调用：标题、压缩、MoA、视觉）。三者相加得到总花费。在 Mixture-of-Agents 轮次中，外层调用的用量在 `main` 下，每个参考调用在 `auxiliary` 下，因此对同一轮次不要把它们相加。

`token_type="input"` 是整个提示词。`cacheRead` 和 `cacheCreation` 是其中的一部分。`reasoning` 是 `output` 的一部分。

**提示词缓存命中率。** `hit + miss` 是整个提示词。请用计数器速率相除；不要对每个请求的百分比求平均。

```promql
sum(rate(hermes_prompt_cache_tokens_total{cache_result="hit"}[5m]))
/
sum(rate(hermes_prompt_cache_tokens_total[5m]))
```

## 工具 {#tools}

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `gen_ai.execute_tool.duration` | Histogram | `s` | `gen_ai.tool.name`；工具失败时带 `error.type` | `post_tool_call`。无论 `emit_genai_metrics` 如何设置都会记录 |
| `hermes.commit.count` | Counter | `{commit}` | `platform`、`model` | terminal 工具的 `post_tool_call`，当命令以独立单词运行了 `git commit` 且退出码为 0 时。从不记录提交信息或仓库。[`commit` 事件](/reference/log-events#commit)携带提交信息的第一行 |

## 会话和轮次 {#sessions-and-turns}

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `hermes.session.count` | Counter | `{session}` | `platform` | 该进程为一个会话创建的第一个根 span。同一会话之后的轮次不再增加 |
| `hermes.session.turns` | Histogram | `{turn}` | `platform`、`reason` | `on_session_finalize` / `on_session_reset` |
| `hermes.session.duration` | Histogram | `s` | `platform`、`reason` | `on_session_finalize` / `on_session_reset`：从第一个轮次到结束 |
| `hermes.active_time.total` | Counter | `s` | `type` = `cli`、`platform` | `session_end`：该轮次的墙钟时间。Hermes 没有输入时间信号，因此 `type` 始终为 `cli` |

## 子智能体和辅助调用 {#sub-agents-and-auxiliary-calls}

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `hermes.subagent.count` | Counter | `{run}` | `role`、`status` = `ok` · `error`、`child_status` | `subagent_stop` |
| `hermes.subagent.run.duration` | Histogram | `s` | `role` | `subagent_stop` |
| `hermes.auxiliary.count` | Counter | `{request}` | `aux_task`（按 Hermes 的命名，例如 `title_generation`、`compression`、`moa_reference`、`vision`；缺失时为 `unknown`）、`status`、`model`、`provider` | `post_auxiliary_call`，每次提供方尝试一次（[钩子](/reference/hooks#pre_auxiliary_call--post_auxiliary_call)） |

## 人工输入和审批 {#human-input-and-approvals}

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `hermes.approval.count` | Counter | `{prompt}` | `choice` | `post_approval_response` |
| `hermes.approval.wait.duration` | Histogram | `s` | `choice` | `post_approval_response`：等待人或 guardian 的时间 |
| `hermes.human_input.count` | Counter | `{request}` | `kind`（`approval`、`clarify`、密码提示等）、`outcome` | `on_human_input_resolved` |

## 技能、命令和转录 {#skills-commands-and-transcription}

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `hermes.skill.inferred` | Counter | `{hit}` | `skill_name`、`source` = `skill_view` · `path_match` | `pre_tool_call` |
| `hermes.skill.lifecycle.count` | Counter | `{event}` | `action`、`provenance`（从不记录技能名称） | `on_skill_lifecycle` |
| `hermes.command.count` | Counter | `{command}` | `command`（Hermes 的规范名称）、`surface` | `pre_command`。从不记录参数 |
| `hermes.transcription.count` | Counter | `{request}` | `provider`、`model`、`source` | `pre_transcription`。从不记录文件路径或提示词 |

## 看板 {#kanban}

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `hermes.kanban.task.count` | Counter | `{transition}` | `outcome` = `claimed` · `spawned` · `worker_exited` · `stale_claim` · `completed` · `blocked`、`board` | 六个看板钩子（[钩子](/reference/hooks#kanban-board-transitions)）。调度器和工作进程的数据点来自不同进程 |
| `hermes.kanban.dispatch.count` | Counter | `{tick}` | `outcome` = `ok` · `idle` · `skipped_locked`、`board` | `on_kanban_dispatch_tick`，每次调度器遍历一次。演练运行（dry run）不计数 |
| `hermes.kanban.dispatch.result` | Counter | `{task}` | `kind`（每个非零的 `DispatchResult` 字段一个值，例如 `spawned`、`reclaimed`、`crashed`、`timed_out`）、`board` | 同一个钩子。只有计数；从不记录任务 id、指派对象或路径 |
| `hermes.kanban.task.updated` | Counter | `{field}` | `field`（只有名称，从不记录值）、`board` | `on_kanban_task_updated` |

## 错误和重试 {#errors-and-retries}

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `hermes.api.error.count` | Counter | `{request}` | `error_type`、`status_class` = `2xx` … `5xx` · `network` · `other`、`retryable` = `true` · `false` · `unknown`、`model`、`provider` | `api_request_error` |
| `hermes.retry.count` | Counter | `{attempt}` | `model`、`provider` | `api_request_error`，每次可重试的失败一次 |

## 插件健康状况 {#plugin-health}

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `hermes.span.swept.count` | Counter | `{span}` | `span_kind`（插件内部的类别键，例如 `chat` 为 `api`，`hermes.logical_llm_call` 为 `llm`，或工具名称）、`reason` = `turn_end` · `session_end` · `turn_failed` · `ttl` · `shutdown` | 一个仍未结束的子 span 被插件结束，并标记为 `hermes.span.ended_by=sweep`（[孤立 span 清扫](/architecture/orphan-sweep)） |

## GenAI 约定指标 {#otel-genai-semantic-convention-metrics}

在 `emit_genai_metrics` 为 `true` 时记录，因此通用的 GenAI 仪表盘无需修改即可使用。`gen_ai.execute_tool.duration` 列在[工具](#tools)下，不受这个开关影响。

| 指标 | 类型 | 单位 | 标签 | 记录者 |
|---|---|---|---|---|
| `gen_ai.client.token.usage` | Histogram | `{token}` | `gen_ai.token.type` = `input` · `output`、`gen_ai.operation.name`、`gen_ai.provider.name`、`gen_ai.request.model`、`gen_ai.response.model` | `post_api_request` |
| `gen_ai.client.operation.duration` | Histogram | `s` | 同上，但没有 `gen_ai.token.type`；失败时带 `error.type` | `post_api_request`、`api_request_error` |
| `gen_ai.client.operation.time_to_first_chunk` | Histogram | `s` | `gen_ai.operation.name`、`gen_ai.provider.name`、`gen_ai.request.model`、`gen_ai.response.model`（Relay 的标签键） | 流式调用。值与 `hermes.api.time_to_first_chunk` 相同；是 Relay 唯一的指标 |
| `gen_ai.agent.token.usage` | Histogram | `{token}` | `gen_ai.token.type`、`gen_ai.operation.name` = `invoke_agent`、`gen_ai.provider.name`、`gen_ai.request.model`、`gen_ai.response.model` | `session_end`，每个轮次一个汇总值 |

`gen_ai.token.type` 只有 `input` 或 `output`。缓存和推理 token 在 `hermes.token.usage` 上。不发出 `gen_ai.agent.request.duration`。

## Claude Code 兼容 {#claude-code-metric-name-compatibility}

使用 Claude Code 的团队通常有基于其 `claude_code.*` 指标的仪表盘（[Claude Code monitoring](https://code.claude.com/docs/en/monitoring-usage)）。其中四个所度量的内容与某个 `hermes.*` 仪器相同。

- `metric_name_compat: claude_code` 以 Claude Code 的名称、单位和标签导出这四个指标，替代对应的 `hermes.*` 指标。
- `metric_name_compat: both` 两者都导出。
- `off`（默认）只导出 `hermes.*` 名称。

其他所有仪器在每种模式下都会导出。本地存储始终记录 `hermes.*` 名称。操作演练见 [Claude Code 仪表盘](/guides/claude-code-dashboards)。

| Hermes 指标 | Claude Code 指标 | Prometheus 名称 | 标签 | 说明 |
|---|---|---|---|---|
| `hermes.session.count` | `claude_code.session.count` | `claude_code_session_count_total` | `start_type` = `fresh` · `resume` | Hermes 在本进程中触发了 `session_start` 时为 `fresh`；插件自行创建根 span 时（恢复的会话、网关或 cron 轮次）为 `resume` |
| `hermes.token.usage` | `claude_code.token.usage` | `claude_code_token_usage_tokens_total` | `type` = `input` · `output` · `cacheRead` · `cacheCreation`、`model`、`query_source` | Claude Code 的 `input` 是未缓存的提示词，因此对应指标记录 `prompt − cacheRead − cacheCreation`。推理 token 不计入，因此四种类型之和等于请求总量 |
| `hermes.cost.usage` | `claude_code.cost.usage` | `claude_code_cost_usage_USD_total` | `model`、`query_source` | 没有 `cost_status` 或 `provider` 标签 |
| `hermes.active_time.total` | `claude_code.active_time.total` | `claude_code_active_time_seconds_total` | `type` = `cli` | 没有 `user`（输入）时间 |

- 不发出：`claude_code.lines_of_code.count`、`claude_code.commit.count`、`claude_code.pull_request.count`、`claude_code.code_edit_tool.decision`。Hermes 不向插件提供 diff 或编辑决定信号。提交以 `hermes.commit.count` 计数。
- 不设置 Claude Code 的用户和组织标签（`user.email`、`user.id`、`organization.id` 等）。按它们分组的面板会把 Hermes 显示为一个序列。
- `metric_name_compat_session_id: true` 像 Claude Code 一样，为这四个对应指标添加 `session.id`。这会让每个会话一个序列。任何 `hermes.*` 指标都从不携带它。
- 对应指标保留 `profile`，去掉 `provider`。

## 1.x 指标名称 {#legacy-metric-names}

2.0 用以秒为单位的直方图替换了三个以毫秒为单位的直方图。`legacy_metric_names: true` 会在新指标之外重新导出这三个旧指标，供基于 1.x 构建的仪表盘和告警使用。默认关闭。

| 1.x 指标（`ms`） | 2.0 中的替代指标（`s`） | 1.x 指标上的标签 |
|---|---|---|
| `hermes.tool.duration` | `gen_ai.execute_tool.duration` | `tool_name`、`gen_ai.tool.name` |
| `hermes.subagent.duration` | `hermes.subagent.run.duration` | `role` |
| `hermes.approval.duration` | `hermes.approval.wait.duration` | `choice` |

- 数值、分桶和标签与 1.x 导出的一致，因此旧的查询或阈值无需修改即可使用。
- 它们只用于导出。本地存储、Hermes Desktop 和 `otel.py` 使用新名称。
- `disable_metrics` 接受旧名称，并让对应的直方图保持关闭。
- 见[迁移到 2.0](/guides/migrating-to-2#removed-metrics)。

## 主机和 GPU 指标 {#host-and-gpu-metrics}

仅在 `host_metrics: true` 时。见[主机与 GPU 指标](/configuration/host-metrics)。

| 指标 | 类型 | 单位 | 标签 |
|---|---|---|---|
| `process.cpu.utilization` | Gauge | `1` | `cpu.mode` = `user` · `system` |
| `system.cpu.utilization` | Gauge | `1` | `cpu.mode` |
| `hw.gpu.utilization` | Gauge | `1` | `hw.id`、`hw.vendor` |
| `hw.gpu.memory.usage` | UpDownCounter | `By` | `hw.id`、`hw.vendor` |
| `hw.power` | Gauge | `W` | `hw.id`、`hw.vendor`、`hw.type=gpu` |

## 后端中显示的名称 {#names-as-your-backend-shows-them}

Prometheus 风格的存储把点替换为下划线并添加后缀。

| OTLP 名称 | Prometheus / LGTM / SigNoz | OpenObserve |
|---|---|---|
| `hermes.token.usage`（counter） | `hermes_token_usage_total` | `hermes_token_usage` |
| `gen_ai.client.operation.duration`（histogram，s） | `gen_ai_client_operation_duration_seconds_*` | `gen_ai_client_operation_duration_*` |
| `gen_ai.execute_tool.duration`（histogram，s） | `gen_ai_execute_tool_duration_seconds_*` | `gen_ai_execute_tool_duration_*` |
| `hermes.prompt_cache.tokens` | `hermes_prompt_cache_tokens_total` | `hermes_prompt_cache_tokens` |

请通过直方图的 `_sum`、`_count` 或 `_bucket` 序列查询它；不带后缀的名称没有序列。进程退出约五分钟后，Prometheus 即时查询会变为过期（stale），因此请扩大查询范围。
