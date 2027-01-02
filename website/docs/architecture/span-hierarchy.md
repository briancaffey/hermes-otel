---
sidebar_position: 1
title: "Span hierarchy"
description: "What each span type represents, how they nest, and the attributes each one carries."
---

# Span hierarchy

Every Hermes turn produces one tree of spans. This page lists each span, its parent, its kind and the attributes it carries. The tree uses NeMo Relay's span names and kinds, with the plugin's attributes on top.

## The tree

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

- A trace is one turn. Its root is the `invoke_agent hermes.session` span.
- `chat <model>` ends when the response arrives, before Hermes runs the tools that response asked for.
- `execute_tool` spans are children of the turn, not of the model step. Hermes runs tools between steps: the step that asked for them has already ended.
- Every span ends `OK` or `ERROR`, never unset.

[`disable_spans`](/configuration/yaml#disable) switches off any family except the session and the turn. The family names are `llm` (logical call), `api` (`chat`), `tool` (`execute_tool`), `subagent`, `approval`, `skill`, `kanban`, `auxiliary` and `human_input`. A disabled span's children attach to the nearest recorded parent: with `llm` disabled, the `chat` spans are children of the turn. The family's metrics are still recorded.

## `invoke_agent hermes.session` {#session-span}

The root of every trace. Span kind `AGENT`, `gen_ai.operation.name=invoke_agent`. With the default [`trace_scope: turn`](#trace-scope) it opens and ends with one turn and has the turn's status. A session of many turns is many session spans with the same `session.id`.

| Attribute | Meaning |
|---|---|
| `hermes.execution_surface` | Where the agent ran: Hermes's `platform` (`cli`, `api_server`, `telegram`, …), `cron`, `subagent`, or `unknown` |
| `session.id` / `hermes.session_id` / `gen_ai.conversation.id` | The Hermes session id |
| `gen_ai.agent.name` | The host's `agent_name`, else the named profile, else `hermes-agent`; a sub-agent's role on a child. Relay puts `hermes.session` here; the plugin keeps the real agent name because backends group by it |
| `hermes.turn.number` | The turn's number (set at the end) |
| `gen_ai.usage.*`, `hermes.cost.*` | The turn's usage and cost (set at the end). The OpenInference `llm.token_count.*` sums are on the turn only, so a reader that sums them counts the turn once |

Span links (`previous_session` after `/new` or `/reset`, a remote parent) are on this span.

## `hermes.turn` {#turn}

One per turn, child of its session span. Span kind `CHAIN`. A cron run has `hermes.span_kind=cron`. The platform is `hermes.platform`. It also carries `gen_ai.operation.name=invoke_agent`, `hermes.query_source`, `hermes.turn.trigger`, `hermes.execution_surface` and `hermes.provider`.

Set at start:

| Attribute | Meaning |
|---|---|
| `hermes.session.kind` | `cli`, `telegram`, `cron`, … |
| `hermes.session.id`, `session.id` | The Hermes session id |
| `user.id` | `platform:sender` on gateway sessions, only with `capture_sender_id: true` |

The project name (`project_name`) is the Resource attribute `openinference.project.name`, so it is on every span.

Set at the end: the [turn summary](/architecture/turn-summary) (`hermes.turn.tool_count`, `hermes.turn.tools`, `hermes.turn.final_status`, …).

### The turn's input and output

| Attribute | Meaning |
|---|---|
| `llm.model_name`, `gen_ai.request.model` | Model name |
| `llm.provider` | The provider the turn's API calls reported; absent until one reports it |
| `input.value`, `gen_ai.input.messages` | The user message, or the whole conversation with [conversation capture](/configuration/conversation-capture) |
| `input.mime_type` | `text/plain`, or `application/json` for a conversation |
| `output.value`, `gen_ai.output.messages` | The final assistant answer |
| `output.mime_type` | `text/plain` |
| `hermes.conversation.message_count` | With `capture_conversation_history: true` |
| `hermes.conversation.dropped_messages` | Oldest messages left out to stay under `conversation_history_max_chars` |

## `hermes.logical_llm_call` {#logical-call}

One per model step, child of the turn. Span kind `CHAIN`. Hermes keeps a step's `api_request_id` across retries and fallbacks, so every attempt is a `chat` span under the same logical call. A new id, a tool call or the end of the turn ends it. It carries `hermes.call_role` (`primary`, or `auxiliary:<task>`), the model and provider of its first request, and ends `ERROR` only when Hermes gave up.

## `chat <model>`

One per HTTP round-trip to the provider, child of its logical call. Span kind `LLM`, OTel span kind `CLIENT`. Read per-call token counts here, not on the logical call.

| Attribute | Meaning |
|---|---|
| `llm.token_count.prompt` / `gen_ai.usage.input_tokens` | Prompt tokens |
| `llm.token_count.completion` / `gen_ai.usage.output_tokens` | Completion tokens |
| `llm.token_count.total` | Prompt + completion |
| `llm.token_count.prompt_details.cache_read` / `gen_ai.usage.cache_read_input_tokens` | Cache read, if the provider reports it |
| `llm.token_count.prompt_details.cache_write` / `gen_ai.usage.cache_creation_input_tokens` | Cache write, if reported |
| `llm.token_count.completion_details.reasoning` / `gen_ai.usage.reasoning.output_tokens` | Reasoning tokens, if reported |
| `gen_ai.request.temperature`, `gen_ai.request.max_tokens`, `gen_ai.request.top_p`, … | Request parameters Hermes passed |
| `llm.response.finish_reason` / `gen_ai.response.finish_reasons` | `stop`, `tool_calls`, `length`, … (the `gen_ai` one is an array) |
| `llm.response.duration_ms` | Duration of the HTTP call |

The full list is in the [span attribute reference](/reference/span-attributes).

### Auxiliary calls {#auxiliary}

Hermes also calls models on the agent's behalf: session titles, context compression, Mixture-of-Agents reference and aggregator models, vision, approval classification, the kanban decomposer, the `/goal` judge. Each such call is a `hermes.logical_llm_call` with `hermes.call_role=auxiliary:<task>` around a `chat <model>` span. Both carry `hermes.query_source=auxiliary` and `hermes.auxiliary.task=<task>`.

- With a turn open, they are children of that turn.
- With no turn open (the kanban dispatcher), they get an `invoke_agent hermes.session` span of their own.
- A call Hermes makes for a message before its turn starts opens the turn: see [Images](#images).
- A call that starts after its turn ended (title generation can) also gets its own session span, with `hermes.span.after_turn=true` and a span link (`hermes.link=turn_root`) to that turn. No turn counts its usage.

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

The turn counts auxiliary usage as `hermes.turn.auxiliary.*`, beside its `gen_ai.usage.*` totals and not inside them. The main-loop `chat` span already carries what the MoA facade returned. Main-loop spans have `hermes.query_source=main`, or `subagent` inside a sub-agent.

### Images {#images}

A model can see an image in three ways. All three are in the trace of the turn the image belongs to:

| How the image is read | In the trace |
|---|---|
| The chat model cannot read images, so the `vision` model describes a picture before the turn starts | an auxiliary `vision` call, the first step of the turn, with `hermes.span.before_turn=true` |
| The chat model reads images itself | the turn's own `chat <model>` span |
| The agent opens an image during the turn, including one it made (`vision_analyze`) | an auxiliary `vision` call beside the `execute_tool vision_analyze` span, or the next `chat` span when the tool hands the image to the chat model |

- `hermes.request.image_count` is on every `chat <model>` span whose request carries images, so it tells these calls from text-only ones. It counts images in the history too.
- In the Desktop page and the dashboard, these calls have a magenta bar, apart from the cyan of other model calls. The Desktop page also shows a picture icon and keeps the cyan square, because the call is still a model call.
- `hermes.turn.image_count` is on the turn: how many different images were sent with the prompt or opened by a tool.
- Both are counts, not content. They are set at every [`content_capture`](/configuration/conversation-capture) setting.

```text
hermes.turn                   hermes.turn.image_count=1
├── hermes.logical_llm_call   hermes.call_role=auxiliary:vision
│   └── chat vision-model     hermes.request.image_count=1  hermes.span.before_turn=true
└── hermes.logical_llm_call   hermes.call_role=primary
    └── chat main-model
```

The turn starts when the image call starts, so its duration includes the wait for the description. The call's tokens are in `hermes.turn.auxiliary.*`. If no turn follows within two minutes, the next turn does not take it over: the early one ends with `hermes.turn.exit_reason=turn_not_started`. One case still gives two traces: [a CLI whose turns run in the gateway](/reference/limitations#an-image-passed-to-a-cli-that-uses-the-gateway).

## `execute_tool <name>`

One per tool call (`execute_tool terminal`, `execute_tool read_file`), child of the turn. Span kind `TOOL`.

| Attribute | Meaning |
|---|---|
| `tool.name` / `gen_ai.tool.name` | Tool name |
| `gen_ai.tool.type` | `function` |
| `input.value` | Tool arguments (JSON) |
| `output.value` | Tool result |
| `hermes.tool.target`, `hermes.tool.command` | File path or URL, shell command ([tool identity](/architecture/tool-identity)) |
| `hermes.tool.outcome` | `completed` · `error` · `timeout` · `blocked` · `cancelled` |
| `hermes.skill.name` | Skill inferred from a path argument (optional) |

Only `error` sets the span status to `ERROR`. A successful `git commit` adds `hermes.tool.git_commit` (the commit's first line), a `hermes.commit.count` point and a `commit` event.

## `hermes.skill <name>` {#skill}

One per skill loaded in a turn. A skill loads once (a `skill_view` call, or a read of a `/skills/<name>/` file) and then guides the rest of the turn. So the span opens at the load and ends at the turn's end, as a child of `hermes.turn`. Two skills loaded in one turn are two overlapping siblings. Loading the same skill again in the turn opens no second span. `skill_spans: false` turns these spans off; the `hermes.skill.name` attribute and the `hermes.skill.inferred` counter remain.

| Attribute | Meaning |
|---|---|
| `hermes.skill.name`, `gen_ai.skill.name` | Skill name |
| `hermes.skill.source` | `skill_view` or `path_match` |
| `hermes.skill.path` | The skill directory (optional) |
| `hermes.skill.result_status` | The turn's `hermes.turn.final_status` at close |
| `hermes.span_kind` | `skill` |

Status is always `OK`; the turn's outcome is in `hermes.skill.result_status`.

## `hermes.approval {pattern_key}` {#approval}

One per dangerous-command approval prompt, child of the turn. It measures how long the agent waited for a person (or the smart guardian) and records the decision. It opens on `pre_approval_request` and ends on `post_approval_response`. `gen_ai.tool.call.id` links it to the gated `execute_tool` span. It works on the CLI and on gateway platforms. The plugin only observes; it never changes an approval.

| Attribute | Meaning |
|---|---|
| `hermes.approval.pattern_key` | The matched rule (`rm_rf`); also in the span name |
| `hermes.approval.choice` | `once` · `session` · `always` · `deny` · `timeout`, or `smart_approve` · `smart_deny` · `smart_escalate` |
| `hermes.approval.granted` | `true` for once, session, always and `smart_approve` |
| `hermes.approval.decided_by` | Who decided, as Hermes reports it (`aux_llm` for the smart guardian) |
| `hermes.approval.timed_out` | `true` when nobody answered |
| `hermes.approval.duration_ms` | The wait, in ms |
| `hermes.approval.surface` | `cli` or `gateway` |
| `hermes.approval.command` | The command (preview length; omitted with `content_capture: off`) |
| `hermes.approval.description` | Why approval is needed (preview length) |
| `gen_ai.tool.call.id` | The gated tool call |

Status is always `OK`: a denial or a timeout is a valid outcome. Metrics: `hermes.approval.count{choice}` and `hermes.approval.wait.duration{choice}` (seconds).

## `kanban.*` {#kanban}

Hermes' kanban board runs in two processes. A **dispatcher** (in the gateway, or `hermes kanban dispatch`) claims a card and starts a **worker**, a `hermes -p <assignee> chat` process that finishes with `kanban_complete` or `kanban_block`. Each board transition is a short span. One run of a card is one trace across both processes:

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

- **How the worker joins.** On `kanban_task_claimed` the plugin sets a W3C `TRACEPARENT` (pointing at `kanban.claim`) in the dispatcher's environment, and removes it on `on_kanban_worker_spawned`. A worker (a process with `HERMES_KANBAN_TASK`) with a valid `TRACEPARENT` makes its session span a child of the claim. The plugin ignores `TRACEPARENT` in any other process and never removes one it did not set.
- **The claim is a root**, because the gateway serves every session and no turn owns the claim.
- **Later dispatcher spans** (`kanban.spawn`, `kanban.worker_exit`, `kanban.stale_claim`) join the run's trace while the same dispatcher process remembers the claim. A one-shot `hermes kanban dispatch` that exited in between starts a new trace for them. `hermes.kanban.task_id` and `hermes.kanban.run_id` are on every span and on the worker's Resource, so you can join them. Three attempts at one card are three runs and three traces.
- Hermes Desktop shows a worker's turn as one `kanban.claim` card holding the whole run, with totals summed from its `chat` spans.

Metric: `hermes.kanban.task.count{outcome, board}`. Attributes: [span attributes](/reference/span-attributes#kanban).

Any other launcher (a CI job, a script, another agent) can make the session span a child of its own span: export `HERMES_OTEL_TRACEPARENT` (and `HERMES_OTEL_TRACESTATE`) before running `hermes`. The root then has `hermes.trace.remote_parent=true`. `remote_parent: false` turns this off. See [env vars](/reference/env-vars#join-an-outer-trace).

## Sub-agents {#subagent}

One `invoke_agent hermes.session` span per delegated child (the parent called `delegate_task`). It is a child of the parent's turn and a sibling of the `execute_tool delegate_task` span, with `hermes.execution_surface=subagent` and `hermes.span_kind=subagent`. Span kind `AGENT`. It opens on `subagent_start`.

- **One tree.** A child in the same process (the default) puts its `hermes.turn` under this span. A child that runs several turns gets one session span per turn. A nested orchestrator (`delegation.max_spawn_depth` > 1) repeats the pattern one level down. A batch delegation gets one span per child, ended in the order the results arrive.
- **It can outlive the parent's turn.** Hermes runs a top-level `delegate_task` in the background: the tool returns at once, the parent's turn ends, and `subagent_stop` fires later. The span stays open until `subagent_stop`; the turn's orphan sweep does not close it. Without a `subagent_stop` it ends after `subagent_span_ttl_ms` (default 24 hours) with `hermes.subagent.swept=true`, or at process exit.
- **What the child cost.** On `subagent_stop` the span gets `hermes.subagent.usage.*`, `hermes.subagent.api_call_count` and `hermes.subagent.cost.*` for the child's whole subtree, grandchildren included. The parent's turn counts only the parent's own calls. The cost of a whole run is the parent's turn plus the `hermes.subagent.*` of its top-level sub-agent spans. Do not sum every span. Metrics carry `query_source=subagent` for a child's calls.
- **Which model the child ran.** When the child's turn starts, the span gets `gen_ai.request.model` and `hermes.subagent.model_inherited` (`false` when `delegation.model` pins another model). Every turn also has `hermes.agent.model_override` when Hermes's config is readable: whether the turn's model differs from the profile's `model.default`. Group by `gen_ai.request.model` to split spend per model.

| Attribute | Meaning |
|---|---|
| `gen_ai.operation.name` | `invoke_agent` |
| `gen_ai.agent.name`, `hermes.subagent.role` | The child's role (`leaf`, `orchestrator`, …) |
| `hermes.subagent.goal` | The task given to the child (preview) |
| `hermes.subagent.child_session_id`, `hermes.subagent.parent_session_id` | Session ids (join keys) |
| `hermes.subagent.parent_turn_id` | The parent turn that delegated |
| `hermes.subagent.child_id` | The child's sub-agent id |
| `hermes.subagent.status` | Hermes's `child_status` (on stop) |
| `hermes.subagent.duration_ms` | The child's duration (on stop) |
| `hermes.subagent.summary` | The child's result summary (on stop) |
| `hermes.subagent.swept` | `true` when closed by `subagent_span_ttl_ms` |

The child's `hermes.turn` has `hermes.session.is_subagent=true`, `hermes.subagent.parent_session_id` and `hermes.subagent.role`.

**Status.** `error`, `failed`, `cancelled`, `timeout` and `stalled` set `ERROR`. `interrupted`, `unknown` and a missing status stay `OK`. A `subagent_stop` with no open span (after a restart) records the metrics and opens nothing.

Metrics: `hermes.subagent.count{role, status, child_status}` and `hermes.subagent.run.duration{role}` (seconds). See the [hooks reference](/reference/hooks#subagent_start) for how a child in another process joins.

## Sessions

By default a session is not one span: each turn is its own trace, and `session.id` / `gen_ai.conversation.id` on every span group them. `hermes.turn.number` is on the turn and its session span. `on_session_finalize` ends anything still open and records `hermes.session.turns` and `hermes.session.duration`. After `on_session_reset`, the new session's first turn has `hermes.session.previous_id`, and its session span links to the old session's last turn. See [Limitations](/reference/limitations#a-session-is-a-group-of-traces-not-one-trace).

### Trace scope {#trace-scope}

`trace_scope` (`HERMES_OTEL_TRACE_SCOPE`) sets what one trace is:

| Value | One trace is |
|---|---|
| `turn` (default) | One turn, rooted at its own session span, exported when the turn ends |
| `session` | One session: the session span opens with the first turn in this process, and every later turn is its child |

With `session`, the session span:

- sums the turns' usage and cost and counts them in `hermes.session.turn_count`;
- is `ERROR` if any turn failed;
- ends with `hermes.session.end_reason`: `finalize`, `reset`, `process_exit`, or `idle_timeout` after `session_idle_timeout_ms` (default 30 minutes) with no turn. The next turn then starts a new span and a new trace.

The orphan sweep still closes a turn that never ended. A gateway keeps one open session span per session. A session resumed in a new process (`--resume`, a gateway restart) starts a new trace. Sub-agent spans are unchanged.

Backends receive a span only when it ends. With `session`, the root and its totals appear only when the session ends; the turns appear as they finish, under a parent the backend does not have yet. Use `session` to read a conversation as one trace. Use `turn` for live views and per-turn filters.

See [Attribute conventions](/architecture/attributes) for the two attribute conventions side by side.
