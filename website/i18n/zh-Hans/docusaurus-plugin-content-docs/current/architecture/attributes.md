---
sidebar_position: 2
title: "属性约定"
description: "每个 span 上同时输出两套约定：gen_ai.*（Langfuse、SigNoz）和 OpenInference llm.*（Phoenix）。"
---

# 属性约定

后端按两套命名约定读取 LLM 数据。Langfuse 和 SigNoz 读取 [OTel GenAI](https://github.com/open-telemetry/semantic-conventions/tree/main/docs/gen-ai) 的 `gen_ai.*` 名称。Phoenix 读取 [OpenInference](https://arize.com/docs/phoenix/reference/openinference) 名称（`llm.token_count.*`、`input.value`、`output.value`）。插件在同一个 span 上同时写入两套，因此每个后端都能找到它期望的名称。

## Token 数 {#token-counts}

在 `chat` span 上；在 `hermes.turn` 及其会话 span 上求和。

| | GenAI | OpenInference |
|---|---|---|
| 提示 | `gen_ai.usage.input_tokens` | `llm.token_count.prompt` |
| 补全 | `gen_ai.usage.output_tokens` | `llm.token_count.completion` |
| 总计 | `gen_ai.usage.total_tokens` | `llm.token_count.total` |
| 缓存读取 | `gen_ai.usage.cache_read_input_tokens` | `llm.token_count.prompt_details.cache_read` |
| 缓存写入 | `gen_ai.usage.cache_creation_input_tokens` | `llm.token_count.prompt_details.cache_write` |
| 推理 | `gen_ai.usage.reasoning.output_tokens` | `llm.token_count.completion_details.reasoning` |

缓存数只在提供商报告时出现。推理 token 是补全 token 的一部分，不要再加到总计里。

## 消息内容 {#message-content}

在 `hermes.turn` 及其会话 span 上。

| | GenAI | OpenInference |
|---|---|---|
| 用户消息 | `gen_ai.input.messages`（GenAI parts JSON） | `input.value` |
| 助手回答 | `gen_ai.output.messages`（GenAI parts JSON） | `output.value` |
| 内容类型 | 不设置 | `input.mime_type`、`output.mime_type` |

启用[对话采集](/configuration/conversation-capture)时，输入属性以 JSON 保存完整的消息列表（[GenAI parts 模式](/reference/span-attributes#gen-ai-message-schema)），`hermes.conversation.message_count` 保存消息数。超过 `conversation_history_max_chars` 时，最早的消息被替换为一个占位符，`hermes.conversation.dropped_messages` 给出被省略的条数。

## 模型与请求 {#model-and-request}

| | GenAI | OpenInference |
|---|---|---|
| 模型 | `gen_ai.request.model` | `llm.model_name` |
| 提供商 | `gen_ai.provider.name` 以及较早的 `gen_ai.system` | `llm.provider` |
| 请求参数（在 `chat` 上） | `gen_ai.request.temperature`、`gen_ai.request.max_tokens`、`gen_ai.request.top_p` 等 | `llm.request.max_tokens` |
| 结束原因 | `gen_ai.response.finish_reasons`（数组） | `llm.response.finish_reason` |

请求参数只在 Hermes 把它们传给钩子时设置。

## 工具 span {#tool-spans}

| 属性 | 含义 |
|---|---|
| `tool.name` / `gen_ai.tool.name` | 工具名 |
| `gen_ai.tool.call.id` | 模型给出的工具调用 id（也出现在拦截它的 `hermes.approval` span 上） |
| `input.value` / `gen_ai.tool.call.arguments` | 参数（JSON 字符串） |
| `output.value` | 结果（文本） |
| `gen_ai.tool.call.result` | 结果（JSON；纯文本会成为 JSON 字符串） |
| `hermes.tool.target`、`hermes.tool.command`、`hermes.tool.outcome`、`hermes.skill.name` | 见[工具标识](/architecture/tool-identity) |

## 会话与轮次 {#session-and-turn}

在 `hermes.turn` 及其会话 span 上。

| 属性 | 含义 |
|---|---|
| `hermes.session.kind` | `cli`、`telegram`、`discord`、`cron` 等 |
| `hermes.session.id`、`session.id`、`gen_ai.conversation.id` | Hermes 会话 id |
| `user.id` | 网关会话上为 `platform:sender`，仅在 `capture_sender_id: true` 时设置 |
| `hermes.turn.*` | [轮次摘要](/architecture/turn-summary)，仅在 `hermes.turn` 上 |

## Resource 属性（在每个 span 上） {#resource-attributes-on-every-span}

| 属性 | 来源 |
|---|---|
| `service.name` | `hermes-agent`，启用 `service_name_from_profile` 时为配置档名。按优先级从低到高依次被 `service_name` / `HERMES_OTEL_SERVICE_NAME`、`OTEL_SERVICE_NAME` 和 `resource_attributes:` 覆盖 |
| `service.instance.id` | 每个进程一个 UUID，因此两个进程不会共享同一个指标序列 |
| `service.version` | 插件版本 |
| `process.pid` | 进程 id |
| `hermes.profile` | Hermes 配置档（也在会话 span 和轮次上） |
| `hermes.kanban.task_id`、`hermes.kanban.board`、`hermes.kanban.run_id` | 仅在 kanban worker 中 |
| `openinference.project.name` | `project_name` / `OTEL_PROJECT_NAME`（Phoenix 项目） |
| `host.name` | 仅在 `host_metrics: true` 时 |
| `resource_attributes:`（以及已弃用的 `global_tags:`）中的任意键 | `hermes_otel.yaml` |

完整列表见 [span 属性参考](/reference/span-attributes#resource-on-every-span)。

`common_attributes:` 把其中的键作为普通属性放到每个 span、日志记录和指标数据点上，而不是放在 Resource 上。适用于不索引 Resource 属性的后端。见[哪些属性会进入哪个信号](/configuration/yaml#which-attributes-reach-which-signal)。
