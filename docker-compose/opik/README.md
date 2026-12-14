# Comet Opik

[Opik](https://github.com/comet-ml/opik) (Apache-2.0) accepts OTLP/HTTP traces
on a vendor path. Pinned to **2.4.18** (backend and frontend). Trimmed from
upstream's compose to MySQL 8.4.13, Redis 7.2.17, ZooKeeper 3.9.7, ClickHouse
26.3.77.6, MinIO (plus a one-shot bucket job), the Java backend and the nginx
frontend. Dropped: python-backend (code evaluators), guardrails, demo data and
the self-tracing collector. Plugin type: `opik`.

## Why pick it
- `thread_id` = session id; per-span `type` (`llm` / `tool` / `general`),
  model, provider, usage and `total_estimated_cost` on every `chat` span; trace
  input and output.
- Mapping rules for both GenAI semconv and OpenInference, so the plugin's
  spans map without changes.
- No login locally; the `projectName` header picks the project.

## Start / stop
```bash
docker compose -f docker-compose/opik/docker-compose.yaml up -d     # first start ≈ 1 min (migrations)
docker compose -f docker-compose/opik/docker-compose.yaml down -v
```
UI: http://localhost:5173 (no login).

## Point hermes-otel at it
```yaml
backends:
  - type: opik
    endpoint: http://localhost:5173
    project: hermes-agent            # optional; default is "Default Project"
```

## Verify
```bash
curl -s 'http://localhost:5173/api/v1/private/traces?project_name=hermes-agent&size=3' | head -c 800
curl -s 'http://localhost:5173/api/v1/private/spans?project_name=hermes-agent&size=10' | head -c 800
```
Verified 2026-12-14 (2.4.18, hermes-otel 2.0 unreleased branch): four turns,
28 typed spans in the 2.0 tree; trace usage equals the sum of the `chat` spans.

## Caveats
- Traces only: `/metrics` and `/logs` under the same prefix are 404. The type
  leaves both off.
- **The root's token roll-up is not sent** (`root_usage: false`, the preset for
  this type). Opik sums usage over every span, and the session span and
  `hermes.turn` carry the turn's roll-up, so trace totals and cost would double.
  Per-span numbers are right.
- Online evaluation rules that run Python need the dropped `python-backend`.
- About 2.1 GB resident (ClickHouse ≈ 0.9 GB, MySQL ≈ 0.5 GB, backend ≈ 0.5 GB).
- `OPIK_USAGE_REPORT_ENABLED` is `false` here (upstream defaults it on).
