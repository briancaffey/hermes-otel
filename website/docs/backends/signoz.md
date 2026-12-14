---
sidebar_position: 7
title: "SigNoz"
description: "Send Hermes traces, metrics and logs to SigNoz, self-hosted or cloud."
---

# SigNoz

[SigNoz](https://signoz.io) is an open-source observability platform with traces, metrics and logs in one UI. Self-host it or use SigNoz Cloud (free tier and paid).

| `type:` | `signoz` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | traces, metrics, logs |
| Compose stack | `docker-compose/signoz/`: SigNoz v0.154.0, collector v0.166.0 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **SigNoz v0.154.0 with signoz-otel-collector v0.166.0 and ClickHouse 25.12.11.4.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; span kinds kept; logs: line count per turn equal. Metric totals read low (5 of 8 model calls, about two thirds of the tokens): the adapter read the delta export as running totals; fixed the same day (see [quirks](/backends/quirks)). Dashboard adapter: 41 of 42 checks pass (model and free-text on the root, filters, paging, logs); the one failure is the metric totals.
:::

## Self-hosted

The bundled compose file moves OTLP/HTTP from 4318 to **4328** (so it runs next to other collectors) and the UI from 8080 to **3301**:

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/signoz/docker-compose.yaml up -d
export OTEL_SIGNOZ_ENDPOINT="http://localhost:4328/v1/traces"
```

Open http://localhost:3301 and register the first admin user. SigNoz accepts no data before that (see [Troubleshooting](#troubleshooting)).

## SigNoz Cloud

```bash
export OTEL_SIGNOZ_ENDPOINT="https://ingest.us.signoz.cloud:443/v1/traces"   # eu / in for EU, India
export OTEL_SIGNOZ_INGESTION_KEY="sz-..."
```

The key goes out as the `signoz-ingestion-key` header on traces, metrics and logs. Metrics are sent as delta (the type's preset).

In `hermes_otel.yaml`:

```yaml
backends:
  - type: signoz
    endpoint: http://localhost:4328/v1/traces
    ingestion_key_env: OTEL_SIGNOZ_INGESTION_KEY   # cloud only
```

## What you'll see

Spans appear as standard OTel traces with the full attribute set. SigNoz's LLM views read the `gen_ai.*` attributes; the plugin sends them next to OpenInference's `llm.*`. Metrics include `hermes.token.usage`, `hermes.model.usage`, `gen_ai.execute_tool.duration` and `gen_ai.client.operation.duration`; see the [metrics reference](/reference/metrics).

## Reading it back {#dashboard}

The query API sits on the UI port and needs a key even when ingest does not:

```yaml
  - type: signoz
    endpoint: http://localhost:4328/v1/traces
    query_port: 3301                 # 443 behind an HTTPS ingress
    api_key_env: SIGNOZ_API_KEY      # a PAT or session JWT; sent as SIGNOZ-API-KEY and Bearer
```

- Metrics use the query builder (`/api/v4/query_range`). Counters show the increase per bucket, delta or cumulative; gauges the per-bucket reduction. The instrument list comes from the autocomplete API, without histogram `.bucket` / `.min` / `.max` series.
- Logs filter on `trace_id`, `hermes.session_id`, logger (`scope_name`), severity and body text.

## Troubleshooting

**Connection refused right after a fresh install.** The collector opens its receivers only after it registers with the SigNoz server over OpAMP. That fails until the first admin user exists (`signoz` logs `failed to find or create agent`). Register in the UI or with `POST /api/v1/register`; ingest starts within a minute. Until then every batch is dropped. On a fresh volume the collector also waits for its schema migrations (about three minutes on a loaded host); wait for `Starting health_check extension` in the `signoz-otel-collector` log before sending.

**Port 4318 in use.** Another collector holds it. The bundled file uses 4328 (`SIGNOZ_OTLP_HTTP_PORT`).

**Cloud: 401 or missing key.** The header is `signoz-ingestion-key`, not `Authorization`. Set `OTEL_SIGNOZ_INGESTION_KEY`.

**Metrics arrive, traces do not.** The endpoint is the traces URL and must end in `/v1/traces`; the metrics and logs URLs are derived from it.
