---
sidebar_position: 10
title: "VictoriaMetrics family"
description: "Send Hermes traces, metrics and logs to VictoriaTraces, VictoriaMetrics and VictoriaLogs, one OTLP route each, read back through the Jaeger, Prometheus and LogsQL APIs."
---

# VictoriaTraces + VictoriaMetrics + VictoriaLogs

The [VictoriaMetrics](https://docs.victoriametrics.com) family (Apache-2.0) is three single-binary stores that each take OTLP/HTTP: [VictoriaTraces](https://docs.victoriametrics.com/victoriatraces/), [VictoriaMetrics](https://docs.victoriametrics.com/victoriametrics/single-server-victoriametrics/) and [VictoriaLogs](https://docs.victoriametrics.com/victorialogs/). One `type: victoria` entry drives all three. They also run on Helm (one chart per store) and VictoriaMetrics Cloud; no account needed locally.

| `type:` | `victoria` |
|---|---|
| Signals accepted | traces; metrics and logs when `metrics_endpoint` / `logs_endpoint` are set |
| Read back (`mode: read_only`) | traces; metrics and logs when the entry names those stores |
| Compose stack | `docker-compose/victoria/`: VictoriaTraces v0.13.0, VictoriaMetrics v1.158.0, VictoriaLogs v1.56.0 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **VictoriaTraces v0.13.0, VictoriaLogs v1.56.0, VictoriaMetrics v1.158.0.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; metrics: token totals, 8 model calls and 4 tool calls equal the local record; logs: line count per turn equal. Dashboard adapter: every check passed.
:::

## Quick start

```bash
docker compose -f docker-compose/victoria/docker-compose.yaml up -d
```

Each field takes the store's origin (the type appends the ingest path) or the full URL:

```yaml
backends:
  - type: victoria
    endpoint: http://localhost:10428          # VictoriaTraces → /insert/opentelemetry/v1/traces
    metrics_endpoint: http://localhost:8428   # VictoriaMetrics → /opentelemetry/v1/metrics
    logs_endpoint: http://localhost:9428      # VictoriaLogs → /insert/opentelemetry/v1/logs
logs:
  capture: true   # send Python log lines as OTel logs too
```

The startup banner reads `✓ Victoria at http://localhost:10428/insert/opentelemetry/v1/traces`. Each store has a `vmui`:

- Traces (Trace Explorer): http://localhost:10428/select/vmui
- Logs: http://localhost:9428/select/vmui/
- Metrics: http://localhost:8428/vmui

Metrics appear about 30 s after export (`-search.latencyOffset`).

## What `type: victoria` does

Three stores mean three hosts and three non-standard paths. The generic `otlp` type derives `/v1/metrics` and `/v1/logs` from the traces URL on one host, so it cannot reach VictoriaMetrics or VictoriaLogs. `type: victoria`:

1. Resolves `endpoint`, `metrics_endpoint` and `logs_endpoint` to the three stores' OTLP routes.
2. Turns a signal off when its store is not named. `metrics: true` without `metrics_endpoint` is a configuration error that skips the entry with a hint.
3. Sends `VL-Stream-Fields: service.name` on logs, so VictoriaLogs keys streams on the service, not on every resource attribute (`service.instance.id` changes with each Hermes process). `headers` overrides it.
4. Sends Basic auth to every store when `user` and `password` resolve (for `-httpAuth.*` deployments).
5. Enables the read adapter.

## Configuration reference

| Field | Meaning |
|---|---|
| `endpoint` | **Required.** VictoriaTraces origin or ingest URL. Also `OTEL_VICTORIA_ENDPOINT` |
| `metrics_endpoint` | VictoriaMetrics origin or ingest URL; metrics off without it. Also `OTEL_VICTORIA_METRICS_ENDPOINT` |
| `logs_endpoint` | VictoriaLogs origin or ingest URL; logs off without it. Also `OTEL_VICTORIA_LOGS_ENDPOINT` |
| `user` / `user_env`, `password` / `password_env` | Basic auth for all three stores (falls back to `OTEL_VICTORIA_USER` / `OTEL_VICTORIA_PASSWORD`) |
| `headers` | Extra headers on every signal; a `VL-Stream-Fields` here replaces the default |
| `metrics` / `logs` / `traces` | Per-signal switches. Metrics and logs follow their store; an explicit `true` needs the store named |
| `prometheus_url`, `logs_url`, `query_port`, `query_path`, `search_fetch`, `metrics_match`, `service_name` | Read path, see [Read adapter](#read-adapter). The first two default to `metrics_endpoint` / `logs_endpoint` |

No temporality preset: VictoriaMetrics stores cumulative points natively and converts exponential histograms to its `vmrange` histograms.

## Single backend (env vars)

```bash
export OTEL_VICTORIA_ENDPOINT=http://localhost:10428
export OTEL_VICTORIA_METRICS_ENDPOINT=http://localhost:8428
export OTEL_VICTORIA_LOGS_ENDPOINT=http://localhost:9428
export OTEL_PROJECT_NAME=hermes-otel-victoria
```

## What you'll see

- **VictoriaTraces** keeps `service.name` and the span name as stream fields and stores attributes with a prefix (`span_attr:`, `resource_attr:`, `scope_attr:`). Its Jaeger-compatible API returns Jaeger v1 JSON with every tag typed `string` (`"23571"`, `"false"`), the OTLP status as an `error` tag and the kind as a `span.kind` tag.
- **VictoriaMetrics**: the bundled stack sets `-opentelemetry.usePrometheusNaming`, so metrics are stored as `hermes_token_usage_total`, `gen_ai_client_token_usage_sum` / `_count` / `_bucket`, with every resource attribute as a label. Without the flag the dotted OTel names are kept.
- **VictoriaLogs**: one stream `{service.name="hermes-agent"}`. Every log and resource attribute is a flat field with its dots kept (`scope.name`, `hermes.session_id`, `trace_id`, `span_id`, `severity_number`, `severity_text`, `_msg`, `_time`).

## Read adapter

- **Traces**: the Jaeger-compatible API under `/select/jaeger` (`query_path`), Jaeger v1 grammar: `service` required, `tags` as JSON, `operation` exact, `minDuration` with a unit, `start` / `end` in µs. The adapter converts the string tags back and reads the status from the `error` tag, so `error="false"` is not an error. Whether `limit=N` keeps the newest traces is undocumented, so the adapter fetches `search_fetch` (default 500) and cuts the page.
- **Metrics**: the shared Prometheus reader on VictoriaMetrics (`prometheus_url`, default the `metrics_endpoint` origin). Counters are read as raw cumulative samples, counting the first sample. It expects Prometheus spelling: without the naming flag, the dotted names do not match the curated panels.
- **Logs**: LogsQL on VictoriaLogs (`logs_url`, default the `logs_endpoint` origin): `_time:[start, end)`, `trace_id:"…"`, `span_id:"…"`, `hermes.session_id:"…"`, `scope.name:"…"`, `severity_number:>=N`, `event.name:"…"` / `event.name:*`, and `_msg:~"…"` for text, then `| sort by (_time desc) | limit N`. Loggers come from `| stats by (scope.name) count()`. VictoriaLogs has no Loki API.
- The trace search cannot express `status = ok` or free text. No per-trace "open in" link (vmui's TraceID mode has no documented deep link); `ui_url` only sets the link to the UI.
- The adapter reads `user` / `password` from the entry (inline or `user_env` / `password_env`), not the `OTEL_VICTORIA_USER` / `OTEL_VICTORIA_PASSWORD` fallbacks the exporter uses.

## Caveats

- **VictoriaTraces is pre-1.0.** Its README says on-disk structures and API endpoints may change. The bundled stack pins v0.13.0.
- **Metric naming is a server flag.** Without `-opentelemetry.usePrometheusNaming`, VictoriaMetrics stores dotted names, which the read adapter does not treat as counters.
- A 30 s `-search.latencyOffset` on VictoriaMetrics and VictoriaTraces delays the newest samples.
- Limits: VictoriaMetrics 40 labels per series, 4096-char label values; VictoriaLogs and VictoriaTraces 1000 fields per line; VictoriaTraces `-search.maxTraces` 1000 and a 64 MiB request cap.
- VictoriaLogs stream cardinality follows `VL-Stream-Fields`; the type's default keeps one stream per service.
- About 35 MB resident for the three containers.

## Troubleshooting

- **`victoria requires endpoint`**: no `endpoint:` (VictoriaTraces) and no `OTEL_VICTORIA_ENDPOINT`.
- **`victoria metrics need metrics_endpoint`**: `metrics: true` without naming VictoriaMetrics.
- **Metrics list dotted names and no counters**: VictoriaMetrics runs without `-opentelemetry.usePrometheusNaming`.
- **Newest turn missing for half a minute**: the latency offset. Wait, or lower `-search.latencyOffset`.
