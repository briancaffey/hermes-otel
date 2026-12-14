---
sidebar_position: 29
title: "MLflow"
description: "Send Hermes traces to an MLflow 3.6+ experiment: GenAI Traces view, token and cost roll-ups."
---

# MLflow

[MLflow](https://mlflow.org) (Apache-2.0) ingests OpenTelemetry traces on its tracking server (3.6 and newer). Traces appear in an experiment's GenAI **Traces** view, with request and response previews, MLflow's own token and cost roll-ups, and sessions grouped by the Hermes session id. Run it self-hosted (one container with SQLite is enough), with the Helm chart, or on Databricks-managed MLflow.

| `type:` | `mlflow` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/mlflow/`: MLflow v3.18.1 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **MLflow v3.18.1.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; `chat` spans are CLIENT; each trace's `mlflow.trace.tokenUsage` equals the sum of its chat spans.
:::

## Quick start

Start the bundled stack (host port 5001, because macOS AirPlay Receiver owns 5000):

```bash
docker compose -f docker-compose/mlflow/docker-compose.yaml up -d
```

Add the backend:

```yaml
backends:
  - type: mlflow
    endpoint: http://localhost:5001
    # experiment_id: "0"        # default: the built-in Default experiment
```

The startup log shows `✓ MLflow at http://localhost:5001/v1/traces (traces only)`. Open `http://localhost:5001`, pick the experiment, then its **Traces** tab.

For another tracking server, use its base URL (`http://<host>:5000`). To use a specific experiment, create it in the UI and set `experiment_id`.

## Configuration reference

MLflow rejects an OTLP request without an `x-mlflow-experiment-id` header (400); the plugin always sends it. The endpoint is normalised to `/v1/traces`.

| Field | Meaning |
|---|---|
| `endpoint` | **Required.** Tracking server base URL (`http://localhost:5001` for the bundled stack). Also `OTEL_MLFLOW_ENDPOINT`. |
| `experiment_id` / `experiment_id_env` | Experiment that receives the traces, sent as `x-mlflow-experiment-id`. Default `"0"`. Falls back to `OTEL_MLFLOW_EXPERIMENT_ID`, then `MLFLOW_EXPERIMENT_ID`. |
| `workspace` | Optional, sent as `X-MLFLOW-WORKSPACE`. |
| `api_key` / `api_key_env` | Optional tracking token, sent as `Authorization: Bearer`. Falls back to `OTEL_MLFLOW_API_KEY`, then `MLFLOW_TRACKING_TOKEN`. |
| `metrics` / `logs` | Off by default: those routes answer 404. Set `true` only if a collector in front of MLflow takes them. |
| `headers` | Extra headers, merged on top (your `x-mlflow-experiment-id` wins). |

MLflow needs version 3.6 or newer and a **SQL backend store** (SQLite qualifies). The plain file store refuses OTLP.

## Single backend (env vars)

```bash
export OTEL_MLFLOW_ENDPOINT=http://localhost:5001
# export MLFLOW_EXPERIMENT_ID=3            # optional, default 0
# export MLFLOW_TRACKING_TOKEN=...          # optional
export OTEL_PROJECT_NAME=hermes-otel-mlflow
```

`OTEL_MLFLOW_ENDPOINT` alone turns export on. The experiment id and token never do.

## Check the data

```bash
curl -s -X POST http://localhost:5001/api/3.0/mlflow/traces/search -H 'content-type: application/json' \
  -d '{"locations":[{"type":"MLFLOW_EXPERIMENT","mlflow_experiment":{"experiment_id":"0"}}],"max_results":5}'
```

Each trace has `mlflow.trace.session` = the Hermes session id and `mlflow.trace.tokenUsage` computed from the `gen_ai.usage.*` attributes. Cost (`mlflow.trace.cost`) is filled only for models in MLflow's price table (OpenAI and Anthropic, for example); it was empty for `nvidia/nemotron-3-nano-omni` on 1.x.

## Caveats

- **Traces only.** For token, tool and cost metrics add a second backend ([multi-backend](/backends/multi-backend)).
- **The experiment must exist.** The server rejects an unknown `experiment_id`. `0` always exists.
- **Memory.** The default four uvicorn workers idle at about 1.2 GB; the image is 1.3 GB.
- No read adapter: use MLflow's UI or search API, or the local store.

## Troubleshooting

- **`400 Bad Request` on every export**: the experiment id is wrong. Check it exists in the UI.
- **`404` on `/v1/traces`**: MLflow older than 3.6, or a file-store server. Upgrade and use `--backend-store-uri sqlite:///…` (or Postgres).
- **`mlflow requires endpoint`**: no `endpoint:` and no `OTEL_MLFLOW_ENDPOINT`.
