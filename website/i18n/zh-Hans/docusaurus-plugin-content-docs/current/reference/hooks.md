---
sidebar_position: 6
title: "钩子参考"
description: "本插件订阅的 Hermes 生命周期钩子，以及每个钩子记录的内容。"
---

# 钩子参考 {#hooks-reference}

钩子是 Hermes 智能体循环中插件可以运行回调的位置。hermes-otel 在 `plugin.yaml`（`provides_hooks`）中声明了 35 个钩子。每个钩子都会变成一个 span、一个属性、一个指标数据点或一个事件。把每个钩子映射到其回调的表是 `hermes_otel/hooks/__init__.py` 中的 `HOOKS`。

- 如果运行中的 Hermes 缺少某个钩子，插件会跳过它并注册更少的钩子。启动行 `Registered N hooks` 给出数量。
- `on_stream_delta` 只在开启 `logs.events.stream_chunks` 时注册。
- 每个回调都返回 `None`。插件只做观察；它从不修改或阻止 Hermes。

span 名称及其组成的树见 [span 层级](/architecture/span-hierarchy)。属性含义见 [span 属性](/reference/span-attributes)。

## 工具、LLM 和 API 请求钩子 {#tool-llm-and-api-request-hooks}

### `pre_tool_call` {#pre_tool_call}

在 Hermes 运行工具之前。

- **span：** 在 `hermes.turn` 下打开 `execute_tool <name>`。如果当前打开的 `hermes.logical_llm_call` 没有正在进行的请求，先结束它。
- **属性：** `tool.name`、`gen_ai.tool.name`、`gen_ai.tool.call.id`、`input.value` 和 `gen_ai.tool.call.arguments`（参数 JSON）、`hermes.tool.target`、`hermes.tool.command`；调用加载技能时还有 `hermes.skill.name` 和 `hermes.skill.source`。
- **指标：** `hermes.skill.inferred`。

### `post_tool_call` {#post_tool_call}

当工具返回、失败、超时、被阻止或被取消时。

- **span：** 关闭 `execute_tool`。只有结果为 `error` 时状态才是 `ERROR`。
- **属性：** `output.value`、`hermes.tool.outcome`、`hermes.tool.result.chars`。显式的 `blocked`、`timeout` 或 `cancelled` 状态优先于一般错误，因此治理性阻止不计为错误。
- **技能：** 成功加载技能时，在轮次下打开 `hermes.skill <name>`，并把该技能加入 `hermes.turn.skills`。
- **提交：** 退出码为 0 的 terminal `git commit` 会设置 `hermes.tool.git_commit: true`，计入 `hermes.commit.count`，并发出带有提交信息第一行的 `commit` 事件。
- **指标：** `gen_ai.execute_tool.duration`。

### `pre_llm_call` {#pre_llm_call}

每个轮次一次，在第一个模型步骤之前。

- **span：** 自己没有 span。在会话后续的轮次上（Hermes 只为第一个轮次触发 `on_session_start`），它打开会话 span 和 `hermes.turn`。
- **轮次上的属性：** `llm.model_name`、`llm.provider`、`gen_ai.request.model`，以及作为 `input.value` 和 `gen_ai.input.messages` 的最新用户消息。开启 `capture_conversation_history: true` 时，还有 JSON 格式的整段对话，以及 `hermes.conversation.message_count`。
- **另外：** 设置 `hermes.turn.number`，并发出 `hermes.turn.start`。

### `post_llm_call` {#post_llm_call}

每个轮次一次，在最终回复之后。

- **轮次上的属性：** `output.value` 和 `gen_ai.output.messages`，以及提供方和响应模型。
- **指标：** `hermes.message.count`。

### `pre_api_request` {#pre_api_request}

在每个发往提供方的 HTTP 请求之前。重试或回退保持该步骤的 `api_request_id`。

- **span：** 在该步骤的 `hermes.logical_llm_call` 下打开 `chat <model>`（kind 为 `CLIENT`）。已知的 `api_request_id` 加入当前打开的逻辑调用。新的 id 会结束它并打开下一个逻辑调用，带有 `hermes.call_role=primary`。
- **属性：** 模型和提供方、`llm.api_mode`、`hermes.query_source`、`hermes.call_role`、请求大小、Hermes 传入的每个请求参数（`gen_ai.request.temperature`、`gen_ai.request.stream` 等）。在 `content_capture: full` 下还有完整请求。
- **分叉轮次：** Hermes 的后台记忆和技能回顾以分叉（fork）方式运行。它共享会话 id，且不触发任何轮次钩子。此时该钩子会打开一个会话 span 和一个带 `hermes.turn.fork` 标记的 `hermes.turn`，因此分叉自成一个 trace（链路追踪），其用量也不会计入下一个用户轮次。

### `post_api_request` {#post_api_request}

当响应解析完成时。

- **span：** 关闭 `chat`。逻辑调用保持打开，直到下一个步骤、一次工具调用或轮次结束。
- **属性：** token 计数（`gen_ai.usage.*`、`llm.token_count.*`）、结束原因、`llm.response.duration_ms`、流式调用的首个分块耗时（`hermes.api.ttfc_ms`、`gen_ai.response.time_to_first_chunk`）、`hermes.cost.usage` 和 `hermes.cost.status`。
- **指标：** `hermes.token.usage`、`hermes.prompt_cache.tokens`、`hermes.prompt_cache.observations`、`hermes.cost.usage`、`hermes.model.usage`、`hermes.api.time_to_first_chunk`、`gen_ai.client.operation.time_to_first_chunk`、`gen_ai.client.token.usage`、`gen_ai.client.operation.duration`。

### `api_request_error` {#api_request_error}

当提供方请求失败时（限流、超时、5xx、网络）。

- **span：** 以 `ERROR` 关闭正在进行的 `chat` span，并带一个 `exception` 事件。没有正在进行的 span 时，它创建一个短的 `chat` span，使失败仍然可见。当重试放弃时，逻辑调用也以 `ERROR` 结束。
- **属性：** `error.type`、`http.response.status_code`、`gen_ai.response.status_code`、`hermes.retry.count`、`hermes.max_retries`、`hermes.retryable`、`llm.response.duration_ms`。
- **轮次：** 每次尝试都失败时，Hermes 不触发 `on_session_end`。之后无论由谁关闭该轮次，都会以 `ERROR` 结束，并带有 `hermes.turn.final_status=failed`。
- **指标：** `hermes.api.error.count`、`hermes.retry.count`（仅可重试的失败）、带 `error.type` 的 `gen_ai.client.operation.duration`。

只有 API 失败是 `ERROR`。工具超时和阻止保持 `OK`。

### `pre_auxiliary_call` / `post_auxiliary_call` {#pre_auxiliary_call--post_auxiliary_call}

辅助调用的每次提供方尝试各一次：Hermes 为智能体发起的调用，例如标题、压缩、Mixture-of-Agents、视觉、审批分类、看板分解器和 `/goal` 评判。主循环的请求钩子看不到这些调用。

- **span：** 在所属轮次下的一个带 `hermes.call_role=auxiliary:<task>` 的 `hermes.logical_llm_call`，其下是该次尝试的 `chat <model>`。没有打开的轮次时，它有自己的会话 span。在轮次开始之前为一条消息发起的 `vision` 调用会打开该轮次，并带有 `hermes.span.before_turn=true`（[图像](/architecture/span-hierarchy#images)）。在其轮次结束之后才开始的尝试（标题生成可能如此）有自己的会话 span，带有 `hermes.span.after_turn=true` 以及一个指向已结束 trace 的链接。
- **属性：** `hermes.query_source=auxiliary`、`hermes.auxiliary.task`，然后是与主循环 `chat` span 相同的模型、token、费用和时长属性。失败为 `ERROR` 并带 `error.type`。流式尝试没有用量。
- **轮次汇总：** 轮次上的 `hermes.turn.auxiliary.*`，与轮次总计并列，从不计入其中。主循环的 `moa` 调用已经携带了外层调用的用量，因此加上各次尝试会重复计算。
- **指标：** `hermes.auxiliary.count`，以及带 `query_source=auxiliary` 的 token、费用和模型用量。
- **事件：** `hermes.auxiliary.call`。

## 会话、子智能体和审批钩子 {#session-sub-agent-and-approval-hooks}

### `on_session_start` {#on_session_start}

当 Hermes 在本进程中开始一个会话时：CLI 运行的第一个轮次、新的网关对话、一次 cron 运行。

- **span：** 打开 `invoke_agent hermes.session`（trace 根）及其下的 `hermes.turn`。cron 轮次带有 `hermes.span_kind=cron`。委派的子智能体嵌套在其子智能体 span 之下。`HERMES_OTEL_TRACEPARENT` 可以给根 span 一个父 span。在 `trace_scope: session` 下，后续轮次嵌套在打开的会话 span 之下。
- **属性：** `hermes.session.kind`、`hermes.session_id`、`session.id`、`hermes.execution_surface`、`gen_ai.operation.name=invoke_agent`、`gen_ai.agent.name`；开启 `capture_sender_id` 时有 `user.id`。见 [span 属性](/reference/span-attributes#agent--cron-turn-root)。
- **指标：** `hermes.session.count`。
- 当它不触发时（恢复的 `hermes -r`、后续轮次），由 `pre_llm_call` 打开同样的 span。

### `on_session_end` {#on_session_end}

当轮次完成、被中断或超时时。它每个**轮次**触发一次，而不是每个会话一次。

- **span：** 结束打开的逻辑调用，然后是 `hermes.turn`，然后是会话 span。在 `trace_scope: session` 下，会话 span 保持打开。
- **属性：** [轮次摘要](/architecture/turn-summary)。
- **指标：** `hermes.active_time.total`、`gen_ai.agent.token.usage`。
- **刷新：** 在 `force_flush_on_session_end: true`（默认）下，在后台线程上刷新每个目的地。轮次最多等待 `force_flush_wait_ms`。

### `on_session_finalize` {#on_session_finalize}

在会话真正结束时触发一次：CLI 退出、`/new`、`/reset`、网关过期、TUI 会话关闭。

- **span：** 在 `trace_scope: session` 下，结束会话 span（`hermes.session.end_reason=finalize`）。仍打开的轮次以 `finalized` 关闭；如果其最后一次 API 尝试失败，则为 `failed`。
- **指标：** `hermes.session.turns`、`hermes.session.duration`。对本进程从未见过其轮次的会话不记录任何内容。
- **日志：** 一行 `INFO`：`session <id> finalized (<reason>): N turn(s) over Ns`。
- **另外：** 丢弃所有按会话保存的状态，因此再次出现的会话 id 从轮次 1 开始。刷新每个目的地。

### `on_session_reset` {#on_session_reset}

当新会话替代旧会话时（`/new`、`/reset`）。

- 如果旧会话仍然已知，按上述方式结束它。
- 新会话的第一个轮次获得 `hermes.session.previous_id`，其会话 span 获得一个指向旧会话最后一个轮次的链接（`hermes.link=previous_session`）。

### `post_compaction` {#post_compaction}

在 Hermes 提交一次压缩之后。

- 原地压缩（Hermes 默认）保持会话 id。插件只记录 `compaction` 事件（需开启 `logs.events`）。
- 在 `compression.in_place: false` 下，会话 id 会在轮次中途改变。插件把打开的轮次、其 span 和状态迁移到新 id，因此该轮次仍以 `completed` 关闭。该轮次获得 `hermes.session.rotated=true`、`hermes.session.rotated_from`、`hermes.session.rotation_count` 以及 `hermes.compaction.*` 属性。更早结束的 span 保留旧 id。
- 仍使用旧 id 的辅助调用计入轮换后的轮次。

### `subagent_start` {#subagent_start}

当父智能体委派工作时（`delegate_task`）。在父智能体的进程中运行。

- **span：** 在父智能体的 `hermes.turn` 下打开子智能体的 `invoke_agent hermes.session`（`hermes.execution_surface=subagent`），与 `execute_tool delegate_task` 同级。
- **属性：** `gen_ai.operation.name=invoke_agent`、`gen_ai.agent.name`、`hermes.subagent.role`、`hermes.subagent.child_session_id`、`hermes.subagent.parent_session_id`、`hermes.subagent.parent_turn_id`、`hermes.subagent.child_id`、`hermes.subagent.goal`、`input.value`。
- 子智能体的轮次找到这个 span 并嵌套在其下，因此整次运行是一个 trace。跨进程时子智能体会改为获得一个 span link；见[限制](/reference/limitations)。

### `subagent_stop` {#subagent_stop}

当子智能体返回或失败时。

- **span：** 关闭子智能体会话 span，带上子树的用量和费用（`hermes.subagent.usage.*`、`hermes.subagent.cost.*`）。
- **属性：** `hermes.subagent.status`、`hermes.subagent.duration_ms`、`hermes.subagent.summary`、`output.value`。
- **状态：** `error`、`failed`、`cancelled` 和 `timeout` 为 `ERROR`；其他为 `OK`。
- **指标：** `hermes.subagent.count`、`hermes.subagent.run.duration`。

### `pre_approval_request` {#pre_approval_request}

当工具触发危险命令规则并等待人工处理时。

- **span：** 在轮次下打开 `hermes.approval {pattern_key}`。
- **属性：** `hermes.approval.pattern_key`、`hermes.approval.surface`、`hermes.approval.command`、`hermes.approval.description`（预览）、`gen_ai.tool.call.id`。
- 插件不能否决或答复审批。

### `post_approval_response` {#post_approval_response}

当人作出答复或提示超时时。

- **span：** 关闭 `hermes.approval`。始终为 `OK`：拒绝是一个决定，不是错误。
- **属性：** `hermes.approval.choice`（`once` · `session` · `always` · `deny` · `timeout`）、`hermes.approval.granted`、`hermes.approval.timed_out`、`hermes.approval.duration_ms`。
- **指标：** `hermes.approval.count`、`hermes.approval.wait.duration`。

### `mcp_request_headers`（等待上游支持） {#mcp_request_headers-pending-upstream}

没有任何 Hermes 版本提供这个钩子，因此它不在那 35 个之中。只有当运行中的 Hermes 列出它时，插件才注册它。见 [MCP trace 传播](/configuration/mcp-trace-propagation)。

## 对 transform 钩子的观察 {#observers-on-transform-hooks}

`transform_*` 钩子允许插件替换内容。hermes-otel 只观察其中两个：它返回 `None` 并记录大小。它看到的是 Hermes 的原始值，而不是其他插件替换后的值。

### `transform_terminal_output` {#transform_terminal_output}

在 terminal 工具内部，在 Hermes 应用其输出上限和脱敏之前。

- **`execute_tool terminal` 上的属性：** `hermes.terminal.output.chars`、`hermes.terminal.returncode`、`hermes.terminal.env_type`。
- 在 `post_tool_call` 时，`hermes.terminal.output.truncated` 和 `hermes.terminal.output.dropped_chars` 说明 Hermes 是否截断了输出。

### `transform_llm_output` {#transform_llm_output}

带有最终回复文本。

- **`hermes.turn` 上的属性：** `hermes.llm.output.chars`。
- **分叉轮次：** 结束分叉的轮次（`hermes.turn.exit_reason=fork_final_reply`）。Hermes 只对已接受的非空回复触发此钩子。

## 看板状态转换 {#kanban-board-transitions}

调度器（在网关中，或 `hermes kanban dispatch`）认领一张卡片并启动一个工作进程，即一个 `hermes -p <assignee> chat` 进程。六个钩子在这两个进程中触发。每个都会变成一个短的 `kanban.*` span、一个 `hermes.kanban.transition` 事件和 `hermes.kanban.task.count` 上的一个数据点。

两个进程共享一个 trace：调度器通过 `TRACEPARENT` 把认领 span 传给工作进程。`hermes.kanban.task_id` 和 `hermes.kanban.run_id` 出现在每个 span 和工作进程的 resource 上，因此在后端无法关联时你可以自行关联。见[资源属性](/reference/span-attributes#resource-on-every-span)。

| 钩子 | 进程 | span | 说明 |
|---|---|---|---|
| `kanban_task_claimed` | 调度器 | `kanban.claim`（本次运行的根） | 为工作进程设置 `TRACEPARENT`。属性：`hermes.kanban.task_id`、`board`、`assignee`、`run_id`、`event=claimed` |
| `on_kanban_worker_spawned` | 调度器 | `kanban.spawn`，在认领之下 | 添加 `hermes.kanban.worker_pid`。清除 `TRACEPARENT`。从不记录工作区路径 |
| `on_kanban_worker_exited` | 调度器 | `kanban.worker_exit`，在认领之下 | `hermes.kanban.exit_kind`（`clean_exit` · `rate_limited` · `nonzero_exit` · `signaled` · `unknown`）、`exit_code`、`outcome`、`retry_status`。`nonzero_exit` 和 `signaled` 为 `ERROR` |
| `on_kanban_worker_stale_claim` | 调度器 | `kanban.stale_claim`，在认领之下 | 认领因没有心跳而过期。`worker_pid`、`heartbeat_stale`、`retry_status` |
| `kanban_task_completed` | 工作进程 | `kanban.complete`，在轮次之下 | `outcome=completed`、`hermes.kanban.summary`（预览）。工作进程的 `hermes.turn` 获得该卡片的 id |
| `kanban_task_blocked` | 工作进程 | `kanban.block`，在轮次之下 | `outcome=blocked`、`hermes.kanban.reason`（预览）。始终为 `OK`；事件为 `WARN` |

一次性的 `hermes kanban dispatch` 退出时会忘记认领，因此由之后一次遍历发现的退出自成一个根。有两种结果不触发任何钩子：被运行时上限杀死的工作进程，以及熔断器的自动阻止。两者都没有 `kanban.*` span。

### `on_kanban_dispatch_tick` / `on_kanban_task_updated` {#on_kanban_dispatch_tick--on_kanban_task_updated}

看板健康状况，只有指标。

- `on_kanban_dispatch_tick`：每次调度器遍历一次。记录 `hermes.kanban.dispatch.count` 和 `hermes.kanban.dispatch.result`（每个非零的 `DispatchResult` 字段一个数据点）。只有计数。没有 span，因为空闲的看板每分钟都会触发一次。
- `on_kanban_task_updated`：认领、完成和阻止之外的任务编辑。按每个变更的字段名记录 `hermes.kanban.task.updated`。Hermes 从不传入字段值。

## 其他观察钩子 {#other-observers}

### `agent_loop_stopped` {#agent_loop_stopped}

当网关停止一个正在运行的轮次时（`/stop`，或轮次期间的 `/new`）。轮次获得 `hermes.turn.stop_reason`。Hermes 通常仍会以 `on_session_end(interrupted=True)` 结束该轮次。如果没有，孤立 span 清扫会以 `interrupted` 而不是 `timed_out` 关闭它。

### `pre_verify` {#pre_verify}

每个轮次一次，当智能体编辑了代码并即将结束时。插件在 `hermes.turn.verify_nudges` 中计数调用次数。它从不记录 `changed_paths` 或 `final_response`。

### `pre_command`、`on_human_input_*`、`on_skill_lifecycle`、`pre_transcription` {#pre_command-on_human_input_-on_skill_lifecycle-pre_transcription}

这些钩子都不读取 Hermes 传入的自由文本。

- `pre_command`：带 Hermes 命令名的 `hermes.command.count`。从不记录参数。
- `on_human_input_request` / `on_human_input_resolved`：`clarify` 等待或密码提示会变成一个 `human_input.{kind}` span，带有脱敏后的提示预览、结果和 `hermes.human_input.wait_s`。`approval` 等待只计数，因为它有自己的 `hermes.approval` span。每次等待都记录 `hermes.human_input.count`。
- `on_skill_lifecycle`：`hermes.skill.lifecycle.count`。从不记录技能名称。
- `pre_transcription`：`hermes.transcription.count`。从不记录文件路径或提示词。

### 流式钩子（`on_stream_delta`、`on_interim_message`） {#streaming-hooks-on_stream_delta-on_interim_message}

首个分块耗时来自 `post_api_request`，它携带 Hermes 自己的 `started_at` 和 `first_chunk_at`。

`on_stream_delta` 只在 `logs.events.stream_chunks: true` 时注册。每个增量变成一个 `llm.chunk` 事件（INFO），带有其索引、类型和长度，从不带文本。它默认关闭，因此 Hermes 不为插件排队任何内容。见[日志事件](/reference/log-events)。不使用 `on_interim_message`。

### 未订阅 {#not-subscribed}

`transform_api_error_classification` 在 Hermes 对错误分类之前触发，因此没有可记录的结果。`transform_tool_result` 携带的结果与 `post_tool_call` 已记录的相同。`scripts/hook_audit/hook_audit.py` 列出了每个被跳过的钩子及其原因。

Hermes 1.1.0 还提供以下六个钩子。插件不注册它们，因此 Hermes 不会为它们向插件发送任何内容。

| 钩子 | 触发时机 | 发送的内容 | 跳过的原因 |
|---|---|---|---|
| `on_tool_start` | 工具调用获批之后、工具运行之前。 | `tool_name`、`args`（最终参数，即插件修改之后的参数）、`task_id`、`session_id`、`conversation_id`、`tool_call_id`、`turn_id`、`api_request_id`、`middleware_trace` | `pre_tool_call` 已经打开 span，`post_tool_call` 将其关闭。 |
| `llm_http_response` | 模型响应的响应头到达时。每个 HTTP 响应触发一次，包括提供商 SDK 自行重试的错误。 | `status_code`、`get_header(name)` | 它没有会话或调用 id，因此无法按 id 对应到 span。它在请求中内联运行，而且响应头可能包含凭据。 |
| `on_steer_drained` | 运行中的轮次取用通过 `/steer` 发送的文本时。 | `session_id`、`turn_id`、`platform`、`text`、`stage`（`before_request` 或 `after_tools`） | 该文本已包含在下一个 `pre_api_request` 的消息中。 |
| `on_session_prompt` | 在 gateway 中，会话向人打开提示时：审批、`clarify` 问题、密码、密钥或密码管理器提示。 | `session_id`、`kind`、`prompt_id`、`execution_generation`、`params`（提示内容，由 Hermes 脱敏） | 审批钩子和 `on_human_input_*` 已经记录审批、`clarify` 问题和终端密码提示。密钥和密码管理器提示不会被记录。 |
| `on_session_prompt_settled` | 该提示关闭时。 | `session_id`、`kind`、`prompt_id`、`execution_generation`、`reason`。从不包含答案。 | 它只用于关闭 `on_session_prompt`。 |
| `pre_background_review` | 自动的记忆或技能回顾发送第一个请求之前。 | `model`、`provider`、`routed`、`parent_model`、`parent_provider`、`review_memory`、`session_id`、`platform` | 它让插件可以跳过部分回顾。此时还没有可记录的结果。 |

## 钩子 → span 映射 {#hook--span-mapping}

```text
Hermes hook              OTel operation
──────────────────────   ─────────────────────────────────────
on_session_start         open  invoke_agent hermes.session + hermes.turn
pre_llm_call             attrs hermes.turn (opens session span + turn on a later turn)
pre_api_request          open  chat <model> under hermes.logical_llm_call (opens a fork turn first)
pre_tool_call            open  execute_tool <name> under the turn
subagent_start           open  invoke_agent hermes.session (child, under the parent's turn)
transform_terminal_output  attrs execute_tool terminal
post_tool_call           close execute_tool <name>
post_api_request         close chat <model> (OK)
api_request_error        close chat <model> (ERROR)
pre_auxiliary_call       open  hermes.logical_llm_call + chat <model> (auxiliary)
post_auxiliary_call      close chat <model> + its logical call
post_llm_call            attrs hermes.turn (final response)
transform_llm_output     attr  hermes.turn (response size; closes a fork turn)
on_stream_delta          event llm.chunk (only with logs.events.stream_chunks)
kanban_task_claimed      open+close kanban.claim (dispatcher; run root)
on_kanban_worker_spawned open+close kanban.spawn
on_kanban_worker_exited  open+close kanban.worker_exit
on_kanban_worker_stale_claim open+close kanban.stale_claim
pre_command              metric hermes.command.count
on_human_input_request   open  human_input.{kind}
on_human_input_resolved  close human_input.{kind}
on_skill_lifecycle       metric hermes.skill.lifecycle.count
pre_transcription        metric hermes.transcription.count
agent_loop_stopped       attr  hermes.turn.stop_reason
pre_verify               attr  hermes.turn.verify_nudges
on_kanban_dispatch_tick  metrics hermes.kanban.dispatch.*
on_kanban_task_updated   metric hermes.kanban.task.updated
kanban_task_completed    open+close kanban.complete (worker)
kanban_task_blocked      open+close kanban.block (worker)
subagent_stop            close the sub-agent session span
pre_approval_request     open  hermes.approval {pattern}
post_approval_response   close hermes.approval {pattern}
on_session_end           close logical call, hermes.turn, session span (per turn)
on_session_finalize      close an open turn (+ session span with trace_scope: session)
on_session_reset         finalize old session; link from the new one
post_compaction          compaction event; on a rotated id, move the open turn
mcp_request_headers      (pending upstream)
```

## 并行工具调用 {#parallel-tool-calls}

当一个响应请求多个工具时，每个工具都有自己的 `execute_tool` span。它们都是轮次的子 span，并与请求它们的逻辑调用同级。回调位于 `hermes_otel/hooks/`；父 span 栈位于 `hermes_otel/span_tracker.py`。
