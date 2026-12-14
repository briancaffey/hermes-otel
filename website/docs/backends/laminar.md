---
sidebar_position: 17
title: "Laminar"
description: "Send Hermes traces and logs to a self-hosted Laminar or Laminar cloud: span types, tokens and cost per call."
---

# Laminar

[Laminar](https://github.com/lmnr-ai/lmnr) (Apache-2.0) is an agent-focused observability platform that takes OTLP over HTTP. It types the plugin's spans, fills token and cost columns from `gen_ai.usage.*`, and stores the plugin's log records next to the trace. Run it self-hosted (the "lite" compose: five containers, about 600 MB resident, or the Helm chart) or on Laminar cloud (free tier).

| `type:` | `laminar` |
|---|---|
| Signals accepted | traces, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/laminar/`: app images unpinned (upstream tags commits only) |
| Checked on 2.0 | not yet |

:::tip Verified live
Measured with hermes-otel 1.x on 2026-10-08: one real `hermes` turn through `type: laminar` into the bundled compose stack gave 5 spans and 39 log records, every batch `SUCCESS`, read back from Laminar's ClickHouse with span types and token counts filled. See [Verified behavior](#verified-behavior).
:::

## Quick start

### Self-hosted

```bash
docker compose -f docker-compose/laminar/docker-compose.yaml up -d
export LMNR_PROJECT_API_KEY=$(docker-compose/laminar/mint-api-key.sh)   # or Settings → API keys in the UI
```

```yaml
backends:
  - type: laminar
    endpoint: http://localhost:8100       # the app-server, not the UI on 5667
    api_key_env: LMNR_PROJECT_API_KEY
logs:
  capture: true
```

The startup log shows `✓ Laminar at http://localhost:8100/v1/traces (traces + logs)`. Open `http://localhost:5667` (any email; local sign-in has no password) → the project → Traces.

### Laminar cloud

```bash
export LMNR_PROJECT_API_KEY="..."
```

```yaml
backends:
  - type: laminar                         # endpoint defaults to https://api.lmnr.ai
    api_key_env: LMNR_PROJECT_API_KEY
logs:
  capture: true
```

## Configuration reference

The key is required on both editions (it names the project). A missing key skips the entry at startup with a message instead of a stream of 401s. A self-hosted base is normalised to `/v1/traces`, and `/v1/logs` is derived from it.

| Field | Meaning |
|---|---|
| `endpoint` | App-server base: `http://localhost:8100` for the bundled stack (upstream publishes 8000). Default `https://api.lmnr.ai`. Also `OTEL_LAMINAR_ENDPOINT` / `LMNR_BASE_URL`. |
| `api_key` / `api_key_env` | **Required.** Project API key, sent as `Authorization: Bearer`. Falls back to `OTEL_LAMINAR_API_KEY`, then `LMNR_PROJECT_API_KEY`. |
| `metrics` | Off by default: Laminar's `/v1/metrics` answers 200 and stores nothing. Set `true` only with a collector in front that stores them. |
| `logs` | On by default. |
| `headers` | Extra headers, merged on top (your `Authorization` wins). |

## Single backend (env vars)

```bash
export OTEL_LAMINAR_API_KEY="..."              # enables Laminar; cloud by default
# export OTEL_LAMINAR_ENDPOINT=http://localhost:8100   # self-hosted app-server
export OTEL_PROJECT_NAME=hermes-otel-laminar
```

`LMNR_PROJECT_API_KEY` and `LMNR_BASE_URL` fill in values but never turn export on. `OTEL_LAMINAR_ENDPOINT` without a key is skipped.

## Verified behavior

Check the data in the stack's ClickHouse:

```bash
docker exec hermes-otel-laminar-clickhouse clickhouse-client --user ch_user --password ch_passwd \
  -q "SELECT name, span_type, input_tokens, output_tokens FROM spans ORDER BY start_time DESC LIMIT 8; SELECT count() FROM logs"
```

Measured with hermes-otel 1.x on 2026-10-08, one turn, span names as then (`llm.<model>`, `api.<model>`):

| | Observed |
|---|---|
| Plugin | `export Laminar: 3 span(s) -> SUCCESS`, two single-span batches, nine log batches (39 records), all `SUCCESS`; no metrics reader created |
| Spans | 5: the root (`hermes-agent`), `llm.<model>` and two `api.<model>` typed LLM with `input_tokens` 14 281 / 14 413 and `output_tokens` 93 / 43, `terminal` typed TOOL |
| Logs | 39 records in the `logs` table with `trace_id` and `span_id` |
| Cost | 0: the model (`nvidia/nemotron-3-nano-omni`) is not in Laminar's price table |

## Caveats

- **Metrics are accepted and dropped.** Keep the default. For token, tool and cost metrics add a second backend ([multi-backend](/backends/multi-backend)).
- **The bundled stack adds a Quickwit init job** that upstream's images lack. Without it span full-text search never indexes. Trace views read ClickHouse and work either way.
- **Ingest is on the app-server port** (8100 bundled, 8000 upstream), not the frontend (5667).
- The app container images are tagged `latest` and by commit only, so the stack cannot pin a release.
- No read adapter: use Laminar's UI, or the local store.

## Troubleshooting

- **`laminar requires api_key`**: no key resolved. Set `api_key_env` or `LMNR_PROJECT_API_KEY` (the helper prints one for the bundled stack).
- **`401`**: the key belongs to another project or deployment. Mint one under Settings → API keys of the target project.
- **Spans arrive, search finds nothing**: the Quickwit indexes are missing (see Caveats). Check `docker compose … logs quickwit-init`.
