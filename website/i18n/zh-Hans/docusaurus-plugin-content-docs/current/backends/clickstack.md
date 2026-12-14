---
sidebar_position: 11
title: "ClickStack"
description: "把 Hermes 的 trace、指标和日志发送到 ClickStack（HyperDX），即 ClickHouse 的单容器可观测性栈；读取适配器直接查询 ClickHouse。"
---

# ClickStack（HyperDX）

[ClickStack](https://clickhouse.com/docs/use-cases/observability/clickstack)（MIT）由 ClickHouse、OpenTelemetry Collector、MongoDB 和 HyperDX UI 组成，可以是一个 all-in-one 镜像，也可以是一个四容器的 compose 文件。它把全部三种信号存储在标准的 OTel ClickHouse 导出器表中，读取适配器查询的就是这些表。它也可以运行在 Helm 和 ClickHouse Cloud 上；本地只需要该栈创建的账号。

| `type:` | `clickstack` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | trace、指标、日志 |
| Compose 栈 | `docker-compose/clickstack/`：ClickStack all-in-one 2.48.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），仓库自带的 compose 栈。在两个模型上跑了四个轮次，其中一个有三次工具调用。**ClickStack all-in-one 2.48.0。** 读回：trace（链路追踪）：2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；指标：token 总数、8 次模型调用和 4 次工具调用与本地记录一致；日志：每个轮次的行数一致。仪表盘适配器：在修复根 span 之后（会话根 span 现在带有其轮次的模型、提供商和提示词）重新检查，全部通过（42 项中 42 项）。
:::

## 快速开始 {#quick-start}

```bash
docker compose -f docker-compose/clickstack/docker-compose.yaml up -d
export OTEL_CLICKSTACK_API_KEY="$(docker-compose/clickstack/mint-api-key.sh)"
```

该脚本创建第一个 HyperDX 账号，读取团队的 **ingestion API key**，并等待 Collector 的 OTLP 接收器就绪（它们只有在团队存在之后才会启动）。然后：

```yaml
backends:
  - type: clickstack
    endpoint: http://localhost:4408          # the Collector's OTLP/HTTP (4318 in the container)
    api_key_env: OTEL_CLICKSTACK_API_KEY
    query_port: 8124                         # read path: ClickHouse over HTTP
    user: api
    password: api
    ui_url: http://localhost:3050
logs:
  capture: true
```

启动横幅显示 `✓ ClickStack at http://localhost:4408/v1/traces`。打开 http://localhost:3050 ，用脚本创建的账号登录（默认 `hermes@example.com` / `HermesOtel-local-1`）。轮次在 Traces 下，旁边是 Logs 和 Metrics。

如果 ClickStack 部署在别处，把 `endpoint` 指向它的 Collector 的 OTLP/HTTP 端口，并从 Team Settings → API Keys 获取密钥。

## `type: clickstack` 做了什么 {#what-type-clickstack-does}

[通用 OTLP](/backends/otlp) 配合手写的 `authorization` 头同样可用（这是厂商自己的做法）。`type: clickstack` 额外提供：

1. 把 `endpoint` 补全为 trace URL，并推导出指标和日志的 URL。
2. 从 `api_key` / `api_key_env` 读取密钥（后备为 `OTEL_CLICKSTACK_API_KEY`、`HYPERDX_API_KEY`），并以不带前缀的 `authorization: <key>` 头发送。带 `Bearer` 前缀也可以。
3. 无法解析出密钥时，在启动时跳过该条目并给出提示。
4. 开启全部三种信号，指标为累积型（ClickHouse 导出器按发送的原样存储每个数据点；没有时间性预设）。
5. 启用读取适配器。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `endpoint` | **必填。** Collector 的 OTLP/HTTP 基础地址：`http://localhost:4408`（自带的栈）或 `http://<host>:4318`。也可用 `OTEL_CLICKSTACK_ENDPOINT` |
| `api_key` / `api_key_env` | **必填。** 团队的 ingestion 密钥（后备为 `OTEL_CLICKSTACK_API_KEY`、`HYPERDX_API_KEY`）。推荐用 `api_key_env` |
| `metrics` / `logs` / `traces` | 各信号的开关；默认全部开启 |
| `headers` | 额外的请求头，覆盖合并到生成的请求头之上 |
| `query_port` | 读取路径：ClickHouse HTTP 端口（默认 `8123`；自带的栈为 `8124`） |
| `user` / `user_env`、`password` / `password_env` | 读取路径：ClickHouse 凭据。在 all-in-one 镜像上，`default` 只响应容器内部的请求；`api` / `api` 可以从宿主机访问 |
| `database` | 读取路径：ClickHouse 数据库（默认 `default`） |
| `traces_table`、`logs_table` | 读取路径：表名（默认 `otel_traces`、`otel_logs`） |
| `metrics_match` | 读取路径：针对指标名称的正则（默认：插件的命名空间，从而排除 Collector 的 `otelcol_*` gauge） |
| `ui_url` | 读取路径：HyperDX UI 的源地址，用于跳转到其搜索页的“open in”链接 |
| `service_name` | 读取路径：每次 trace 搜索所指定的服务（默认：插件导出时使用的 `service.name`） |

## 单后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_CLICKSTACK_ENDPOINT=http://localhost:4408
export OTEL_CLICKSTACK_API_KEY=...          # or HYPERDX_API_KEY
export OTEL_PROJECT_NAME=hermes-otel-clickstack
```

仅有 `HYPERDX_API_KEY` 永远不会开启导出；端点变量才是开启开关。

## 你会看到什么 {#what-youll-see}

HyperDX 为 span 的每个属性建立索引（`SpanAttributes.gen_ai.usage.input_tokens:>1000`）。trace 视图显示 `invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat`，`execute_tool` span 位于轮次之下。在 span 内写入的日志行通过 `TraceId` / `SpanId` 关联到该 span。插件同时发送 `llm.*` 和 `gen_ai.*` 属性，所以两种搜索都可用。

ClickHouse 表（`default` 数据库）：

- `otel_traces`：每个 span 一行。`SpanAttributes` 和 `ResourceAttributes` 是 `Map(String, String)`（所有值都是字符串）。`Duration` 单位为 ns，`StatusCode` 为 `Ok` / `Error` / `Unset`，`Events.*` 为数组，根 span 的 `ParentSpanId` 为空。
- `otel_logs`：`Body`、`SeverityText`（被 Collector 转为小写）、`SeverityNumber`、`ScopeName`（Python logger）、`TraceId`、`SpanId`、`LogAttributes`。
- `otel_metrics_sum`、`otel_metrics_gauge`、`otel_metrics_histogram`（`Count`、`Sum`、`BucketCounts`）：以带点的 `MetricName`（`hermes.token.usage`）为键，`TimeUnix` 单位为秒，`Attributes` 保留原始键（`gen_ai.tool.name`、`token_type`）。

## 读取适配器 {#read-adapter}

Hermes Desktop 和其他读取方通过 HTTP 查询 ClickHouse（`query_port`，使用 `user` / `password` 进行 Basic 认证）：

- **Trace**：对 `otel_traces` 执行 SQL。每个搜索字段都是服务端谓词：仅根 span（`ParentSpanId = ''`）、`status = ok`、自由文本（对 `SpanAttributes['input.value']` / `output.value` 做 `ILIKE`），以及一个以 AND 并入 `WHERE` 的原始 SQL 谓词。
  - 类型或工具过滤器会搜索所有 span，并保留每个 trace 中最早的匹配。使用类型过滤器时，卡片就是该 span。只使用工具过滤器时，卡片是该 trace 的根 span（多一次查询），并带上匹配 span 的属性。
  - 字符串值会被转换回数字和布尔值，类似 id 的键除外。
  - 设置 `ui_url` 后，每个 trace 都链接到 HyperDX 搜索。
- **指标**：使用存储时的带点名称。直方图列为 `<name>.sum` 和 `<name>.count`。计数器以及直方图的 sum 和 count 按原始累积样本读取，回看五分钟，并换算为每个时间桶的增量，第一个样本也计入；gauge 保持原值。`group_by` 接受两种写法（`tool.name` 能找到 `tool_name`）。
- **日志**：对 `otel_logs` 执行 SQL，可按 trace、span、logger、严重级别、文本、会话（`LogAttributes['hermes.session_id']`）和事件（`LogAttributes['event.name']`）过滤。

## 注意事项 {#caveats}

- **ingestion 密钥是必需的**，并且按团队生成。`mint-api-key.sh` 以无界面方式生成它（先调用注册 API，再从 MongoDB 读取密钥）；镜像没有可预置密钥的环境变量。
- 没有密钥时 `/v1/traces` 返回 401；密钥错误时返回 401 `provided authorization does not match expected scheme or token`。
- 已发布的镜像**需要账号**。Dockerfile 的 `all-in-one-noauth` 目标没有已发布的标签。
- 在第一个团队创建之前，OTLP 接收器（4317 / 4318）不存在；注册后约 20 秒才会启动。
- 每个 map 值都是字符串；把 int、bool 和 double 转换回来的是适配器，而不是 ClickHouse。
- 数据保留期默认为 3 天（`TABLES_TTL`）。
- 上游认为 all-in-one 镜像不适合生产环境（一个容器里跑四个进程）。HyperDX 仓库中的四容器 compose 文件才是生产形态；同一个 `type: clickstack` 条目也适用于它（OTLP 走它的 Collector，ClickHouse 用它自己的端口）。
- 镜像大小 2.6 GB；常驻内存约 1.1 GB。

## 故障排查 {#troubleshooting}

- **`clickstack requires api_key`**：没有解析出密钥。运行 `mint-api-key.sh`，或从 Team Settings → API Keys 复制。
- **每次导出都是 401**：团队密钥错误，或密钥已在 UI 中重新生成。
- **刚启动时 4408 端口 `connection refused`**：接收器只有在团队存在后才会启动。创建账号（或运行脚本）后重试。
- **读取时出现 `ClickHouse rejected the credentials`**：在 all-in-one 镜像上 `default` 仅限 localhost。设置 `user: api`、`password: api`。
