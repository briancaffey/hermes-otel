---
sidebar_position: 23
title: "OpenTelemetry Collector"
description: "A contrib Collector in front of hermes-otel for destinations with signed or exchanged auth (Azure Monitor, AWS, Google Cloud), and for printing exactly what the plugin sends. Generic type: otlp."
---

# OpenTelemetry Collector (in front of the plugin)

Run an [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/) next to Hermes when a destination needs auth the plugin cannot send as a header: a Microsoft Entra bearer (Azure Monitor), a SigV4 signature per request (AWS), OAuth (Google Cloud). Point the plugin at the Collector with the generic [`otlp`](/backends/otlp) type; the Collector's exporter does the auth. The repo's `docker-compose/collector/` has one target per destination, and a default target that prints every span, metric and log record to `docker logs`.

| `type:` | `otlp` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/collector/`: Collector contrib 0.167.0 |
| Checked on 2.0 | 2026-12-14 |

```bash
docker compose -f docker-compose/collector/docker-compose.yaml up -d   # COLLECTOR_TARGET=debug
docker logs -f hermes-otel-collector
```

```yaml
backends:
  - type: otlp
    name: collector
    endpoint: http://localhost:4448/v1/traces   # /v1/metrics and /v1/logs are derived
    metrics: true            # the otlp default, spelled out
    logs: true               # the otlp default, spelled out
logs:
  capture: true              # log export is off until this is set
```

The compose file publishes only the OTLP/HTTP receiver (host port 4448). A `type: otlp` entry can use OTLP/gRPC (`protocol: grpc`), but this stack opens no gRPC port.

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Collector contrib 0.167.0, `debug` target.** Read back: the printed export held 28 spans (4 session, 4 turn, 8 logical, 8 `chat` with kind Client, 4 `execute_tool`), 147 log records and 17 metric names. 0.167.0 logs the `batch` processor as deprecated.
:::

## Targets

`COLLECTOR_TARGET` picks a file under `docker-compose/collector/targets/`, merged over the base config as a second `--config`. Credentials come from the environment; the compose header lists every variable.

| Target | Where the signals go | Credentials | Status |
|---|---|---|---|
| `debug` (default) | the container's stdout, `COLLECTOR_DEBUG_VERBOSITY` = `basic` / `normal` / `detailed` | none | verified (block above) |
| `otlphttp` | any OTLP/HTTP backend at `OTLP_TARGET_ENDPOINT` (a repo stack via `host.docker.internal`, or a vendor) | none; copy the file to add a header | verified into [otel-desktop-viewer](/backends/viewers) with hermes-otel 1.x on contrib 0.162.0: one turn added 1 trace, 5 spans, 26 log records and 74 metric data points, no errors on either side |
| `azuremonitor` | [Azure Monitor / Application Insights](/backends/azure-monitor) via `azure_monitor` (beta: traces, metrics, logs), with `cumulative_to_delta` on metrics | `APPLICATIONINSIGHTS_CONNECTION_STRING` | documented, not verified (needs an Azure subscription) |
| `aws` | X-Ray (`awsxray`, beta), CloudWatch metrics as EMF (`awsemf`, beta), CloudWatch Logs (`awscloudwatchlogs`, alpha) | `AWS_REGION`, the SDK's key variables, `AWS_LOG_GROUP` | documented, not verified (needs an AWS account) |
| `googlecloud` | Cloud Trace, Monitoring and Logging via `googlecloud` (beta) | `GOOGLE_CLOUD_PROJECT`, `GCP_CREDENTIALS_FILE` | documented, not verified (needs a GCP project) |
| `file` | OTLP-JSON lines in `COLLECTOR_FILE_DIR` (default `docker-compose/collector/out/`): `traces.jsonl`, `metrics.jsonl`, `logs.jsonl`, via the `file` exporter (alpha) with size-based rotation. The counterpart to NeMo Relay's [event file](/guides/nemo-relay#an-event-file) | none | documented, not run through `validate` |

The first five pass the image's `validate` command (checked on contrib 0.162.0). The folder's [README](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/collector/README.md) has the command.

## What to know

- **One hop removed.** The plugin's `debug.log` records the Collector's 200 (`export collector: N span(s) -> SUCCESS`) whatever happens next. Exporter errors, retries and drops are only in `docker logs hermes-otel-collector`.
- **Temporality.** The plugin emits cumulative metrics. Application Insights expects delta, so the `azuremonitor` target converts. AWS and Google Cloud take cumulative. Datadog also needs delta if you add a target for it.
- **Env substitution is for values.** `${env:X}` works in a header's value, not its name. A custom header name needs a copied target file.
- Ports **4448** (OTLP/HTTP) and **13133** (health) collide with nothing else in the repo. The image is distroless: check health from the host.

## When not to use it

Every backend with its own page takes the plugin's OTLP/HTTP directly, and the explicit types add the headers, paths and signal defaults each needs. A token that only expires (a Google Cloud access token, a vault-issued OIDC token, a rotated key) needs no Collector either: a [`headers_helper`](/configuration/short-lived-credentials) mints the headers and re-runs on a 401/403. Use the Collector when the destination needs a signature over the request (AWS SigV4), when you need processing the plugin does not do (sampling, redaction beyond `content_capture`, temporality conversion), or to see the raw export without a backend.
