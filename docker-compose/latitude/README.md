# Latitude

[Latitude](https://github.com/latitude-dev/latitude-llm) (MIT) ingests OTLP
traces with a mandatory project header and follows the GenAI semconv. This
folder wraps upstream's single-host stack (`docker-stack.yml`, vendored with
one edit: `env_file: .env.production` → `latitude.env`) and adds Mailpit to
catch the magic-link sign-in emails. Twelve upstream containers: web, api,
ingest, workers, workflows, a one-shot migrations job, pgvector Postgres,
ClickHouse, two Redis, Temporal, SeaweedFS. Plugin type: `latitude`. Pinned:
`LAT_IMAGE_TAG=0.3.126` in `latitude.env`, Mailpit v1.35.1.

**Disk:** the application images are about **3 GB each** (web 3.17 GB, ingest
2.68 GB, api 2.71 GB, plus workers, workflows and migrations: about 18 GB in
all). Budget that, plus several GB of RAM, before starting it.

Not yet checked on 2.0. Verified with hermes-otel 1.x on 2026-10-09: one turn,
two span batches `SUCCESS`, and Latitude's ClickHouse held 5 spans, 1 trace
and 1 session for the project in the header.

## Start / stop
```bash
docker compose -f docker-compose/latitude/docker-compose.yaml up -d     # first start: several minutes
docker compose -f docker-compose/latitude/docker-compose.yaml down -v
```
UI: http://localhost:3000. Register with any email, then open the magic link in
Mailpit at http://localhost:8025. API http://localhost:3001, ingest
http://localhost:3002.

## Point hermes-otel at it
Create a project in the UI (its slug is in the URL, `/projects/<slug>/…`),
then copy the API key from Settings → Organization → Keys.
```yaml
backends:
  - type: latitude
    endpoint: http://localhost:3002
    api_key_env: LATITUDE_API_KEY
    project: <project slug>      # mandatory; spans without a project are rejected
    # metrics and logs are off by default for this type (ingest has only /v1/traces)
```

## Caveats
- Traces only (the ingest service has `/v1/traces` and health routes only).
- Ports 3000-3002 are upstream's; 3000 collides with Langfuse and Grafana.
- Secrets in `latitude.env` are upstream's example values. Regenerate
  `LAT_MASTER_ENCRYPTION_KEY` and `LAT_BETTER_AUTH_SECRET` (`openssl rand -hex 32`)
  before exposing the stack.
- Latitude ships its own Hermes plugin (`latitude-telemetry-hermes`); running
  both traces every turn twice.
- The image tag is `LAT_IMAGE_TAG` in `latitude.env`; the compose file's
  fallback is `latest`.
