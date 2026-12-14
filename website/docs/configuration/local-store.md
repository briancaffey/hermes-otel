---
sidebar_position: 3
title: "Local store"
description: "The SQLite file the plugin keeps recent spans, metrics and logs in: where it is, how it is fed, what it costs, and when to turn it off."
---

# Local store

The local store is a SQLite file on this machine that holds the most recent spans, metrics and log records the plugin produced. The [Desktop page](/desktop), the legacy [dashboard tab](/dashboard) and the [observability skill](/skill)'s `otel.py` read it, so they work with no backend configured. It is on by default.

In Desktop it is the **Local store** entry of the source picker, and the **About** view gives its path and how many spans, metric points and log records it holds:

![The About view: the local store and two Phoenix entries with their modes](/img/desktop/about.png)

## Where the file is

`$HERMES_HOME/hermes_otel_local.db`, one file per Hermes home (each profile has its own). Set `local_store.path` (or `HERMES_OTEL_LOCAL_STORE_PATH`) to put it elsewhere. The file is created with mode `0600`: it can hold full prompts and responses.

The gateway writes the file; the process that serves the plugin API opens the same file and reads it. They share no memory.

## How it is fed

The store sits in the same pipeline as the backends, behind the same filters:

| Signal | Where it joins the pipeline | What runs on the thread that produced it | What runs on the writer thread |
|---|---|---|---|
| Spans | a span processor on the plugin's `TracerProvider`, behind the MCP keepalive filter (successful `ping` spans never reach it), after `common_attributes` are stamped | one append to the queue | redaction (`redact_span`), conversion to a row, JSON |
| Metrics | `record_metric`, beside the OTLP instrument, under the OTLP name (`hermes.token.usage`) | the row's dict, one append | JSON |
| Logs | a log record processor on the plugin's `LoggerProvider`, after the enrichment and redaction processor, floored at `local_store.log_min_level` | the record's dict (after the shared enrichment and redaction), one append | JSON |

The writer thread commits queued rows in one transaction every 0.25 s, or at once when 64 rows are queued. When a root span ends, the queue is committed on the calling thread so a one-shot `hermes -z` run, which exits without `atexit`, keeps its last turn. A failed commit keeps the rows (up to 5000) for the next attempt.

Spans are redacted with the same pass the backends use (`redact_span`, cached per span), so the store and every backend hold the same text. A finished span is read-only, so redacting it later on the writer thread sees the same values.

## What it costs

`scripts/bench_local_store.py` ends 10 000 spans on one `TracerProvider` per case and times each `span.end()`, which runs every span processor's `on_end` on the calling thread (the hook path). Each span carries 14 attributes, two of them 400-character strings. Python 3.13.2 on an Apple-silicon Mac, three runs; the numbers move by a factor of two between runs on a busy machine, so read them as orders of magnitude.

```bash
uv run python scripts/bench_local_store.py --spans 10000
```

| Case | 1.x (conversion on the hook thread): median / p99 µs | 2.0 (conversion on the writer thread): median / p99 µs, three runs |
|---|---|---|
| no processor | 2.7 / 13.2 | 2.2–3.1 / 5.0–12.0 |
| local store only | 83.2 / 255.5 | 6.2–10.5 / 20.0–125.2 |
| OTLP batch processor only | 4.6 / 7.7 | 5.7–8.1 / 17.6–132.2 |
| local store and OTLP batch | 72.7 / 169.0 | 11.1–14.1 / 57.9–302.2 |
| `add_metric` per point | 6.0 / 8.2 | 3.6–3.7 / 26.9–54.0 |

In 1.x the store cost a span end about 80 µs, roughly twenty times the OTLP batch enqueue, because redaction, conversion and `json.dumps` ran on the hook's thread. 2.0 queues the span and does that work on the store's writer thread, so a span end with the store costs about what the batch enqueue costs. The work still happens (the benchmark checks the store holds its 1000 rows afterwards); it moved off the agent's thread. The p99 grows on a loaded machine because the writer thread competes for the GIL.

## Settings

```yaml
local_store:
  enabled: true          # false = no SQLite file is opened or written
  path: ""               # default $HERMES_HOME/hermes_otel_local.db
  max_rows: 1000         # per signal
  retention_hours: 168   # 0 = only the row cap
  mode: read_write       # read_only: the UI reads the file, nothing is written
  log_min_level: INFO    # floor for log records kept in the store
```

`local_store: false` is short for `enabled: false`. The 1.x keys (`dashboard_live`, `dashboard_live_max_spans`, `dashboard_live_retention_hours`, `logs.live_min_level`) and variables (`HERMES_OTEL_DASHBOARD_LIVE*`, `HERMES_OTEL_LIVE_DB`) are ignored with one warning naming the replacement; see [migrating to 2.0](/guides/migrating-to-2#the-local-store). Each key has an environment variable: `HERMES_OTEL_LOCAL_STORE_ENABLED`, `HERMES_OTEL_LOCAL_STORE_PATH`, `HERMES_OTEL_LOCAL_STORE_MAX_ROWS`, `HERMES_OTEL_LOCAL_STORE_RETENTION_HOURS`, `HERMES_OTEL_LOCAL_STORE_MODE`, `HERMES_OTEL_LOCAL_STORE_LOG_MIN_LEVEL`. `mode` follows [read and write modes](/configuration/read-write-modes); unset, it takes the top-level `mode`.

## Limits

- `max_rows` per signal: spans, metrics and logs are trimmed separately, so a chatty logger cannot evict spans. Host samples (CPU, GPU) have their own cap of 200 rows.
- Rows older than `retention_hours` are dropped.
- It is a recent-activity buffer, not a record. For history, configure a backend.

## How it differs from a backend

A backend is an OTLP destination with an endpoint: the plugin exports to it over the network, and the readers query it through an adapter. The local store is a file: the plugin writes rows into it directly, and the readers open it. It is therefore not an entry in `backends:`. It has the same status fields as a backend (enabled, mode, signals, rows, size, path) and is listed first among the destinations in `GET /settings` (`destinations`), `GET /about` and the About view of the Desktop page and the dashboard tab.

## When to turn it off

- You read only from a backend and want nothing extra on disk: `local_store: false`.
- The home is on a read-only or network filesystem where SQLite locking is unreliable.
- You want the smallest hook-path cost: the store adds a few microseconds per span end, see above.

With the store off and no backend, the plugin has nowhere to write and registers no hooks.
