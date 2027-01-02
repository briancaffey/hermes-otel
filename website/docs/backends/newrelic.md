---
sidebar_position: 32
title: "New Relic"
description: "Send Hermes traces, metrics and logs to New Relic's OTLP/HTTP intake (US, EU, JP, FedRAMP) and read them in AI Monitoring and NRQL."
---

# New Relic

:::caution Not tested by the plugin's author

The `newrelic` type has not been run against a live New Relic account. Its endpoints and headers come from New Relic's documentation ([details](#not-verified-live)). If you try it, please report what you see in an [issue](https://github.com/briancaffey/hermes-otel/issues).

:::

[New Relic](https://newrelic.com/) is a commercial observability platform whose OTLP endpoint takes traces, metrics and logs over OTLP/HTTP with one header. Its **AI Monitoring → AI Traces** view reads the `gen_ai.*` attributes the plugin emits ("No New Relic agent is required"), so the [`newrelic` type](#quick-start) is all this plugin needs; a generic `otlp` entry with an `api-key` header works too.

| `type:` | `newrelic` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | none (SaaS) |
| Checked on 2.0 | not yet |

## Quick start

Copy an **account license key** (`NRAK-…` or the 40-character key) from New Relic's API keys page, then export it:

```bash
export NEW_RELIC_LICENSE_KEY="NRAK-..."
```

Declare the backend in `hermes_otel.yaml`:

```yaml
backends:
  - type: newrelic
    region: us                       # us (default), eu, jp or gov
    license_key_env: NEW_RELIC_LICENSE_KEY
```

The plugin fills in the region's ingest URL and the `api-key` header. The startup log shows `✓ New Relic at https://otlp.nr-data.net/v1/traces` (or the EU, JP or FedRAMP host).

The key can also be given inline as `license_key:`, or read from `OTEL_NEWRELIC_LICENSE_KEY` (preferred) / `NEW_RELIC_LICENSE_KEY` (fallback) when `license_key_env` is not set. `OTEL_NEWRELIC_LICENSE_KEY` also turns on single-backend env-var mode; `OTEL_NEWRELIC_ENDPOINT` sets the URL.

## Endpoints and auth

| Signal | US | EU | JP | FedRAMP |
|---|---|---|---|---|
| Traces | `https://otlp.nr-data.net/v1/traces` | `https://otlp.eu01.nr-data.net/v1/traces` | `https://otlp.jp.nr-data.net/v1/traces` | `https://gov-otlp.nr-data.net/v1/traces` |
| Metrics | `…/v1/metrics` | `…/v1/metrics` | `…/v1/metrics` | `…/v1/metrics` |
| Logs | `…/v1/logs` | `…/v1/logs` | `…/v1/logs` | `…/v1/logs` |

- `region: us` (the default), `eu`, `jp` or `gov`; an explicit `endpoint` wins over the region.
- Auth is one header, `api-key: <license key>`, on all three signals. Point `license_key_env` (or `license_key`) at an account or ingest license key with OTLP ingest enabled.
- HTTP/protobuf on port 443 (the OTLP port 4318 is the same host); no collector is needed. gRPC is also offered by New Relic, but this type uses HTTP/protobuf like every other SaaS type here.
- The entry's own `headers` merge over the resolver's and override them.

## Limits and the payload cap

New Relic rejects an OTLP payload over **1 MB** (10⁶ bytes). With [`content_capture: full`](/configuration/conversation-capture) the default, every `chat` span carries the whole prompt prefix, so a batch of spans from a long conversation can cross 1 MB and the batch is rejected (the SDK retries, then drops it).

- Set [`content_capture: preview`](/configuration/conversation-capture) (or turn `capture_full_prompts` off) when exporting to New Relic; previews clip each attribute, which keeps a batch small.
- If you keep `full`, lower [`span_batch_max_export_batch_size`](/reference/config-schema) (e.g. `200`) so each export stays under the cap. The plugin does not lower it for you.
- New Relic also caps attribute values at 4095 characters, attribute keys at 255, resource attributes at 64 and span attributes at 128; the plugin's preview clipping keeps the first three well inside that.

Metrics: New Relic accepts cumulative temporality and prefers delta. The plugin sends the SDK default (cumulative); set [`metrics_temporality: delta`](/reference/config-schema) if your NRQL or dashboards expect delta.

## Attribute fit

New Relic's AI Monitoring reads the OTel GenAI conventions, one of the two the plugin [emits on every span](/architecture/attributes). A verification query:

```sql
SELECT count(*) FROM Span
WHERE gen_ai.system IS NOT NULL OR gen_ai.provider.name IS NOT NULL
```

- Prompt and completion: `gen_ai.prompt.*` / `gen_ai.completion.*` (or `input.value` / `output.value` through the OpenInference projection)
- Model and provider: `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.provider.name`
- Tokens: `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens`
- Latency: span duration; finish reason: `gen_ai.response.finish_reasons`
- Operations: `gen_ai.operation.name` (`invoke_agent` / `chat` / `execute_tool`), `gen_ai.tool.name`
- Session grouping: `gen_ai.conversation.id` on the session span

The plugin's spans follow Relay's tree ([span hierarchy](/architecture/span-hierarchy)): `invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, with `execute_tool <tool>` under the turn.

## Plans

New Relic is commercial, with a free tier of 100 GB a month of ingest and one full-platform user, no card required ([pricing](https://newrelic.com/pricing)). Nothing runs locally, so there is no compose stack in this repo.

## Not verified live

The endpoints, headers, limits and attribute notes above come from New Relic's [OTLP configuration](https://docs.newrelic.com/docs/opentelemetry/best-practices/opentelemetry-otlp/) and [OpenTelemetry AI monitoring](https://docs.newrelic.com/docs/ai-monitoring/opentelemetry-ai-monitoring/) docs, as recorded in #227. No live Hermes turn has been exported to a New Relic account from this repo yet ("Checked on 2.0: not yet"); if the first run shows something different, open an issue with the export's response.
