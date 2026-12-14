---
sidebar_position: 8
title: "Jaeger"
description: "Send Hermes traces to a local Jaeger container (v1 or v2), the classic distributed-tracing UI."
---

# Jaeger

[Jaeger](https://www.jaegertracing.io) is a distributed-tracing UI. Versions 1.35 and later take OTLP/HTTP directly, with no collector in between. Open source, no account.

| `type:` | `jaeger` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | traces |
| Compose stack | `docker-compose/jaeger/`: Jaeger 1.76.0; `docker-compose/jaeger-v2/`: Jaeger 2.23.0 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Jaeger v1 1.76.0 and Jaeger v2 2.23.0.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; `chat` spans are CLIENT, the rest INTERNAL. Dashboard adapter: every check passed after two fixes on this branch (span kinds, model filter on a 2.0 root).
:::

## Local setup

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/jaeger/docker-compose.yaml up -d
export OTEL_JAEGER_ENDPOINT="http://localhost:4318/v1/traces"
export OTEL_PROJECT_NAME="hermes-otel-jaeger"
```

UI at http://localhost:16686.

That stack runs `jaegertracing/all-in-one`, the v1 line, whose last release is 1.76.0. For **Jaeger v2** (Collector-based; what the Helm chart deploys) use `docker-compose/jaeger-v2/docker-compose.yaml`: UI on http://localhost:16696, OTLP/HTTP on `http://localhost:4368/v1/traces`. Export is the same.

## Multi-backend config

```yaml
backends:
  - type: jaeger
    endpoint: http://localhost:4318/v1/traces
    query_port: 16686          # read path: the UI / query port (16696 for the v2 stack)
```

`query_port` defaults to `16686`. Set it when the query API is elsewhere.

## Reading v1 and v2

Jaeger v2 serves only `/api/v3/...` on the UI port; the classic `/api/traces` answers 404. The read adapter probes once per query URL: classic `/api/services` first, then `/api/v3/services`, and uses whichever answers. So v1 and v2 entries need the same keys, `endpoint` and `query_port`. The classic API goes first because Jaeger 1.x's `all-in-one` also has an `/api/v3` gateway whose snake_case parameters differ from v2's. `query_api: v1` or `v3` on the entry skips the probe. On v2, search, filters, keyset paging and the trace detail all come from `/api/v3/traces` (observed on 2.21.0).

## What you'll see

A standard trace tree: the `invoke_agent hermes.session` root with `hermes.turn`, `hermes.logical_llm_call`, `chat` and `execute_tool` spans under it. Attributes are in the "Tags" panel. Jaeger is not LLM-specific:

- Message content is the raw `input.value` / `gen_ai.input.messages` tag.
- Token counts are tags: `gen_ai.usage.input_tokens` / `llm.token_count.prompt`.
- Tool arguments and results are JSON in `input.value` / `output.value`.

For an LLM-specific UI, also send to Phoenix or Langfuse ([Multi-backend](/backends/multi-backend)).

## Query over MCP

Traceloop's `opentelemetry-mcp` server reads the v1 stack with `BACKEND_TYPE=jaeger BACKEND_URL=http://localhost:16686`, so Hermes, Claude Code or Cursor can search traces and sum token usage over MCP. Jaeger v2 does not work with it (its UI port serves only `/api/v3`). See [Query your traces over MCP](/configuration/mcp-query-server).

## Metrics and logs

Jaeger stores traces only. The `jaeger` type turns metrics and logs off, so the plugin builds no metrics exporter for the entry. For the token, tool and cost metrics, add a second entry that takes metrics (a Prometheus-compatible sink, SigNoz, LGTM).

## Troubleshooting

**The service map is empty**

Jaeger draws the map from the resource's `service.name`. Every Hermes span carries the same one (`hermes-agent` by default), so a single Hermes process is one node with no edges. `OTEL_PROJECT_NAME` sets `openinference.project.name`, not the service name.

**OTLP export answers 404**

Jaeger before 1.35 has no OTLP ingest and needs the `jaeger-collector` sidecar. The bundled stacks are current.

**The path looks wrong**

The ingest path is `/v1/traces`. `/api/traces` is the query API, not ingest.
