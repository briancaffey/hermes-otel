---
sidebar_position: 16
title: "Grafana Tempo"
description: "Send Hermes traces to a standalone Grafana Tempo, locally or on Grafana Cloud."
---

# Grafana Tempo

[Grafana Tempo](https://grafana.com/oss/tempo/) is Grafana Labs' open-source trace store, run locally or on Grafana Cloud (free tier). It takes OTLP/HTTP natively; the UI is Grafana. For traces, metrics and logs in one container, use [LGTM](/backends/lgtm) instead.

| `type:` | `tempo` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | traces; metrics and logs with `prometheus_url` / `loki_url` |
| Compose stack | `docker-compose/tempo/`: Tempo 3.1.2, Grafana 13.4.0 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Tempo 3.1.2 with Grafana 13.4.0.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; span kinds kept. Dashboard adapter: the span tree matches, but trace cards show no model and the model filter finds no 2.0 turn (the session root carries no model; open). After the root fix (the session root now carries its turn's model, provider and prompt) the model and free-text gaps should be gone; not re-checked live on this backend.
:::

## Local stack

Tempo single binary with local-disk storage, plus Grafana with the Tempo datasource provisioned:

```bash
docker compose -f docker-compose/tempo/docker-compose.yaml up -d
export OTEL_TEMPO_ENDPOINT="http://localhost:4358/v1/traces"
```

- Grafana: http://localhost:3020 (anonymous admin → Explore → Tempo)
- Tempo API: http://localhost:3210
- OTLP/HTTP: http://localhost:4358 (off 4318, so it runs next to LGTM)

Search results appear 20–30 s after export. Tempo truncates attribute values at 2048 bytes by default, which cuts the prompt under `content_capture: full`; the repo's `tempo.yaml` raises `distributor.max_attribute_bytes`. Do the same on your own Tempo.

## Grafana Cloud

Take the OTLP endpoint and credentials from Grafana Cloud's OpenTelemetry setup page. Auth is HTTP Basic; `GRAFANA_CLOUD_TOKEN` holds the base64 of `<instance id>:<token>`:

```yaml
backends:
  - type: tempo
    endpoint: https://tempo-prod-04-eu-west-0.grafana.net/otlp/v1/traces
    headers:
      Authorization: "Basic ${GRAFANA_CLOUD_TOKEN}"
```

## Metrics

Tempo has no OTLP metrics ingest, so a `tempo` entry sends traces only. `metrics: true` / `logs: true` make sense only with a collector in front that accepts them. To keep the plugin's metrics, either run a collector that writes them to Prometheus, or [fan out](/backends/multi-backend) to SigNoz, LGTM or OpenObserve.

## Reading it back {#dashboard}

The read adapter uses Tempo's query API (`query_port`, default 3200; the repo stack maps it to 3210):

```yaml
backends:
  - type: tempo
    endpoint: http://localhost:4358/v1/traces   # a stock Tempo listens on 4318
    query_port: 3210
    ui_url: http://localhost:3020/explore       # optional: link each trace to Grafana
```

`grafana_datasource_uid` names the Tempo datasource for that link (default `tempo`). An entry that names `prometheus_url` and/or `loki_url` also reads metrics and logs, as `type: lgtm` does; see [LGTM → Reading it back](/backends/lgtm#dashboard) for paging (`search_fetch`) and native TraceQL queries.

Traceloop's `opentelemetry-mcp` reads this stack with `BACKEND_TYPE=tempo BACKEND_URL=http://localhost:3210` (the Tempo port, not Grafana). Setup and caveats, including Tempo's base64 span ids: [Query your traces over MCP](/configuration/mcp-query-server).

## Troubleshooting

**Grafana finds no traces.** On your own stack, add Tempo as a datasource at `http://tempo:3200` (the query port, not ingest). The repo stack provisions it.

**Unexpected service name.** The resource has `service.name=hermes-agent`. Change it with `resource_attributes: {service.name: ...}` or `service_name_from_profile: true`. `project_name` sets the Phoenix project, not the service name.

**Export hangs on Grafana Cloud.** The endpoint needs TLS and Basic auth. Check the base64 in the `Authorization` header, then set `HERMES_OTEL_DEBUG=true`: `debug.log` shows the status of every failed batch.
