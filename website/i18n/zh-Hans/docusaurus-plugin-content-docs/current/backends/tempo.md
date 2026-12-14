---
sidebar_position: 16
title: "Grafana Tempo"
description: "把 Hermes 的 trace 发送到独立部署的 Grafana Tempo，可在本地运行，也可使用 Grafana Cloud。"
---

# Grafana Tempo

[Grafana Tempo](https://grafana.com/oss/tempo/) 是 Grafana Labs 的开源 trace（链路追踪）存储，可在本地运行，也可使用 Grafana Cloud（有免费套餐）。它原生接收 OTLP/HTTP；UI 是 Grafana。如果想在一个容器里同时获得 trace、指标和日志，请改用 [LGTM](/backends/lgtm)。

| `type:` | `tempo` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | trace；配置 `prometheus_url` / `loki_url` 后还有指标和日志 |
| Compose 栈 | `docker-compose/tempo/`：Tempo 3.1.2、Grafana 13.4.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 Compose 栈。两个模型共四个轮次，其中一个轮次有三次工具调用。**Tempo 3.1.2 搭配 Grafana 13.4.0。** 读回结果：trace：2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；span kind 得以保留。仪表盘适配器：span 树一致，但 trace 卡片不显示模型，按模型过滤也找不到任何 2.0 轮次（会话根 span 不带模型；问题未关闭）。在根 span 修复（会话根 span 现在带有其轮次的模型、提供方和提示词）之后，模型和自由文本搜索方面的缺口应已消除；尚未在此后端上重新实测。
:::

## 本地栈 {#local-stack}

使用本地磁盘存储的 Tempo 单二进制部署，外加预置了 Tempo 数据源的 Grafana：

```bash
docker compose -f docker-compose/tempo/docker-compose.yaml up -d
export OTEL_TEMPO_ENDPOINT="http://localhost:4358/v1/traces"
```

- Grafana：http://localhost:3020 （匿名 admin → Explore → Tempo）
- Tempo API：http://localhost:3210
- OTLP/HTTP：http://localhost:4358 （避开 4318，因此可与 LGTM 同时运行）

导出后 20–30 秒，搜索结果才会出现。Tempo 默认把属性值截断为 2048 字节，在 `content_capture: full` 下会截掉提示词；仓库中的 `tempo.yaml` 调高了 `distributor.max_attribute_bytes`。在你自己的 Tempo 上也请这样做。

## Grafana Cloud {#grafana-cloud}

从 Grafana Cloud 的 OpenTelemetry 设置页面获取 OTLP 端点和凭据。认证方式为 HTTP Basic；`GRAFANA_CLOUD_TOKEN` 存放 `<instance id>:<token>` 的 base64 编码：

```yaml
backends:
  - type: tempo
    endpoint: https://tempo-prod-04-eu-west-0.grafana.net/otlp/v1/traces
    headers:
      Authorization: "Basic ${GRAFANA_CLOUD_TOKEN}"
```

## 指标 {#metrics}

Tempo 不支持通过 OTLP 摄入指标，因此 `tempo` 条目只发送 trace。只有前面有一个接收指标和日志的 Collector 时，`metrics: true` / `logs: true` 才有意义。要保留插件的指标，可以运行一个把指标写入 Prometheus 的 Collector，或者[扇出](/backends/multi-backend)到 SigNoz、LGTM 或 OpenObserve。

## 读回 {#dashboard}

读取适配器使用 Tempo 的查询 API（`query_port`，默认 3200；仓库中的栈将其映射到 3210）：

```yaml
backends:
  - type: tempo
    endpoint: http://localhost:4358/v1/traces   # 原版 Tempo 监听 4318
    query_port: 3210
    ui_url: http://localhost:3020/explore       # 可选：为每条 trace 生成指向 Grafana 的链接
```

`grafana_datasource_uid` 指定该链接使用的 Tempo 数据源（默认 `tempo`）。指定了 `prometheus_url` 和/或 `loki_url` 的条目也会读取指标和日志，与 `type: lgtm` 相同；分页（`search_fetch`）和原生 TraceQL 查询参见 [LGTM → 读回](/backends/lgtm#dashboard)。

Traceloop 的 `opentelemetry-mcp` 通过 `BACKEND_TYPE=tempo BACKEND_URL=http://localhost:3210`（Tempo 的端口，不是 Grafana 的）读取这个栈。设置方法和注意事项（包括 Tempo 的 base64 span id）见[通过 MCP 查询 trace](/configuration/mcp-query-server)。

## 故障排查 {#troubleshooting}

**Grafana 找不到 trace。** 在你自己的栈上，以 `http://tempo:3200`（查询端口，不是摄入端口）添加 Tempo 数据源。仓库中的栈已预置好。

**服务名不符合预期。** 资源带有 `service.name=hermes-agent`。可用 `resource_attributes: {service.name: ...}` 或 `service_name_from_profile: true` 修改。`project_name` 设置的是 Phoenix 项目，不是服务名。

**向 Grafana Cloud 导出时卡住。** 该端点需要 TLS 和 Basic 认证。检查 `Authorization` header 中的 base64，然后设置 `HERMES_OTEL_DEBUG=true`：`debug.log` 会显示每个失败批次的状态。
