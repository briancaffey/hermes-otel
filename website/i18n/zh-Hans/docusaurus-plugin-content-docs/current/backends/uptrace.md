---
sidebar_position: 19
title: "Uptrace"
description: "Uptrace：基于 ClickHouse 和 Postgres 的开源 trace、指标和日志后端，每个项目一个 DSN。"
---

# Uptrace

[Uptrace](https://uptrace.dev) 是一个开源 OpenTelemetry 后端。它把 trace（链路追踪）、指标和日志存储在 ClickHouse 中，把用户、项目和告警保存在 Postgres 中。每个项目都有自己的摄入 DSN。高级功能需要许可证密钥。

| `type:` | `uptrace` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | trace、指标、日志 |
| Compose 栈 | `docker-compose/uptrace/`：Uptrace 2.2.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 Compose 栈。两个模型共四个轮次，其中一个轮次有三次工具调用。**Uptrace 2.2.0。** 读回结果：trace：2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致（重新运行时四个轮次全部一致；第一次运行因主机负载丢失了一个）；日志：每个轮次的行数一致。仪表盘适配器：在根 span 修复以及针对 2.2.0 的两处适配器修复（列表行上的 `startTime`，不再使用 `_trace_id in`）之后，在负载较低的主机上重新运行：42 项中 41 项通过；指标总量只读到 9 次模型调用中的 6 次：适配器把 Uptrace 每个区间的值当作累计值折算；已于当天修复（见[特殊行为](/backends/quirks)）。
:::

## 快速开始 {#quickstart}

自带的 Compose 只运行 ClickHouse、Postgres、Redis 和 Uptrace：

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/uptrace/docker-compose.yaml up -d
```

等待约 20 秒，让 ClickHouse 迁移完成。打开 http://localhost:14318 ，以 `admin@uptrace.local` / `admin` 登录。

```yaml
backends:
  - type: uptrace
    endpoint: http://localhost:14318/v1/traces
    dsn_env: UPTRACE_DSN

logs:
  capture: true   # 把 Python 日志行作为 OTel 日志发送
```

```bash
export UPTRACE_DSN='http://project1_secret@localhost:14318?grpc=14317'
```

这个 DSN 属于预置项目（组织 `hermes-otel` 中的 `hermes-agent`，token 为 `project1_secret`）。也可以直接内联写 `dsn:`；但不要把密钥写进文件。

## `type: uptrace` 做了什么 {#what-type-uptrace-does}

- 依次从 `dsn:`、`dsn_env:` 指定的变量、`OTEL_UPTRACE_DSN`、`UPTRACE_DSN` 读取 DSN。都没有设置时，该条目会在启动时被跳过。
- 在每个请求上以 `uptrace-dsn` header 发送 DSN；Uptrace 据此路由。`type: otlp` 无法构造这个 header。
- 发送 trace、指标和日志，指标以 delta 形式发送（该类型的预设）。

## 端口 {#ports}

| 端口 | 服务 | 用途 |
|---|---|---|
| 5432 | Postgres | 元数据 |
| 8123 | ClickHouse | HTTP |
| 9000 | ClickHouse | 原生协议 |
| 14317 | Uptrace | OTLP/gRPC |
| 14318 | Uptrace | **UI 和 OTLP/HTTP：插件导出到这里** |

14318 避开了 LGTM、Jaeger 和上游 SigNoz 安装使用的 4318（仓库自带的 SigNoz 栈映射到 4328）。最可能冲突的是主机上运行在 5432 的 PostgreSQL：停掉它或重新映射（`ports: ["5433:5432"]`）。

## 在 UI 中查看 {#in-the-ui}

- **Trace：** 每个属性都可搜索；可按 `llm.model_name`、`openinference.span.kind`、`hermes.session.kind` 分组。
- **指标：** 对 `hermes_*` 使用 PromQL，例如 `hermes_session_count_total`、`hermes_token_usage_total`。
- **日志：** 需要 `logs: {capture: true}`。在轮次期间记录的日志行带有其 `trace_id`、`span_id`、`hermes.session_id` 和 `hermes.log.attribution`。轮次之间的日志行，或多个会话同时运行时来自其他线程的日志行，没有 trace id。参见 [OTel 日志](/configuration/logs#where-the-ids-come-from)。

## 读回 {#dashboard}

读取适配器使用 Uptrace 的 `/internal/v1` API。它用**用户** token 认证，而不是 DSN 中的项目 token：

```yaml
  - type: uptrace
    endpoint: http://localhost:14318/v1/traces
    dsn_env: UPTRACE_DSN
    user_token_env: UPTRACE_USER_TOKEN   # Settings → API tokens；该栈预置了 user1_secret
    # query_port: 443                    # 在 HTTPS ingress 之后
    # project_id: 1
```

- 不同 Uptrace 版本的 API 不同。适配器在每个进程中探测一次，并在其状态中以 `api_dialect` 显示结果。它支持读取 2.0、2.1 和 2.2（2.2 的列表行带有 `startTime`，且 2.2 拒绝 `_trace_id in (...)`，因此适配器改为发送 `or` 条件）。
- 指标使用 MQL。计数器只支持按时间间隔求和；其他聚合方式会退回到求和。
- 日志可按级别、`_trace_id`、`hermes_session_id`、`otel_library_name`（logger）、`event_name` 和文本过滤。日志查询固定在智能体的服务名上，因此 Uptrace 自己的日志行不会混入；`service_name: off` 可取消这一固定。
- 时间戳以毫秒为单位，属性键以下划线形式到达；适配器会把它们映射回带点的名称。

## 轮换 DSN {#rotating-the-dsn}

预置的 token 仅供本地使用。要修改它，请编辑 `docker-compose/uptrace/uptrace.yml` 中的 `project_tokens[0].token`，重启（`seed_data.update: true` 会在启动时应用），并更新 `UPTRACE_DSN`。也可以在 Settings → Projects 中轮换。

用于生产环境时：完成初始化后关闭 `seed_data`，设置真正的 `service.secret`，把 `ch_cluster` 指向真正的 ClickHouse 集群，在代理后面加上 TLS，并替换预置用户。参见 [Uptrace 的生产环境文档](https://uptrace.dev/get/hosted/production)。

## 故障排查 {#troubleshooting}

**智能体日志中出现 `unauthorized`。** 缺少 `uptrace-dsn` header，或与 `project_tokens[0].token` 不匹配。

**显示 `✓ Uptrace at ...` 但没有 trace。** 最初的 trace 可能需要 10–30 秒。之后查看 `docker logs hermes-otel-uptrace` 中是否有 ClickHouse 错误。

**ClickHouse 不健康。** 另一个 ClickHouse（例如 SigNoz 栈）占用了 8123 或 9000。

**Postgres 不健康。** 主机上的 PostgreSQL 占用了 5432。

## 另请参阅 {#see-also}

- [OTel 日志](/configuration/logs)和[多后端扇出](/backends/multi-backend)。
- [`docker-compose/uptrace/README.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/uptrace/README.md)。
