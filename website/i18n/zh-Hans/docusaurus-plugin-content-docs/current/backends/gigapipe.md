---
sidebar_position: 12
title: "Gigapipe (qryn)"
description: "将 Hermes 的 trace、指标和日志发送到 Gigapipe（原 qryn）：以 OTLP 写入，在同一端口上提供 Tempo、Prometheus 和 Loki API，由 LGTM 适配器读回。"
---

# Gigapipe（原 qryn）

[Gigapipe](https://github.com/metrico/gigapipe)（AGPL-3.0；`metrico/qryn` 会重定向到这里）是基于 ClickHouse 的可观测性存储。它在一个端口上通过 OTLP 接收全部三种信号，并在同一端口上提供 Tempo、Prometheus 和 Loki 查询 API，因此插件用 LGTM 适配器加上几处针对 Gigapipe 的绕行处理来读取它。它也有 Gigapipe Cloud 托管版；本地运行无需账号。

| `type:` | `gigapipe` |
|---|---|
| 接受的信号 | trace、指标（仅累积型）、日志 |
| 可读回（`mode: read_only`） | trace、指标、日志 |
| Compose 栈 | `docker-compose/gigapipe/`：Gigapipe v5.7.0、ClickHouse 24.9.3.128 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**Gigapipe v5.7.0 搭配 ClickHouse 24.9.3.128。** 读回结果：trace（链路追踪）：2.0 的树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；指标：token 总数、8 次模型调用和 4 次工具调用与本地记录一致；日志：每个轮次的行数一致。仪表盘适配器：树、指标和日志都匹配；span kind 读回均为 INTERNAL（Gigapipe 的 trace 响应没有 kind 字段）。首次检查时，trace 卡片不显示模型，模型过滤也找不到 2.0 的轮次；根 span 的修复应能解决这一问题；尚未再次实测验证。
:::

## 快速开始 {#quick-start}

```bash
docker compose -f docker-compose/gigapipe/docker-compose.yaml up -d
```

```yaml
backends:
  - type: gigapipe
    endpoint: http://localhost:3110        # 写入、三个查询 API 和 UI 共用一个端口
logs:
  capture: true
```

启动横幅显示 `✓ Gigapipe at http://localhost:3110/v1/traces`。打开 http://localhost:3110 使用内置的 qryn-view，或者把 Grafana 的 Tempo、Prometheus 和 Loki 数据源都指向同一个 URL。

## `type: gigapipe` 做了什么 {#what-type-gigapipe-does}

[通用 OTLP](/backends/otlp) 或 `type: lgtm` 也能导出。`type: gigapipe`：

1. 将 `endpoint` 补全为 trace URL，并推导出指标和日志的 URL。使用 `user` / `password` 发送 Basic 认证（用于设置了 `GIGAPIPE_LOGIN` / `GIGAPIPE_PASSWORD` 的部署）。
2. 开启全部三种信号，累积型。Gigapipe 会逐点拒绝增量点（`partial_success`）；累积型是 SDK 的默认值，所以不需要时间性预设。
3. 启用读取适配器：即 LGTM 适配器，所有读取 API 都在条目自身的 origin 上，再加上下文所述的绕行处理。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `endpoint` | **必填。** Gigapipe 的 origin：`http://localhost:3110`（自带的栈）或 `http://<host>:3100`。也可用 `OTEL_GIGAPIPE_ENDPOINT` |
| `user` / `user_env`、`password` / `password_env` | Basic 认证（回退到 `OTEL_GIGAPIPE_USER` / `OTEL_GIGAPIPE_PASSWORD`） |
| `metrics` / `logs` / `traces` | 按信号的开关；默认全部开启 |
| `headers` | 额外请求头，合并覆盖在生成的请求头之上 |
| `query_port`、`prometheus_url`、`loki_url` | 读取路径：默认都是 endpoint 的 origin。`loki_url: off` 关闭日志读取 |
| `search_fetch`、`metrics_match`、`loki_selector`、`ui_url` | 读取路径，与 [`lgtm`](/backends/lgtm) 相同 |

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_GIGAPIPE_ENDPOINT=http://localhost:3110
export OTEL_PROJECT_NAME=hermes-otel-gigapipe
```

## 你会看到什么 {#what-youll-see}

- **Trace** 在 Tempo API 下。TraceQL 可用，包括 `nestedSetParent < 0`。
- **指标** 在 Prometheus API 下，采用 Prometheus 命名（`hermes_token_usage_total`、`gen_ai_client_token_usage_sum` / `_count` / `_bucket`、`target_info`）。
- **日志** 在 Loki API 下，以流的形式存在，其标签是全部日志属性和资源属性，点号替换为下划线（`hermes_session_id`、`trace_id`、`span_id`、`level`）。

## 读取适配器 {#read-adapter}

Hermes Desktop 和其他读取方使用 `lgtm` / `tempo` 适配器，所有 URL 都在同一个端口上，另有四处绕行处理（在 Gigapipe v5.5.3 上观察到）：

- **卡片来自 trace 详情。** 带 TraceQL `q` 的 `/api/search` 每个 trace 返回一行，但 `| select(...)` 不返回任何属性。适配器为每张卡片获取 `/api/traces/{id}`，从根 span 取模型、token 和会话。按 kind 或工具搜索时，它使用第一个匹配的 span；有 kind 过滤时，卡片显示该 span 的开始时间和耗时；只有工具过滤时，卡片就是根 span。
- **详情是 1.0 之前的 OTLP JSON**：`resourceSpans` 下是 `instrumentationLibrarySpans`，每个属性都是 `stringValue`，没有 `kind`，资源被缩减为 `collector=gigapipe`，服务名在每个 span 的 `serviceName` 上。适配器把它重塑为 `batches` / `scopeSpans`，把值转换回原类型，并为每个服务生成一个 batch。所有 span 读回时都是 `INTERNAL`。
- **计数器在 15 秒汇总数据上通过 `query_range` 读取。** 区间向量的即时查询（`name[3600s]`）返回空结果，因此计数器以步长 15 读取，回看五分钟，并转换为每个时间桶的增量，首个样本也计入。仪表（gauge）使用常规的 `query_range` 聚合。
- **只有标签的 Loki 流。** 级别是一个 `level` 标签（没有 `severity_number` / `severity_text`），没有 scope（logger）标签，每个属性都是标签。LogQL 使用 `trace_id`、`span_id`、`hermes_session_id`、`event_name`、`level=~"WARN|…"`，文本用 `|=`。logger 过滤和 logger 列表返回为空。
- `status = ok`、自由文本和原始 TraceQL 与在 Tempo 上一样可用；仅根 span 是服务器端谓词。除非 `ui_url` 指向某个 Grafana，否则没有“open in”链接（qryn-view 没有文档记载的深层链接）。

## 注意事项 {#caveats}

- **AGPL-3.0。**
- **PromQL 由 15 秒汇总数据提供**（`METRICS_15S_ENABLED`）；原始样本保留 7 天（`SAMPLES_DAYS`）。一个[上游 bug](https://github.com/metrico/gigapipe/issues/1027) 会让粗粒度、未对齐的 `query_range` 返回空；适配器以步长 15 读取并自行分桶。
- **增量指标会被逐点拒绝。** 保持默认的累积型。
- **日志读取中没有 logger**：Gigapipe 不保留 scope 标签。
- TraceQL 的一元 `!()` [上游不支持](https://github.com/metrico/gigapipe/issues/988)。
- trace id 在 tag 搜索中以大写返回，在 TraceQL 中以小写返回；适配器统一转为小写并补齐位数。
- 常驻内存：Gigapipe 约 16 MB，ClickHouse 约 300 MB。

## 故障排查 {#troubleshooting}

- **`gigapipe requires endpoint`**：没有 `endpoint:`，也没有 `OTEL_GIGAPIPE_ENDPOINT`。
- **计数器读数为零**：五分钟回看会把窗口之前已出现的序列视为已在运行。扩大窗口，或等待下一个样本。
- **卡片没有模型或 token**：详情获取失败（检查后端 URL）；搜索结果行本身不带这些信息。
