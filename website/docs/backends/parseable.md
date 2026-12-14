---
sidebar_position: 21
title: "Parseable"
description: "Send Hermes traces, metrics and logs to Parseable and inspect agent runs in Agent Observability."
---

# Parseable

[Parseable](https://www.parseable.com) takes Hermes telemetry over OTLP/HTTP. `type: parseable` sends traces, metrics and logs to three datasets and adds Parseable's routing headers per signal.

| `type:` | `parseable` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/parseable/`: Parseable v3.2.9 behind Collector 0.167.0 |
| Checked on 2.0 | 2026-12-14 |

:::warning Parseable OSS needs a collector
`type: parseable` is for Parseable **Cloud or Enterprise**: it authenticates with `X-API-Key` and sends OTLP/protobuf. Parseable OSS has no API keys and answers `400 Protobuf ingestion is not supported in Parseable OSS`. With OSS, put an OpenTelemetry Collector in front that re-encodes to OTLP/JSON with Basic auth and the `X-P-Stream` / `X-P-Log-Source` headers, and point the plugin at the collector with `type: otlp`. The repo's `docker-compose/parseable/` is that pair: UI http://localhost:8010, plugin endpoint `http://localhost:4348/v1/traces`. All three datasets fill up.
:::

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Parseable v3.2.9 behind Collector 0.167.0.** Read back: SQL over the three datasets: 28 spans (the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; `chat` spans are CLIENT), 147 log records, 18 metric names (for example `hermes.token.usage`, `hermes.model.usage`).
:::

## Prerequisites

- A Parseable ingestor URL.
- An API key that can create datasets and ingest.
- Three datasets: `hermes-traces`, `hermes-metrics` and `hermes-logs`. Tag `hermes-traces` with `agent-observability` so it appears in Parseable's Agents view.

The [official Hermes guide](https://www.parseable.com/docs/ingest-data/ai-agents/hermes) has the dataset-creation commands and verification steps.

## Configure hermes-otel

```yaml
backends:
  - type: parseable
    endpoint: https://parseable.example.com/v1/traces
    api_key_env: PARSEABLE_API_KEY
    traces_dataset: hermes-traces
    metrics_dataset: hermes-metrics
    logs_dataset: hermes-logs

logs:
  capture: true   # send Python log lines as OTel logs too
```

```bash
export PARSEABLE_API_KEY="<parseable-api-key>"
```

Use the **ingestor** URL; in distributed deployments the query/UI endpoint may reject ingestion. Keep `/v1/traces` on the endpoint; the plugin derives `/v1/metrics` and `/v1/logs`.

The dataset fields are optional and default to the names above. The plugin adds these headers:

| Signal  | Dataset header               | Source header                  |
| ------- | ---------------------------- | ------------------------------ |
| Traces  | `X-P-Stream: hermes-traces`  | `X-P-Log-Source: otel-traces`  |
| Metrics | `X-P-Stream: hermes-metrics` | `X-P-Log-Source: otel-metrics` |
| Logs    | `X-P-Stream: hermes-logs`    | `X-P-Log-Source: otel-logs`    |

All three exporters send `X-API-Key`. The key comes from `api_key`, then the variable `api_key_env` names, then `OTEL_PARSEABLE_API_KEY`, then `PARSEABLE_API_KEY`. Without one the entry is skipped at startup.

## Environment-only setup

Without a `backends:` list, the plugin picks Parseable from:

```bash
export OTEL_PARSEABLE_ENDPOINT="https://parseable.example.com/v1/traces"
export OTEL_PARSEABLE_API_KEY="<parseable-api-key>"   # or PARSEABLE_API_KEY
```

Optional dataset overrides: `PARSEABLE_TRACES_DATASET`, `PARSEABLE_METRICS_DATASET`, `PARSEABLE_LOGS_DATASET`.

## Verify

Run a Hermes turn, then pick `hermes-traces` under **Traces** or **Agents**. A run has a root `invoke_agent hermes.session` span with `hermes.turn`, `hermes.logical_llm_call`, `chat`, `execute_tool` and (when used) `hermes.skill` spans below it.

Parseable publishes a [Hermes Agent Observability dashboard](https://github.com/parseablehq/dashboards/tree/main/hermes-agent-observability) for runs, tokens, model calls, tools, latency, errors, traces, logs and metrics.
