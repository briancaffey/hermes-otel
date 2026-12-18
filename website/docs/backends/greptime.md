---
sidebar_position: 10
title: "GreptimeDB"
description: "Send Hermes traces, metrics and logs to GreptimeDB: OTLP in, SQL, PromQL and a Jaeger-compatible API out, all three read back by the read adapter."
---

# GreptimeDB

[GreptimeDB](https://github.com/GreptimeTeam/greptimedb) (Apache-2.0) is a single-binary observability database. It takes all three signals over OTLP/HTTP under `/v1/otlp`, stores them as SQL tables, and serves SQL, PromQL and a Jaeger-compatible API on the same HTTP port. It also runs on Helm and GreptimeCloud; no account needed locally.

| `type:` | `greptime` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | traces, metrics, logs |
| Compose stack | `docker-compose/greptime/`: GreptimeDB v1.3.2 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **GreptimeDB v1.3.2.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; metrics: token totals, 8 model calls and 4 tool calls equal the local record; logs: line count per turn equal. Dashboard adapter: every check passed.
:::

## Quick start

```bash
docker compose -f docker-compose/greptime/docker-compose.yaml up -d
```

The origin is enough; the type adds the OTLP prefix:

```yaml
backends:
  - type: greptime
    endpoint: http://localhost:4398        # the bundled stack; upstream listens on 4000
logs:
  capture: true
```

The startup banner reads `✓ GreptimeDB at http://localhost:4398/v1/otlp/v1/traces`. GreptimeDB's own Traces, Logs and Metrics views are at http://localhost:4398/dashboard. Or query it:

```bash
curl -s -X POST --data-urlencode "sql=SELECT span_name, duration_nano FROM opentelemetry_traces ORDER BY timestamp" \
  'http://localhost:4398/v1/sql?db=public'
```

## What `type: greptime` does

The signals need different headers. A trace batch without `X-Greptime-Pipeline-Name: greptime_trace_v1` gets `400 Pipeline is required for this API`; a log batch with it gets `400 Unsupported pipeline for logs`. The generic `otlp` type sends one header set to every signal, so it cannot drive GreptimeDB. `type: greptime`:

1. Completes `endpoint` to `<origin>/v1/otlp/v1/traces` (a bare origin, the `/v1/otlp` prefix or any full signal URL works) and derives the metrics and logs URLs.
2. Sends the pipeline header on traces only, `X-Greptime-DB-Name` on every signal when `db` is set, and Basic auth when `user` and `password` resolve.
3. Turns all three signals on, cumulative metrics (GreptimeDB stores cumulative and delta points as sent; no temporality preset).
4. Enables the read adapter: traces through the Jaeger-compatible API, metrics and logs through SQL.

## Configuration reference

| Field | Meaning |
|---|---|
| `endpoint` | **Required.** GreptimeDB HTTP origin: `http://localhost:4398` (bundled stack) or `http://<host>:4000`. Also `OTEL_GREPTIME_ENDPOINT` |
| `db` / `db_env` | Database for all three signals (`X-Greptime-DB-Name`; falls back to `OTEL_GREPTIME_DB`). Unset: the server default, `public`. Reads use the same database |
| `user` / `user_env`, `password` / `password_env` | Basic auth, for a server started with `--user-provider` (falls back to `OTEL_GREPTIME_USER` / `OTEL_GREPTIME_PASSWORD`). Not sent when either is missing |
| `headers` | Extra headers on every signal, e.g. `x-greptime-hints: ttl=7d`. A `X-Greptime-Pipeline-Name` here replaces the default trace pipeline and goes on traces only |
| `metrics` / `logs` / `traces` | Per-signal switches; all on by default |
| `query_port`, `query_path`, `search_fetch`, `logs_table`, `metrics_match`, `service_name` | Read path, see [Read adapter](#read-adapter) |

GreptimeDB rejects exponential histograms: keep the default `metrics_histogram: explicit`.

## Single backend (env vars)

```bash
export OTEL_GREPTIME_ENDPOINT=http://localhost:4398
# export OTEL_GREPTIME_DB=public
export OTEL_PROJECT_NAME=hermes-otel-greptime
```

## What you'll see

- **Traces**: one row per span in `opentelemetry_traces`. Every attribute is a column (`"span_attributes.gen_ai.usage.input_tokens"`, quoted in SQL because of the dots). `parent_span_id` is null on the root; also `span_kind`, `span_status_code`, `duration_nano`, `span_events` as JSON. `opentelemetry_traces_services` and `_operations` feed the Jaeger-compatible API.
- **Metrics**: one table per metric in Prometheus spelling (`hermes_token_usage_total`, `gen_ai_client_token_usage_sum` / `_count` / `_bucket`). `greptime_timestamp` in ms, `greptime_value`, one TAG column per label (`model`, `token_type`, `service_instance_id`, …).
- **Logs**: `opentelemetry_logs` with `timestamp` (ns), `severity_text` / `severity_number`, `body`, `scope_name` (the Python logger), `trace_id` and `span_id` for records written inside a span, and `log_attributes` as JSON (`hermes.session_id`, `code.file.path`, …).

## Read adapter

Hermes Desktop and the other readers use the port the plugin writes to:

- **Traces**: the Jaeger-compatible API under `/v1/jaeger` (`query_path`), Jaeger v1 grammar (`service` required, `operation` exact, `tags` as JSON, `start` / `end` in µs, `minDuration` with a unit). Every search names a service: `service_name`, else the `service.name` the plugin exports under. `limit=N` keeps N arbitrary traces, not the newest, so the adapter fetches `search_fetch` (default 500) and cuts the page itself.
- **Metrics**: SQL on the metric tables, raw samples with a five-minute look-behind, turned into per-bucket increases counting the first sample. (GreptimeDB's PromQL answers a range-vector instant query with an empty body, so raw samples need SQL.) `group_by` names an attribute; its column is the dotted name with underscores. The metric list comes from PromQL's `label/__name__/values`, narrowed by `metrics_match`.
- **Logs**: SQL on `opentelemetry_logs` (`logs_table`), filtered by trace, span, logger, severity, text, session and event. Session and event use `json_get_string(log_attributes, '["hermes.session_id"]')`: a bracket path, because a dotted path would descend into nested objects.
- The trace search cannot express `status = ok` or free text (the Jaeger grammar has no negative match and no body search).
- No per-trace "open in" link: the embedded UI has no documented deep link. `ui_url` only sets the link to the UI.

## Caveats

- **Trace pipeline version.** GreptimeDB 1.3 also has `greptime_trace_v2` (opt-in, separate table). The type sends `greptime_trace_v1`. Pin the image.
- **The schema grows with attributes.** Each new attribute key becomes a column; `Int64` may widen to `Float64`. Mind this on a long-lived shared instance.
- **No retention by default.** Add `x-greptime-hints: ttl=7d` under `headers:`, or `down -v`.
- **Port.** The bundled stack publishes 4398, not 4000: a dev server on `[::1]:4000` makes `localhost:4000` hang while the container answers on `127.0.0.1`.
- Exponential histograms are rejected. Delta points are stored without conversion, so keep the cumulative default.
- About 95 MB resident.

## Troubleshooting

- **`greptime requires endpoint`**: no `endpoint:` and no `OTEL_GREPTIME_ENDPOINT`. There is no default host.
- **`400 Pipeline is required for this API`** in the debug log: the entry is `type: otlp`, or a `headers:` block replaced `X-Greptime-Pipeline-Name` with a pipeline GreptimeDB does not know.
- **`400 Unsupported pipeline for logs`**: the trace pipeline header reached `/v1/otlp/v1/logs`, because it is under `headers:` (entry headers go to every signal). Remove it; `type: greptime` sends it on traces by itself.
- **Metrics view empty**: metric tables are created on the first export, and a one-shot run exports once at exit. Widen the time window.
