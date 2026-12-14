# SigNoz (self-hosted)

[SigNoz](https://signoz.io) is an open-source backend that takes plain OTLP and
stores traces, metrics and logs in ClickHouse. This folder is a self-contained
copy of the upstream compose stack: `signoz/signoz:v0.154.0`,
`signoz/signoz-otel-collector:v0.166.0`, ClickHouse 25.12.11.4 and ZooKeeper
3.9.3. Plugin type: `signoz`.

## Start

```bash
# from the plugin root
docker compose -f docker-compose/signoz/docker-compose.yaml up -d
docker compose -f docker-compose/signoz/docker-compose.yaml ps
# UI: http://localhost:3301    OTLP/HTTP: http://localhost:4328
docker compose -f docker-compose/signoz/docker-compose.yaml down -v   # stop and remove volumes
```

The first start pulls about 2 GB of images and runs an `init-clickhouse` job
that fetches the `histogram-quantile` binary. The one-shot
`signoz-telemetrystore-migrator` container exits after the schema migrations;
`Exited` is expected.

On a fresh volume the collector accepts OTLP only after those migrations
(about three minutes on a loaded host on 2026-12-14); a batch sent earlier is
lost. Wait for `Starting health_check extension` in the
`signoz-otel-collector` log before sending.

## Create the admin first (required)

Nothing is accepted until an admin account exists. Until then SigNoz pushes the
collector (over opamp) a pipeline whose receivers and exporters are all `nop`.
Every healthcheck is green, but OTLP clients get `Connection reset by peer` on
`:4328` / `:4327`, the collector logs `Server returned an error response` every
30 s, and `/var/tmp/collector-config.yaml` in the collector shows
`receivers: [nop]` / `exporters: [nop]`.

Check:

```bash
curl -s http://localhost:3301/api/v1/version
# ..."setupCompleted":false}   <-- needs setup
# ..."setupCompleted":true}    <-- ready
```

Create the admin in the browser (open http://localhost:3301, pick any email
and name, set a password), or with curl. Passwords need 12+ characters with
upper case, lower case, a digit and a symbol.

```bash
curl -sS -X POST http://localhost:3301/api/v1/register \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "admin",
    "email": "admin@signoz.local",
    "password": "HermesOtel#local-2026",
    "orgName": "hermes-otel",
    "isAnonymous": false,
    "hasOptedUpdates": false
  }'
```

Success is `{"status":"success","data":{...,"isRoot":true}}`. That account is
your UI login. There is no default admin; if you forget the password,
`down -v` (wipes the `signoz-sqlite` volume) and register again.

About 15 s later the collector should have its real pipeline:

```bash
docker exec signoz-otel-collector \
  awk '/traces:/,/^[^ ]/' /var/tmp/collector-config.yaml | head
# Expect: exporters: [clickhousetraces, ...]   (NOT [nop])
```

## Point hermes-otel at it

In `~/.hermes/.env` (loaded by Hermes at start):

```bash
OTEL_SIGNOZ_ENDPOINT=http://localhost:4328/v1/traces
```

Env-var mode picks one backend, and SigNoz comes after LangSmith and Langfuse:
comment out `OTEL_LANGSMITH_*` and `OTEL_LANGFUSE_*` to get SigNoz. A
`backends:` list in `hermes_otel.yaml` replaces env-var mode. After
`hermes gateway` restarts the log shows:

```
[hermes-otel] ✓ SigNoz at http://localhost:4328/v1/traces
```

The plugin sends traces, metrics (delta, the type's preset) and logs. The
self-hosted stack needs no ingestion key.

### A key for reading back

Reading (Hermes Desktop and the other readers) needs a key even on localhost.
The OSS build has no API-key page, so use a session token; it lasts 30
minutes. Login needs the organisation id, which a first call looks up. With the
account above:

```bash
ORG=$(curl -s "http://localhost:3301/api/v2/sessions/context?email=admin@signoz.local" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["orgs"][0]["id"])')
export SIGNOZ_API_KEY=$(curl -s -X POST http://localhost:3301/api/v2/sessions/email_password \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"admin@signoz.local\",\"password\":\"HermesOtel#local-2026\",\"orgId\":\"$ORG\"}" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["accessToken"])')
```

Then set `api_key_env: SIGNOZ_API_KEY` and `query_port: 3301` on the entry. The
web dashboard (deprecated by Hermes) does not read `~/.hermes/.env`; export the
variable in the shell that starts `hermes dashboard`.

### SigNoz Cloud

No compose needed: use the regional ingest URL and the ingestion key from the
cloud UI. The plugin puts the key in the `signoz-ingestion-key` header on all
three exporters.

```bash
OTEL_SIGNOZ_ENDPOINT=https://ingest.us.signoz.cloud:443/v1/traces
OTEL_SIGNOZ_INGESTION_KEY=sz-...
```

## Ports

Remapped from upstream so the stack runs beside LGTM and Jaeger; set the
variables in the shell or a `.env` next to `docker-compose.yaml`
(`SIGNOZ_UI_PORT=8080 docker compose -f docker-compose/signoz/docker-compose.yaml up -d`).

| Service | Upstream | Here | Variable |
|---|---|---|---|
| UI and API | `8080` | `3301` | `SIGNOZ_UI_PORT` |
| OTLP gRPC | `4317` | `4327` | `SIGNOZ_OTLP_GRPC_PORT` |
| OTLP HTTP | `4318` | `4328` | `SIGNOZ_OTLP_HTTP_PORT` |

## Layout

```
docker-compose/signoz/
├── docker-compose.yaml               # services (ports remapped)
├── otel-collector-config.yaml        # required: collector pipeline
├── common/                           # copied from SigNoz's deploy/common/
│   ├── clickhouse/
│   │   ├── config.xml
│   │   ├── users.xml
│   │   ├── cluster.xml
│   │   ├── custom-function.xml
│   │   └── user_scripts/histogramQuantile
│   └── signoz/
│       └── otel-collector-opamp-config.yaml
└── README.md
```

Upstream references `../common/`; here it is `./common/`. To rebase on a newer
release, copy the matching `deploy/common/` from
[SigNoz/signoz](https://github.com/SigNoz/signoz) over `./common/`. Dependabot
bumps the image pins.

The JWT secret is `secret` in the compose file: do not expose this stack to
the internet.

## Quirks
- Nothing is accepted until an admin exists (above).
- Cloud auth is the `signoz-ingestion-key` header, not `Authorization`.
- Metrics are sent as **delta** (type preset); exponential histograms are
  delta-only and self-hosted only.
- The query API is on the UI port (3301) and **requires auth even on
  localhost**. The OSS build has no personal access tokens, so `api_key_env`
  is a 30-minute session JWT, sent as both `SIGNOZ-API-KEY` and
  `Authorization: Bearer`.
- SigNoz's `increase` over-counts one-shot turns that share a step, so the
  adapter reads the latest cumulative value per process and takes the
  differences itself. Events filter on the `event.name` attribute because
  there is no column for the OTLP `event_name` field.

Cross-backend comparison: [`../QUIRKS.md`](../QUIRKS.md).
