---
sidebar_position: 6
title: "Jaeger"
description: "将 Hermes 的 trace 发送到本地 Jaeger 容器（v1 或 v2），经典的分布式追踪 UI。"
---

# Jaeger

[Jaeger](https://www.jaegertracing.io) 是一个分布式追踪 UI。1.35 及以后的版本直接接收 OTLP/HTTP，中间不需要 Collector。开源，无需账号。

| `type:` | `jaeger` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | trace |
| Compose 栈 | `docker-compose/jaeger/`：Jaeger 1.76.0；`docker-compose/jaeger-v2/`：Jaeger 2.23.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**Jaeger v1 1.76.0 和 Jaeger v2 2.23.0。** 读回结果：trace（链路追踪）：2.0 的树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；`chat` span 为 CLIENT，其余为 INTERNAL。仪表盘适配器：在本分支上做了两处修复（span kind、2.0 根 span 上的模型过滤）后，所有检查均通过。
:::

## 本地部署 {#local-setup}

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/jaeger/docker-compose.yaml up -d
export OTEL_JAEGER_ENDPOINT="http://localhost:4318/v1/traces"
export OTEL_PROJECT_NAME="hermes-otel-jaeger"
```

UI 位于 http://localhost:16686 。

该栈运行的是 `jaegertracing/all-in-one`，即 v1 系列，其最后一个版本是 1.76.0。如需 **Jaeger v2**（基于 Collector；Helm chart 部署的就是它），使用 `docker-compose/jaeger-v2/docker-compose.yaml`：UI 位于 http://localhost:16696 ，OTLP/HTTP 位于 `http://localhost:4368/v1/traces`。导出方式相同。

## 多后端配置 {#multi-backend-config}

```yaml
backends:
  - type: jaeger
    endpoint: http://localhost:4318/v1/traces
    query_port: 16686          # 读取路径：UI / 查询端口（v2 栈为 16696）
```

`query_port` 默认为 `16686`。查询 API 在其他端口时再设置它。

## 读取 v1 和 v2 {#reading-v1-and-v2}

Jaeger v2 在 UI 端口上只提供 `/api/v3/...`；经典的 `/api/traces` 返回 404。读取适配器对每个查询 URL 探测一次：先探测经典的 `/api/services`，再探测 `/api/v3/services`，哪个应答就用哪个。因此 v1 和 v2 的条目需要相同的键：`endpoint` 和 `query_port`。之所以先探测经典 API，是因为 Jaeger 1.x 的 `all-in-one` 也有一个 `/api/v3` 网关，其 snake_case 参数与 v2 的不同。在条目上设置 `query_api: v1` 或 `v3` 可跳过探测。在 v2 上，搜索、过滤、键集分页和 trace 详情都来自 `/api/v3/traces`（在 2.21.0 上观察到）。

## 你会看到什么 {#what-youll-see}

一棵标准的 trace 树：根 span `invoke_agent hermes.session`，其下有 `hermes.turn`、`hermes.logical_llm_call`、`chat` 和 `execute_tool` span。属性在“Tags”面板中。Jaeger 并非专为 LLM 设计：

- 消息内容是原始的 `input.value` / `gen_ai.input.messages` tag。
- token 数是 tag：`gen_ai.usage.input_tokens` / `llm.token_count.prompt`。
- 工具参数和结果是 `input.value` / `output.value` 中的 JSON。

如需专为 LLM 设计的 UI，可同时发送到 Phoenix 或 Langfuse（[多后端](/backends/multi-backend)）。

## 通过 MCP 查询 {#query-over-mcp}

Traceloop 的 `opentelemetry-mcp` 服务器可通过 `BACKEND_TYPE=jaeger BACKEND_URL=http://localhost:16686` 读取 v1 栈，这样 Hermes、Claude Code 或 Cursor 就能通过 MCP 搜索 trace 并汇总 token 用量。Jaeger v2 无法与它配合（其 UI 端口只提供 `/api/v3`）。参见[通过 MCP 查询 trace](/configuration/mcp-query-server)。

## 指标和日志 {#metrics-and-logs}

Jaeger 只存储 trace。`jaeger` 类型会关闭指标和日志，因此插件不会为该条目创建指标导出器。如需 token、工具和费用指标，请再添加一个接收指标的条目（兼容 Prometheus 的接收端、SigNoz、LGTM）。

## 故障排查 {#troubleshooting}

**服务地图为空**

Jaeger 根据资源的 `service.name` 绘制服务地图。所有 Hermes span 都带有同一个服务名（默认 `hermes-agent`），因此单个 Hermes 进程就是一个没有边的节点。`OTEL_PROJECT_NAME` 设置的是 `openinference.project.name`，而不是服务名。

**OTLP 导出返回 404**

1.35 之前的 Jaeger 没有 OTLP 写入，需要 `jaeger-collector` sidecar。自带的栈都是最新版本。

**路径看起来不对**

写入路径是 `/v1/traces`。`/api/traces` 是查询 API，不是写入。
