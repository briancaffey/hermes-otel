---
sidebar_position: 15
title: "通过 MCP 查询 trace"
description: "让 Hermes、Claude Code 或 Cursor 通过 Traceloop 的 opentelemetry-mcp 服务器搜索 hermes-otel 的 trace：哪些后端可用、如何注册、一个 Hermes 轮次通过其工具看起来如何，以及 v0.2.2 的注意事项。"
---

# 通过 MCP 查询 trace {#query-your-traces-over-mcp}

[traceloop/opentelemetry-mcp-server](https://github.com/traceloop/opentelemetry-mcp-server)（`opentelemetry-mcp`，Apache-2.0，v0.2.2）是一个 MCP 服务器，用于搜索 trace（链路追踪）并汇总 GenAI token 用量。它读取 **Jaeger**、**Grafana Tempo** 和 Traceloop 云服务。它理解插件已经发出的属性（`gen_ai.system`、`gen_ai.request.model`、`gen_ai.usage.*`、`traceloop.span.kind`、`service.name`），因此无需修改插件。

当外部 MCP 客户端（Claude Code、Cursor、Hermes 自身）需要读取 trace 时使用它。它**只读取 trace**。指标、日志、SQL 和本地存储请使用[可观测性技能](/skill)。

:::note 在 1.x 上测得
以下工具结果和注意事项是用 `opentelemetry-mcp==0.2.2` 和 hermes-otel 1.26，针对仓库中的 Jaeger 和 Tempo 栈测得的。尚未在 2.0 上测量。在 2.0 中请按 2.0 的名称查询 span，例如 `operation_name: "execute_tool terminal"`（见 [span 层级](/architecture/span-hierarchy)）。
:::

## 后端 {#backends}

| 后端 | `BACKEND_TYPE` | 仓库栈的 `BACKEND_URL` | 状态 |
|---|---|---|---|
| [Jaeger](/backends/jaeger) v1（`docker-compose/jaeger`） | `jaeger` | `http://localhost:16686` | 已验证，全部 11 个工具都有响应 |
| [Grafana Tempo](/backends/tempo)（`docker-compose/tempo`） | `tempo` | `http://localhost:3210` | 已验证，全部 11 个工具都有响应 |
| Jaeger **v2**（`docker-compose/jaeger-v2`） | `jaeger` | `http://localhost:16696` | **不可用**：v2 只提供 `/api/v3/...`，因此每次调用都返回 `404 Not Found` |
| [Grafana LGTM](/backends/lgtm)、[Gigapipe](/backends/gigapipe)、[VictoriaTraces](/backends/victoria)、[GreptimeDB](/backends/greptime) | `tempo` / `jaeger` | 该栈的查询端口 | API 存在；**未验证** |
| Traceloop 云服务 | `traceloop` | `https://api.traceloop.com` + `BACKEND_API_KEY` | 未测试 |

使用**查询**端口（Jaeger UI 16686，Tempo HTTP 3200），而不是 OTLP 接收端口。

## 在 Hermes 中注册 {#register-it-in-hermes}

Hermes 不会从原生插件注册 MCP 服务器，因此需要手动添加一次。插件的查询工具会根据你配置的后端生成注册信息：

```bash
python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py mcp-config
```

它选择 `query_backend` 指定的项，或第一个可读的条目（Jaeger、Tempo，或作为 Tempo 使用 3200 端口的 LGTM；用 `--source <name>` 选择）。它打印 `mcp_servers:` 块，以及 Hermes、Claude Code 和 `mcp.json` 三种形式，并固定版本。

- 只复制 `BACKEND_TYPE` 和 `BACKEND_URL`；不包含密钥。
- 端口是条目的 `query_port`，或该栈的默认值。仓库的 Tempo 栈把 3200 映射到 3210，因此其条目设置了 `query_port: 3210`。
- `--apply` 执行添加。没有 `--force` 时，它拒绝替换同名服务器。`--json` 以脚本友好的形式输出相同内容。

手动添加：

```bash
hermes mcp add otel --command uvx --connect-timeout 60 \
  --env BACKEND_TYPE=jaeger BACKEND_URL=http://localhost:16686 \
  --args opentelemetry-mcp==0.2.2
```

`--args` 必须是最后一个选项。对 `Enable all 11 tools? [Y/n/select]` 回答 `Y`。`config.yaml` 中的结果：

```yaml
mcp_servers:
  otel:
    command: uvx
    args:
      - opentelemetry-mcp==0.2.2
    env:
      BACKEND_TYPE: jaeger
      BACKEND_URL: http://localhost:16686
    connect_timeout: 60.0
    enabled: true
```

Tempo 使用 `BACKEND_TYPE=tempo BACKEND_URL=http://localhost:3210`。新会话会加载该服务器（在已打开的会话中用 `/reload-mcp`）。`uvx` 首次启动时会下载该包，因此连接超时设为 60 s。

请固定版本。没有 `==0.2.2` 时，`uvx` 会取最新版本，而下面的注意事项与版本相关。

## Claude Code 和 Cursor {#claude-code-and-cursor}

Claude Code：

```bash
claude mcp add otel -e BACKEND_TYPE=jaeger -e BACKEND_URL=http://localhost:16686 \
  -- uvx opentelemetry-mcp==0.2.2
```

Cursor（`.cursor/mcp.json` 或 `~/.cursor/mcp.json`）；Claude Desktop 的 `claude_desktop_config.json` 采用相同结构：

```json
{
  "mcpServers": {
    "otel": {
      "command": "uvx",
      "args": ["opentelemetry-mcp==0.2.2"],
      "env": {
        "BACKEND_TYPE": "jaeger",
        "BACKEND_URL": "http://localhost:16686"
      }
    }
  }
}
```

## 工具 {#the-tools}

| 工具 | 返回 |
|---|---|
| `list_services` | 服务名称（`hermes-agent`，在 Jaeger 上还有 `jaeger-all-in-one`） |
| `search_traces`（`service_name`、`start_time`、`limit`） | 每个 trace 一行：id、根操作、时长、状态、span 数、模型 span 数、token 总数、错误。过滤条件 `has_error: true` 和 `gen_ai_request_model` 可用 |
| `get_trace` | 带属性的 span 树和一个 `llm_summary`。**缺少提供方调用的 span**（注意事项 1） |
| `search_spans_tool` | 按 `operation_name` 查找的 span，带 `parent_span_id`。`filters` 的条目为 `{"field", "operator": "equals", "value", "value_type": "string"}`；`exists` 必须省略 `value` |
| `find_errors` | 失败的 trace 和 span。`error_message` 显示为 `Unknown error`：服务器读取 exception 事件，而插件不为工具失败记录该事件 |
| `get_llm_usage` | 按模型和服务统计的提示、补全和总 token。总数正确；**`total_requests` 不正确**（注意事项 1） |
| `list_llm_models` | 模型、提供方、请求数、首次和最后出现时间 |
| `get_llm_model_stats` | 请求数以及时长和 token 的百分位数。它们描述的是轮次，而不是 API 调用（注意事项 1） |
| `get_llm_expensive_traces` / `get_llm_slow_traces` | 按 token 或时长排序的前几个 trace |
| `list_llm_tools_tool` | **每次调用都失败**（注意事项 3） |

当 Hermes 调用这些工具时，它们在 Hermes 自己的 trace 中显示为普通的 `execute_tool` span（`mcp__otel__list_services`）。Hermes 的 MCP 客户端还会**为每个 MCP 请求发出一个单 span 的 trace**（`MCP send tools/call <tool>`，属性 `mcp.method.name`）。这些 trace 没有链接到轮次；见 [MCP trace 传播](/configuration/mcp-trace-propagation)。

## v0.2.2 的注意事项 {#caveats}

1. **每个提供方调用的 span（`chat`）都被丢弃。** 插件按 GenAI 约定的规定，把 `gen_ai.response.finish_reasons` 设为数组。服务器把它转成字符串，然后拒绝它（"Input should be a valid list"）并丢弃该 span（其日志中为 `Error parsing span`）。因此 `get_trace` 每次模型调用都少一个 span。`request_count` 统计的是其他携带 `gen_ai.system` 的 span，而不是 API 调用。延迟和 token 百分位数描述的是轮次。token **总数正确**，因为轮次携带了汇总值（[`root_usage`](/backends/quirks)，对 Jaeger 和 Tempo 开启）。
2. **Jaeger v2 返回 404。** 服务器调用 `/api/traces` 和 `/api/services`；v2 只提供 `/api/v3/...`。请使用 `docker-compose/jaeger`。
3. **`list_llm_tools_tool` 永远不可用。** 它请求 2000 个 span；而它自己的查询层只允许 1000 个。请使用 `search_spans_tool` 并设置 `operation_name: "execute_tool <name>"`，或按 `traceloop.span.kind == "tool"` 过滤。
4. **Tempo 的 id。** `search_spans_tool` 返回 base64 id（`Koy2F0Bucnz3poNZUWbI8A==`）；`search_traces` 返回十六进制。以 0 开头的十六进制 id 会丢失前导 0（`02f734c9…` 变为 `2f734c9…`）。请从 `search_traces` 复制 id，并在调用 `get_trace` 之前补足到 32 个十六进制字符。

## 隐私 {#privacy}

服务器返回后端存储的内容。在默认的 `content_capture: full` 下，这包括每条提示词和回复。当 Hermes 是客户端时，这些提示词会回到模型的上下文中并消耗 token。如果智能体要读取自己的 trace，请设置 `content_capture: preview` 或 `off`（[对话采集](/configuration/conversation-capture)）。本地的 Jaeger 和 Tempo 没有认证：任何能访问查询端口的人都能运行这些工具。

## 另请参阅 {#see-also}

- [可观测性技能](/skill)：指标、日志和本地存储。
- [MCP trace 传播](/configuration/mcp-trace-propagation)：为什么 MCP 客户端 span 是单独的 trace。
- [Jaeger](/backends/jaeger) 和 [Grafana Tempo](/backends/tempo)。
