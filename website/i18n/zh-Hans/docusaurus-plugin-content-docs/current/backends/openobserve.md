---
sidebar_position: 20
title: "OpenObserve"
description: "OpenObserve：开源的 trace、指标和日志，一个容器搞定，使用 HTTP Basic 认证。"
---

# OpenObserve

[OpenObserve](https://openobserve.ai) 是用 Rust 编写的 OpenTelemetry 原生平台。它在一个端口上接收全部三种信号，并存储在本地磁盘上（生产环境用 S3）。默认部署只有一个容器。

| `type:` | `openobserve` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | trace、指标、日志 |
| Compose 栈 | `docker-compose/openobserve/`：OpenObserve v1.2.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），仓库自带的 compose 栈。在两个模型上跑了四个轮次，其中一个有三次工具调用。**OpenObserve v1.2.0。** 读回：trace（链路追踪）：2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；指标：token 总数、模型调用次数和 4 次工具调用与本地记录一致；日志：每个轮次的行数一致。仪表盘适配器：在修复根 span 之后（会话根 span 现在带有其轮次的模型、提供商和提示词）重新检查，全部通过（42 项中 42 项）。
:::

## 快速开始 {#quickstart}

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/openobserve/docker-compose.yaml up -d
export OPENOBSERVE_USER='root@example.com'
export OPENOBSERVE_PASSWORD='Complexpass#123'
```

打开 http://localhost:5080 ，用上面的凭据登录。

```yaml
backends:
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    user_env: OPENOBSERVE_USER
    password_env: OPENOBSERVE_PASSWORD
    # stream_name: default

logs:
  capture: true   # Python log lines as OTel logs
```

重启 Hermes。启动日志会显示 `✓ OpenObserve at http://localhost:5080/api/default/v1/traces`。

## 端点 {#endpoint}

OTLP URL 按组织和信号区分：`http://HOST:5080/api/<org>/v1/traces`（以及 `/v1/metrics`、`/v1/logs`）。填写 trace 的 URL 即可，插件会推导出另外两个。只有源地址（`http://localhost:5080`）时，会用条目的 `org:`（或 `OTEL_OPENOBSERVE_ORG`，默认 `default`）补全。带任何路径的 URL 都按原样使用，因此代理前缀可以正常工作。

## `type: openobserve` 做了什么 {#what-type-openobserve-does}

- 读取 `user` / `password`，否则读取 `user_env` / `password_env` 所指定的变量，否则读取 `OTEL_OPENOBSERVE_USER` / `OTEL_OPENOBSERVE_PASSWORD`，否则读取 `OPENOBSERVE_USER` / `OPENOBSERVE_PASSWORD`。两者缺一时跳过该条目，除非有 [`headers_helper`](/configuration/short-lived-credentials) 输出 `Authorization` 头。
- 发送 `Authorization: Basic base64(user:password)` 和 `stream-name: <stream_name>`（否则用 `OTEL_OPENOBSERVE_STREAM`，默认 `default`）。
- 发送 trace、指标和日志。

5080 端口提供 UI 和 OTLP/HTTP；5081 是 OTLP/gRPC（未使用）。两者都不会与仓库中其他栈冲突。

## 在 UI 中 {#in-the-ui}

- **Traces：** span 的每个属性都建了索引；支持类 SQL 搜索。
- **Metrics：** `hermes_*` 序列，带有各自的资源属性。
- **Logs：** 需要 `logs: {capture: true}`。轮次期间记录的日志行带有 `trace_id`、`span_id` 和 `hermes_session_id`（OpenObserve 会把点替换成下划线）；`hermes_log_attribution` 说明这些 id 是如何找到的。轮次之间或来自未归属线程的日志行，其 `trace_id` 为空。参见 [OTel 日志](/configuration/logs#where-the-ids-come-from)。

## Stream 与组织 {#streams-and-organizations}

数据进入 `stream-name` 头所指定的 stream，没有该头时进入 `default`。每个环境用一个 stream，例如 `stream_name: hermes-prod`；保留期在 Settings → Streams 下管理。要用另一个组织，在 Settings → Organizations 下创建，并把它的名字写进端点路径。在 Settings → Users 下邀请用户；本地环境中邀请 token 在容器日志里。

## 读回数据 {#dashboard}

读取适配器使用导出器的 `user` / `password`，对 `/api/<org>/_search` 执行 SQL。它只读取条目上的内联值或 `user_env` / `password_env`，不读取 `OTEL_OPENOBSERVE_*` 这些后备变量，所以要在条目上写明。

| 键 | 含义 |
|---|---|
| `query_port` | 搜索 API 端口（默认 `5080`） |
| `stream_name` / `stream` | trace stream（默认 `default`） |
| `logs_stream` | 日志 stream（默认：`stream_name`，否则 `default`） |
| `service_name` | 绘制哪个服务的指标（默认：插件的 `service.name`）；指标 stream 由组织内所有服务共享 |
| `trace_window_days` | 查找 trace 时向前搜索的范围（默认 `90`） |
| `ui_url` | “open in OpenObserve”链接的基础 URL（默认：查询的源地址） |

适配器会把下划线形式的属性名（`llm_model_name`）映射回带点的形式。在 stream 收到第一个事件之前，事件过滤器不会返回任何结果。

## 故障排查 {#troubleshooting}

**智能体日志中出现 401。** 凭据与 compose 文件中的 `ZO_ROOT_USER_EMAIL` / `ZO_ROOT_USER_PASSWORD` 不一致。如果密码在 Hermes 运行期间轮换，使用 [`headers_helper`](/configuration/short-lived-credentials#example-a-rotated-password-openobserve)；插件会在第一次 401 时重新运行它并重试该批次。

**显示 `✓ OpenObserve at ...` 但没有 trace。** URL 需要包含组织段（`/api/default/v1/traces`）。OpenObserve 对未知路径返回 404，启动横幅看不到这一点。设置 `HERMES_OTEL_DEBUG=true`，在 `debug.log` 中查找失败的批次。

**导出时返回 400。** `stream-name` 头缺失或无效；`docker logs hermes-otel-openobserve` 会显示校验错误。

**重建后数据丢失。** 数据在 `oo_data` 卷中：`down` 会保留，`down -v` 会删除。

## 生产环境 {#production}

compose 以单机磁盘模式运行。生产环境需要加上对象存储（`ZO_S3_*`）、用于元数据的 etcd 或 Postgres，以及 5080 前面的 TLS 代理。参见 [OpenObserve 的高可用文档](https://openobserve.ai/docs/ha_and_production/)。

## 另请参阅 {#see-also}

- [OTel 日志](/configuration/logs) 和 [多后端扇出](/backends/multi-backend)。
- [`docker-compose/openobserve/README.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/openobserve/README.md)。
