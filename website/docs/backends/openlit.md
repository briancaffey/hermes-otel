---
sidebar_position: 28
title: "OpenLIT"
description: "Send Hermes traces, metrics and logs to a self-hosted OpenLIT (ClickHouse, GenAI-semconv views) over OTLP/HTTP."
---

# OpenLIT

[OpenLIT](https://github.com/openlit/openlit) (Apache-2.0) is a self-hosted, OpenTelemetry-native LLM observability platform: one app container (UI and OTLP receiver) plus ClickHouse, about 560 MB resident. It reads the `gen_ai.*` attributes the plugin emits. A Helm chart exists for Kubernetes.

| `type:` | `openlit` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/openlit/`: OpenLIT 2.2.0, ClickHouse 24.4.4.113 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **OpenLIT 2.2.0 with ClickHouse 24.4.4.113.** Read back: ClickHouse SQL: 28 spans (the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record), 147 log records, 123 sum and 118 histogram metric rows (for example `hermes.model.usage`).
:::

## Quick start

Start the bundled stack (UI on 3010, OTLP/HTTP on 4338, so it coexists with the repo's other stacks):

```bash
docker compose -f docker-compose/openlit/docker-compose.yaml up -d
```

Add the backend:

```yaml
backends:
  - type: openlit
    endpoint: http://localhost:4338      # the OTLP/HTTP receiver (4318 inside the container)
logs:
  capture: true   # send Python log lines as OTel logs too
```

The startup log shows `✓ OpenLIT at http://localhost:4338/v1/traces`. Open `http://localhost:3010` (login `user@openlit.io` / `openlituser`). The turn is under Traces; token and cost metrics are on the dashboard.

For another deployment, point `endpoint` at its OTLP/HTTP receiver, usually `http://<host>:4318`.

`type: openlit` normalises the endpoint to the traces URL (a base URL gets `/v1/traces`, a `/v1/metrics` or `/v1/logs` URL is rewritten), derives the metrics and logs URLs, sends the optional key as `Authorization: Bearer <key>` and turns all three signals on. The [generic OTLP](/backends/otlp) type also works with a hand-written endpoint.

## Configuration reference

| Field | Meaning |
|---|---|
| `endpoint` | **Required.** OpenLIT's OTLP/HTTP base, e.g. `http://localhost:4338` (bundled stack) or `http://<host>:4318`. Also `OTEL_OPENLIT_ENDPOINT`. |
| `api_key` / `api_key_env` | Optional API key, sent as `Authorization: Bearer <key>`. Scopes ingest to an organisation, project and environment. Without it data lands in the deployment's `INIT_DB_*` defaults, which suits a local stack. Falls back to `OTEL_OPENLIT_API_KEY`, then `OPENLIT_API_KEY`. |
| `metrics` / `logs` / `traces` | Per-signal switches. All on by default. |
| `headers` | Extra headers, merged on top of the generated ones. |

No metric-temporality preset: OpenLIT stores the plugin's cumulative sums and histograms as sent.

## Single backend (env vars)

Without a `backends:` list, the plugin picks OpenLIT when `OTEL_OPENLIT_ENDPOINT` is set. A key alone never turns export on, because there is no default host.

```bash
export OTEL_OPENLIT_ENDPOINT=http://localhost:4338
# export OTEL_OPENLIT_API_KEY=...     # optional
export OTEL_PROJECT_NAME=hermes-otel-openlit
```

## Check the data

Count what arrived in the stack's ClickHouse:

```bash
docker exec hermes-otel-openlit-clickhouse clickhouse-client --user default --password OPENLIT -d openlit -q "
SELECT 'spans', count() FROM otel_traces
UNION ALL SELECT 'logs', count() FROM otel_logs
UNION ALL SELECT 'sum metrics', uniqExact(MetricName) FROM otel_metrics_sum
UNION ALL SELECT 'histogram metrics', uniqExact(MetricName) FROM otel_metrics_histogram"
```

Log records carry the turn's `TraceId` and the `hermes.session_id` attribute. With `HERMES_OTEL_DEBUG=true` the debug log shows `export OpenLIT: N span(s) -> SUCCESS` and `export OpenLIT logs: N record(s) -> SUCCESS` per batch.

OpenLIT's GPU and coding-agent views were not checked.

## Caveats

- **Collector config mount.** Up to 2.1.0 the image ran an embedded Collector that read `/etc/otel/otel-collector-config.yaml`; without the mount nothing listened on 4318. 2.2.0 has its own OTLP receiver and the mount is unused. The bundled compose file still mounts it.
- **The UI port does not take OTLP** (checked on 2.1.0: a POST to the UI port's `/v1/traces` answers 404). Use the OTLP port (4318 in the container, 4338 on the host).
- **Ports.** Upstream publishes 3000, 4317 and 4318, which collide with Langfuse, Grafana, LGTM, Jaeger and SigNoz. The bundled stack uses 3010 / 4337 / 4338 (`OPENLIT_UI_PORT`, `OPENLIT_OTLP_GRPC_PORT`, `OPENLIT_OTLP_HTTP_PORT`).
- The UI logs `Unknown table … otel_traces` until the first span creates the tables. Harmless.
- No read adapter: read the data in OpenLIT's UI, or use the local store.

## Troubleshooting

- **`openlit requires endpoint`**: no `endpoint:` and no `OTEL_OPENLIT_ENDPOINT`. There is no default host.
- **`connection reset by peer` on every export**: the stack is still starting, or (2.1.0 and older) the Collector config is not mounted. `docker compose … ps` should show `hermes-otel-openlit` healthy.
- **`401` / `403`**: the deployment sets `OTLP_REQUIRE_API_KEY=true`. Create an API key in the OpenLIT UI and set `api_key_env`.
