---
sidebar_position: 11
title: "ClickStack"
description: "Send Hermes traces, metrics and logs to ClickStack (HyperDX), ClickHouse's observability stack in one container; the read adapter queries ClickHouse directly."
---

# ClickStack (HyperDX)

[ClickStack](https://clickhouse.com/docs/use-cases/observability/clickstack) (MIT) is ClickHouse, an OpenTelemetry Collector, MongoDB and the HyperDX UI, as one all-in-one image or a four-container compose file. It stores all three signals in the standard OTel ClickHouse-exporter tables, and the read adapter queries those tables. It also runs on Helm and ClickHouse Cloud; locally it needs only the account the stack creates.

| `type:` | `clickstack` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | traces, metrics, logs |
| Compose stack | `docker-compose/clickstack/`: ClickStack all-in-one 2.48.0 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **ClickStack all-in-one 2.48.0.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; metrics: token totals, 8 model calls and 4 tool calls equal the local record; logs: line count per turn equal. Dashboard adapter: Re-checked after the root fix (the session root now carries its turn's model, provider and prompt): every check passed (42 of 42).
:::

## Quick start

```bash
docker compose -f docker-compose/clickstack/docker-compose.yaml up -d
export OTEL_CLICKSTACK_API_KEY="$(docker-compose/clickstack/mint-api-key.sh)"
```

The script creates the first HyperDX account, reads the team's **ingestion API key**, and waits for the Collector's OTLP receivers (they start only once a team exists). Then:

```yaml
backends:
  - type: clickstack
    endpoint: http://localhost:4408          # the Collector's OTLP/HTTP (4318 in the container)
    api_key_env: OTEL_CLICKSTACK_API_KEY
    query_port: 8124                         # read path: ClickHouse over HTTP
    user: api
    password: api
    ui_url: http://localhost:3050
logs:
  capture: true
```

The startup banner reads `✓ ClickStack at http://localhost:4408/v1/traces`. Open http://localhost:3050 and log in with the account the script created (`hermes@example.com` / `HermesOtel-local-1` by default). The turn is under Traces, with Logs and Metrics beside it.

For a ClickStack elsewhere, point `endpoint` at its Collector's OTLP/HTTP port and take the key from Team Settings → API Keys.

## What `type: clickstack` does

[Generic OTLP](/backends/otlp) with a hand-written `authorization` header also works (the vendor's own recipe). `type: clickstack` adds:

1. Completes `endpoint` to the traces URL and derives the metrics and logs URLs.
2. Reads the key from `api_key` / `api_key_env` (falls back to `OTEL_CLICKSTACK_API_KEY`, `HYPERDX_API_KEY`) and sends it as a bare `authorization: <key>` header. A `Bearer` prefix also works.
3. Skips the entry at startup, with a hint, when no key resolves.
4. Turns all three signals on, cumulative metrics (the ClickHouse exporter stores every point as sent; no temporality preset).
5. Enables the read adapter.

## Configuration reference

| Field | Meaning |
|---|---|
| `endpoint` | **Required.** The Collector's OTLP/HTTP base: `http://localhost:4408` (bundled stack) or `http://<host>:4318`. Also `OTEL_CLICKSTACK_ENDPOINT` |
| `api_key` / `api_key_env` | **Required.** The team's ingestion key (falls back to `OTEL_CLICKSTACK_API_KEY`, `HYPERDX_API_KEY`). Prefer `api_key_env` |
| `metrics` / `logs` / `traces` | Per-signal switches; all on by default |
| `headers` | Extra headers, merged over the generated ones |
| `query_port` | Read path: ClickHouse HTTP port (default `8123`; `8124` on the bundled stack) |
| `user` / `user_env`, `password` / `password_env` | Read path: ClickHouse credentials. On the all-in-one image `default` answers only from inside the container; `api` / `api` answers from the host |
| `database` | Read path: ClickHouse database (default `default`) |
| `traces_table`, `logs_table` | Read path: table names (defaults `otel_traces`, `otel_logs`) |
| `metrics_match` | Read path: regex on metric names (default: the plugin's namespaces, which keeps the Collector's `otelcol_*` gauges out) |
| `ui_url` | Read path: HyperDX UI origin, for an "open in" link to its search page |
| `service_name` | Read path: the service every trace search names (default: the `service.name` the plugin exports under) |

## Single backend (env vars)

```bash
export OTEL_CLICKSTACK_ENDPOINT=http://localhost:4408
export OTEL_CLICKSTACK_API_KEY=...          # or HYPERDX_API_KEY
export OTEL_PROJECT_NAME=hermes-otel-clickstack
```

`HYPERDX_API_KEY` alone never turns export on; the endpoint variable is the opt-in.

## What you'll see

HyperDX indexes every span attribute (`SpanAttributes.gen_ai.usage.input_tokens:>1000`). The trace view shows `invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat`, with `execute_tool` spans under the turn. Log lines written inside a span link to it by `TraceId` / `SpanId`. The plugin sends both `llm.*` and `gen_ai.*` attributes, so either search works.

ClickHouse tables (`default` database):

- `otel_traces`: one row per span. `SpanAttributes` and `ResourceAttributes` are `Map(String, String)` (every value a string). `Duration` in ns, `StatusCode` `Ok` / `Error` / `Unset`, `Events.*` arrays, `ParentSpanId` empty on the root.
- `otel_logs`: `Body`, `SeverityText` (lower-cased by the Collector), `SeverityNumber`, `ScopeName` (the Python logger), `TraceId`, `SpanId`, `LogAttributes`.
- `otel_metrics_sum`, `otel_metrics_gauge`, `otel_metrics_histogram` (`Count`, `Sum`, `BucketCounts`): keyed by the dotted `MetricName` (`hermes.token.usage`), `TimeUnix` in seconds, `Attributes` with the original keys (`gen_ai.tool.name`, `token_type`).

## Read adapter

Hermes Desktop and the other readers query ClickHouse over HTTP (`query_port`, Basic auth from `user` / `password`):

- **Traces**: SQL on `otel_traces`. Every search field is a server-side predicate: roots only (`ParentSpanId = ''`), `status = ok`, free text (`ILIKE` on `SpanAttributes['input.value']` / `output.value`), and a raw SQL predicate ANDed into the `WHERE`.
  - A kind or tool filter searches every span and keeps the earliest match per trace. With a kind filter that span is the card. With only a tool filter the card is the trace's root (one more query), carrying the matched span's attributes.
  - String values are converted back to numbers and booleans, except on id-like keys.
  - Each trace links to HyperDX search when `ui_url` is set.
- **Metrics**: dotted names as stored. Histograms are listed as `<name>.sum` and `<name>.count`. Counters and histogram sums and counts are read as raw cumulative samples with a five-minute look-behind and turned into per-bucket increases, counting the first sample; gauges stay raw. `group_by` takes either spelling (`tool.name` finds `tool_name`).
- **Logs**: SQL on `otel_logs`, filtered by trace, span, logger, severity, text, session (`LogAttributes['hermes.session_id']`) and event (`LogAttributes['event.name']`).

## Caveats

- **The ingestion key is required** and minted per team. `mint-api-key.sh` mints it headlessly (registration API, then the key from MongoDB); the image has no env var to pre-seed one.
- Without a key `/v1/traces` answers 401; a wrong key answers 401 `provided authorization does not match expected scheme or token`.
- **An account is required** on the published image. The Dockerfile's `all-in-one-noauth` target has no published tag.
- The OTLP receivers (4317 / 4318) are absent until the first team exists, and come up about 20 s after registration.
- Every map value is a string; the adapter, not ClickHouse, converts ints, bools and doubles back.
- Retention defaults to 3 days (`TABLES_TTL`).
- Upstream calls the all-in-one image unfit for production (four processes in one container). The four-container compose file in the HyperDX repo is the production shape; the same `type: clickstack` entry works with it (OTLP on its Collector, ClickHouse on its own port).
- Image size 2.6 GB; about 1.1 GB resident.

## Troubleshooting

- **`clickstack requires api_key`**: no key resolved. Run `mint-api-key.sh` or copy it from Team Settings → API Keys.
- **Every export is a 401**: wrong team key, or the key was regenerated in the UI.
- **`connection refused` on 4408 right after start**: the receivers start only once a team exists. Create the account (or run the script) and retry.
- **`ClickHouse rejected the credentials`** when reading: `default` is localhost-only on the all-in-one image. Set `user: api`, `password: api`.
