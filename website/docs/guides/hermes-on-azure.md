---
sidebar_position: 5
title: Hermes on Azure
description: "Run Hermes Agent on Azure Container Apps and send its traces and logs to Azure Monitor / Application Insights with hermes-otel: a deployable demo with Bicep, a container image and a GitHub Actions pipeline."
---

# Hermes on Azure

[`deploy/azure/`](https://github.com/briancaffey/hermes-otel/tree/main/deploy/azure) runs Hermes Agent in a container on **Azure Container Apps**. hermes-otel sends traces and logs to **Application Insights** and metrics to an **Azure Monitor workspace**. This is self-hosted Hermes Agent in your own subscription, not Hermes Enterprise. It was last run with Hermes Agent v0.23.3.

![One Hermes turn in Application Insights: the agent, its model calls and its tool call on a timeline, with the generative AI properties of the selected call](/img/azure/azure-trace-details.png)

## What is in it

| Piece | Where |
|---|---|
| Bicep: registry, Application Insights, a Container Apps environment and the app | `deploy/azure/bicep/` |
| Container image: the Hermes image plus hermes-otel and its config | `deploy/azure/image/` |
| Scripts to deploy, send a chat and find its trace | `deploy/azure/*.sh` |
| GitHub Actions pipeline for the whole run | `.github/workflows/azure-demo.yml` |

The commands are in the [README](https://github.com/briancaffey/hermes-otel/blob/main/deploy/azure/README.md).

## How telemetry reaches Azure

**Traces and logs.** The Container Apps environment runs a **managed OpenTelemetry agent**. It sets `OTEL_EXPORTER_OTLP_ENDPOINT` in every container and forwards traces and logs to Application Insights. A generic [`otlp`](/backends/otlp) entry is enough:

```yaml
backends:
  - type: otlp
    name: azure-monitor
    endpoint: ${OTEL_EXPORTER_OTLP_ENDPOINT}
    protocol: grpc     # the managed agent accepts gRPC only
    metrics: false     # it does not forward metrics to Application Insights
```

**Metrics.** An OpenTelemetry Collector runs beside Hermes in the same replica. It signs in with the app's managed identity and posts to Azure Monitor's OTLP intake (a data collection rule). The plugin sends only metrics to it:

```yaml
metrics_histogram: exponential      # what Azure Monitor's metric views expect

backends:
  - type: otlp
    name: azure-monitor-metrics
    endpoint: http://localhost:4318/v1/traces   # the Collector; /v1/metrics is derived
    traces: false
    logs: false
    metrics: true
    metrics_temporality: delta
```

Query metrics with PromQL in the workspace. Names keep their dots:

```promql
sum by (token_type) (sum_over_time({__name__="hermes.token.usage"}[1h]))
```

In Application Insights, spans are in the `dependencies` table and log records in `traces`. The role name is `<environment name>.hermes-agent`. Span attributes are in `customDimensions`. See [Azure Monitor](/backends/azure-monitor) for queries.

## What it looks like

Application Insights reads the GenAI attributes the plugin sets. A turn opens as `invoke_agent` → `chat` → `execute_tool`, with tokens and messages. Nothing Azure-specific is emitted.

![Trace search in Application Insights: ten Hermes traces with their durations, item counts and token totals](/img/azure/azure-trace-search.png)

The Agents view lists `hermes-agent` with its invocations, tool calls, model usage and tokens:

![The Agents view: hermes-agent with eight invocations and no errors](/img/azure/azure-agents-invocations.png)

![The Agents view: tool calls by tool and model usage by model](/img/azure/azure-agents-tools-models.png)

![The Agents view: token consumption by model, input against output tokens, and the cache ratio](/img/azure/azure-agents-tokens.png)

Metrics in the workspace's Prometheus explorer, with the query above:

![Prometheus explorer in the Azure Monitor workspace: hermes.token.usage by token type](/img/azure/azure-prometheus-explorer.png)

## The pipeline

Seven stages, about six minutes for a first run:

1. Create registry
2. Build image
3. Preview changes
4. Deploy Hermes
5. Send test chat
6. Find trace in Azure Monitor
7. Find metrics in Azure Monitor

The last two stages print the chat's spans and the plugin's metrics. A green run proves a turn reached Azure Monitor on all three signals.

## Limits

- Hermes's data folder is not persistent. A new deployment starts with no sessions and an empty local store. Data already in Application Insights stays.
- The app is reachable from the internet, behind an API key and a dashboard password.
