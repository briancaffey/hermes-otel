---
sidebar_position: 18
title: "LangWatch"
description: "Send Hermes traces, metrics and logs to a self-hosted LangWatch or LangWatch cloud under /api/otel: threads per session, evaluation workflow."
---

# LangWatch

[LangWatch](https://github.com/langwatch/langwatch) (Apache-2.0) is an LLM observability and evaluation platform. Its OTLP routes take traces, metrics and logs under one `/api/otel` prefix. Each Hermes session becomes a thread; each trace shows input, output, token totals and timing. Run it self-hosted (five containers, about 1.9 GB resident, or the Helm chart) or on LangWatch cloud (free tier).

| `type:` | `langwatch` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/langwatch/`: LangWatch 3.35.0 |
| Checked on 2.0 | tried 2026-12-14, nothing read back (key script broken on 3.35.0) |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **LangWatch 3.35.0.** Read back: nothing. The stack started (health 204), but `mint-api-key.py` no longer finishes on 3.35.0 and the project key is no longer readable from Postgres, so no turn was sent (see Quirks).
:::

## Quick start

### Self-hosted

```bash
docker compose -f docker-compose/langwatch/docker-compose.yaml up -d      # ≈ 5 min until /api/health answers 204
uv run --with playwright python -m playwright install chromium            # once
export LANGWATCH_API_KEY=$(uv run --with playwright python docker-compose/langwatch/mint-api-key.py)
```

The helper signs up a local user, completes the onboarding wizard (organisation → starting point → first project) and prints the project's `sk-lw-…` key. The UI shows the key under Settings → API keys. On 3.35.0 the helper does not finish (see the tip above); the manual route was not re-checked on 3.35.0.

```yaml
backends:
  - type: langwatch
    endpoint: http://localhost:5560
    api_key_env: LANGWATCH_API_KEY
logs:
  capture: true
```

The startup log shows `✓ LangWatch at http://localhost:5560/api/otel/v1/traces`. Open `http://localhost:5560` → the project → Traces.

### LangWatch cloud

```bash
export LANGWATCH_API_KEY="sk-lw-..."
```

```yaml
backends:
  - type: langwatch                       # endpoint defaults to https://app.langwatch.ai
    api_key_env: LANGWATCH_API_KEY
logs:
  capture: true
```

## Configuration reference

The plugin completes the URL from the base (`http://localhost:5560`, the `/api/otel` prefix, or a full per-signal URL) and derives `/api/otel/v1/metrics` and `/api/otel/v1/logs`. The key is required.

| Field | Meaning |
|---|---|
| `endpoint` | Base URL (`http://localhost:5560`), the `/api/otel` prefix, or a full traces URL. Default `https://app.langwatch.ai`. Also `OTEL_LANGWATCH_ENDPOINT` / `LANGWATCH_ENDPOINT`. |
| `api_key` / `api_key_env` | **Required.** Project API key (`sk-lw-…`), sent as `Authorization: Bearer`. Falls back to `OTEL_LANGWATCH_API_KEY`, then `LANGWATCH_API_KEY`. |
| `project` / `project_env` | Optional project id, sent as `X-Project-Id`; only service keys need it. Falls back to `LANGWATCH_PROJECT_ID`. |
| `metrics` / `logs` / `traces` | All on by default. |
| `headers` | Extra headers, merged on top (your `Authorization` wins; add the legacy `X-Auth-Token` here if needed). |

## Single backend (env vars)

```bash
export OTEL_LANGWATCH_API_KEY="sk-lw-..."          # enables LangWatch; cloud by default
# export OTEL_LANGWATCH_ENDPOINT=http://localhost:5560
export OTEL_PROJECT_NAME=hermes-otel-langwatch
```

The SDK's `LANGWATCH_API_KEY`, `LANGWATCH_ENDPOINT` and `LANGWATCH_PROJECT_ID` fill in values but never turn export on. An endpoint without a key is skipped.

## Verified behavior

Check the data:

```bash
NOW=$(date +%s000); AUTH="X-Auth-Token: $LANGWATCH_API_KEY"
curl -s -H "$AUTH" -X POST http://localhost:5560/api/traces/search -H 'content-type: application/json' \
  -d "{\"pageSize\":3,\"startDate\":$((NOW-3600000)),\"endDate\":$NOW}"
docker exec hermes-otel-langwatch-clickhouse clickhouse-client --password langwatch -d langwatch \
  -q "select table, sum(rows) from system.parts where database='langwatch' and active group by table"
```

Measured with hermes-otel 1.x (one turn, undated):

| | Observed |
|---|---|
| Plugin | `✓ LangWatch at http://localhost:5560/api/otel/v1/traces`; 3 span batches and 8 log batches `SUCCESS`; metrics on for the backend |
| ClickHouse | `stored_spans` 5, `log_records` 39, `metric_data_points` 73, `trace_summaries` 4 |
| Search API | one trace, `metadata.thread_id` = the Hermes session id, `metrics.total_time_ms` 10 798, `completion_tokens` 262 |

## Caveats

- **The root's token roll-up is not sent to LangWatch.** LangWatch sums `gen_ai.usage.*` over every span, so the turn's roll-up on the session span and `hermes.turn` would double the trace's prompt tokens. The `langwatch` type defaults to `root_usage: false`: this entry's exporter sends those spans without `gen_ai.usage.*` / `llm.token_count.*` (`hermes.cost.*` and the rest stay). Trace totals then equal the sum of the `chat` spans. Other backends in the same config still get the roll-up. Set `root_usage: true` to send it anyway.
- **Slow first start.** About five minutes of ClickHouse migrations before `/api/health` answers 204. `docker compose ps` shows the app `Up` the whole time.
- **Heavy.** About 1.9 GB resident and a 2.8 GB app image; upstream states 4 CPU / 8 GB for the full stack. The bundled stack leaves out the NLP and evaluator services, so evaluations and topic clustering do not work locally.
- No read adapter: use LangWatch's UI, or the local store.

## Troubleshooting

- **`langwatch requires api_key`**: no key resolved. Run the helper or copy the key from Settings → API keys.
- **`401`**: the key belongs to another project, or it is a service key without `project`.
- **Nothing in the UI for minutes after `up -d`**: migrations are still running. Wait for `curl -i localhost:5560/api/health` to return 204.
