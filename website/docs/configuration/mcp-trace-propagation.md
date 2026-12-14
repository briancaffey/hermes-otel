---
sidebar_position: 14
title: "MCP trace propagation"
description: "Status of linking MCP-server spans into the agent's trace: implemented on the plugin side, waiting on Hermes."
---

# MCP trace propagation

When the agent calls a tool on a remote [MCP](https://modelcontextprotocol.io/) server, the server's spans land in a **separate trace**. Linking them needs the agent's W3C [trace context](https://www.w3.org/TR/trace-context/) on each MCP request.

:::caution Not available on any Hermes release
The plugin side is done; Hermes does not support it yet. No released Hermes offers a hook to add headers to MCP requests. There is nothing to configure, and nothing breaks: the handler stays inactive.
:::

## Status

- The plugin's `hermes_otel.hooks.on_mcp_request_headers` returns `{"traceparent": ...}` for the session's active span.
- Hermes declined a header hook ([hermes-agent#52211](https://github.com/NousResearch/hermes-agent/issues/52211)). Its MCP Python SDK carries trace context inside the protocol (the request's `_meta`, per [SEP-414](https://github.com/modelcontextprotocol/modelcontextprotocol/issues/414)).
- The gap is in Hermes: it sends MCP requests on its own MCP loop thread, where the agent's span is not the current OpenTelemetry context. The SDK therefore has no parent to carry.

The plugin registers `mcp_request_headers` only when the running Hermes lists it as a valid hook. It is not declared in `plugin.yaml`, so it is not one of the 35 hooks declared there (36 registered with `logs.events.stream_chunks`, which adds `on_stream_delta`).

## Once Hermes supports it

1. hermes-otel registers `mcp_request_headers`; the startup banner counts one more hook.
2. On each MCP call over HTTP or StreamableHTTP, Hermes adds the returned `traceparent` to the request. Stdio servers have no headers.
3. An instrumented MCP server reads it, and its spans join the agent's trace under one `trace_id`.

The lookup is keyed by `session_id` in a process-wide registry, so it works on the MCP event loop too.

## Public API

```python
from hermes_plugins.hermes_otel.hooks import get_current_traceparent

tp = get_current_traceparent(session_id)   # "00-<trace>-<span>-01" or None
```

Returns the W3C `traceparent` of the session's active span. It falls back to the current context, then to the only active session. It returns `None` when tracing is off or no span is active. Safe from any thread or event loop.

## See also

- [Query your traces over MCP](/configuration/mcp-query-server): the other direction.
- [Hooks reference](/reference/hooks): which hooks are registered.
- [Span hierarchy](/architecture/span-hierarchy): how the agent's spans nest.
