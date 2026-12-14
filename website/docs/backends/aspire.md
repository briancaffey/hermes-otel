---
sidebar_position: 13
title: "Aspire Dashboard"
description: "Send Hermes traces, metrics and logs to the standalone .NET Aspire Dashboard: one container, no account, a GenAI visualizer, and a read API for traces and logs."
---

# .NET Aspire Dashboard

The standalone [Aspire Dashboard](https://aspire.dev/dashboard/standalone/) (MIT) is one container that takes OTLP for all three signals and shows them within seconds. No account, no database, a GenAI visualizer for chat spans, and a read API (`/api/telemetry/*`) that answers OTLP JSON. About 75 MB resident.

| `type:` | `aspire` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | traces, logs |
| Compose stack | `docker-compose/aspire/`: Aspire Dashboard 13.6.5 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Aspire Dashboard 13.6.5.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; logs: the line count per turn equals the local record. Aspire has no metrics read API. Dashboard adapter: every trace and log check passed.
:::

## Quick start

```bash
docker compose -f docker-compose/aspire/docker-compose.yaml up -d
```

Then declare the backend:

```yaml
backends:
  - type: aspire
    endpoint: http://localhost:4418        # OTLP/HTTP (18890 in the container)
    query_port: 18888                      # read side: the UI port
logs:
  capture: true
```

The startup banner reads `✓ Aspire Dashboard at http://localhost:4418/v1/traces`. Open http://localhost:18888 for Traces, Structured logs and Metrics. On a `chat` span the GenAI visualizer shows the captured prompt and response.

For a dashboard elsewhere, point `endpoint` at its OTLP/HTTP port (18890 by default) and `query_port` at its UI port.

## What `type: aspire` does

The [generic OTLP](/backends/otlp) type also works. `type: aspire` instead:

1. Completes `endpoint` to the traces URL (a base URL gets `/v1/traces`) and derives the metrics and logs URLs.
2. Sends `x-otlp-api-key` when `api_key` / `api_key_env` (or `OTEL_ASPIRE_API_KEY`) resolves, as `DASHBOARD__OTLP__AUTHMODE=ApiKey` wants. Nothing in anonymous mode.
3. Turns on all three signals. Aspire stores Gauge, Sum and Histogram points and **rejects exponential histograms**, so keep the default explicit-bucket histograms.
4. Turns on the read adapter for the entry.

## Configuration reference

| Field | Meaning |
|---|---|
| `endpoint` | **Required.** The OTLP/HTTP base, e.g. `http://localhost:4418` (bundled stack) or `http://<host>:18890`. Also `OTEL_ASPIRE_ENDPOINT`. |
| `api_key` / `api_key_env` | Optional OTLP API key → `x-otlp-api-key` (fallback `OTEL_ASPIRE_API_KEY`). Only with `DASHBOARD__OTLP__AUTHMODE=ApiKey`. |
| `metrics` / `logs` / `traces` | Per-signal switches; all three default **on**. |
| `headers` | Extra headers, merged over the generated ones. |
| `query_port` | Read side: the UI port (default `18888`). |
| `ui_url` | Read side: the UI origin for the "open in" link (default: the query URL). |
| `search_fetch`, `logs_fetch` | Read side: traces and log records fetched per query before the window and filters apply (defaults 500 and 5000). |
| `service_name` | Read side: the service whose resources are queried (default: the `service.name` the plugin exports under). |

The adapter sends the same `api_key` as `x-api-key` when `DASHBOARD__API__AUTHMODE=ApiKey`; the two keys are usually one deployment secret.

## Single backend (env vars)

```bash
export OTEL_ASPIRE_ENDPOINT=http://localhost:4418
export OTEL_PROJECT_NAME=hermes-otel-aspire
```

## What you'll see

Traces lists each turn under its `invoke_agent hermes.session` root, with `hermes.turn`, the logical calls, `chat` and `execute_tool` spans below. Span details show every attribute in both conventions. The GenAI visualizer renders `gen_ai.input.messages` / `gen_ai.output.messages` as a conversation. Structured logs link to the trace and span they were written in. Metrics shows the plugin's counters and histograms per resource.

## Read adapter

Hermes Desktop and the other readers use the Aspire read API on `query_port`.

- **Traces**: `GET /api/telemetry/traces?resource=<instance>&…&limit=<search_fetch>` returns OTLP JSON.
  - An Aspire *resource* is one `service.name` + `service.instance.id`, that is, one Hermes process. A bare service name stops matching once a second process has reported, so the adapter lists `/api/telemetry/resources` and names every instance of the service (`resource` is repeatable). An unknown `resource` is 404.
  - The API honours only `resource`, `limit`, `offset`, `traceId` and `search`: no time window, attribute, status, severity or name filters. The adapter applies the window, every structured filter, roots-only and the paging cursor to the fetched rows.
  - Detail is `GET /api/telemetry/traces/{traceId}`. Each trace links to the Aspire UI's `/traces/detail/{traceId}` page.
- **Logs**: `GET /api/telemetry/logs` with the same instances, `limit=<logs_fetch>`, plus `traceId` and `search` when set. Span, logger, severity, session and event filters apply to the rows. Severities (`Information` / `Warning` / `Critical`) are mapped from `severityNumber`.
- **Metrics**: no read route, so the source reports `metrics: false`. Use the Aspire UI.

## Caveats

- **Persistence**: the default `ASPIRE_DASHBOARD_PERSISTENCE_MODE=None` deletes the SQLite database on a clean shutdown. The bundled stack sets `Resume` with a volume on the `app` user's home (a volume on a fresh path is root-owned and not writable).
- **Exponential histograms are rejected**; keep `metrics_histogram: explicit`.
- Large stores make the adapter fetch more than it shows (`search_fetch`, `logs_fetch`), because the API filters so little.
- `ASPIRE_DASHBOARD_*` is the documented variable prefix; `DOTNET_DASHBOARD_*` still works as an undocumented fallback.
- Limits: 100 000 traces and logs, 50 000 metric points per dimension, 128 attributes per item (`DASHBOARD__TELEMETRYLIMITS__*`). Upstream calls it a development tool, not a durable telemetry backend.

## Troubleshooting

- **`aspire requires endpoint`**: no `endpoint:` and no `OTEL_ASPIRE_ENDPOINT`.
- **Container restarts with `Access to the path … is denied`**: the data directory is not writable by the image's `app` user. Mount the volume on `/home/app` as the bundled file does.
- **Nothing shown after a restart**: persistence mode `None`. Set `Resume` with a data directory.
- **Metrics not served by the reader**: expected; use the Aspire UI.
