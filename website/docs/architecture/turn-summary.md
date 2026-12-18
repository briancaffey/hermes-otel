---
sidebar_position: 3
title: "Turn summary"
description: "Rolled-up turn-level attributes on the hermes.turn span so dashboards don't need to JOIN across children."
---

# Turn summary

At `on_session_end` the plugin adds a summary of the turn to the `hermes.turn` span. With it, a question about a turn is a filter on one span, not a join across its children.

| Attribute | Type | Meaning |
|---|---|---|
| `hermes.turn.tool_count` | int | Distinct tool names called |
| `hermes.turn.tools` | string | Distinct tool names, sorted, comma-separated |
| `hermes.turn.tool_targets` | string | Distinct file paths and URLs, `\|`-separated, in first-seen order |
| `hermes.turn.tool_commands` | string | Distinct shell commands, `\|`-separated, in first-seen order |
| `hermes.turn.tool_outcomes` | string | Distinct tool outcomes, sorted, comma-separated |
| `hermes.turn.skill_count` | int | Distinct skills inferred |
| `hermes.turn.skills` | string | Distinct skill names, sorted, comma-separated |
| `hermes.turn.api_call_count` | int | Main-loop `pre_api_request` calls in the turn; auxiliary calls are in `hermes.turn.auxiliary.*` |
| `hermes.turn.final_status` | string | How the turn ended (below) |

- An empty value is left out: a turn with no tool calls has no `hermes.turn.tool_count`.
- Each string is capped at 500 characters and ends with `...` when cut. Long target and command lists lose their last entries; each `execute_tool` span still has its own.
- Values are distinct by exact string match (no case folding).

Examples:

| Question | Filter on `hermes.turn` |
|---|---|
| Which turns touched `credentials.json`? | `hermes.turn.tool_targets CONTAINS "credentials.json"` |
| Which turns ran `rm`? | `hermes.turn.tool_commands CONTAINS "rm"` |
| Which turns failed? | `hermes.turn.final_status = "failed"` or `hermes.turn.tool_outcomes CONTAINS "error"` |

## `final_status`

| Value | Meaning | Span status |
|---|---|---|
| `completed` | The turn ended normally (`on_session_end`) | `OK` |
| `interrupted` | The user stopped the turn (Ctrl-C, `/stop`, …) | `OK` |
| `incomplete` | The turn ended without a final answer | `ERROR` |
| `failed` | Hermes reported a failure, or every API attempt failed (below) | `ERROR`, with `error.type` |
| `timed_out` | The [orphan sweep](/architecture/orphan-sweep) closed the turn | `OK` |
| `finalized` / `reset` | `on_session_finalize` / `on_session_reset` closed a turn that was still open | `OK` |

Error-rate widgets read the span status, so interrupts and sweeps do not count as errors.

**A turn whose API attempts all fail.** When the provider cannot be reached, Hermes fires `api_request_error` for each attempt but no `post_llm_call` or `on_session_end`. The turn is closed by whichever comes first: `on_session_finalize` (CLI exit), the orphan sweep, or the session's next turn in a gateway. It closes the turn and its session span with `ERROR`, `final_status=failed`, `hermes.session.failed=true` and the last attempt's `error.type`. The next turn starts its own trace.
