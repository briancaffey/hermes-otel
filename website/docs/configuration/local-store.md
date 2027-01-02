---
sidebar_position: 3
title: "Local store"
description: "The SQLite file the plugin keeps recent spans, metrics and logs in: where it is, how it is fed, what it costs, and when to turn it off."
---

# Local store

The local store is a SQLite file on this machine. It holds the most recent spans, metrics and log records the plugin produced. [Hermes Desktop](/desktop), the [web dashboard](/dashboard) (deprecated by Hermes) and the [observability skill](/skill)'s `otel.py` read it, so they work with no backend. It is on by default.

In Hermes Desktop it is the **Local store** entry of the source picker. The **About** view shows its path and how many rows it holds:

![The About view: the local store and two Phoenix entries with their modes](/img/desktop/about.png)

## Settings

```yaml
local_store:
  enabled: true          # false: no file is opened or written
  path: ""               # default $HERMES_HOME/hermes_otel_local.db
  max_rows: 1000         # per signal
  retention_hours: 168   # 0: only the row cap applies
  mode: read_write       # unset: the top-level mode; see read and write modes
  log_min_level: INFO    # lowest log level kept in the store
```

- `local_store: false` is short for `enabled: false`.
- Each key has an env var: `HERMES_OTEL_LOCAL_STORE_ENABLED`, `_PATH`, `_MAX_ROWS`, `_RETENTION_HOURS`, `_MODE`, `_LOG_MIN_LEVEL`.
- `mode` follows [read and write modes](/configuration/read-write-modes). `read_only` lets the readers open the file while nothing is written.
- The 1.x `dashboard_live*` keys and `HERMES_OTEL_DASHBOARD_LIVE*` variables still take effect, with a warning that names the replacement; the 2.0 name wins when both are set. A 1.x database left on disk is not trimmed: see [the old database](/guides/migrating-to-2#the-old-database).

## Where the file is

The default is `$HERMES_HOME/hermes_otel_local.db`, one file per Hermes home. Each profile has its own. The file is created with mode `0600`, because it can hold full prompts and responses.

The gateway writes the file. The process that serves the plugin API opens the same file to read it.

## What is running now

A span is normally known only when it ends. The store also keeps one row per span that is running, in a table of its own (`open_spans`), so that [the theater](/desktop#the-theater) and **Running now** in Live can show a step while it happens.

- A row is written with the next commit after the span starts and removed when the span ends. A span shorter than one commit interval never gets a row.
- Rows are redacted like finished ones. The conversation sent to a model is left out until the call ends.
- The process refreshes its rows every 5 seconds. Rows not refreshed for 20 seconds are ignored, so a crashed turn is not shown as running.
- Backends are not affected: each span is exported once, when it ends.

## Limits

| Limit | Value |
|---|---|
| Rows per signal | `max_rows`. Spans, metrics and logs are trimmed separately, so a busy logger cannot push out spans. |
| Host samples (CPU, GPU) | 200 rows, a separate cap |
| Age | Rows older than `retention_hours` are dropped. |

The store is a buffer of recent activity, not a history. For history, configure a backend.

## How it is fed

The store sits in the same pipeline as the backends, behind the same filters. Spans are redacted with the same pass the backends use (`redact_span`), so the store and every backend hold the same text.

| Signal | Joins the pipeline at | On the producing thread | On the writer thread |
|---|---|---|---|
| Spans | A span processor, after `common_attributes` are added. Successful MCP `ping` spans are filtered out. | One queue append | Redaction, conversion to a row, JSON |
| Metrics | `record_metric`, beside the OTLP instrument, under the OTLP name | One dict, one append | JSON |
| Logs | A log processor after enrichment and redaction, from `local_store.log_min_level` up | One dict, one append | JSON |

The writer thread commits queued rows every 0.25 s, or at once when 64 rows are queued. When a root span ends, the queue is committed on the calling thread. This keeps the last turn of a one-shot `hermes -z` run, which exits without `atexit`. A failed commit keeps up to 5000 rows for the next attempt.

## What it costs

`scripts/bench_local_store.py` ends 10 000 spans per case and times each `span.end()`. That call runs every span processor on the agent's thread. Each span has 14 attributes, two of them 400-character strings. Three runs, Python 3.13.2, Apple-silicon Mac:

```bash
uv run python scripts/bench_local_store.py --spans 10000
```

| Case | Median µs | p99 µs |
|---|---|---|
| No processor | 2.2–3.1 | 5.0–12.0 |
| Local store only | 6.2–10.5 | 20.0–125.2 |
| OTLP batch processor only | 5.7–8.1 | 17.6–132.2 |
| Local store and OTLP batch | 11.1–14.1 | 57.9–302.2 |
| `add_metric` per point | 3.6–3.7 | 26.9–54.0 |

A span end with the store costs about what the OTLP batch enqueue costs. The conversion work still happens, on the writer thread. Numbers vary by about two times on a busy machine, and the p99 grows because the writer thread competes for the GIL.

## How it differs from a backend

A backend is an OTLP endpoint. The plugin exports to it over the network, and the readers query it through an adapter. The local store is a file that the plugin writes directly and the readers open. So it is not an entry in `backends:`.

It reports the same status fields as a backend (enabled, mode, signals, rows, size, path). It is listed first among the destinations in `GET /settings`, `GET /about` and the About view.

## When to turn it off

- You read only from a backend and want nothing extra on disk.
- The home is on a read-only or network filesystem where SQLite locking is unreliable.
- You want the smallest cost per span end (see above).

With the store off and no backend, the plugin has nowhere to write and registers no hooks.
