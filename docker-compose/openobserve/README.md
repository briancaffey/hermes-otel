# OpenObserve

One container, `public.ecr.aws/zinclabs/openobserve:v1.2.0`: an OTel-native
platform (Rust) that takes traces, metrics and logs on one port and stores them
on disk (S3 in production). No ClickHouse, Postgres or Kafka.

## Start

```bash
# from the plugin root
docker compose -f docker-compose/openobserve/docker-compose.yaml up -d
# http://localhost:5080, seeded admin:
#   root@example.com / Complexpass#123
```

```yaml
backends:
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    user: root@example.com
    password_env: OPENOBSERVE_PASSWORD
    # stream_name: default          # optional; defaults to "default"

logs:
  capture: true   # send Python log lines as OTel logs too
```

```bash
export OPENOBSERVE_PASSWORD='Complexpass#123'
```

The plugin builds the HTTP Basic header from `user` + `password` and sends
`stream-name: default`. After a Hermes restart the startup log shows
`[hermes-otel] ✓ OpenObserve at http://localhost:5080/api/default/v1/traces`.

## Paths

OTLP is per organization and per signal: `/api/<org>/v1/traces`,
`/api/<org>/v1/metrics`, `/api/<org>/v1/logs`. Give the traces URL; the plugin
derives the other two by swapping the last segment. This compose uses the
`default` org; for another org, put its name in the URL.

## In the UI

- **Traces** tab: search by service, span name, attributes.
- **Metrics** tab: the `hermes_*` metrics (sessions, tokens, tool durations).
- **Logs** tab: with log capture on, each record carries the active span's
  `trace_id` / `span_id`; click through to the trace.

## Ports

| Port | Purpose |
|---|---|
| 5080 | UI and OTLP/HTTP: **the plugin exports here** |
| 5081 | OTLP/gRPC (unused by the plugin) |

No collision with any other stack here.

## Stop

```bash
docker compose -f docker-compose/openobserve/docker-compose.yaml down -v   # -v drops the volume
```

The compose runs standalone disk mode (named volume `oo_data`). For
production use the HA mode (S3, etcd, Postgres):
https://openobserve.ai/docs/ha_and_production/.

## Quirks
- Org in the URL path, stream in a `stream-name` header, HTTP Basic auth. A
  wrong path 404s silently; a bad stream name is a 400. `type: openobserve`
  builds all of it from `user` / `password` / `stream_name`.
- Attribute names are flattened with underscores on storage
  (`llm.model_name` → `llm_model_name`), irreversibly; the read adapter maps
  them back.
- A query naming a column the stream has never seen is a 400, so the adapter
  answers an events query before the first event with an empty result. The
  parent-span column has had three names across builds.
- Each OTLP metric is its own stream; `_total` is dropped and histograms are
  split into `_sum` / `_count` / `_bucket` streams.

Cross-backend comparison: [`../QUIRKS.md`](../QUIRKS.md).
