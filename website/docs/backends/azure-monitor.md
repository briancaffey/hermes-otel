---
sidebar_position: 24
title: "Azure Monitor (via Collector)"
description: "Send Hermes traces, metrics and logs to Azure Monitor / Application Insights through the repo's OpenTelemetry Collector (azuremonitor target) or the Container Apps agent. Generic type: otlp."
---

# Azure Monitor / Application Insights (via an OpenTelemetry Collector)

Azure Monitor ingests all three OTLP signals, and its **Agents (Preview)** view is built on the OTel GenAI semantic conventions the plugin emits. It has no OTLP/HTTP endpoint that takes a static header, so there is no `type: azure`. The plugin reaches Azure through the repo's [OpenTelemetry Collector](/backends/collector) with the generic [`otlp`](/backends/otlp) type, or through the Container Apps agent. You need an Azure subscription; the first 5 GB per month of Analytics Logs are free on the default plan.

| `type:` | `otlp` (through the Collector) |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/collector/` with `COLLECTOR_TARGET=azuremonitor`: Collector contrib 0.167.0 |
| Checked on 2.0 | not yet (Container Apps route verified on 1.x, 2026-11-22) |

The Collector route is documented, not verified: it was written from Microsoft's and the exporter's docs without an Application Insights resource to send to.

## On Azure Container Apps (verified)

When Hermes runs on Azure Container Apps, traces and logs need no Collector. The environment's managed OpenTelemetry agent sets `OTEL_EXPORTER_OTLP_ENDPOINT` in the container and forwards to Application Insights. Point a generic `otlp` entry at it over gRPC:

```yaml
backends:
  - type: otlp
    name: azure-monitor
    endpoint: ${OTEL_EXPORTER_OTLP_ENDPOINT}
    protocol: grpc     # the managed agent accepts gRPC only
    metrics: false     # it does not forward metrics to Application Insights
```

Measured with hermes-otel 1.x on 2026-11-22 (one model call and one terminal call; span names as then): six spans in `dependencies` (`agent`, `llm.*`, three `api.*`, `tool.terminal`) under one `operation_Id`, log records in `traces`, `cloud_RoleName` of `<environment name>.hermes-agent`, and every span attribute in `customDimensions`. Metrics need a Collector beside Hermes that posts to Azure Monitor's native OTLP ingestion with a managed identity; sixteen metric series reached the Azure Monitor workspace. [Hermes on Azure](/guides/hermes-on-azure) is the full deployable demo, with the plugin config.

## Quick start (Collector)

1. Create an Application Insights resource and copy its **connection string** (Overview → Essentials → Connection String). It looks like `InstrumentationKey=…;IngestionEndpoint=https://<region>.in.applicationinsights.azure.com/;…`. It is a secret: anyone holding it can write to the resource.

2. Start the Collector with the `azuremonitor` target:

   ```bash
   COLLECTOR_TARGET=azuremonitor \
   APPLICATIONINSIGHTS_CONNECTION_STRING='InstrumentationKey=…;IngestionEndpoint=https://…' \
     docker compose -f docker-compose/collector/docker-compose.yaml up -d
   curl -s -o /dev/null -w '%{http_code}\n' http://localhost:13133/   # 200
   ```

3. Point the plugin at the Collector:

   ```yaml
   backends:
     - type: otlp
       name: azure-monitor
       endpoint: http://localhost:4448/v1/traces   # /v1/metrics and /v1/logs are derived
       metrics: true                               # the otlp default, spelled out
       logs: true                                  # the otlp default, spelled out
   logs:
     capture: true                                 # log export is off until this is set
   ```

4. Run a Hermes turn and check the portal under **Logs**. Spans go to `dependencies`, log records to `traces`, metrics to `customMetrics`. `cloud_RoleName` comes from `service.name` (`hermes-agent` unless you set `resource_attributes`):

   ```kusto
   union isfuzzy=true dependencies, traces, customMetrics
   | where timestamp > ago(1h)
   | where cloud_RoleName == "hermes-agent"
   | take 50
   ```

## What the target does

`docker-compose/collector/targets/azuremonitor.yaml` replaces the exporter of all three pipelines with the contrib Collector's `azure_monitor` exporter (beta for traces, metrics and logs) and adds `cumulative_to_delta` to the metrics pipeline:

```yaml
processors:
  cumulative_to_delta:
exporters:
  azure_monitor:
    connection_string: ${env:APPLICATIONINSIGHTS_CONNECTION_STRING}
service:
  pipelines:
    traces:
      exporters: [azure_monitor]
    metrics:
      processors: [memory_limiter, cumulative_to_delta, batch]
      exporters: [azure_monitor]
    logs:
      exporters: [azure_monitor]
```

- `connection_string` is the recommended credential; `instrumentation_key` is slated for deprecation. The exporter also reads `APPLICATIONINSIGHTS_CONNECTION_STRING` from its environment and prefers it, so the compose file passes it through.
- Microsoft's [coding-agents guide](https://learn.microsoft.com/en-us/azure/managed-grafana/grafana-opentelemetry-app-insights) spells the exporter `azuremonitor`. The pinned image's `validate` command accepts `azure_monitor` (checked on 0.162.0).

## Metrics: delta temporality and exponential histograms

Microsoft's [OTLP ingestion page](https://learn.microsoft.com/en-us/azure/azure-monitor/containers/opentelemetry-protocol-ingestion) says Application Insights' prebuilt dashboards and queries require delta temporality and exponential histograms. The plugin sends cumulative, explicit-bucket metrics by default.

- **Temporality**: the target's `cumulative_to_delta` converts it. Alternatively set `metrics_temporality: delta` on this entry and drop the processor from a copy of the target. Neither is tested against Azure.
- **Exponential histograms** are not converted. The top-level `metrics_histogram: exponential` emits them, but it applies to every backend, and some reject them (Aspire, GreptimeDB; see the [metrics table](/backends/overview#metrics-and-your-backend)). Use it only when Azure is the only metrics backend.
- That requirement is stated for the native OTLP route. The `azure_monitor` exporter's README documents neither for the `customMetrics` table, so whether explicit-bucket histograms render in the prebuilt experiences is unknown.

## The native OTLP route (not used here)

Azure Monitor also has OTLP/HTTP endpoints on a Data Collection Endpoint, one per signal:

```
https://<logs-dce-domain>/dataCollectionRules/<dcr-immutable-id>/streams/Microsoft-OTLP-Traces/otlp/v1/traces
https://<logs-dce-domain>/dataCollectionRules/<dcr-immutable-id>/streams/Microsoft-OTLP-Logs/otlp/v1/logs
https://<metrics-dce-domain>/dataCollectionRules/<dcr-immutable-id>/streams/Custom-Metrics-Otel/otlp/v1/metrics
```

They need a Microsoft Entra bearer token. The Collector's `azure_auth` extension (contrib 0.148.0 or later for the current syntax) gets it from a managed identity or a service principal with the Monitoring Metrics Publisher role, and the `otlphttp` exporter attaches it. The plugin cannot mint that token, so there is no direct type. To use this route, copy `targets/otlphttp.yaml`, add `azure_auth` and the three `*_endpoint` settings from Microsoft's sample, and keep `cumulative_to_delta` on metrics. Both routes land in the same Application Insights / Log Analytics tables.

## What Azure makes of Hermes data

- **Agents (Preview)** reads GenAI attributes: `gen_ai.operation.name`, `gen_ai.request.model`, `gen_ai.usage.*` and `gen_ai.conversation.id`, which the plugin emits ([attributes](/architecture/attributes)). Whether it recognises Hermes spans as agent runs is not checked.
- **Coding-agent dashboards** (Claude Code, Codex, Copilot, …) in Azure Managed Grafana filter on each product's own metric names and `cloud_RoleName`, so they show nothing for Hermes. Use the GenAI-based "Agent Framework" dashboards, or KQL against `dependencies` / `customMetrics`.
- **Two places to look.** The plugin only sees the Collector's 200 (`export azure-monitor: N span(s) -> SUCCESS` in `debug.log`). A wrong connection string, blocked egress to `*.in.applicationinsights.azure.com` or throttling shows only in `docker logs hermes-otel-collector`, where the exporter retries and eventually drops the batch.

## See also

- [OpenTelemetry Collector](/backends/collector): its other targets and the validate command.
- [Generic OTLP](/backends/otlp) for the `type: otlp` entry.
- [Metrics and your backend](/backends/overview#metrics-and-your-backend) for `metrics_temporality` and `metrics_histogram`.
