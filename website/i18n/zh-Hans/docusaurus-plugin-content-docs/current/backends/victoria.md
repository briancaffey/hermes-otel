---
sidebar_position: 12
title: "VictoriaMetrics 系列"
description: "将 Hermes 的 trace、指标和日志分别发送到 VictoriaTraces、VictoriaMetrics 和 VictoriaLogs，每个各用一条 OTLP 路由，并通过 Jaeger、Prometheus 和 LogsQL API 读回。"
---

# VictoriaTraces + VictoriaMetrics + VictoriaLogs

[VictoriaMetrics](https://docs.victoriametrics.com) 系列（Apache-2.0）由三个单一二进制的存储组成，每个都接收 OTLP/HTTP：[VictoriaTraces](https://docs.victoriametrics.com/victoriatraces/)、[VictoriaMetrics](https://docs.victoriametrics.com/victoriametrics/single-server-victoriametrics/) 和 [VictoriaLogs](https://docs.victoriametrics.com/victorialogs/)。一个 `type: victoria` 条目即可驱动这三个存储。它们也可以通过 Helm 部署（每个存储一个 chart）或使用 VictoriaMetrics Cloud；本地运行无需账号。

| `type:` | `victoria` |
|---|---|
| 接受的信号 | trace；设置了 `metrics_endpoint` / `logs_endpoint` 时还有指标和日志 |
| 可读回（`mode: read_only`） | trace；条目指定了对应存储时还有指标和日志 |
| Compose 栈 | `docker-compose/victoria/`：VictoriaTraces v0.13.0、VictoriaMetrics v1.158.0、VictoriaLogs v1.56.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**VictoriaTraces v0.13.0、VictoriaLogs v1.56.0、VictoriaMetrics v1.158.0。** 读回结果：trace（链路追踪）：2.0 的树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；指标：token 总数、8 次模型调用和 4 次工具调用与本地记录一致；日志：每个轮次的行数一致。仪表盘适配器：所有检查均通过。
:::

## 快速开始 {#quick-start}

```bash
docker compose -f docker-compose/victoria/docker-compose.yaml up -d
```

每个字段可以填存储的 origin（该类型会追加写入路径），也可以填完整 URL：

```yaml
backends:
  - type: victoria
    endpoint: http://localhost:10428          # VictoriaTraces → /insert/opentelemetry/v1/traces
    metrics_endpoint: http://localhost:8428   # VictoriaMetrics → /opentelemetry/v1/metrics
    logs_endpoint: http://localhost:9428      # VictoriaLogs → /insert/opentelemetry/v1/logs
logs:
  capture: true   # 同时把 Python 日志行作为 OTel 日志发送
```

启动横幅显示 `✓ Victoria at http://localhost:10428/insert/opentelemetry/v1/traces`。每个存储都有一个 `vmui`：

- Trace（Trace Explorer）：http://localhost:10428/select/vmui
- 日志：http://localhost:9428/select/vmui/
- 指标：http://localhost:8428/vmui

指标在导出后约 30 秒出现（`-search.latencyOffset`）。

## `type: victoria` 做了什么 {#what-type-victoria-does}

三个存储意味着三个主机和三条非标准路径。通用的 `otlp` 类型会在同一主机上根据 trace URL 推导 `/v1/metrics` 和 `/v1/logs`，因此无法到达 VictoriaMetrics 或 VictoriaLogs。`type: victoria`：

1. 把 `endpoint`、`metrics_endpoint` 和 `logs_endpoint` 解析为三个存储各自的 OTLP 路由。
2. 未指定存储的信号会被关闭。设置了 `metrics: true` 却没有 `metrics_endpoint` 属于配置错误，该条目会被跳过并给出提示。
3. 在日志上发送 `VL-Stream-Fields: service.name`，让 VictoriaLogs 按服务划分流，而不是按每个资源属性划分（`service.instance.id` 随每个 Hermes 进程而变）。`headers` 可以覆盖它。
4. `user` 和 `password` 能解析时，向每个存储发送 Basic 认证（用于 `-httpAuth.*` 部署）。
5. 启用读取适配器。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `endpoint` | **必填。** VictoriaTraces 的 origin 或写入 URL。也可用 `OTEL_VICTORIA_ENDPOINT` |
| `metrics_endpoint` | VictoriaMetrics 的 origin 或写入 URL；未设置则关闭指标。也可用 `OTEL_VICTORIA_METRICS_ENDPOINT` |
| `logs_endpoint` | VictoriaLogs 的 origin 或写入 URL；未设置则关闭日志。也可用 `OTEL_VICTORIA_LOGS_ENDPOINT` |
| `user` / `user_env`、`password` / `password_env` | 三个存储共用的 Basic 认证（回退到 `OTEL_VICTORIA_USER` / `OTEL_VICTORIA_PASSWORD`） |
| `headers` | 每种信号上的额外请求头；此处的 `VL-Stream-Fields` 会替换默认值 |
| `metrics` / `logs` / `traces` | 按信号的开关。指标和日志跟随各自的存储；显式设为 `true` 时必须指定对应存储 |
| `prometheus_url`、`logs_url`、`query_port`、`query_path`、`search_fetch`、`metrics_match`、`service_name` | 读取路径，见[读取适配器](#read-adapter)。前两项默认分别取 `metrics_endpoint` / `logs_endpoint` |

无时间性预设：VictoriaMetrics 原生存储累积点，并把指数直方图转换为它自己的 `vmrange` 直方图。

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_VICTORIA_ENDPOINT=http://localhost:10428
export OTEL_VICTORIA_METRICS_ENDPOINT=http://localhost:8428
export OTEL_VICTORIA_LOGS_ENDPOINT=http://localhost:9428
export OTEL_PROJECT_NAME=hermes-otel-victoria
```

## 你会看到什么 {#what-youll-see}

- **VictoriaTraces** 把 `service.name` 和 span 名称作为流字段，属性带前缀存储（`span_attr:`、`resource_attr:`、`scope_attr:`）。它的兼容 Jaeger 的 API 返回 Jaeger v1 JSON，所有 tag 的类型都是 `string`（`"23571"`、`"false"`），OTLP 状态作为 `error` tag，kind 作为 `span.kind` tag。
- **VictoriaMetrics**：自带的栈设置了 `-opentelemetry.usePrometheusNaming`，因此指标以 `hermes_token_usage_total`、`gen_ai_client_token_usage_sum` / `_count` / `_bucket` 存储，每个资源属性都作为标签。不设该标志时保留带点号的 OTel 名称。
- **VictoriaLogs**：一个流 `{service.name="hermes-agent"}`。每个日志属性和资源属性都是保留点号的扁平字段（`scope.name`、`hermes.session_id`、`trace_id`、`span_id`、`severity_number`、`severity_text`、`_msg`、`_time`）。

## 读取适配器 {#read-adapter}

- **Trace**：`/select/jaeger` 下的兼容 Jaeger 的 API（`query_path`），Jaeger v1 语法：`service` 必填，`tags` 为 JSON，`operation` 精确匹配，`minDuration` 带单位，`start` / `end` 以微秒计。适配器把字符串 tag 转换回原类型，并从 `error` tag 读取状态，因此 `error="false"` 不算错误。`limit=N` 是否保留最新的 trace 没有文档说明，因此适配器获取 `search_fetch`（默认 500）条后自行截取分页。
- **指标**：在 VictoriaMetrics 上使用共享的 Prometheus 读取器（`prometheus_url`，默认为 `metrics_endpoint` 的 origin）。计数器以原始累积样本读取，首个样本也计入。它要求 Prometheus 命名：不设命名标志时，带点号的名称与预置面板不匹配。
- **日志**：在 VictoriaLogs 上使用 LogsQL（`logs_url`，默认为 `logs_endpoint` 的 origin）：`_time:[start, end)`、`trace_id:"…"`、`span_id:"…"`、`hermes.session_id:"…"`、`scope.name:"…"`、`severity_number:>=N`、`event.name:"…"` / `event.name:*`，文本用 `_msg:~"…"`，然后 `| sort by (_time desc) | limit N`。logger 列表来自 `| stats by (scope.name) count()`。VictoriaLogs 没有 Loki API。
- trace 搜索无法表达 `status = ok` 或自由文本。没有单个 trace 的“open in”链接（vmui 的 TraceID 模式没有文档记载的深层链接）；`ui_url` 只设置指向 UI 的链接。
- 适配器从条目读取 `user` / `password`（内联或通过 `user_env` / `password_env`），而不是导出器使用的 `OTEL_VICTORIA_USER` / `OTEL_VICTORIA_PASSWORD` 回退值。

## 注意事项 {#caveats}

- **VictoriaTraces 尚未到 1.0。** 其 README 说明磁盘结构和 API 端点可能变化。自带的栈固定在 v0.13.0。
- **指标命名取决于服务器标志。** 不设 `-opentelemetry.usePrometheusNaming` 时，VictoriaMetrics 存储带点号的名称，读取适配器不会把它们当作计数器。
- VictoriaMetrics 和 VictoriaTraces 上 30 秒的 `-search.latencyOffset` 会延迟最新的样本。
- 限制：VictoriaMetrics 每个序列 40 个标签，标签值最长 4096 字符；VictoriaLogs 和 VictoriaTraces 每行 1000 个字段；VictoriaTraces 的 `-search.maxTraces` 为 1000，请求上限 64 MiB。
- VictoriaLogs 的流基数取决于 `VL-Stream-Fields`；该类型的默认值使每个服务保持一个流。
- 三个容器常驻内存合计约 35 MB。

## 故障排查 {#troubleshooting}

- **`victoria requires endpoint`**：没有 `endpoint:`（VictoriaTraces），也没有 `OTEL_VICTORIA_ENDPOINT`。
- **`victoria metrics need metrics_endpoint`**：设置了 `metrics: true`，但没有指定 VictoriaMetrics。
- **指标列出带点号的名称且没有计数器**：VictoriaMetrics 运行时没有 `-opentelemetry.usePrometheusNaming`。
- **最新的轮次半分钟内看不到**：这是延迟偏移所致。等待，或调低 `-search.latencyOffset`。
