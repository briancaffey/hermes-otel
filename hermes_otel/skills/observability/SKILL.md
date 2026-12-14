---
name: observability
description: >-
  See what THIS Hermes agent did, from the terminal: list recent turns, draw one
  turn as a span tree (session → turn → model call → tool …), total up tokens and cost,
  find slow or failed tools, read metrics and logs, and query any configured
  OpenTelemetry backend or the local store. Use for "why did my agent do
  this?", "what was slow?", "what did that cost?", "how often was skill X
  loaded?", "what did the sub-agent do?", and for configuring hermes-otel.
---

# Observability for your Hermes agent

This skill is shipped by the **hermes-otel** plugin and registered as
`hermes_otel:observability`. The plugin records every turn as one
OpenTelemetry trace: the session, each model call, each API round-trip, each
tool call, approvals, loaded skills and delegated sub-agents, plus token, cost
and latency metrics and (optionally) logs. Spans go to the backends you
configured **and** to a local SQLite local store, so there is always something
to query, even with no backend at all.

> 🪞 Opening this skill emits a `hermes.skill observability` span in the very trace you
> are about to inspect. Observability, observing itself.

## The tool: `otel.py`

A terminal query tool ships next to this skill. Run it with the `terminal`
tool; it needs only Python 3 and the standard library for the local store:

```bash
python3 ${HERMES_SKILL_DIR}/scripts/otel.py <command> [options]
```

| Command | Shows |
|---|---|
| `status` | which Hermes home and profile this is, where the local store is and how full it is, the config file, every configured backend and whether it can be queried from here |
| `traces` | recent turns, one row each: when, root, session, model, duration, tokens, cost, spans, status |
| `trace last` · `trace last-2` · `trace <id>` | one turn as the span tree with a duration column, a waterfall bar and a one-line summary per span. `<id>` is the id `traces` prints: the first characters of a trace id are enough when only one trace starts with them (at least 4); `span --trace` and `logs --trace` take the same |
| `span <span-id>` | every attribute of one span (full prompts, tool arguments, results) |
| `sessions` | one row per session: turns, spans, tool calls, errors, tokens, cost, first/last (with `--source`, grouped from the window's traces; a trace whose spans carry no session id is a session of its own, named by its trace id) |
| `stats` | the window's totals: turns, sessions, errors, tokens, cost, a table per model and per tool, skills loaded, approvals, the slowest turns |
| `metrics [name]` | the instruments with data, or one instrument's totals per group (`--group-by model`) and per time bucket (`--buckets`) |
| `logs` | captured log records and structured events (`logs.capture` / `logs.events.enabled`), filterable by level, logger, text, trace, session, `--event <name>` and `--events-only`; `--follow` keeps printing new local-store records |
| `sql "<select …>"` | read-only SQL against the local store, for anything the commands above do not cover |
| `mcp-config` | the `opentelemetry-mcp` server config for a configured Jaeger or Tempo entry: the `mcp_servers:` block, the `hermes mcp add` command, Claude Code and Cursor snippets; `--apply` runs the add (`--force` to replace) |

Every command takes `--json` for machine-readable output. All but `sql` and `mcp-config` take `--source <backend name or type>` to query a configured backend instead of the local store, and `--db <path>` to name the local store file (`mcp-config --source` picks which Jaeger or Tempo entry to describe). `traces`, `trace`, `sessions`, `stats`, `metrics` and `logs` take a window: `--since 30m|2h|3d|1w|2026-09-20T10:00` and `--until`. `traces`, `sessions`, `stats`, `logs` and `sql` take `--limit N`. `traces` also takes `--session`, `--status error`, `--model`, `--tool bash`, `--name "hermes.skill foo"`, `--text` and `--min-duration MS`; `stats` takes `--session`. `trace` takes `--attrs` (every attribute under each span) and `--io` (captured input/output under the model-call and tool spans).

A tree looks like this (a real turn that read three files in parallel):

```text
trace cc0e497041992f64c23fd45b21a76b39 · source local · 2026-12-13 23:00:02 UTC · session local-de4fb81aaa07… · model nvidia/nemotron-3.5-lightning-30b-a3b

invoke_agent hermes.session                                4.93 s  ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇  turn 1 · 17,170 tok · cli
└── hermes.turn                                            4.93 s  ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇
        ↳ turn 1 · 1 tools · 2 api calls · completed · cli
    ├── hermes.logical_llm_call                            1.78 s  ▇▇▇▇▇             nvidia
    │   └── chat nvidia/nemotron-3.5-lightning-30b-a3b     1.74 s  ▇▇▇▇▇
                ↳ 8,153 → 174 tok · 98 reasoning · 6,336 cached · tool_calls · 3 tool calls
    ├── execute_tool read_file                             1.05 s       ▇▇▇▇         completed · orders.csv
    ├── execute_tool read_file                             1.05 s       ▇▇▇▇         completed · draft.txt
    ├── execute_tool read_file                             1.04 s       ▇▇▇▇         completed · notes.md
    └── hermes.logical_llm_call                            2.00 s           ▇▇▇▇▇▇   nvidia
        └── chat nvidia/nemotron-3.5-lightning-30b-a3b     1.96 s           ▇▇▇▇▇▇
                ↳ 8,570 → 273 tok · 204 reasoning · 6,336 cached · stop
── 9 spans · 4.93 s · 17,170 tokens
```

The root is the session span, `invoke_agent hermes.session`; under it the turn,
`hermes.turn`; under the turn one `hermes.logical_llm_call` per model step, each
holding its provider requests (`chat <model>`, more than one when the step was
retried), and the `execute_tool <tool>` spans. A skill load is
`hermes.skill <name>`, an approval `hermes.approval <pattern>`, and a sub-agent's
run is its own `invoke_agent hermes.session` under the turn that delegated it.

Each line: the span name with the tree guides from the README, its duration,
where it sits in the turn, and what matters for its kind. A span whose status
is `ERROR` ends with `ERROR: <message>`.

## Recipes

Start with `status` once per conversation so you know the window you have (the
local store keeps the newest `local_store.max_rows` rows of each kind,
1000 by default, for at most 168 hours) and which sources exist. Then:

| Question | Run |
|---|---|
| What did my last turn do? | `trace last` — add `--io` to read the prompt, response, tool arguments and results. While a turn is running, `last` is that turn (still without its root span); `last-2` is the one before it |
| Why was it slow? | `trace last` and read the duration column and the bars; `traces --since 1d --min-duration 30000` for every slow turn; `stats --since 1d` for the average per model and per tool |
| What did today cost? | `stats --since 1d` (per model), `sessions --since 1d` (per session), `traces --since 1d` (per turn) |
| What went wrong? | `traces --since 1d --status error`, then `trace <id>` and look for `ERROR:`; `logs --level error` if logs are captured |
| Did skill X load, and how often? | `traces --since 7d --name 'hermes.skill X'` counts turns; `sql "select count(*) from events where name='hermes.skill X'"` counts loads |
| Which tools ran and how did they end? | `stats --since 1d` (the tools table: calls, completed, errors/timeouts, average), `traces --tool bash` for the turns that used one |
| What did the sub-agent do? | `trace <id>`: the child run is the `invoke_agent hermes.session` span nested under the turn that delegated it (`hermes.execution_surface = subagent`); `span <id>` on it for its goal and summary |
| Was a command approved? | `trace <id>`: the `hermes.approval <pattern>` span shows the choice and who decided |
| What is in the metrics? | `metrics`, then `metrics hermes.token.usage --since 1d --group-by model` (the `gen_ai.client.token.usage` twin is grouped by `gen_ai.request.model`) |
| Ask the backend instead | the same commands with `--source phoenix` (or the entry's `name:`); `status` lists which backends can be queried and for what |

Anything else: the local store is one table, `events`, with a `kind` column
(`span`, `metric`, `log`), indexed columns (`ts`, `trace_id`, `span_id`,
`parent_span_id`, `session_id`, `name`, `status`, `start_ns`, `end_ns`,
`duration_ms`, `level`, `logger`, `value`) and the full record as JSON in
`data`. Attributes are under `$.attributes`, for example:

```bash
python3 ${HERMES_SKILL_DIR}/scripts/otel.py sql "select name, json_extract(data, '\$.attributes.\"hermes.tool.outcome\"') as outcome, count(*) from events where kind='span' and name like 'execute_tool %' group by 1, 2"
```

## Traces over MCP

If tools named `mcp__otel__*` (or `<server>__search_traces`, `get_llm_usage`,
`find_errors`, `get_trace`, …) are available, an `opentelemetry-mcp` server is
registered and reads the same Jaeger or Tempo backend the plugin exports to.
Prefer those tools for cross-session trace search, error hunting and per-model
token totals when the user asks about traces in that backend; use `otel.py` for
metrics, logs, SQL, the local store and any backend the server does not read.
Caveats to state when you report their numbers: `opentelemetry-mcp` 0.2.2 was
checked against hermes-otel 1.x, whose spans had other names; with 2.0's
names (`chat <model>` for a model call, `execute_tool <tool>` for a tool) its
model-call counts and `get_trace` have not been re-checked, so cross-check a
count with `otel.py stats --source <backend>` before reporting it.
`list_llm_tools_tool` fails in 0.2.2; use `search_spans_tool` with
`operation_name: "execute_tool <name>"`. Without the server
nothing here changes: `otel.py` is complete on its own, and `mcp-config` prints
the registration for the user.

## Report evidence, not impressions

- **State the window and the denominator** with every count: the retention
  window, the number of turns (`hermes.turn` spans; `stats` counts them) and the exact
  filter. "skill X loaded in 3 of 41 turns since Monday" is a finding; "skill X
  is rarely used" is not.
- **Inspect one narrow trace before aggregating.** `trace last` first, then
  `stats`; check that the spans you are counting mean what you think.
- **A skill span proves a load, not a decision.** To judge whether the model
  should have used a skill, compare the root span's input and
  `hermes.turn.skills` against the skill catalog and verify the mismatches by
  hand.
- **Do not dump full prompts across many spans.** `--io` and `span` are for one
  turn at a time; use `traces`, `stats` and `--json` for breadth. Captured
  content can be large and may be sensitive.
- **Backends lag.** A trace can take seconds to appear in a backend after the
  turn ends, and Prometheus-style metrics go stale a few minutes after the
  process exits. The local store is immediate.
- **Logs need `capture_logs: true`.** An empty `logs` result is usually that,
  not an absence of problems.

## If a command fails

- `no local store at …`: no turn has been recorded yet, `local_store.enabled` is
  `false`, or the gateway runs with a different `HERMES_HOME`. Pass `--db
  <path>` to point at the file.
- `backend queries read the config file with pyyaml`: `--source` needs the
  interpreter Hermes runs on. `hermes --version` prints the install directory;
  use its `venv/bin/python` instead of `python3`.
- `backend … has no query adapter`: the backend's own UI is the way to query
  it. `status` shows which backends can be queried from here.

## Configuring hermes-otel

Telemetry to a backend needs one of two things: an environment variable such
as `OTEL_PHOENIX_ENDPOINT=http://localhost:6006/v1/traces`, or
`~/.hermes/hermes_otel.yaml`:

```yaml
project_name: my-hermes
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces        # traces
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    user_env: OPENOBSERVE_USER
    password_env: OPENOBSERVE_PASSWORD
    metrics: true                                    # traces + metrics + logs
capture_logs: true
```

At startup the log prints one `[hermes-otel] ✓ <Backend> at <endpoint>` line
per configured backend (and `✓ Multi-backend fan-out active` when there are two
or more). Knobs that change what this tool can show: `local_store.enabled`
(the local store; on by default), `local_store.max_rows` and
`local_store.retention_hours` (how much it keeps), `capture_logs` (logs),
`content_capture` (`full`, `preview` or `off`: how much of prompts, responses
and tool I/O is recorded), `skill_spans` (the `hermes.skill <name>` spans),
`host_metrics` (CPU/GPU per tool call). The full list, every backend and the
privacy settings are at https://briancaffey.github.io/hermes-otel/.

Not seeing data at all? `HERMES_OTEL_DEBUG=true` writes a per-span log next to
the plugin (`debug.log`) that says whether spans left the process and what each
backend answered.
