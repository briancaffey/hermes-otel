---
sidebar_position: 6
title: "对话采集"
description: "content_capture：full（默认）、preview 或 off。提示词、工具输入输出和回复中的哪些内容会写到 span 上，以及如何查看模型看到的完整对话。"
---

# 对话采集 {#conversation-capture}

`content_capture` 决定插件记录多少对话内容（提示词、工具输入和输出、回复）：

```yaml
content_capture: "full"     # full（默认）· preview · off
```

或使用 `HERMES_OTEL_CONTENT_CAPTURE`。为清晰起见，在 YAML 中给 `"off"` 加引号；不加引号的 `off` 也按同样方式读取。

| 模式 | `chat <model>` span（每次提供方调用一个） | 轮次、会话、`execute_tool`、`hermes.approval`、子智能体 span | 适用场景 |
|---|---|---|---|
| **`full`**（默认） | 完整请求（系统提示词、每条消息、每个工具结果）和完整回复，不截断 | 按 `preview_max_chars`（1200）截断的预览 | 你拥有该后端，并想看到模型看到和说出的内容 |
| `preview` | 无内容 | 截断的预览 | 存储或带宽紧张 |
| `off` | 无内容 | 无内容 | 内容不得离开本机。见[隐私模式](/configuration/privacy) |

## `full` 写入什么 {#what-full-writes}

每个 `chat` span 按每种属性约定各携带一份内容，因此 OpenInference 读取方（Phoenix）和 OTel GenAI 读取方（Langfuse 等）都能显示它：

| 属性 | 内容 |
|---|---|
| `gen_ai.input.messages`、`input.value`（`application/json`） | 消息列表：系统提示词、历史、工具调用和工具结果。`input.value` 与发送时完全一致；`gen_ai.input.messages` 是同一列表的 [GenAI parts schema](/reference/span-attributes#gen-ai-message-schema) 形式。 |
| `gen_ai.system_instructions` | 系统提示词，仅当它与消息列表分开发送时（system 参数、Responses API 的 `instructions`） |
| `gen_ai.output.messages`、`output.value` | 回复：其文本和它发起的工具调用 |
| `hermes.content.input_chars`、`hermes.content.output_chars` | 大小，无需解析即可绘制载荷增长图表 |

工具循环内的调用也包含在内，因此你可以看到模型为什么调用某个工具。

- **插件不截断任何内容。** 它读取 Hermes 发送的原始 `request_messages`，而不是 Hermes 的缩短副本。如果你看到 `[truncated N chars]` 标记，说明该值只来自缩短副本；请在 Hermes 的环境中调高 `HERMES_PLUGIN_PAYLOAD_MAX_CHARS`。
- **数据量大。** 每个 `chat` span 都会重复到目前为止的整段对话，并发往每个后端。导出批降为每个请求 64 个 span（`span_batch_max_export_batch_size` 可覆盖）。见[限制](/reference/limitations#full-content-capture-is-the-default-and-large)。

在 `full` 模式下，工具 span 也只携带预览，因为完整的工具结果已经在下一个 `chat` span 中。MCP 工具 span（`mcp_*`）是例外：在 `full` 模式下它们携带完整参数和结果。

## 只用一种约定 {#one-convention}

两份副本以两种形态保存相同的消息。如果你的后端只读取一种约定，只保留那一种，每个 `chat` span 的存储量约减半：

```yaml
content_conventions: "genai"   # genai · openinference · both（默认）
```

| 值 | `chat` span 携带 | 适用于 |
|---|---|---|
| `both`（默认） | `gen_ai.*.messages` 以及 `input.value` / `output.value` | 混合多种后端 |
| `genai` | `gen_ai.input.messages`、`gen_ai.output.messages` | OTel GenAI 读取方（Langfuse、通用 OTLP 存储） |
| `openinference` | `input.value`、`output.value` 及其 `*.mime_type` | Phoenix 和其他 OpenInference 读取方 |

环境变量：`HERMES_OTEL_CONTENT_CONVENTIONS`。启动日志显示生效的值。

只有在另一份副本持有相同内容时才会丢弃一份：

- `gen_ai.system_instructions` 在所有模式下都保留。
- 在 `openinference` 模式下，同时包含文本和工具调用的回复会保留 `gen_ai.output.messages`，因为 `output.value` 只包含文本。
- 其他 span、大小属性、模型、用量和结束原因不受影响。

[`gen_ai.client.inference.operation.details` 事件](/configuration/logs)从 span 复制内容，因此也遵循此设置。Hermes Desktop 和 `otel.py` 读取 span 上存在的那份副本。

## 工具定义 {#tool-definitions}

在 `full` 模式下，每个 `chat` span 还携带 `gen_ai.tool.definitions`：请求提供给模型的工具，采用 NeMo Relay 的格式。`tool_definitions`（`HERMES_OTEL_TOOL_DEFINITIONS`）决定携带多少：

| 值 | `gen_ai.tool.definitions` 包含 |
|---|---|
| `names`（默认） | 每个工具一个 `{"type": "function", "name": ...}` |
| `full` | 另加 `description` 和 `parameters`。每个 span 数 KB，因为每个请求都提供所有工具 |
| `off` | 无 |

该列表来自 Hermes 请求的缩短副本（`request["body"]["tools"]`）。当该副本超过 `HERMES_PLUGIN_PAYLOAD_MAX_CHARS` 时，不写入该属性。

## 预览 {#previews}

在 `chat` span 之外，内容是预览：去除 ANSI 代码、合并空白、按 `preview_max_chars` 截断。按类别的上限会覆盖它：`tool_input_preview_max_chars`、`tool_output_preview_max_chars`、`llm_input_preview_max_chars`、`llm_output_preview_max_chars`。被截断的预览带有 `hermes.preview.input.truncated: true` 和 `hermes.preview.input.original_chars`（或 `output`）。

## 轮次 span 上的对话 {#the-turn-on-the-llm-span}

`capture_conversation_history: true` 还会把对话（Hermes 在轮次开始时持有的样子）写到 `hermes.turn` 上（JSON 格式的 `input.value`，以及 `gen_ai.input.messages`）。

```yaml
capture_conversation_history: true
conversation_history_max_chars: 40000   # 默认 20000
```

超过上限时，最旧的完整消息被省略。开头的 system 消息在放得下时保留。一条 `system` 消息 `[N earlier messages dropped by hermes-otel]` 取而代之，因此 JSON 仍然有效。span 记录 `hermes.conversation.dropped_messages: N`。只有单独一条就超过上限的最新消息才会被截断。

在 `content_capture: full` 下这基本是多余的。用于那些你读取轮次 span 而不是 `chat` span 的后端。

## 旧键 {#older-keys}

`capture_previews`、`capture_full_prompts` 和 `capture_full_responses` 仍然有效。`capture_previews: false` 表示 `off`。任一 full 标志为 `true` 表示 `full`。设置了 `content_capture` 时以它为准，冲突的旧键会记录一条警告。
