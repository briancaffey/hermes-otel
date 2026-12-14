---
sidebar_position: 12
title: "Gigapipe (qryn)"
description: "Send Hermes traces, metrics and logs to Gigapipe (formerly qryn): OTLP in, the Tempo, Prometheus and Loki APIs out on one port, read back by the LGTM adapter."
---

# Gigapipe (formerly qryn)

[Gigapipe](https://github.com/metrico/gigapipe) (AGPL-3.0; `metrico/qryn` redirects there) is an observability store on ClickHouse. It takes OTLP for all three signals on one port and serves the Tempo, Prometheus and Loki query APIs on the same port, so the plugin reads it with its LGTM adapter plus a few Gigapipe-specific detours. It also runs as Gigapipe Cloud; no account needed locally.

| `type:` | `gigapipe` |
|---|---|
| Signals accepted | traces, metrics (cumulative only), logs |
| Read back (`mode: read_only`) | traces, metrics, logs |
| Compose stack | `docker-compose/gigapipe/`: Gigapipe v5.7.0, ClickHouse 24.9.3.128 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Gigapipe v5.7.0 with ClickHouse 24.9.3.128.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; metrics: token totals, 8 model calls and 4 tool calls equal the local record; logs: line count per turn equal. Dashboard adapter: tree, metrics and logs match; span kinds come back INTERNAL (Gigapipe's trace answer has no kind field). At the first check trace cards showed no model and the model filter found no 2.0 turn; the root fix should close that; not re-checked live.
:::

## Quick start

```bash
docker compose -f docker-compose/gigapipe/docker-compose.yaml up -d
```

```yaml
backends:
  - type: gigapipe
    endpoint: http://localhost:3110        # one port for ingest, the three query APIs and the UI
logs:
  capture: true
```

The startup banner reads `✓ Gigapipe at http://localhost:3110/v1/traces`. Open http://localhost:3110 for the built-in qryn-view, or point Grafana's Tempo, Prometheus and Loki data sources at the same URL.

## What `type: gigapipe` does

[Generic OTLP](/backends/otlp) or `type: lgtm` also export. `type: gigapipe`:

1. Completes `endpoint` to the traces URL and derives the metrics and logs URLs. Sends Basic auth from `user` / `password` (for deployments with `GIGAPIPE_LOGIN` / `GIGAPIPE_PASSWORD`).
2. Turns all three signals on, cumulative. Gigapipe rejects delta points one by one (`partial_success`); no temporality preset is needed because cumulative is the SDK default.
3. Enables the read adapter: the LGTM adapter with every read API on the entry's own origin, plus the detours below.

## Configuration reference

| Field | Meaning |
|---|---|
| `endpoint` | **Required.** Gigapipe's origin: `http://localhost:3110` (bundled stack) or `http://<host>:3100`. Also `OTEL_GIGAPIPE_ENDPOINT` |
| `user` / `user_env`, `password` / `password_env` | Basic auth (falls back to `OTEL_GIGAPIPE_USER` / `OTEL_GIGAPIPE_PASSWORD`) |
| `metrics` / `logs` / `traces` | Per-signal switches; all on by default |
| `headers` | Extra headers, merged over the generated ones |
| `query_port`, `prometheus_url`, `loki_url` | Read path: all default to the endpoint's origin. `loki_url: off` turns log reads off |
| `search_fetch`, `metrics_match`, `loki_selector`, `ui_url` | Read path, as for [`lgtm`](/backends/lgtm) |

## Single backend (env vars)

```bash
export OTEL_GIGAPIPE_ENDPOINT=http://localhost:3110
export OTEL_PROJECT_NAME=hermes-otel-gigapipe
```

## What you'll see

- **Traces** under the Tempo API. TraceQL works, `nestedSetParent < 0` included.
- **Metrics** under the Prometheus API in Prometheus spelling (`hermes_token_usage_total`, `gen_ai_client_token_usage_sum` / `_count` / `_bucket`, `target_info`).
- **Logs** under the Loki API, as streams whose labels are every log and resource attribute with dots turned into underscores (`hermes_session_id`, `trace_id`, `span_id`, `level`).

## Read adapter

Hermes Desktop and the other readers use the `lgtm` / `tempo` adapter, every URL on the one port, with four detours (observed on Gigapipe v5.5.3):

- **Cards come from the trace detail.** `/api/search` with a TraceQL `q` returns one row per trace, but `| select(...)` returns no attributes. The adapter fetches `/api/traces/{id}` per card and takes model, tokens and session from the root span. On a kind or tool search it uses the first matching span; with a kind filter the card shows that span's start and duration, with only a tool filter the card is the root.
- **The detail is pre-1.0 OTLP JSON**: `resourceSpans` with `instrumentationLibrarySpans`, every attribute a `stringValue`, no `kind`, the resource reduced to `collector=gigapipe` and the service on each span's `serviceName`. The adapter reshapes it into `batches` / `scopeSpans`, converts values back, and makes one batch per service. Every span reads back as `INTERNAL`.
- **Counters via `query_range` on the 15 s rollup.** A range-vector instant query (`name[3600s]`) returns an empty result, so counters are read at step 15 with a five-minute look-behind and turned into per-bucket increases, counting the first sample. Gauges use the normal `query_range` aggregate.
- **Label-only Loki streams.** The level is a `level` label (no `severity_number` / `severity_text`), there is no scope (logger) label, and every attribute is a label. LogQL uses `trace_id`, `span_id`, `hermes_session_id`, `event_name`, `level=~"WARN|…"` and `|=` for text. The logger filter and the loggers list come back empty.
- `status = ok`, free text and raw TraceQL work as on Tempo; roots-only is a server predicate. No "open in" link unless `ui_url` names a Grafana (qryn-view has no documented deep link).

## Caveats

- **AGPL-3.0.**
- **PromQL is served from the 15 s rollup** (`METRICS_15S_ENABLED`); raw samples live 7 days (`SAMPLES_DAYS`). An [upstream bug](https://github.com/metrico/gigapipe/issues/1027) makes a coarse, unaligned `query_range` come back empty; the adapter reads at step 15 and buckets itself.
- **Delta metrics are rejected** per point. Keep the cumulative default.
- **No logger in log reads**: Gigapipe keeps no scope label.
- TraceQL's unary `!()` is [unsupported upstream](https://github.com/metrico/gigapipe/issues/988).
- Trace ids come back upper-case from a tag search and lower-case from TraceQL; the adapter lower-cases and pads them.
- About 16 MB resident for Gigapipe, about 300 MB for ClickHouse.

## Troubleshooting

- **`gigapipe requires endpoint`**: no `endpoint:` and no `OTEL_GIGAPIPE_ENDPOINT`.
- **A counter reads zero**: the five-minute look-behind treats a series seen before the window as already running. Widen the window or wait for the next sample.
- **Cards without model or tokens**: the detail fetch failed (check the backend URL); the search row carries none.
