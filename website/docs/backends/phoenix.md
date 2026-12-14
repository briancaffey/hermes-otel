---
sidebar_position: 4
title: "Phoenix"
description: "Run Phoenix locally in Docker or send to Arize AX cloud: an LLM tracing UI built on OpenInference."
---

# Phoenix

[Arize Phoenix](https://github.com/Arize-ai/phoenix) is an open-source LLM tracing UI built on the [OpenInference](https://arize.com/docs/phoenix/reference/openinference) span convention. It runs as one container that starts in seconds, or as the hosted Arize AX.

| `type:` | `phoenix` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | traces |
| Compose stack | `docker-compose/phoenix/`: Phoenix 23.0.0 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Phoenix 23.0.0.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record. Phoenix keeps OpenInference span kinds, not OTel ones. Dashboard adapter: Re-checked after the root fix (the session root now carries its turn's model, provider and prompt): every check passed (32 pass, 7 skipped).
:::

## Local (Docker)

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/phoenix/docker-compose.yaml up -d
export OTEL_PHOENIX_ENDPOINT="http://localhost:6006/v1/traces"
export OTEL_PROJECT_NAME="hermes-agent"
```

Open http://localhost:6006. Traces appear in the `hermes-agent` project.

## Arize AX cloud

The ingest key goes in a header on a backend entry:

```yaml
# ~/.hermes/hermes_otel.yaml
backends:
  - type: phoenix
    endpoint: https://app.phoenix.arize.com/v1/traces
    headers:
      api_key: ${PHOENIX_API_KEY}
```

## What you'll see

Phoenix reads the OpenInference attributes the plugin puts on every span (`llm.token_count.*`, `input.value`, `output.value`), next to `gen_ai.*`. See [Attribute conventions](/architecture/attributes).

- **`invoke_agent hermes.session`** is the top-level trace. The **`hermes.turn`** under it carries the turn summary (tool count, skills, final status).
- **`hermes.turn`** and the session span show the user message as Input and the reply as Output (pretty-printed JSON with [conversation capture](/configuration/conversation-capture) on).
- **`chat <model>`** carries `llm.token_count.prompt`, `llm.token_count.completion`, `llm.token_count.total`, `finish_reason` and the HTTP duration.
- **`execute_tool <tool>`** shows arguments (Input) and result (Output). Errors are `StatusCode.ERROR`, so Phoenix's error filter works.

## Metrics and logs

Phoenix answers `405` on `/v1/metrics` and `/v1/logs`. The plugin creates no metrics or logs exporter for a `phoenix` entry; the banner reads `✓ Phoenix at … (traces only)`. Phoenix computes token totals and cost from the spans. For the plugin's metrics, [fan out](/backends/multi-backend) to [SigNoz](/backends/signoz), [LGTM](/backends/lgtm) or [OpenObserve](/backends/openobserve). With a collector in front that accepts metrics, set `metrics: true`.

## Reading it back {#dashboard}

The read adapter shows the project named by `project_name` on the entry, else the project the exporter stamps (`HERMES_OTEL_PROJECT_NAME`, the top-level key, then `OTEL_PROJECT_NAME`). A missing project is an error (`Phoenix project '…' not found; available: …`), never another project's traces. With no project configured it shows the first project with traces and says so in its status (`project_resolved`, `project_fallback: true`). Current and older Phoenix builds both work: the adapter checks the GraphQL schema once per URL.

## Troubleshooting

**No traces.**

- The endpoint must end in `/v1/traces`.
- `curl -I http://localhost:6006` should return `200`.
- Set `HERMES_OTEL_DEBUG=true`, run a turn and check `~/.hermes/plugins/hermes_otel/debug.log` for `export Phoenix: … -> SUCCESS|FAILURE` and, on failure, `[sdk] … Failed to export span batch code: <status>`.

**No input/output previews.** `content_capture: off` (`HERMES_OTEL_CONTENT_CAPTURE=off`) or the older `capture_previews: false` suppress content. Remove it and restart Hermes.

**Tokens show as zero.** The counts are on the `chat` spans (and the roll-up on `hermes.turn` and the session span), not on `hermes.logical_llm_call`. Open the `chat` span under the logical call.
