---
sidebar_position: 6
title: "The observability skill"
description: "hermes_otel:observability, the bundled Hermes skill: a terminal query tool the agent runs from the chat to list turns, draw a trace as a span tree, total up tokens and cost, and read metrics and logs from the local store or any configured backend."
---

# The observability skill

The plugin registers one Hermes skill, `hermes_otel:observability`. It turns the agent itself into an observability client: from the chat, the agent can list its recent turns, draw one turn as the span tree this documentation uses everywhere, add up tokens and cost, find slow or failed tools, read metrics and logs, and run read-only SQL, against the local store or any configured backend that the dashboard can query.

Plugin skills are explicit-load only, so it never shows up in the `<available_skills>` catalog. Ask for it by name, or just ask the question:

```text
Load hermes_otel:observability and show me the tree of my last turn.
Why was my last turn slow?
What did this session cost?
How often was the deployer skill loaded this week?
```

Set `discovery_prompt: true` to add a one-line hint to every system prompt so the model reaches for the skill on its own when a question is about past behaviour (off by default; it changes what the model sees every turn).

## What the agent runs

The skill ships a script, `scripts/otel.py`, next to its `SKILL.md`. Hermes lists it under the skill's linked files and expands `${HERMES_SKILL_DIR}` in the skill text, so the skill hands the agent a command it can run with its terminal tool:

```bash
python3 ${HERMES_SKILL_DIR}/scripts/otel.py trace last
```

You can run the same script yourself; on a default install it is at `~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py`. It needs only Python 3 and the standard library to read the local store. Querying a backend with `--source` additionally needs `PyYAML` (to read the config file), which Hermes installs with the plugin as a declared dependency.

| Command | Shows |
|---|---|
| `status` | the Hermes home and profile the tool resolved, the local store's path and fill (spans, metric points, logs, oldest to newest), the config file in use, every configured backend and whether it can be queried from here |
| `traces` | recent turns, one row each: when, root, session, model, duration, tokens, cost, spans, status |
| `trace last` · `trace last-2` · `trace <id>` | one turn as the span tree: tree guides, duration, a waterfall bar, and a one-line summary per span kind. `<id>` is the id `traces` prints: the first characters of a trace id are enough when only one trace starts with them (at least 4); `span --trace` and `logs --trace` take the same |
| `span <span-id>` | every attribute of one span |
| `sessions` | one row per session: turns, spans, tool calls, errors, tokens, cost, first and last |
| `stats` | the window's totals: turns, sessions, errors, tokens, cost, one table per model and per tool, skills loaded, approvals, the slowest turns |
| `metrics [name]` | the instruments with data, or one instrument's totals per group and per time bucket |
| `logs` | captured log records and structured events (an `event_name` field marks an event, `⚡` in the text output), filterable by level, logger, text, trace and session, `--event <name>` for one kind and `--events-only` for all of them; `--follow` keeps printing new records from the local store (`--interval` seconds) |
| `sql "<select …>"` | read-only SQL against the local store |
| `mcp-config` | the [opentelemetry-mcp](/configuration/mcp-query-server) server config for a configured Jaeger or Tempo entry: the `mcp_servers:` block, the `hermes mcp add` command, Claude Code and Cursor snippets, which entries cannot be read and why; `--source` picks the entry, `--name` the server name, `--apply` runs `hermes mcp add` (refuses to overwrite without `--force`), `--json` for machines |

Common options: `--json` on every command; `--since 30m|2h|3d|1w|<ISO time>` and `--until` for the window; `--limit`; `--source <backend name or type>` to query a backend instead of the local store; `--db <file>` to point at a local store other than `$HERMES_HOME/hermes_otel_local.db`. `traces` filters with `--session`, `--status error`, `--model`, `--tool`, `--name`, `--text` and `--min-duration` (milliseconds); `stats` takes `--session`. While a turn is running, `trace last` is that turn (its root span arrives when it ends); `last-2` is the previous one. `trace` adds `--attrs` (every attribute under each span), `--io` (captured input and output under the turn, `chat` and `execute_tool` spans, clipped to `--io-chars`), `--width` and `--no-bars`.

## What a tree looks like

This is a real turn from the [parity harness](/development/parity)'s run of 2026-12-13 (the `skill-use` scenario: load a skill, then run two commands), drawn from that run's local store:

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

A span in `ERROR` status ends its line with `ERROR: <message>`. When the summary does not fit the width it continues on the next line under the span.

## Sources

**The local store** is the default. It is on by default (`local_store.enabled`), local, immediate, and holds every span the plugin produced whether or not a backend is configured, bounded by `local_store.max_rows` and `local_store.retention_hours`. It is the same file the [dashboard tab](/dashboard) reads.

**A configured backend** (`--source phoenix`, or the entry's `name:`) is queried through the same adapters the Desktop page uses, so the same backends and capabilities apply: Phoenix, Langfuse, SigNoz, Jaeger, Zipkin, GreptimeDB, ClickStack, the VictoriaMetrics family, Aspire, Gigapipe, Agenta, Tempo, LGTM, Uptrace and OpenObserve for traces; metrics and logs only where the [query adapter table](/reference/query-api#which-backends-can-the-views-query) says so. `sessions` is a local-store view; on a backend use `traces --session`. `status` reports each backend's capabilities.

## The SQL escape hatch

The local store is one table, `events`. `kind` is `span`, `metric` or `log`; `data` holds the full record as JSON with attributes under `$.attributes`; the columns `ts`, `trace_id`, `span_id`, `parent_span_id`, `session_id`, `name`, `status`, `start_ns`, `end_ns`, `duration_ms`, `level`, `logger` and `value` are copied out of it for fast filtering (the common ones are indexed together with `kind`). The file is opened read-only and only `SELECT`, `WITH`, `EXPLAIN` and `PRAGMA` statements are accepted.

```bash
otel.py sql "select name, json_extract(data, '\$.attributes.\"hermes.tool.outcome\"') as outcome, count(*) \
             from events where kind='span' and name like 'execute_tool %' group by 1, 2"
```

## How the skill guides the agent

Besides the commands, the skill text carries the method: run `status` first to learn the window; state the retention window, the number of turns and the exact filter with every count; inspect one trace before aggregating; treat a `hermes.skill <name>` span as proof of a load, not of a decision; never dump full prompts across many spans (`--io` and `span` are for one turn at a time); expect backends to lag and Prometheus-style metrics to go stale after the process exits; remember that `logs` is empty unless `logs.capture` or `logs.events.enabled` is on.

## Limits

- The script reads what the plugin recorded. With `content_capture: off`, `--io` and `span` show no prompts or tool output; with `preview`, clipped ones.
- The local store is bounded. For history beyond its window, query a backend.
- Backend queries go through adapters, so a backend type without one (Parseable, Honeycomb, Elastic, OpenLIT, MLflow, Opik, Laminar, LangWatch, Latitude, W&B Weave, LangSmith, generic `otlp`) is listed by `status` as not queryable from here. Its own UI is the way in.
