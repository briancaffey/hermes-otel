# Jaeger v2

The OpenTelemetry-Collector-based [Jaeger v2](https://www.jaegertracing.io)
binary (`jaegertracing/jaeger`, Apache-2.0), which the official Helm chart
deploys. Traces only, in-memory. Plugin type: `jaeger`. Pinned:
`jaegertracing/jaeger:2.23.0`.

## Why pick it
- Same UI as v1, current release line.
- Exercises the read adapter's v3 path: v2 serves only `/api/v3/...`, which
  the adapter detects.
- Runs next to the v1 stack (different host ports).

## Start / stop
```bash
docker compose -f docker-compose/jaeger-v2/docker-compose.yaml up -d
docker compose -f docker-compose/jaeger-v2/docker-compose.yaml down
```
UI: http://localhost:16696 (no login).

## Point hermes-otel at it
```yaml
backends:
  - type: jaeger
    endpoint: http://localhost:4368/v1/traces
    query_port: 16696           # read path; without it the read adapter asks 16686, the v1 stack's port
```

## Verify
```bash
curl -s http://localhost:16696/api/v3/services
curl -s 'http://localhost:16696/api/v3/traces?query.service_name=hermes-agent&query.start_time_min=2026-01-01T00:00:00Z&query.start_time_max=2027-01-01T00:00:00Z' | head -c 400
```
Last checked on 2.0: 2026-12-14 (2.23.0). Results are on the
[Jaeger page](https://briancaffey.github.io/hermes-otel/backends/jaeger).

## Caveats
- `/api/services` and `/api/traces` are **404** on 16686; only `/api/v3/...`
  (the v3 QueryService's gRPC gateway, OTLP-JSON shaped) answers. The read
  adapter probes for it once per query URL; `query_api: v3` pins it.
- In-memory storage; traces are lost on restart.
- Traces only.
