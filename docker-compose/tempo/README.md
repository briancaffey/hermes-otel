# Grafana Tempo

[Grafana Tempo](https://grafana.com/oss/tempo/) (AGPL-3.0) as a standalone
trace store, with Grafana for the UI: `grafana/tempo:3.1.2` (local-disk
storage) and `grafana/grafana:13.4.0` (Tempo datasource provisioned), trimmed
from Tempo's upstream `example/docker-compose/single-binary`. Plugin type:
`tempo`. For traces, metrics and logs in Grafana use [`../lgtm`](../lgtm).

## Why pick it
- Exactly what `type: tempo` targets, without the LGTM extras.
- TraceQL search in Grafana Explore; the span tree shows every attribute.
- About 260 MB resident.

## Start / stop
```bash
docker compose -f docker-compose/tempo/docker-compose.yaml up -d
docker compose -f docker-compose/tempo/docker-compose.yaml down -v
```
Grafana: http://localhost:3020 (anonymous admin) → Explore → Tempo.
Tempo API: http://localhost:3210.

## Point hermes-otel at it
```yaml
backends:
  - type: tempo
    endpoint: http://localhost:4358/v1/traces
    query_port: 3210                         # read adapter: Tempo's API on this stack
    ui_url: http://localhost:3020/explore    # read adapter: trace links into Grafana
```

## Verify
```bash
curl -s 'http://localhost:3210/api/search?q=%7Bresource.service.name%3D%22hermes-agent%22%7D&limit=5'
curl -s http://localhost:3210/api/v2/traces/<trace id>
```
Verified 2026-12-14 (Tempo 3.1.2, Grafana 13.4.0, hermes-otel 2.0 unreleased
branch): four turns, the full 2.0 tree.

## Caveats
- Traces only. The metrics-generator is removed from the config because it
  needs a Prometheus to remote-write to.
- Search catches up **20-30 s** after export; an immediate query returns `[]`.
- Tempo truncates attribute values at **2048 bytes** by default, which cuts
  `gen_ai.input.messages` under `content_capture: full` (the log says
  `attributes truncated`). `tempo.yaml` here sets
  `distributor.max_attribute_bytes: 131072`; do the same on your own Tempo.
- Host ports are moved (3020 / 3210 / 4358) so the stack runs next to LGTM,
  which owns 3000 / 3200 / 4318.
