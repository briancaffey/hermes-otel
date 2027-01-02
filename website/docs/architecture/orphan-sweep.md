---
sidebar_position: 5
title: "Orphan-span sweep"
description: "How the plugin cleans up stale sessions when on_session_end never fires — e.g. after a host crash mid-turn."
---

# Orphan-span sweep

If a turn's end hook never fires, its spans would stay open in memory and the backend would show a trace that never ends. The orphan sweep closes such turns. It matters most in a long-running process such as a gateway.

## How it works

The sweep runs at the start of these hooks: `on_session_start`, `pre_llm_call`, `pre_api_request`, `api_request_error`, `pre_tool_call`, `pre_approval_request`, `subagent_start` and `pre_auxiliary_call`. It closes every turn that has been **idle** for `root_span_ttl_ms` (default 10 minutes). Idle means no span of the session started or ended. A turn that runs for an hour and keeps making calls is never swept. While a sub-agent runs, the child's activity counts for the parent's turn.

A swept turn:

1. has its open children ended first ([below](#children-the-turn-left-open));
2. gets `hermes.turn.final_status = "timed_out"`, `hermes.turn.exit_reason = "swept_idle"` and status `OK`;
3. ends and is exported.

Exceptions:

- A turn the gateway stopped (`agent_loop_stopped`) closes as `interrupted`.
- A turn whose last API attempt failed closes as `failed`, status `ERROR`, with the attempt's `error.type`.
- Sub-agent session spans are not part of the turn. They have their own TTL, `subagent_span_ttl_ms` (default 24 hours), counted from the child's last activity. A child whose `subagent_stop` never arrives is then ended with `hermes.subagent.swept=true` and status `OK`.

Closing a session also frees everything the plugin kept for it, so a crashed turn does not hold memory for the life of a gateway.

## Configuration

```yaml
# ~/.hermes/hermes_otel.yaml
root_span_ttl_ms: 600000   # 10 minutes (default)
```

Or `HERMES_OTEL_ROOT_SPAN_TTL_MS=300000`.

Set the TTL longer than the longest single step of a turn, not the longest turn. A step that fires no hook for the whole TTL can still be swept: a shell command or a provider request that runs longer than 10 minutes. Raise the TTL if your agents run such steps.

## Spans that arrive after a sweep

The sweep cannot tell an abandoned turn from a turn that is quiet inside one long step. An open child span does not count as activity, because a turn with a lost end hook often leaves one open.

So a quiet turn can be swept when another session fires a hook after the TTL. If the turn then continues, the next request, tool call, approval or delegation for it opens a new session span and turn:

| Attribute | Value |
|---|---|
| `hermes.turn.resumed_after_sweep` | `true` on the new `hermes.turn` |
| `hermes.session.synthesized` | `true` |

The rest of the turn nests under it, in a second trace with the same session id. The first trace keeps its `timed_out` turn. The step that was open at the sweep was ended by it (`hermes.span.ended_by=sweep`, `hermes.span.sweep_reason=ttl`), so its duration stops at the sweep.

## Children the turn left open {#children-the-turn-left-open}

A child span can miss its own end hook: a tool whose `post_tool_call` never fires, a `chat` span cut by a stream abort, an approval that timed out. Every path that closes a turn first ends its open children, so the turn still contains them. They end with status `OK` and:

| Attribute | Value |
|---|---|
| `hermes.span.ended_by` | `sweep` |
| `hermes.span.sweep_reason` | `turn_end` (open at `on_session_end`) · `session_end` (open at finalize or reset) · `turn_failed` (every API attempt failed and the next turn closed it) · `ttl` (the orphan sweep) · `shutdown` (process exit) · `turn_not_started` (an image was described for a message whose turn never began) |

Each one adds one to `hermes.span.swept.count{span_kind, reason}`, so a dashboard can alert when turns leave work behind. `span_kind` is the tool's name for an `execute_tool` span, `api` for `chat`, `llm` for `hermes.logical_llm_call`, `aux` for an auxiliary call's spans, and `approval`, `skill`, … for the rest.

## A retry Hermes did not report

Hermes usually reports a failed attempt with `api_request_error` before it retries. Some retries do not: a prompt re-sent after Unicode cleanup, a request re-sent without images or fast mode, a truncated tool call asked for again. `pre_api_request` then fires again for the same request. The plugin ends the open attempt at that moment, and the retry becomes its sibling:

| Attribute | Value |
|---|---|
| `hermes.span.ended_by` | `superseded` |

This span has no `hermes.span.sweep_reason` and its status is `UNSET`, because Hermes did not say how the attempt ended. Its end time is the start of the retry. It is not counted in `hermes.span.swept.count`.

## Limits

- **Not a timer.** No background thread checks for expiry. The sweep runs only when a hook fires. In an idle process a stale turn stays open until the next hook.
- **Not crash recovery.** Open spans live in process memory. On a hard crash (SIGKILL, out of memory) exit handlers do not run, so the open turn and the spans still in the export queue are lost. A new process cannot close them.
- **Shutdown is separate.** On a normal exit (SIGTERM, `hermes gateway stop`) the exit handler ends every open span (`hermes.span.sweep_reason=shutdown`) and flushes the export queues.

## Checking it

A swept turn shows as a turn with `hermes.turn.final_status = "timed_out"`, ending at least `root_span_ttl_ms` after its last span, once another hook has fired. Its leftover children have `hermes.span.sweep_reason=ttl`. If a turn still shows as open, either no hook has fired since the TTL passed, or the TTL has not passed since the turn's last span started or ended. With `HERMES_OTEL_DEBUG=true` the debug log prints `swept <n> leftover span(s) of session=<id>: ttl`.
