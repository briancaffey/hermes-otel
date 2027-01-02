---
sidebar_position: 6
title: "Hooks reference"
description: "The Hermes lifecycle hooks this plugin subscribes to, and what each one records."
---

# Hooks reference

A hook is a point in Hermes's agent loop where a plugin can run a callback. hermes-otel declares 35 hooks in `plugin.yaml` (`provides_hooks`). Each one becomes a span, an attribute, a metric point or an event. The table that maps each hook to its callback is `HOOKS` in `hermes_otel/hooks/__init__.py`.

- If the running Hermes lacks a hook, the plugin skips it and registers fewer. The startup line `Registered N hooks` gives the count.
- `on_stream_delta` is registered only when `logs.events.stream_chunks` is on.
- Every callback returns `None`. The plugin only observes; it never changes or blocks Hermes.

The span names and the tree they form are on [Span hierarchy](/architecture/span-hierarchy). Attribute meanings are on [Span attributes](/reference/span-attributes).

## Tool, LLM and API-request hooks

### `pre_tool_call`

Before Hermes runs a tool.

- **Span:** opens `execute_tool <name>` under `hermes.turn`. First ends the open `hermes.logical_llm_call` when none of its requests is in flight.
- **Attributes:** `tool.name`, `gen_ai.tool.name`, `gen_ai.tool.call.id`, `input.value` and `gen_ai.tool.call.arguments` (the arguments JSON), `hermes.tool.target`, `hermes.tool.command`; `hermes.skill.name` and `hermes.skill.source` when the call loads a skill.
- **Metrics:** `hermes.skill.inferred`.

### `post_tool_call`

When the tool returns, fails, times out, is blocked or is cancelled.

- **Span:** closes `execute_tool`. Status is `ERROR` only when the outcome is `error`.
- **Attributes:** `output.value`, `hermes.tool.outcome`, `hermes.tool.result.chars`. An explicit `blocked`, `timeout` or `cancelled` status wins over a generic error, so governance blocks are not counted as errors.
- **Skills:** a successful skill load opens `hermes.skill <name>` under the turn and adds the skill to `hermes.turn.skills`.
- **Commits:** a terminal `git commit` that exited 0 sets `hermes.tool.git_commit: true`, counts `hermes.commit.count` and emits the `commit` event with the first line of the message.
- **Metrics:** `gen_ai.execute_tool.duration`.

### `pre_llm_call`

Once per turn, before the first model step.

- **Span:** none of its own. On a later turn of a session (Hermes fires `on_session_start` only for the first), it opens the session span and `hermes.turn`.
- **Attributes on the turn:** `llm.model_name`, `llm.provider`, `gen_ai.request.model`, the latest user message as `input.value` and `gen_ai.input.messages`. With `capture_conversation_history: true`, the whole conversation as JSON, plus `hermes.conversation.message_count`.
- **Also:** sets `hermes.turn.number` and emits `hermes.turn.start`.

### `post_llm_call`

Once per turn, after the final response.

- **Attributes on the turn:** `output.value` and `gen_ai.output.messages`, and the provider and response model.
- **Metrics:** `hermes.message.count`.

### `pre_api_request`

Before each HTTP request to the provider. A retry or fallback keeps the step's `api_request_id`.

- **Span:** opens `chat <model>` (kind `CLIENT`) under the step's `hermes.logical_llm_call`. A known `api_request_id` joins the open logical call. A new one ends it and opens the next logical call, with `hermes.call_role=primary`.
- **Attributes:** model and provider, `llm.api_mode`, `hermes.query_source`, `hermes.call_role`, request sizes, each request parameter Hermes passes (`gen_ai.request.temperature`, `gen_ai.request.stream`, …). With `content_capture: full`, the full request.
- **Fork turns:** Hermes's background memory and skill review runs as a fork. It shares the session id and fires no turn hooks. This hook then opens a session span and a `hermes.turn` tagged `hermes.turn.fork`, so the fork is its own trace and its usage stays off the next user turn.

### `post_api_request`

When the response is parsed.

- **Span:** closes `chat`. The logical call stays open until the next step, a tool call or the turn's end.
- **Attributes:** token counts (`gen_ai.usage.*`, `llm.token_count.*`), finish reasons, `llm.response.duration_ms`, time to first chunk for a streamed call (`hermes.api.ttfc_ms`, `gen_ai.response.time_to_first_chunk`), `hermes.cost.usage` and `hermes.cost.status`.
- **Metrics:** `hermes.token.usage`, `hermes.prompt_cache.tokens`, `hermes.prompt_cache.observations`, `hermes.cost.usage`, `hermes.model.usage`, `hermes.api.time_to_first_chunk`, `gen_ai.client.operation.time_to_first_chunk`, `gen_ai.client.token.usage`, `gen_ai.client.operation.duration`.

### `api_request_error`

When a provider request fails (rate limit, timeout, 5xx, network).

- **Span:** closes the in-flight `chat` span as `ERROR` with an `exception` event. With no span in flight, it creates a short `chat` span so the failure is still visible. When the retries give up, the logical call ends `ERROR` too.
- **Attributes:** `error.type`, `http.response.status_code`, `gen_ai.response.status_code`, `hermes.retry.count`, `hermes.max_retries`, `hermes.retryable`, `llm.response.duration_ms`.
- **Turn:** Hermes fires no `on_session_end` when every attempt fails. Whatever closes the turn next ends it `ERROR` with `hermes.turn.final_status=failed`.
- **Metrics:** `hermes.api.error.count`, `hermes.retry.count` (retryable failures only), `gen_ai.client.operation.duration` with `error.type`.

Only API failures are `ERROR`. Tool timeouts and blocks stay `OK`.

### `pre_auxiliary_call` / `post_auxiliary_call`

Once per provider attempt of an auxiliary call: calls Hermes makes for the agent, such as titles, compression, Mixture-of-Agents, vision, approval classification, the kanban decomposer and the `/goal` judge. The main-loop request hooks never see these calls.

- **Span:** a `hermes.logical_llm_call` with `hermes.call_role=auxiliary:<task>` under the owning turn, and the attempt's `chat <model>` under it. With no turn open, it gets its own session span. A `vision` call made for a message before its turn starts opens that turn and has `hermes.span.before_turn=true` ([Images](/architecture/span-hierarchy#images)). An attempt that starts after its turn ended (title generation can) gets its own session span with `hermes.span.after_turn=true` and a link to the ended trace.
- **Attributes:** `hermes.query_source=auxiliary`, `hermes.auxiliary.task`, then the same model, token, cost and duration attributes as a main-loop `chat` span. A failure is `ERROR` with `error.type`. A streamed attempt has no usage.
- **Turn roll-up:** `hermes.turn.auxiliary.*` on the turn, beside the turn totals, never inside them. The main loop's `moa` call already carries the facade's usage, so adding the attempts would count it twice.
- **Metrics:** `hermes.auxiliary.count`, and token, cost and model usage with `query_source=auxiliary`.
- **Event:** `hermes.auxiliary.call`.

## Session, sub-agent and approval hooks

### `on_session_start`

When Hermes starts a session in this process: the first turn of a CLI run, a new gateway conversation, a cron run.

- **Span:** opens `invoke_agent hermes.session` (the trace root) and `hermes.turn` under it. A cron turn carries `hermes.span_kind=cron`. A delegated child nests under its sub-agent span. `HERMES_OTEL_TRACEPARENT` can give the root a parent. With `trace_scope: session`, later turns nest under the open session span.
- **Attributes:** `hermes.session.kind`, `hermes.session_id`, `session.id`, `hermes.execution_surface`, `gen_ai.operation.name=invoke_agent`, `gen_ai.agent.name`; `user.id` with `capture_sender_id`. See [Span attributes](/reference/span-attributes#agent--cron-turn-root).
- **Metrics:** `hermes.session.count`.
- When it does not fire (a resumed `hermes -r`, a later turn), `pre_llm_call` opens the same spans.

### `on_session_end`

When the turn is complete, interrupted or timed out. It fires once per **turn**, not once per session.

- **Span:** ends the open logical call, then `hermes.turn`, then the session span. With `trace_scope: session`, the session span stays open.
- **Attributes:** the [turn summary](/architecture/turn-summary).
- **Metrics:** `hermes.active_time.total`, `gen_ai.agent.token.usage`.
- **Flush:** with `force_flush_on_session_end: true` (default), flushes every destination on a background thread. The turn waits up to `force_flush_wait_ms`.

### `on_session_finalize`

Once, at the session's real end: CLI exit, `/new`, `/reset`, gateway expiry, a TUI session closing.

- **Span:** with `trace_scope: session`, ends the session span (`hermes.session.end_reason=finalize`). A turn still open is closed as `finalized`, or `failed` if its last API attempt failed.
- **Metrics:** `hermes.session.turns`, `hermes.session.duration`. Nothing for a session this process never saw a turn of.
- **Log:** one `INFO` line, `session <id> finalized (<reason>): N turn(s) over Ns`.
- **Also:** drops all per-session state, so a returning session id starts at turn 1. Flushes every destination.

### `on_session_reset`

When a new session replaces an old one (`/new`, `/reset`).

- The old session, if still known, is finalized as above.
- The new session's first turn gets `hermes.session.previous_id`, and its session span gets a link (`hermes.link=previous_session`) to the old session's last turn.

### `post_compaction`

After Hermes commits a compaction.

- In-place compaction (the Hermes default) keeps the session id. The plugin records only the `compaction` event (with `logs.events` on).
- With `compression.in_place: false`, the session id changes in the middle of a turn. The plugin moves the open turn, its spans and its state to the new id, so the turn still closes as `completed`. The turn gets `hermes.session.rotated=true`, `hermes.session.rotated_from`, `hermes.session.rotation_count` and the `hermes.compaction.*` attributes. Spans that ended earlier keep their old id.
- Auxiliary calls that still name the old id are counted on the rotated turn.

### `subagent_start`

When a parent delegates work (`delegate_task`). Runs in the parent's process.

- **Span:** opens the child's `invoke_agent hermes.session` under the parent's `hermes.turn` (`hermes.execution_surface=subagent`), a sibling of `execute_tool delegate_task`.
- **Attributes:** `gen_ai.operation.name=invoke_agent`, `gen_ai.agent.name`, `hermes.subagent.role`, `hermes.subagent.child_session_id`, `hermes.subagent.parent_session_id`, `hermes.subagent.parent_turn_id`, `hermes.subagent.child_id`, `hermes.subagent.goal`, `input.value`.
- The child's turn finds this span and nests under it, so the whole run is one trace. Across processes the child would get a span link instead; see [Limitations](/reference/limitations).

### `subagent_stop`

When the child returns or fails.

- **Span:** closes the sub-agent session span, with the subtree's usage and cost (`hermes.subagent.usage.*`, `hermes.subagent.cost.*`).
- **Attributes:** `hermes.subagent.status`, `hermes.subagent.duration_ms`, `hermes.subagent.summary`, `output.value`.
- **Status:** `ERROR` for `error`, `failed`, `cancelled` and `timeout`; `OK` otherwise.
- **Metrics:** `hermes.subagent.count`, `hermes.subagent.run.duration`.

### `pre_approval_request`

When a tool trips a dangerous-command rule and waits for a person.

- **Span:** opens `hermes.approval {pattern_key}` under the turn.
- **Attributes:** `hermes.approval.pattern_key`, `hermes.approval.surface`, `hermes.approval.command`, `hermes.approval.description` (previews), `gen_ai.tool.call.id`.
- The plugin cannot veto or answer an approval.

### `post_approval_response`

When the person answers, or the prompt times out.

- **Span:** closes `hermes.approval`. Always `OK`: a denial is a decision, not an error.
- **Attributes:** `hermes.approval.choice` (`once` · `session` · `always` · `deny` · `timeout`), `hermes.approval.granted`, `hermes.approval.timed_out`, `hermes.approval.duration_ms`.
- **Metrics:** `hermes.approval.count`, `hermes.approval.wait.duration`.

### `mcp_request_headers` (pending upstream)

No Hermes release has this hook, so it is not one of the 35. The plugin registers it only when the running Hermes lists it. See [MCP trace propagation](/configuration/mcp-trace-propagation).

## Observers on transform hooks

A `transform_*` hook lets a plugin replace content. hermes-otel only observes two of them: it returns `None` and records sizes. It sees Hermes's original value, not another plugin's replacement.

### `transform_terminal_output`

Inside the terminal tool, before Hermes applies its output limit and redaction.

- **Attributes on `execute_tool terminal`:** `hermes.terminal.output.chars`, `hermes.terminal.returncode`, `hermes.terminal.env_type`.
- On `post_tool_call`, `hermes.terminal.output.truncated` and `hermes.terminal.output.dropped_chars` say whether Hermes cut the output.

### `transform_llm_output`

With the final response text.

- **Attribute on `hermes.turn`:** `hermes.llm.output.chars`.
- **Fork turns:** ends the fork's turn (`hermes.turn.exit_reason=fork_final_reply`). Hermes fires this hook only for an accepted, non-empty reply.

## Kanban board transitions

A dispatcher (in the gateway, or `hermes kanban dispatch`) claims a card and spawns a worker, a `hermes -p <assignee> chat` process. Six hooks fire across these two processes. Each becomes a short `kanban.*` span, a `hermes.kanban.transition` event and a point on `hermes.kanban.task.count`.

The two processes share one trace: the dispatcher passes the claim span to the worker through `TRACEPARENT`. `hermes.kanban.task_id` and `hermes.kanban.run_id` are on every span and on the worker's resource, so you can join them when a backend cannot. See [resource attributes](/reference/span-attributes#resource-on-every-span).

| Hook | Process | Span | Notes |
|---|---|---|---|
| `kanban_task_claimed` | dispatcher | `kanban.claim` (the run's root) | Sets `TRACEPARENT` for the worker. Attributes: `hermes.kanban.task_id`, `board`, `assignee`, `run_id`, `event=claimed` |
| `on_kanban_worker_spawned` | dispatcher | `kanban.spawn`, under the claim | Adds `hermes.kanban.worker_pid`. Clears `TRACEPARENT`. The workspace path is never recorded |
| `on_kanban_worker_exited` | dispatcher | `kanban.worker_exit`, under the claim | `hermes.kanban.exit_kind` (`clean_exit` · `rate_limited` · `nonzero_exit` · `signaled` · `unknown`), `exit_code`, `outcome`, `retry_status`. `ERROR` for `nonzero_exit` and `signaled` |
| `on_kanban_worker_stale_claim` | dispatcher | `kanban.stale_claim`, under the claim | A claim expired with no heartbeat. `worker_pid`, `heartbeat_stale`, `retry_status` |
| `kanban_task_completed` | worker | `kanban.complete`, under the turn | `outcome=completed`, `hermes.kanban.summary` (preview). The worker's `hermes.turn` gets the card's ids |
| `kanban_task_blocked` | worker | `kanban.block`, under the turn | `outcome=blocked`, `hermes.kanban.reason` (preview). Always `OK`; the event is `WARN` |

A one-shot `hermes kanban dispatch` forgets the claim when it exits, so an exit found by a later pass is its own root. Two outcomes fire no hook: a worker killed by its runtime cap, and the breaker's auto-block. Neither has a `kanban.*` span.

### `on_kanban_dispatch_tick` / `on_kanban_task_updated`

Board health, metrics only.

- `on_kanban_dispatch_tick`: once per dispatcher pass. Records `hermes.kanban.dispatch.count` and `hermes.kanban.dispatch.result` (one point per non-zero `DispatchResult` field). Counts only. No span, because an idle board ticks every minute.
- `on_kanban_task_updated`: a task edit outside claim, complete and block. Records `hermes.kanban.task.updated` per changed field name. Hermes never passes the values.

## Other observers

### `agent_loop_stopped`

When the gateway stops a running turn (`/stop`, or `/new` during a turn). The turn gets `hermes.turn.stop_reason`. Hermes usually still ends the turn with `on_session_end(interrupted=True)`. If not, the orphan sweep closes it as `interrupted` instead of `timed_out`.

### `pre_verify`

Once per turn when the agent edited code and is about to finish. The plugin counts calls in `hermes.turn.verify_nudges`. It never records `changed_paths` or `final_response`.

### `pre_command`, `on_human_input_*`, `on_skill_lifecycle`, `pre_transcription`

None of these reads the free text Hermes passes.

- `pre_command`: `hermes.command.count` with Hermes's command name. Never the arguments.
- `on_human_input_request` / `on_human_input_resolved`: a `clarify` wait or a password prompt becomes a `human_input.{kind}` span with the redacted prompt preview, the outcome and `hermes.human_input.wait_s`. An `approval` wait is only counted, because it has its own `hermes.approval` span. Every wait records `hermes.human_input.count`.
- `on_skill_lifecycle`: `hermes.skill.lifecycle.count`. Never the skill name.
- `pre_transcription`: `hermes.transcription.count`. Never the file path or prompt.

### Streaming hooks (`on_stream_delta`, `on_interim_message`)

Time to first chunk comes from `post_api_request`, which carries Hermes's own `started_at` and `first_chunk_at`.

`on_stream_delta` is registered only with `logs.events.stream_chunks: true`. Each delta becomes one `llm.chunk` event (INFO) with its index, kind and length, never the text. It is off by default, so Hermes queues nothing for the plugin. See [log events](/reference/log-events). `on_interim_message` is not used.

### Not subscribed

`transform_api_error_classification` fires before Hermes classifies the error, so there is no outcome to record. `transform_tool_result` carries the same result `post_tool_call` already records. `scripts/hook_audit/hook_audit.py` lists every skipped hook with its reason.

Hermes 1.1.0 offers these six as well. The plugin does not register them, so Hermes sends it nothing for them.

| Hook | When it fires | What it sends | Why it is skipped |
|---|---|---|---|
| `on_tool_start` | After a tool call is approved, right before the tool runs. | `tool_name`, `args` (final, after any plugin changed them), `task_id`, `session_id`, `conversation_id`, `tool_call_id`, `turn_id`, `api_request_id`, `middleware_trace` | `pre_tool_call` already opens the span and `post_tool_call` closes it. |
| `llm_http_response` | When the headers of a model response arrive. Once per HTTP response, including errors the provider SDK retries itself. | `status_code`, `get_header(name)` | It has no session or call id, so it cannot be matched to a span by id. It runs inline on the request, and headers can hold credentials. |
| `on_steer_drained` | When a running turn picks up text sent with `/steer`. | `session_id`, `turn_id`, `platform`, `text`, `stage` (`before_request` or `after_tools`) | The text is already in the messages of the next `pre_api_request`. |
| `on_session_prompt` | In the gateway, when a session opens a prompt for a person: an approval, a `clarify` question, a password, a secret or a password-manager prompt. | `session_id`, `kind`, `prompt_id`, `execution_generation`, `params` (the prompt, redacted by Hermes) | The approval and `on_human_input_*` hooks already record approvals, `clarify` questions and terminal password prompts. Secret and password-manager prompts are not recorded. |
| `on_session_prompt_settled` | When that prompt closes. | `session_id`, `kind`, `prompt_id`, `execution_generation`, `reason`. Never the answer. | It only closes `on_session_prompt`. |
| `pre_background_review` | Before an automatic memory or skill review sends its first request. | `model`, `provider`, `routed`, `parent_model`, `parent_provider`, `review_memory`, `session_id`, `platform` | It lets a plugin skip part of the review. There is no outcome to record yet. |

## Hook → span mapping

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

## Parallel tool calls

When a response asks for several tools, each gets its own `execute_tool` span. All are children of the turn and siblings of the logical call that asked for them. The callbacks are in `hermes_otel/hooks/`; the parent stack is in `hermes_otel/span_tracker.py`.
