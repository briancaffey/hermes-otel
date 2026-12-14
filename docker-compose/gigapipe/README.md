# Gigapipe (formerly qryn)

[Gigapipe](https://github.com/metrico/gigapipe) (AGPL-3.0; `metrico/qryn`
redirects there) is a store on ClickHouse. OTLP **traces, metrics and logs**
come in on one port; the Tempo, Prometheus and Loki query APIs go out of the
same port. The plugin reads it with its LGTM read adapters plus a few
Gigapipe detours. Plugin type: `gigapipe`. Pinned: Gigapipe v5.7.0,
ClickHouse 24.9.3.128.

## Why pick it
- Two containers (Gigapipe about 16 MB, ClickHouse about 300 MB), no login.
- Grafana-compatible: point Grafana's Tempo, Prometheus and Loki data sources
  at the one port.
- A second implementation of the three Grafana APIs, useful for testing the
  read adapters.

## Start / stop
```bash
docker compose -f docker-compose/gigapipe/docker-compose.yaml up -d      # healthy in ~10 s
docker compose -f docker-compose/gigapipe/docker-compose.yaml down -v
```
UI: http://localhost:3110 (the built-in qryn-view, no login). Host port 3110
because LGTM's Loki owns 3100. ClickHouse is not published (8123 / 9000
belong to Uptrace).

## Point hermes-otel at it
```yaml
backends:
  - type: gigapipe
    endpoint: http://localhost:3110        # the type appends /v1/traces; metrics and logs derived
logs:
  capture: true
```
The banner reads `✓ Gigapipe at http://localhost:3110/v1/traces`. The read
adapter defaults every read API to the same origin (`prometheus_url`,
`loki_url` and `query_port` override).

## Verify
```bash
curl -s -G 'http://localhost:3110/api/search' --data-urlencode 'q={ nestedSetParent < 0 }' -d limit=5 | head -c 400
curl -s 'http://localhost:3110/api/v1/label/__name__/values' | head -c 400
curl -s -G 'http://localhost:3110/loki/api/v1/query_range' --data-urlencode 'query={service_name="hermes-agent"}' -d limit=3 -d direction=backward | head -c 400
```
Last checked on 2.0: 2026-12-14 (v5.7.0). Results are on the
[Gigapipe page](https://briancaffey.github.io/hermes-otel/backends/gigapipe).
Metrics arrive in Prometheus spelling (`hermes_token_usage_total`,
`…_seconds_sum` / `_count` / `_bucket`).

## Caveats
- **TraceQL `select()` returns no attributes**: a search answers one row per
  trace with an empty attribute list, so the adapter fetches each trace's
  detail. Without a TraceQL `q`, `/api/search` lists one row per *span*.
- **The trace detail is pre-1.0 OTLP JSON**: `instrumentationLibrarySpans`,
  every attribute a `stringValue`, no `kind` (every span reads back as
  `INTERNAL`), the resource reduced to `collector=gigapipe` with the service on
  each span's `serviceName`. The adapter reshapes it and converts the values.
- **Range-vector instant queries answer empty** (`hermes_token_usage_total[1h]`
  → no result), so the adapter reads counters with `query_range` at the 15 s
  rollup step and computes increases itself. PromQL is served from the
  `metrics_15s` rollup; raw samples live 7 days (`SAMPLES_DAYS`). Upstream bug
  [metrico/gigapipe#1027](https://github.com/metrico/gigapipe/issues/1027): a
  coarse, unaligned `query_range` can come back empty.
- **Delta metric points are rejected** one by one (`partial_success`). Keep the
  plugin's cumulative default.
- **Loki streams are labels only**: every attribute is a label with dots turned
  into underscores (`hermes_session_id`, `trace_id`, `span_id`), the level is a
  `level` label (no `severity_number`), and there is no scope label, so logs
  cannot be filtered or listed by logger.
- Trace ids come back upper-case from a tag search and lower-case from TraceQL;
  the adapter lower-cases and pads them.
- The ClickHouse user `gigapipe` / `gigapipe-local` is a local default.
