---
sidebar_position: 10
title: "Query your traces over MCP"
description: "Let Hermes, Claude Code or Cursor search hermes-otel traces through Traceloop's opentelemetry-mcp server: which backends qualify, how to register it, what a Hermes turn looks like through its tools, and the caveats of v0.2.2."
---

# Query your traces over MCP

[traceloop/opentelemetry-mcp-server](https://github.com/traceloop/opentelemetry-mcp-server) (`opentelemetry-mcp`, Apache-2.0, v0.2.2) is an MCP server that searches traces and sums GenAI token usage. It reads **Jaeger**, **Grafana Tempo** and Traceloop's cloud. It understands the attributes the plugin already emits (`gen_ai.system`, `gen_ai.request.model`, `gen_ai.usage.*`, `traceloop.span.kind`, `service.name`), so no plugin change is needed.

Use it when an outside MCP client (Claude Code, Cursor, Hermes itself) should read traces. It reads **traces only**. For metrics, logs, SQL and the local store, use the [observability skill](/skill).

:::note Measured on 1.x
The tool results and caveats below were measured with `opentelemetry-mcp==0.2.2` and hermes-otel 1.26, against the repo's Jaeger and Tempo stacks. They have not been measured on 2.0. In 2.0 ask for spans by their 2.0 names, for example `operation_name: "execute_tool terminal"` (see [Span hierarchy](/architecture/span-hierarchy)).
:::

## Backends

| Backend | `BACKEND_TYPE` | `BACKEND_URL` for the repo's stack | Status |
|---|---|---|---|
| [Jaeger](/backends/jaeger) v1 (`docker-compose/jaeger`) | `jaeger` | `http://localhost:16686` | verified, all eleven tools answer |
| [Grafana Tempo](/backends/tempo) (`docker-compose/tempo`) | `tempo` | `http://localhost:3210` | verified, all eleven tools answer |
| Jaeger **v2** (`docker-compose/jaeger-v2`) | `jaeger` | `http://localhost:16696` | **does not work**: v2 serves only `/api/v3/...`, so every call returns `404 Not Found` |
| [Grafana LGTM](/backends/lgtm), [Gigapipe](/backends/gigapipe), [VictoriaTraces](/backends/victoria), [GreptimeDB](/backends/greptime) | `tempo` / `jaeger` | the stack's query port | APIs exist; **not verified** |
| Traceloop cloud | `traceloop` | `https://api.traceloop.com` + `BACKEND_API_KEY` | not tested |

Use the **query** port (Jaeger UI 16686, Tempo HTTP 3200), not the OTLP ingest port.

## Register it in Hermes

Hermes does not register MCP servers from native plugins, so add it once. The plugin's query tool builds the registration from your configured backends:

```bash
python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py mcp-config
```

It picks the `query_backend` pin or the first readable entry (Jaeger, Tempo, or LGTM as Tempo on 3200; `--source <name>` to choose). It prints the `mcp_servers:` block and the Hermes, Claude Code and `mcp.json` forms, with the version pinned.

- Only `BACKEND_TYPE` and `BACKEND_URL` are copied; no secrets.
- The port is the entry's `query_port`, or the stack default. The repo's Tempo stack maps 3200 to 3210, so its entry sets `query_port: 3210`.
- `--apply` runs the add. It refuses to replace a server of the same name without `--force`. `--json` prints the same for scripts.

By hand:

```bash
hermes mcp add otel --command uvx --connect-timeout 60 \
  --env BACKEND_TYPE=jaeger BACKEND_URL=http://localhost:16686 \
  --args opentelemetry-mcp==0.2.2
```

`--args` must be the last option. Answer `Y` to `Enable all 11 tools? [Y/n/select]`. The result in `config.yaml`:

```yaml
mcp_servers:
  otel:
    command: uvx
    args:
      - opentelemetry-mcp==0.2.2
    env:
      BACKEND_TYPE: jaeger
      BACKEND_URL: http://localhost:16686
    connect_timeout: 60.0
    enabled: true
```

For Tempo use `BACKEND_TYPE=tempo BACKEND_URL=http://localhost:3210`. A new session picks the server up (`/reload-mcp` in an open one). The first `uvx` start downloads the package, hence the 60 s connect timeout.

Pin the version. Without `==0.2.2`, `uvx` takes the newest release, and the caveats below are version-specific.

## Claude Code and Cursor

Claude Code:

```bash
claude mcp add otel -e BACKEND_TYPE=jaeger -e BACKEND_URL=http://localhost:16686 \
  -- uvx opentelemetry-mcp==0.2.2
```

Cursor (`.cursor/mcp.json` or `~/.cursor/mcp.json`); Claude Desktop's `claude_desktop_config.json` takes the same shape:

```json
{
  "mcpServers": {
    "otel": {
      "command": "uvx",
      "args": ["opentelemetry-mcp==0.2.2"],
      "env": {
        "BACKEND_TYPE": "jaeger",
        "BACKEND_URL": "http://localhost:16686"
      }
    }
  }
}
```

## The tools

| Tool | Returns |
|---|---|
| `list_services` | Service names (`hermes-agent`, plus `jaeger-all-in-one` on Jaeger) |
| `search_traces` (`service_name`, `start_time`, `limit`) | One row per trace: id, root operation, duration, status, span count, model-span count, total tokens, errors. Filters `has_error: true` and `gen_ai_request_model` work |
| `get_trace` | The span tree with attributes and an `llm_summary`. **Missing the provider-call spans** (caveat 1) |
| `search_spans_tool` | Spans by `operation_name`, with `parent_span_id`. `filters` items are `{"field", "operator": "equals", "value", "value_type": "string"}`; `exists` must omit `value` |
| `find_errors` | Failing traces and spans. `error_message` reads `Unknown error`: the server reads exception events, which the plugin does not record for tool failures |
| `get_llm_usage` | Prompt, completion and total tokens by model and service. Totals are right; **`total_requests` is not** (caveat 1) |
| `list_llm_models` | Models, provider, request count, first and last seen |
| `get_llm_model_stats` | Request counts and duration and token percentiles. They describe turns, not API calls (caveat 1) |
| `get_llm_expensive_traces` / `get_llm_slow_traces` | Top traces by tokens or duration |
| `list_llm_tools_tool` | **Fails on every call** (caveat 3) |

When Hermes calls these tools, they appear in its own trace as ordinary `execute_tool` spans (`mcp__otel__list_services`). Hermes's MCP client also emits **one single-span trace per MCP request** (`MCP send tools/call <tool>`, attribute `mcp.method.name`). Those traces are not linked to the turn; see [MCP trace propagation](/configuration/mcp-trace-propagation).

## Caveats in v0.2.2 {#caveats}

1. **Every provider-call span (`chat`) is dropped.** The plugin sets `gen_ai.response.finish_reasons` as an array, as the GenAI conventions specify. The server turns it into a string, then rejects it ("Input should be a valid list") and discards the span (`Error parsing span` in its log). So `get_trace` lacks one span per model call. `request_count` counts the other spans that carry `gen_ai.system`, not API calls. Latency and token percentiles describe turns. Token **totals are right**, because the turn carries the roll-up ([`root_usage`](/backends/quirks), on for Jaeger and Tempo).
2. **Jaeger v2 returns 404.** The server calls `/api/traces` and `/api/services`; v2 serves only `/api/v3/...`. Use `docker-compose/jaeger`.
3. **`list_llm_tools_tool` never works.** It asks for 2000 spans; its own query layer allows 1000. Use `search_spans_tool` with `operation_name: "execute_tool <name>"`, or filter on `traceloop.span.kind == "tool"`.
4. **Tempo ids.** `search_spans_tool` returns base64 ids (`Koy2F0Bucnz3poNZUWbI8A==`); `search_traces` returns hex. A hex id with a leading zero loses it (`02f734c9…` becomes `2f734c9…`). Copy ids from `search_traces` and pad to 32 hex characters before `get_trace`.

## Privacy

The server returns what the backend stores. With the default `content_capture: full`, that is every prompt and response. When Hermes is the client, those prompts come back into the model's context and cost tokens. If an agent will read its own traces, set `content_capture: preview` or `off` ([Conversation capture](/configuration/conversation-capture)). Local Jaeger and Tempo have no authentication: anyone who reaches the query port can run these tools.

## See also

- [The observability skill](/skill): metrics, logs and the local store.
- [MCP trace propagation](/configuration/mcp-trace-propagation): why MCP client spans are separate traces.
- [Jaeger](/backends/jaeger) and [Grafana Tempo](/backends/tempo).
