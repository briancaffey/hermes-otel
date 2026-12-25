---
sidebar_position: 2
title: "隐私模式"
description: "content_capture: off 不记录提示词、回复、工具参数或工具结果，同时保留结构元数据。"
---

# 隐私模式 {#privacy-mode}

默认情况下（`content_capture: full`），插件记录用户消息、模型回复、工具参数和工具结果，包括每个 `chat` span 上的完整提示词和回复。当内容不得离开本机时，请关闭它。

## 开关 {#the-switch}

```yaml
content_capture: "off"
```

或 `HERMES_OTEL_CONTENT_CAPTURE=off`。

| 值 | 记录 |
|---|---|
| `full`（默认） | `chat` span 上的完整提示词和回复，以及预览 |
| `preview` | 按 `preview_max_chars`（1200）截断的预览，没有完整的提示词或回复 |
| `off` | 无内容 |

`capture_previews: false` 是 `off` 的旧写法。

在 `preview` 和 `full` 中，被截断的预览以 `...` 结尾，并带有 `hermes.preview.<input|output>.truncated = true` 和 `.original_chars`。

## `off` 移除什么 {#what-off-removes}

这些属性**从不设置**。它们不是先设置再脱敏，因此任何读取方都无法恢复它们。

| span | 属性 |
|---|---|
| `chat` | `gen_ai.input.messages`、`gen_ai.output.messages`、`gen_ai.system_instructions`、`input.value`、`output.value` |
| `hermes.turn`、`invoke_agent hermes.session` | `input.value`（用户消息）、`output.value`（回复） |
| `execute_tool` | `input.value`（参数）、`output.value`（结果） |
| `hermes.approval` | `hermes.approval.command`、`hermes.approval.description` |
| 子智能体会话 | 目标和摘要预览 |
| 任意 | [对话采集](/configuration/conversation-capture)的对话历史 JSON |

保留的内容：span 树、计时、工具名称和结果、token 计数、模型、提供方、结束原因、轮次摘要、审批决定和等待时间，以及所有指标。

启动时插件记录：

```text
[hermes-otel] ⚠ content_capture=off — prompts, tool I/O and responses are not recorded
```

## 工具命令、目标和错误文本 {#tool-commands-targets-and-error-text}

`content_capture: off` **不会**移除三类文本，因为它们让 trace（链路追踪）可以调试：shell 命令（`hermes.tool.command`）、文件路径或 URL（`hermes.tool.target`）以及错误文本。它们被截断到 500 个字符，并经过密钥脱敏。它们仍然可能提到客户姓名或引用其数据。三个设置可以移除它们，在任何 `content_capture` 模式下都有效：

```yaml
capture_tool_command: false    # HERMES_OTEL_CAPTURE_TOOL_COMMAND
capture_tool_target: false     # HERMES_OTEL_CAPTURE_TOOL_TARGET
capture_error_message: false   # HERMES_OTEL_CAPTURE_ERROR_MESSAGE
```

| 设置（默认 `true`） | `false` 移除 |
|---|---|
| `capture_tool_command` | 工具 span 上的 `hermes.tool.command`，`hermes.turn` 上的 `hermes.turn.tool_commands` |
| `capture_tool_target` | 工具 span 上的 `hermes.tool.target`，`hermes.turn` 上的 `hermes.turn.tool_targets` |
| `capture_error_message` | `error.message`、`exception.message`、`exception.stacktrace`（属性和 `exception` 事件）、span 状态描述，以及 `hermes.api.error` 事件正文中的错误文本 |

保留的内容：工具名称、`hermes.tool.outcome`、`error.type`、`exception.type`、HTTP 状态码、`ERROR` 状态、token、费用、计时、模型和会话标识。

这些文本在每个已结束 span 进入本地存储和各后端之前必经的那一遍处理中移除，[事件](/configuration/logs)则在发出前移除。如果某个设置为 `false` 时该处理对某个 span 失败，该 span 会被丢弃。

三个设置都为 `false` 且 `content_capture: "off"` 时，任何 span 或事件上都没有提示词、回复、工具参数、工具结果、命令、路径、URL 或错误文本。启动日志会增加：

```text
[hermes-otel] ⚠ not recorded: tool commands, tool targets, error messages
```

`disable_spans: [tool]` 不能替代它们：`hermes.turn` 仍保留汇总值。

## span 内容中的密钥 {#secrets-in-span-content}

`content_capture` 放行的任何内容都会在离开进程之前脱敏，作用于每个 span、每个后端以及本地存储。

| 部分 | 行为 |
|---|---|
| 脱敏器 | 在 Hermes 内运行时使用 Hermes 自己的 `agent.redact`。否则使用内置规则集：密钥前缀（`sk-…`、`ghp_…`、`AKIA…`）、`Bearer` / `Basic` 凭据、`Authorization`、`x-api-key`、`password=` 赋值，以及 `scheme://user:password@host` 中的密码。 |
| 键值处理 | 在脱敏器之后运行。捕获自由文本中的键值对：`password=…`、`Password: …`、`api_key: …`、`client_secret = "…"`、`?token=…`、`x-api-key: …`。 |
| Bearer / Basic 处理 | 在脱敏器之后运行。捕获文本中任何位置的 `Bearer <token>` 和 `Basic <base64>`，而不仅限于 `Authorization` 头。Bearer 的值达到 8 个字符且字母与数字混合，或含有 20 个字符的连续片段时，视为令牌。Basic 的值能解码为 `user:password` 时视为凭据。此处理会保留“Bearer authentication”之类的短语；在 Hermes 之外使用的内置规则集则会一并遮盖。 |
| 开关 | `security.redact_secrets: false` 或 `HERMES_REDACT_SECRETS=false` 会将它们全部关闭。这与 Hermes 用于自身日志的开关相同。 |
| 属性 | `SENSITIVE_ATTRIBUTES`（`hermes_otel/semconv.py`）中的自由文本属性：`input.value`、`output.value`、`gen_ai.*.messages`、`gen_ai.system_instructions`、`gen_ai.tool.call.arguments` / `.result`、`hermes.tool.command` / `.target`、轮次汇总值、审批、人工输入、子智能体和看板文本、`error.message`、`exception.*` 和状态描述。id、模型名称、计数和枚举值从不改动。 |
| JSON | JSON 值会被解析并逐个字符串脱敏，因此仍是有效的 JSON。凭据类键下的值（`{"api_key": "…"}`）总会被检查。 |
| 预览 | 超过预览上限的文本先脱敏再截断，因此截断不会让密钥漏过。在 500 个字符处截断的命令、路径、URL 和错误文本也是如此。 |

键值处理如何判断：

- 键必须是完整的单词。`db_password` 算。`max_tokens`、`token_count` 和 `keyboard` 不算。
- 以下值保持原样：字面量和类型名（`true`、`null`、`str`）、引用和表达式（`$VAR`、`${X}`、`get_token()`、`self.password`、`<your key>`），以及带空格分隔符之后的不加引号的小写单词（`password = password_input`）。
- 类密码的键会遮盖任何其他值。`token`、`secret` 和 `*_key` 只遮盖不透明的值：八个或更多字符，字母与数字混合或大小写混合。

**限制。** 脱敏基于模式匹配。个人数据、内部主机名以及没有已知形态的密钥仍会通过。只有 `content_capture: off` 能保证提示词和工具文本留在本机。只有[上面三个设置](#tool-commands-targets-and-error-text)能对命令、目标和错误文本做同样的保证。

**开销。** 该处理对每个已结束的 span 运行一次，由本地存储和所有后端共享。对同时带两种属性约定的 `chat` span 使用 Hermes 脱敏器时，测得内容为 30 KB 时约 6 ms，120 KB 时 23 ms，0.9 MB 时 180 ms。没有内容属性的 span 没有开销。超过预览上限的值还会在截断前脱敏，范围只到预览末尾再加 4,096 个字符：默认 1,200 字符时，每个值 2 到 8 ms，与其大小无关。

## 提供方密钥 {#provider-keys}

插件不导出任何凭据。它只在为一次调用计价时才向 Hermes 请求凭据：

1. 它在 Hermes 配置中找到与该调用的 scheme、主机和端口都相同的 `providers:` 条目。
2. 它向 Hermes 的 `agent.secret_scope.get_secret` 请求该条目 `key_env` 所指定的密钥。在有多个配置档（profile）的网关中，Hermes 只返回当前服务的配置档的密钥。
3. 它把密钥传给 Hermes 的 `estimate_usage_cost`，后者将其作为 bearer token，对该端点的 `/models` 发送一个 `GET`。

主机、端口或 scheme 不同则得不到密钥。在没有 `get_secret` 的 Hermes 版本上，调用在没有密钥的情况下计价。密钥从不会成为属性、标签、日志记录或本地存储的行。见[费用限制](/reference/limitations#cost-is-hermess-estimate-and-only-when-hermes-has-a-price)。

## 日志与事件 {#logs-and-events}

两个日志开关默认都关闭。开启时：

- **转发的日志记录**（`logs.capture`）不受隐私模式过滤。密钥会被脱敏，Hermes 的内部记录属性（`hermes_home`、`session_tag`）会被删除。其他文本会通过；用 `logs.exclude_loggers`、`logs.logger_levels` 或 `logs.only_in_turn` 收窄范围。
- **事件**（`logs.events.enabled`）通过 `logs.events.content: inherit` 遵循隐私模式。后端条目的 `logs: {events: {content: off}}` 只为该后端移除内容。

见[日志与事件](/configuration/logs#what-never-leaves-the-machine)。

## 验证 {#verifying}

运行一个使用工具的轮次并打开 trace。每个 `input.value`、`output.value`、`gen_ai.input.messages` 和 `gen_ai.output.messages` 都必须**不存在**，而不是为空。token 计数和工具名称必须仍然存在。在启动日志中检查上面的横幅。
