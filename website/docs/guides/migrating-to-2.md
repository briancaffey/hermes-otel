---
sidebar_position: 2
title: Migrating from 1.x to 2.0
description: "A checklist for moving from hermes-otel 1.x to 2.0: renamed spans, new parents and kinds, moved attributes, renamed local store keys, changed defaults, and before and after queries for Tempo, Phoenix, Langfuse, OpenObserve and Elastic."
---

# Migrating from 1.x to 2.0

hermes-otel 2.0 renames and re-nests its spans so that its trace tree matches the one NVIDIA NeMo Relay 0.11 exports ([details](/guides/nemo-relay)). There is no compatibility mode. Update anything that matches a span by its 1.x name: saved queries, dashboard panels, alerts, backend filters and evaluation rules.

These do not change: metric names and labels (except the three [removed histograms](#removed-metrics)), attribute keys, log event names, session ids, the trace-per-turn default, and the `disable_spans` family names.

## Breaking changes

### Span tree

```text
1.x                                         2.0
agent / cron                                invoke_agent hermes.session          (new root, AGENT)
├─ skill.<name>                             └─ hermes.turn                       (was agent / cron, now CHAIN)
└─ llm.<model>                                 ├─ hermes.skill <name>
   ├─ api.<model>                              ├─ hermes.logical_llm_call        (new: one per model step)
   ├─ tool.<name>                              │  └─ chat <model>                (was api.<model>, kind CLIENT)
   ├─ approval.<pattern>                       ├─ execute_tool <name>            (was tool.<name>)
   ├─ tool.delegate_task                       ├─ hermes.approval <pattern>
   ├─ subagent.<role>                          ├─ execute_tool delegate_task
   │  └─ agent  (the child)                    ├─ invoke_agent hermes.session    (the child; was subagent.<role>)
   │     └─ llm.<model> ...                    │  └─ hermes.turn ...
   └─ api.<model>                              └─ hermes.logical_llm_call
                                                  └─ chat <model>
```

### Span names, parents and kinds

The kinds column gives two values: the `openinference.span.kind` attribute, then the OTel span kind.

| 1.x span (parent) | 2.0 span (parent) | 2.0 kinds |
|---|---|---|
| none | `invoke_agent hermes.session` (trace root, or a remote parent) | `AGENT`, `INTERNAL` |
| `agent` (root) | `hermes.turn` (`invoke_agent hermes.session`) | `CHAIN`, `INTERNAL` |
| `cron` (root) | `hermes.turn` with `hermes.span_kind=cron`, `hermes.execution_surface=cron` | `CHAIN`, `INTERNAL` |
| `llm.<model>` (`agent`) | removed; its attributes move to `hermes.turn` | |
| none | `hermes.logical_llm_call` (`hermes.turn`), one per model step | `CHAIN`, `INTERNAL` |
| `api.<model>` (`llm.<model>`) | `chat <model>` (`hermes.logical_llm_call`) | `LLM`, `CLIENT` |
| `tool.<name>` (`llm.<model>`) | `execute_tool <name>` (`hermes.turn`) | `TOOL`, `INTERNAL` |
| `skill.<name>` (`agent`) | `hermes.skill <name>` (`hermes.turn`) | `GENERAL`, `INTERNAL` |
| `approval.<pattern>` (`llm.<model>`) | `hermes.approval <pattern>` (`hermes.turn`) | `GENERAL`, `INTERNAL` |
| `subagent.<role>` with the child's `agent` under it | the child's `invoke_agent hermes.session` (`hermes.execution_surface=subagent`) under the parent's `hermes.turn` | `AGENT`, `INTERNAL` |
| `human_input.<kind>` (usually `llm.<model>`) | `human_input.<kind>` (usually `hermes.turn`) | unchanged |
| `kanban.*` | `kanban.*` | unchanged |

Also changed:

- An **auxiliary call** (title generation, compression) is a `hermes.logical_llm_call` with `hermes.call_role=auxiliary:<task>` under the open turn. With no turn open, it gets its own session span.
- A **retry or fallback** is a second `chat` span under the same `hermes.logical_llm_call`.
- In 1.x every span had OTel span kind `INTERNAL`.
- **Every span ends `OK` or `ERROR`**, never `UNSET`.

Span names are defined in [`hermes_otel/span_names.py`](https://github.com/briancaffey/hermes-otel/blob/main/hermes_otel/span_names.py).

### Where attributes moved

No attribute key was dropped. Only the span that carries it changed.

| Attribute | 1.x span | 2.0 span |
|---|---|---|
| Turn input and output: `input.value`, `output.value`, `gen_ai.input.messages`, `gen_ai.output.messages`, `llm.model_name`, `hermes.preview.*` | `llm.<model>` | `hermes.turn` (`input.value`, `output.value` also on the session span) |
| Turn summary: `hermes.turn.*`, `hermes.session.completed` / `failed` / `interrupted` | `agent` / `cron` | `hermes.turn` |
| Usage roll-up: `gen_ai.usage.*`, `hermes.cost.*` | `agent` / `cron` | `hermes.turn` and the session span. `llm.token_count.*` on `hermes.turn` only |
| Identity: `session.id`, `hermes.session_id`, `gen_ai.conversation.id`, `hermes.platform`, `hermes.profile`, `gen_ai.agent.name` | `agent` / `cron` | the session span and `hermes.turn`. `session.id` and `gen_ai.conversation.id` are on every span |
| Span links (`previous_session`, a remote parent) | `agent` | the session span |
| Delegation: `hermes.subagent.*` | `subagent.<role>` | the child's `invoke_agent hermes.session` |
| Provider call: `gen_ai.request.*`, `gen_ai.response.*`, `llm.response.*`, `hermes.retry.count`, `http.response.status_code` | `api.<model>` | `chat <model>` |
| Tool, skill and approval attributes | `tool.*`, `skill.*`, `approval.*` | `execute_tool`, `hermes.skill`, `hermes.approval` |

New attributes are listed in the [span attributes reference](/reference/span-attributes).

### The local store

The 1.x "live store" is the **local store** in 2.0. Each old key and variable still takes effect, so an upgrade does not switch recording back on or keep more than you allowed:

- `dashboard_live: false` (or `HERMES_OTEL_DASHBOARD_LIVE=false`) keeps local recording off.
- A 1.x row cap, retention window or log floor still applies.
- `HERMES_OTEL_LIVE_DB` is still where the store is written.
- When the 2.0 name is set as well, the 2.0 name wins. A 2.0 variable wins over a 1.x variable, and any variable wins over the file, as before.
- Each old name in use logs one warning that names its replacement, and the Settings view lists it. Rename them when convenient.

Before 2.1.0 the old names were ignored, which turned recording back on for a 1.x opt-out. Upgrade from 2.0.0–2.0.2 if you rely on one.

| 1.x | 2.0 |
|---|---|
| `dashboard_live`, `dashboard: {live: …}` | `local_store.enabled` (`local_store: false` turns it off) |
| `dashboard_live_max_spans` | `local_store.max_rows` |
| `dashboard_live_retention_hours` | `local_store.retention_hours` |
| `logs.live_min_level`, `log_live_min_level` | `local_store.log_min_level` |
| `HERMES_OTEL_DASHBOARD_LIVE` | `HERMES_OTEL_LOCAL_STORE_ENABLED` |
| `HERMES_OTEL_DASHBOARD_LIVE_MAX_SPANS` | `HERMES_OTEL_LOCAL_STORE_MAX_ROWS` |
| `HERMES_OTEL_DASHBOARD_LIVE_RETENTION_HOURS` | `HERMES_OTEL_LOCAL_STORE_RETENTION_HOURS` |
| `HERMES_OTEL_LOG_LIVE_MIN_LEVEL` | `HERMES_OTEL_LOCAL_STORE_LOG_MIN_LEVEL` |
| `HERMES_OTEL_LIVE_DB` | `HERMES_OTEL_LOCAL_STORE_PATH` (`local_store.path`) |
| file `$HERMES_HOME/hermes_otel_live.db` | file `$HERMES_HOME/hermes_otel_local.db` |
| source `Live` in the pickers | `Local store` (a remembered `live` source opens the local store) |
| `otel.py --source live` | `otel.py --source local` (`--source live` is refused with a message naming `local`) |
| plugin API routes `/live/*` | `/local/*` |

### The old database {#the-old-database}

The old file is **not migrated**. 2.0 starts a new, empty `hermes_otel_local.db` and never reads `hermes_otel_live.db`. Nothing trims the old file any more: the row cap and retention that 1.x applied to it stopped when you upgraded, whether or not recording is on in 2.0. It can hold prompts and responses, so it stays on disk until you delete it.

Where it is:

| 1.x setup | The old file |
|---|---|
| default | `$HERMES_HOME/hermes_otel_live.db`, one per Hermes home. A profile's home is `~/.hermes/profiles/<name>` |
| `HERMES_OTEL_LIVE_DB=<path>` and no `HERMES_OTEL_LOCAL_STORE_PATH` | none left behind: 2.0 keeps writing `<path>`, and trims it with your limits. 1.x rows in it age out with the rest |
| `HERMES_OTEL_LIVE_DB=<path>` and `HERMES_OTEL_LOCAL_STORE_PATH` set too | `<path>` |
| a custom path you have since removed from the environment | wherever it pointed; pass it with `--path` |

Each file has two companions, `<file>-wal` and `<file>-shm`, that hold recent rows.

To find and delete it, run the command once per Hermes home (set `HERMES_HOME`, or use `hermes -p <profile>`):

```bash
python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py old-store
```

```bash
python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py old-store --delete
```

```bash
python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py old-store --path /somewhere/else/otel.db --delete
```

The first form only lists (path, size, last write). `--delete` removes each file found with its `-wal` and `-shm`. The command never offers the file 2.0 is writing. Stop Hermes first if a 1.x process could still be running. Deleting by hand works as well: remove the three files.

2.0 also logs a warning with the old file's path at each start until it is gone. The *Live* view keeps its name: it is the auto-refreshing activity feed, not the store. See [the local store](/configuration/local-store).

### Modes and `false`

| 1.x | 2.0 |
|---|---|
| `traces: false` on a backend entry: query only, not exported | `false` (or bare `off`) is mode `off`: neither exported nor read. Write `mode: read_only` for a query-only entry. When `traces: false` leaves an entry with nothing to export, 2.0 logs a warning at start |
| `metrics: false`, `logs: false` on an entry | mode `off` for that signal |

See [read and write modes](/configuration/read-write-modes).

### Changed behaviour and defaults

| Change | 1.x | 2.0 |
|---|---|---|
| `OTEL_SERVICE_NAME` | ignored | sets `service.name`, over `service_name` and the profile name. `resource_attributes.service.name` still wins |
| `hermes.turn.trigger` for `hermes chat -q` | `oneshot` | `user`. `oneshot` is now only an unattended `hermes -z` turn, on a Hermes that reports unattended turns |
| `root_usage: false` (Opik, LangWatch) | stripped the roll-up from `agent` | strips it from the session span and `hermes.turn` |
| `password=...` in a prompt | exported as written | redacted ([Privacy](/configuration/privacy)) |

### New settings

All optional. See the [configuration reference](/reference/config-schema).

| Setting | Default | What it does |
|---|---|---|
| `trace_scope` | `turn` | `session` keeps one trace per session ([Trace scope](/architecture/span-hierarchy#trace-scope)) |
| `session_idle_timeout_ms` | `1800000` (30 minutes) | With `trace_scope: session`, ends a session span with no turn for this long |
| `service_name` | unset (`hermes-agent`) | `service.name` on all three signals |
| `tool_definitions` | `names` | `names`, `full` or `off`: the shape of `gen_ai.tool.definitions` |
| `logs.events: true` | | Short for `logs.events: {enabled: true}` |
| `logs.events.stream_chunks` | `false` | One `llm.chunk` event per streamed text delta |
| `mode` | `read_write` | `read_write`, `write_only`, `read_only` or `off` for every destination. Per backend and per signal values override it |
| `local_store.mode` | the top-level `mode` | `read_only` opens an existing file for the readers and writes nothing |
| `relay_config` | off | `true` or a path: read NeMo Relay's `plugins.toml` as `read_only` backends ([details](/guides/nemo-relay#relay_config-reuse-relays-file)) |

New log events (with `logs.events` on): `skill.load`, `compaction` and, opt-in, `llm.chunk`. A new metric, `gen_ai.client.operation.time_to_first_chunk`, is recorded with `emit_genai_metrics`.

### Removed metrics

The three millisecond histograms are no longer exported by default. Each has a seconds histogram that 1.x already exported next to it.

| Removed (1.x, `ms`) | Use (`s`) | Labels |
|---|---|---|
| `hermes.tool.duration` | `gen_ai.execute_tool.duration` | `gen_ai.tool.name` (the old `tool_name` label is gone), `error.type` on failure |
| `hermes.subagent.duration` | `hermes.subagent.run.duration` | `role` |
| `hermes.approval.duration` | `hermes.approval.wait.duration` | `choice` |

Divide old thresholds by 1000. `gen_ai.execute_tool.duration` is now recorded even with `emit_genai_metrics: false`. See [metrics](/reference/metrics).

A panel or alert built on an old name does not fail when its metric stops: it goes quiet. To keep it fed while you move it, set `legacy_metric_names: true` (or `HERMES_OTEL_LEGACY_METRIC_NAMES=true`):

- The three 1.x histograms are exported again with their 1.x names, unit (`ms`), buckets and labels, beside the seconds histograms.
- It is off by default and adds three series families to every metrics backend, so turn it off once the panels are moved.
- The local store, Hermes Desktop and `otel.py` only use the new names.
- A `disable_metrics` entry that names an old histogram keeps that one off, and logs the name of its replacement.

## Data already in your backends

Traces exported by 1.x keep their 1.x names. Hermes Desktop and `otel.py` classify 1.x spans by `openinference.span.kind`, but turn cards and the agent breakdown stay empty for them. A query that must cover both periods can match both names, as below.

## Updating queries

Replace the 1.x name with the 2.0 name. Read turn attributes from `hermes.turn`, not `agent` or `llm.*`. An attribute match (such as `gen_ai.tool.name`) works for both versions.

### Tempo (TraceQL)

```text
# model calls
before: { name =~ "api\\..*" }
after:  { name =~ "chat .*" }
both:   { span.openinference.span.kind = "LLM" && name !~ "llm\\..*" }

# one tool
before: { name = "tool.terminal" }
after:  { name = "execute_tool terminal" }
both:   { span.gen_ai.tool.name = "terminal" }

# turns with their tokens
before: { name = "agent" } | select(span.gen_ai.usage.total_tokens, span.hermes.turn.tools)
after:  { name = "hermes.turn" } | select(span.gen_ai.usage.total_tokens, span.hermes.turn.tools)

# cron turns
before: { name = "cron" }
after:  { name = "hermes.turn" && span.hermes.span_kind = "cron" }

# sub-agents
before: { name =~ "subagent\\..*" }
after:  { name = "invoke_agent hermes.session" && span.hermes.execution_surface = "subagent" }

# provider calls, by OTel span kind (new in 2.0)
after:  { kind = client }
```

### Phoenix (span filter)

```python
# model calls
before: "api." in name
after:  "chat " in name
both:   span_kind == 'LLM'                  # 2.0: chat spans only; 1.x: api.* and llm.*

# turns
before: name == 'agent'
after:  name == 'hermes.turn'

# a tool
before: name == 'tool.terminal'
after:  name == 'execute_tool terminal'

# span_kind == 'AGENT' now finds session spans (the root and each sub-agent), not turns
```

### Langfuse

Langfuse names a trace after its root span.

```text
# traces
before: GET /api/public/traces?name=agent
after:  GET /api/public/traces?name=invoke_agent%20hermes.session

# generations of one model
before: GET /api/public/observations?type=GENERATION&name=api.gpt-4o-mini
after:  GET /api/public/observations?type=GENERATION&name=chat%20gpt-4o-mini
```

Scope evaluators on `api.*` or `llm.*` observations to the `GENERATION` type or to names starting with `chat `.

### OpenObserve (SQL)

OpenObserve stores the span name in `operation_name` and writes attribute keys with underscores. `default` is your traces stream.

```sql
-- model calls per model
-- before
SELECT llm_model_name, COUNT(*) FROM "default" WHERE operation_name LIKE 'api.%' GROUP BY llm_model_name
-- after
SELECT llm_model_name, COUNT(*) FROM "default" WHERE operation_name LIKE 'chat %' GROUP BY llm_model_name

-- tokens per turn
-- before
SELECT trace_id, gen_ai_usage_total_tokens FROM "default" WHERE operation_name = 'agent'
-- after
SELECT trace_id, gen_ai_usage_total_tokens FROM "default" WHERE operation_name = 'hermes.turn'

-- tool calls: 'tool.%' becomes 'execute_tool %'
SELECT operation_name, COUNT(*) FROM "default" WHERE operation_name LIKE 'execute_tool %' GROUP BY operation_name
```

### Elastic (ES|QL)

```text
// tool calls
before: FROM traces-* | WHERE name LIKE "tool.*"
after:  FROM traces-* | WHERE name LIKE "execute_tool *"

// model calls
before: FROM traces-* | WHERE name LIKE "api.*" | STATS calls = COUNT(*) BY name
after:  FROM traces-* | WHERE name LIKE "chat *" | STATS calls = COUNT(*) BY name

// turns
before: FROM traces-* | WHERE name == "agent"
after:  FROM traces-* | WHERE name == "hermes.turn"
```

### Grafana panels and alerts

- **Metric** panels need no change, except those on the [removed histograms](#removed-metrics): `hermes_tool_duration_milliseconds_*` becomes `gen_ai_execute_tool_duration_seconds_*`, and the same for the sub-agent and approval histograms.
- **Span** panels and alerts change as in the Tempo examples. Span-metrics series get new `span_name` values: `api.<model>` → `chat <model>`, `tool.<name>` → `execute_tool <name>`, `agent` → `hermes.turn`. `invoke_agent hermes.session` and `hermes.logical_llm_call` are new series.
- **Error alerts** now also see `ERROR` on the session span and the logical call. Count `hermes.turn` to count each failed turn once.

## Steps

1. Search saved queries, dashboards, alerts and evaluation rules for the span names `agent`, `cron`, `llm.`, `api.`, `tool.`, `skill.`, `approval.` and `subagent.`.
2. Replace each with its 2.0 name ([table](#span-names-parents-and-kinds)), or with an attribute match that works for both versions.
3. Read the turn summary, the turn's input and output and its usage from `hermes.turn` (usage also from the session span).
4. Read `hermes.subagent.*` from the child's `invoke_agent hermes.session`.
5. If you counted turns by `openinference.span.kind = AGENT`, count `hermes.turn` instead.
6. If Hermes's environment sets `OTEL_SERVICE_NAME` for another tool, check that `service.name` is still what your backend filters on.
7. Delete the old `hermes_otel_live.db` ([how](#the-old-database)). Rename the local store keys and variables when convenient ([table](#the-local-store)); the old names keep working.
8. On a query-only backend entry, replace `traces: false` (and `metrics: false`, `logs: false`) with `mode: read_only`.
9. Move panels, alerts and `disable_metrics` entries off `hermes.tool.duration`, `hermes.subagent.duration` and `hermes.approval.duration` ([table](#removed-metrics)).
