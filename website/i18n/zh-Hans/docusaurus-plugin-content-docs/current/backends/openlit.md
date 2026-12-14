---
sidebar_position: 14
title: "OpenLIT"
description: "通过 OTLP/HTTP 将 Hermes 的 trace、指标和日志发送到自托管的 OpenLIT（ClickHouse，GenAI 语义约定视图）。"
---

# OpenLIT

[OpenLIT](https://github.com/openlit/openlit)（Apache-2.0）是一个自托管、原生支持 OpenTelemetry 的 LLM 可观测性平台：一个应用容器（UI 和 OTLP 接收器）加 ClickHouse，常驻内存约 560 MB。它读取插件发出的 `gen_ai.*` 属性。另有用于 Kubernetes 的 Helm chart。

| `type:` | `openlit` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/openlit/`：OpenLIT 2.2.0，ClickHouse 24.4.4.113 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用随附的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**OpenLIT 2.2.0 搭配 ClickHouse 24.4.4.113。** 读回方式：ClickHouse SQL：28 个 span（2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件本地记录一致），147 条日志记录，123 行 sum 指标和 118 行直方图指标（例如 `hermes.model.usage`）。
:::

## 快速开始 {#quick-start}

启动随附的栈（UI 在 3010，OTLP/HTTP 在 4338，可与仓库中的其他栈共存）：

```bash
docker compose -f docker-compose/openlit/docker-compose.yaml up -d
```

添加该后端：

```yaml
backends:
  - type: openlit
    endpoint: http://localhost:4338      # the OTLP/HTTP receiver (4318 inside the container)
logs:
  capture: true   # send Python log lines as OTel logs too
```

启动日志显示 `✓ OpenLIT at http://localhost:4338/v1/traces`。打开 `http://localhost:3010`（登录 `user@openlit.io` / `openlituser`）。轮次在 Traces 下；token 和费用指标在仪表盘上。

对于其他部署，将 `endpoint` 指向其 OTLP/HTTP 接收器，通常是 `http://<host>:4318`。

`type: openlit` 会把端点规范化为 traces URL（基础 URL 会追加 `/v1/traces`，`/v1/metrics` 或 `/v1/logs` URL 会被改写），推导出指标和日志的 URL，将可选密钥以 `Authorization: Bearer <key>` 发送，并开启全部三种信号。手动填写端点时，[通用 OTLP](/backends/otlp) 类型同样可用。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `endpoint` | **必填。** OpenLIT 的 OTLP/HTTP 基础地址，例如 `http://localhost:4338`（随附的栈）或 `http://<host>:4318`。也可用 `OTEL_OPENLIT_ENDPOINT`。 |
| `api_key` / `api_key_env` | 可选 API 密钥，以 `Authorization: Bearer <key>` 发送。将摄取范围限定到某个组织、项目和环境。不设置时，数据写入部署的 `INIT_DB_*` 默认值，适合本地栈。依次回退到 `OTEL_OPENLIT_API_KEY`、`OPENLIT_API_KEY`。 |
| `metrics` / `logs` / `traces` | 各信号的开关，默认全部开启。 |
| `headers` | 额外请求头，合并到自动生成的请求头之上。 |

没有指标时间性（temporality）预设：OpenLIT 按原样存储插件发送的累积 sum 和直方图。

## 单一后端（环境变量） {#single-backend-env-vars}

没有 `backends:` 列表时，如果设置了 `OTEL_OPENLIT_ENDPOINT`，插件会选用 OpenLIT。只有密钥永远不会开启导出，因为没有默认主机。

```bash
export OTEL_OPENLIT_ENDPOINT=http://localhost:4338
# export OTEL_OPENLIT_API_KEY=...     # optional
export OTEL_PROJECT_NAME=hermes-otel-openlit
```

## 检查数据 {#check-the-data}

统计到达该栈 ClickHouse 的数据：

```bash
docker exec hermes-otel-openlit-clickhouse clickhouse-client --user default --password OPENLIT -d openlit -q "
SELECT 'spans', count() FROM otel_traces
UNION ALL SELECT 'logs', count() FROM otel_logs
UNION ALL SELECT 'sum metrics', uniqExact(MetricName) FROM otel_metrics_sum
UNION ALL SELECT 'histogram metrics', uniqExact(MetricName) FROM otel_metrics_histogram"
```

日志记录带有轮次的 `TraceId` 和 `hermes.session_id` 属性。设置 `HERMES_OTEL_DEBUG=true` 后，调试日志会对每个批次显示 `export OpenLIT: N span(s) -> SUCCESS` 和 `export OpenLIT logs: N record(s) -> SUCCESS`。

OpenLIT 的 GPU 视图和编码智能体视图未检查。

## 注意事项 {#caveats}

- **Collector 配置挂载。** 2.1.0 及之前的镜像运行一个内嵌 Collector，读取 `/etc/otel/otel-collector-config.yaml`；不挂载时 4318 上没有任何监听。2.2.0 有自己的 OTLP 接收器，不再使用该挂载。随附的 compose 文件仍然挂载它。
- **UI 端口不接收 OTLP**（在 2.1.0 上检查：向 UI 端口的 `/v1/traces` 发 POST 返回 404）。请使用 OTLP 端口（容器内 4318，宿主机 4338）。
- **端口。** 上游发布 3000、4317 和 4318，与 Langfuse、Grafana、LGTM、Jaeger 和 SigNoz 冲突。随附的栈使用 3010 / 4337 / 4338（`OPENLIT_UI_PORT`、`OPENLIT_OTLP_GRPC_PORT`、`OPENLIT_OTLP_HTTP_PORT`）。
- 在第一个 span 创建表之前，UI 会记录 `Unknown table … otel_traces`。无害。
- 没有读取适配器：请在 OpenLIT 的 UI 中查看数据，或使用本地存储。

## 故障排查 {#troubleshooting}

- **`openlit requires endpoint`**：没有 `endpoint:`，也没有 `OTEL_OPENLIT_ENDPOINT`。没有默认主机。
- **每次导出都出现 `connection reset by peer`**：栈仍在启动，或者（2.1.0 及更早版本）未挂载 Collector 配置。`docker compose … ps` 应显示 `hermes-otel-openlit` 为 healthy。
- **`401` / `403`**：部署设置了 `OTLP_REQUIRE_API_KEY=true`。在 OpenLIT UI 中创建 API 密钥并设置 `api_key_env`。
