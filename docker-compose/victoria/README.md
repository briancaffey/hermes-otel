# VictoriaTraces + VictoriaLogs + VictoriaMetrics

The [VictoriaMetrics](https://docs.victoriametrics.com) family (Apache-2.0)
covers the three signals with three single-binary stores, each taking
OTLP/HTTP directly: [VictoriaTraces](https://docs.victoriametrics.com/victoriatraces/)
v0.13.0 (pre-1.0), [VictoriaLogs](https://docs.victoriametrics.com/victorialogs/)
v1.56.0 and [VictoriaMetrics](https://docs.victoriametrics.com/victoriametrics/single-server-victoriametrics/)
v1.158.0. The read adapter uses VictoriaTraces' Jaeger API, VictoriaMetrics'
Prometheus API and VictoriaLogs' LogsQL. Plugin type: `victoria`.

## Why pick it
- Three small containers (about 35 MB resident in total), no login.
- All three signals, each in its own store, all three read back.
- MetricsQL, `vmui`, and a `-retentionPeriod` per store.

## Start / stop
```bash
docker compose -f docker-compose/victoria/docker-compose.yaml up -d
docker compose -f docker-compose/victoria/docker-compose.yaml down -v
```
UIs (no login): traces http://localhost:10428/select/vmui, logs
http://localhost:9428/select/vmui/, metrics http://localhost:8428/vmui. Each
store answers `GET /health` with `OK` within seconds. The images have no
shell, so Compose cannot health-check them.

## Point hermes-otel at it
```yaml
backends:
  - type: victoria
    endpoint: http://localhost:10428          # VictoriaTraces → /insert/opentelemetry/v1/traces
    metrics_endpoint: http://localhost:8428   # VictoriaMetrics → /opentelemetry/v1/metrics
    logs_endpoint: http://localhost:9428      # VictoriaLogs → /insert/opentelemetry/v1/logs
logs:
  capture: true   # send Python log lines as OTel logs too
```
The banner reads `✓ Victoria at http://localhost:10428/insert/opentelemetry/v1/traces`.
A signal whose store is not named is off.

## Verify
```bash
curl -s 'http://localhost:10428/select/jaeger/api/traces?service=hermes-agent&limit=5' | head -c 400
curl -s 'http://localhost:8428/api/v1/label/__name__/values' | head -c 400
curl -s -X POST http://localhost:9428/select/logsql/query -d 'query=*' -d 'limit=3' -d 'start=1h' -d 'end=now'
```
Verified 2026-12-14 (the versions above, hermes-otel 2.0 unreleased branch):
four turns, the full 2.0 tree; token totals, 8 model calls and 4 tool calls
equal the local store; log lines per turn equal; every read-adapter check
passed. Metrics appear about 30 s after export.

## Caveats
- **VictoriaTraces is pre-1.0**: on-disk structures and API endpoints may
  change. Run `down -v` when you bump it.
- **Metric names:** VictoriaMetrics runs with
  `-opentelemetry.usePrometheusNaming`, so names become
  `hermes_token_usage_total` / `…_seconds_sum`, the spelling the Prometheus
  reader and the LGTM stack use. Without the flag the dotted OTel names stay.
- **Every Jaeger tag is a string** in VictoriaTraces (`"23571"`, `"false"`);
  the OTLP status is an `error` tag and the kind a `span.kind` tag. The adapter
  converts values back and reads the status from `error`.
- **Log streams:** VictoriaLogs keys streams on every resource attribute, and
  `service.instance.id` changes with each Hermes process. The `victoria` type
  sends `VL-Stream-Fields: service.name` so one stream holds the service;
  `headers:` overrides it. Field names keep their dots (`scope.name`,
  `hermes.session_id`).
- A 30 s `-search.latencyOffset` on VictoriaMetrics and VictoriaTraces delays
  the newest samples; a one-shot run shows up half a minute later.
- Limits: VictoriaMetrics 40 labels per series and 4096-character label
  values; VictoriaLogs and VictoriaTraces 1000 fields per line; VictoriaTraces
  `-search.maxTraces` 1000.
- No "open in" link per trace: vmui's Trace Explorer has no documented deep
  link. `ui_url` only points the Settings card's backend name at vmui.
- Ports 10428 / 9428 / 8428 are upstream's and collide with nothing else here.
