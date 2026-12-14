---
sidebar_position: 34
title: "telemetry.dev"
description: "使用通用 otlp 类型，把 Hermes 的 trace、指标和日志发送到 telemetry.dev：一个基于 gen_ai.* 约定的托管式 LLM 与智能体可观测性服务。"
---

# telemetry.dev

[telemetry.dev](https://telemetry.dev) 是面向 LLM 和智能体遥测的托管式可观测性服务（有免费层和付费计划）。它的摄取端点接受普通的 OTLP/HTTP（protobuf 或 JSON），并为插件发出的 `gen_ai.*` 约定建立索引，所以只需要[通用 `otlp` 类型](/backends/otlp)。

| `type:` | `otlp` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | 无（云服务） |
| 最近一次在 2.0 上检查 | 尚未 |

## 快速开始 {#quick-start}

在 [telemetry.dev](https://telemetry.dev) 创建一个项目，从项目设置中复制一个摄取 API key（`td_live_...`），然后导出为环境变量：

```bash
export TELEMETRY_DEV_API_KEY="td_live_..."
```

在 `hermes_otel.yaml` 中声明后端：

```yaml
backends:
  - type: otlp
    name: telemetry-dev
    endpoint: https://ingest.telemetry.dev/v1/traces
    headers:
      Authorization: Bearer ${TELEMETRY_DEV_API_KEY}
```

启动日志显示 `✓ telemetry-dev at https://ingest.telemetry.dev/v1/traces`。运行一个 Hermes 轮次，然后在 [telemetry.dev](https://telemetry.dev) 打开该项目。

## 端点与认证 {#endpoints-and-auth}

| 信号 | 端点 | 说明 |
|---|---|---|
| Trace | `https://ingest.telemetry.dev/v1/traces` | 你需要配置的端点。 |
| 指标 | `https://ingest.telemetry.dev/v1/metrics` | 由 trace URL 推导而来；无需配置。 |
| 日志 | `https://ingest.telemetry.dev/v1/logs` | 仅在设置 [`logs: {capture: true}`](/configuration/logs) 时发送。 |

- 认证只需一个请求头：`Authorization: Bearer td_live_...`。key 按项目（以及按环境）划分，所以一个 Hermes 部署对应一个项目。
- 两种 OTLP/HTTP 编码都接受；插件发送 protobuf。

## 属性匹配 {#attribute-fit}

telemetry.dev 读取 OTel GenAI 约定，这是插件[在每个 span 上发出](/architecture/attributes)的两种约定之一：

- token：`gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens`
- 模型和提供商：`gen_ai.request.model`、`gen_ai.response.model`、`gen_ai.provider.name`
- 操作：`gen_ai.operation.name`（`invoke_agent` / `chat` / `execute_tool`）、`gen_ai.tool.name`
- 会话分组：会话 span 上的 `gen_ai.conversation.id`

OpenInference 属性（`llm.*`、`input.value` / `output.value`）会被忽略。

## 隐私 {#privacy}

- **在源头：** `content_capture: off` 会在导出前去除所有提示词、回复和预览；参见[隐私](/configuration/privacy)。
- **在摄取端：** telemetry.dev 项目可以在存储前应用服务端脱敏规则。

## 故障排查 {#troubleshooting}

**`debug.log` 中出现 `401`（`HERMES_OTEL_DEBUG=true`）**：`Authorization` 请求头缺失或格式错误；它必须是 `Bearer td_live_...`。检查 Hermes 运行的环境中是否设置了 `TELEMETRY_DEV_API_KEY`（网关的服务文件通常不会继承你的 shell 环境）。

**trace（链路追踪）能看到，日志看不到**：设置 `logs: {capture: true}`。参见 [OTel 日志](/configuration/logs)。
