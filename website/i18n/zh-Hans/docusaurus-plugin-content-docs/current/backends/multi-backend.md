---
sidebar_position: 9
title: "多后端分发"
description: "把同样的 Hermes span 并行发送到多个后端，每个后端在各自的非阻塞工作线程上运行。"
---

# 多后端分发

在 `backends:` 下列出多个条目，插件就会把同一棵 span 树并行发送给每个后端。每个条目有自己的 `BatchSpanProcessor`（独立的工作线程、独立的队列），所以缓慢或不可达的后端不会阻塞 Hermes 或其他后端。

典型用法：用相同流量比较两个后端；运维 UI（Jaeger、Tempo）与 LLM UI（Langfuse）并用；开发时用本地 Phoenix，同时用云后端长期保留数据；把相同的 trace（链路追踪）发送到使用不同 key 的多个项目。

## 配置 {#configuration}

分发只能通过 YAML 配置。非空的 `backends:` 列表会完全取代基于环境变量的单一后端检测。

```yaml
# ~/.hermes/hermes_otel.yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces

  - type: langfuse
    public_key_env: LANGFUSE_PUBLIC_KEY
    secret_key_env: LANGFUSE_SECRET_KEY
    base_url: https://cloud.langfuse.com

  - type: signoz
    endpoint: http://localhost:4328/v1/traces
    ingestion_key_env: OTEL_SIGNOZ_INGESTION_KEY

  - type: jaeger
    endpoint: http://localhost:4318/v1/traces

  - type: tempo
    endpoint: http://localhost:4358/v1/traces

  - type: otlp
    name: honeycomb
    endpoint: https://api.honeycomb.io/v1/traces
    headers:
      x-honeycomb-team: ${HONEYCOMB_API_KEY}
```

启动日志为每个条目打印一行：它的 `name`（未设置时为该类型的显示名称）、trace URL，以及在指标关闭时显示的 `(traces only)`：

```text
[hermes-otel] ✓ Phoenix at http://localhost:6006/v1/traces (traces only)
[hermes-otel] ✓ Langfuse at https://cloud.langfuse.com/api/public/otel/v1/traces (traces only)
[hermes-otel] ✓ SigNoz at http://localhost:4328/v1/traces
[hermes-otel] ✓ Jaeger at http://localhost:4318/v1/traces (traces only)
[hermes-otel] ✓ Tempo at http://localhost:4358/v1/traces (traces only)
[hermes-otel] ✓ honeycomb at https://api.honeycomb.io/v1/traces
```

无法解析的条目（缺少 key、未知类型）会被记录到日志并跳过；其他条目照常启动。

## 隔离 {#isolation}

- 缓慢的后端只会堵住它自己的队列；其他后端继续消费各自的队列。
- 后端不可达时：插件记录失败的 POST，并在该队列满时丢弃其中最旧的 span。其他后端继续工作。
- 启动时，插件在后台线程上对每个端点建立一次 TCP 连接，并记录 `✓ <name> reachable at host:port (3 ms)` 或 `⚠ <name> unreachable at host:port (Connection refused)`。它不发送任何字节，也从不阻止导出；即使代理后面的服务已宕机，只要代理接受连接，检查就会通过。`hermes otel status` 可按需运行同样的探测。`probe_backends: false` 关闭启动探测。
- 任何后端的延迟都不在 Hermes 的热路径上：`span.end()` 只是一次入队操作。

## 按后端设置信号和模式 {#per-backend-signals-and-modes}

每个条目都会收到 trace。指标和日志取决于类型：只支持 trace 的类型（Phoenix、Langfuse、Jaeger、Zipkin、Tempo 等）没有指标导出器，日志只发送给会存储日志的类型。[概览](/backends/overview)列出了每种类型的默认值。可以在每个条目上用 `traces`、`metrics` 或 `logs` 覆盖：

```yaml
backends:
  - type: otlp
    name: collector
    endpoint: http://collector:4318/v1/traces
    metrics: true
    logs: true

  # Read-only entry: Hermes Desktop, the web dashboard (deprecated by Hermes)
  # and otel.py read it; nothing is exported to it.
  - type: tempo
    name: tempo-query
    endpoint: http://tempo:3200
    query_port: 3200
    mode: read_only

  - type: jaeger
    endpoint: http://localhost:4318/v1/traces
    metrics: true   # force a metrics export (Jaeger will probably answer 404)
```

每个条目还有一个 `mode`（默认 `read_write`，另有 `write_only`、`read_only`、`off`），每个信号键除了布尔值也接受模式（`traces: read_only`、`logs: off`、`signals: {metrics: write_only}`）。`false`（或单独的 `off`）表示既不导出也不读取；`true` 沿用条目的模式。顶层 `mode` 是所有条目的默认值。`traces: false` 会完全关闭 trace；只用于查询的条目请使用 `mode: read_only`。参见[读写模式](/configuration/read-write-modes)。

`trace: false` 可作为 `traces: false` 的别名；建议使用复数形式。

Web 仪表盘（Hermes 已弃用）的 Settings 标签页把每个条目显示为一张卡片，点击可打开该后端的 UI。当 UI 不在 OTLP 端点的同一源地址上时（`lgtm` / `tempo` 的 Grafana，或在独立端口上的 Jaeger、SigNoz 容器），添加 `ui_url: https://grafana.example.com`；参见[仪表盘标签页](/dashboard#tabs)。

## 密钥 {#secrets}

使用环境变量引用，而不是直接写入值：

1. 具名类型上的 **`*_env:` 键**：
   ```yaml
   - type: langfuse
     public_key_env: LANGFUSE_PUBLIC_KEY
     secret_key_env: LANGFUSE_SECRET_KEY
   ```

2. `headers:` 中的 **`${VAR}` 插值**：
   ```yaml
   - type: otlp
     endpoint: https://api.honeycomb.io/v1/traces
     headers:
       x-honeycomb-team: ${HONEYCOMB_API_KEY}
   ```

配置文件是纯文本，即使不在 git 中，编辑器插件、结对编程会话和备份也都能读取它。对于在 Hermes 运行期间会过期的凭据，请使用 [`headers_helper`](/configuration/short-lived-credentials)。

[LangSmith](/backends/langsmith) 是一个普通的 `type: langsmith` 条目，所以和其他条目一样参与分发。

## 调试分发 {#debugging-fan-out}

```bash
export HERMES_OTEL_DEBUG=true
```

每个后端的批次都会以 `export <backend>: N span(s) -> SUCCESS|FAILURE` 的形式出现在 `~/.hermes/plugins/hermes_otel/debug.log` 中，失败时 SDK 给出的原因会出现在一行 `[sdk] …` 中。参见[调试日志](/development/debug-logging)。
