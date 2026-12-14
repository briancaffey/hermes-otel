---
sidebar_position: 12
title: "W&B Weave"
description: "通过 OTLP/HTTP 将 Hermes 的 trace 发送到 W&B Weave，带 GenAI 智能体属性。"
---

# W&B Weave

[W&B Weave](https://docs.wandb.ai/weave/) 是 W&B 面向 LLM 和智能体应用的链路追踪与评估产品。插件直接导出到 Weave 的 OTLP trace（链路追踪）端点，因此不需要再引入 Weave SDK 作为第二层追踪。它运行在 W&B Cloud、Dedicated Cloud 或 Self-Managed 上，需要 W&B 账号。

| `type:` | `weave` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | 无（W&B 云服务） |
| 最近一次在 2.0 上检查 | 尚未 |

## 快速开始 {#quick-start}

创建一个 W&B API 密钥，并在 shell 中设置：

```bash
export WANDB_API_KEY="..."
```

在 `hermes_otel.yaml` 中添加该后端：

```yaml
backends:
  - type: weave
    api_key_env: WANDB_API_KEY
    entity: my-team
    project: hermes-agent
```

插件会填入端点 `https://trace.wandb.ai/otel/v1/traces`、`wandb-api-key` 请求头，以及用于路由 span 的 `wandb.entity` 和 `wandb.project` 资源属性。启动日志显示 `✓ W&B Weave at https://trace.wandb.ai/otel/v1/traces`。没有密钥时，启动时会跳过该条目。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `api_key` / `api_key_env` | W&B API 密钥。依次回退到 `OTEL_WEAVE_API_KEY`、`WANDB_API_KEY`。 |
| `entity` / `entity_env` | W&B 团队名或用户名。回退到 `WANDB_ENTITY` / `DEFAULT_WANDB_ENTITY`。 |
| `project` / `project_env` | W&B 项目名。回退到 `WANDB_PROJECT` / `DEFAULT_WANDB_PROJECT`。 |
| `base_url` | W&B 基础 URL。`https://trace.wandb.ai` 会变为 `/otel/v1/traces`；Dedicated Cloud（例如 `https://acme.wandb.io`）会变为 `/traces/otel/v1/traces`。依次回退到 `OTEL_WEAVE_BASE_URL`、`WANDB_BASE_URL`。 |
| `endpoint` | 可选，完整的 OTLP traces URL；覆盖 `base_url`。也可用 `OTEL_WEAVE_ENDPOINT` / `WANDB_OTLP_ENDPOINT`。 |
| `metrics` / `logs` / `traces` | 各信号的开关。trace 开启；指标和日志关闭，因为 W&B 文档中该端点仅用于 trace。 |
| `headers` | 额外请求头，合并到 `wandb-api-key` 之上。 |

路由属性也可以写在顶层：

```yaml
resource_attributes:
  wandb.entity: my-team
  wandb.project: hermes-agent

backends:
  - type: weave
    api_key_env: WANDB_API_KEY
```

如果两处都设置了 `wandb.entity` 或 `wandb.project`，值必须一致。值不一致或缺失时，管线会在启动时停止，并显示 `✗ pipeline init failed: …`。

## 单一后端（环境变量） {#single-backend-env-vars}

没有 `backends:` 列表时，如果设置了 `OTEL_WEAVE_API_KEY`（或 `OTEL_WEAVE_ENDPOINT` / `OTEL_WEAVE_BASE_URL`）以及两个路由值，插件会选用 Weave。只设置 `WANDB_API_KEY` 会填入密钥，但不会开启导出。

```bash
export OTEL_WEAVE_API_KEY="..."
export WANDB_ENTITY="my-team"
export WANDB_PROJECT="hermes-agent"
# optional:
# export OTEL_WEAVE_ENDPOINT="https://trace.wandb.ai/otel/v1/traces"
# export OTEL_WEAVE_BASE_URL="https://acme.wandb.io"
```

## 智能体 trace 的结构 {#agent-trace-shape}

除 OpenInference 属性外，插件还会发出 Weave 的 Agents UI 读取的 GenAI 属性：

- `invoke_agent hermes.session` 和 `hermes.turn`：`gen_ai.operation.name=invoke_agent`、`gen_ai.agent.name`、`gen_ai.conversation.id=<session_id>`。`hermes.turn` 还带有 `wandb.thread_id=<session_id>` 和 `wandb.is_turn=true`。
- `chat <model>` span：`gen_ai.operation.name=chat`，模型、提供商和用量属性，以及内容采集允许时的 `gen_ai.input.messages` / `gen_ai.output.messages`。
- `execute_tool <tool>` span：`gen_ai.operation.name=execute_tool`、`gen_ai.tool.name`、`gen_ai.tool.call.id`，以及内容采集允许时的工具参数和结果。
- 子智能体的会话 span：`gen_ai.operation.name=invoke_agent`、`gen_ai.agent.name=<role>`。

`content_capture: off` 会丢弃消息正文、工具参数和结果，保留结构性属性。

## 搭配本地后端 {#with-a-local-backend}

```yaml
resource_attributes:
  wandb.entity: my-team
  wandb.project: hermes-agent

backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
  - type: weave
    api_key_env: WANDB_API_KEY
```

每个后端有独立的批处理器，因此 W&B 的延迟不会拖慢 Phoenix 的导出。

## 限制 {#limitations}

- **默认仅 trace。** 除非手动开启，指标和日志保持关闭。
- **没有读取适配器。** 请使用 Weave UI，或读取 Phoenix 等本地后端或本地存储。
- **每个进程只有一个 Weave 项目。** `wandb.entity` 和 `wandb.project` 是共享 tracer provider 上的资源属性，因此所有 span 都发往同一个项目。

## 另请参阅 {#see-also}

- [Send OpenTelemetry Traces to Weave](https://docs.wandb.ai/weave/guides/tracking/otel)
- [Trace your agents](https://docs.wandb.ai/weave/guides/tracking/trace-agents)
- [多后端分发](/backends/multi-backend)
