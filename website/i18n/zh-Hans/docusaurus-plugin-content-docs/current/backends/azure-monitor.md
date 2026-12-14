---
sidebar_position: 24
title: "Azure Monitor（经由 Collector）"
description: "通过仓库自带的 OpenTelemetry Collector（azuremonitor 目标）或 Container Apps 代理，把 Hermes 的 trace、指标和日志发送到 Azure Monitor / Application Insights。通用类型：otlp。"
---

# Azure Monitor / Application Insights（经由 OpenTelemetry Collector）

Azure Monitor 接收全部三种 OTLP 信号，它的 **Agents (Preview)** 视图基于插件发出的 OTel GenAI 语义约定构建。它没有接受静态请求头的 OTLP/HTTP 端点，所以没有 `type: azure`。插件通过仓库自带的 [OpenTelemetry Collector](/backends/collector) 配合通用 [`otlp`](/backends/otlp) 类型到达 Azure，或者通过 Container Apps 代理。你需要一个 Azure 订阅；在默认计划下，每月前 5 GB 的 Analytics Logs 免费。

| `type:` | `otlp`（经由 Collector） |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/collector/`，设置 `COLLECTOR_TARGET=azuremonitor`：Collector contrib 0.167.0 |
| 最近一次在 2.0 上检查 | 尚未（Container Apps 路线已在 1.x 上验证，2026-11-22） |

Collector 路线只有文档，未经验证：它是根据 Microsoft 和导出器的文档写成的，当时没有可发送数据的 Application Insights 资源。

## 在 Azure Container Apps 上（已验证） {#on-azure-container-apps-verified}

当 Hermes 运行在 Azure Container Apps 上时，trace（链路追踪）和日志不需要 Collector。环境的托管 OpenTelemetry 代理会在容器中设置 `OTEL_EXPORTER_OTLP_ENDPOINT`，并转发到 Application Insights。用一个通用 `otlp` 条目通过 gRPC 指向它：

```yaml
backends:
  - type: otlp
    name: azure-monitor
    endpoint: ${OTEL_EXPORTER_OTLP_ENDPOINT}
    protocol: grpc     # the managed agent accepts gRPC only
    metrics: false     # it does not forward metrics to Application Insights
```

2026-11-22 用 hermes-otel 1.x 测得（一次模型调用和一次 terminal 调用；span 名称为当时的名称）：`dependencies` 中有六个 span（`agent`、`llm.*`、三个 `api.*`、`tool.terminal`），位于同一个 `operation_Id` 之下；日志记录在 `traces` 中；`cloud_RoleName` 为 `<environment name>.hermes-agent`；每个 span 属性都在 `customDimensions` 中。指标需要在 Hermes 旁边运行一个 Collector，用托管身份推送到 Azure Monitor 的原生 OTLP 摄取端点；共有十六个指标序列到达 Azure Monitor 工作区。[Hermes on Azure](/guides/hermes-on-azure) 是完整的可部署演示，包含插件配置。

## 快速开始（Collector） {#quick-start-collector}

1. 创建一个 Application Insights 资源，复制它的**连接字符串**（Overview → Essentials → Connection String）。它形如 `InstrumentationKey=…;IngestionEndpoint=https://<region>.in.applicationinsights.azure.com/;…`。它是机密：任何持有它的人都能向该资源写入数据。

2. 以 `azuremonitor` 目标启动 Collector：

   ```bash
   COLLECTOR_TARGET=azuremonitor \
   APPLICATIONINSIGHTS_CONNECTION_STRING='InstrumentationKey=…;IngestionEndpoint=https://…' \
     docker compose -f docker-compose/collector/docker-compose.yaml up -d
   curl -s -o /dev/null -w '%{http_code}\n' http://localhost:13133/   # 200
   ```

3. 把插件指向 Collector：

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

4. 运行一个 Hermes 轮次，然后在门户的 **Logs** 下检查。span 进入 `dependencies`，日志记录进入 `traces`，指标进入 `customMetrics`。`cloud_RoleName` 来自 `service.name`（除非你设置了 `resource_attributes`，否则为 `hermes-agent`）：

   ```kusto
   union isfuzzy=true dependencies, traces, customMetrics
   | where timestamp > ago(1h)
   | where cloud_RoleName == "hermes-agent"
   | take 50
   ```

## 该目标做了什么 {#what-the-target-does}

`docker-compose/collector/targets/azuremonitor.yaml` 把三条流水线的导出器都替换为 contrib Collector 的 `azure_monitor` 导出器（trace、指标和日志均为 beta），并在指标流水线中加入 `cumulative_to_delta`：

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

- `connection_string` 是推荐的凭据；`instrumentation_key` 计划弃用。导出器还会从环境中读取 `APPLICATIONINSIGHTS_CONNECTION_STRING` 并优先使用它，所以 compose 文件会把它传进去。
- Microsoft 的 [coding-agents 指南](https://learn.microsoft.com/en-us/azure/managed-grafana/grafana-opentelemetry-app-insights)把导出器写作 `azuremonitor`。所固定镜像的 `validate` 命令接受 `azure_monitor`（在 0.162.0 上检查过）。

## 指标：delta 时间性与指数直方图 {#metrics-delta-temporality-and-exponential-histograms}

Microsoft 的 [OTLP 摄取页面](https://learn.microsoft.com/en-us/azure/azure-monitor/containers/opentelemetry-protocol-ingestion)说明，Application Insights 的预置仪表盘和查询需要 delta 时间性和指数直方图。插件默认发送 cumulative、显式分桶的指标。

- **时间性**：目标中的 `cumulative_to_delta` 负责转换。也可以在这个条目上设置 `metrics_temporality: delta`，并在目标的副本中去掉该处理器。两种做法都未在 Azure 上测试过。
- **指数直方图**不会被转换。顶层的 `metrics_histogram: exponential` 会发出指数直方图，但它作用于所有后端，而有些后端会拒绝它（Aspire、GreptimeDB；见[指标表](/backends/overview#metrics-and-your-backend)）。只有当 Azure 是唯一的指标后端时才使用它。
- 上述要求是针对原生 OTLP 路线说明的。`azure_monitor` 导出器的 README 没有就 `customMetrics` 表说明这两点，所以显式分桶直方图能否在预置体验中正常显示尚不清楚。

## 原生 OTLP 路线（此处未使用） {#the-native-otlp-route-not-used-here}

Azure Monitor 还在 Data Collection Endpoint 上提供 OTLP/HTTP 端点，每种信号一个：

```
https://<logs-dce-domain>/dataCollectionRules/<dcr-immutable-id>/streams/Microsoft-OTLP-Traces/otlp/v1/traces
https://<logs-dce-domain>/dataCollectionRules/<dcr-immutable-id>/streams/Microsoft-OTLP-Logs/otlp/v1/logs
https://<metrics-dce-domain>/dataCollectionRules/<dcr-immutable-id>/streams/Custom-Metrics-Otel/otlp/v1/metrics
```

它们需要 Microsoft Entra bearer token。Collector 的 `azure_auth` 扩展（当前语法需要 contrib 0.148.0 或更高版本）从托管身份或具有 Monitoring Metrics Publisher 角色的服务主体获取该 token，再由 `otlphttp` 导出器附加上去。插件无法签发该 token，所以没有直连类型。要使用这条路线，复制 `targets/otlphttp.yaml`，加入 `azure_auth` 和 Microsoft 示例中的三个 `*_endpoint` 设置，并在指标上保留 `cumulative_to_delta`。两条路线的数据都落入相同的 Application Insights / Log Analytics 表。

## Azure 如何处理 Hermes 数据 {#what-azure-makes-of-hermes-data}

- **Agents (Preview)** 读取 GenAI 属性：`gen_ai.operation.name`、`gen_ai.request.model`、`gen_ai.usage.*` 和 `gen_ai.conversation.id`，插件都会发出这些属性（[属性](/architecture/attributes)）。它能否把 Hermes 的 span 识别为智能体运行尚未检查。
- Azure Managed Grafana 中的 **coding-agent 仪表盘**（Claude Code、Codex、Copilot 等）按各产品自己的指标名和 `cloud_RoleName` 过滤，因此对 Hermes 什么都不显示。请使用基于 GenAI 的 "Agent Framework" 仪表盘，或对 `dependencies` / `customMetrics` 写 KQL。
- **要看两个地方。** 插件只能看到 Collector 返回的 200（`debug.log` 中的 `export azure-monitor: N span(s) -> SUCCESS`）。连接字符串错误、到 `*.in.applicationinsights.azure.com` 的出站流量被阻断或被限流，只会出现在 `docker logs hermes-otel-collector` 中，导出器在那里重试，最终丢弃该批数据。

## 另请参阅 {#see-also}

- [OpenTelemetry Collector](/backends/collector)：它的其他目标和 validate 命令。
- [通用 OTLP](/backends/otlp)：`type: otlp` 条目。
- [指标与你的后端](/backends/overview#metrics-and-your-backend)：`metrics_temporality` 和 `metrics_histogram`。
