# .NET Aspire Dashboard (standalone)

The [Aspire Dashboard](https://aspire.dev/dashboard/standalone/) (MIT, part of
[microsoft/aspire](https://github.com/microsoft/aspire)) is one container that
takes OTLP **traces, metrics and logs** and shows them within seconds. No
account, no database, a GenAI visualizer for `gen_ai.*` spans, and a read API
the plugin uses. Plugin type: `aspire`. Pinned: `aspire-dashboard:13.6.5`.

## Why pick it
- The fastest way to see a Hermes turn: `up -d`, export, look. About 75 MB
  resident.
- All three signals in one UI.
- The read API (`/api/telemetry/*`) returns OTLP JSON, so the plugin reads
  traces and logs back without translation.

## Start / stop
```bash
docker compose -f docker-compose/aspire/docker-compose.yaml up -d
docker compose -f docker-compose/aspire/docker-compose.yaml down -v
```
UI: http://localhost:18888 (no login: `ASPIRE_DASHBOARD_UNSECURED_ALLOW_ANONYMOUS=true`).
Healthy within ~10 s (`curl -s http://localhost:18888/health` → `Healthy`). The
image has no shell or curl, so Compose cannot health-check it from inside.

## Point hermes-otel at it
```yaml
backends:
  - type: aspire
    endpoint: http://localhost:4418        # OTLP/HTTP (18890 in the container)
    query_port: 18888                      # read path: the UI port
logs:
  capture: true
```
The banner reads `✓ Aspire Dashboard at http://localhost:4418/v1/traces`.

## Verify
```bash
curl -s http://localhost:18888/api/telemetry/resources
curl -s 'http://localhost:18888/api/telemetry/traces?resource=hermes-agent&limit=5' | head -c 400
curl -s 'http://localhost:18888/api/telemetry/logs?resource=hermes-agent&limit=3' | head -c 400
```
Last checked on 2.0: 2026-12-14 (13.6.5). Results are on the
[Aspire page](https://briancaffey.github.io/hermes-otel/backends/aspire).

## Caveats
- **Data lives in a SQLite file under the `app` user's home.** The volume is
  mounted on `/home/app` so Docker seeds it with that user's ownership. A
  volume on a fresh path is root-owned and the dashboard dies with `Access to
  the path '/data/resumes' is denied`. `ASPIRE_DASHBOARD_PERSISTENCE_MODE=Resume`
  keeps data across restarts; upstream's default `None` deletes it on a clean
  shutdown.
- **Exponential histograms are rejected** ("is not supported"). Keep
  `metrics_histogram: explicit` (the default).
- **A resource is one Hermes process** (`service.name` + `service.instance.id`,
  shown as `hermes-agent-<uuid>`). `?resource=hermes-agent` works while one
  process has reported and fails once there are two, so the read adapter lists
  `/api/telemetry/resources` and names every instance.
- **The read API has no metrics route** and no time, attribute, severity or
  scope filters: only `resource`, `limit`, `offset` and (on logs) `traceId` and
  `search`. The read adapter fetches a bounded page and filters it itself.
  Metrics are visible in the Aspire UI only.
- Severities arrive in .NET spelling (`Information`, `Warning`, `Critical`);
  the adapter maps them from `severityNumber`.
- Anonymous mode also disables the OTLP and API keys. With
  `DASHBOARD__OTLP__AUTHMODE=ApiKey` set `api_key_env` on the entry
  (`x-otlp-api-key`). With `DASHBOARD__API__AUTHMODE=ApiKey` the adapter's
  `api_key` goes in `x-api-key`.
- Limits (`DASHBOARD__TELEMETRYLIMITS__*`): 100 000 traces and logs, 50 000
  metric points per dimension, 128 attributes per item; the oldest are evicted.
- Upstream calls it a development tool, not a durable backend. OTLP/gRPC
  (18889) and the MCP endpoint (18891) are not published.
