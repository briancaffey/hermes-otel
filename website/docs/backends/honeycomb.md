---
sidebar_position: 25
title: "Honeycomb"
description: "Send Hermes traces, metrics and logs to Honeycomb's cloud over OTLP/HTTP."
---

# Honeycomb

[Honeycomb](https://www.honeycomb.io/) is a cloud observability platform (US or EU) with a free tier. It takes OTLP/HTTP directly, so no collector is needed.

| `type:` | `honeycomb` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | none (SaaS) |
| Checked on 2.0 | not yet |

:::tip Verified live
Tested with hermes-otel 1.x against a real Honeycomb free-tier account (US, a modern "Environments" key): a real `hermes` turn fanned spans out to Honeycomb alongside Phoenix, the OTLP export returned success, and Honeycomb auto-created the datasets. See [Verified behavior](#verified-behavior).
:::

## Quick start

Put the ingest key in an env var:

```bash
export HONEYCOMB_API_KEY="hcaik_..."
```

Add the backend to `hermes_otel.yaml`:

```yaml
backends:
  - type: honeycomb
    region: us                 # us (default) or eu
    api_key_env: HONEYCOMB_API_KEY
```

The plugin fills in the ingest endpoint, the `x-honeycomb-team` header and the per-signal paths. The startup log shows `✓ Honeycomb at https://api.honeycomb.io/v1/traces`. Data lands in a dataset named after `service.name` (see [Datasets](#datasets)).

The [generic OTLP](/backends/otlp) type also works if you write the endpoint and header yourself. `type: honeycomb` adds the region default, the header, all three signals on, and skips the entry at startup when no key resolves.

## Configuration reference

| Field | Meaning |
|---|---|
| `region` | `us` (default) → `https://api.honeycomb.io/v1/traces`, `eu` → `https://api.eu1.honeycomb.io/v1/traces`. Ignored if `endpoint` or `OTEL_HONEYCOMB_ENDPOINT` is set. Any other value is an error and the entry is skipped. |
| `api_key` / `api_key_env` | **Required.** Ingest key, sent as `x-honeycomb-team`. Falls back to `OTEL_HONEYCOMB_API_KEY`, then `HONEYCOMB_API_KEY`. |
| `dataset` | Optional, sent as `x-honeycomb-dataset`. Only Classic keys honor it (see [Datasets](#datasets)). |
| `endpoint` | Optional full `/v1/traces` URL; overrides `region`. Also `OTEL_HONEYCOMB_ENDPOINT`. |
| `metrics` / `logs` / `traces` | Per-signal switches. All on by default. |
| `headers` | Extra headers, merged on top of the generated ones. |

Export is OTLP/HTTP (`protocol: grpc` exists only on `type: otlp`). The metrics and logs URLs are the traces URL with `/v1/metrics` and `/v1/logs`.

## Single backend (env vars)

Without a `backends:` list, the plugin picks Honeycomb when `OTEL_HONEYCOMB_API_KEY` is set (US endpoint), or when `OTEL_HONEYCOMB_ENDPOINT` is set and a key resolves. `HONEYCOMB_API_KEY` alone fills in the key but does not turn export on.

```bash
export OTEL_HONEYCOMB_API_KEY="hcaik_..."
# export OTEL_HONEYCOMB_ENDPOINT="https://api.eu1.honeycomb.io/v1/traces"   # EU
export OTEL_PROJECT_NAME=hermes-otel-honeycomb
```

## Datasets

Routing depends on the key type.

**Modern "Environments" keys** (most accounts):

- Traces go to a dataset named after the `service.name` resource attribute, created on first use.
- Metrics go to the environment's default `Metrics` dataset.
- Logs are ingested as events.
- `x-honeycomb-dataset` is ignored, so leave `dataset` unset. Set the trace dataset name through `service.name` (for example `OTEL_PROJECT_NAME`).

**Classic keys** (legacy, 32 characters): `x-honeycomb-dataset` is required for every signal. Set `dataset`.

The same headers go to all three exporters, so `dataset` applies to every signal.

## Verified behavior

Measured with hermes-otel 1.x (undated) on a US free-tier account with a modern key, Honeycomb next to Phoenix:

- Startup: `✓ Honeycomb at https://api.honeycomb.io/v1/traces`; metrics and logs went to Honeycomb only (Phoenix is traces-only).
- Export: `SpanExportResult.SUCCESS`; the full turn had no export errors.
- Ingestion: a trace dataset named from `service.name` (~16 columns of GenAI / `llm.*` attributes) and the default `Metrics` dataset. A `dataset:` in config changed neither.
- Not confirmed: column names and span contents. The key lacked `columns` and `queries` scope, so the API could not list columns or run queries.

## With a local backend

Each backend has its own batch processor and thread, so a slow one does not block the others. Common setup: local Phoenix to read traces, Honeycomb for cloud storage.

```yaml
query_backend: phoenix
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
  - type: honeycomb
    region: us
    api_key_env: HONEYCOMB_API_KEY

logs:
  capture: true
```

Traces go to both. Metrics and logs go only to Honeycomb. See [Multi-backend fan-out](/backends/multi-backend).

## Limitations

- **Export only.** There is no read adapter. Honeycomb's [Query Data API](https://api-docs.honeycomb.io/api/query-data) needs the Enterprise plan, is asynchronous, returns aggregates rather than raw spans, and covers 7 days. Read Honeycomb data in its own UI, and point `query_backend` at a local backend or use the local store.
- **Dataset header ignored on modern keys.** See [Datasets](#datasets).

## Troubleshooting

**`Unknown API key` / HTTP 401 at startup.** The key belongs to the other region. Set `region:` to match.

**Metrics are not in the dataset I named.** On a modern key they always go to `Metrics`.

**`✓ Honeycomb at ...` but nothing in the UI.** Check the environment (keys are per environment) and the dataset named after `service.name`. Ingest can lag a few seconds.

## See also

- [Generic OTLP](/backends/otlp)
- [Multi-backend fan-out](/backends/multi-backend)
- [OTel logs](/configuration/logs)
- [Send Data to Honeycomb with OpenTelemetry](https://docs.honeycomb.io/send-data/opentelemetry) (upstream)
