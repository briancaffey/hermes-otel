---
sidebar_position: 10
title: "GreptimeDB"
description: "将 Hermes 的 trace、指标和日志发送到 GreptimeDB：以 OTLP 写入，通过 SQL、PromQL 和兼容 Jaeger 的 API 读取，三种信号都由读取适配器读回。"
---

# GreptimeDB

[GreptimeDB](https://github.com/GreptimeTeam/greptimedb)（Apache-2.0）是单一二进制的可观测性数据库。它在 `/v1/otlp` 下通过 OTLP/HTTP 接收全部三种信号，存为 SQL 表，并在同一个 HTTP 端口上提供 SQL、PromQL 和兼容 Jaeger 的 API。它也可以通过 Helm 部署或使用 GreptimeCloud；本地运行无需账号。

| `type:` | `greptime` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | trace、指标、日志 |
| Compose 栈 | `docker-compose/greptime/`：GreptimeDB v1.3.2 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**GreptimeDB v1.3.2。** 读回结果：trace（链路追踪）：2.0 的树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；指标：token 总数、8 次模型调用和 4 次工具调用与本地记录一致；日志：每个轮次的行数一致。仪表盘适配器：所有检查均通过。
:::

## 快速开始 {#quick-start}

```bash
docker compose -f docker-compose/greptime/docker-compose.yaml up -d
```

只填 origin 即可，该类型会补上 OTLP 前缀：

```yaml
backends:
  - type: greptime
    endpoint: http://localhost:4398        # 自带的栈；上游默认监听 4000
logs:
  capture: true
```

启动横幅显示 `✓ GreptimeDB at http://localhost:4398/v1/otlp/v1/traces`。GreptimeDB 自带的 Traces、Logs 和 Metrics 视图位于 http://localhost:4398/dashboard 。也可以直接查询：

```bash
curl -s -X POST --data-urlencode "sql=SELECT span_name, duration_nano FROM opentelemetry_traces ORDER BY timestamp" \
  'http://localhost:4398/v1/sql?db=public'
```

## `type: greptime` 做了什么 {#what-type-greptime-does}

不同信号需要不同的请求头。trace 批次缺少 `X-Greptime-Pipeline-Name: greptime_trace_v1` 时返回 `400 Pipeline is required for this API`；日志批次带上它时返回 `400 Unsupported pipeline for logs`。通用的 `otlp` 类型对所有信号发送同一组请求头，因此无法对接 GreptimeDB。`type: greptime`：

1. 将 `endpoint` 补全为 `<origin>/v1/otlp/v1/traces`（裸 origin、`/v1/otlp` 前缀或任意完整的信号 URL 均可），并推导出指标和日志的 URL。
2. 只在 trace 上发送 pipeline 请求头；设置了 `db` 时在每种信号上发送 `X-Greptime-DB-Name`；`user` 和 `password` 能解析时发送 Basic 认证。
3. 开启全部三种信号，指标为累积型（GreptimeDB 按原样存储累积点和增量点；无时间性预设）。
4. 启用读取适配器：trace 通过兼容 Jaeger 的 API 读取，指标和日志通过 SQL 读取。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `endpoint` | **必填。** GreptimeDB 的 HTTP origin：`http://localhost:4398`（自带的栈）或 `http://<host>:4000`。也可用 `OTEL_GREPTIME_ENDPOINT` |
| `db` / `db_env` | 三种信号使用的数据库（`X-Greptime-DB-Name`；回退到 `OTEL_GREPTIME_DB`）。未设置时使用服务器默认值 `public`。读取使用同一个数据库 |
| `user` / `user_env`、`password` / `password_env` | Basic 认证，用于以 `--user-provider` 启动的服务器（回退到 `OTEL_GREPTIME_USER` / `OTEL_GREPTIME_PASSWORD`）。缺任一项则不发送 |
| `headers` | 每种信号上的额外请求头，例如 `x-greptime-hints: ttl=7d`。此处的 `X-Greptime-Pipeline-Name` 会替换默认的 trace pipeline，且只在 trace 上发送 |
| `metrics` / `logs` / `traces` | 按信号的开关；默认全部开启 |
| `query_port`、`query_path`、`search_fetch`、`logs_table`、`metrics_match`、`service_name` | 读取路径，见[读取适配器](#read-adapter) |

GreptimeDB 拒绝指数直方图：保持默认的 `metrics_histogram: explicit`。

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_GREPTIME_ENDPOINT=http://localhost:4398
# export OTEL_GREPTIME_DB=public
export OTEL_PROJECT_NAME=hermes-otel-greptime
```

## 你会看到什么 {#what-youll-see}

- **Trace**：`opentelemetry_traces` 中每个 span 一行。每个属性都是一列（`"span_attributes.gen_ai.usage.input_tokens"`，因为含点号，在 SQL 中需加引号）。根 span 的 `parent_span_id` 为 null；另有 `span_kind`、`span_status_code`、`duration_nano`，以及 JSON 形式的 `span_events`。`opentelemetry_traces_services` 和 `_operations` 为兼容 Jaeger 的 API 提供数据。
- **指标**：每个指标一张表，采用 Prometheus 命名（`hermes_token_usage_total`、`gen_ai_client_token_usage_sum` / `_count` / `_bucket`）。`greptime_timestamp` 以毫秒计，`greptime_value`，每个标签一个 TAG 列（`model`、`token_type`、`service_instance_id` 等）。
- **日志**：`opentelemetry_logs`，包含 `timestamp`（纳秒）、`severity_text` / `severity_number`、`body`、`scope_name`（Python logger）、在 span 内写入的记录带 `trace_id` 和 `span_id`，以及 JSON 形式的 `log_attributes`（`hermes.session_id`、`code.file.path` 等）。

## 读取适配器 {#read-adapter}

Hermes Desktop 和其他读取方使用插件写入的同一个端口：

- **Trace**：`/v1/jaeger` 下的兼容 Jaeger 的 API（`query_path`），Jaeger v1 语法（`service` 必填，`operation` 精确匹配，`tags` 为 JSON，`start` / `end` 以微秒计，`minDuration` 带单位）。每次搜索都要指定服务：`service_name`，否则为插件导出时使用的 `service.name`。`limit=N` 保留的是任意 N 个 trace，而非最新的，因此适配器获取 `search_fetch`（默认 500）条后自行截取分页。
- **指标**：对指标表执行 SQL，取原始样本并回看五分钟，转换为每个时间桶的增量，首个样本也计入。（GreptimeDB 的 PromQL 对区间向量的即时查询返回空响应体，因此原始样本需要用 SQL。）`group_by` 指定一个属性；对应的列名是把点号替换为下划线后的名称。指标列表来自 PromQL 的 `label/__name__/values`，并由 `metrics_match` 过滤。
- **日志**：对 `opentelemetry_logs`（`logs_table`）执行 SQL，可按 trace、span、logger、严重级别、文本、会话和事件过滤。会话和事件使用 `json_get_string(log_attributes, '["hermes.session_id"]')`：用方括号路径，因为点号路径会深入嵌套对象。
- trace 搜索无法表达 `status = ok` 或自由文本（Jaeger 语法没有否定匹配，也没有正文搜索）。
- 没有单个 trace 的“open in”链接：内嵌 UI 没有文档记载的深层链接。`ui_url` 只设置指向 UI 的链接。

## 注意事项 {#caveats}

- **Trace pipeline 版本。** GreptimeDB 1.3 还有 `greptime_trace_v2`（需主动启用，使用单独的表）。该类型发送 `greptime_trace_v1`。请固定镜像版本。
- **表结构随属性增长。** 每个新的属性键都会成为一列；`Int64` 可能被拓宽为 `Float64`。在长期使用的共享实例上要注意这一点。
- **默认不设保留期。** 在 `headers:` 下添加 `x-greptime-hints: ttl=7d`，或使用 `down -v`。
- **端口。** 自带的栈发布的是 4398 而非 4000：如果 `[::1]:4000` 上有开发服务器，`localhost:4000` 会挂起，而容器在 `127.0.0.1` 上应答。
- 指数直方图会被拒绝。增量点不经转换直接存储，因此保持默认的累积型。
- 常驻内存约 95 MB。

## 故障排查 {#troubleshooting}

- **`greptime requires endpoint`**：没有 `endpoint:`，也没有 `OTEL_GREPTIME_ENDPOINT`。没有默认主机。
- 调试日志中出现 **`400 Pipeline is required for this API`**：条目是 `type: otlp`，或 `headers:` 块把 `X-Greptime-Pipeline-Name` 替换成了 GreptimeDB 不认识的 pipeline。
- **`400 Unsupported pipeline for logs`**：trace pipeline 请求头到达了 `/v1/otlp/v1/logs`，因为它写在 `headers:` 下（条目的请求头会发往所有信号）。删除它；`type: greptime` 会自行在 trace 上发送。
- **指标视图为空**：指标表在首次导出时创建，而单次运行只在退出时导出一次。扩大时间窗口。
