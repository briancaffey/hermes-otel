---
sidebar_position: 17
title: "Laminar"
description: "将 Hermes 的 trace 和日志发送到自托管 Laminar 或 Laminar 云服务：带 span 类型，以及每次调用的 token 和费用。"
---

# Laminar

[Laminar](https://github.com/lmnr-ai/lmnr)（Apache-2.0）是一个面向智能体的可观测性平台，通过 HTTP 接收 OTLP。它为插件的 span 标注类型，根据 `gen_ai.usage.*` 填充 token 和费用列，并将插件的日志记录与 trace（链路追踪）存放在一起。可以自托管（"lite" compose：五个容器，常驻内存约 600 MB，或使用 Helm chart），也可以使用 Laminar 云服务（有免费套餐）。

| `type:` | `laminar` |
|---|---|
| 接受的信号 | trace、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/laminar/`：应用镜像未固定版本（上游只按提交打标签） |
| 最近一次在 2.0 上检查 | 尚未 |

:::tip 实测验证
使用 hermes-otel 1.x 于 2026-10-08 测得：一次真实的 `hermes` 轮次经 `type: laminar` 发送到随附的 compose 栈，产生 5 个 span 和 39 条日志记录，每个批次都是 `SUCCESS`；从 Laminar 的 ClickHouse 读回时，span 类型和 token 数均已填充。参见[实测行为](#verified-behavior)。
:::

## 快速开始 {#quick-start}

### 自托管 {#self-hosted}

```bash
docker compose -f docker-compose/laminar/docker-compose.yaml up -d
export LMNR_PROJECT_API_KEY=$(docker-compose/laminar/mint-api-key.sh)   # or Settings → API keys in the UI
```

```yaml
backends:
  - type: laminar
    endpoint: http://localhost:8100       # the app-server, not the UI on 5667
    api_key_env: LMNR_PROJECT_API_KEY
logs:
  capture: true
```

启动日志显示 `✓ Laminar at http://localhost:8100/v1/traces (traces + logs)`。打开 `http://localhost:5667`（任意邮箱均可；本地登录无需密码）→ 该项目 → Traces。

### Laminar 云服务 {#laminar-cloud}

```bash
export LMNR_PROJECT_API_KEY="..."
```

```yaml
backends:
  - type: laminar                         # endpoint defaults to https://api.lmnr.ai
    api_key_env: LMNR_PROJECT_API_KEY
logs:
  capture: true
```

## 配置参考 {#configuration-reference}

两个版本都必须提供密钥（密钥决定项目）。缺少密钥时，启动时会输出一条消息并跳过该条目，而不是持续收到 401。自托管的基础地址会被规范化为 `/v1/traces`，并据此推导出 `/v1/logs`。

| 字段 | 含义 |
|---|---|
| `endpoint` | app-server 基础地址：随附的栈为 `http://localhost:8100`（上游发布 8000）。默认 `https://api.lmnr.ai`。也可用 `OTEL_LAMINAR_ENDPOINT` / `LMNR_BASE_URL`。 |
| `api_key` / `api_key_env` | **必填。** 项目 API 密钥，以 `Authorization: Bearer` 发送。依次回退到 `OTEL_LAMINAR_API_KEY`、`LMNR_PROJECT_API_KEY`。 |
| `metrics` | 默认关闭：Laminar 的 `/v1/metrics` 返回 200，但不存储任何数据。只有在前面放置了能存储指标的 Collector 时才设为 `true`。 |
| `logs` | 默认开启。 |
| `headers` | 额外请求头，合并在最上层（你设置的 `Authorization` 优先）。 |

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_LAMINAR_API_KEY="..."              # enables Laminar; cloud by default
# export OTEL_LAMINAR_ENDPOINT=http://localhost:8100   # self-hosted app-server
export OTEL_PROJECT_NAME=hermes-otel-laminar
```

`LMNR_PROJECT_API_KEY` 和 `LMNR_BASE_URL` 只填入值，永远不会开启导出。只有 `OTEL_LAMINAR_ENDPOINT` 而没有密钥时会被跳过。

## 实测行为 {#verified-behavior}

在该栈的 ClickHouse 中检查数据：

```bash
docker exec hermes-otel-laminar-clickhouse clickhouse-client --user ch_user --password ch_passwd \
  -q "SELECT name, span_type, input_tokens, output_tokens FROM spans ORDER BY start_time DESC LIMIT 8; SELECT count() FROM logs"
```

使用 hermes-otel 1.x 于 2026-10-08 测得，一个轮次，span 名称为当时的命名（`llm.<model>`、`api.<model>`）：

| | 观察结果 |
|---|---|
| 插件 | `export Laminar: 3 span(s) -> SUCCESS`，两个单 span 批次，九个日志批次（39 条记录），全部 `SUCCESS`；未创建指标 reader |
| Span | 5 个：根 span（`hermes-agent`）；`llm.<model>` 和两个 `api.<model>`，类型为 LLM，`input_tokens` 为 14 281 / 14 413，`output_tokens` 为 93 / 43；`terminal`，类型为 TOOL |
| 日志 | `logs` 表中 39 条记录，带 `trace_id` 和 `span_id` |
| 费用 | 0：该模型（`nvidia/nemotron-3-nano-omni`）不在 Laminar 的价格表中 |

## 注意事项 {#caveats}

- **指标会被接收然后丢弃。** 保持默认设置。如需 token、工具和费用指标，请添加第二个后端（[多后端](/backends/multi-backend)）。
- **随附的栈额外加入了一个 Quickwit 初始化任务**，上游镜像没有这个任务。缺少它时，span 全文搜索永远不会建立索引。trace 视图读取 ClickHouse，不受影响。
- **摄取走 app-server 端口**（随附的栈为 8100，上游为 8000），而不是前端（5667）。
- 应用容器镜像只有 `latest` 和按提交的标签，因此该栈无法固定到某个发布版本。
- 没有读取适配器：请使用 Laminar 的 UI，或使用本地存储。

## 故障排查 {#troubleshooting}

- **`laminar requires api_key`**：没有解析到密钥。设置 `api_key_env` 或 `LMNR_PROJECT_API_KEY`（辅助脚本会为随附的栈打印一个密钥）。
- **`401`**：密钥属于另一个项目或部署。在目标项目的 Settings → API keys 下生成一个。
- **span 已到达，但搜索不到任何内容**：缺少 Quickwit 索引（参见注意事项）。检查 `docker compose … logs quickwit-init`。
