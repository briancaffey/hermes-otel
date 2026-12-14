---
sidebar_position: 13
title: "Elastic"
description: "Send Hermes traces, metrics and logs to Elastic: Elastic Cloud managed OTLP or a self-hosted EDOT Collector."
---

# Elastic

[Elastic](https://www.elastic.co/observability) stores OpenTelemetry traces, metrics and logs in Elasticsearch data streams. One `type: elastic` entry covers Elastic Cloud and a self-hosted EDOT Collector. Cost depends on your Elastic license or plan.

| `type:` | `elastic` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/elastic/`: Elastic 9.6.0 |
| Checked on 2.0 | not yet |

The two deployment shapes:

- **Elastic Cloud (managed OTLP, "mOTLP").** One `https://<deployment>.ingest.<region>.<csp>.elastic.cloud` endpoint per project or deployment. Auth is `Authorization: ApiKey <key>` (not `Bearer`). The classic APM Server host (`https://<hash>.apm.<region>.<csp>.elastic-cloud.com`) takes the same requests and key, so either URL works.
- **Self-hosted EDOT Collector.** Your own [Elastic Distribution of OpenTelemetry](https://github.com/elastic/elastic-agent) collector. Usually no auth.

## Quick start

### Elastic Cloud (mOTLP)

1. Copy the managed OTLP endpoint from Kibana (**Add data → OpenTelemetry**).
2. Create an API key (**Stack Management → API Keys**, or `POST /_security/api_key` with `name: "hermes-otel"`). It needs the `apm` application's `event:write` privilege, which Kibana's OpenTelemetry onboarding creates. Without it the endpoint answers `401`.
3. Configure:

```yaml
backends:
  - type: elastic
    endpoint: https://<deployment>.ingest.<region>.<csp>.elastic.cloud
    api_key_env: OTEL_ELASTIC_API_KEY
```

```bash
export OTEL_ELASTIC_API_KEY="<base64 api key>"
```

The plugin appends `/v1/traces`, `/v1/metrics` and `/v1/logs` and sends `Authorization: ApiKey <key>` on every export. Elastic Cloud has not been tested live; the self-hosted path has.

### Self-hosted EDOT Collector

```yaml
backends:
  - type: elastic
    endpoint: http://localhost:4318   # your collector's OTLP/HTTP port; the bundled stack uses http://127.0.0.1:14319
```

With no key, the plugin sends no `Authorization` header. If your collector has auth on, set a key; the header is the same.

The local stack (Elasticsearch, Kibana, EDOT Collector) is in [`docker-compose/elastic/`](https://github.com/briancaffey/hermes-otel/tree/main/docker-compose/elastic). Ports bind to 127.0.0.1: Elasticsearch 19201, Kibana 15602, collector 14319.

```bash
docker compose -f docker-compose/elastic/docker-compose.yaml up -d
uv run --extra dev python scripts/verify_elastic.py   # export a sample session and check it in ES
./scripts/import_elastic_dashboard.sh                 # optional: the hermes-otel dashboard in Kibana
```

Wait a minute after `up -d` before the first export. The first bulk request creates the index templates and data streams and can exceed the collector's timeout; the collector then logs `bulk indexer flush error: context deadline exceeded` and drops the batch. The bundled `otel.yaml` sets a 90 s timeout with retries and a queue for this. The compose file turns the disk watermark off, so a Docker VM over 90 % full does not leave the cluster red.

Kibana is at `http://127.0.0.1:15602` (security off). The bundled dashboard (`docker-compose/elastic/dashboards.ndjson`) has five panels: top span names, spans by operation, token usage by type (sum of `hermes.token.usage`), median tool-call duration per tool (ES|QL over the `execute_tool` spans' `duration`), and messages per model (sum of `hermes.model.usage`). [`dashboard.png`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/elastic/dashboard.png) shows it with the sample session.

### Importing into a security-enabled Kibana

Kibana with security on (Elastic Cloud, or `xpack.security.enabled=true`) rejects an unauthenticated import with `401`. Pass credentials in the environment:

```bash
# API key (recommended): Stack Management → API Keys, or
# POST /_security/api_key with {"name": "hermes-otel-dashboard"}
export KIBANA_API_KEY="<base64 api key>"
./scripts/import_elastic_dashboard.sh https://<your-kibana>:5601

# or basic auth
export KIBANA_USERNAME=elastic KIBANA_PASSWORD="<password>"
./scripts/import_elastic_dashboard.sh https://<your-kibana>:5601
```

- `KIBANA_API_KEY` wins when both are set. With neither, the request goes unauthenticated.
- The script passes credentials to `curl` on stdin, so they do not appear in `ps`.
- Import once. The import uses `createNewCopies=true`; a second import makes a copy whose panels lose their data views. To reimport, delete the `hermes-otel` dashboard and its two data views first.
- The script exits non-zero if Kibana is unreachable, answers non-200, or answers `"success": false` (it lists the failed object ids). On success it prints `successCount`.

## What `type: elastic` does

[Generic OTLP](/backends/otlp) also works with a hand-written endpoint and header. `type: elastic` adds:

1. The key from `api_key:`, `api_key_env:`, or `OTEL_ELASTIC_API_KEY` / `ELASTIC_API_KEY`.
2. `Authorization: ApiKey <key>`, the scheme mOTLP requires; no header without a key.
3. `metrics_temporality: delta` by default. Elasticsearch does not handle cumulative histograms ([Elastic OTel limitations](https://www.elastic.co/docs/reference/opentelemetry/compatibility/limitations#histogram-and-counter-temporality)), and converts cumulative counters lossily. Override with `metrics_temporality: cumulative` if your pipeline converts downstream.
4. `dataset` / `namespace` routed to the `data_stream.*` Resource attributes (see [Data streams](#data-streams)).

## Configuration reference

| Field | Type | Description |
|---|---|---|
| `endpoint` | string | **Required.** mOTLP URL or EDOT Collector OTLP/HTTP base. Also `OTEL_ELASTIC_ENDPOINT`. A base URL gets the `/v1/*` suffixes; a `/v1/metrics` or `/v1/logs` URL is reduced to the base first |
| `api_key` | string | API key. Prefer `api_key_env`. Sent as `Authorization: ApiKey <key>` |
| `api_key_env` | string | Env var holding the key (falls back to `OTEL_ELASTIC_API_KEY`, `ELASTIC_API_KEY`) |
| `dataset` | string | `data_stream.dataset` Resource attribute (the collector appends `.otel`) |
| `namespace` | string | `data_stream.namespace` Resource attribute |
| `metrics_temporality` | string | `delta` by default for this type; `cumulative` overrides |

There is no read adapter, so read the data in Kibana.

In single-backend (env-var) mode, `OTEL_ELASTIC_ENDPOINT` selects Elastic. A key alone does not, because there is no default host.

## Data streams

Elasticsearch names data streams `<type>-<dataset>-<namespace>` from the `data_stream.*` Resource attributes. Without routing, the collector's `otel` mapping mode uses `generic.otel` and `default`, so data lands in `traces-generic.otel-default`, `metrics-generic.otel-default` and `logs-generic.otel-default`. To give Hermes its own streams:

```yaml
backends:
  - type: elastic
    endpoint: https://<hash>.apm.eu-west-1.gcp.elastic-cloud.com:443
    api_key_env: OTEL_ELASTIC_API_KEY
    dataset: hermes_otel
    namespace: agents
```

The collector appends `.otel`, so spans land in `traces-hermes_otel.otel-agents`, metrics in `metrics-hermes_otel.otel-agents`, logs in `logs-hermes_otel.otel-agents` (observed on EDOT 9.5.5).

- Valid values: lowercase letters, digits, `_` and `.`, up to 100 characters, no `-` (the collector would rewrite it to `_`). An invalid value logs `backend 'elastic' skipped: elastic dataset '…' is not a valid data-stream component` at startup and that entry is skipped; Hermes keeps running.
- Both attributes go on the plugin's one shared Resource. In a [multi-backend](/backends/multi-backend) config the other backends see them too (harmless), and two `elastic` entries with different values conflict at startup.

## Logs

Turn logs on with `logs: {capture: true}` (off by default). Records land in `logs-<dataset>-<namespace>`. The SDK batches log records, so the last few records of a short-lived session may not flush before exit.

## Troubleshooting

- **`401 Unauthorized`**: the key is wrong, expired, or lacks `event:write`. The plugin always uses `ApiKey`; check the key in Kibana (**Stack Management → API Keys**).
- **`elastic requires endpoint`**: no `endpoint:` and no `OTEL_ELASTIC_ENDPOINT`. There is no default host.
- **Metrics missing or wrong bucket counts**: temporality mismatch. Keep the `delta` preset.
- **Plugin logs `SUCCESS` but nothing lands**: the collector accepted the batch and failed to index it. Check `docker logs hermes-otel-edot` for `bulk indexer flush error` and `curl :19201/_cluster/health` for `red` (unassigned shards after a disk-watermark trip or a cold start).
