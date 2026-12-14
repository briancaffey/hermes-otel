---
sidebar_position: 13
title: "Aspire Dashboard"
description: "把 Hermes 的 trace、指标和日志发送到独立版 .NET Aspire Dashboard：一个容器，无需账号，带 GenAI 可视化器，并提供 trace 和日志的读取 API。"
---

# .NET Aspire Dashboard

独立版 [Aspire Dashboard](https://aspire.dev/dashboard/standalone/)（MIT）只是一个容器，通过 OTLP 接收全部三种信号，几秒内即可显示。无需账号，无需数据库，带一个用于 chat span 的 GenAI 可视化器，还有一个以 OTLP JSON 应答的读取 API（`/api/telemetry/*`）。常驻内存约 75 MB。

| `type:` | `aspire` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | trace、日志 |
| Compose 栈 | `docker-compose/aspire/`：Aspire Dashboard 13.6.5 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**Aspire Dashboard 13.6.5。** 读回结果：trace（链路追踪）：2.0 的树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；日志：每个轮次的日志行数与本地记录一致。Aspire 没有指标读取 API。仪表盘适配器：所有 trace 和日志检查均通过。
:::

## 快速开始 {#quick-start}

```bash
docker compose -f docker-compose/aspire/docker-compose.yaml up -d
```

然后声明后端：

```yaml
backends:
  - type: aspire
    endpoint: http://localhost:4418        # OTLP/HTTP (18890 in the container)
    query_port: 18888                      # read side: the UI port
logs:
  capture: true
```

启动横幅显示 `✓ Aspire Dashboard at http://localhost:4418/v1/traces`。打开 http://localhost:18888 查看 Traces、Structured logs 和 Metrics。在 `chat` span 上，GenAI 可视化器会显示采集到的提示词和回复。

如果仪表盘部署在别处，把 `endpoint` 指向它的 OTLP/HTTP 端口（默认 18890），把 `query_port` 指向它的 UI 端口。

## `type: aspire` 做了什么 {#what-type-aspire-does}

[通用 OTLP](/backends/otlp) 类型也能用。`type: aspire` 则会：

1. 把 `endpoint` 补全为 trace URL（基础 URL 会加上 `/v1/traces`），并据此推导出指标和日志的 URL。
2. 当 `api_key` / `api_key_env`（或 `OTEL_ASPIRE_API_KEY`）能解析出值时，按 `DASHBOARD__OTLP__AUTHMODE=ApiKey` 的要求发送 `x-otlp-api-key`。匿名模式下不发送。
3. 开启全部三种信号。Aspire 存储 Gauge、Sum 和 Histogram 数据点，但**拒绝指数直方图**，所以请保留默认的显式分桶直方图。
4. 为该条目开启读取适配器。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `endpoint` | **必填。** OTLP/HTTP 基础地址，例如 `http://localhost:4418`（自带的栈）或 `http://<host>:18890`。也可用 `OTEL_ASPIRE_ENDPOINT`。 |
| `api_key` / `api_key_env` | 可选的 OTLP API key → `x-otlp-api-key`（回退到 `OTEL_ASPIRE_API_KEY`）。仅在 `DASHBOARD__OTLP__AUTHMODE=ApiKey` 时使用。 |
| `metrics` / `logs` / `traces` | 按信号的开关；三者默认均为**开启**。 |
| `headers` | 额外的请求头，合并并覆盖生成的请求头。 |
| `query_port` | 读取端：UI 端口（默认 `18888`）。 |
| `ui_url` | 读取端："open in" 链接使用的 UI 源地址（默认：查询 URL）。 |
| `search_fetch`, `logs_fetch` | 读取端：每次查询在应用时间窗口和过滤条件之前拉取的 trace 数和日志记录数（默认分别为 500 和 5000）。 |
| `service_name` | 读取端：要查询其资源的服务（默认：插件导出时使用的 `service.name`）。 |

当 `DASHBOARD__API__AUTHMODE=ApiKey` 时，适配器会把同一个 `api_key` 作为 `x-api-key` 发送；这两个 key 通常是同一个部署密钥。

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_ASPIRE_ENDPOINT=http://localhost:4418
export OTEL_PROJECT_NAME=hermes-otel-aspire
```

## 你会看到什么 {#what-youll-see}

Traces 页面把每个轮次列在其 `invoke_agent hermes.session` 根节点下，下面依次是 `hermes.turn`、逻辑调用、`chat` 和 `execute_tool` span。span 详情会按两种约定显示每个属性。GenAI 可视化器把 `gen_ai.input.messages` / `gen_ai.output.messages` 渲染成一段对话。Structured logs 链接到写入日志时所在的 trace 和 span。Metrics 按资源显示插件的计数器和直方图。

## 读取适配器 {#read-adapter}

Hermes Desktop 和其他读取方通过 `query_port` 上的 Aspire 读取 API 读取数据。

- **Trace**：`GET /api/telemetry/traces?resource=<instance>&…&limit=<search_fetch>` 返回 OTLP JSON。
  - 一个 Aspire *资源*是一个 `service.name` + `service.instance.id`，也就是一个 Hermes 进程。一旦有第二个进程上报，仅用服务名就不再能匹配，所以适配器会列出 `/api/telemetry/resources`，并逐一指定该服务的每个实例（`resource` 可重复）。未知的 `resource` 返回 404。
  - 该 API 只支持 `resource`、`limit`、`offset`、`traceId` 和 `search`：没有时间窗口、属性、状态、严重级别或名称过滤。适配器在拉取到的行上自行应用时间窗口、所有结构化过滤、仅根节点和分页游标。
  - 详情为 `GET /api/telemetry/traces/{traceId}`。每个 trace 链接到 Aspire UI 的 `/traces/detail/{traceId}` 页面。
- **日志**：`GET /api/telemetry/logs`，使用相同的实例和 `limit=<logs_fetch>`，设置了 `traceId` 和 `search` 时一并带上。span、logger、严重级别、会话和事件过滤在行上应用。严重级别（`Information` / `Warning` / `Critical`）由 `severityNumber` 映射而来。
- **指标**：没有读取路由，所以数据源报告 `metrics: false`。请使用 Aspire UI。

## 注意事项 {#caveats}

- **持久化**：默认的 `ASPIRE_DASHBOARD_PERSISTENCE_MODE=None` 会在正常关闭时删除 SQLite 数据库。自带的栈设置为 `Resume`，并把卷挂载到 `app` 用户的主目录（挂到新路径的卷归 root 所有，不可写）。
- **指数直方图会被拒绝**；请保留 `metrics_histogram: explicit`。
- 存储较大时，适配器拉取的数据会多于显示的数据（`search_fetch`、`logs_fetch`），因为该 API 的过滤能力很弱。
- `ASPIRE_DASHBOARD_*` 是文档中的变量前缀；`DOTNET_DASHBOARD_*` 作为未写入文档的回退仍然有效。
- 限制：trace 和日志各 100 000 条，每个维度 50 000 个指标数据点，每项 128 个属性（`DASHBOARD__TELEMETRYLIMITS__*`）。上游称它是开发工具，而不是持久的遥测后端。

## 故障排查 {#troubleshooting}

- **`aspire requires endpoint`**：没有 `endpoint:`，也没有 `OTEL_ASPIRE_ENDPOINT`。
- **容器重启并报 `Access to the path … is denied`**：数据目录对镜像的 `app` 用户不可写。像自带的文件那样把卷挂载到 `/home/app`。
- **重启后什么都看不到**：持久化模式为 `None`。设置为 `Resume` 并指定数据目录。
- **读取方不提供指标**：这是预期行为；请使用 Aspire UI。
