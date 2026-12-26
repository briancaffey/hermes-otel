---
sidebar_position: 9
title: "日志与事件"
description: "第三种信号：Python 日志记录和结构化的 hermes.* / GenAI 事件，精确归属到轮次，经过脱敏，发往任意 OTLP 日志后端和本地存储。"
---

# 日志与事件 {#logs-and-events}

日志信号有两个开关。两者都**默认关闭**，并且各自独立工作。

| 开关 | 发送 |
|---|---|
| `logs.capture` | 来自 Hermes 的 logger 及其导入的每个库的 Python `logging` 记录 |
| `logs.events.enabled` | 插件自己的结构化事件：每次工具调用、审批、API 错误、轮次、子智能体运行、模型调用等各一条记录 |

在每个目的地之前运行一个处理器。它添加记录所属轮次的 trace（链路追踪）和 span id，添加会话属性，删除 Hermes 的宿主内部属性，并对密钥脱敏。因此在 Grafana、SigNoz、OpenObserve 和 Uptrace 中，一行日志可以链接到它的 span，本地存储也与每个后端保存相同的记录。

## 配置 {#configuration}

所有日志设置都在 `hermes_otel.yaml` 中的一个 `logs:` 块下：

```yaml
logs:
  capture: true                  # 转发 Python logging 记录；默认关闭
  level: INFO                    # DEBUG, INFO, WARN, ERROR
  attach_logger: null            # null = 根 logger；或 logger 名称，例如 "agent" 或 "hermes_otel"
  exclude_loggers: [opentelemetry, urllib3, httpx, httpcore, requests, openai,
                    asyncio, hpack, grpc, websockets, charset_normalizer, markdown_it]
  logger_levels: {gateway.config: WARNING}   # 按 logger 设置的最低级别
  only_in_turn: false            # 丢弃无法关联到会话的行
  max_attribute_length: 4096     # 导出的字符串属性的最大长度
  batch:
    schedule_delay_ms: 1000
    max_queue_size: 2048
    max_export_batch_size: 512
    export_timeout_ms: 30000
  events:
    enabled: false               # `events: true` 是 `events: {enabled: true}` 的简写
    content: inherit             # inherit（跟随 content_capture）| full | preview | off
    stream_chunks: false         # 每个流式增量一个 llm.chunk 事件
```

每个键也有一个扁平字段（`capture_logs`、`log_level`、`log_events` 等），并且除 `log_logger_levels` 外都有一个 `HERMES_OTEL_<FIELD>` 环境变量，例如 `HERMES_OTEL_CAPTURE_LOGS=true`。如果块和扁平字段不一致，以块为准并记录警告。[配置 schema](/reference/config-schema) 列出了所有字段。

`level`、`logger_levels` 和 `local_store.log_min_level` 接受 `WARN` 或 `WARNING`。存储和导出的记录使用 OTel 的写法（`WARN`、`FATAL`）。

### 按后端设置 {#per-backend}

后端条目的 `logs:` 可以是 `true`、`false` 或一个映射。映射会为该后端开启日志，并收窄全局设置：

```yaml
backends:
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    logs:
      level: WARN                # 该后端只接收 WARN 及以上
      exclude_loggers: [tools]   # 追加到全局列表
      logger_levels: {gateway: ERROR}
      only_in_turn: true
      events: {content: off}     # 该后端的事件不带内容
```

按后端的设置只能**更严格**。更宽松的值会记录警告并保留全局值。密钥脱敏是全局的。

哪些后端类型接受日志：见[信号支持](/backends/overview#signal-support)。如果没有配置的后端接受日志，记录仍会写入本地存储，启动日志显示 `Logs → local store only`。

### 循环保护 {#the-loop-guard}

导出器通过 HTTP 使用 `urllib3`、`requests` 和 `httpx` 发送日志批。如果采集了这些 logger，每次导出都会记录一行，而这一行又会在下次被导出，如此往复。默认的 `exclude_loggers` 列表屏蔽了它们，以及 Hermes 设为 `WARNING` 的第三方 logger。如果你替换该列表，请保留 `opentelemetry`、`urllib3`、`httpx`、`httpcore` 和 `requests`。要调试导出器，请改用 `attach_logger: hermes_otel`。

## 事件 {#events}

事件是一条带有 `event_name` 的 OTel 日志记录，在插件自己的 scope（`hermes_otel`）上发出。事件不使用 Python `logging`，因此在 `logs.capture: false` 时也能工作。它们携带轮次的 trace context、会话属性，以及与所对应 span 相同的属性名。它们和其他所有记录一样被脱敏。指标仍是总量；事件是单次发生的记录。

```yaml
logs:
  events:
    enabled: true
    content: inherit
```

`logs.events: true` 等同于 `enabled: true`。

`content` 只控制内容属性（`gen_ai.input.messages`、`gen_ai.output.messages`、`gen_ai.system_instructions`、`gen_ai.tool.call.arguments`、`gen_ai.tool.call.result`、`input.value`、`output.value`、子智能体的目标和摘要）。`full` 保留 span 上的内容，`preview` 截断到 `preview_max_chars`，`off` 删除它们。id、计数、状态和时长始终发送。在 `content_capture: off` 下，所有事件都不带内容。

按后端设置时，`logs: {events: {enabled: false}}` 为该后端丢弃事件，`logs: {events: {content: off}}` 在该后端移除事件内容。

| 事件 | 发出时机 |
|---|---|
| `hermes.turn.start`、`hermes.turn.end` | 轮次开始和结束 |
| `hermes.tool.call` | 每次工具调用 |
| `hermes.approval.decision` | 每次审批答复 |
| `hermes.api.error` | 每次失败的提供方请求 |
| `hermes.subagent.start`、`hermes.subagent.stop` | 子智能体运行 |
| `hermes.session.finalize` | 会话结束 |
| `hermes.kanban.transition` | 每次[看板状态转换](/reference/hooks#kanban-board-transitions) |
| `hermes.auxiliary.call` | 每次辅助 LLM 尝试（生成标题、压缩、MoA、视觉等） |
| `gen_ai.client.inference.operation.details` | 每次模型调用：OTel GenAI 推理记录 |
| `commit` | 每次通过 terminal 工具成功执行的 `git commit`（命名与 opencode-plugin-otel 一致） |
| `skill.load` | 通过工具调用加载的技能（NeMo Relay 的名称） |
| `compaction` | 一次已提交的压缩（NeMo Relay 的名称；Hermes 不报告跳过或失败的尝试） |
| `llm.chunk` | 每个流式增量，仅在 `stream_chunks: true` 时（见下文） |

每个事件的严重级别、钩子和属性：见[日志事件参考](/reference/log-events)。被阻止的工具、被拒绝的审批或被阻止的看板卡片为 `WARN`。失败的轮次或不可重试的 API 错误为 `ERROR`。`hermes.tool.duration_s` 和 `hermes.turn.duration_s` 只存在于事件上。

### 流式分块 {#stream-chunks}

默认情况下，插件**不**记录每个流式分块。

`logs.events.stream_chunks: true` 开启它。它需要开启 `logs.events`。插件随后注册 Hermes 的 `on_stream_delta` 钩子，并为每个流式增量发出一个 `llm.chunk` 事件（`INFO`）。

| 携带 | 从不携带 |
|---|---|
| `hermes.chunk.index`（在流中的位置）、`hermes.chunk.kind`（`text` 或 `reasoning`）、`hermes.chunk.chars`、`hermes.turn.id`、`hermes.api.iteration`、模型、提供方 | 增量文本。每个分块的用量、结束原因或 choice 索引（Hermes 不报告这些） |

开销：每个增量一条日志记录，因此一个长回答会产生很多记录。开关关闭时，插件不注册该钩子，Hermes 也不会为它排队任何内容。

### 读取方中的事件 {#events-in-the-readers}

Hermes Desktop 以徽标显示事件名称，并可以只筛选事件或筛选某个事件名称。`otel.py logs --events-only` 和 `otel.py logs --event <name>` 作用相同。如果后端没有 OTLP `event_name` 列，适配器按插件在每个事件上设置的 `event.name` 属性进行筛选。

## id 从哪里来 {#where-the-ids-come-from}

Hermes 从它自己的线程记录日志，在那些线程上插件的 span 不是当前 context。因此插件自己为每条记录确定归属。它从不猜测，并在 `hermes.log.attribution` 中记录所用方法：

| `hermes.log.attribution` | 何时 | 使用的 id |
|---|---|---|
| `context` | 记录日志的线程上有当前 span | 记录自身的 id |
| `session_tag` | Hermes 在记录上放了会话 id，或记录在 `hermes.session_id` 中指明了会话 | 该会话最内层的未结束 span。在两个轮次之间，用最近一个轮次。在会话的第一个 span 之前，用即将打开的会话 span 的 id。 |
| `single_session` | 恰好只有一个会话有正在运行的轮次 | 该会话最内层的未结束 span |
| *（无）* | 有多个活动会话且该行未指明任何会话 | 无。错误的会话 id 比没有更糟。 |

Hermes 只在智能体的轮次线程上设置会话标签。工具执行、平台适配器和网关日常维护从其他线程记录日志，因此它们依赖 `single_session` 这一级。在有多个用户的网关上，这些行保持未归属状态。

一条已关联的记录如下所示：

```
{
  body: "tool complete tool=Bash outcome=completed",
  severity_text: "INFO",
  trace_id: "4bf92f3577b34da6...",   # 该轮次的 trace
  span_id:  "00f067aa0ba902b7",       # 该轮次最内层的未结束 span
  attributes: {
    "hermes.session_id": "20261003_201501_ab12",
    "gen_ai.conversation.id": "20261003_201501_ab12",
    "hermes.log.attribution": "session_tag",
    "code.function.name": "...", "code.file.path": "...", "code.line.number": 123
  },
  resource: { "service.name": "hermes-agent", "hermes.profile": "default", ... }
}
```

在 Grafana 中，Loki 基于 `trace_id` 的派生字段可打开 Tempo trace，Tempo 的 "Logs for this span" 会对 Loki 执行 `{trace_id="<id>"}`。

## 什么从不离开本机 {#what-never-leaves-the-machine}

- Hermes 在每条记录上放置 `hermes_home` 和 `session_tag`。处理器删除这两个属性，以及任何以 `.raw_home` 或 `_home_path` 结尾的属性。`session_tag` 先被转为 `hermes.session_id`。
- 在任何目的地看到记录之前，正文和每个属性（任意嵌套深度）中的密钥都会被脱敏。凭据类映射键（例如 `password`）下的字符串会被遮盖。在 Hermes 内部，脱敏器是 Hermes 的 `agent.redact`（它遵循 `security.redact_secrets` / `HERMES_REDACT_SECRETS`），否则使用[隐私](/configuration/privacy#secrets-in-span-content)中描述的内置规则集。
- 隐私设置：`logs.events.content: inherit` 跟随 `content_capture`。`capture_tool_command`、`capture_tool_target` 和 `capture_error_message: false` 也作用于事件和 `hermes.api.error` 的正文。
- **转发的日志记录不受隐私模式过滤。** 正文就是 Hermes 或某个库记录的内容。密钥会被脱敏，但其他敏感文本会通过。使用 `exclude_loggers`、`logger_levels` 或 `only_in_turn: true` 来收窄范围。

使用 Hermes 脱敏器的开销：75 字符的一行约 34 µs，每 1 KB 73 µs，每 1 MB 纯文本 75 ms，每 1 MB 含密钥的文本最多 580 ms。内置规则集对相同大小耗时 8 µs 到 84 µs。

## 启动日志 {#startup-log}

```text
[hermes-otel] ✓ Logs → 2 backend(s), local store (attached to root, level=INFO, events on)
[hermes-otel] ✓ Log events → 2 backend(s), local store (stdlib logs not captured)
[hermes-otel] Logs → local store only (no configured backend accepts OTLP logs: phoenix)
```

| 行 | 含义 |
|---|---|
| `✓ Logs →` | `logs.capture` 已开启（两个开关都开启时显示 `events on`） |
| `✓ Log events →` | 只有事件 |
| `Logs → local store only` | 没有配置的后端接受日志 |

"Attached to `hermes_otel`" 表示采集范围限定在该 logger，因此不会发送 Hermes 自己的 logger。如果没有出现任何一行，请检查 `opentelemetry-sdk` 至少为 1.35，以及插件读取的是你编辑的那个配置文件（About 视图显示路径）。

## 日志与其他信号的关系 {#how-logs-fit-with-the-other-signals}

- 日志、事件、trace 和指标共享同一个 `Resource`（`service.name`、`service.version`、`hermes.profile`、`global_tags`、`resource_attributes`、`project_name`）。`common_attributes` 会加到每条记录上。见[哪些属性到达哪种信号](/configuration/yaml#which-attributes-reach-which-signal)。
- 每个支持日志的后端有自己的批处理器，由 `logs.batch.*` 调整。慢的后端不会阻塞快的后端。
- 日志在轮次结束和退出时与 span 和指标一起刷新。
- `hermes -z` 会为整个进程禁用 Python logging。采集开启时，插件把该阈值降到刚好低于 `level`，因此一次性运行也会导出日志。移除处理器时恢复该阈值。
- 在 `opentelemetry-sdk` 1.46 及以后，插件使用 `opentelemetry-instrumentation-logging` 处理器（已声明的依赖）代替 SDK 中已移除的 `LoggingHandler`。其他不变。
- 一个 Hermes 进程可以同时服务多个 profile（桌面应用的后端服务全部 profile）。每个 profile 的插件副本有自己的日志处理器，只接收 Hermes 在该 profile 的主目录下记录的日志，因此各 profile 的日志进入它自己的后端和本地存储。

## 验证 {#verifying}

1. **本地存储。** 打开一个开关，运行一个轮次，然后运行 `python3 ${HERMES_SKILL_DIR}/scripts/otel.py logs --since 1h`，或直接查询该文件：

   ```bash
   sqlite3 "$HERMES_HOME/hermes_otel_local.db" "select level, json_extract(data,'$.event_name'), trace_id, json_extract(data,'$.attributes.\"hermes.log.attribution\"'), substr(json_extract(data,'$.body'),1,60) from events where kind='log' order by ts desc limit 10"
   ```

   轮次期间记录的行有 32 位十六进制的 `trace_id` 和归属值。两个轮次之间记录的行两者都没有。
2. **后端。** `tests/smoke/test_hermes_openobserve_logs.py` 运行一个真实轮次，并检查 OpenObserve 中已归属的记录的 `trace_id` 与某个 span 匹配。
3. **单元测试。** `tests/unit/test_logs_correlation.py`（id、归属、脱敏）和 `tests/unit/test_log_events.py`（事件、内容模式、按后端收窄）。

## 另请参阅 {#see-also}

- [日志事件参考](/reference/log-events)：所有事件，由代码生成。
- [限制](/reference/limitations#logs-are-attributed-exactly-or-not-at-all)。
