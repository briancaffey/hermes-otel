# ClickStack (HyperDX)

[ClickStack](https://clickhouse.com/docs/use-cases/observability/clickstack)
(MIT) is ClickHouse's observability stack: ClickHouse, an OpenTelemetry
Collector, MongoDB and the HyperDX UI, here as one
`clickhouse/clickstack-all-in-one` container. It stores **all three signals**
in the standard OTel ClickHouse tables (`otel_traces`, `otel_logs`,
`otel_metrics_*`). Plugin type: `clickstack`. Pinned: all-in-one 2.48.0.

## Why pick it
- One container, about 1.1 GB resident.
- Traces, metrics and logs with a Lucene-style search UI; the read adapter
  reads all three straight from ClickHouse.
- Standard tables: SQL written for the OTel ClickHouse exporter works here.

## Start / stop
```bash
docker compose -f docker-compose/clickstack/docker-compose.yaml up -d      # healthy in ~30 s
export OTEL_CLICKSTACK_API_KEY="$(docker-compose/clickstack/mint-api-key.sh)"
docker compose -f docker-compose/clickstack/docker-compose.yaml down -v
```
UI: http://localhost:3050. There is **no default login**: the first visit (or
`mint-api-key.sh`) creates the account. The script registers
`hermes@example.com` / `HermesOtel-local-1` (override with `CLICKSTACK_EMAIL`
/ `CLICKSTACK_PASSWORD`; the password must mix upper and lower case), reads
the team's ingestion key from MongoDB, and waits for the Collector's OTLP
receivers. With a team already there it just prints the key. In the UI the key
is under Team Settings → API Keys.

## Point hermes-otel at it
```yaml
backends:
  - type: clickstack
    endpoint: http://localhost:4408            # the Collector's OTLP/HTTP (4318 in the container)
    api_key_env: OTEL_CLICKSTACK_API_KEY       # bare `authorization: <key>` header
    # read path: ClickHouse over HTTP, the bundled api/api user
    query_port: 8124
    user: api
    password: api
    ui_url: http://localhost:3050              # "open in" link to HyperDX search
logs:
  capture: true
```
The banner reads `✓ ClickStack at http://localhost:4408/v1/traces`. Without a
key the entry is skipped at startup (every batch would be a 401).

## Verify
```bash
curl -s -u api:api 'http://localhost:8124/?default_format=TSV' --data-binary \
  "SELECT SpanName, ParentSpanId, Duration FROM default.otel_traces ORDER BY Timestamp"
curl -s -u api:api 'http://localhost:8124/' --data-binary "SELECT count(), countIf(TraceId != '') FROM default.otel_logs"
curl -s -u api:api 'http://localhost:8124/' --data-binary "SELECT MetricName, count() FROM default.otel_metrics_sum GROUP BY MetricName"
```
Last checked on 2.0: 2026-12-14 (2.48.0). Results are on the
[ClickStack page](https://briancaffey.github.io/hermes-otel/backends/clickstack).

## Caveats
- **Ingest needs the team's API key**, as a bare `authorization: <key>` header
  (`Bearer` is accepted too). Without it the Collector answers 401; with a
  wrong key, `provided authorization does not match expected scheme or token`.
  The receivers on 4317/4318 start only once a team exists: the Collector gets
  its config from the API over OpAMP.
- **The `default` ClickHouse user answers only from inside the container.**
  From the host use `api` / `api` (or `worker` / `worker`). Local defaults;
  change them before exposing the port.
- Upstream keeps ClickHouse unpublished, the UI on 8080 and OTLP on 4317/4318.
  This folder remaps to 3050 / 4407 / 4408 / 8124 to coexist with LGTM, Jaeger
  and Uptrace.
- Every attribute value is a **string** (`Map(String, String)`); the adapter
  converts numbers and booleans back.
- Metrics keep their **dotted** OTel names (`hermes.token.usage`); histograms
  are one table with `Count` and `Sum`. The Collector's own scrape metrics
  (`otelcol_*`, `up`, `scrape_*`) land in `otel_metrics_gauge` too; the adapter
  lists only the plugin's namespaces by default (`metrics_match`).
- The Collector lower-cases `SeverityText`; the adapter upper-cases it again.
- Retention: 3 days by default (`CLICKSTACK_TABLES_TTL`). Four processes in one
  container: fine for a laptop, not for production (upstream's words).
- Image size 2.6 GB.
