---
sidebar_position: 31
title: "Pydantic Logfire"
description: "Send Hermes traces, metrics and logs to Pydantic Logfire's OTLP/HTTP intake; its LLMs view reads the gen_ai.* conventions the plugin emits."
---

# Pydantic Logfire

:::caution Not tested by the plugin's author

The `logfire` type has not been run against a live Logfire account. Its endpoints and headers come from Logfire's documentation ([details](#not-verified-live)). If you try it, please report what you see in an [issue](https://github.com/briancaffey/hermes-otel/issues).

:::

[Pydantic Logfire](https://pydantic.dev/docs/logfire/) is a commercial observability SaaS (MIT SDK) with a documented OTLP/HTTP intake for all three signals. Its LLMs & Providers view reads the OTel GenAI conventions the plugin emits, so the [`logfire` type](#quick-start) is all this plugin needs; the generic `otlp` type with a header works too.

| `type:` | `logfire` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | none (SaaS) |
| Checked on 2.0 | not yet |

## Quick start

Create a project in Logfire and copy a **write token** (`pylf_v1_...`) from its settings, then export it:

```bash
export LOGFIRE_TOKEN="pylf_v1_us_..."
```

Declare the backend in `hermes_otel.yaml`:

```yaml
backends:
  - type: logfire
    region: us                 # us (default) or eu
    api_key_env: LOGFIRE_TOKEN
```

The plugin fills in the ingest URL for the region and the `Authorization` header (the bare token: Logfire's OTLP intake documents no `Bearer` prefix). The startup log shows `✓ Pydantic Logfire at https://logfire-us.pydantic.dev/v1/traces`, or `eu` for the EU region.

The same token can be given inline as `api_key:`, or read from `OTEL_LOGFIRE_API_KEY` (preferred) / `LOGFIRE_TOKEN` (fallback) when `api_key_env` is not set. `OTEL_LOGFIRE_API_KEY` also turns on single-backend env-var mode; `OTEL_LOGFIRE_ENDPOINT` sets the URL.

## Endpoints and auth

| Signal | US | EU | Notes |
|---|---|---|---|
| Traces | `https://logfire-us.pydantic.dev/v1/traces` | `https://logfire-eu.pydantic.dev/v1/traces` | The endpoint the entry resolves to. |
| Metrics | `https://logfire-us.pydantic.dev/v1/metrics` | `…/v1/metrics` | Derived from the traces URL. |
| Logs | `https://logfire-us.pydantic.dev/v1/logs` | `…/v1/logs` | Sent only with [`logs: {capture: true}`](/configuration/logs). |

- `region: us` (the default) or `region: eu`; an explicit `endpoint` wins over the region.
- Auth is one header, `Authorization: <token>` (the token as given, no scheme prefix). Point `api_key_env` (or `api_key`) at a **write** token.
- HTTP/protobuf on port 443; no collector is needed.
- The entry's own `headers` merge over the resolver's and override them.

## Attribute fit

Logfire's LLMs & Providers view reads the OTel GenAI conventions, one of the two the plugin [emits on every span](/architecture/attributes):

- Model and provider: `gen_ai.system` (or `gen_ai.provider.name`), `gen_ai.request.model`
- Tokens: `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens`
- Finish reason: `gen_ai.response.finish_reasons`
- Operations: `gen_ai.operation.name` (`invoke_agent` / `chat` / `execute_tool`), `gen_ai.tool.name`
- Session grouping: `gen_ai.conversation.id` on the session span

The OpenInference attributes (`llm.*`, `input.value` / `output.value`) are ignored by Logfire's views; the plugin sends both conventions on every span.

The plugin's spans follow Relay's tree ([span hierarchy](/architecture/span-hierarchy)): `invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, with `execute_tool <tool>` under the turn. Logfire's LLM view groups by the `chat` spans' `gen_ai.*` attributes.

## Plans and self-hosting

- The free **Personal** plan carries 10M records a month with 30-day retention; Team, Growth and Enterprise are paid ([pricing](https://pydantic.dev/pricing)).
- **Self-hosting is enterprise only** (private images; the [self-hosted overview](https://pydantic.dev/docs/logfire/deploy/self-hosted-deployment/overview/)). The official Helm chart is `pydantic/logfire` at `https://charts.pydantic.dev/` and needs Postgres 16+ and object storage ([repo](https://github.com/pydantic/logfire-helm-chart)). There is no compose stack in this repo; point `endpoint` at your own Logfire host when you run one.
- Handling of prompts and tool output follows the plugin's [content capture and privacy](/configuration/privacy) settings; Logfire's retention is set in your project.

## Not verified live

The endpoint, token header and region hosts above are from Logfire's [alternative clients](https://pydantic.dev/docs/logfire/guides/alternative-clients/) page and the [LLMs view](https://pydantic.dev/docs/logfire/observe/llms/) docs. No live Hermes turn has been exported to Logfire from this repo yet ("Checked on 2.0: not yet"); if the first run shows something different, open an issue with the export's response.
