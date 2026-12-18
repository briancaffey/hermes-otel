# Langfuse

[Langfuse](https://langfuse.com) (MIT core, some EE folders) is an LLM tracing
UI with sessions, generations, cost attribution and prompt management. This
stack is upstream's self-host compose (web, worker, Postgres, Redis,
ClickHouse, and MinIO from Chainguard's image, since MinIO no longer publishes
to Docker Hub or quay.io) with a headless init that seeds an org, a project
and API keys. Plugin type: `langfuse`. Pinned: Langfuse 3.227.1
(`LANGFUSE_VERSION` overrides), Postgres 17.12, Redis 7.4.12, ClickHouse
26.3.77.6.

## Why pick it
- Generation view with token and cost columns per `chat` span.
- Pre-seeded keys: no clicking before the first trace.
- The same file runs **v3 or v4** (`LANGFUSE_VERSION`); the read adapter
  handles both.

## Start / stop
```bash
docker compose -f docker-compose/langfuse/docker-compose.yaml up -d          # v3 (default)
LANGFUSE_VERSION=4 docker compose -f docker-compose/langfuse/docker-compose.yaml up -d
docker compose -f docker-compose/langfuse/docker-compose.yaml down -v
```
Healthy about 20-60 s after `up`. UI: http://localhost:3000, `test@test.com` /
`testpassword123`. Use `down -v` when switching between 3 and 4; they do not
share data.

## Point hermes-otel at it
```yaml
backends:
  - type: langfuse
    public_key: lf_pk_hermes_dev
    secret_key: lf_sk_hermes_dev
    endpoint: http://localhost:3000/api/public/otel/v1/traces
```

## Verify
```bash
# v3
curl -s -u lf_pk_hermes_dev:lf_sk_hermes_dev 'http://localhost:3000/api/public/traces?limit=2'
# v4 (events_only mode)
curl -s -u lf_pk_hermes_dev:lf_sk_hermes_dev 'http://localhost:3000/api/public/v2/observations?limit=3'
```
Last checked on 2.0: 2026-12-14 (3.227.1; v4 not yet). Results are on the
[Langfuse page](https://briancaffey.github.io/hermes-otel/backends/langfuse).

## Caveats
- Traces only; the `langfuse` type turns metrics and logs off.
- **v4** removes `/api/public/traces`, `/api/public/observations` and
  `/api/public/sessions` (404 "not available … in Langfuse v4 events_only
  mode"); `/api/public/v2/observations` works. The read adapter probes for this
  and reads v4 through `/api/public/v2/observations` and
  `/api/public/v2/metrics` (`query_api: v3|v4` pins it).
- Langfuse stores no OTLP span kind: every span reads back as `INTERNAL`.
- Port 3000 collides with Grafana (LGTM) and Latitude's web UI.
- Heavy: about 3 GB resident for six containers (web ≈ 1.1 GB, worker
  ≈ 1.2 GB, ClickHouse ≈ 0.6 GB) and 3.6 GB of images for v4.
- Traces appear in the API 10-20 s after export (async ingestion through
  MinIO and the worker).
