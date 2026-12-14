---
sidebar_position: 5
title: 在 Azure 上运行 Hermes
description: "在 Azure Container Apps 上运行 Hermes Agent，并用 hermes-otel 把 trace 和日志发送到 Azure Monitor / Application Insights：一个可部署的演示，包含 Bicep、容器镜像和 GitHub Actions 流水线。"
---

# 在 Azure 上运行 Hermes

[`deploy/azure/`](https://github.com/briancaffey/hermes-otel/tree/main/deploy/azure) 在 **Azure Container Apps** 的容器中运行 Hermes Agent。hermes-otel 把 trace（链路追踪）和日志发送到 **Application Insights**，把指标发送到 **Azure Monitor workspace**。这是在你自己的订阅中自托管的 Hermes Agent，不是 Hermes Enterprise。最近一次运行使用的是 Hermes Agent v0.23.3。

![Application Insights 中的一个 Hermes 轮次：时间线上的智能体、其模型调用和工具调用，以及所选调用的生成式 AI 属性](/img/azure/azure-trace-details.png)

## 包含哪些内容 {#what-is-in-it}

| 组成部分 | 位置 |
|---|---|
| Bicep：镜像仓库、Application Insights、Container Apps 环境和应用 | `deploy/azure/bicep/` |
| 容器镜像：Hermes 镜像加上 hermes-otel 及其配置 | `deploy/azure/image/` |
| 部署、发送对话并查找其 trace 的脚本 | `deploy/azure/*.sh` |
| 完成整个流程的 GitHub Actions 流水线 | `.github/workflows/azure-demo.yml` |

命令见 [README](https://github.com/briancaffey/hermes-otel/blob/main/deploy/azure/README.md)。

## 遥测数据如何到达 Azure {#how-telemetry-reaches-azure}

**trace 和日志。** Container Apps 环境运行一个**托管 OpenTelemetry 代理**。它在每个容器中设置 `OTEL_EXPORTER_OTLP_ENDPOINT`，并把 trace 和日志转发到 Application Insights。一个通用的 [`otlp`](/backends/otlp) 条目就足够了：

```yaml
backends:
  - type: otlp
    name: azure-monitor
    endpoint: ${OTEL_EXPORTER_OTLP_ENDPOINT}
    protocol: grpc     # the managed agent accepts gRPC only
    metrics: false     # it does not forward metrics to Application Insights
```

**指标。** 一个 OpenTelemetry Collector 与 Hermes 运行在同一个副本中。它用应用的托管标识登录，并把数据发送到 Azure Monitor 的 OTLP 接收端（一条数据收集规则）。插件只向它发送指标：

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

在 workspace 中用 PromQL 查询指标。名称保留其中的点：

```promql
sum by (token_type) (sum_over_time({__name__="hermes.token.usage"}[1h]))
```

在 Application Insights 中，span 在 `dependencies` 表中，日志记录在 `traces` 表中。角色名为 `<environment name>.hermes-agent`。span 属性在 `customDimensions` 中。查询示例参见 [Azure Monitor](/backends/azure-monitor)。

## 效果 {#what-it-looks-like}

Application Insights 会读取插件设置的 GenAI 属性。一个轮次展开为 `invoke_agent` → `chat` → `execute_tool`，带有 token 和消息。不产生任何 Azure 专用的数据。

![Application Insights 中的 trace 搜索：十个 Hermes trace 及其时长、条目数和 token 总数](/img/azure/azure-trace-search.png)

Agents 视图列出 `hermes-agent` 及其调用次数、工具调用、模型用量和 token：

![Agents 视图：hermes-agent 有八次调用，没有错误](/img/azure/azure-agents-invocations.png)

![Agents 视图：按工具划分的工具调用和按模型划分的模型用量](/img/azure/azure-agents-tools-models.png)

![Agents 视图：按模型划分的 token 消耗、输入与输出 token 对比，以及缓存比例](/img/azure/azure-agents-tokens.png)

在 workspace 的 Prometheus 浏览器中使用上面的查询查看指标：

![Azure Monitor workspace 中的 Prometheus 浏览器：按 token 类型划分的 hermes.token.usage](/img/azure/azure-prometheus-explorer.png)

## 流水线 {#the-pipeline}

共七个阶段，首次运行约需六分钟：

1. Create registry（创建镜像仓库）
2. Build image（构建镜像）
3. Preview changes（预览变更）
4. Deploy Hermes（部署 Hermes）
5. Send test chat（发送测试对话）
6. Find trace in Azure Monitor（在 Azure Monitor 中查找 trace）
7. Find metrics in Azure Monitor（在 Azure Monitor 中查找指标）

最后两个阶段会打印该对话的 span 和插件的指标。运行通过即证明一个轮次的三种信号都到达了 Azure Monitor。

## 限制 {#limits}

- Hermes 的数据目录不是持久化的。新的部署从零会话和空的本地存储开始。已在 Application Insights 中的数据会保留。
- 应用可以从互联网访问，受 API 密钥和仪表盘密码保护。
