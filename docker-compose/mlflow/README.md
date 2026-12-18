# MLflow

[MLflow](https://mlflow.org) (Apache-2.0) ingests OTLP traces on its tracking
server and shows them in its GenAI Traces UI. One container,
`ghcr.io/mlflow/mlflow:v3.18.1`, with SQLite (upstream's compose adds Postgres
and an S3 store). Plugin type: `mlflow`.

## Why pick it
- MLflow computes trace-level token usage and **cost**
  (`mlflow.trace.tokenUsage`, `mlflow.trace.cost`) and groups by
  `mlflow.trace.session` = the Hermes session id.
- Request/response previews on the trace list; translators for GenAI
  semconv, OpenInference and OpenLLMetry.
- Traces land next to your experiments.

## Start / stop
```bash
docker compose -f docker-compose/mlflow/docker-compose.yaml up -d
docker compose -f docker-compose/mlflow/docker-compose.yaml down -v
```
UI: http://localhost:5001 (no login) → Experiments → Default → Traces.

## Point hermes-otel at it
```yaml
backends:
  - type: mlflow
    endpoint: http://localhost:5001
    # experiment_id: "0"     # default; the built-in Default experiment
```

## Verify
```bash
curl -s -X POST http://localhost:5001/api/3.0/mlflow/traces/search -H 'content-type: application/json' \
  -d '{"locations":[{"type":"MLFLOW_EXPERIMENT","mlflow_experiment":{"experiment_id":"0"}}],"max_results":5}' | head -c 600
```
Verified 2026-12-14 (v3.18.1, hermes-otel 2.0 unreleased branch): four turns,
the full 2.0 tree; each trace's `tokenUsage` equals the sum of its `chat` spans.

## Caveats
- Traces only: `/v1/metrics` and `/v1/logs` are 404. The `mlflow` type leaves
  both off; do not turn them on.
- The `x-mlflow-experiment-id` header is mandatory (400 without it); the type
  sends it.
- Host port is **5001**: macOS AirPlay Receiver owns 5000.
- About 1.2 GB resident at idle (four uvicorn workers); the image is 1.3 GB.
- MLflow refuses OTLP on the plain file store; SQLite works.
