---
sidebar_position: 29
title: "MLflow"
description: "将 Hermes 的 trace 发送到 MLflow 3.6+ 实验：GenAI Traces 视图，token 和费用汇总。"
---

# MLflow

[MLflow](https://mlflow.org)（Apache-2.0）在其 tracking server（3.6 及更新版本）上摄取 OpenTelemetry trace（链路追踪）。trace 显示在实验的 GenAI **Traces** 视图中，带有请求和响应预览、MLflow 自己的 token 和费用汇总，并按 Hermes 会话 id 将会话分组。可以自托管（一个使用 SQLite 的容器就足够），使用 Helm chart，或使用 Databricks 托管的 MLflow。

| `type:` | `mlflow` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/mlflow/`：MLflow v3.18.1 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用随附的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**MLflow v3.18.1。** 读回结果：trace：2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下）、状态和 chat span 的 token 与插件本地记录一致；`chat` span 为 CLIENT；每个 trace 的 `mlflow.trace.tokenUsage` 等于其 chat span 之和。
:::

## 快速开始 {#quick-start}

启动随附的栈（宿主机端口 5001，因为 macOS 的 AirPlay 接收器占用了 5000）：

```bash
docker compose -f docker-compose/mlflow/docker-compose.yaml up -d
```

添加该后端：

```yaml
backends:
  - type: mlflow
    endpoint: http://localhost:5001
    # experiment_id: "0"        # default: the built-in Default experiment
```

启动日志显示 `✓ MLflow at http://localhost:5001/v1/traces (traces only)`。打开 `http://localhost:5001`，选择实验，然后打开其 **Traces** 标签页。

对于其他 tracking server，使用其基础 URL（`http://<host>:5000`）。如需使用特定实验，请在 UI 中创建该实验并设置 `experiment_id`。

## 配置参考 {#configuration-reference}

MLflow 会拒绝不带 `x-mlflow-experiment-id` 请求头的 OTLP 请求（400）；插件总会发送该请求头。端点会被规范化为 `/v1/traces`。

| 字段 | 含义 |
|---|---|
| `endpoint` | **必填。** tracking server 基础 URL（随附的栈为 `http://localhost:5001`）。也可用 `OTEL_MLFLOW_ENDPOINT`。 |
| `experiment_id` / `experiment_id_env` | 接收 trace 的实验，以 `x-mlflow-experiment-id` 发送。默认 `"0"`。依次回退到 `OTEL_MLFLOW_EXPERIMENT_ID`、`MLFLOW_EXPERIMENT_ID`。 |
| `workspace` | 可选，以 `X-MLFLOW-WORKSPACE` 发送。 |
| `api_key` / `api_key_env` | 可选 tracking token，以 `Authorization: Bearer` 发送。依次回退到 `OTEL_MLFLOW_API_KEY`、`MLFLOW_TRACKING_TOKEN`。 |
| `metrics` / `logs` | 默认关闭：这些路由返回 404。只有在 MLflow 前面放置了能接收它们的 Collector 时才设为 `true`。 |
| `headers` | 额外请求头，合并在最上层（你设置的 `x-mlflow-experiment-id` 优先）。 |

MLflow 需要 3.6 或更新版本，以及 **SQL backend store**（SQLite 也可以）。普通的文件存储会拒绝 OTLP。

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_MLFLOW_ENDPOINT=http://localhost:5001
# export MLFLOW_EXPERIMENT_ID=3            # optional, default 0
# export MLFLOW_TRACKING_TOKEN=...          # optional
export OTEL_PROJECT_NAME=hermes-otel-mlflow
```

只设置 `OTEL_MLFLOW_ENDPOINT` 就会开启导出。实验 id 和 token 永远不会开启导出。

## 检查数据 {#check-the-data}

```bash
curl -s -X POST http://localhost:5001/api/3.0/mlflow/traces/search -H 'content-type: application/json' \
  -d '{"locations":[{"type":"MLFLOW_EXPERIMENT","mlflow_experiment":{"experiment_id":"0"}}],"max_results":5}'
```

每个 trace 的 `mlflow.trace.session` = Hermes 会话 id，`mlflow.trace.tokenUsage` 根据 `gen_ai.usage.*` 属性计算。费用（`mlflow.trace.cost`）只对 MLflow 价格表中的模型填充（例如 OpenAI 和 Anthropic）；在 1.x 上，`nvidia/nemotron-3-nano-omni` 的费用为空。

## 注意事项 {#caveats}

- **仅 trace。** 如需 token、工具和费用指标，请添加第二个后端（[多后端](/backends/multi-backend)）。
- **实验必须存在。** 服务器会拒绝未知的 `experiment_id`。`0` 始终存在。
- **内存。** 默认的四个 uvicorn worker 空闲时约占 1.2 GB；镜像 1.3 GB。
- 没有读取适配器：请使用 MLflow 的 UI 或搜索 API，或使用本地存储。

## 故障排查 {#troubleshooting}

- **每次导出都返回 `400 Bad Request`**：实验 id 错误。请在 UI 中确认它存在。
- **`/v1/traces` 返回 `404`**：MLflow 版本低于 3.6，或服务器使用文件存储。请升级并使用 `--backend-store-uri sqlite:///…`（或 Postgres）。
- **`mlflow requires endpoint`**：没有 `endpoint:`，也没有 `OTEL_MLFLOW_ENDPOINT`。
