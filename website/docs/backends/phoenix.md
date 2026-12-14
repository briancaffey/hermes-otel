---
sidebar_position: 2
title: "Phoenix"
description: "Run Phoenix locally in Docker or send to Arize AX cloud — LLM-native tracing UI with OpenInference attribute support."
---

# Phoenix

[Arize Phoenix](https://github.com/Arize-ai/phoenix) is an open-source LLM observability platform with a tracing UI built around the [OpenInference](https://arize.com/docs/phoenix/reference/openinference) span convention. It runs as a single container, starts in a few seconds, and pretty-prints JSON previews.

**Signals:** traces only. **Deployment:** local (single container) or Arize AX cloud. **Cost:** OSS (self-host) / commercial (cloud).

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Phoenix 23.0.0.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record. Phoenix keeps OpenInference span kinds, not OTel ones. Dashboard adapter: Re-checked after the root fix (the session root now carries its turn's model, provider and prompt): every check passed (32 pass, 7 skipped).
:::

## Local (Docker)

A ready-to-use compose file ships with the plugin:

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/phoenix/docker-compose.yaml up -d
```

Then:

```bash
export OTEL_PHOENIX_ENDPOINT="http://localhost:6006/v1/traces"
export OTEL_PROJECT_NAME="hermes-agent"
```

Open the UI at http://localhost:6006. Traces show up in the `hermes-agent` project.

## Arize AX Cloud

Phoenix also runs as a hosted service. Point at your cloud endpoint and attach the ingest key:

```bash
export OTEL_PHOENIX_ENDPOINT="https://app.phoenix.arize.com/v1/traces"
```

The ingest key travels as a header, which you set on a backend entry in the config file:

```yaml
# ~/.hermes/hermes_otel.yaml
backends:
  - type: phoenix
    endpoint: https://app.phoenix.arize.com/v1/traces
    headers:
      api_key: ${PHOENIX_API_KEY}
```

## What you'll see

Phoenix is built around LLM-specific spans, so the UI understands the plugin's span types natively:

- **`invoke_agent hermes.session`** root spans appear as top-level traces; the **`hermes.turn`** under each carries the turn summary (tool count, skills, final status).
- **`hermes.turn`** (and the session span) show the user message in the Input panel and the assistant response in the Output panel (pretty-printed JSON when [conversation capture](/configuration/conversation-capture) is on).
- **`chat <model>`** spans carry the token counts (`llm.token_count.prompt`, `llm.token_count.completion`, `llm.token_count.total`), the `finish_reason`, and the HTTP duration.
- **`execute_tool <tool>`** spans show the arguments (Input) and the result (Output). Errors map to `StatusCode.ERROR` so the Phoenix error filter works.

## Attribute convention

Phoenix uses [OpenInference](https://arize.com/docs/phoenix/reference/openinference). hermes-otel emits that convention on every span (`llm.token_count.*`, `input.value`, `output.value`) alongside the `gen_ai.*` convention for other backends.

See [Attribute conventions](/architecture/attributes) for the full dual-convention table.

## Metrics and logs

Phoenix ingests traces only: its server answers `405` on `/v1/metrics` and `/v1/logs` (checked against `arizephoenix/phoenix:latest`). The plugin therefore creates no metrics or logs exporter for a `phoenix` entry, and the startup banner reads `✓ Phoenix at … (traces only)`. Token, tool and cost metrics need a second backend that takes OTLP metrics ([SigNoz](/backends/signoz), [LGTM](/backends/lgtm), [OpenObserve](/backends/openobserve)) via [multi-backend fan-out](/backends/multi-backend); Phoenix computes token totals and cost from the span attributes itself. If you front Phoenix with a collector that does accept metrics, set `metrics: true` on the entry explicitly.

## Dashboard

The bundled dashboard's Phoenix adapter shows the project named by `project_name` (on the backend entry, else the project the exporter stamps: `HERMES_OTEL_PROJECT_NAME`, the top-level key, then `OTEL_PROJECT_NAME`). If that project does not exist on the server the dashboard reports `Phoenix project '…' not found; available: …` instead of quietly showing another project's traces. With no `project_name` configured it shows the first project that has traces and says which one in its status (`project_resolved`, `project_fallback: true`).

Phoenix 20 removed the `rootSpansOnly` / `orphanSpanAsRootSpan` arguments of `Project.spans`; the adapter introspects the schema once per query URL and sends `parent_id is None` in the filter condition instead, so older and current builds both work (verified on 20.20.0, 2026-10-09).


## Troubleshooting

**"No traces show up in Phoenix"**

- Check the endpoint includes `/v1/traces` — Phoenix doesn't redirect from the collector root.
- Confirm the container is listening: `curl -I http://localhost:6006` should return `200`.
- Turn on debug logging: `export HERMES_OTEL_DEBUG=true`, run a Hermes turn, check `~/.hermes/plugins/hermes_otel/debug.log` for the `export Phoenix: … -> SUCCESS|FAILURE` line and, on failure, the `[sdk] … Failed to export span batch code: <status>` line with the reason.

**"Spans are missing input/output previews"**

- `content_capture: off` (or `HERMES_OTEL_CONTENT_CAPTURE=off`) suppresses all content on purpose. So does the older spelling `capture_previews: false` / `HERMES_OTEL_CAPTURE_PREVIEWS=false`. Remove the setting and restart Hermes.

**"Tokens show as zero"**

- Phoenix reads `llm.token_count.*`. The plugin puts these on the `chat` spans (and the turn's roll-up on `hermes.turn` and the session span), not on `hermes.logical_llm_call`. Check the `chat` span under the logical call.
