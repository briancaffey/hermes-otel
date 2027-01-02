---
sidebar_position: 2
title: "Attribute conventions"
description: "Dual-convention emitted on every span — gen_ai.* (Langfuse, SigNoz) and OpenInference llm.* (Phoenix)."
---

# Attribute conventions

Backends read LLM data under two naming conventions. Langfuse and SigNoz read the [OTel GenAI](https://github.com/open-telemetry/semantic-conventions/tree/main/docs/gen-ai) `gen_ai.*` names. Phoenix reads [OpenInference](https://arize.com/docs/phoenix/reference/openinference) names (`llm.token_count.*`, `input.value`, `output.value`). The plugin writes both on the same span, so each backend finds the names it expects.

## Token counts

On `chat` spans; summed on `hermes.turn` and its session span.

| | GenAI | OpenInference |
|---|---|---|
| Prompt | `gen_ai.usage.input_tokens` | `llm.token_count.prompt` |
| Completion | `gen_ai.usage.output_tokens` | `llm.token_count.completion` |
| Total | `gen_ai.usage.total_tokens` | `llm.token_count.total` |
| Cache read | `gen_ai.usage.cache_read_input_tokens` | `llm.token_count.prompt_details.cache_read` |
| Cache write | `gen_ai.usage.cache_creation_input_tokens` | `llm.token_count.prompt_details.cache_write` |
| Reasoning | `gen_ai.usage.reasoning.output_tokens` | `llm.token_count.completion_details.reasoning` |

Cache counts appear only when the provider reports them. Reasoning tokens are part of the completion tokens. Do not add them to the total again.

## Message content

On `hermes.turn` and its session span.

| | GenAI | OpenInference |
|---|---|---|
| User message | `gen_ai.input.messages` (GenAI parts JSON) | `input.value` |
| Assistant answer | `gen_ai.output.messages` (GenAI parts JSON) | `output.value` |
| Content type | not set | `input.mime_type`, `output.mime_type` |

With [conversation capture](/configuration/conversation-capture), the input attributes hold the full message list as JSON ([GenAI parts schema](/reference/span-attributes#gen-ai-message-schema)), and `hermes.conversation.message_count` holds the message count. Above `conversation_history_max_chars`, the oldest messages are replaced by one placeholder, and `hermes.conversation.dropped_messages` gives the number dropped.

## Model and request

| | GenAI | OpenInference |
|---|---|---|
| Model | `gen_ai.request.model` | `llm.model_name` |
| Provider | `gen_ai.provider.name` and the older `gen_ai.system` | `llm.provider` |
| Request parameters (on `chat`) | `gen_ai.request.temperature`, `gen_ai.request.max_tokens`, `gen_ai.request.top_p`, … | `llm.request.max_tokens` |
| Finish reason | `gen_ai.response.finish_reasons` (array) | `llm.response.finish_reason` |

Request parameters are set only when Hermes passes them to the hook.

## Tool spans

| Attribute | Meaning |
|---|---|
| `tool.name` / `gen_ai.tool.name` | Tool name |
| `gen_ai.tool.call.id` | The model's tool-call id (also on the `hermes.approval` span that gated it) |
| `input.value` / `gen_ai.tool.call.arguments` | Arguments (JSON string) |
| `output.value` | Result, as text |
| `gen_ai.tool.call.result` | Result, as JSON (plain text becomes a JSON string) |
| `hermes.tool.target`, `hermes.tool.command`, `hermes.tool.outcome`, `hermes.skill.name` | See [Tool identity](/architecture/tool-identity) |

## Session and turn

On `hermes.turn` and its session span.

| Attribute | Meaning |
|---|---|
| `hermes.session.kind` | `cli`, `telegram`, `discord`, `cron`, … |
| `hermes.session.id`, `session.id`, `gen_ai.conversation.id` | The Hermes session id |
| `user.id` | `platform:sender` on gateway sessions, only with `capture_sender_id: true` |
| `hermes.turn.*` | The [turn summary](/architecture/turn-summary), on `hermes.turn` only |

## Resource attributes (on every span)

| Attribute | Source |
|---|---|
| `service.name` | `hermes-agent`, or the profile name with `service_name_from_profile`. Overridden, lowest first, by `service_name` / `HERMES_OTEL_SERVICE_NAME`, `OTEL_SERVICE_NAME` and `resource_attributes:` |
| `service.instance.id` | A UUID per process, so two processes never share a metric series |
| `service.version` | The plugin version |
| `process.pid` | Process id |
| `hermes.profile` | The Hermes profile (also on the session span and the turn) |
| `hermes.kanban.task_id`, `hermes.kanban.board`, `hermes.kanban.run_id` | Only in a kanban worker |
| `openinference.project.name` | `project_name` / `OTEL_PROJECT_NAME` (the Phoenix project) |
| `host.name` | Only with `host_metrics: true` |
| any key from `resource_attributes:` (and the deprecated `global_tags:`) | `hermes_otel.yaml` |

The full list is in the [span attributes reference](/reference/span-attributes#resource-on-every-span).

`common_attributes:` puts its keys on every span, log record and metric point as plain attributes, not on the Resource. Use it for backends that do not index Resource attributes. See [Which attributes reach which signal](/configuration/yaml#which-attributes-reach-which-signal).
