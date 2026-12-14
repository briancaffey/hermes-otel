# Jaeger v1 (all-in-one)

[Jaeger](https://www.jaegertracing.io) (Apache-2.0) is the classic distributed
tracing UI. This folder runs `jaegertracing/all-in-one:1.76.0`, the last
release of the **v1** line. It serves the classic query API (`/api/traces`,
`/api/services`). For the current v2 binary see [`../jaeger-v2`](../jaeger-v2).
Plugin type: `jaeger`.

## Why pick it
- One tiny container (about 25 MB resident), in-memory storage, no login.
- The read adapter reads it, and reads v2 through `/api/v3` too (probed once
  per URL; `query_api: v1|v3` pins it).
- A plain span tree when you need no LLM-specific panels.

## Start / stop
```bash
docker compose -f docker-compose/jaeger/docker-compose.yaml up -d
docker compose -f docker-compose/jaeger/docker-compose.yaml down
```
UI: http://localhost:16686 (no login).

## Point hermes-otel at it
```yaml
backends:
  - type: jaeger
    endpoint: http://localhost:4318/v1/traces
    query_port: 16686           # read path (the default; shown for clarity)
```

## Verify
```bash
curl -s 'http://localhost:16686/api/traces?service=hermes-agent&limit=1' | head -c 400
```
Last checked on 2.0: 2026-12-14 (1.76.0). Results are on the
[Jaeger page](https://briancaffey.github.io/hermes-otel/backends/jaeger).

## Caveats
- Traces only; metrics and logs are off for the `jaeger` type.
- Binds **4318**, the same OTLP/HTTP port as LGTM; run one of the two.
- In-memory: everything is gone when the container stops.
