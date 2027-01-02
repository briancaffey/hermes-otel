---
sidebar_position: 1
title: "Span 层级"
description: "每种 span 代表什么、如何嵌套，以及各自携带的属性。"
---

# Span 层级

每个 Hermes 轮次产生一棵 span 树。本页列出每个 span 的父 span、类型以及携带的属性。这棵树使用 NeMo Relay 的 span 名称和类型，并在其上加入插件自己的属性。

## 树结构 {#the-tree}

```text
invoke_agent hermes.session                   [AGENT]  one per turn: the trace root
└── hermes.turn                               [CHAIN]  the turn
    ├── hermes.skill <name>                   [SKILL]  from the load to the turn end; may overlap
    ├── hermes.logical_llm_call               [CHAIN]  one model step, hermes.call_role=primary
    │   └── chat <model>                      [LLM]    one HTTP round-trip (OTel kind CLIENT); retries are siblings
    ├── execute_tool <name>                   [TOOL]
    ├── execute_tool skill_view               [TOOL]   the call that loads hermes.skill <name>
    ├── execute_tool <name>                   [TOOL]   parallel tool calls are siblings
    ├── hermes.approval {pattern_key}         [APPROVAL] human wait; gen_ai.tool.call.id → the gated tool
    ├── execute_tool delegate_task            [TOOL]   the tool call that delegates
    ├── invoke_agent hermes.session           [AGENT]  the sub-agent (hermes.execution_surface=subagent)
    │   └── hermes.turn                       [CHAIN]  the child's turn, in the same trace
    │       └── hermes.logical_llm_call → chat <model>, execute_tool <name> ...
    └── hermes.logical_llm_call               [CHAIN]  the next step, after the tool results
        └── chat <model>                      [LLM]
```

- 一个 trace（链路追踪）就是一个轮次，根是 `invoke_agent hermes.session` span。
- `chat <model>` 在响应到达时结束，早于 Hermes 执行该响应所请求的工具。
- `execute_tool` span 是轮次的子 span，而不是模型步骤的子 span。Hermes 在步骤之间执行工具：请求工具的那一步此时已经结束。
- 每个 span 都以 `OK` 或 `ERROR` 结束，状态从不为 unset。

[`disable_spans`](/configuration/yaml#disable) 可以关闭除会话和轮次之外的任意 span 族。族名为 `llm`（逻辑调用）、`api`（`chat`）、`tool`（`execute_tool`）、`subagent`、`approval`、`skill`、`kanban`、`auxiliary` 和 `human_input`。被关闭的 span 的子 span 挂到最近一个被记录的父 span 上：关闭 `llm` 后，`chat` span 成为轮次的子 span。该族的指标照常记录。

## `invoke_agent hermes.session` {#session-span}

每个 trace 的根。Span 类型 `AGENT`，`gen_ai.operation.name=invoke_agent`。在默认的 [`trace_scope: turn`](#trace-scope) 下，它随一个轮次开始和结束，状态与该轮次相同。一个包含多个轮次的会话就是多个带相同 `session.id` 的会话 span。

| 属性 | 含义 |
|---|---|
| `hermes.execution_surface` | 智能体运行的位置：Hermes 的 `platform`（`cli`、`api_server`、`telegram` 等）、`cron`、`subagent` 或 `unknown` |
| `session.id` / `hermes.session_id` / `gen_ai.conversation.id` | Hermes 会话 id |
| `gen_ai.agent.name` | 宿主的 `agent_name`，否则为具名配置档（profile），再否则为 `hermes-agent`；子 span 上为子智能体的角色。Relay 在此处填 `hermes.session`；插件保留真实的智能体名称，因为后端按它分组 |
| `hermes.turn.number` | 轮次编号（结束时设置） |
| `gen_ai.usage.*`、`hermes.cost.*` | 轮次的用量和费用（结束时设置）。OpenInference 的 `llm.token_count.*` 合计只在轮次上，因此对其求和的读取方只会把该轮次计入一次 |

Span 链接（`/new` 或 `/reset` 之后的 `previous_session`，以及远程父 span）都在这个 span 上。

## `hermes.turn` {#turn}

每个轮次一个，是其会话 span 的子 span。Span 类型 `CHAIN`。cron 运行带有 `hermes.span_kind=cron`。平台记录在 `hermes.platform`。它还带有 `gen_ai.operation.name=invoke_agent`、`hermes.query_source`、`hermes.turn.trigger`、`hermes.execution_surface` 和 `hermes.provider`。

开始时设置：

| 属性 | 含义 |
|---|---|
| `hermes.session.kind` | `cli`、`telegram`、`cron` 等 |
| `hermes.session.id`、`session.id` | Hermes 会话 id |
| `user.id` | 网关会话上为 `platform:sender`，仅在 `capture_sender_id: true` 时设置 |

项目名（`project_name`）是 Resource 属性 `openinference.project.name`，因此出现在每个 span 上。

结束时设置：[轮次摘要](/architecture/turn-summary)（`hermes.turn.tool_count`、`hermes.turn.tools`、`hermes.turn.final_status` 等）。

### 轮次的输入与输出 {#the-turns-input-and-output}

| 属性 | 含义 |
|---|---|
| `llm.model_name`、`gen_ai.request.model` | 模型名 |
| `llm.provider` | 轮次的 API 调用所报告的提供商；在有调用报告之前不存在 |
| `input.value`、`gen_ai.input.messages` | 用户消息；启用[对话采集](/configuration/conversation-capture)时为整段对话 |
| `input.mime_type` | `text/plain`；对话为 `application/json` |
| `output.value`、`gen_ai.output.messages` | 助手的最终回答 |
| `output.mime_type` | `text/plain` |
| `hermes.conversation.message_count` | 在 `capture_conversation_history: true` 时设置 |
| `hermes.conversation.dropped_messages` | 为不超过 `conversation_history_max_chars` 而省略的最早消息数 |

## `hermes.logical_llm_call` {#logical-call}

每个模型步骤一个，是轮次的子 span。Span 类型 `CHAIN`。Hermes 在重试和回退之间保持同一步骤的 `api_request_id`，因此每次尝试都是同一逻辑调用下的一个 `chat` span。新的 id、工具调用或轮次结束都会结束它。它带有 `hermes.call_role`（`primary` 或 `auxiliary:<task>`）以及第一次请求的模型和提供商，只有在 Hermes 放弃时才以 `ERROR` 结束。

## `chat <model>` {#chat-model}

每次与提供商的 HTTP 往返一个，是其逻辑调用的子 span。Span 类型 `LLM`，OTel span kind 为 `CLIENT`。每次调用的 token 数在这里读取，而不是在逻辑调用上。

| 属性 | 含义 |
|---|---|
| `llm.token_count.prompt` / `gen_ai.usage.input_tokens` | 提示 token |
| `llm.token_count.completion` / `gen_ai.usage.output_tokens` | 补全 token |
| `llm.token_count.total` | 提示 + 补全 |
| `llm.token_count.prompt_details.cache_read` / `gen_ai.usage.cache_read_input_tokens` | 缓存读取（如提供商报告） |
| `llm.token_count.prompt_details.cache_write` / `gen_ai.usage.cache_creation_input_tokens` | 缓存写入（如有报告） |
| `llm.token_count.completion_details.reasoning` / `gen_ai.usage.reasoning.output_tokens` | 推理 token（如有报告） |
| `gen_ai.request.temperature`、`gen_ai.request.max_tokens`、`gen_ai.request.top_p` 等 | Hermes 传入的请求参数 |
| `llm.response.finish_reason` / `gen_ai.response.finish_reasons` | `stop`、`tool_calls`、`length` 等（`gen_ai` 那个是数组） |
| `llm.response.duration_ms` | HTTP 调用耗时 |

完整列表见 [span 属性参考](/reference/span-attributes)。

### 辅助调用 {#auxiliary}

Hermes 还会代表智能体调用模型：会话标题、上下文压缩、Mixture-of-Agents 的参考模型和聚合模型、视觉、审批分类、kanban 分解器、`/goal` 评判。每个这样的调用都是一个 `hermes.call_role=auxiliary:<task>` 的 `hermes.logical_llm_call`，内含一个 `chat <model>` span。两者都带有 `hermes.query_source=auxiliary` 和 `hermes.auxiliary.task=<task>`。

- 有打开的轮次时，它们是该轮次的子 span。
- 没有打开的轮次时（kanban 调度器），它们有自己的 `invoke_agent hermes.session` span。
- Hermes 在轮次开始之前为一条消息发起的调用会打开该轮次：见[图像](#images)。
- 在所属轮次结束后才开始的调用（标题生成可能如此）也有自己的会话 span，带 `hermes.span.after_turn=true`，并通过 span 链接（`hermes.link=turn_root`）指向该轮次。没有轮次计入它的用量。

```text
hermes.turn
├── hermes.logical_llm_call   hermes.call_role=auxiliary:moa_reference
│   └── chat ref-a            hermes.query_source=auxiliary  hermes.auxiliary.task=moa_reference
├── hermes.logical_llm_call   hermes.call_role=auxiliary:moa_reference
│   └── chat ref-b
├── hermes.logical_llm_call   hermes.call_role=auxiliary:moa_aggregator
│   └── chat aggregator
└── hermes.logical_llm_call   hermes.call_role=primary
    └── chat moa/preset       hermes.query_source=main       (what the MoA facade returned)
```

轮次把辅助用量记为 `hermes.turn.auxiliary.*`，与 `gen_ai.usage.*` 合计并列，不计入其中。主循环的 `chat` span 已经带有 MoA 外观层返回的内容。主循环 span 带 `hermes.query_source=main`，在子智能体内为 `subagent`。

### 图像 {#images}

模型看到图像有三种方式。三种都在图像所属轮次的 trace 中：

| 图像如何被读取 | 在 trace 中 |
|---|---|
| 聊天模型不能读取图像，由 `vision` 模型在轮次开始之前描述图片 | 一次辅助 `vision` 调用，是轮次的第一步，带有 `hermes.span.before_turn=true` |
| 聊天模型自己读取图像 | 轮次自己的 `chat <model>` span |
| 智能体在轮次中打开图像，包括它自己生成的图像（`vision_analyze`） | `execute_tool vision_analyze` span 旁边的一次辅助 `vision` 调用；当工具把图像交给聊天模型时，则是下一个 `chat` span |

- `hermes.request.image_count` 位于请求中带有图像的每个 `chat <model>` span 上，因此可以把这些调用与纯文本调用区分开。历史中的图像也计算在内。
- 在 Desktop 页面和仪表板中，这类调用的条形为洋红色，与其他模型调用的青色区分开。Desktop 页面还会显示图片图标，并保留青色方块，因为它仍然是一次模型调用。
- `hermes.turn.image_count` 位于轮次上：随提示发送或由工具打开的不同图像的数量。
- 两者都是计数，不是内容。在任何 [`content_capture`](/configuration/conversation-capture) 设置下都会写入。

```text
hermes.turn                   hermes.turn.image_count=1
├── hermes.logical_llm_call   hermes.call_role=auxiliary:vision
│   └── chat vision-model     hermes.request.image_count=1  hermes.span.before_turn=true
└── hermes.logical_llm_call   hermes.call_role=primary
    └── chat main-model
```

轮次从图像调用开始时开始，因此其时长包含等待描述的时间。该调用的 token 计入 `hermes.turn.auxiliary.*`。如果两分钟内没有轮次开始，之后的轮次不会接管它：提前打开的轮次以 `hermes.turn.exit_reason=turn_not_started` 结束。仍有一种情况会产生两个 trace：[轮次在网关中运行的 CLI](/reference/limitations#an-image-passed-to-a-cli-that-uses-the-gateway)。

## `execute_tool <name>` {#execute_tool-name}

每次工具调用一个（`execute_tool terminal`、`execute_tool read_file`），是轮次的子 span。Span 类型 `TOOL`。

| 属性 | 含义 |
|---|---|
| `tool.name` / `gen_ai.tool.name` | 工具名 |
| `gen_ai.tool.type` | `function` |
| `input.value` | 工具参数（JSON） |
| `output.value` | 工具结果 |
| `hermes.tool.target`、`hermes.tool.command` | 文件路径或 URL、shell 命令（[工具标识](/architecture/tool-identity)） |
| `hermes.tool.outcome` | `completed` · `error` · `timeout` · `blocked` · `cancelled` |
| `hermes.skill.name` | 从路径参数推断出的技能（可选） |

只有 `error` 会把 span 状态设为 `ERROR`。成功的 `git commit` 会加上 `hermes.tool.git_commit`（提交信息的第一行）、一个 `hermes.commit.count` 数据点和一个 `commit` 事件。

## `hermes.skill <name>` {#skill}

一个轮次中每加载一个技能就有一个。技能只加载一次（一次 `skill_view` 调用，或读取 `/skills/<name>/` 下的文件），之后指导轮次的其余部分。因此该 span 从加载时开始，到轮次结束时结束，是 `hermes.turn` 的子 span。一个轮次中加载两个技能，就是两个相互重叠的兄弟 span。在同一轮次中再次加载同一技能不会打开第二个 span。`skill_spans: false` 关闭这些 span；`hermes.skill.name` 属性和 `hermes.skill.inferred` 计数器仍然保留。

| 属性 | 含义 |
|---|---|
| `hermes.skill.name`、`gen_ai.skill.name` | 技能名 |
| `hermes.skill.source` | `skill_view` 或 `path_match` |
| `hermes.skill.path` | 技能目录（可选） |
| `hermes.skill.result_status` | 关闭时轮次的 `hermes.turn.final_status` |
| `hermes.span_kind` | `skill` |

状态始终为 `OK`；轮次的结果在 `hermes.skill.result_status` 中。

## `hermes.approval {pattern_key}` {#approval}

每个危险命令审批提示一个，是轮次的子 span。它衡量智能体等待人（或智能守卫）多长时间，并记录决定。它在 `pre_approval_request` 时打开，在 `post_approval_response` 时结束。`gen_ai.tool.call.id` 把它关联到被拦截的 `execute_tool` span。CLI 和网关平台上都可用。插件只观察，从不改变审批结果。

| 属性 | 含义 |
|---|---|
| `hermes.approval.pattern_key` | 匹配的规则（`rm_rf`）；也出现在 span 名称中 |
| `hermes.approval.choice` | `once` · `session` · `always` · `deny` · `timeout`，或 `smart_approve` · `smart_deny` · `smart_escalate` |
| `hermes.approval.granted` | once、session、always 和 `smart_approve` 时为 `true` |
| `hermes.approval.decided_by` | 由谁决定，按 Hermes 的报告（智能守卫为 `aux_llm`） |
| `hermes.approval.timed_out` | 无人应答时为 `true` |
| `hermes.approval.duration_ms` | 等待时长，单位 ms |
| `hermes.approval.surface` | `cli` 或 `gateway` |
| `hermes.approval.command` | 命令（预览长度；`content_capture: off` 时省略） |
| `hermes.approval.description` | 需要审批的原因（预览长度） |
| `gen_ai.tool.call.id` | 被拦截的工具调用 |

状态始终为 `OK`：拒绝或超时都是有效结果。指标：`hermes.approval.count{choice}` 和 `hermes.approval.wait.duration{choice}`（秒）。

## `kanban.*` {#kanban}

Hermes 的 kanban 看板运行在两个进程中。**调度器**（在网关中，或 `hermes kanban dispatch`）认领一张卡片并启动一个 **worker**，即一个 `hermes -p <assignee> chat` 进程，以 `kanban_complete` 或 `kanban_block` 结束。看板的每次状态转换都是一个短 span。一张卡片的一次运行是跨两个进程的一个 trace：

```text
kanban.claim                       dispatcher: the root of the run's trace
├── kanban.spawn                   dispatcher: the worker's pid
├── invoke_agent hermes.session    worker (Resource: hermes.kanban.task_id / board / run_id)
│   └── hermes.turn                hermes.kanban.task_id / board / run_id
│       ├── hermes.logical_llm_call → chat <model>
│       ├── execute_tool kanban_show
│       ├── execute_tool kanban_complete
│       └── kanban.complete        outcome, summary
└── kanban.worker_exit             dispatcher; ERROR on crash or kill (or kanban.stale_claim)
```

- **worker 如何加入。** 在 `kanban_task_claimed` 时，插件在调度器的环境中设置一个 W3C `TRACEPARENT`（指向 `kanban.claim`），并在 `on_kanban_worker_spawned` 时移除。带有效 `TRACEPARENT` 的 worker（带 `HERMES_KANBAN_TASK` 的进程）会把自己的会话 span 作为认领 span 的子 span。在其他任何进程中，插件都忽略 `TRACEPARENT`，也从不移除不是自己设置的 `TRACEPARENT`。
- **认领 span 是根**，因为网关服务所有会话，没有哪个轮次拥有这次认领。
- **之后的调度器 span**（`kanban.spawn`、`kanban.worker_exit`、`kanban.stale_claim`）只要同一个调度器进程还记得这次认领，就加入该运行的 trace。如果一次性的 `hermes kanban dispatch` 在此期间已退出，这些 span 会开始一个新 trace。`hermes.kanban.task_id` 和 `hermes.kanban.run_id` 出现在每个 span 和 worker 的 Resource 上，因此可以用它们关联。同一张卡片尝试三次就是三次运行、三个 trace。
- Hermes Desktop 把 worker 的轮次显示为一张 `kanban.claim` 卡片，包含整个运行，合计值由其 `chat` span 求和得出。

指标：`hermes.kanban.task.count{outcome, board}`。属性：[span 属性](/reference/span-attributes#kanban)。

任何其他启动方（CI 任务、脚本、另一个智能体）都可以让会话 span 成为自己 span 的子 span：在运行 `hermes` 之前导出 `HERMES_OTEL_TRACEPARENT`（以及 `HERMES_OTEL_TRACESTATE`）。此时根 span 带有 `hermes.trace.remote_parent=true`。`remote_parent: false` 关闭此功能。见[环境变量](/reference/env-vars#join-an-outer-trace)。

## 子智能体 {#subagent}

每个被委派的子智能体（父智能体调用了 `delegate_task`）一个 `invoke_agent hermes.session` span。它是父轮次的子 span，与 `execute_tool delegate_task` span 是兄弟关系，带 `hermes.execution_surface=subagent` 和 `hermes.span_kind=subagent`。Span 类型 `AGENT`。它在 `subagent_start` 时打开。

- **一棵树。** 在同一进程中的子智能体（默认）把自己的 `hermes.turn` 放在这个 span 下。运行多个轮次的子智能体每个轮次有一个会话 span。嵌套的编排者（`delegation.max_spawn_depth` > 1）在下一层重复这一模式。批量委派为每个子智能体生成一个 span，按结果到达的顺序结束。
- **它可能比父轮次活得更久。** Hermes 在后台运行顶层的 `delegate_task`：工具立即返回，父轮次结束，`subagent_stop` 稍后才触发。该 span 一直保持打开直到 `subagent_stop`；轮次的孤儿清理不会关闭它。没有 `subagent_stop` 时，它在 `subagent_span_ttl_ms`（默认 24 小时）后以 `hermes.subagent.swept=true` 结束，或在进程退出时结束。
- **子智能体花了多少。** 在 `subagent_stop` 时，该 span 获得覆盖子智能体整个子树（包括孙智能体）的 `hermes.subagent.usage.*`、`hermes.subagent.api_call_count` 和 `hermes.subagent.cost.*`。父轮次只计入父智能体自己的调用。整个运行的费用等于父轮次加上其顶层子智能体 span 的 `hermes.subagent.*`。不要对所有 span 求和。子智能体的调用在指标上带 `query_source=subagent`。
- **子智能体用了哪个模型。** 子智能体的轮次开始时，该 span 获得 `gen_ai.request.model` 和 `hermes.subagent.model_inherited`（当 `delegation.model` 指定了另一个模型时为 `false`）。当 Hermes 的配置可读时，每个轮次还带有 `hermes.agent.model_override`：轮次的模型是否不同于配置档的 `model.default`。按 `gen_ai.request.model` 分组即可按模型拆分开销。

| 属性 | 含义 |
|---|---|
| `gen_ai.operation.name` | `invoke_agent` |
| `gen_ai.agent.name`、`hermes.subagent.role` | 子智能体的角色（`leaf`、`orchestrator` 等） |
| `hermes.subagent.goal` | 交给子智能体的任务（预览） |
| `hermes.subagent.child_session_id`、`hermes.subagent.parent_session_id` | 会话 id（关联键） |
| `hermes.subagent.parent_turn_id` | 发起委派的父轮次 |
| `hermes.subagent.child_id` | 子智能体 id |
| `hermes.subagent.status` | Hermes 的 `child_status`（停止时） |
| `hermes.subagent.duration_ms` | 子智能体的耗时（停止时） |
| `hermes.subagent.summary` | 子智能体的结果摘要（停止时） |
| `hermes.subagent.swept` | 由 `subagent_span_ttl_ms` 关闭时为 `true` |

子智能体的 `hermes.turn` 带有 `hermes.session.is_subagent=true`、`hermes.subagent.parent_session_id` 和 `hermes.subagent.role`。

**状态。** `error`、`failed`、`cancelled`、`timeout` 和 `stalled` 设为 `ERROR`。`interrupted`、`unknown` 以及缺失状态保持 `OK`。没有打开的 span 时（重启之后）收到的 `subagent_stop` 只记录指标，不打开任何 span。

指标：`hermes.subagent.count{role, status, child_status}` 和 `hermes.subagent.run.duration{role}`（秒）。另一个进程中的子智能体如何加入，见[钩子参考](/reference/hooks#subagent_start)。

## 会话 {#sessions}

默认情况下，一个会话不是一个 span：每个轮次是自己的 trace，靠每个 span 上的 `session.id` / `gen_ai.conversation.id` 归组。`hermes.turn.number` 在轮次及其会话 span 上。`on_session_finalize` 结束所有仍打开的 span，并记录 `hermes.session.turns` 和 `hermes.session.duration`。`on_session_reset` 之后，新会话的第一个轮次带有 `hermes.session.previous_id`，其会话 span 链接到旧会话的最后一个轮次。见[限制](/reference/limitations#a-session-is-a-group-of-traces-not-one-trace)。

### Trace 范围 {#trace-scope}

`trace_scope`（`HERMES_OTEL_TRACE_SCOPE`）决定一个 trace 的范围：

| 值 | 一个 trace 是 |
|---|---|
| `turn`（默认） | 一个轮次，以它自己的会话 span 为根，在轮次结束时导出 |
| `session` | 一个会话：会话 span 随本进程中的第一个轮次打开，之后的每个轮次都是它的子 span |

使用 `session` 时，会话 span：

- 汇总各轮次的用量和费用，并在 `hermes.session.turn_count` 中计数；
- 只要有一个轮次失败就为 `ERROR`；
- 结束时带 `hermes.session.end_reason`：`finalize`、`reset`、`process_exit`，或在 `session_idle_timeout_ms`（默认 30 分钟）内没有轮次时为 `idle_timeout`。下一个轮次随后开始一个新 span 和一个新 trace。

孤儿清理仍会关闭从未结束的轮次。网关为每个会话保持一个打开的会话 span。在新进程中恢复的会话（`--resume`、网关重启）开始一个新 trace。子智能体 span 不受影响。

后端只有在 span 结束时才收到它。使用 `session` 时，根 span 及其合计只在会话结束时出现；各轮次在完成时出现，挂在一个后端尚未收到的父 span 下。想把一段对话作为一个 trace 阅读时用 `session`。需要实时视图和按轮次过滤时用 `turn`。

两种属性约定的对照见[属性约定](/architecture/attributes)。
