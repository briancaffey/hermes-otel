---
sidebar_position: 33
title: "Datadog"
description: "Send Hermes traces, metrics and logs to Datadog's agentless OTLP/HTTP intake; LLM traces land in Agent Observability with dd-otlp-source: llmobs."
---

# Datadog

:::caution Not tested by the plugin's author

The `datadog` type has not been run against a live Datadog account. Its endpoints and headers come from Datadog's documentation ([details](#not-verified-live)). If you try it, please report what you see in an [issue](https://github.com/briancaffey/hermes-otel/issues).

:::

[Datadog](https://www.datadoghq.com/) exposes a direct OTLP/HTTP intake ("agentless": no Agent or Collector needed). Its **Agent Observability** (LLM Observability) product ingests OpenTelemetry LLM traces that follow the GenAI or OpenInference conventions, both of which the plugin emits, so the [`datadog` type](#quick-start) is all this plugin needs.

| `type:` | `datadog` |
|---|---|
| Signals accepted | traces, metrics (delta only), logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | none (SaaS); the Agent route has its own [compose guide](https://docs.datadoghq.com/containers/guide/compose-and-the-datadog-agent/) |
| Checked on 2.0 | not yet |

## Quick start

Copy an API key from Datadog's organization settings, then export it:

```bash
export DD_API_KEY="dd-..."
```

Declare the backend in `hermes_otel.yaml`:

```yaml
backends:
  - type: datadog
    region: us1                      # us1 (default), us3, us5, eu, ap1, ap2, uk1, gov
    api_key_env: DD_API_KEY
```

The plugin fills in the site's ingest URL, adds `dd-api-key` on every signal, and puts `dd-otlp-source: llmobs` on traces so they land in Agent Observability rather than plain APM. The startup log shows `✓ Datadog at https://otlp.datadoghq.com/v1/traces` (or the site's host).

The key can also be given inline as `api_key:`, or read from `OTEL_DATADOG_API_KEY` (preferred) / `DD_API_KEY` (fallback) when `api_key_env` is not set. `OTEL_DATADOG_API_KEY` also turns on single-backend env-var mode; `OTEL_DATADOG_ENDPOINT` sets the URL.

## Sites, endpoints and headers

| Signal | Endpoint (US1 shown) | Headers |
|---|---|---|
| Traces | `https://otlp.datadoghq.com/v1/traces` | `dd-api-key`, `dd-otlp-source: llmobs` |
| Metrics | `https://otlp.datadoghq.com/v1/metrics` | `dd-api-key` |
| Logs | `https://otlp.datadoghq.com/v1/logs` | `dd-api-key` |

| `region` | OTLP host | Datadog UI |
|---|---|---|
| `us1` (default), `us` | `otlp.datadoghq.com` | `app.datadoghq.com` |
| `us3` | `otlp.us3.datadoghq.com` | `app.us3.datadoghq.com` |
| `us5` | `otlp.us5.datadoghq.com` | `app.us5.datadoghq.com` |
| `eu` | `otlp.datadoghq.eu` | `app.datadoghq.eu` |
| `ap1` | `otlp.ap1.datadoghq.com` | `app.ap1.datadoghq.com` |
| `ap2` | `otlp.ap2.datadoghq.com` | `app.ap2.datadoghq.com` |
| `uk1` | `otlp.uk1.datadoghq.com` | `app.uk1.datadoghq.com` |
| `gov` (FedRAMP) | `otlp.ddog-gov.com` | `app.ddog-gov.com` |

- An explicit `endpoint` wins over the region. HTTP/protobuf on port 443; Datadog's direct intake does not take gRPC.
- The entry's own `headers` merge over the resolver's on every signal (the `dd-otlp-source: llmobs` header stays on traces only). Datadog's optional `compute_stats=true`, `dd-otel-span-mapping` and `dd-otel-metric-config` headers go there.
- To go through the Datadog Agent instead, point `endpoint` at it (`http://datadog-agent:4318/v1/traces`) with the receiver enabled, or use a plain [`otlp`](/backends/otlp) entry.

## Metrics are delta

Datadog's metric intake **accepts delta temporality only**; cumulative points are rejected. The `datadog` type therefore sets delta for this backend's metric reader (`metrics_temporality: delta` is the type preset), and the rest of your backends keep their own temporality. Setting `metrics_temporality: cumulative` on the entry overrides the preset and will make Datadog reject the metric batches.

## Limits

- Payload caps: metrics 512 KiB compressed, logs 5.1 MiB, traces 15 MiB. Trace batches carrying whole prompts fit comfortably; the metric and log caps are worth knowing if you export large log bodies.
- Traces can take 3 to 5 minutes to appear after the first export, and the Agent Observability views read the root span's `service` attribute as `ml_app`.

## Attribute fit

Agent Observability reads the OTel GenAI 1.37+ conventions or OpenInference, both of which the plugin [emits on every span](/architecture/attributes):

- Model and provider: `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.provider.name`
- Tokens: `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens`
- Prompt and completion: `gen_ai.prompt.*` / `gen_ai.completion.*`, and `input.value` / `output.value` in the OpenInference projection
- Operations: `gen_ai.operation.name` (`invoke_agent` / `chat` / `execute_tool`), `gen_ai.tool.name`
- Session grouping: `gen_ai.conversation.id` on the session span

The plugin's spans follow Relay's tree ([span hierarchy](/architecture/span-hierarchy)): `invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, with `execute_tool <tool>` under the turn.

## Plans

Datadog is commercial; a Free infrastructure plan exists, and LLM/Agent Observability is priced separately (see [pricing](https://www.datadoghq.com/pricing/)). Nothing runs locally, so there is no compose stack in this repo.

## Not verified live

The endpoints, headers, delta requirement, limits and attribute notes above come from Datadog's [agentless OTLP setup](https://docs.datadoghq.com/opentelemetry/setup/agentless/) and [OTel instrumentation for LLM Observability](https://docs.datadoghq.com/llm_observability/instrumentation/otel_instrumentation/) docs, as recorded in #226. The `gov` host follows Datadog's site naming (`ddog-gov.com`) and was not listed explicitly in the issue. No live Hermes turn has been exported to a Datadog account from this repo yet ("Checked on 2.0: not yet"); if the first run shows something different, open an issue with the export's response.
