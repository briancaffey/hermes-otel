# LangWatch

[LangWatch](https://github.com/langwatch/langwatch) (Apache-2.0) is an LLM
observability and evaluation platform whose OTLP routes take **traces, metrics
and logs** under `/api/otel`. Trimmed from upstream's `infra/compose.yml` to
the app, the workers, Postgres, Redis and upstream's ClickHouse image; the NLP
and evaluator services are left out. Plugin type: `langwatch`. Pinned:
LangWatch 3.35.0, Postgres 16.16, Redis 8.12.2, `clickhouse-serverless` 0.4.0.

## Why pick it
- All three signals stored (ClickHouse tables `stored_spans`, `log_records`,
  `metric_data_points`).
- Trace view with input, output, thread id (= Hermes session) and token
  totals.
- Tracing works without the NLP and evaluator containers.

## Start / stop
```bash
docker compose -f docker-compose/langwatch/docker-compose.yaml up -d     # ≈ 5 min to healthy
docker compose -f docker-compose/langwatch/docker-compose.yaml down -v
```
UI: http://localhost:5560. Health: `curl -i localhost:5560/api/health` returns
**204** once the ClickHouse migrations are done.

## Get a project API key
Sign up (any email and password), finish the onboarding wizard (organisation →
starting point → it creates the first project), then Settings → API keys.

On 3.35.0 two shortcuts are broken. `mint-api-key.py` (Playwright) no longer
finishes the wizard, and the key is no longer in Postgres `"Project"."apiKey"`.
Neither is fixed yet; use the UI. On older releases:
```bash
export LANGWATCH_API_KEY=$(uv run --with playwright python docker-compose/langwatch/mint-api-key.py)
```
(`uv run --with playwright python -m playwright install chromium` once.)

## Point hermes-otel at it
```yaml
backends:
  - type: langwatch
    endpoint: http://localhost:5560
    api_key_env: LANGWATCH_API_KEY
logs:
  capture: true
```

## Verify
```bash
NOW=$(date +%s000); AUTH="X-Auth-Token: $LANGWATCH_API_KEY"
curl -s -H "$AUTH" -X POST http://localhost:5560/api/traces/search \
  -H 'content-type: application/json' -d "{\"pageSize\":3,\"startDate\":$((NOW-3600000)),\"endDate\":$NOW}" | head -c 800
docker exec hermes-otel-langwatch-clickhouse clickhouse-client --password langwatch -d langwatch \
  -q "select table, sum(rows) from system.parts where database='langwatch' and active group by table"
```
Tried on 2.0 on 2026-12-14 (3.35.0): the stack started, but no key could be
minted, so no turn was sent. See the
[LangWatch page](https://briancaffey.github.io/hermes-otel/backends/langwatch).

## Caveats
- **Slow first start**: about five minutes of ClickHouse migrations before the
  app answers; `docker compose ps` shows it `Up` the whole time.
- The root's token roll-up is not sent (`root_usage: false` is this type's
  preset). LangWatch sums usage over every span, so the roll-up would double
  trace-level `prompt_tokens`. Measured with 1.x before the preset: 48 598 for
  a turn whose provider calls totalled 24 299.
- Heavy: about 1.9 GB resident (app ≈ 0.75 GB, workers ≈ 0.65 GB, ClickHouse
  ≈ 0.5 GB, capped at 2 GB) and a 2.8 GB app image; upstream states 4 CPU /
  8 GB for the full stack.
- Evaluations, topic clustering and the optimisation studio need the dropped
  `langwatch_nlp` / `langevals` services.
