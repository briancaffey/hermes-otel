---
sidebar_position: 4
title: "The observability skill"
description: "hermes_otel:observability, the bundled Hermes skill: a terminal query tool the agent runs from the chat to list turns, draw a trace as a span tree, total up tokens and cost, and read metrics and logs from the local store or any configured backend."
---

# The observability skill

The plugin registers one Hermes skill, `hermes_otel:observability`. With it, the agent can answer questions about its own past turns from the chat. It lists recent turns, draws a turn as a span tree, adds up tokens and cost, finds slow or failed tools, reads metrics and logs, and runs read-only SQL. It reads the local store or any configured backend that has a query adapter.

Plugin skills load only on request, so the skill is not in the `<available_skills>` catalog. Ask for it by name, or ask the question:

```text
Load hermes_otel:observability and show me the tree of my last turn.
Why was my last turn slow?
What did this session cost?
How often was the deployer skill loaded this week?
```

`discovery_prompt: true` adds a one-line hint to every system prompt, so the model uses the skill on its own for questions about past behaviour. It is off by default, because it changes what the model sees every turn.

## What the agent runs

The skill ships a script, `scripts/otel.py`, next to its `SKILL.md`. Hermes expands `${HERMES_SKILL_DIR}` in the skill text, so the agent gets a command it can run with its terminal tool:

```bash
python3 ${HERMES_SKILL_DIR}/scripts/otel.py trace last
```

You can run the script yourself. On a default install it is at `~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py`. Reading the local store needs only Python 3. Querying a backend with `--source` also needs `PyYAML`, which Hermes installs with the plugin.

| Command | Shows |
|---|---|
| `status` | the Hermes home and profile, the local store's path and fill, the config file, every backend and whether it can be queried |
| `traces` | recent turns, one row each: when, root, session, model, duration, tokens, cost, spans, status |
| `trace last` · `trace last-2` · `trace <id>` | one turn as a span tree with durations, a waterfall bar and a summary per span. A unique prefix of the trace id (4 or more characters) is enough |
| `span <span-id>` | every attribute of one span |
| `sessions` | one row per session: turns, spans, tool calls, errors, tokens, cost, first and last |
| `stats` | the window's totals: turns, sessions, errors, tokens, cost, one table per model and per tool, skills loaded, approvals, the slowest turns |
| `metrics [name]` | the instruments with data, or one instrument's totals per group and per time bucket |
| `logs` | log records and structured events (`⚡` marks an event). Filters: level, logger, text, trace, session, `--event <name>`, `--events-only`. `--follow` prints new records from the local store |
| `sql "<select …>"` | read-only SQL against the local store |
| `mcp-config` | the [opentelemetry-mcp](/configuration/mcp-query-server) config for a Jaeger or Tempo entry: the `mcp_servers:` block, the `hermes mcp add` command, Claude Code and Cursor snippets. `--apply` runs `hermes mcp add` (`--force` to overwrite) |
| `old-store` | find a store file left by hermes-otel 1.x (`hermes_otel_live.db`), which 2.0 no longer reads or trims; `--delete` removes it, `--path <file>` checks a custom location |

Common options:

- `--json` on every command.
- `--since 30m|2h|3d|1w|<ISO time>` and `--until` set the window. `--limit` caps the rows.
- `--source <backend name or type>` queries a backend instead of the local store.
- `--db <file>` reads a local store other than `$HERMES_HOME/hermes_otel_local.db`.
- `traces` filters: `--session`, `--status error`, `--model`, `--tool`, `--name`, `--text`, `--min-duration` (milliseconds). `stats` takes `--session`.
- `trace` adds `--attrs` (every attribute), `--io` (captured input and output, clipped to `--io-chars`), `--width` and `--no-bars`.

While a turn is running, `trace last` is that turn; its root span arrives when it ends. `last-2` is the previous turn.

## What a tree looks like

A real turn from the [parity harness](/development/parity) (the `skill-use` scenario: load a skill, then run two commands):

```text
$ python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py trace d5ba5e2ade5a
trace d5ba5e2ade5a1593732337450ea61f82 · source local · 2026-12-14 01:35:26 UTC · session local-cb214ab0b219ebe03bc4c3845047db0efddaea08af17033ff5cbc35ac102d86d · model nvidia/nemotron-3.5-lightning-30b-a3b

invoke_agent hermes.session                              4.33 s  ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇
    ↳ turn 1 · 25,626 tok · cli
└── hermes.turn                                          4.33 s  ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇
        ↳ turn 1 · 2 tools · 3 api calls · completed · cli
    ├── hermes.logical_llm_call                          868 ms  ▇▇▇               nvidia
    │   └── chat nvidia/nemotron-3.5-lightning-30b-…     824 ms  ▇▇▇
                ↳ 8,115 → 90 tok · 61 reasoning · 6,336 cached · tool_calls · 1 tool calls
    ├── execute_tool skill_view                          105 ms     ▇              completed
    ├── hermes.skill cmp-inventory-report                3.30 s     ▇▇▇▇▇▇▇▇▇▇▇▇
            ↳ skill_view · completed
    ├── hermes.logical_llm_call                          1.38 s     ▇▇▇▇▇          nvidia
    │   └── chat nvidia/nemotron-3.5-lightning-30b-…     1.34 s     ▇▇▇▇▇
                ↳ 8,488 → 171 tok · 69 reasoning · 6,336 cached · tool_calls · 2 tool calls
    ├── execute_tool terminal                            1.18 s           ▇▇▇▇
            ↳ completed · wc -l < orders.csv
    ├── execute_tool terminal                             89 ms               ▇
            ↳ completed · head -1 orders.csv
    └── hermes.logical_llm_call                          561 ms               ▇▇   nvidia
        └── chat nvidia/nemotron-3.5-lightning-30b-…     529 ms               ▇▇
                ↳ 8,719 → 43 tok · 33 reasoning · 8,448 cached · stop
── 12 spans · 4.33 s · 25,626 tokens
```

The summary column depends on the span kind:

| Span | Summary |
|---|---|
| `invoke_agent hermes.session`, `hermes.turn` | turn number, tool and API-call counts, the turn's tokens and cost (counted once, on the root), final status, platform |
| `hermes.logical_llm_call` | provider, message count |
| `chat <model>` | input → output tokens, reasoning and cached tokens, cost, finish reason, tool calls, retries |
| `execute_tool <tool>` | outcome, the command or target, what blocked it |
| `hermes.approval <pattern>` | the choice and who decided, timeouts |
| a sub-agent's `invoke_agent hermes.session` | role, status, the goal |
| `hermes.skill <name>` | how it was loaded |

A span in `ERROR` status ends its line with `ERROR: <message>`. A summary that does not fit continues on the next line.

## Sources

**The [local store](/configuration/local-store)** is the default source. It is on by default and holds every span the plugin produced, with or without a backend, up to `local_store.max_rows` and `local_store.retention_hours`. Hermes Desktop reads the same file.

**A configured backend** (`--source phoenix`, or the entry's `name:`) is read through the same adapters as Hermes Desktop. The [query adapter table](/reference/query-api#which-backends-can-the-views-query) lists which backends serve traces, metrics and logs. A backend entry must be readable in its [mode](/configuration/read-write-modes). `status` shows what each backend can serve.

## The SQL escape hatch

The local store is one table, `events`:

- `kind` is `span`, `metric` or `log`.
- `data` holds the full record as JSON, with attributes under `$.attributes`.
- `ts`, `trace_id`, `span_id`, `parent_span_id`, `session_id`, `name`, `status`, `start_ns`, `end_ns`, `duration_ms`, `level`, `logger` and `value` are copied out of `data` for fast filtering.

The file is opened read-only. Only `SELECT`, `WITH`, `EXPLAIN` and `PRAGMA` statements run.

```bash
otel.py sql "select name, json_extract(data, '\$.attributes.\"hermes.tool.outcome\"') as outcome, count(*) \
             from events where kind='span' and name like 'execute_tool %' group by 1, 2"
```

## How the skill guides the agent

The skill text also tells the agent how to work:

- Run `status` first to learn the window.
- Give the window, the number of turns and the exact filter with every count.
- Inspect one trace before aggregating.
- A `hermes.skill <name>` span proves a load, not a decision.
- Do not dump full prompts across many spans.
- Backends lag. Prometheus-style metrics go stale after the process exits.
- `logs` is empty unless `logs.capture` or `logs.events.enabled` is on.

## Limits

- The script shows only what the plugin recorded. With `content_capture: off`, `--io` and `span` show no prompts or tool output. With `preview`, they show clipped text.
- The local store is bounded. For older history, query a backend.
- A backend type without a query adapter is listed by `status` as not queryable. Use its own UI.
