# OpenLIT

[OpenLIT](https://github.com/openlit/openlit) (Apache-2.0) is an OTel-native
LLM observability stack: ClickHouse 24.4.4.113 plus one app container
(`ghcr.io/openlit/openlit:2.2.0`) with the UI and OTLP ingest. It stores all
three signals from the standard `/v1/*` paths. Plugin type: `openlit`.

## Why pick it
- Traces, metrics and logs, no auth locally.
- Reads the plugin's GenAI attributes (`gen_ai.request.model`,
  `gen_ai.usage.*`, `gen_ai.tool.*`); coding-agent and GPU views.
- Two containers, about 560 MB resident.

## Start / stop
```bash
docker compose -f docker-compose/openlit/docker-compose.yaml up -d
docker compose -f docker-compose/openlit/docker-compose.yaml down -v
```
UI: http://localhost:3010, `user@openlit.io` / `openlituser` (upstream default).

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
- 2.2.0 runs its own OTLP receiver. The mounted `otel-collector-config.yaml`
  is unused with it; it is needed only for images up to 2.1.0, whose embedded
  Collector read it (without it nothing listened on 4317/4318).
- The UI logs `Unknown table … otel_traces` until the first span creates the
  tables; harmless.
- `TELEMETRY_ENABLED` is `false` here (upstream defaults it on).
- ClickHouse ports are not published, to avoid 8123/9000 collisions with the
  Uptrace stack.
