---
sidebar_position: 23
title: "OpenTelemetry Collector"
description: "在 hermes-otel 前面放一个 contrib Collector，用于需要签名或交换式认证的目的地（Azure Monitor、AWS、Google Cloud），以及原样打印插件发送的内容。通用类型：otlp。"
---

# OpenTelemetry Collector（位于插件前面）

当目的地需要插件无法以请求头形式发送的认证时，在 Hermes 旁边运行一个 [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/)：Microsoft Entra bearer（Azure Monitor）、按请求计算的 SigV4 签名（AWS）、OAuth（Google Cloud）。用通用 [`otlp`](/backends/otlp) 类型把插件指向 Collector；由 Collector 的导出器完成认证。仓库的 `docker-compose/collector/` 为每个目的地提供一个目标，另有一个默认目标，会把每个 span、指标和日志记录打印到 `docker logs`。

| `type:` | `otlp` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/collector/`：Collector contrib 0.167.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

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

compose 文件只发布 OTLP/HTTP 接收器（主机端口 4448）。`type: otlp` 条目可以使用 OTLP/gRPC（`protocol: grpc`），但这个栈没有开放 gRPC 端口。

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**Collector contrib 0.167.0，`debug` 目标。** 读回结果：打印出的导出数据包含 28 个 span（4 个会话、4 个轮次、8 个逻辑调用、8 个 kind 为 Client 的 `chat`、4 个 `execute_tool`）、147 条日志记录和 17 个指标名。0.167.0 会在日志中提示 `batch` 处理器已弃用。
:::

## 目标 {#targets}

`COLLECTOR_TARGET` 选择 `docker-compose/collector/targets/` 下的一个文件，作为第二个 `--config` 合并到基础配置之上。凭据来自环境变量；compose 文件头部列出了所有变量。

| 目标 | 信号去向 | 凭据 | 状态 |
|---|---|---|---|
| `debug`（默认） | 容器的 stdout，`COLLECTOR_DEBUG_VERBOSITY` = `basic` / `normal` / `detailed` | 无 | 已验证（见上方区块） |
| `otlphttp` | `OTLP_TARGET_ENDPOINT` 处的任意 OTLP/HTTP 后端（通过 `host.docker.internal` 访问仓库中的栈，或某个厂商） | 无；复制该文件以添加请求头 | 已用 hermes-otel 1.x 在 contrib 0.162.0 上验证发送到 [otel-desktop-viewer](/backends/viewers)：一个轮次新增 1 个 trace、5 个 span、26 条日志记录和 74 个指标数据点，两端均无错误 |
| `azuremonitor` | 通过 `azure_monitor`（beta：trace、指标、日志）发送到 [Azure Monitor / Application Insights](/backends/azure-monitor)，指标上启用 `cumulative_to_delta` | `APPLICATIONINSIGHTS_CONNECTION_STRING` | 只有文档，未验证（需要 Azure 订阅） |
| `aws` | X-Ray（`awsxray`，beta）、以 EMF 形式发送的 CloudWatch 指标（`awsemf`，beta）、CloudWatch Logs（`awscloudwatchlogs`，alpha） | `AWS_REGION`、SDK 的密钥变量、`AWS_LOG_GROUP` | 只有文档，未验证（需要 AWS 账号） |
| `googlecloud` | 通过 `googlecloud`（beta）发送到 Cloud Trace、Monitoring 和 Logging | `GOOGLE_CLOUD_PROJECT`、`GCP_CREDENTIALS_FILE` | 只有文档，未验证（需要 GCP 项目） |
| `file` | 写入 `COLLECTOR_FILE_DIR`（默认 `docker-compose/collector/out/`）中的 OTLP-JSON 行：`traces.jsonl`、`metrics.jsonl`、`logs.jsonl`，使用 `file` 导出器（alpha），按大小轮转。对应 NeMo Relay 的[事件文件](/guides/nemo-relay#an-event-file) | 无 | 只有文档，未经 `validate` 检查 |

前五个目标都通过了镜像的 `validate` 命令（在 contrib 0.162.0 上检查）。该目录的 [README](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/collector/README.md) 中有该命令。

## 须知 {#what-to-know}

- **隔了一跳。** 无论后续发生什么，插件的 `debug.log` 都只记录 Collector 返回的 200（`export collector: N span(s) -> SUCCESS`）。导出器的错误、重试和丢弃只出现在 `docker logs hermes-otel-collector` 中。
- **时间性。** 插件发出 cumulative 指标。Application Insights 期望 delta，所以 `azuremonitor` 目标会做转换。AWS 和 Google Cloud 接受 cumulative。如果你为 Datadog 添加目标，它同样需要 delta。
- **环境变量替换只用于值。** `${env:X}` 可用于请求头的值，不能用于请求头的名称。自定义请求头名称需要复制一份目标文件。
- 端口 **4448**（OTLP/HTTP）和 **13133**（健康检查）与仓库中的其他服务都不冲突。该镜像是 distroless 的：请从主机上检查健康状态。

## 何时不该用它 {#when-not-to-use-it}

每个有独立页面的后端都直接接收插件的 OTLP/HTTP，显式类型会补上各自需要的请求头、路径和信号默认值。只会过期的 token（Google Cloud access token、vault 签发的 OIDC token、轮换的密钥）也不需要 Collector：[`headers_helper`](/configuration/short-lived-credentials) 会生成请求头，并在遇到 401/403 时重新运行。以下情况才使用 Collector：目的地需要对请求签名（AWS SigV4）；你需要插件不做的处理（采样、超出 `content_capture` 的脱敏、时间性转换）；或者想在没有后端的情况下查看原始导出数据。
