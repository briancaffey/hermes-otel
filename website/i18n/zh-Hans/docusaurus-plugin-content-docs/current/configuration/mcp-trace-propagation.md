---
sidebar_position: 14
title: "MCP trace 传播"
description: "把 MCP 服务器的 span 链接到智能体 trace 的现状：插件侧已实现，等待 Hermes 支持。"
---

# MCP trace 传播 {#mcp-trace-propagation}

当智能体调用远程 [MCP](https://modelcontextprotocol.io/) 服务器上的工具时，服务器的 span 会落在一个**单独的 trace（链路追踪）**中。要把它们链接起来，每个 MCP 请求都需要携带智能体的 W3C [trace context](https://www.w3.org/TR/trace-context/)。

:::caution 任何 Hermes 版本都不可用
插件侧已完成；Hermes 尚不支持。没有任何已发布的 Hermes 提供向 MCP 请求添加请求头的钩子。无需配置，也不会出问题：处理器保持不活动状态。
:::

## 现状 {#status}

- 插件的 `hermes_otel.hooks.on_mcp_request_headers` 为会话的活动 span 返回 `{"traceparent": ...}`。
- Hermes 拒绝了请求头钩子（[hermes-agent#52211](https://github.com/NousResearch/hermes-agent/issues/52211)）。它的 MCP Python SDK 在协议内部携带 trace context（请求的 `_meta`，依据 [SEP-414](https://github.com/modelcontextprotocol/modelcontextprotocol/issues/414)）。
- 缺口在 Hermes：它在自己的 MCP 循环线程上发送 MCP 请求，在那里智能体的 span 不是当前的 OpenTelemetry context。因此 SDK 没有可携带的父 span。

只有当运行中的 Hermes 把 `mcp_request_headers` 列为有效钩子时，插件才注册它。它没有在 `plugin.yaml` 中声明，因此不在其中声明的 35 个钩子之中（开启 `logs.events.stream_chunks` 时注册 36 个，多出的是 `on_stream_delta`）。

## Hermes 支持之后 {#once-hermes-supports-it}

1. hermes-otel 注册 `mcp_request_headers`；启动横幅中的钩子数加一。
2. 每次通过 HTTP 或 StreamableHTTP 进行 MCP 调用时，Hermes 把返回的 `traceparent` 加到请求中。stdio 服务器没有请求头。
3. 经过插桩的 MCP 服务器读取它，其 span 以同一个 `trace_id` 加入智能体的 trace。

查找以 `session_id` 为键，使用进程级注册表，因此在 MCP 事件循环上也能工作。

## 公共 API {#public-api}

```python
from hermes_plugins.hermes_otel.hooks import get_current_traceparent

tp = get_current_traceparent(session_id)   # "00-<trace>-<span>-01" 或 None
```

返回会话活动 span 的 W3C `traceparent`。找不到时回退到当前 context，再回退到唯一的活动会话。追踪关闭或没有活动 span 时返回 `None`。可在任何线程或事件循环中安全调用。

## 另请参阅 {#see-also}

- [通过 MCP 查询 trace](/configuration/mcp-query-server)：另一个方向。
- [钩子参考](/reference/hooks)：注册了哪些钩子。
- [span 层级](/architecture/span-hierarchy)：智能体的 span 如何嵌套。
