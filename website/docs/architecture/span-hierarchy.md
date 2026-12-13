---
sidebar_position: 2
title: "Span hierarchy"
description: "What each span type represents, how they nest, and the attributes each one carries."
---

# Span hierarchy

Every Hermes turn produces a nested tree of spans. This page documents what each one is for and the data it carries.

## The tree

Since 2.0 (#728) the tree is a superset of NeMo Relay's Hermes tree: Relay's span names and kinds, with the plugin's attributes on top.

```text
invoke_agent hermes.session                   [AGENT]  one per turn: the trace root
└── hermes.turn                               [CHAIN]  the turn (1.x: the agent / cron root)
    ├── hermes.skill {name}                   [SKILL]  (load → turn end; overlaps OK)
    ├── hermes.logical_llm_call               [CHAIN]  one model step, hermes.call_role=primary
    │   └── chat {model}                      [LLM]    one HTTP round-trip (OTel kind CLIENT); retries are siblings
    ├── execute_tool {name}                   [TOOL]
    ├── execute_tool skill_view               [TOOL]   (the call that *loads* hermes.skill {name})
    ├── execute_tool {name}                   [TOOL]   (parallel tool calls — siblings)
    ├── hermes.approval {pattern_key}         [APPROVAL] (human-in-the-loop wait; gen_ai.tool.call.id → the gated tool)
    ├── execute_tool delegate_task            [TOOL]   (the tool call that delegates)
    ├── invoke_agent hermes.session           [AGENT]  the sub-agent (hermes.execution_surface=subagent)
    │   └── hermes.turn                       [CHAIN]  the child's turn rejoins this trace
    │       └── hermes.logical_llm_call → chat {model}, execute_tool {name} ...   (child's own work)
    └── hermes.logical_llm_call               [CHAIN]  the next step, after the tool results
        └── chat {model}                      [LLM]
```

- **`invoke_agent hermes.session`** — the root of every trace, one per turn, so a trace is still one turn. It carries the session's identity, `hermes.execution_surface` (where the agent ran) and, when the turn ends, the turn's GenAI usage and cost roll-up. See [`invoke_agent hermes.session`](#session-span) below.
- **`hermes.turn`** — one per turn: everything the 1.x root carried, plus the input and output the 1.x `llm.*` span recorded. See [`hermes.turn`](#turn) below.
- **`hermes.skill {name}`** — one per skill loaded during the turn. Spans from the load (a `skill_view` call or a `/skills/` read) to the turn boundary, nested under the turn. Skills overlap freely — two loaded in one turn are two concurrent siblings. See [`hermes.skill`](#skill) below.
- **`hermes.logical_llm_call`** — one per model step of the agent loop. Wraps the step's HTTP round-trips: a retried or fallen-back request is a second `chat` span under the same logical call.
- **`chat {model}`** — one per HTTP round-trip. Hermes ends it when the response arrives, before it runs the tools that response asked for.
- **`execute_tool {name}`** — one per tool invocation, a child of the turn and a sibling of the logical calls. Parallel tool calls are siblings too; the order of the spans shows which response they followed.
- **`hermes.approval {pattern_key}`** — one per dangerous-command approval prompt, under the turn. Spans the time the agent blocks waiting for a human to approve/deny, correlated to the gated tool via `gen_ai.tool.call.id`. See [`hermes.approval`](#approval) below.
- **Sub-agent `invoke_agent hermes.session`** — one per delegated child agent, a child of the parent's turn. The child's turn nests under it so a multi-agent run is one connected trace. See [sub-agents](#subagent) below.

Every span ends `OK` or `ERROR`, never unset.

Every family but the session and the turn can be switched off with [`disable_spans`](/configuration/yaml#disable) (#479); the family names are unchanged from 1.x (`llm` is the logical call, `api` the `chat` span, `tool` the `execute_tool` span, `subagent` a sub-agent's session span). A disabled span is a non-recording stand-in carrying its parent's context, so the tree closes over it: with `llm` disabled the `chat` spans parent to the turn. The hooks still run and still record the family's metrics.

## `invoke_agent hermes.session` {#session-span}

The root of every trace since 2.0, named as NeMo Relay names it. With the default [`trace_scope: turn`](#trace-scope) a session span covers one turn (it opens with the turn and ends with it, with the turn's status), so the trace stays one per turn; a session of many turns is many session spans with the same `session.id`.

**Span kind:** `AGENT` (OpenInference), `gen_ai.operation.name=invoke_agent`.

| Attribute | Meaning |
|---|---|
| `hermes.execution_surface` | Where the agent ran: Hermes's `platform` (`cli`, `api_server`, `telegram`, …), `cron` for a cron run, `subagent` for a delegated child, `unknown` when Hermes named none |
| `session.id` / `hermes.session_id` / `gen_ai.conversation.id` | The Hermes session id |
| `gen_ai.agent.name` | The agent: the host's `agent_name`, else the named profile, else `hermes-agent` (a sub-agent's role on a child's). NeMo Relay sets `hermes.session` here, the span's name; the plugin keeps the agent's real name on purpose, as the GenAI convention means it and the backends group by it |
| `hermes.turn.number` | The turn's number (set at the end) |
| `gen_ai.usage.*`, `hermes.cost.*` | The turn's usage and cost roll-up (set at the end); the OpenInference `llm.token_count.*` stay on the turn only, so a reader summing them counts the turn once |

The span links (`previous_session` after `/new` or `/reset`, a remote parent) are on the session span. An auxiliary call made with no turn open gets a session span of its own (below).

## `hermes.turn` {#turn}

One per turn, the child of its session span. 1.x named it `agent`, or `cron` for a cron job; 2.0 names every turn `hermes.turn` and marks a cron run with `hermes.span_kind=cron`; the platform (`cli`, `telegram`, `discord`, …) is on `hermes.platform`.

**Span kind:** `CHAIN` (OpenInference). It keeps `gen_ai.operation.name=invoke_agent`, `hermes.query_source` and `hermes.turn.trigger` from 1.x, and adds `hermes.execution_surface` and `hermes.provider`.

Key attributes, set at start:

| Attribute | Source |
|---|---|
| `hermes.session.kind` | From Hermes (`cli`, `telegram`, `cron`, etc.) |
| `hermes.session.id` | Hermes session ID |
| `session.id` | Same as above, standard OTel naming |
| `user.id` | `platform:sender` on gateway sessions, only with `capture_sender_id: true` |

The project name (`project_name`, `HERMES_OTEL_PROJECT_NAME` or `OTEL_PROJECT_NAME`) is the Resource attribute `openinference.project.name`, so it is on every span of the process rather than set on the root.

Key attributes, set at end (the **turn summary**):

| Attribute | Type | Meaning |
|---|---|---|
| `hermes.turn.tool_count` | int | Distinct tool names invoked |
| `hermes.turn.tools` | string | Sorted CSV of distinct tool names (≤500 chars) |
| `hermes.turn.tool_targets` | string | `\|`-joined distinct file paths / URLs |
| `hermes.turn.tool_commands` | string | `\|`-joined distinct shell commands |
| `hermes.turn.tool_outcomes` | string | Sorted CSV of distinct outcome statuses |
| `hermes.turn.skill_count` | int | Distinct skills inferred |
| `hermes.turn.skills` | string | Sorted CSV of distinct skill names |
| `hermes.turn.api_call_count` | int | Number of `pre_api_request` hooks fired |
| `hermes.turn.final_status` | string | `completed` · `interrupted` · `failed` · `incomplete` · `timed_out` · `finalized` · `reset` |

See [Turn summary](/architecture/turn-summary) for why these exist.

### The turn's input and output

1.x recorded the turn's model input and output on an `llm.{model}` span under the root. 2.0 has no such span: the same attributes are on `hermes.turn`.

| Attribute | Convention | Meaning |
|---|---|---|
| `llm.model_name` | OpenInference | Model name |
| `llm.provider` | OpenInference | The LLM provider reported by the turn's API calls (`openrouter`, `anthropic`); absent until one reports it |
| `input.value` | OpenInference | User message *or* full conversation history (see below) |
| `input.mime_type` | OpenInference | `text/plain` or `application/json` |
| `output.value` | OpenInference | Final assistant response |
| `output.mime_type` | OpenInference | `text/plain` |
| `gen_ai.request.model` | gen_ai | Model name (for Langfuse / SigNoz) |
| `gen_ai.input.messages` | gen_ai | User message (or the conversation history) as GenAI message JSON |
| `gen_ai.output.messages` | gen_ai | Assistant response as GenAI message JSON |
| `hermes.conversation.message_count` | hermes-specific | When `capture_conversation_history: true` |
| `hermes.conversation.dropped_messages` | hermes-specific | When the conversation was over `conversation_history_max_chars` and the oldest messages were left out |

By default `input.value` is the latest user turn only. To see the full message list the model saw, enable [conversation capture](/configuration/conversation-capture).

## `hermes.logical_llm_call` {#logical-call}

One per model step (span kind `CHAIN`), a child of the turn. Hermes keeps a step's `api_request_id` across its retries and fallbacks, so every attempt with the same id is a `chat` span under the same logical call; a new id, a tool call or the end of the turn ends it. It carries `hermes.call_role` (`primary`, or `auxiliary:<task>` for an [auxiliary call](#auxiliary)), the model and provider of its first request, and ends `OK` when its last request succeeded, `ERROR` when Hermes gave up.

## `chat {model}`

One per HTTP round-trip to the provider (1.x: `api.{model}`), a child of its logical call.

**Span kind:** `LLM` (OpenInference), OTel span kind `CLIENT`.

| Attribute | Convention | Meaning |
|---|---|---|
| `llm.token_count.prompt` | OpenInference | Prompt tokens |
| `llm.token_count.completion` | OpenInference | Completion tokens |
| `llm.token_count.total` | OpenInference | Sum of the above |
| `llm.token_count.prompt_details.cache_read` | OpenInference | Prompt tokens read from cache (if provider reports) |
| `llm.token_count.prompt_details.cache_write` | OpenInference | Prompt tokens written to cache (if provider reports) |
| `llm.token_count.completion_details.reasoning` | OpenInference | Reasoning tokens (if provider reports) |
| `gen_ai.usage.input_tokens` | gen_ai | Prompt tokens (for Langfuse) |
| `gen_ai.usage.output_tokens` | gen_ai | Completion tokens (for Langfuse) |
| `gen_ai.usage.cache_read_input_tokens` | gen_ai | Cache read (if provider reports) |
| `gen_ai.usage.cache_creation_input_tokens` | gen_ai | Cache write (if provider reports) |
| `gen_ai.usage.reasoning.output_tokens` | gen_ai | Reasoning tokens (if provider reports) |
| `gen_ai.request.temperature`, `gen_ai.request.max_tokens`, `gen_ai.request.top_p`, … | gen_ai | Request parameters Hermes passed |
| `llm.response.finish_reason` / `gen_ai.response.finish_reasons` | both | `stop`, `tool_calls`, `length`, etc. (the gen_ai one is an array) |
| `llm.response.duration_ms` | OpenInference-style | Wall-clock duration of the HTTP call |

The complete list is in the [span attribute reference](/reference/span-attributes).

The `chat` span is the right place to look for per-call token counts — not the logical call above it (a step can take several requests). The turn and its session span carry the turn's sums.

### Auxiliary calls {#auxiliary}

Hermes also calls models **on the agent's behalf**: session titling, context compression, the Mixture-of-Agents reference models and aggregator, vision, approval classification, the kanban decomposer, the `/goal` judge. Each call is a `hermes.logical_llm_call` with `hermes.call_role=auxiliary:<task>` holding a `chat {model}` span, both tagged `hermes.query_source=auxiliary` and `hermes.auxiliary.task=<task>`, as NeMo Relay records them. They nest under the owning turn (so a MoA turn shows its fan-out: N reference calls and one aggregator call beside the turn's own steps), or, when no turn is open (the kanban dispatcher decomposing a card), under an `invoke_agent hermes.session` span of their own that ends with the call. A call that starts after its turn already ended (Hermes's title generation can fire after `on_session_end`) gets its own session span too, tagged `hermes.span.after_turn=true`, with a span link (`hermes.link=turn_root`) to the turn it followed: parenting it under the ended turn would show a child outliving its parent. Its usage is counted on no turn's roll-up.

```text
hermes.turn
├── hermes.logical_llm_call   hermes.call_role=auxiliary:moa_reference
│   └── chat ref-a            hermes.query_source=auxiliary  hermes.auxiliary.task=moa_reference
├── hermes.logical_llm_call   hermes.call_role=auxiliary:moa_reference
│   └── chat ref-b
├── hermes.logical_llm_call   hermes.call_role=auxiliary:moa_aggregator
│   └── chat aggregator
└── hermes.logical_llm_call   hermes.call_role=primary
    └── chat moa/preset       hermes.query_source=main       (what the MoA facade returned to the loop)
```

The turn counts them as `hermes.turn.auxiliary.*` **beside** its `gen_ai.usage.*` totals, never inside them, because the main loop's `chat` span for the `moa` provider already carries what the facade returned. Main-loop spans carry `hermes.query_source=main`, or `subagent` inside a delegated child's session.

## `execute_tool {name}`

One per tool invocation (1.x: `tool.{name}`), e.g. `execute_tool terminal`, `execute_tool read_file`, a child of the turn.

**Span kind:** `TOOL` (OpenInference).

| Attribute | Convention | Meaning |
|---|---|---|
| `tool.name` / `gen_ai.tool.name` | both | Tool name |
| `gen_ai.tool.type` | gen_ai | `function` |
| `input.value` | OpenInference | Tool args (JSON) |
| `output.value` | OpenInference | Tool result |
| `hermes.tool.target` | hermes-specific | Inferred file path / URL (see [Tool identity](/architecture/tool-identity)) |
| `hermes.tool.command` | hermes-specific | Inferred shell command |
| `hermes.tool.outcome` | hermes-specific | `completed` · `error` · `timeout` · `blocked` · `cancelled` |
| `hermes.skill.name` | hermes-specific | Skill inferred from args paths (optional) |

Errors: `hermes.tool.outcome=error` also maps the span's `StatusCode` to `ERROR`. Timeouts and blocked tools stay `OK` so dashboards don't count them as failures. A successful `git commit` adds `hermes.tool.git_commit` (the commit's first line), a `hermes.commit.count` point and a `commit` event.

## `hermes.skill {name}` {#skill}

One per skill the agent loads during a turn. A skill isn't a tool call — it's
loaded once (the agent calls `skill_view`, or reads a `/skills/<name>/` file)
and then *guides the rest of the turn*. So the span opens at the load and
closes at the **turn boundary** (`on_session_end`), nested under the
`hermes.turn` rather than the in-flight tool or model span. That makes "which skills
were active, and for how long" a visible part of the timeline.

Skills **overlap**: load two in one turn and you get two concurrent `hermes.skill`
siblings — loading a skill again in the same turn keeps the first window (no
duplicate span). Controlled by `skill_spans` (default on); the
`hermes.skill.name` attribute on the tool span and the `skill_inferred` counter
are emitted regardless.

| Attribute | Convention | Meaning |
|---|---|---|
| `hermes.skill.name` | hermes-specific | Skill name |
| `gen_ai.skill.name` | gen_ai (ext.) | Skill name (GenAI-convention alias) |
| `hermes.skill.source` | hermes-specific | `skill_view` (canonical) or `path_match` |
| `hermes.skill.path` | hermes-specific | The skill directory Hermes reported or the read file resolved to (optional) |
| `hermes.skill.result_status` | hermes-specific | Turn outcome at close: the turn's `hermes.turn.final_status` (`completed` · `interrupted` · …) |
| `hermes.span_kind` | hermes-specific | `skill` (for UI grouping) |

Status is always `OK` — a skill being active is never itself an error; the
turn's outcome rides on `hermes.skill.result_status`.

## `hermes.approval {pattern_key}` {#approval}

One per dangerous-command approval prompt. When a tool trips an approval rule,
the agent **blocks waiting for a human** to approve or deny — often the single
biggest chunk of a turn's wall-clock, and previously invisible. This span makes
that human-decision latency a first-class part of the trace, and records what
was decided (an audit signal for allowlist tuning).

The span opens on `pre_approval_request` and closes on `post_approval_response`,
nested under the turn and correlated to
the tool it gates via `gen_ai.tool.call.id`. It's keyed off the `turn_id` the
hook carries (which embeds the session id), so it lands in the right trace even
though the approval system runs on its own executor thread. Works on both the
CLI (`surface=cli`) and gateway surfaces (`surface=gateway` — Telegram, Discord,
Slack, …).

| Attribute | Convention | Meaning |
|---|---|---|
| `hermes.approval.pattern_key` | hermes-specific | The matched approval rule (e.g. `rm_rf`) — also the span name |
| `hermes.approval.choice` | hermes-specific | `once` · `session` · `always` · `deny` · `timeout`, or a smart-guardian verdict `smart_approve` · `smart_deny` · `smart_escalate` |
| `hermes.approval.granted` | hermes-specific | `true` for once/session/always and `smart_approve` |
| `hermes.approval.decided_by` | hermes-specific | Who decided, as Hermes reports it (`aux_llm` for the smart guardian); omitted when unknown |
| `hermes.approval.timed_out` | hermes-specific | `true` when the human never answered |
| `hermes.approval.duration_ms` | hermes-specific | Human-decision wait time (ms) |
| `hermes.approval.surface` | hermes-specific | `cli` or `gateway` |
| `hermes.approval.command` | hermes-specific | The command awaiting approval (preview-clipped; omitted when `content_capture: off`) |
| `hermes.approval.description` | hermes-specific | Why approval is required (preview-clipped) |
| `gen_ai.tool.call.id` | gen_ai | The gated tool call — correlates this approval to its `execute_tool` span |

Status is always `OK` — a denial or timeout is a legitimate human outcome, not
an error. Metrics: `hermes.approval.count` (by `choice` / `pattern_key`) and
`hermes.approval.duration` (the wait histogram). These spans are observer-only —
the plugin never vetoes or alters an approval.

## `kanban.*` {#kanban}

Hermes' kanban board runs work in two processes: a **dispatcher** (inside the
gateway, or `hermes kanban dispatch`) claims a card and spawns a **worker**,
a fresh `hermes -p <assignee> chat` process that finishes the card with
`kanban_complete` or `kanban_block`. Every board transition is a short span,
and **one run of a card is one trace** across the two processes (#388):

```text
kanban.claim                       dispatcher process: the root of the run's trace
├── kanban.spawn                   dispatcher: the worker's pid
├── invoke_agent hermes.session    worker process (Resource: hermes.kanban.task_id / board / run_id)
│   └── hermes.turn                hermes.kanban.task_id / board / run_id
│       ├── hermes.logical_llm_call → chat <model>
│       ├── execute_tool kanban_show
│       ├── execute_tool kanban_complete
│       └── kanban.complete        outcome, summary
└── kanban.worker_exit             dispatcher, ERROR on crash / kill (or kanban.stale_claim)
```

**How the worker joins.** `kanban_task_claimed` fires in the dispatcher right
before it builds the worker's environment from the process environment, so the plugin
sets a W3C `TRACEPARENT` there (pointing at the `kanban.claim` span) and
removes it in `on_kanban_worker_spawned`. A worker (a process with
`HERMES_KANBAN_TASK`) whose environment carries a valid `TRACEPARENT`
parents its session span under the claim. A `TRACEPARENT` anywhere else is left
alone, and the plugin never removes one it did not set.

Any other launcher can do the same with `HERMES_OTEL_TRACEPARENT` (and
`HERMES_OTEL_TRACESTATE`): a CI job, a shell script or another agent that
exports its own span's context before running `hermes` gets the session span as
a child of that span, marked `hermes.trace.remote_parent=true` (#474). The
plugin-prefixed name never collides with a `TRACEPARENT` some unrelated tool
left in the shell; `remote_parent: false` switches it off.

The claim itself is a root: the gateway serves every session, so nesting it
under whatever turn happens to be in flight would mis-parent it. The later
dispatcher transitions (`kanban.spawn`, `kanban.worker_exit`,
`kanban.stale_claim`) join the run's trace while the same dispatcher process
remembers the claim; a one-shot `hermes kanban dispatch` pass that exited in
between starts a trace of its own for them. `hermes.kanban.task_id` and
`hermes.kanban.run_id` stay on every span (and on the worker's Resource) as
the join for those; one card attempted three times is three runs and three
traces. In the dashboard a worker's turn now shows as a `kanban.claim` card
holding the whole run, its totals summed from the run's `chat` spans. Metrics:
`hermes.kanban.task.count{outcome, board}`. Attributes:
[span attributes](/reference/span-attributes#kanban).

## Sub-agents {#subagent}

One per delegated child agent (when the parent calls the `delegate_task` tool): the child's own `invoke_agent hermes.session` span, a child of the parent's turn and a sibling of the `execute_tool delegate_task` call, with `hermes.execution_surface=subagent` and `hermes.span_kind=subagent`. 1.x opened a separate `subagent.{role}` span with the child's root under it; 2.0 has the one span, as NeMo Relay does, and everything the 1.x delegation span recorded is on it.

**Span kind:** `AGENT` (OpenInference).

The span opens on `subagent_start`. The delegated child's **turn rejoins this trace**: when the child runs in the same process (the default), its `hermes.turn` nests directly under it, so a multi-agent run is a single connected tree instead of many disconnected traces. A child that runs more than one turn gets one session span per turn.

**It can outlive the turn that opened it.** Hermes runs a top-level `delegate_task` in the background: the tool returns a handle at once, the parent's turn ends, and `subagent_stop` fires later, often during a following turn. The child's session span stays open across those turn boundaries and ends on `subagent_stop` with the reported status, so in a trace view it extends past the end of the turn it hangs from. The parent's orphan sweep does not close it. One whose `subagent_stop` never arrives is closed after `subagent_span_ttl_ms` (default 24 hours) with `hermes.subagent.swept=true`, and at process exit.

**What the child cost.** On `subagent_stop` the span gets the child's whole subtree: `hermes.subagent.usage.*`, `hermes.subagent.api_call_count` and `hermes.subagent.cost.*`, summed over the child's own turns and, for an orchestrator, every delegation it made in turn (each grandchild is counted once at every level above it). The parent's turn keeps only the parent's own calls, so "what did the whole run cost" is the parent's turn plus its top-level sub-agent session spans' `hermes.subagent.*`, never the sum of every span. `hermes.token.usage` / `hermes.cost.usage` carry `query_source=subagent` for a child's calls.

**Which model the child ran on.** `subagent_start` does not carry the child's model, but the child's turn does; when it starts, the sub-agent's session span gets `gen_ai.request.model` (the child's model) and `hermes.subagent.model_inherited`: `true` when the child runs on its parent's model, `false` when `delegation.model` pins it to another. Every turn also carries `hermes.agent.model_override` when Hermes's config is readable: whether the turn's model differs from the profile's `model.default`, which is how a mixed-model fleet (a cheap worker model under a frontier orchestrator, kanban `--model`, a cron job's own model) shows up at the agent level. Group by `gen_ai.request.model` on the sub-agent session spans or on the turns to split spend per model.

Nested orchestrators (`delegation.max_spawn_depth` > 1) nest the same way one level down: a grandchild's session span hangs from the child's turn. Batch delegations (`independent_completions`, `group`) get one span per child, ended in whatever order their results arrive.

| Attribute | Convention | Meaning |
|---|---|---|
| `gen_ai.operation.name` | gen_ai | `invoke_agent` |
| `gen_ai.agent.name` | gen_ai | The child's role |
| `hermes.subagent.role` | hermes-specific | Child role (`leaf`, `orchestrator`, …) |
| `hermes.subagent.goal` | hermes-specific | What the child was asked to do (preview) |
| `hermes.subagent.child_session_id` | hermes-specific | The child's session ID (join key) |
| `hermes.subagent.parent_session_id` | hermes-specific | The delegating parent's session ID |
| `hermes.subagent.parent_turn_id` | hermes-specific | The parent turn that delegated |
| `hermes.subagent.child_id` | hermes-specific | The child's sub-agent ID |
| `hermes.subagent.status` | hermes-specific | Reported `child_status` (set on stop) |
| `hermes.subagent.duration_ms` | hermes-specific | Child wall-clock duration (set on stop) |
| `hermes.subagent.summary` | hermes-specific | The child's result summary (set on stop) |
| `hermes.subagent.swept` | hermes-specific | `true` when closed by `subagent_span_ttl_ms` instead of `subagent_stop` |

The child's `hermes.turn` carries `hermes.session.is_subagent=true` plus `hermes.subagent.parent_session_id` / `hermes.subagent.role` so you can filter child runs even when looking at a single span.

**Status:** failure-like `child_status` values (`error`, `failed`, `cancelled`, `timeout`, `stalled`) map the span to `ERROR`. `interrupted` (the user stopped the parent) and `unknown` (the parent process restarted, so nothing is known) stay `OK`, as does a missing status. A `subagent_stop` that arrives with no open span (a restart) records the metrics and opens nothing.

**Metrics:** `hermes.subagent.count{role, status}` and `hermes.subagent.duration{role}`.

See [Hooks reference](/reference/hooks#subagent_start) for the rejoin mechanism and the cross-process span-link fallback.

## Sessions

By default a Hermes session is not one span (with [`trace_scope: session`](#trace-scope) it is). Every turn is its own trace under its own `invoke_agent hermes.session` span, and the session is `session.id` / `gen_ai.conversation.id` on each span plus `hermes.turn.number` on the turn and its session span. `on_session_finalize` closes anything still open, records `hermes.session.turns` and `hermes.session.duration`, and drops the session's state; `on_session_reset` gives the replacing session's first turn a `hermes.session.previous_id` attribute, and its session span a span link to the old session's last turn. See [Limitations](/reference/limitations#a-session-is-a-group-of-traces-not-one-trace) for why.

### Trace scope {#trace-scope}

`trace_scope` (`HERMES_OTEL_TRACE_SCOPE`, #735) chooses what one trace is:

- **`turn`** (default): the shape above. Each turn is a trace whose root is its own session span, exported as soon as the turn ends.
- **`session`**: the session span opens with the session's first turn in this process and stays open; every later turn of the session nests under it, so the whole session is one trace. The span sums the turns' usage and cost, counts them in `hermes.session.turn_count`, is `ERROR` if any turn failed, and ends with `hermes.session.end_reason`: `finalize` or `reset` when Hermes ends the session (`on_session_finalize`, `on_session_reset`), `process_exit` at shutdown, or `idle_timeout` after `session_idle_timeout_ms` (default 30 minutes) without a turn; the next turn then opens a new session span, and a new trace. The orphan sweep (`root_span_ttl_ms`) still closes a turn that never ended, and leaves the session span to the idle timeout. A gateway serving several sessions keeps one open session span per session. A session resumed in a new process (`--resume`, a gateway restart) starts a new trace there, as no span survives the process. Delegated sub-agents are unchanged: a child's session span belongs to its delegation.

Backends export a span only when it ends, so with `session` a session's root, and its totals, appear only once the session ends: the turns are visible as they finish, under a parent the backend has not yet received. Pick `session` to read a conversation as one trace; keep `turn` for live dashboards and per-turn filtering.

## Why this shape?

The tree mirrors the agent's execution structure:

- **One trace per turn** so you can filter "one user question worth of work" in the backend UI.
- **The names and kinds of NeMo Relay's tree** so a backend view, a query or an evaluation built for Relay's Hermes spans reads the plugin's as well.
- **A logical call as the parent of its `chat` spans** because one model step is one coherent thing even when it takes several HTTP calls (retries, fallbacks).
- **`execute_tool` beside the logical calls, under the turn** because Hermes runs the tools *between* model steps: the step that asked for them has already ended, and the next one starts once their results are in.

See [Attribute conventions](/architecture/attributes) for the dual-convention mapping side-by-side.
