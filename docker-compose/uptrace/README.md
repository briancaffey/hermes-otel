# Uptrace

Self-hosted, all three signals in one UI: `uptrace/uptrace:2.2.0` on
ClickHouse 26.3.77.6, Postgres 17.12 and Redis 7.4.12. Uptrace takes OTLP/HTTP
and OTLP/gRPC directly, no Collector in between. Auth is a per-project DSN,
sent in the `uptrace-dsn` header. Plugin type: `uptrace`.

## Start

```bash
# from the plugin root
docker compose -f docker-compose/uptrace/docker-compose.yaml up -d
# about 20 s for the schemas; then http://localhost:14318
#   admin@uptrace.local / admin
```

```yaml
backends:
  - type: uptrace
    endpoint: http://localhost:14318/v1/traces
    dsn: http://project1_secret@localhost:14318?grpc=14317

logs:
  capture: true   # send Python log lines as OTel logs too
```

The `dsn` matches the seed data in `uptrace.yml` (project `hermes-agent` in org
`hermes-otel`, token `project1_secret`). To rotate it, edit `uptrace.yml`,
restart the stack and update `hermes_otel.yaml`. After a Hermes restart the
log shows `[hermes-otel] ✓ Uptrace at http://localhost:14318/v1/traces`.

Verified 2026-12-14 (2.2.0, hermes-otel 2.0 unreleased branch): the read
adapter passed 41 of 42 checks; metric totals read 6 of 9 model calls (open).

## In the UI

- **Spans** and **Traces** pages: every attribute is searchable
  (OpenInference, GenAI, `hermes.*`); group by `llm.model_name`,
  `openinference.span.kind`, ...
- **Metrics:** PromQL over `hermes_session_count_total`,
  `hermes_token_usage_total`, the tool-duration histogram.
- **Logs:** with log capture on, each record carries `trace_id` / `span_id`;
  click through to the trace.

## Ports

| Port | Service | Purpose |
|---|---|---|
| 5432 | Postgres | Uptrace metadata |
| 8123 | ClickHouse | HTTP query API |
| 9000 | ClickHouse | native protocol |
| 14317 | Uptrace | OTLP/gRPC |
| 14318 | Uptrace | UI and OTLP/HTTP: **the plugin exports here** |

5432 collides with a host PostgreSQL (stop it or remap to
`ports: ["5433:5432"]`); 8123 / 9000 with any other published ClickHouse.
14318 avoids the 4318 that LGTM and Jaeger use.

## Stop

```bash
docker compose -f docker-compose/uptrace/docker-compose.yaml down      # keep data
docker compose -f docker-compose/uptrace/docker-compose.yaml down -v   # full reset; seed data re-applied on next up
```

The compose here is trimmed from upstream's `example/docker/docker-compose.yml`,
which adds Grafana, Prometheus, Mailpit, Vector, otelcol, node_exporter and
TLS certs. It boots in about 20 s instead of 60 s. For the full example, clone
github.com/uptrace/uptrace.

## Quirks
- Auth is a **DSN** in the `uptrace-dsn` header, not a key; `type: uptrace`
  takes `dsn` / `dsn_env` and never parses it.
- Metrics are sent as **delta** (type preset).
- Reading back needs a **user** token (`user_token_env`), not the project
  token in the DSN. The API differs between 2.0, 2.1 and 2.2; the adapter
  probes it once per process. 2.2 list rows carry `startTime`, and 2.2 refuses
  `_trace_id in (...)`, so the adapter sends `or` terms.
- Uptrace writes its own spans and log lines into the same project, so the
  adapter pins queries to the agent's service name (`service_name: off` lifts
  the pin).
- Counters are forward-filled, and a histogram's `count($m)` is the number of
  samples, not observations; the adapter computes increases and counts itself.

Cross-backend comparison: [`../QUIRKS.md`](../QUIRKS.md).
