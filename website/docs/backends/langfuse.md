---
sidebar_position: 3
title: "Langfuse"
description: "Send Hermes traces to Langfuse Cloud or a self-hosted Langfuse; the plugin builds Basic auth from your public and secret keys."
---

# Langfuse

[Langfuse](https://langfuse.com) is an open-source LLM engineering platform with a tracing UI, session grouping and cost attribution. Use Langfuse Cloud (free tier and paid) or self-host it.

| `type:` | `langfuse` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | traces |
| Compose stack | `docker-compose/langfuse/`: Langfuse 3.227.1 (`LANGFUSE_VERSION=4` for v4) |
| Checked on 2.0 | 2026-12-14 (v3; v4 not yet) |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Langfuse 3.227.1.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record. Langfuse keeps observation types, not span kinds. Dashboard adapter: Re-checked after the root fix (the session root now carries its turn's model, provider and prompt): every check passed (28 pass, 11 skipped). Span kinds are not kept: Langfuse stores no OTLP kind.
:::

## Cloud

Create a project at [cloud.langfuse.com](https://cloud.langfuse.com) and copy the public and secret keys from Settings → API Keys.

```bash
export OTEL_LANGFUSE_PUBLIC_API_KEY="pk-lf-..."
export OTEL_LANGFUSE_SECRET_API_KEY="sk-lf-..."
# Optional; default EU cloud. US: https://us.cloud.langfuse.com
export OTEL_LANGFUSE_ENDPOINT="https://cloud.langfuse.com"
```

The endpoint may be the root, `…/api/public/otel` or the full `…/api/public/otel/v1/traces`; the plugin completes it. It builds the `Authorization: Basic ...` header from the two keys.

Langfuse's own variables (`LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`) also supply the credentials. On their own they do not turn export on: in env-var mode add one `OTEL_LANGFUSE_*` variable, or use a `backends:` entry.

## Self-hosted

The stack is Langfuse, Postgres, Redis, ClickHouse and MinIO:

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/langfuse/docker-compose.yaml up -d   # ClickHouse needs ~60 s
export OTEL_LANGFUSE_PUBLIC_API_KEY="lf_pk_hermes_dev"
export OTEL_LANGFUSE_SECRET_API_KEY="lf_sk_hermes_dev"
export OTEL_LANGFUSE_ENDPOINT="http://localhost:3000"
```

The keys are pre-seeded. UI at http://localhost:3000.

For **Langfuse v4**, start the same file with `LANGFUSE_VERSION=4` (`down -v` when switching majors). Export is unchanged. v4's default `events_only` mode removes `/api/public/traces`, `/api/public/observations` and `/api/public/sessions`; the read adapter detects that and reads v4 through the v2 API (see [below](#dashboard)). `query_api: v3` or `v4` pins it.

## Config file

```yaml
# ~/.hermes/hermes_otel.yaml
backends:
  - type: langfuse
    public_key_env: LANGFUSE_PUBLIC_KEY
    secret_key_env: LANGFUSE_SECRET_KEY
    base_url: https://cloud.langfuse.com
    # endpoint: https://cloud.langfuse.com/api/public/otel/v1/traces
```

Inline `public_key:` / `secret_key:` also work; prefer the `*_env` keys.

## What you'll see

Langfuse groups traces into sessions. `invoke_agent hermes.session` is the top-level trace; `hermes.turn`, the logical calls, `chat` and `execute_tool` spans are observations inside it. Langfuse reads `gen_ai.*`, which the plugin sends next to OpenInference ([Attribute conventions](/architecture/attributes)).

- The user message is `input.value` / `gen_ai.input.messages` on `hermes.turn` and the session span; each `chat` span has the full request (default `content_capture: full`).
- The reply is `output.value` / `gen_ai.output.messages`.
- Tokens are `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens` on the `chat` spans.

Langfuse takes no OTLP metrics or logs, so the type sends traces only. For metrics, [fan out](/backends/multi-backend) to a second backend.

## Reading it back {#dashboard}

- The root is the plugin's `invoke_agent hermes.session` observation. Only when Langfuse holds no single parentless observation does the reader build a top-level node from the trace record, marked `synthetic: true` with a `synthetic.reason`.
- **v3:** an OTLP observation keeps its span attributes under `metadata.attributes`. The reader lifts them onto each span, so model and token roll-up come from the root as on other backends. Langfuse's derived `model`, `usage`, `input`, `output` are the fallback for SDK-written observations only. Its `usage` is skipped for OTLP observations, because Langfuse zero-fills it on non-GENERATION types.
- **v4** (`events_only`): the trace list is the AGENT root observations of `/api/public/v2/observations`, one per turn. Session id, `ERROR` level and `k=v` parameters filter on the server; name prefix and minimum duration on the rows. Token totals, cost, observation count and model come from one `/api/public/v2/metrics` query per page. The v4 API has no input, output or per-observation usage, so previews and per-span tokens are missing and totals sit on the root. Langfuse Cloud retired the v3 endpoints on 2026-11-16, so cloud projects are read this way.
- Every span reads back as `INTERNAL`: Langfuse stores no OTLP span kind.

## Troubleshooting

**401.** Both keys are needed. `LANGFUSE_BASE_URL` / `base_url` take the site root.

**Nothing arrives, no error.** Set `HERMES_OTEL_DEBUG=true`. `$HERMES_HOME/plugins/hermes_otel/debug.log` gets one line per batch, `export Langfuse: N span(s) -> SUCCESS` or `-> FAILURE`; the `opentelemetry` logger records the HTTP status behind a failure.

**No message content.** `content_capture: off` (or the older `capture_previews: false`) suppresses it. By default `input.value` is the latest user message; for the whole history turn on [conversation capture](/configuration/conversation-capture).

**Self-hosted stack refuses connections.** ClickHouse needs about 60 s. Wait and retry.
