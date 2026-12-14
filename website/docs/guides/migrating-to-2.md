---
sidebar_position: 5
title: Migrating from 1.x to 2.0
description: "What changes in hermes-otel 2.0 and how to update saved queries, dashboards, alerts and backend filters: the span name map, new parents and kinds, where attributes moved, what was removed, changed defaults and settings, with before and after queries for Tempo, Phoenix, Langfuse, OpenObserve and Elastic."
---

# Migrating from 1.x to 2.0

hermes-otel 2.0 renames and re-nests its spans so that its trace tree is the one NVIDIA NeMo Relay 0.11 exports for Hermes, with the plugin's extra spans and attributes on top (see [hermes-otel 2.0 and NeMo Relay](/guides/nemo-relay)). There is no compatibility mode: a 2.0 plugin exports only the 2.0 names. Anything that matches a span by its 1.x name (a saved query, a dashboard panel, an alert, a backend filter or evaluation rule) has to be updated.

Most attribute keys do not change, and neither do metric names and labels, log event names, session ids or the `disable_spans` family names. The work is mostly in span names and in which span an attribute is read from.

## The span tree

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

A trace is still one turn by default. The new root, `invoke_agent hermes.session`, opens and ends with the turn and repeats the turn's status, number and usage. With the new setting `trace_scope: session` one trace holds every turn of a session instead (see [Trace scope](/architecture/span-hierarchy#trace-scope)).

## Span names, parents and kinds

`<model>`, `<name>`, `<pattern>` and `<role>` stand for the model id, the tool or skill name, the approval pattern key and the sub-agent role, as in 1.x. The kinds are the `openinference.span.kind` attribute and the OTel span kind.

| 1.x span | 1.x parent | 1.x kind | 2.0 span | 2.0 parent | 2.0 kind |
|---|---|---|---|---|---|
| (none) | | | `invoke_agent hermes.session` | none: the trace root (or a remote parent) | `AGENT`, `INTERNAL` |
| `agent` | none: the trace root | `AGENT`, `INTERNAL` | `hermes.turn` | `invoke_agent hermes.session` | `CHAIN`, `INTERNAL` |
| `cron` | none: the trace root | `AGENT`, `INTERNAL` | `hermes.turn` with `hermes.span_kind=cron` and `hermes.execution_surface=cron` | `invoke_agent hermes.session` | `CHAIN`, `INTERNAL` |
| `llm.<model>` (one per turn) | `agent` | `LLM`, `INTERNAL` | removed; its attributes are on `hermes.turn` (below) | | |
| (none) | | | `hermes.logical_llm_call` (one per model step, retries included) | `hermes.turn` | `CHAIN`, `INTERNAL` |
| `api.<model>` | `llm.<model>` | `LLM`, `INTERNAL` | `chat <model>` | `hermes.logical_llm_call` | `LLM`, `CLIENT` |
| `tool.<name>` | `llm.<model>` | `TOOL`, `INTERNAL` | `execute_tool <name>` | `hermes.turn` | `TOOL`, `INTERNAL` |
| `skill.<name>` | `agent` | `GENERAL`, `INTERNAL` | `hermes.skill <name>` | `hermes.turn` | `GENERAL`, `INTERNAL` |
| `approval.<pattern>` | `llm.<model>` | `GENERAL`, `INTERNAL` | `hermes.approval <pattern>` | `hermes.turn` | `GENERAL`, `INTERNAL` |
| `subagent.<role>`, with the child's `agent` under it | `llm.<model>` | `AGENT`, `INTERNAL` | the child's own `invoke_agent hermes.session` (`hermes.execution_surface=subagent`), with the child's `hermes.turn` under it | the parent's `hermes.turn` | `AGENT`, `INTERNAL` |
| `human_input.<kind>` | the span open at the time, usually `llm.<model>` | unchanged | `human_input.<kind>` | the span open at the time, usually `hermes.turn` | unchanged |
| `kanban.*` | unchanged | unchanged | `kanban.*` | unchanged | unchanged |

Notes on the table:

- An **auxiliary call** (title generation, compression) is a `hermes.logical_llm_call` with `hermes.call_role=auxiliary:<task>` under the open turn, its `chat <model>` under that. When no turn is open, it gets a session span of its own. In 1.x it was an `api.<model>` span, sometimes a one-span trace.
- A **retried or fallen-back request** is a second `chat` span under the same `hermes.logical_llm_call`. In 1.x it was a second `api.*` span under `llm.*`.
- The **turn's OpenInference kind is `CHAIN`**, not `AGENT`. A query or evaluation that selects "agent spans" by `openinference.span.kind = AGENT` now gets the session spans (root and sub-agents).
- The **OTel span kind** is `CLIENT` on `chat <model>` and `INTERNAL` on every other span. In 1.x every span was `INTERNAL`.
- **Every span ends `OK` or `ERROR`**; none is left `UNSET`.
- Every span name comes from [`hermes_otel/span_names.py`](https://github.com/briancaffey/hermes-otel/blob/main/hermes_otel/span_names.py).

## Where attributes moved

No attribute key that 1.x exported was dropped. What moves is the span that carries it:

| Attribute | 1.x span | 2.0 span |
|---|---|---|
| The turn's `input.value`, `output.value`, `gen_ai.input.messages`, `gen_ai.output.messages`, `llm.model_name`, `hermes.preview.*` | `llm.<model>` | `hermes.turn` (`input.value` and `output.value` also on the session span) |
| Turn summary: `hermes.turn.*` (`tool_count`, `tools`, `tool_targets`, `tool_commands`, `tool_outcomes`, `skill_count`, `skills`, `api_call_count`, `final_status`, `trigger`, `auxiliary.*`), `hermes.session.completed` / `failed` / `interrupted` | `agent` / `cron` | `hermes.turn` |
| The turn's usage roll-up: `gen_ai.usage.*`, `hermes.cost.*` | `agent` / `cron` | `hermes.turn` and the session span; `llm.token_count.*` on `hermes.turn` only |
| Identity: `session.id`, `hermes.session_id`, `gen_ai.conversation.id`, `hermes.platform`, `hermes.profile`, `gen_ai.agent.name` | `agent` / `cron` | the session span and `hermes.turn` (`session.id` and `gen_ai.conversation.id` on every span) |
| Span links: `previous_session` after `/new` or `/reset`, a remote parent | `agent` | the session span |
| Delegation: `hermes.subagent.*` (`role`, `goal`, `child_session_id`, `status`, `duration_ms`, `summary`, `usage.*`, `cost.*`, `api_call_count`, `model_inherited`) | `subagent.<role>` | the child's `invoke_agent hermes.session` |
| Provider-call attributes (`gen_ai.request.*`, `gen_ai.response.*`, `llm.response.*`, `hermes.retry.count`, `http.response.status_code`, ...) | `api.<model>` | `chat <model>` |
| Tool, skill and approval attributes | `tool.*`, `skill.*`, `approval.*` | `execute_tool`, `hermes.skill`, `hermes.approval` (unchanged keys) |

New attributes in 2.0:

| Attribute | On | Meaning |
|---|---|---|
| `hermes.execution_surface` | session span, `hermes.turn` | Where the agent ran (Hermes's platform; `cron`, `subagent`), as NeMo Relay reports it |
| `hermes.call_role` | `hermes.logical_llm_call`, `chat` | `primary`, or `auxiliary:<task>` |
| `gen_ai.tool.type` | `execute_tool` | The tool's type |
| `gen_ai.tool.definitions` | `chat` | The tools offered to the model, with `content_capture: full`; shape set by `tool_definitions` |
| `gen_ai.response.time_to_first_chunk` | `chat` | Seconds to the first streamed chunk, next to `hermes.api.ttfc_ms` |
| `hermes.session.turn_count`, `hermes.session.end_reason` | session span | With `trace_scope: session` only |

The full list is the [span attributes reference](/reference/span-attributes).

## Changed behaviour and defaults

| Change | 1.x | 2.0 |
|---|---|---|
| `OTEL_SERVICE_NAME` | ignored | sets `service.name` (over `service_name` and the profile name; `resource_attributes.service.name` still wins) |
| `hermes.turn.trigger` for `hermes chat -q` | `oneshot` | `user`; `oneshot` is now only an unattended `hermes -z` turn (on a Hermes that reports unattended turns; an older one cannot tell the two apart and keeps the 1.x answer) |
| `root_usage: false` (Opik, LangWatch) | stripped the roll-up from the `agent` root | strips it from the session span and `hermes.turn` |
| A password or token written as `password=...` in a prompt | exported as written | redacted, like API keys (see [Privacy](/configuration/privacy)) |
| Trace root's OpenInference kind | `AGENT` (`agent`) | `AGENT` (`invoke_agent hermes.session`); the turn is `CHAIN` |

New settings, all optional (see the [configuration reference](/reference/config-schema)):

| Setting | Default | What it does |
|---|---|---|
| `trace_scope` | `turn` | `session` keeps one trace per session |
| `session_idle_timeout_ms` | 30 minutes | With `trace_scope: session`, ends a session span with no turn for this long |
| `service_name` | none (`hermes-agent`) | `service.name` on all three signals |
| `tool_definitions` | `names` | `names`, `full` or `off`: the shape of `gen_ai.tool.definitions` |
| `logs.events: true` | | Short for `logs.events: {enabled: true}` |
| `logs.events.stream_chunks` | `false` | One `llm.chunk` log event per streamed text delta |
| `mode` | `read_write` | `read_write`, `write_only` or `read_only` for every destination; per backend `mode:` and per signal `traces:` / `metrics:` / `logs:` (now also `off` and the modes) override it. See [read and write modes](/configuration/read-write-modes) |
| `relay_config` | off | `true` or a path: read NeMo Relay's `plugins.toml` and add its exporters as `read_only` backends for the readers (see [the Relay guide](/guides/nemo-relay#relay_config-reuse-relays-file)) |

New log events (with `logs.events` on), named as NeMo Relay names its marks: `skill.load`, `compaction` (a compaction that happened) and, opt-in, `llm.chunk`. The 1.x event names are unchanged. A new metric, `gen_ai.client.operation.time_to_first_chunk`, records next to `hermes.api.time_to_first_chunk` with `emit_genai_metrics`.

## What does not change

- **Metric names and labels.** `hermes.span.swept.count` keeps its 1.x `span_kind` values (a logical call counts as `llm`).
- **`disable_spans` family names**: `tool`, `api`, `llm`, `approval`, `skill`, `subagent`, `kanban`, `auxiliary`, `human_input`. `api` switches off the `chat` spans, `llm` the logical calls, `tool` the `execute_tool` spans and `subagent` a sub-agent's session span. A config file needs no change.
- **Session ids**, `session.id` / `gen_ai.conversation.id` on every span, and the trace-per-turn default.
- **Log records and event names** from 1.x.
- **Backend configuration**: the `backends:` list from 1.x loads unchanged. One meaning changed: `traces: false` on an entry no longer means "query only". It now means `off`, neither exported nor read. Write `mode: read_only` (or `traces: read_only`) on a query-only entry. The local store's keys did change: see the next section.

## The local store

The 1.x "live store" behind the Dashboard's *Live* source is the **local store** in 2.0, with its own top-level block. The old keys and variables are ignored; each one in use prints one warning naming its replacement.

| 1.x | 2.0 |
|---|---|
| `dashboard_live` (or `dashboard: {live: …}`) | `local_store.enabled` (`local_store: false` is short for it) |
| `dashboard_live_max_spans` | `local_store.max_rows` |
| `dashboard_live_retention_hours` | `local_store.retention_hours` |
| `logs.live_min_level` (`log_live_min_level`) | `local_store.log_min_level` |
| `HERMES_OTEL_LIVE_DB` | `local_store.path` / `HERMES_OTEL_LOCAL_STORE_PATH` |
| `HERMES_OTEL_DASHBOARD_LIVE`, `_MAX_SPANS`, `_RETENTION_HOURS` | `HERMES_OTEL_LOCAL_STORE_ENABLED`, `_MAX_ROWS`, `_RETENTION_HOURS` |
| `HERMES_OTEL_LOG_LIVE_MIN_LEVEL` | `HERMES_OTEL_LOCAL_STORE_LOG_MIN_LEVEL` |
| file `$HERMES_HOME/hermes_otel_live.db` | file `$HERMES_HOME/hermes_otel_local.db` |
| source `Live` in the Dashboard and Desktop pickers, `--source live` in `otel.py` | `Local store`, `--source local` (`--source live` says it was renamed; a remembered or linked `live` source in the browser opens the local store) |
| `/live/*` plugin API routes | `/local/*` |

The 1.x file is **not migrated**: 2.0 starts a new, empty `hermes_otel_local.db`, and the old `hermes_otel_live.db` (with its `-wal` and `-shm` files) is never read again. It holds recent activity only; delete it with the gateway stopped. The *Live* tab and view keep their name: they are the auto-refreshing activity feed, not the store.

New: `local_store.mode` (`read_only` opens an existing file for the readers and writes nothing), and the local store is listed with the backends as a destination in `GET /settings` and the new About view. See [the local store](/configuration/local-store).

## Data already in your backends

Traces exported by 1.x keep their 1.x names; nothing rewrites them. The Dashboard tab, the Desktop page and `otel.py` read the 2.0 names. A 1.x span they read falls back to its `openinference.span.kind` (an `api.*` or `llm.*` span shows as a model call, a `tool.*` span as a tool, an `agent` root as a session), and anything that relied on the 1.x names, such as the turn's card or the agent breakdown, is not filled for old traces. The local store (`$HERMES_HOME/hermes_otel_local.db`) holds recent activity only and ages rows out by its retention (`local_store.retention_hours`). 2.0 writes a new file and leaves the 1.x `hermes_otel_live.db` alone ([details](#the-local-store)).

A query that should cover both periods can match both names, as in the examples below.

## Updating queries

The pattern is the same everywhere: replace the 1.x name with the 2.0 one, and read turn-level attributes from `hermes.turn` where you read them from `agent` or `llm.*`. Model calls and tools are often easier to select by attribute than by name, which survives both versions.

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

# turns with their tokens (the turn summary lives on the turn)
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

Phoenix's filter bar takes Python-like expressions over the span's fields and attributes.

```python
# model calls: the span kind is unchanged, the name is not
before: "api." in name
after:  "chat " in name
both:   span_kind == 'LLM'                  # 2.0: chat spans only; 1.x: api.* and llm.*

# turns (the trace roots in 1.x)
before: name == 'agent'
after:  name == 'hermes.turn'

# a tool
before: name == 'tool.terminal'
after:  name == 'execute_tool terminal'

# agents: the turn is CHAIN now, the session spans are AGENT
before: span_kind == 'AGENT'                # every turn root
after:  span_kind == 'AGENT'                # session spans: the root and each sub-agent
```

Phoenix's trace list shows the root span, which is `invoke_agent hermes.session` in 2.0; its input and output are the turn's, so the list reads as before.

### Langfuse

Langfuse names a trace after its root span and an observation after its span.

```text
# traces (the root's name)
before: GET /api/public/traces?name=agent
after:  GET /api/public/traces?name=invoke_agent%20hermes.session

# generations of one model
before: GET /api/public/observations?type=GENERATION&name=api.gpt-4o-mini
after:  GET /api/public/observations?type=GENERATION&name=chat%20gpt-4o-mini
```

In the UI, a saved filter on the trace name `agent` becomes `invoke_agent hermes.session`; an evaluator scoped to observations named `api.*` or `llm.*` should be scoped to the `GENERATION` type or to names starting with `chat `.

### OpenObserve (SQL)

OpenObserve stores the span name in `operation_name` and attribute keys with underscores instead of dots. `default` stands for your traces stream.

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

-- tool calls
-- before
SELECT operation_name, COUNT(*) FROM "default" WHERE operation_name LIKE 'tool.%' GROUP BY operation_name
-- after
SELECT operation_name, COUNT(*) FROM "default" WHERE operation_name LIKE 'execute_tool %' GROUP BY operation_name
```

### Elastic (ES|QL)

```text
// median tool duration per tool (the bundled dashboard's panel)
before: FROM traces-* | WHERE name LIKE "tool.*"
          | EVAL duration_ms = duration / 1000000.0
          | STATS median_duration_ms = MEDIAN(duration_ms), calls = COUNT(*) BY tool = name
after:  FROM traces-* | WHERE name LIKE "execute_tool *"
          | EVAL duration_ms = duration / 1000000.0
          | STATS median_duration_ms = MEDIAN(duration_ms), calls = COUNT(*) BY tool = name

// model calls
before: FROM traces-* | WHERE name LIKE "api.*" | STATS calls = COUNT(*) BY name
after:  FROM traces-* | WHERE name LIKE "chat *" | STATS calls = COUNT(*) BY name

// turns
before: FROM traces-* | WHERE name == "agent"
after:  FROM traces-* | WHERE name == "hermes.turn"
```

### Grafana panels and alerts

- A panel built on **metrics** needs no change: metric names and labels are the same.
- A panel or alert built on **spans** (a TraceQL panel, a Tempo metrics-generator series, a span-count alert) changes as in the Tempo examples. Series that the metrics generator derives from span names, such as `traces_spanmetrics_calls_total{span_name=...}`, get new `span_name` values: `api.<model>` becomes `chat <model>`, `tool.<name>` becomes `execute_tool <name>`, `agent` becomes `hermes.turn`, and `invoke_agent hermes.session` and `hermes.logical_llm_call` are new series.
- An alert on **error spans** now also sees `ERROR` on the session span and the logical call when the turn or step failed; count one span family (for example `hermes.turn`) to count failed turns once.
- The dashboards in the repository (`docker-compose/*` and `scripts/grafana`) are already on the 2.0 names.

## Checklist

1. Search your saved queries, dashboards, alerts and evaluation rules for `agent`, `cron`, `llm.`, `api.`, `tool.`, `skill.`, `approval.` and `subagent.` as span names.
2. Replace each with the 2.0 name from the table above, or with an attribute match that works for both versions.
3. Move reads of the turn summary, the turn's input and output and the turn's usage to `hermes.turn` (or the session span for usage).
4. Read delegation attributes (`hermes.subagent.*`) from the child's `invoke_agent hermes.session`.
5. If you counted "agent" spans by OpenInference kind, count `hermes.turn` instead.
6. If you set `OTEL_SERVICE_NAME` in Hermes's environment for another tool, check that `service.name` is still what your backend filters on.
7. Rename the local store keys and variables ([table above](#the-local-store)); delete the old `hermes_otel_live.db`.
8. On a query-only backend entry, replace `traces: false` (and `metrics: false`, `logs: false`) with `mode: read_only`: `false` now means off.
