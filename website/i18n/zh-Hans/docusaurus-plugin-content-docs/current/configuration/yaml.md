---
sidebar_position: 6
title: "hermes_otel.yaml"
description: "按主题介绍插件的配置文件：资源属性、内容、指标、关闭仪器和 span 类别、生命周期以及后端。"
---

# `hermes_otel.yaml` {#hermes_otelyaml}

本页按主题介绍配置文件及其默认值。[配置 schema](/reference/config-schema) 由代码生成，列出所有字段。仓库附带一个带注释的 `config.yaml.example`。文件的位置以及环境变量如何覆盖它，见[概览](/configuration/overview)。

## 项目和资源属性 {#project-and-resource-attributes}

```yaml
project_name: hermes-agent          # openinference.project.name；Phoenix 的项目。环境变量：HERMES_OTEL_PROJECT_NAME，其次 OTEL_PROJECT_NAME
# service_name: hermes-agent        # service.name；OTEL_SERVICE_NAME 优先于它，resource_attributes.service.name 优先于两者
service_name_from_profile: false    # 每个命名配置档作为单独的服务上报；见 /configuration/profiles

resource_attributes:                # 合并到每种信号的 OTel Resource 中
  team: platform
  env: prod

common_attributes:                  # 写到每个 span、日志记录和指标数据点上
  team: otel

headers:                            # 添加到每个 OTLP 请求；后端自己的请求头优先
  X-Scope-OrgID: tenant-a
```

- 插件自己设置 `service.name`、`service.instance.id`、`service.version`、`process.pid` 和 `hermes.profile`。
- `global_tags` 是 `resource_attributes` 的旧写法。它会被合并并记录警告，冲突时以 `resource_attributes` 为准。
- 此文件是请求头的唯一来源。SDK 的 `OTEL_EXPORTER_OTLP_*HEADERS` 变量被忽略，因此一个后端的令牌永远不会发到另一个后端。会过期的令牌见[短期凭据](/configuration/short-lived-credentials)。

### 哪些属性到达哪种信号 {#which-attributes-reach-which-signal}

`resource_attributes` 描述进程。它们随 OTLP Resource 传输，而并非每个后端都按信号对 Resource 建索引（Loki 标签、Mimir 序列、OpenObserve 列）。`common_attributes` 直接写在数据点上，因此 `team=otel` 在任何后端上都能过滤 trace（链路追踪）、日志和指标。

| 键 | span | 日志记录和事件 | 指标数据点 | Resource |
|---|---|---|---|---|
| `resource_attributes`（以及 `global_tags`） | 通过 Resource | 通过 Resource | 通过 Resource | 是 |
| `common_attributes` | 插件 provider 上的每个 span，包括 MCP 和 httpx span | 每条记录和事件，在脱敏和长度上限之前 | 插件仪器的每个数据点；不包括主机指标或 SDK 的 `otel.sdk.*` 序列 | 否 |
| `project_name` | 通过 Resource（`openinference.project.name`） | 通过 Resource | 通过 Resource | 是 |
| 配置档 | 根 span 上的 `hermes.profile` | — | `profile` 标签 | `hermes.profile` |
| 会话 id | 根 span 上的 `session.id` / `hermes.session.id` | `hermes.session_id` / `gen_ai.conversation.id` | 从不（仅 `claude_code.*` 仪器，需 `metric_name_compat_session_id`） | 否 |

`common_attributes` 的规则：

- 值是标量（字符串、数字、布尔）。键最多 64 个字符。
- `hermes.`、`gen_ai.` 和 `service.` 下的键是保留的。被拒绝的条目会被丢弃并记录警告；其余照常生效。
- 如果插件已经设置了某个键，以插件的值为准。
- 这些值不会使指标序列成倍增加，但它们是每个序列标识的一部分。修改值并重启会开始新的序列。

## 内容采集 {#content-capture}

```yaml
content_capture: "full"             # full · preview · off
content_conventions: "both"         # both · genai · openinference
tool_definitions: "names"           # names · full · off
preview_max_chars: 1200             # 按类别：tool_input_/tool_output_/llm_input_/llm_output_preview_max_chars
capture_conversation_history: false
conversation_history_max_chars: 20000
capture_sender_id: false            # 网关会话：hermes.sender.id 和 user.id；可能识别出具体的人
capture_tool_command: true          # 见隐私：工具命令、目标和错误文本
capture_tool_target: true
capture_error_message: true
```

见[对话采集](/configuration/conversation-capture)和[隐私模式](/configuration/privacy)。

## 采样 {#sampling}

```yaml
sample_rate: null                   # null = 所有 trace；0.25 = 25% 的 trace，始终是完整的 trace
```

见[采样](/configuration/sampling)。

## 日志 {#logs}

```yaml
logs:
  capture: false                    # 转发 Python logging 记录
  level: INFO
  events:
    enabled: false                  # 结构化的 hermes.* / GenAI 事件
```

所有键见[日志与事件](/configuration/logs)。

## 指标 {#metrics}

```yaml
emit_genai_metrics: true            # 同时发出 OTel GenAI 指标（gen_ai.client.*、gen_ai.agent.*）
metrics_temporality: null           # cumulative · delta；null = SDK 默认；SigNoz、Uptrace、Elastic 默认为 delta
metrics_histogram: explicit         # explicit · exponential
metrics_label_limit: 100            # 每个标签（例如 model）的不同取值上限，超出部分归为 "other"；0 = 不设上限
metric_name_compat: "off"           # off · claude_code · both；见 /guides/claude-code-dashboards
flush_interval_ms: 60000            # 指标导出的间隔
```

后端条目自己的 `metrics_temporality` 优先。见[指标参考](/reference/metrics)。

## 关闭指标和 span 类别 {#disable}

两个列表用于关闭单个仪器和整类 span。其他一切照常发送。

```yaml
disable_metrics:                    # 环境变量：HERMES_OTEL_DISABLE_METRICS=model.usage,token_usage
  - model.usage
  - hermes.approval.wait.duration
disable_spans:                      # 环境变量：HERMES_OTEL_DISABLE_SPANS=approval,skill
  - approval
```

**`disable_metrics`。** 被关闭的仪器从不创建、记录或导出，本地存储中也没有。`all` 关闭所有仪器。未知名称会记录一条列出有效名称的警告；2.0 中移除的名称（`hermes.tool.duration`、`hermes.subagent.duration`、`hermes.approval.duration`）会记录一条指明其替代项的警告。每个仪器接受多种写法：

[//]: # (generated:disable-metrics:start)

| Instrument | Also accepted |
|---|---|
| `hermes.span.swept.count` | `span.swept`, `span.swept.count`, `span_swept` |
| `hermes.session.count` | `session.count`, `session_count` |
| `hermes.session.turns` | `session.turns`, `session_turns` |
| `hermes.session.duration` | `session.duration`, `session_duration` |
| `hermes.active_time.total` | `active.time`, `active_time`, `active_time.total` |
| `hermes.token.usage` | `token.usage`, `token_usage` |
| `hermes.prompt_cache.tokens` | `prompt.cache.tokens`, `prompt_cache.tokens`, `prompt_cache_tokens` |
| `hermes.prompt_cache.observations` | `prompt.cache.observations`, `prompt_cache.observations`, `prompt_cache_observations` |
| `hermes.cost.usage` | `cost.usage`, `cost_usage` |
| `hermes.message.count` | `message.count`, `message_count` |
| `hermes.model.usage` | `model.usage`, `model_usage` |
| `hermes.auxiliary.count` | `auxiliary.count`, `auxiliary_count` |
| `hermes.skill.inferred` | `skill.inferred`, `skill_inferred` |
| `hermes.subagent.count` | `subagent.count`, `subagent_count` |
| `hermes.api.error.count` | `api.error.count`, `api_error_count` |
| `hermes.retry.count` | `retry.count`, `retry_count` |
| `hermes.kanban.task.count` | `kanban.task.count`, `kanban_task_count` |
| `hermes.api.time_to_first_chunk` | `api.time.to.first.chunk`, `api.time_to_first_chunk`, `api_time_to_first_chunk` |
| `hermes.command.count` | `command.count`, `command_count` |
| `hermes.commit.count` | `commit.count`, `commit_count` |
| `hermes.human_input.count` | `human.input.count`, `human_input.count`, `human_input_count` |
| `hermes.skill.lifecycle.count` | `skill.lifecycle.count`, `skill_lifecycle_count` |
| `hermes.transcription.count` | `transcription.count`, `transcription_count` |
| `hermes.kanban.dispatch.count` | `kanban.dispatch.count`, `kanban_dispatch_count` |
| `hermes.kanban.dispatch.result` | `kanban.dispatch.result`, `kanban_dispatch_result` |
| `hermes.kanban.task.updated` | `kanban.task.updated`, `kanban_task_updated` |
| `hermes.approval.count` | `approval.count`, `approval_count` |
| `gen_ai.execute_tool.duration` | `tool.duration.s`, `tool_duration_s` |
| `hermes.approval.wait.duration` | `approval.wait.duration`, `approval.wait.s`, `approval_wait_s` |
| `hermes.subagent.run.duration` | `subagent.run.duration`, `subagent.run.s`, `subagent_run_s` |
| `hermes.tool.duration` | `tool.duration`, `tool_duration` |
| `hermes.approval.duration` | `approval.duration`, `approval_duration` |
| `hermes.subagent.duration` | `subagent.duration`, `subagent_duration` |
| `gen_ai.client.token.usage` | — |
| `gen_ai.client.operation.duration` | — |
| `gen_ai.client.operation.time_to_first_chunk` | — |
| `gen_ai.agent.token.usage` | — |
| `claude_code.session.count` | — |
| `claude_code.token.usage` | — |
| `claude_code.cost.usage` | — |
| `claude_code.active_time.total` | — |

[//]: # (generated:disable-metrics:end)

**`disable_spans`。** 被关闭的 span 不被记录。它的子 span 挂到最近的被记录的祖先上：关闭 `llm` 时，`chat` span 直接位于 `hermes.turn` 之下。钩子仍会运行，因此该类别的指标仍会记录；要关闭它们请用 `disable_metrics`。`all` 会被拒绝；要停止整个 trace，请设置后端的 `traces` 模式。会话 span 和 `hermes.turn` 不能关闭。类别名称沿用 1.x 的写法：

| 类别 | 关闭的 span |
|---|---|
| `api` | `chat <model>`（一次提供方请求） |
| `llm` | `hermes.logical_llm_call`（一个模型步骤） |
| `tool` | `execute_tool <tool>` |
| `approval` | `hermes.approval <pattern>` |
| `skill` | `hermes.skill <name>` |
| `subagent` | 子智能体的 `invoke_agent hermes.session` span |
| `auxiliary` | 辅助调用的逻辑调用和 `chat` span（[辅助调用](/architecture/span-hierarchy#auxiliary)）；`api` 和 `llm` 不影响它们 |
| `kanban` | `kanban.*` |
| `human_input` | `human_input.<kind>` |

[//]: # (generated:disable-spans:start)

`tool`, `api`, `llm`, `approval`, `skill`, `subagent`, `kanban`, `auxiliary`, `human_input`

[//]: # (generated:disable-spans:end)

插件在启动时记录这两个列表。

## 技能和 MCP {#skills-and-mcp}

```yaml
skill_spans: true                   # 从技能加载到轮次结束的 hermes.skill <name> span；属性和计数器在两种情况下都会记录
suppress_mcp_ping_spans: true       # 丢弃成功的 MCP 保活 ping span；失败的 ping 保留
suppress_mcp_traffic_spans: false   # true 时丢弃在轮次之外发送的全部 MCP 连接 span（ping、握手、工具列表），失败的也丢弃
```

见 [span 层级 → `hermes.skill`](/architecture/span-hierarchy#skill)。

## 加入外部 trace 和启动探测 {#joining-an-outer-trace-and-the-startup-probe}

```yaml
remote_parent: true                 # 设置了 HERMES_OTEL_TRACEPARENT 时，把每个轮次根 span 挂到它下面
probe_backends: true                # 启动时对每个后端做一次 TCP 连接；记录可达或不可达；不发送数据
discovery_prompt: false             # 添加一段介绍遥测和可观测性技能的系统提示词
```

看板工作进程的交接使用普通的 `TRACEPARENT`，与此无关。见[加入外部 trace](/reference/env-vars#join-an-outer-trace)。

## 本地存储和主机指标 {#local-store-and-host-metrics}

```yaml
local_store:
  enabled: true
  max_rows: 1000
  retention_hours: 168
host_metrics: false                 # CPU 和 GPU 采样
host_metrics_gpu: auto              # auto · amd · nvidia · off
host_metrics_interval_ms: 1000      # 最小 50
```

见[本地存储](/configuration/local-store)和[主机指标](/configuration/host-metrics)。

## 生命周期 {#lifecycle}

```yaml
trace_scope: turn                   # turn：每个轮次一个 trace · session：每个会话一个 trace
session_idle_timeout_ms: 1800000    # trace_scope session：超过这么久没有轮次则结束会话 span
root_span_ttl_ms: 600000            # 关闭 10 分钟没有 span 活动的轮次（final_status 为 timed_out 或 interrupted）
subagent_span_ttl_ms: 86400000      # 关闭 24 小时无动静的子智能体会话 span
force_flush_on_session_end: true    # 每个轮次结束时先刷新 span，再刷新指标和日志（后台，每个后端 500 ms）
force_flush_wait_ms: 1500           # 轮次等待该刷新的时长；决定 hermes -z 运行能导出多少；0 = 不等待
```

见[孤立 span 清扫](/architecture/orphan-sweep)和 [trace 范围](/architecture/span-hierarchy#trace-scope)。

## span 批量导出 {#span-batch-export}

每个后端有自己的批处理器。默认值适合几乎所有工作负载。

```yaml
span_batch_max_queue_size: 2048     # 每个后端缓冲的 span 数；满时丢弃最旧的
span_batch_schedule_delay_ms: 1000
span_batch_max_export_batch_size: null   # null = 512；content_capture 为 full 时为 64
span_batch_export_timeout_ms: 30000
```

见[批量导出](/configuration/batch-export)。

## 后端 {#backends}

```yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
  - type: langfuse
    public_key_env: LANGFUSE_PUBLIC_KEY
    secret_key_env: LANGFUSE_SECRET_KEY
    base_url: https://cloud.langfuse.com
```

没有 `backends:` 列表时，插件使用环境变量检测。除 `type` 和 `endpoint` 外的常用条目键：

| 键 | 用途 |
|---|---|
| `mode`、`traces`、`metrics`、`logs` | 按条目和按信号的[读写模式](/configuration/read-write-modes) |
| `headers`、`headers_helper` | 静态请求头；[短期凭据](/configuration/short-lived-credentials) |
| `certificate_file` | 私有 CA |
| `client_certificate_file`、`client_key_file` | mTLS |
| `protocol: grpc`、`insecure` | 仅 `type: otlp`；见 [gRPC 和 TLS](/backends/otlp#grpc-and-tls) |

[配置 schema](/reference/config-schema#backends-entries) 列出所有条目键。见[多后端](/backends/multi-backend)。

导出器和读取方以相同方式解析凭据。内联值（`secret_key: ...`）优先于 `*_env` 键所指定的环境变量，后者又优先于厂商自己的变量（`LANGFUSE_SECRET_KEY`）。推荐使用 `*_env`，让密钥不出现在文件中。
