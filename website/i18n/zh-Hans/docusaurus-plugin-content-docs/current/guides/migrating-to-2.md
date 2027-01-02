---
sidebar_position: 2
title: 从 1.x 迁移到 2.0
description: "从 hermes-otel 1.x 迁移到 2.0 的检查清单：重命名的 span、新的父级和 kind、移动的属性、重命名的本地存储配置键、变更的默认值，以及 Tempo、Phoenix、Langfuse、OpenObserve 和 Elastic 的迁移前后查询。"
---

# 从 1.x 迁移到 2.0

hermes-otel 2.0 重命名了 span 并调整了嵌套关系，使其 trace（链路追踪）树与 NVIDIA NeMo Relay 0.11 导出的树一致（[详情](/guides/nemo-relay)）。没有兼容模式。凡是按 1.x 名称匹配 span 的内容都要更新：保存的查询、仪表盘面板、告警、后端过滤器和评估规则。

以下内容不变：指标名称和标签（三个[已移除的直方图](#removed-metrics)除外）、属性键、日志事件名称、会话 id、默认每个轮次一个 trace，以及 `disable_spans` 的族名称。

## 不兼容变更 {#breaking-changes}

### span 树 {#span-tree}

```text
1.x                                         2.0
agent / cron                                invoke_agent hermes.session          (new root, AGENT)
├─ skill.<name>                             └─ hermes.turn                       (was agent / cron, now CHAIN)
└─ llm.<model>                                 ├─ hermes.skill <name>
   ├─ api.<model>                              ├─ hermes.logical_llm_call        (new: one per model step)
   ├─ tool.<name>                              │  └─ chat <model>                (was api.<model>, kind CLIENT)
   ├─ approval.<pattern>                       ├─ execute_tool <name>            (was tool.<name>)
   ├─ tool.delegate_task                       ├─ hermes.approval <pattern>
   ├─ subagent.<role>                          ├─ execute_tool delegate_task
   │  └─ agent  (the child)                    ├─ invoke_agent hermes.session    (the child; was subagent.<role>)
   │     └─ llm.<model> ...                    │  └─ hermes.turn ...
   └─ api.<model>                              └─ hermes.logical_llm_call
                                                  └─ chat <model>
```

### span 名称、父级和 kind {#span-names-parents-and-kinds}

kind 列给出两个值：先是 `openinference.span.kind` 属性，然后是 OTel span kind。

| 1.x span（父级） | 2.0 span（父级） | 2.0 kind |
|---|---|---|
| 无 | `invoke_agent hermes.session`（trace 根，或远程父级） | `AGENT`、`INTERNAL` |
| `agent`（根） | `hermes.turn`（`invoke_agent hermes.session`） | `CHAIN`、`INTERNAL` |
| `cron`（根） | `hermes.turn`，带 `hermes.span_kind=cron`、`hermes.execution_surface=cron` | `CHAIN`、`INTERNAL` |
| `llm.<model>`（`agent`） | 已移除；其属性移到 `hermes.turn` | |
| 无 | `hermes.logical_llm_call`（`hermes.turn`），每个模型步骤一个 | `CHAIN`、`INTERNAL` |
| `api.<model>`（`llm.<model>`） | `chat <model>`（`hermes.logical_llm_call`） | `LLM`、`CLIENT` |
| `tool.<name>`（`llm.<model>`） | `execute_tool <name>`（`hermes.turn`） | `TOOL`、`INTERNAL` |
| `skill.<name>`（`agent`） | `hermes.skill <name>`（`hermes.turn`） | `GENERAL`、`INTERNAL` |
| `approval.<pattern>`（`llm.<model>`） | `hermes.approval <pattern>`（`hermes.turn`） | `GENERAL`、`INTERNAL` |
| `subagent.<role>`，其下是子智能体的 `agent` | 子智能体的 `invoke_agent hermes.session`（`hermes.execution_surface=subagent`），位于父智能体的 `hermes.turn` 之下 | `AGENT`、`INTERNAL` |
| `human_input.<kind>`（通常为 `llm.<model>`） | `human_input.<kind>`（通常为 `hermes.turn`） | 不变 |
| `kanban.*` | `kanban.*` | 不变 |

其他变化：

- **辅助调用**（标题生成、压缩）是一个 `hermes.logical_llm_call`，带 `hermes.call_role=auxiliary:<task>`，位于当前打开的轮次之下。没有打开的轮次时，它有自己的会话 span。
- **重试或回退**是同一个 `hermes.logical_llm_call` 下的第二个 `chat` span。
- 在 1.x 中，每个 span 的 OTel span kind 都是 `INTERNAL`。
- **每个 span 都以 `OK` 或 `ERROR` 结束**，不会是 `UNSET`。

span 名称定义在 [`hermes_otel/span_names.py`](https://github.com/briancaffey/hermes-otel/blob/main/hermes_otel/span_names.py)。

### 属性移到了哪里 {#where-attributes-moved}

没有删除任何属性键，只是承载属性的 span 变了。

| 属性 | 1.x span | 2.0 span |
|---|---|---|
| 轮次输入和输出：`input.value`、`output.value`、`gen_ai.input.messages`、`gen_ai.output.messages`、`llm.model_name`、`hermes.preview.*` | `llm.<model>` | `hermes.turn`（`input.value`、`output.value` 也在会话 span 上） |
| 轮次摘要：`hermes.turn.*`、`hermes.session.completed` / `failed` / `interrupted` | `agent` / `cron` | `hermes.turn` |
| 用量汇总：`gen_ai.usage.*`、`hermes.cost.*` | `agent` / `cron` | `hermes.turn` 和会话 span。`llm.token_count.*` 只在 `hermes.turn` 上 |
| 身份：`session.id`、`hermes.session_id`、`gen_ai.conversation.id`、`hermes.platform`、`hermes.profile`、`gen_ai.agent.name` | `agent` / `cron` | 会话 span 和 `hermes.turn`。`session.id` 和 `gen_ai.conversation.id` 在每个 span 上 |
| span 链接（`previous_session`、远程父级） | `agent` | 会话 span |
| 委派：`hermes.subagent.*` | `subagent.<role>` | 子智能体的 `invoke_agent hermes.session` |
| 提供商调用：`gen_ai.request.*`、`gen_ai.response.*`、`llm.response.*`、`hermes.retry.count`、`http.response.status_code` | `api.<model>` | `chat <model>` |
| 工具、技能和审批属性 | `tool.*`、`skill.*`、`approval.*` | `execute_tool`、`hermes.skill`、`hermes.approval` |

新属性列在 [span 属性参考](/reference/span-attributes)中。

### 本地存储 {#the-local-store}

1.x 的“live store”在 2.0 中改为**本地存储**。旧的配置键和变量仍然生效，因此升级不会重新开启记录，也不会保留超出你允许范围的数据：

- `dashboard_live: false`（或 `HERMES_OTEL_DASHBOARD_LIVE=false`）会让本地记录保持关闭。
- 1.x 的行数上限、保留时长和日志级别下限仍然适用。
- `HERMES_OTEL_LIVE_DB` 仍然是存储文件的写入位置。
- 如果同时设置了 2.0 的名称，以 2.0 的名称为准。2.0 的变量优先于 1.x 的变量；与以前一样，任何变量都优先于配置文件。
- 每个仍在使用的旧名称会记录一条指明替代项的警告，并列在设置视图中。方便时请改名。

在 2.1.0 之前，旧名称会被忽略，这会让在 1.x 中关闭的记录重新开启。如果你依赖这样的设置，请从 2.0.0–2.0.2 升级。

| 1.x | 2.0 |
|---|---|
| `dashboard_live`、`dashboard: {live: …}` | `local_store.enabled`（`local_store: false` 关闭它） |
| `dashboard_live_max_spans` | `local_store.max_rows` |
| `dashboard_live_retention_hours` | `local_store.retention_hours` |
| `logs.live_min_level`、`log_live_min_level` | `local_store.log_min_level` |
| `HERMES_OTEL_DASHBOARD_LIVE` | `HERMES_OTEL_LOCAL_STORE_ENABLED` |
| `HERMES_OTEL_DASHBOARD_LIVE_MAX_SPANS` | `HERMES_OTEL_LOCAL_STORE_MAX_ROWS` |
| `HERMES_OTEL_DASHBOARD_LIVE_RETENTION_HOURS` | `HERMES_OTEL_LOCAL_STORE_RETENTION_HOURS` |
| `HERMES_OTEL_LOG_LIVE_MIN_LEVEL` | `HERMES_OTEL_LOCAL_STORE_LOG_MIN_LEVEL` |
| `HERMES_OTEL_LIVE_DB` | `HERMES_OTEL_LOCAL_STORE_PATH`（`local_store.path`） |
| 文件 `$HERMES_HOME/hermes_otel_live.db` | 文件 `$HERMES_HOME/hermes_otel_local.db` |
| 选择器中的数据源 `Live` | `Local store`（记住的 `live` 数据源会打开本地存储） |
| `otel.py --source live` | `otel.py --source local`（`--source live` 会被拒绝，并提示改用 `local`） |
| 插件 API 路由 `/live/*` | `/local/*` |

### 旧数据库 {#the-old-database}

旧文件**不会迁移**。2.0 会新建一个空的 `hermes_otel_local.db`，并且从不读取 `hermes_otel_live.db`。旧文件不再被清理：1.x 对它执行的行数上限和保留时长在升级后就停止了，无论 2.0 是否开启记录。它可能包含提示词和回复，在你删除之前会一直留在磁盘上。

它的位置：

| 1.x 的设置 | 旧文件 |
|---|---|
| 默认 | `$HERMES_HOME/hermes_otel_live.db`，每个 Hermes home 一个。配置档的 home 是 `~/.hermes/profiles/<name>` |
| 设置了 `HERMES_OTEL_LIVE_DB=<path>`，没有设置 `HERMES_OTEL_LOCAL_STORE_PATH` | 没有遗留文件：2.0 继续写入 `<path>`，并按你的上限清理它。其中的 1.x 数据会随其余数据一起过期 |
| 同时设置了 `HERMES_OTEL_LIVE_DB=<path>` 和 `HERMES_OTEL_LOCAL_STORE_PATH` | `<path>` |
| 已经从环境中移除的自定义路径 | 它原来指向的位置；用 `--path` 传入 |

每个文件还有两个伴随文件 `<file>-wal` 和 `<file>-shm`，保存最近的数据。

查找并删除它：对每个 Hermes home 运行一次命令（设置 `HERMES_HOME`，或使用 `hermes -p <profile>`）：

```bash
python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py old-store
```

```bash
python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py old-store --delete
```

```bash
python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py old-store --path /somewhere/else/otel.db --delete
```

第一种形式只列出文件（路径、大小、最后写入时间）。`--delete` 会删除找到的每个文件及其 `-wal` 和 `-shm`。该命令绝不会列出 2.0 正在写入的文件。如果 1.x 进程可能仍在运行，请先停止 Hermes。手动删除这三个文件也可以。

在旧文件被删除之前，2.0 每次启动都会记录一条包含其路径的警告。*Live* 视图保留原名：它是自动刷新的活动流，不是存储。见[本地存储](/configuration/local-store)。

### 模式和 `false` {#modes-and-false}

| 1.x | 2.0 |
|---|---|
| 后端条目上的 `traces: false`：只查询，不导出 | `false`（或单独的 `off`）表示模式 `off`：既不导出也不读取。只查询的条目请写 `mode: read_only`。如果 `traces: false` 使某个条目没有任何可导出的信号，2.0 会在启动时记录一条警告 |
| 条目上的 `metrics: false`、`logs: false` | 该信号的模式为 `off` |

参见[读写模式](/configuration/read-write-modes)。

### 行为和默认值的变化 {#changed-behaviour-and-defaults}

| 变化 | 1.x | 2.0 |
|---|---|---|
| `OTEL_SERVICE_NAME` | 忽略 | 设置 `service.name`，优先于 `service_name` 和配置档名称。`resource_attributes.service.name` 仍然优先 |
| `hermes chat -q` 的 `hermes.turn.trigger` | `oneshot` | `user`。`oneshot` 现在只表示无人值守的 `hermes -z` 轮次，且需要 Hermes 能报告无人值守轮次 |
| `root_usage: false`（Opik、LangWatch） | 从 `agent` 上去掉汇总 | 从会话 span 和 `hermes.turn` 上去掉汇总 |
| 提示词中的 `password=...` | 原样导出 | 脱敏（[隐私](/configuration/privacy)） |

### 新设置 {#new-settings}

全部可选。参见[配置参考](/reference/config-schema)。

| 设置 | 默认值 | 作用 |
|---|---|---|
| `trace_scope` | `turn` | `session` 表示每个会话一个 trace（[Trace 范围](/architecture/span-hierarchy#trace-scope)） |
| `session_idle_timeout_ms` | `1800000`（30 分钟） | 在 `trace_scope: session` 下，会话 span 持续这么久没有轮次时将其结束 |
| `service_name` | 未设置（`hermes-agent`） | 三种信号上的 `service.name` |
| `tool_definitions` | `names` | `names`、`full` 或 `off`：`gen_ai.tool.definitions` 的形式 |
| `logs.events: true` | | `logs.events: {enabled: true}` 的简写 |
| `logs.events.stream_chunks` | `false` | 每个流式文本增量一个 `llm.chunk` 事件 |
| `mode` | `read_write` | 所有目的地的 `read_write`、`write_only`、`read_only` 或 `off`。按后端和按信号的值会覆盖它 |
| `local_store.mode` | 顶层的 `mode` | `read_only` 为读取方打开已有文件，不写入任何内容 |
| `relay_config` | 关闭 | `true` 或一个路径：把 NeMo Relay 的 `plugins.toml` 读取为 `read_only` 后端（[详情](/guides/nemo-relay#relay_config-reuse-relays-file)） |

新的日志事件（开启 `logs.events` 时）：`skill.load`、`compaction`，以及需要主动开启的 `llm.chunk`。新指标 `gen_ai.client.operation.time_to_first_chunk` 在开启 `emit_genai_metrics` 时记录。

### 已移除的指标 {#removed-metrics}

三个毫秒直方图默认不再导出。每个都有一个 1.x 已在旁边导出的秒级直方图。

| 已移除（1.x，`ms`） | 改用（`s`） | 标签 |
|---|---|---|
| `hermes.tool.duration` | `gen_ai.execute_tool.duration` | `gen_ai.tool.name`（旧的 `tool_name` 标签已去掉），失败时带 `error.type` |
| `hermes.subagent.duration` | `hermes.subagent.run.duration` | `role` |
| `hermes.approval.duration` | `hermes.approval.wait.duration` | `choice` |

旧阈值除以 1000。`gen_ai.execute_tool.duration` 现在即使 `emit_genai_metrics: false` 也会记录。见[指标](/reference/metrics)。

基于旧名称的面板或告警在指标停止后不会报错，只会没有数据。要在迁移期间继续为它提供数据，请设置 `legacy_metric_names: true`（或 `HERMES_OTEL_LEGACY_METRIC_NAMES=true`）：

- 三个 1.x 直方图会以 1.x 的名称、单位（`ms`）、分桶和标签重新导出，与秒级直方图并存。
- 默认关闭；它会给每个指标后端增加三组序列，面板迁移完成后请关闭。
- 本地存储、Hermes Desktop 和 `otel.py` 只使用新名称。
- `disable_metrics` 中指向旧直方图的条目会让该直方图保持关闭，并记录其替代项的名称。

## 后端中已有的数据 {#data-already-in-your-backends}

1.x 导出的 trace 保留 1.x 名称。Hermes Desktop 和 `otel.py` 按 `openinference.span.kind` 对 1.x span 分类，但轮次卡片和智能体明细对它们是空的。需要同时覆盖两个时期的查询可以同时匹配两种名称，如下所示。

## 更新查询 {#updating-queries}

把 1.x 名称替换为 2.0 名称。从 `hermes.turn` 读取轮次属性，而不是 `agent` 或 `llm.*`。按属性匹配（如 `gen_ai.tool.name`）对两个版本都有效。

### Tempo（TraceQL） {#tempo-traceql}

```text
# model calls
before: { name =~ "api\\..*" }
after:  { name =~ "chat .*" }
both:   { span.openinference.span.kind = "LLM" && name !~ "llm\\..*" }

# one tool
before: { name = "tool.terminal" }
after:  { name = "execute_tool terminal" }
both:   { span.gen_ai.tool.name = "terminal" }

# turns with their tokens
before: { name = "agent" } | select(span.gen_ai.usage.total_tokens, span.hermes.turn.tools)
after:  { name = "hermes.turn" } | select(span.gen_ai.usage.total_tokens, span.hermes.turn.tools)

# cron turns
before: { name = "cron" }
after:  { name = "hermes.turn" && span.hermes.span_kind = "cron" }

# sub-agents
before: { name =~ "subagent\\..*" }
after:  { name = "invoke_agent hermes.session" && span.hermes.execution_surface = "subagent" }

# provider calls, by OTel span kind (new in 2.0)
after:  { kind = client }
```

### Phoenix（span 过滤器） {#phoenix-span-filter}

```python
# model calls
before: "api." in name
after:  "chat " in name
both:   span_kind == 'LLM'                  # 2.0: chat spans only; 1.x: api.* and llm.*

# turns
before: name == 'agent'
after:  name == 'hermes.turn'

# a tool
before: name == 'tool.terminal'
after:  name == 'execute_tool terminal'

# span_kind == 'AGENT' now finds session spans (the root and each sub-agent), not turns
```

### Langfuse {#langfuse}

Langfuse 用根 span 的名称命名 trace。

```text
# traces
before: GET /api/public/traces?name=agent
after:  GET /api/public/traces?name=invoke_agent%20hermes.session

# generations of one model
before: GET /api/public/observations?type=GENERATION&name=api.gpt-4o-mini
after:  GET /api/public/observations?type=GENERATION&name=chat%20gpt-4o-mini
```

把作用于 `api.*` 或 `llm.*` observation 的评估器的范围改为 `GENERATION` 类型，或改为以 `chat ` 开头的名称。

### OpenObserve（SQL） {#openobserve-sql}

OpenObserve 把 span 名称存在 `operation_name` 中，属性键以下划线形式写入。`default` 是你的 traces 流。

```sql
-- model calls per model
-- before
SELECT llm_model_name, COUNT(*) FROM "default" WHERE operation_name LIKE 'api.%' GROUP BY llm_model_name
-- after
SELECT llm_model_name, COUNT(*) FROM "default" WHERE operation_name LIKE 'chat %' GROUP BY llm_model_name

-- tokens per turn
-- before
SELECT trace_id, gen_ai_usage_total_tokens FROM "default" WHERE operation_name = 'agent'
-- after
SELECT trace_id, gen_ai_usage_total_tokens FROM "default" WHERE operation_name = 'hermes.turn'

-- tool calls: 'tool.%' becomes 'execute_tool %'
SELECT operation_name, COUNT(*) FROM "default" WHERE operation_name LIKE 'execute_tool %' GROUP BY operation_name
```

### Elastic（ES|QL） {#elastic-esql}

```text
// tool calls
before: FROM traces-* | WHERE name LIKE "tool.*"
after:  FROM traces-* | WHERE name LIKE "execute_tool *"

// model calls
before: FROM traces-* | WHERE name LIKE "api.*" | STATS calls = COUNT(*) BY name
after:  FROM traces-* | WHERE name LIKE "chat *" | STATS calls = COUNT(*) BY name

// turns
before: FROM traces-* | WHERE name == "agent"
after:  FROM traces-* | WHERE name == "hermes.turn"
```

### Grafana 面板和告警 {#grafana-panels-and-alerts}

- **指标**面板无需修改，[已移除的直方图](#removed-metrics)上的面板除外：`hermes_tool_duration_milliseconds_*` 改为 `gen_ai_execute_tool_duration_seconds_*`，子智能体和审批直方图同理。
- **span** 面板和告警的改法与 Tempo 示例相同。span 指标序列会出现新的 `span_name` 值：`api.<model>` → `chat <model>`，`tool.<name>` → `execute_tool <name>`，`agent` → `hermes.turn`。`invoke_agent hermes.session` 和 `hermes.logical_llm_call` 是新序列。
- **错误告警**现在还会看到会话 span 和逻辑调用上的 `ERROR`。按 `hermes.turn` 计数，每个失败的轮次只计一次。

## 步骤 {#steps}

1. 在保存的查询、仪表盘、告警和评估规则中搜索 span 名称 `agent`、`cron`、`llm.`、`api.`、`tool.`、`skill.`、`approval.` 和 `subagent.`。
2. 把每个名称替换为对应的 2.0 名称（[表格](#span-names-parents-and-kinds)），或替换为对两个版本都有效的属性匹配。
3. 从 `hermes.turn` 读取轮次摘要、轮次的输入和输出及其用量（用量也可从会话 span 读取）。
4. 从子智能体的 `invoke_agent hermes.session` 读取 `hermes.subagent.*`。
5. 如果你之前按 `openinference.span.kind = AGENT` 统计轮次，请改为统计 `hermes.turn`。
6. 如果 Hermes 的环境为其他工具设置了 `OTEL_SERVICE_NAME`，请检查 `service.name` 是否仍是后端过滤所用的值。
7. 删除旧的 `hermes_otel_live.db`（[方法](#the-old-database)）。方便时重命名本地存储的配置键和变量（[表格](#the-local-store)）；旧名称仍然有效。
8. 在只查询的后端条目上，把 `traces: false`（以及 `metrics: false`、`logs: false`）替换为 `mode: read_only`。
9. 把面板、告警和 `disable_metrics` 条目从 `hermes.tool.duration`、`hermes.subagent.duration` 和 `hermes.approval.duration` 迁走（[表格](#removed-metrics)）。
