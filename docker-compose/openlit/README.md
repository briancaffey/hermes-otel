# OpenLIT

[OpenLIT](https://github.com/openlit/openlit) (Apache-2.0) is an OTel-native LLM
observability stack: ClickHouse plus one app container with the UI and OTLP
ingest. It is the only candidate from #232 that stores **all three signals** on
the standard `/v1/*` paths. Plugin type: `openlit` (since hermes-otel 1.23, #222).

## Why pick it
- Traces, metrics and logs with zero auth for local use.
- Reads the GenAI semconv the plugin emits (`gen_ai.request.model`,
  `gen_ai.usage.*`, `gen_ai.tool.*`) and has coding-agent and GPU views.
- Two containers, about 560 MB resident.

## Start / stop
```bash
docker compose -f docker-compose/openlit/docker-compose.yaml up -d
docker compose -f docker-compose/openlit/docker-compose.yaml down -v
```
UI: http://localhost:3010 — `user@openlit.io` / `openlituser` (upstream default).

## Point hermes-otel at it
```yaml
backends:
  - type: openlit
    endpoint: http://localhost:4338
    # api_key_env: OTEL_OPENLIT_API_KEY   # optional org/project scoping (Bearer header)
logs:
  capture: true   # send Python log lines as OTel logs too
```

## Verify
```bash
docker exec hermes-otel-openlit-clickhouse clickhouse-client --user default --password OPENLIT -d openlit \
  -q "SELECT 'traces',count() FROM otel_traces UNION ALL SELECT 'logs',count() FROM otel_logs UNION ALL SELECT 'hist',count() FROM otel_metrics_histogram"
```
Verified 2026-12-14 (2.2.0, hermes-otel 2.0 unreleased branch): four turns
stored 28 spans, 147 logs, 123 sum and 118 histogram metric rows.

## Caveats
- **The mounted `otel-collector-config.yaml` was required up to 2.1.0**: that
  image ran an embedded Collector that read it, and without the mount nothing
  listened on 4317/4318. 2.2.0 (pinned since 2026-12-14) runs its own
  `otlp-receiver` instead and took all three signals; the mount is now unused.
- The UI logs `Unknown table … otel_traces` errors until the first span creates
  the tables; harmless.
- `TELEMETRY_ENABLED` is forced to `false` here (upstream defaults it on).
- ClickHouse ports are not published to avoid 8123/9000 collisions with the
  Uptrace stack.
