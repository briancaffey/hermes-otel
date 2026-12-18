# Maple Local

[Maple Local](https://maple.dev/local/) is one binary with an embedded
ClickHouse (chDB): traces, metrics, logs, errors, sessions and a service map
on one port. Source-available under **FSL-1.1-ALv2** (Apache-2.0 after two
years), not OSI open source. This folder builds an image from the GitHub
release tarball, pinned to **v0.6.4** (`MAPLE_VERSION`, amd64 and arm64).
Plugin type: `otlp`.

## Why pick it
- All three signals on the standard paths, no auth, one container, about
  340 MB resident.
- Bundled UI (`--offline`) and a SQL endpoint over the embedded ClickHouse.
- An AI trace index (model, tokens, cost, tool name columns).

## Start / stop
```bash
docker compose -f docker-compose/maple/docker-compose.yaml up -d --build
docker compose -f docker-compose/maple/docker-compose.yaml down -v
```
UI and OTLP/HTTP: http://localhost:4388 (no login).

## Point hermes-otel at it
```yaml
backends:
  - type: otlp
    name: maple
    endpoint: http://localhost:4388/v1/traces
logs:
  capture: true   # send Python log lines as OTel logs too
```

## Verify
```bash
curl -s -X POST http://localhost:4388/local/query -H 'content-type: application/json' \
  -d '{"sql":"SELECT SpanName, count(*) FROM traces GROUP BY 1"}'
curl -s -X POST http://localhost:4388/local/query -H 'content-type: application/json' \
  -d '{"sql":"SELECT count(*) FROM logs UNION ALL SELECT count(*) FROM metrics_histogram"}'
```
Verified 2026-12-14 (v0.6.4, hermes-otel 2.0 unreleased branch): four turns
stored 28 spans (the full 2.0 tree), 146 logs, 106 sum and 100 histogram
metric rows.

## Caveats
- The binary loads `libchdb.so` from beside itself; the Dockerfile installs
  both into `/root/.maple/bin` as the upstream installer does. Without the
  library it loops on "libchdb not found".
- `--host 0.0.0.0` is required in a container and, per Maple, exposes
  unauthenticated ingest and queries. Fine on a laptop, not on a shared host;
  Maple prints an open-access warning at start.
- The `ai_trace_index` view was still empty 6 s after ingest; whether Maple's
  AI views read the plugin's attributes is unverified.
- Column names are PascalCase (`TraceId`, `SpanName`, `ServiceName`).
