# GreptimeDB (standalone)

[GreptimeDB](https://github.com/GreptimeTeam/greptimedb) (Apache-2.0) is a
single-binary observability database. Traces, metrics and logs arrive over
OTLP/HTTP under `/v1/otlp`, land in SQL tables, and come back through SQL,
PromQL and a Jaeger-compatible API, all on one HTTP port. Plugin type:
`greptime`. Pinned: `greptimedb:v1.3.2`. The plugin writes and reads the
`greptime_trace_v1` model; the opt-in `greptime_trace_v2` model (a separate
table) is not read.

## Why pick it
- One container, about 95 MB resident after a turn, no login.
- All three signals, and the read adapter reads all three (traces through
  `/v1/jaeger`, metrics and logs through SQL).
- Span attributes are real columns (`span_attributes.gen_ai.usage.input_tokens`)
  and each metric is a table, so plain SQL answers "how many tokens did this
  session use".

## Start / stop
```bash
docker compose -f docker-compose/greptime/docker-compose.yaml up -d
docker compose -f docker-compose/greptime/docker-compose.yaml down -v
```
UI: http://localhost:4398/dashboard (no login). Healthy about 10 s after start.
Host port **4398** (upstream 4000): a Node dev server on `[::1]:4000` makes
`localhost:4000` hang while the container answers on 127.0.0.1.

## Point hermes-otel at it
```yaml
backends:
  - type: greptime
    endpoint: http://localhost:4398        # the type appends /v1/otlp/v1/traces
logs:
  capture: true
```
The banner reads `✓ GreptimeDB at http://localhost:4398/v1/otlp/v1/traces`. The
type sends `X-Greptime-Pipeline-Name: greptime_trace_v1` on traces **only**
(GreptimeDB rejects traces without it and logs with it), `X-Greptime-DB-Name`
from `db:` when set, and Basic auth from `user` / `password` when the server
runs a user provider.

## Verify
```bash
curl -s -X POST --data-urlencode "sql=SELECT span_name, parent_span_id, duration_nano FROM opentelemetry_traces ORDER BY timestamp" \
  'http://localhost:4398/v1/sql?db=public'
curl -s -X POST --data-urlencode "sql=SELECT count(*) FROM opentelemetry_logs" 'http://localhost:4398/v1/sql?db=public'
curl -s 'http://localhost:4398/v1/prometheus/api/v1/label/__name__/values'
curl -s 'http://localhost:4398/v1/jaeger/api/traces?service=hermes-agent&limit=5' | head -c 400
```
Last checked on 2.0: 2026-12-14 (v1.3.2). Results are on the
[GreptimeDB page](https://briancaffey.github.io/hermes-otel/backends/greptime).

## Caveats
- **Traces need the pipeline header.** `POST /v1/otlp/v1/traces` without
  `X-Greptime-Pipeline-Name: greptime_trace_v1` is `400 Pipeline is required
  for this API`; the same header on `/v1/otlp/v1/logs` is `400 Unsupported
  pipeline for logs`. A generic `otlp` entry cannot do this (one header set
  for all signals).
- **Attributes are columns.** Every new attribute key adds a column to
  `opentelemetry_traces` (quote them in SQL: `"span_attributes.tool.name"`).
  `Int64` may widen to `Float64` when a later value is fractional. The trace
  table is partitioned 16 ways on the first character of `trace_id`.
- **Metrics in Prometheus spelling**: dots become underscores, counters get
  `_total`, histograms split into `_sum` / `_count` / `_bucket` tables with
  `greptime_timestamp` (ms) and `greptime_value`. A range-vector instant query
  (`name[1h]`) answers an empty body, so the adapter reads raw samples with
  SQL. **Exponential histograms are rejected**; keep
  `metrics_histogram: explicit`.
- `/v1/jaeger/api/traces?limit=N` keeps N arbitrary traces, not the newest;
  the adapter over-fetches (`search_fetch`, default 500) and cuts the page.
- No retention by default: add `x-greptime-hints: ttl=7d` under `headers:` to
  age data out, or `down -v`.
- The embedded dashboard has no documented deep link to one trace, so there is
  no per-trace "open in" link (`ui_url` only sets the settings link).
