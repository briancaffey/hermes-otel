---
sidebar_position: 1
title: "Overview"
description: "Every supported backend in one table: signals it takes, what the plugin can read back, the compose stack and when it was last checked on 2.0."
---

# Backends overview

The plugin exports OTLP over HTTP (gRPC with the generic `otlp` type), so any OTLP receiver works. Pick a backend below, start its compose stack, and add one `backends:` entry. Each backend page starts with the same four facts as this table.

## Signal support and read-back {#signal-support}

"Signals accepted" is what an entry of that `type:` exports by default; an explicit `traces` / `metrics` / `logs` on the entry wins. "Read back" is what Hermes Desktop and the other readers can query, so it is all a `mode: read_only` entry can use (see [read and write modes](/configuration/read-write-modes)). "no" means no read adapter: use the backend's own UI or the [local store](/configuration/local-store).

| Backend | `type:` | Signals accepted | Read back | Compose stack | Checked on 2.0 | Hosting |
|---|---|---|---|---|---|---|
| [Phoenix](/backends/phoenix) | `phoenix` | traces | traces | `phoenix/`: 23.0.0 | 2026-12-14 | local · Arize AX cloud |
| [Langfuse](/backends/langfuse) | `langfuse` | traces | traces | `langfuse/`: 3.227.1 | 2026-12-14 (v3; v4 not yet) | local · cloud |
| [LangSmith](/backends/langsmith) | `langsmith` | traces | no | none | not yet | cloud |
| [SigNoz](/backends/signoz) | `signoz` | traces, metrics, logs | traces, metrics, logs | `signoz/`: v0.154.0 | 2026-12-14 | local · cloud |
| [Jaeger](/backends/jaeger) | `jaeger` | traces | traces | `jaeger/`: 1.76.0; `jaeger-v2/`: 2.23.0 | 2026-12-14 | local |
| [Zipkin](/backends/zipkin) | `zipkin` | traces | traces | `zipkin/`: zipkin-otel 0.3.0 | 2026-12-14 | local |
| [GreptimeDB](/backends/greptime) | `greptime` | traces, metrics, logs | traces, metrics, logs | `greptime/`: v1.3.2 | 2026-12-14 | local · GreptimeCloud |
| [ClickStack](/backends/clickstack) | `clickstack` | traces, metrics, logs | traces, metrics, logs | `clickstack/`: 2.48.0 | 2026-12-14 | local · ClickHouse Cloud |
| [Victoria](/backends/victoria) | `victoria` | traces; metrics and logs when their endpoints are set | traces; metrics and logs when the entry names those stores | `victoria/`: traces v0.13.0, metrics v1.158.0, logs v1.56.0 | 2026-12-14 | local · cloud |
| [Aspire Dashboard](/backends/aspire) | `aspire` | traces, metrics, logs | traces, logs | `aspire/`: 13.6.5 | 2026-12-14 | local |
| [Gigapipe](/backends/gigapipe) | `gigapipe` | traces, metrics (cumulative only), logs | traces, metrics, logs | `gigapipe/`: v5.7.0 | 2026-12-14 | local · cloud |
| [Agenta](/backends/agenta) | `agenta` | traces | traces | `agenta/`: v0.133.3 | 2026-12-14 | local · cloud |
| [Grafana Tempo](/backends/tempo) | `tempo` | traces | traces; metrics and logs with `prometheus_url` / `loki_url` | `tempo/`: Tempo 3.1.2, Grafana 13.4.0 | 2026-12-14 | local · Grafana Cloud |
| [Grafana LGTM](/backends/lgtm) | `lgtm` | traces, metrics, logs | traces, metrics, logs | `lgtm/`: otel-lgtm 0.43.0 | 2026-12-14 | local |
| [Uptrace](/backends/uptrace) | `uptrace` | traces, metrics, logs | traces, metrics, logs | `uptrace/`: 2.2.0 | 2026-12-14 | local · self-hosted |
| [OpenObserve](/backends/openobserve) | `openobserve` | traces, metrics, logs | traces, metrics, logs | `openobserve/`: v1.2.0 | 2026-12-14 | local · self-hosted |
| [Parseable](/backends/parseable) | `parseable` | traces, metrics, logs | no | `parseable/`: v3.2.9 behind Collector 0.167.0 | 2026-12-14 | self-hosted · cloud |
| [Honeycomb](/backends/honeycomb) | `honeycomb` | traces, metrics, logs | no | none | not yet | cloud (US / EU) |
| [W&B Weave](/backends/weave) | `weave` | traces | no | none | not yet | W&B cloud · self-managed |
| [Elastic](/backends/elastic) | `elastic` | traces, metrics, logs | no | `elastic/`: 9.6.0 | not yet | Elastic Cloud · self-hosted |
| [OpenLIT](/backends/openlit) | `openlit` | traces, metrics, logs | no | `openlit/`: 2.2.0 | 2026-12-14 | local · Helm |
| [MLflow](/backends/mlflow) | `mlflow` | traces | no | `mlflow/`: v3.18.1 | 2026-12-14 | local · Databricks |
| [Comet Opik](/backends/opik) | `opik` | traces | no | `opik/`: 2.4.18 | 2026-12-14 | local · cloud |
| [Laminar](/backends/laminar) | `laminar` | traces, logs | no | `laminar/`: app images unpinned | not yet | local · cloud |
| [LangWatch](/backends/langwatch) | `langwatch` | traces, metrics, logs | no | `langwatch/`: 3.35.0 | tried 2026-12-14, nothing read back | local · cloud |
| [Latitude](/backends/latitude) | `latitude` | traces | no | `latitude/`: 0.3.126 | not yet | local · cloud |
| [Azure Monitor](/backends/azure-monitor) | `otlp` (through the Collector) | traces, metrics, logs | no | `collector/`: contrib 0.167.0 | not yet | Azure |
| [OpenTelemetry Collector](/backends/collector) | `otlp` | traces, metrics, logs | no | `collector/`: contrib 0.167.0 | 2026-12-14 | anywhere |
| [otel-desktop-viewer, otel-tui](/backends/viewers) | `otlp` | traces, metrics, logs | no | `otel-desktop-viewer/`: v0.9.1; otel-tui v0.7.5 | viewer 2026-12-14; otel-tui not yet | local |
| [telemetry.dev](/backends/telemetry) | `otlp` | traces, metrics, logs | no | none | not yet | cloud |
| [Generic OTLP](/backends/otlp) | `otlp` | traces, metrics, logs (turn off what the receiver rejects) | no | any | not applicable | anywhere |

Compose stacks are folders under [`docker-compose/`](https://github.com/briancaffey/hermes-otel/tree/main/docker-compose). "Checked on 2.0" is the date of the last live run with hermes-otel 2.0; the backend page's "Verified live" block has the numbers. A traces-only backend can be paired with a metrics backend through [multi-backend fan-out](/backends/multi-backend).

## Quick picks

| You want | Use |
|---|---|
| A trace on your laptop in a minute | [Phoenix](/backends/phoenix) (one container, UI on :6006), or [Aspire](/backends/aspire) (one container, all three signals) |
| An LLM trace UI with a cloud tier | [Langfuse](/backends/langfuse), [Opik](/backends/opik), [LangSmith](/backends/langsmith) |
| Traces plus the token, tool and cost metrics | [SigNoz](/backends/signoz), [LGTM](/backends/lgtm), [OpenObserve](/backends/openobserve) |
| All three signals in Grafana, one container | [LGTM](/backends/lgtm) |
| The Grafana APIs on ClickHouse | [Gigapipe](/backends/gigapipe) |
| All three signals in one database with SQL | [GreptimeDB](/backends/greptime), [ClickStack](/backends/clickstack) |
| The VictoriaMetrics family | [Victoria](/backends/victoria) |
| Plain distributed tracing | [Jaeger](/backends/jaeger), [Zipkin](/backends/zipkin), [Tempo](/backends/tempo) |
| Claude Code, Cursor or Hermes searching traces over MCP | [Jaeger](/backends/jaeger) v1 or [Tempo](/backends/tempo), with [the MCP query server](/configuration/mcp-query-server) |
| A cloud backend with a free tier and all three signals | [Honeycomb](/backends/honeycomb) |
| Traces next to experiments | [MLflow](/backends/mlflow), [W&B Weave](/backends/weave) |
| Your company's Collector, New Relic or Datadog | [Generic OTLP](/backends/otlp) |
| Azure Application Insights | [Azure Monitor](/backends/azure-monitor) through the [Collector](/backends/collector) |
| Several at once | [Multi-backend fan-out](/backends/multi-backend) |

## Other hosted platforms {#other-hosted-platforms}

Commercial hosted observability platforms that accept OTLP can be used as well: point a [Generic OTLP](/backends/otlp) entry at the platform's OTLP endpoint, or use a dedicated `type` where the [config reference](/reference/config-schema) lists one for it.

The plugin's author has not tested these platforms against a live account. Their settings come from each vendor's documentation, and the tables on this page do not cover them. If you use one, a report of what worked and what did not is welcome, and so is a contribution that verifies a platform: open an [issue](https://github.com/briancaffey/hermes-otel/issues).

## Metrics and your backend

Two metric settings depend on the backend. Details are on the [metrics reference](/reference/metrics).

| Backend | Temporality it wants | Preset | Exponential histograms |
|---|---|---|---|
| Grafana LGTM, Tempo-side Prometheus, Mimir | cumulative (delta is dropped unless `otlp-deltatocumulative` is on) | cumulative (default) | Prometheus 3.8+ native histograms; Mimir only with native-histogram ingestion on |
| OpenObserve | cumulative works; delta handling undocumented | cumulative (default) | not documented |
| ClickStack | either: stored as sent | cumulative (default) | stored (`otel_metrics_exponential_histogram`) |
| VictoriaMetrics | cumulative natively; delta stored as sent (query with `sum_over_time`) | cumulative (default) | converted to `vmrange` histograms |
| Gigapipe | **cumulative only**: delta points are rejected (`partial_success`) | cumulative (default) | converted to `_bucket` / `_sum` / `_count` |
| Aspire Dashboard | either (stored as sent) | cumulative (default) | **rejected**; keep `metrics_histogram: explicit` |
| GreptimeDB | either (stored as sent) | cumulative (default) | **rejected** (`ExponentialHistogram is not supported yet`); keep `metrics_histogram: explicit` |
| SigNoz | delta recommended; exponential histograms are delta-only and self-hosted-only | `delta` | self-hosted only |
| Uptrace | delta preferred, converts cumulative | `delta` | recommended |
| Honeycomb | either | cumulative (default) | not verified |
| Parseable, generic `otlp` | depends on the collector behind it | cumulative (default) | depends |
| Elastic | delta required (Elasticsearch does not handle cumulative histograms) | `delta` | accepted |
| Azure Monitor (through the Collector) | delta, per Microsoft; the `azuremonitor` target runs `cumulative_to_delta` | cumulative (default; the Collector converts) | required per Microsoft; not converted by the target |
| OpenLIT | cumulative stored as sent | cumulative (default) | stored |
| Datadog, New Relic, Logfire (generic `otlp`) | delta (Datadog rejects cumulative sums; Logfire dashboards stay empty on cumulative; New Relic prefers delta) | set `metrics_temporality: delta` | Datadog and New Relic accept them |

- Override per entry with `metrics_temporality: cumulative | delta`, or for every backend with the top-level key.
- `metrics_histogram: exponential` applies to every backend; use it only when all of them accept it.
- Opik and LangWatch total a trace by summing `gen_ai.usage.*` over every span. Their preset `root_usage: false` sends the session span and `hermes.turn` without the turn's token roll-up, so the trace total equals the sum of the `chat` spans. Other types keep the roll-up on the root.
- `hermes -z` exports metrics once, at exit. A single cumulative point from a fresh process counts as zero on Datadog and New Relic and goes stale after five minutes on Prometheus. Delta counts in full. Long-lived gateways are unaffected.

## Selecting one backend with environment variables

Without `backends:` in `hermes_otel.yaml`, environment variables pick one backend. First match wins:

1. `OTEL_LANGSMITH_API_KEY` (or `OTEL_LANGSMITH_ENDPOINT`) → LangSmith
2. Langfuse credentials + one `OTEL_LANGFUSE_*` variable (`OTEL_LANGFUSE_PUBLIC_API_KEY`, `OTEL_LANGFUSE_SECRET_API_KEY` or `OTEL_LANGFUSE_ENDPOINT`) → Langfuse
3. `OTEL_SIGNOZ_ENDPOINT` → SigNoz
4. `OTEL_UPTRACE_ENDPOINT` + DSN → Uptrace
5. `OTEL_OPENOBSERVE_ENDPOINT` + credentials → OpenObserve
6. `OTEL_PARSEABLE_ENDPOINT` + `OTEL_PARSEABLE_API_KEY` (or `PARSEABLE_API_KEY`) → Parseable
7. `OTEL_WEAVE_API_KEY` (or `OTEL_WEAVE_ENDPOINT` / `OTEL_WEAVE_BASE_URL`) + `WANDB_ENTITY` + `WANDB_PROJECT` → W&B Weave
8. `OTEL_HONEYCOMB_API_KEY` (or `OTEL_HONEYCOMB_ENDPOINT`) → Honeycomb
9. `OTEL_ELASTIC_ENDPOINT` → Elastic (`OTEL_ELASTIC_API_KEY` optional; a key alone never opts in, because Elastic has no default host)
10. `OTEL_OPENLIT_ENDPOINT` → OpenLIT (`OTEL_OPENLIT_API_KEY` optional, same rule)
11. `OTEL_MLFLOW_ENDPOINT` → MLflow (`MLFLOW_EXPERIMENT_ID` optional, default `0`)
12. `OTEL_OPIK_API_KEY` (cloud, with `OPIK_WORKSPACE`) or `OTEL_OPIK_ENDPOINT` → Comet Opik
13. `OTEL_LAMINAR_API_KEY` (cloud, or with `OTEL_LAMINAR_ENDPOINT`) → Laminar
14. `OTEL_LANGWATCH_API_KEY` (cloud, or with `OTEL_LANGWATCH_ENDPOINT`) → LangWatch
15. `OTEL_LATITUDE_API_KEY` + `LATITUDE_PROJECT` (cloud, or with `OTEL_LATITUDE_ENDPOINT`) → Latitude
16. `OTEL_AGENTA_API_KEY` (cloud, or with `OTEL_AGENTA_ENDPOINT`) → Agenta
17. `OTEL_CLICKSTACK_ENDPOINT` + `OTEL_CLICKSTACK_API_KEY` (or `HYPERDX_API_KEY`) → ClickStack
18. `OTEL_GREPTIME_ENDPOINT` → GreptimeDB (`OTEL_GREPTIME_DB`, `OTEL_GREPTIME_USER` / `OTEL_GREPTIME_PASSWORD` optional)
19. `OTEL_VICTORIA_ENDPOINT` → VictoriaTraces (`OTEL_VICTORIA_METRICS_ENDPOINT` / `OTEL_VICTORIA_LOGS_ENDPOINT` switch metrics and logs on)
20. `OTEL_ASPIRE_ENDPOINT` → Aspire Dashboard (`OTEL_ASPIRE_API_KEY` optional)
21. `OTEL_GIGAPIPE_ENDPOINT` → Gigapipe (`OTEL_GIGAPIPE_USER` / `OTEL_GIGAPIPE_PASSWORD` optional)
22. `OTEL_JAEGER_ENDPOINT` → Jaeger
23. `OTEL_ZIPKIN_ENDPOINT` → Zipkin
24. `OTEL_TEMPO_ENDPOINT` → Tempo
25. `OTEL_PHOENIX_ENDPOINT` → Phoenix

Vendor SDK variables (`LANGSMITH_API_KEY`, `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`, `WANDB_API_KEY`, `HONEYCOMB_API_KEY`, `ELASTIC_API_KEY`, `OPENLIT_API_KEY`, `MLFLOW_TRACKING_TOKEN`, `OPIK_API_KEY`, `LMNR_PROJECT_API_KEY`, `LANGWATCH_API_KEY`, `LATITUDE_API_KEY`, `HYPERDX_API_KEY`, `AGENTA_API_KEY`) only fill in credentials. They never switch export on by themselves, because other tools set them and Hermes loads `$HERMES_HOME/.env` into the process. When they are present without an `OTEL_*` opt-in, the startup log names the variable that would turn export on.

`backends:` in `hermes_otel.yaml` replaces this list. See [multi-backend fan-out](/backends/multi-backend).

## Running one locally

```bash
docker compose -f docker-compose/<name>/docker-compose.yaml up -d
docker compose -f docker-compose/<name>/docker-compose.yaml down -v   # remove it and its data
```

Each folder's README has the logins, the `backends:` snippet and a read-back query. [`docker-compose/README.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/README.md) has the port map, disk and memory budgets and the test loop. [Backend quirks](/backends/quirks) lists what each backend does differently and what the plugin does about it.

Three stacks have no page of their own and use `type: otlp`:

| Stack | Endpoint | Stored | Checked on 2.0 |
|---|---|---|---|
| `sigiro/` (Sigiro 0.1.0, binary image only) | `http://localhost:4378/v1/traces` | traces, metrics, logs | 2026-12-14 |
| `maple/` (Maple Local v0.6.4, FSL-1.1) | `http://localhost:4388/v1/traces` | traces, metrics, logs | 2026-12-14 |
| `langtrace/` (Langtrace 4.0.11) | `http://localhost:3040/api/trace`, header `x-api-key`, `metrics: false`, `logs: false` | traces (string and int attributes only) | not yet |

New Relic and Datadog take OTLP and work through [generic OTLP](/backends/otlp); they have no compose stack or page yet.
