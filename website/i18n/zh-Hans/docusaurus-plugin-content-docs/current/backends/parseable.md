---
sidebar_position: 21
title: "Parseable"
description: "将 Hermes 的 trace、指标和日志发送到 Parseable，并在 Agent Observability 中查看智能体运行。"
---

# Parseable

[Parseable](https://www.parseable.com) 通过 OTLP/HTTP 接收 Hermes 遥测数据。`type: parseable` 将 trace（链路追踪）、指标和日志发送到三个数据集，并为每种信号添加 Parseable 的路由请求头。

| `type:` | `parseable` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/parseable/`：Parseable v3.2.9，前置 Collector 0.167.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::warning Parseable OSS 需要 Collector
`type: parseable` 适用于 Parseable **Cloud 或 Enterprise**：它使用 `X-API-Key` 认证，并发送 OTLP/protobuf。Parseable OSS 没有 API 密钥，会返回 `400 Protobuf ingestion is not supported in Parseable OSS`。使用 OSS 时，请在前面放置一个 OpenTelemetry Collector，将数据重新编码为 OTLP/JSON，并带上 Basic 认证和 `X-P-Stream` / `X-P-Log-Source` 请求头，然后用 `type: otlp` 将插件指向该 Collector。仓库中的 `docker-compose/parseable/` 就是这样一组组合：UI 在 http://localhost:8010 ，插件端点为 `http://localhost:4348/v1/traces`。三个数据集都会有数据写入。
:::

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用随附的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**Parseable v3.2.9，前置 Collector 0.167.0。** 读回方式：对三个数据集执行 SQL：28 个 span（2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件本地记录一致；`chat` span 为 CLIENT），147 条日志记录，18 个指标名（例如 `hermes.token.usage`、`hermes.model.usage`）。
:::

## 前提条件 {#prerequisites}

- 一个 Parseable ingestor URL。
- 一个能创建数据集并摄取数据的 API 密钥。
- 三个数据集：`hermes-traces`、`hermes-metrics` 和 `hermes-logs`。为 `hermes-traces` 打上 `agent-observability` 标签，使其出现在 Parseable 的 Agents 视图中。

[官方 Hermes 指南](https://www.parseable.com/docs/ingest-data/ai-agents/hermes)提供了创建数据集的命令和验证步骤。

## 配置 hermes-otel {#configure-hermes-otel}

```yaml
backends:
  - type: parseable
    endpoint: https://parseable.example.com/v1/traces
    api_key_env: PARSEABLE_API_KEY
    traces_dataset: hermes-traces
    metrics_dataset: hermes-metrics
    logs_dataset: hermes-logs

logs:
  capture: true   # send Python log lines as OTel logs too
```

```bash
export PARSEABLE_API_KEY="<parseable-api-key>"
```

请使用 **ingestor** URL；在分布式部署中，查询/UI 端点可能拒绝摄取。端点中保留 `/v1/traces`；插件会推导出 `/v1/metrics` 和 `/v1/logs`。

数据集字段是可选的，默认为上面的名称。插件会添加以下请求头：

| 信号 | 数据集请求头 | 来源请求头 |
| ------- | ---------------------------- | ------------------------------ |
| Traces  | `X-P-Stream: hermes-traces`  | `X-P-Log-Source: otel-traces`  |
| Metrics | `X-P-Stream: hermes-metrics` | `X-P-Log-Source: otel-metrics` |
| Logs    | `X-P-Stream: hermes-logs`    | `X-P-Log-Source: otel-logs`    |

三个导出器都发送 `X-API-Key`。密钥依次取自 `api_key`、`api_key_env` 指定的变量、`OTEL_PARSEABLE_API_KEY`、`PARSEABLE_API_KEY`。都没有时，启动时会跳过该条目。

## 仅用环境变量配置 {#environment-only-setup}

没有 `backends:` 列表时，插件根据以下变量选用 Parseable：

```bash
export OTEL_PARSEABLE_ENDPOINT="https://parseable.example.com/v1/traces"
export OTEL_PARSEABLE_API_KEY="<parseable-api-key>"   # or PARSEABLE_API_KEY
```

可选的数据集覆盖：`PARSEABLE_TRACES_DATASET`、`PARSEABLE_METRICS_DATASET`、`PARSEABLE_LOGS_DATASET`。

## 验证 {#verify}

运行一个 Hermes 轮次，然后在 **Traces** 或 **Agents** 下选择 `hermes-traces`。一次运行有一个根 span `invoke_agent hermes.session`，其下有 `hermes.turn`、`hermes.logical_llm_call`、`chat`、`execute_tool` 以及（使用时的）`hermes.skill` span。

Parseable 发布了一个 [Hermes Agent Observability 仪表盘](https://github.com/parseablehq/dashboards/tree/main/hermes-agent-observability)，涵盖运行、token、模型调用、工具、延迟、错误、trace、日志和指标。
