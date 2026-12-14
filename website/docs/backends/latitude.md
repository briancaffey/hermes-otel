---
sidebar_position: 19
title: "Latitude"
description: "Send Hermes traces to a self-hosted Latitude ingest service or Latitude cloud (OpenTelemetry GenAI semantic conventions)."
---

# Latitude

[Latitude](https://github.com/latitude-dev/latitude-llm) (MIT) is a prompt-engineering and agent-observability platform built on the OpenTelemetry GenAI semantic conventions. Its ingest service takes OTLP traces with a bearer key and a required project header. Each span is stored with operation, provider, model, tokens, cost and tool fields from the plugin's `gen_ai.*` attributes. Run it self-hosted (twelve containers plus Mailpit, about 18 GB of images, or the in-repo Helm chart) or on Latitude cloud (free tier).

| `type:` | `latitude` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/latitude/`: Latitude 0.3.126 (`latitude.env`) |
| Checked on 2.0 | not yet |

:::tip Verified live
Measured with hermes-otel 1.x on 2026-10-09: one real `hermes` turn through `type: latitude` into the bundled compose stack gave two span batches `SUCCESS`, and Latitude's ClickHouse then held 5 spans, 1 trace and 1 session for the project named in the header. See [Verified behavior](#verified-behavior).
:::

## Quick start

### Self-hosted

```bash
docker compose -f docker-compose/latitude/docker-compose.yaml up -d    # pulls ≈ 18 GB; first start ≈ 2 min
```

1. Open `http://localhost:3000` and enter any email.
2. Open the magic link from Mailpit at `http://localhost:8025`.
3. The profile step creates an organisation and a first project. Its slug is in the URL, for example `hermes-otel-s-project`.
4. Copy the API key from Settings → Organization → Keys (click the masked key).

```yaml
backends:
  - type: latitude
    endpoint: http://localhost:3002           # the ingest service, not the UI on 3000
    api_key_env: LATITUDE_API_KEY
    project: hermes-otel-s-project            # the project slug
```

The startup log shows `✓ Latitude at http://localhost:3002/v1/traces (traces only)`.

### Latitude cloud

```bash
export LATITUDE_API_KEY="..."
export LATITUDE_PROJECT="my-project"
```

```yaml
backends:
  - type: latitude                            # endpoint defaults to https://ingest.latitude.so
    api_key_env: LATITUDE_API_KEY
    project_env: LATITUDE_PROJECT
```

## Configuration reference

Latitude rejects spans that name no project. The entry is skipped with a message when the key or the project is missing. A self-hosted base is normalised to `/v1/traces`.

| Field | Meaning |
|---|---|
| `endpoint` | Ingest base: `http://localhost:3002` for the bundled stack. Default `https://ingest.latitude.so`. Also `OTEL_LATITUDE_ENDPOINT` / `LATITUDE_INGEST_URL`. |
| `api_key` / `api_key_env` | **Required.** API key, sent as `Authorization: Bearer`. Falls back to `OTEL_LATITUDE_API_KEY`, then `LATITUDE_API_KEY`. |
| `project` / `project_env` | **Required.** Project slug, sent as `X-Latitude-Project`. Falls back to `LATITUDE_PROJECT`. |
| `metrics` / `logs` | Off by default: the ingest service has only `/v1/traces` and health routes. |
| `headers` | Extra headers, merged on top (your `X-Latitude-Project` wins). |

## Single backend (env vars)

```bash
export OTEL_LATITUDE_API_KEY="..."           # enables Latitude together with the project
export LATITUDE_PROJECT="my-project"
# export OTEL_LATITUDE_ENDPOINT=http://localhost:3002
export OTEL_PROJECT_NAME=hermes-otel-latitude
```

`LATITUDE_API_KEY`, `LATITUDE_PROJECT` and `LATITUDE_INGEST_URL` fill in values but never turn export on. A key without a project is skipped.

## Verified behavior

Check the data in the stack's ClickHouse:

```bash
docker exec latitude-clickhouse-1 clickhouse-client -q \
  "SELECT table, sum(rows) FROM system.parts WHERE active AND database = 'latitude' GROUP BY table"
```

Measured with hermes-otel 1.x on 2026-10-09, one turn:

| | Observed |
|---|---|
| Plugin | `✓ Latitude at http://localhost:3002/v1/traces (traces only)`; `export Latitude: 4 span(s) -> SUCCESS`, `1 span(s) -> SUCCESS`; no metrics reader |
| ClickHouse | `latitude.spans` 5, `latitude.traces` 1, `latitude.sessions` 1 |

The `spans` table has `operation`, `provider`, `model`, `tokens_input` / `tokens_output` / `tokens_total`, `cost_*`, `tool_name` / `tool_input` / `tool_output`, `input_messages` / `output_messages`, filled from `gen_ai.*`. Per-span values were not inspected.

## Caveats

- **Traces only.** For token, tool and cost metrics add a second backend ([multi-backend](/backends/multi-backend)). Logs stay in the local store.
- **The heaviest stack in the repo.** About 18 GB of images and twelve containers. `latitude.env` keeps upstream's example secrets: regenerate `LAT_MASTER_ENCRYPTION_KEY` and `LAT_BETTER_AUTH_SECRET` before exposing it. Ports 3000–3002 are upstream's; 3000 collides with Langfuse and Grafana.
- **Latitude ships its own Hermes plugin** (`latitude-telemetry-hermes`). Running both traces every turn twice.
- **The API key is encrypted at rest**, so it cannot be read from Postgres. Copy it from the Keys page.
- No read adapter: use Latitude's UI, or the local store.

## Troubleshooting

- **`latitude requires project`**: set `project` to the slug in the project's URL (`/projects/<slug>/…`).
- **`401`**: wrong key, or an organisation key used against another organisation's project.
- **`4xx` with "project"** in the ingest log: the slug does not exist in the key's organisation.
