# Laminar

[Laminar](https://github.com/lmnr-ai/lmnr) (Apache-2.0) is an agent-focused
observability platform. This is upstream's "lite" compose (Postgres,
ClickHouse, Quickwit, app-server, frontend) with its `.env` inlined, plus a
`quickwit-init` job that upstream's published images are missing. Plugin type:
`laminar`. Pinned: ClickHouse 26.5.7.64, Postgres 16.16, Quickwit v0.9.3. The
app-server and frontend stay on `latest` (`LAMINAR_VERSION`): upstream tags
them by commit only.

## Why pick it
- Span types, token counts, cost and model columns per span.
- Stores logs as well as traces.
- About 600 MB resident across five containers.

## Start / stop
```bash
docker compose -f docker-compose/laminar/docker-compose.yaml up -d
docker compose -f docker-compose/laminar/docker-compose.yaml down -v
```
UI: http://localhost:5667. Enter any email; local sign-in has no password.

## Get a project API key without the UI
```bash
export LMNR_PROJECT_API_KEY=$(docker-compose/laminar/mint-api-key.sh)
```
The script signs in through `/api/auth/sign-in/local-email`, creates a
workspace and project when the user has none, and calls `POST /api/cli/api-key`.

## Point hermes-otel at it
```yaml
backends:
  - type: laminar
    endpoint: http://localhost:8100
    api_key_env: LMNR_PROJECT_API_KEY
    # metrics are off by default for this type (answers 200 and drops the payload)
logs:
  capture: true
```

## Verify
```bash
docker exec hermes-otel-laminar-clickhouse clickhouse-client --user ch_user --password ch_passwd \
  -q "SELECT name, span_type, input_tokens, output_tokens, total_cost FROM spans ORDER BY start_time DESC LIMIT 8; SELECT count() FROM logs"
```
Not yet checked on 2.0. Measured with hermes-otel 1.x (span names as then):
model spans typed LLM, tool spans typed TOOL, and 40 log records from one turn.

## Caveats
- `/v1/metrics` returns 200 and stores nothing. The `laminar` type leaves
  metrics off; do not set `metrics: true`.
- **Published images skip Quickwit index creation.** The frontend logs
  "Quickwit indexes directory not found, skipping index initialization" and
  the app-server then fails every span indexing job with "index `spans_v2` not
  found". `quickwit-init` creates the three indexes from upstream's
  `frontend/lib/quickwit/indexes/`. Trace views read ClickHouse and work
  either way; the index feeds full-text span search.
- app-server is on **8100/8101** instead of upstream's 8000/8001.
- `LAMINAR_TELEMETRY_DISABLED=true` is set (upstream sends anonymised usage
  telemetry otherwise).
