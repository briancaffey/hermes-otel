# OpenTelemetry Collector (generic, in front of the plugin)

One `otel/opentelemetry-collector-contrib` container (pinned 0.167.0, ~40 MB
resident) that receives the plugin's OTLP/HTTP and sends it on. Use it for two
things the plugin alone cannot do:

- **Destinations with signed or exchanged auth.** Azure Monitor wants a
  Microsoft Entra bearer token, AWS wants SigV4, Google Cloud wants OAuth. A
  static-header OTLP exporter cannot produce them; the Collector's exporters
  can.
- **Seeing exactly what the plugin sends.** The default target prints every
  span, metric and log record to `docker logs`.

`parseable/` uses the same pattern. Only the OTLP/HTTP receiver is published,
so `protocol: grpc` has no port here.

## Start / stop
```bash
docker compose -f docker-compose/collector/docker-compose.yaml up -d      # COLLECTOR_TARGET=debug
docker logs -f hermes-otel-collector
docker compose -f docker-compose/collector/docker-compose.yaml down
```
Health: `curl -s -o /dev/null -w '%{http_code}' http://localhost:13133/` → `200`
(the image is distroless, so no in-container healthcheck). Ready about a
second after start (`Everything is ready` in the logs).

Host ports: **4448** OTLP/HTTP (`COLLECTOR_OTLP_PORT`, upstream 4318),
**13133** health (`COLLECTOR_HEALTH_PORT`). Neither collides with another
folder.

## Point hermes-otel at it
```yaml
backends:
  - type: otlp
    name: collector
    endpoint: http://localhost:4448/v1/traces   # /v1/metrics and /v1/logs are derived
    metrics: true
    logs: true
logs:
  capture: true
```
The plugin's `debug.log` shows `export collector: N span(s) -> SUCCESS` for
the Collector's 200, whatever the target does next. Target-side failures are
only in `docker logs hermes-otel-collector`.

Last checked on 2.0: 2026-12-14 (0.167.0, `debug` target). Results are on the
[Collector page](https://briancaffey.github.io/hermes-otel/backends/collector).
0.167.0 logs the `batch` processor as deprecated.

## Targets

`COLLECTOR_TARGET` picks one file under `targets/`, merged on top of
`otelcol-config.yaml` as a second `--config` (later files replace each
pipeline's exporter list). `debug`, `otlphttp`, `azuremonitor`, `aws` and
`googlecloud` pass the image's `validate` command (checked on 0.162.0); `file`
was not run through it.

| `COLLECTOR_TARGET` | Exporters (stability as of 0.162.0) | Credentials from the environment | Status |
|---|---|---|---|
| `debug` (default) | `debug` for all three signals; `COLLECTOR_DEBUG_VERBOSITY` = `basic` / `normal` / `detailed` | none | checked on 2.0, 2026-12-14 |
| `otlphttp` | `otlp_http` to `OTLP_TARGET_ENDPOINT` (base URL; `/v1/<signal>` appended) | none; copy the file to add a header (`headers: {Authorization: "Bearer ${env:MY_TOKEN}"}`) | verified with hermes-otel 1.x into `otel-desktop-viewer/` at `http://host.docker.internal:4428`: 1 trace / 5 spans, 26 log records, 74 metric data points from one turn, no errors on either side |
| `azuremonitor` ([docs page](https://briancaffey.github.io/hermes-otel/backends/azure-monitor)) | `azure_monitor` (beta: traces, metrics, logs) with `cumulative_to_delta` on metrics | `APPLICATIONINSIGHTS_CONNECTION_STRING` | documented, not verified here (needs an Azure subscription) |
| `aws` | `awsxray` (beta, traces), `awsemf` (beta, metrics as Embedded Metric Format), `awscloudwatchlogs` (alpha, logs) | `AWS_REGION`, `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_SESSION_TOKEN`, `AWS_LOG_GROUP` (default `hermes-otel`) | documented, not verified (needs an AWS account) |
| `googlecloud` | `googlecloud` (beta: traces, metrics, logs) | `GOOGLE_CLOUD_PROJECT`, `GCP_CREDENTIALS_FILE` (a service-account JSON mounted into the container) | documented, not verified (needs a GCP project) |
| `file` ([docs](https://briancaffey.github.io/hermes-otel/guides/nemo-relay#an-event-file)) | `file` (alpha: traces, metrics, logs), one exporter per signal, `format: json`, size-based `rotation` | none; `COLLECTOR_FILE_DIR` (default `./out`) holds the three `.jsonl` files | documented, not run: follows the exporter's README, not validated with the image |

```bash
# forward to another stack in this directory (the viewer here)
COLLECTOR_TARGET=otlphttp OTLP_TARGET_ENDPOINT=http://host.docker.internal:4428 \
  docker compose -f docker-compose/collector/docker-compose.yaml up -d

# Azure Monitor / Application Insights
COLLECTOR_TARGET=azuremonitor APPLICATIONINSIGHTS_CONNECTION_STRING='InstrumentationKey=…;IngestionEndpoint=https://…' \
  docker compose -f docker-compose/collector/docker-compose.yaml up -d

# check a target's syntax without starting it
docker run --rm -v "$PWD/docker-compose/collector/otelcol-config.yaml:/etc/otelcol/config.yaml:ro" \
  -v "$PWD/docker-compose/collector/targets:/etc/otelcol/targets:ro" \
  -e OTEL_BIND_HOST=0.0.0.0 -e COLLECTOR_DEBUG_VERBOSITY=normal -e AWS_REGION=us-east-1 -e AWS_LOG_GROUP=hermes-otel \
  otel/opentelemetry-collector-contrib:0.167.0 validate --config=/etc/otelcol/config.yaml --config=/etc/otelcol/targets/aws.yaml
```

## Caveats
- **Temporality.** The plugin exports cumulative metrics. Application Insights
  expects delta, so the `azuremonitor` target converts with
  `cumulative_to_delta`. The `aws` and `googlecloud` exporters take cumulative.
  A Datadog target would need delta too.
- **Two places to look.** The plugin only ever sees the Collector's 200.
  Exporter errors (bad connection string, expired AWS credentials, a target
  that is down) are in the container's logs, where the exporter retries with
  backoff and eventually drops the batch.
- **Env substitution is for values.** `${env:X}` works in a header's value,
  not its name; a custom header name needs a copied file.
- `host.docker.internal` reaches the other stacks on this machine (Docker
  Desktop). On Linux add `extra_hosts: ["host.docker.internal:host-gateway"]`.
- `service.telemetry.metrics.level: none` keeps the Collector's own metrics
  off; `memory_limiter` is 256 MB.
