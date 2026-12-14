---
sidebar_position: 34
title: "telemetry.dev"
description: "Send Hermes traces, metrics and logs to telemetry.dev, hosted LLM and agent observability built on the gen_ai.* conventions, with the generic otlp type."
---

# telemetry.dev

[telemetry.dev](https://telemetry.dev) is hosted observability for LLM and agent telemetry (free tier and paid plans). Its ingest takes plain OTLP/HTTP (protobuf or JSON) and indexes the `gen_ai.*` conventions the plugin emits, so the [generic `otlp` type](/backends/otlp) is all you need.

| `type:` | `otlp` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | none (cloud) |
| Checked on 2.0 | not yet |

## Quick start

Create a project at [telemetry.dev](https://telemetry.dev), copy an ingest API key (`td_live_...`) from the project settings, and export it:

```bash
export TELEMETRY_DEV_API_KEY="td_live_..."
```

Declare the backend in `hermes_otel.yaml`:

```yaml
backends:
  - type: otlp
    name: telemetry-dev
    endpoint: https://ingest.telemetry.dev/v1/traces
    headers:
      Authorization: Bearer ${TELEMETRY_DEV_API_KEY}
```

The startup log shows `✓ telemetry-dev at https://ingest.telemetry.dev/v1/traces`. Run a Hermes turn and open the project at [telemetry.dev](https://telemetry.dev).

## Endpoints and auth

| Signal | Endpoint | Notes |
|---|---|---|
| Traces | `https://ingest.telemetry.dev/v1/traces` | The one you configure. |
| Metrics | `https://ingest.telemetry.dev/v1/metrics` | Derived from the traces URL; nothing to configure. |
| Logs | `https://ingest.telemetry.dev/v1/logs` | Sent only with [`logs: {capture: true}`](/configuration/logs). |

- Auth is one header, `Authorization: Bearer td_live_...`. Keys are per project (and per environment), so one Hermes deployment maps to one project.
- Both OTLP/HTTP encodings are accepted; the plugin sends protobuf.

## Attribute fit

telemetry.dev reads the OTel GenAI conventions, one of the two the plugin [emits on every span](/architecture/attributes):

- Tokens: `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens`
- Model and provider: `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.provider.name`
- Operations: `gen_ai.operation.name` (`invoke_agent` / `chat` / `execute_tool`), `gen_ai.tool.name`
- Session grouping: `gen_ai.conversation.id` on the session span

The OpenInference attributes (`llm.*`, `input.value` / `output.value`) are ignored.

## Privacy

- **At the source:** `content_capture: off` strips every prompt, response and preview before export; see [Privacy](/configuration/privacy).
- **At ingest:** telemetry.dev projects can apply server-side redaction patterns before storage.

## Troubleshooting

**`401` in `debug.log` (`HERMES_OTEL_DEBUG=true`)**: the `Authorization` header is missing or malformed; it must be `Bearer td_live_...`. Check that `TELEMETRY_DEV_API_KEY` is set where Hermes runs (gateway service files often do not inherit your shell).

**Traces show up; logs don't**: set `logs: {capture: true}`. See [OTel logs](/configuration/logs).
