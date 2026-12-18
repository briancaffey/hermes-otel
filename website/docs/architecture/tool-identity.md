---
sidebar_position: 4
title: "Tool identity & outcome"
description: "How the plugin infers hermes.tool.target, hermes.tool.command, hermes.tool.outcome, and hermes.skill.name from raw tool args."
---

# Tool identity & outcome

Every `execute_tool` span carries the raw arguments and result. The plugin also extracts a few plain attributes, so you can filter on what a tool did without parsing JSON. Each is set only when the input has it.

| Attribute | Taken from | Example |
|---|---|---|
| `hermes.tool.target` | The first non-empty argument of `path`, `file_path`, `target`, `url`, `uri` | `/home/user/config.yaml` |
| `hermes.tool.command` | The first non-empty argument of `command`, `cmd` | `ls -la ~/Downloads` |
| `hermes.tool.outcome` | The tool's status and result (below) | `completed` · `error` · `timeout` · `blocked` · `cancelled` |
| `hermes.skill.name` | The `skill_view` argument, or the skill directory of a file the tool read | `git-workflow` |

Examples: filter `hermes.tool.target CONTAINS ".hermes/.env"` for tools that touched that file; group by `hermes.tool.target` where `tool.name = "edit_file"` for edited files.

## `hermes.tool.outcome`

| Outcome | Meaning | Span status |
|---|---|---|
| `completed` | The tool returned without error | `OK` |
| `error` | The tool raised, or its result had a non-empty `error` or `"status": "error"` | `ERROR` |
| `timeout` | The tool ran past its timeout | `OK` |
| `blocked` | A policy denied the tool (for example command approval) | `OK` |
| `cancelled` | Hermes reported the call cancelled | `OK` |
| any other value | A custom `status` from the tool's result | `OK` |

Timeouts and blocks are expected conditions, so they do not raise error rates. To alert on them, filter on `hermes.tool.outcome` directly.

The outcome is decided in this order:

1. The `status` Hermes passes to `post_tool_call`. `timeout` / `timed_out`, `blocked` and `cancelled` / `canceled` win. `error` / `failed` gives `error`, unless the result names `blocked`, `timeout` or `cancelled` (Hermes's terminal tool reports a governance block as `{"error": "BLOCKED: …", "status": "blocked"}`, which stays `blocked`).
2. With a success status, or none, the result decides: its `status` field (lower-cased, kept as is, so `partial` survives), then a non-empty `error`, then a true `timeout` or `blocked` flag. Otherwise `completed`.

## `hermes.skill.name`

`hermes.skill.source` says how the skill was found:

- **`skill_view`**: the `skill_view` tool's `name` argument. A plugin prefix (`plugin:git-workflow`) is removed.
- **`path_match`**: a path argument under a `/skills/` directory.
  - `…/skills/git-workflow/SKILL.md` gives `git-workflow` (also inside a category directory).
  - A file inside a skill (`…/skills/git-workflow/reference.md`) gives the nearest parent directory that holds a `SKILL.md` on disk. Without one, nothing is reported.
  - Paths under `optional-skills/*/references/` never match.

Each detection adds one to `hermes.skill.inferred{skill_name, source}` and, unless `skill_spans: false`, opens a [`hermes.skill` span](/architecture/span-hierarchy#skill).

All four attributes are also rolled up on `hermes.turn` in the [turn summary](/architecture/turn-summary). Filtering the turn (`hermes.turn.tool_targets`) reads one span per turn instead of every tool span.
