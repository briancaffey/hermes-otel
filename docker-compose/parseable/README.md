# Parseable OSS (behind a Collector)

[Parseable](https://www.parseable.com) OSS (AGPL-3.0) stores logs, traces and
metrics as Parquet, with a SQL API and an Agents view. Two containers:
`quay.io/parseablehq/parseable:v3.2.9` in standalone `local-store` mode, and
`otel/opentelemetry-collector-contrib:0.167.0`, which converts the plugin's
OTLP/protobuf to OTLP/JSON and adds HTTP Basic auth and the `X-P-Stream` /
`X-P-Log-Source` dataset headers. The Collector is **required** (see caveats).
Plugin type: `otlp`, pointed at the Collector.

## Why pick it
- All three signals in one light store (about 190 MB resident for both
  containers), SQL over everything, datasets created on first ingest.
- Shows what `type: parseable` delivers on Parseable Cloud, without an account.

## Start / stop
```bash
docker compose -f docker-compose/parseable/docker-compose.yaml up -d
docker compose -f docker-compose/parseable/docker-compose.yaml down -v
```
UI: http://localhost:8010, `admin` / `admin`.

## Point hermes-otel at it
```yaml
backends:
  - type: otlp
    name: parseable
    endpoint: http://localhost:4348/v1/traces     # the Collector, not Parseable
logs:
  capture: true   # send Python log lines as OTel logs too
```

## Verify
```bash
for s in hermes-traces hermes-metrics hermes-logs; do
  curl -s -u admin:admin http://localhost:8010/api/v1/logstream/$s/stats | jq .ingestion.count
done
```
Then UI → Datasets → `hermes-traces` (Explore), or the Traces / Agents views.

Verified 2026-12-14 (v3.2.9 behind Collector 0.167.0, hermes-otel 2.0
unreleased branch): four turns stored 28 spans (the full 2.0 tree), 250 metric
rows over 18 names and 147 log records.

## Caveats
- **Do not use `type: parseable` against OSS.** OSS has no API keys (any
  `X-API-Key` header gets 401) and answers `400 Protobuf ingestion is not
  supported in Parseable OSS`; the plugin's exporters send protobuf only.
  `type: parseable` is for Parseable Cloud and Enterprise.
- Credentials are set twice: `P_USERNAME` / `P_PASSWORD` on the server and
  `PARSEABLE_BASIC_AUTH` (base64 `user:password`) on the Collector. Change both.
- The image is on `quay.io/parseablehq/parseable`; the Docker Hub repository
  stopped at v2.8.
- Collector 0.167.0 logs the `batch` processor as deprecated; harmless.
