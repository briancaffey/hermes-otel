---
sidebar_position: 16
title: "Comet Opik"
description: "将 Hermes 的 trace 发送到自托管 Opik 或 Comet 云服务：每个会话一个 thread，带 span 类型，以及每次调用的模型、用量和费用。"
---

# Comet Opik

[Opik](https://github.com/comet-ml/opik)（Apache-2.0）是 Comet 的 LLM 评估与链路追踪平台。它把插件发出的两种约定（`gen_ai.*` 和 OpenInference `llm.*`）映射到自己的模型上：每个 Hermes 会话对应一个 thread，每个 span 有一个类型（`llm`、`tool`、`general`），每次调用记录模型、提供商、用量和估算费用。可以自托管（七个容器，常驻内存约 2.1 GB，或使用 Helm chart），也可以使用 Comet 云服务（有免费套餐）。

| `type:` | `opik` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/opik/`：Opik 2.4.18 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用随附的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**Opik 2.4.18。** 读回结果：28 个 span，类型分别为 `general`（会话、轮次）、`llm`（logical、chat）和 `tool`；2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下）、状态和 chat span 的 token 与插件本地记录一致；每个 trace（链路追踪）的用量等于其 chat span 之和。
:::

## 快速开始 {#quick-start}

### 自托管 {#self-hosted}

```bash
docker compose -f docker-compose/opik/docker-compose.yaml up -d    # first start ≈ 1 min (migrations)
```

```yaml
backends:
  - type: opik
    endpoint: http://localhost:5173
    project: hermes-agent          # optional; Opik's "Default Project" otherwise
```

启动日志显示 `✓ Comet Opik at http://localhost:5173/api/v1/private/otel/v1/traces (traces only)`。打开 `http://localhost:5173`（无需登录）→ Projects → hermes-agent → Traces。

### Comet 云服务 {#comet-cloud}

```bash
export OPIK_API_KEY="..."          # Comet API key
export OPIK_WORKSPACE="my-team"
```

```yaml
backends:
  - type: opik                      # endpoint defaults to https://www.comet.com/opik
    api_key_env: OPIK_API_KEY
    workspace: my-team
    project: hermes-agent
```

## 配置参考 {#configuration-reference}

traces URL 是厂商专用路径（`/api/v1/private/otel/v1/traces`）；插件会根据基础地址补全。密钥放在**不带前缀**的 `Authorization` 请求头中，而不是 `Bearer`。没有值的请求头会被省略，这正是自托管栈所需要的。

| 字段 | 含义 |
|---|---|
| `endpoint` | Opik 基础 URL（`http://localhost:5173`）、SDK 使用的 `…/api` 形式，或完整的 traces URL。默认 `https://www.comet.com/opik`。也可用 `OTEL_OPIK_ENDPOINT` / `OPIK_URL_OVERRIDE`。 |
| `api_key` / `api_key_env` | Comet API 密钥，以不带前缀的 `Authorization` 发送。仅用于云服务。依次回退到 `OTEL_OPIK_API_KEY`、`OPIK_API_KEY`。 |
| `workspace` | Comet 工作区，以 `Comet-Workspace` 发送。仅用于云服务。回退到 `OPIK_WORKSPACE`。 |
| `project` / `project_env` | Opik 项目，以 `projectName` 发送。回退到 `OPIK_PROJECT_NAME`；未设置时为 "Default Project"。 |
| `metrics` / `logs` | 默认关闭：OTLP 前缀下只有 `/traces`。 |
| `headers` | 额外请求头，合并在最上层（你设置的 `Authorization` 优先）。 |

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_OPIK_API_KEY="..."     # cloud: enables Opik, default host
export OPIK_WORKSPACE="my-team"
# or, self-hosted:
export OTEL_OPIK_ENDPOINT=http://localhost:5173
export OTEL_PROJECT_NAME=hermes-otel-opik
```

Opik SDK 的变量（`OPIK_API_KEY`、`OPIK_URL_OVERRIDE`、`OPIK_WORKSPACE`、`OPIK_PROJECT_NAME`）只填入值，永远不会开启导出。

## 检查数据 {#check-the-data}

```bash
curl -s 'http://localhost:5173/api/v1/private/traces?project_name=hermes-agent&size=5'
curl -s 'http://localhost:5173/api/v1/private/spans?project_name=hermes-agent&size=20'
```

每个 trace 的 `thread_id` 是 Hermes 会话 id。Opik 价格表中没有的模型，费用为 `null`（在 1.x 上见于 `nvidia/nemotron-3-nano-omni`）；OpenAI 和 Anthropic 模型会得到 `total_estimated_cost`。

## 注意事项 {#caveats}

- **根 span 的 token 汇总不会发送给 Opik。** Opik 会对所有 span 的用量求和，因此会话 span 和 `hermes.turn` 上的轮次汇总会使 trace 的 token 和费用翻倍。`opik` 类型默认 `root_usage: false`：该条目的导出器发送这两个 span 时不带 `gen_ai.usage.*` / `llm.token_count.*`（`hermes.cost.*` 及其他属性保留）。这样 Opik 的 trace 总量就等于 `chat` span 之和。同一配置中的其他后端仍会收到汇总。设置 `root_usage: true` 可强制发送。
- **仅 trace。** OTLP 前缀下的 `/metrics` 和 `/logs` 返回 404。如需 token、工具和费用指标，请添加第二个后端（[多后端](/backends/multi-backend)）。
- 随附的栈未包含 Opik 的 Python 评估器后端、护栏（guardrails）和演示数据。运行 Python 的在线评估规则需要上游的 `python-backend`。
- 没有读取适配器：请使用 Opik 的 UI 或 REST API，或使用本地存储。

## 故障排查 {#troubleshooting}

- **`401`**：使用云服务但没有密钥或工作区。请设置 `api_key_env` 和 `workspace`。
- **trace 写入了 "Default Project"**：设置 `project`（或 `OPIK_PROJECT_NAME`）。Opik 会在首次使用时创建项目。
- **每次导出都返回 `404`**：基础 URL 错误（请使用 Opik 基础地址或其 `/api` 形式，而不是前端的 `/projects` 页面），或者迁移仍在运行（约一分钟后，`docker compose … ps` 会显示 `hermes-otel-opik-backend` 为 healthy）。
