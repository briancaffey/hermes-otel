---
sidebar_position: 5
title: "日志事件"
description: "插件以 OTel 日志记录形式发出的每个结构化事件：名称、发出它的钩子、严重级别规则和属性。由代码生成。"
---

# 日志事件参考 {#log-events-reference}

插件可以发出的每个结构化事件，名称取自 `hermes_otel.log_events.EVENTS`。事件是一条设置了 `event_name` 的 OTel 日志记录，位于插件自己的 instrumentation scope（`hermes_otel`）上。开关和内容规则见[日志与事件](/configuration/logs#events)。

- **默认关闭。** `logs.events.enabled: true` 开启事件。之后它们会到达每个支持日志的目的地，包括本地存储，无论是否开启 `logs.capture`。
- **流式分块。** `llm.chunk` 还需要 `logs.events.stream_chunks: true`。它为每个流式增量写一条记录，因此一个长回答会产生很多记录。
- **每个事件都携带**轮次的 trace（链路追踪）和 span id、`hermes.session_id`、`gen_ai.conversation.id`、`hermes.platform`、共享的 resource，以及下面列出的属性。名称与事件对应的 span 一致（[span 属性](/reference/span-attributes)）。
- **内容。** 只有标为 *content-gated* 的属性携带提示词、回复或工具内容。`logs.events.content` 控制它们：`full`、`preview`、`off` 或 `inherit`（默认，跟随 `content_capture`）。后端的 `logs: {events: {content: …}}` 可以为该后端收窄它们。元数据属性始终发送。在任何目的地看到记录之前，密钥都会被脱敏。
- **严重级别。** INFO 9、WARN 13、ERROR 17。每个事件的规则见其小节。
- **时长。** `hermes.tool.duration_s`、`hermes.turn.duration_s` 和 `hermes.session.duration_s` 只存在于事件上；span 的时长由其开始和结束时间表示。

本页由 `scripts/gen_config_docs.py` 从代码生成。

## 事件 {#events}

[//]: # (generated:log-events:start)

### `hermes.turn.start`

Emitted from `pre_llm_call`. Severity: INFO. Body: `turn <n> started`.

| Attribute | Content-gated |
|---|---|
| `hermes.session_id` |  |
| `gen_ai.conversation.id` |  |
| `hermes.platform` |  |
| `gen_ai.request.model` |  |
| `gen_ai.provider.name` |  |
| `hermes.turn.number` |  |

### `hermes.turn.end`

Emitted from `on_session_end`. Severity: INFO; WARN when interrupted; ERROR when failed. Body: `turn <n> <final_status>`.

| Attribute | Content-gated |
|---|---|
| `hermes.turn.number` |  |
| `hermes.turn.final_status` |  |
| `hermes.turn.exit_reason` |  |
| `hermes.turn.api_call_count` |  |
| `hermes.turn.tool_count` |  |
| `hermes.turn.tools` |  |
| `gen_ai.usage.input_tokens` |  |
| `gen_ai.usage.output_tokens` |  |
| `gen_ai.usage.cache_read.input_tokens` |  |
| `gen_ai.usage.reasoning.output_tokens` |  |
| `hermes.cost.usage` |  |
| `hermes.turn.duration_s` |  |
| `error.type` |  |

### `hermes.tool.call`

Emitted from `post_tool_call`. Severity: INFO; WARN when blocked or timed out; ERROR on error. Body: `tool <name> <outcome>`.

| Attribute | Content-gated |
|---|---|
| `gen_ai.tool.name` |  |
| `gen_ai.tool.call.id` |  |
| `gen_ai.tool.type` |  |
| `hermes.tool.outcome` |  |
| `hermes.tool.decided_by` |  |
| `hermes.tool.duration_s` |  |
| `gen_ai.tool.call.arguments` | yes |
| `gen_ai.tool.call.result` | yes |

### `hermes.approval.decision`

Emitted from `post_approval_response`. Severity: INFO; WARN when denied or timed out. Body: `approval <choice> for <tool>`.

| Attribute | Content-gated |
|---|---|
| `hermes.approval.choice` |  |
| `hermes.approval.granted` |  |
| `hermes.approval.decided_by` |  |
| `hermes.approval.surface` |  |
| `hermes.approval.timed_out` |  |
| `hermes.approval.duration_ms` |  |
| `gen_ai.tool.name` |  |

### `hermes.kanban.transition`

Emitted from `kanban_task_claimed / on_kanban_worker_spawned / on_kanban_worker_exited / on_kanban_worker_stale_claim / kanban_task_completed / kanban_task_blocked`. Severity: INFO; WARN when blocked or a claim went stale; ERROR when the worker crashed or was killed. Body: `kanban <outcome> <task_id>`.

| Attribute | Content-gated |
|---|---|
| `hermes.kanban.event` |  |
| `hermes.kanban.task_id` |  |
| `hermes.kanban.board` |  |
| `hermes.kanban.assignee` |  |
| `hermes.kanban.run_id` |  |
| `hermes.kanban.worker_pid` |  |
| `hermes.kanban.exit_kind` |  |
| `hermes.kanban.exit_code` |  |
| `hermes.kanban.retry_status` |  |
| `hermes.kanban.heartbeat_stale` |  |
| `hermes.kanban.outcome` |  |
| `hermes.kanban.summary` |  |
| `hermes.kanban.reason` |  |

### `hermes.api.error`

Emitted from `api_request_error`. Severity: ERROR; WARN when retryable. Body: `api error <error.type> from <provider>`.

| Attribute | Content-gated |
|---|---|
| `error.type` |  |
| `http.response.status_code` |  |
| `hermes.retryable` |  |
| `hermes.retry.count` |  |
| `gen_ai.request.model` |  |
| `gen_ai.provider.name` |  |
| `exception.type` |  |
| `exception.message` |  |

### `hermes.subagent.start`

Emitted from `subagent_start`. Severity: INFO. Body: `sub-agent <role> started`.

| Attribute | Content-gated |
|---|---|
| `hermes.subagent.role` |  |
| `hermes.subagent.child_session_id` |  |
| `hermes.subagent.parent_session_id` |  |
| `hermes.subagent.goal` | yes |

### `hermes.subagent.stop`

Emitted from `subagent_stop`. Severity: INFO; ERROR when the sub-agent reports failure. Body: `sub-agent <role> <status>`.

| Attribute | Content-gated |
|---|---|
| `hermes.subagent.role` |  |
| `hermes.subagent.status` |  |
| `hermes.subagent.duration_ms` |  |
| `hermes.subagent.child_session_id` |  |
| `hermes.subagent.parent_session_id` |  |
| `hermes.subagent.summary` | yes |

### `hermes.session.finalize`

Emitted from `on_session_finalize / on_session_reset`. Severity: INFO. Body: `session <id> <finalized|reset> (<reason>): <n> turn(s)`.

| Attribute | Content-gated |
|---|---|
| `hermes.session.turn_count` |  |
| `hermes.session.duration_s` |  |
| `hermes.session.finalize_reason / hermes.session.reset_reason` |  |

### `hermes.auxiliary.call`

Emitted from `post_auxiliary_call`. Severity: INFO; ERROR when the provider attempt failed. Body: `auxiliary <task> <model> (<input>/<output> tokens)`.

| Attribute | Content-gated |
|---|---|
| `hermes.auxiliary.task` |  |
| `hermes.query_source` |  |
| `gen_ai.request.model` |  |
| `gen_ai.provider.name` |  |
| `gen_ai.response.model` |  |
| `gen_ai.usage.input_tokens` |  |
| `gen_ai.usage.output_tokens` |  |
| `hermes.cost.usage` |  |
| `llm.response.duration_ms` |  |
| `error.type` |  |

### `commit`

Emitted from `post_tool_call`. Severity: INFO. Body: `commit`.

| Attribute | Content-gated |
|---|---|
| `gen_ai.tool.name` |  |
| `gen_ai.tool.call.id` |  |
| `hermes.commit.subject` | yes |

### `skill.load`

Emitted from `post_tool_call`. Severity: INFO. Body: `skill <name> loaded`.

Relay parity: NeMo Relay's `skill.load` mark, under the same name; Relay puts its fields in the body, this event in attributes.

| Attribute | Content-gated |
|---|---|
| `hermes.skill.name` |  |
| `hermes.skill.source` |  |
| `gen_ai.tool.name` |  |
| `gen_ai.tool.call.id` |  |

### `compaction`

Emitted from `post_compaction`. Severity: INFO. Body: `compaction <kind> committed (<before> -> <after> tokens)`.

Relay parity: NeMo Relay's `compaction` mark (the one it sends for a committed compaction), under the same name. Hermes fires `post_compaction` only for a committed compaction, so `hermes.compaction.outcome` is always `committed`: the attempts Relay reports as skipped, under its `compaction.attempt` mark, have no hook and no event here.

| Attribute | Content-gated |
|---|---|
| `hermes.compaction.outcome` |  |
| `hermes.compaction.kind` |  |
| `hermes.compaction.reason` |  |
| `hermes.compaction.before_tokens` |  |
| `hermes.compaction.after_tokens` |  |
| `hermes.compaction.messages_removed` |  |
| `hermes.session.rotated_from` |  |

### `llm.chunk`

Emitted from `on_stream_delta` (only with `logs.events.stream_chunks: true`). Severity: INFO. Body: `chunk <index>`.

Relay parity: NeMo Relay's `llm.chunk` mark, under the same name. Hermes's stream observer reports the delta text and its kind, not the provider's chunk object, so there is no usage, finish reason or choice index per chunk.

| Attribute | Content-gated |
|---|---|
| `hermes.chunk.index` |  |
| `hermes.chunk.kind` |  |
| `hermes.chunk.chars` |  |
| `hermes.turn.id` |  |
| `hermes.api.iteration` |  |
| `gen_ai.request.model` |  |
| `gen_ai.provider.name` |  |

### `gen_ai.client.inference.operation.details`

Emitted from `post_api_request`. Severity: INFO. Body: `<operation> <model> (<input>/<output> tokens)`.

| Attribute | Content-gated |
|---|---|
| `gen_ai.operation.name` |  |
| `gen_ai.provider.name` |  |
| `gen_ai.request.model` |  |
| `gen_ai.response.model` |  |
| `gen_ai.response.id` |  |
| `gen_ai.response.finish_reasons` |  |
| `gen_ai.usage.input_tokens` |  |
| `gen_ai.usage.output_tokens` |  |
| `gen_ai.conversation.id` |  |
| `gen_ai.input.messages` | yes |
| `gen_ai.output.messages` | yes |
| `gen_ai.system_instructions` | yes |

[//]: # (generated:log-events:end)

## 另请参阅 {#see-also}

- [日志与事件](/configuration/logs)：管道、`logs:` 块、归属和脱敏。
- [指标](/reference/metrics)：聚合值。事件是单次发生的记录。
