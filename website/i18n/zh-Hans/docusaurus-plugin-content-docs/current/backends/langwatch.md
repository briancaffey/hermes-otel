---
sidebar_position: 18
title: "LangWatch"
description: "通过 /api/otel 将 Hermes 的 trace、指标和日志发送到自托管 LangWatch 或 LangWatch 云服务：每个会话一个 thread，支持评估工作流。"
---

# LangWatch

[LangWatch](https://github.com/langwatch/langwatch)（Apache-2.0）是一个 LLM 可观测性与评估平台。它的 OTLP 路由在同一个 `/api/otel` 前缀下接收 trace（链路追踪）、指标和日志。每个 Hermes 会话对应一个 thread；每个 trace 显示输入、输出、token 总量和耗时。可以自托管（五个容器，常驻内存约 1.9 GB，或使用 Helm chart），也可以使用 LangWatch 云服务（有免费套餐）。

| `type:` | `langwatch` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/langwatch/`：LangWatch 3.35.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 尝试，未读回任何数据（3.35.0 上密钥脚本失效） |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用随附的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**LangWatch 3.35.0。** 读回结果：无。栈已启动（health 返回 204），但 `mint-api-key.py` 在 3.35.0 上不再能执行完毕，也无法再从 Postgres 读取项目密钥，因此没有发送任何轮次（参见 Quirks）。
:::

## 快速开始 {#quick-start}

### 自托管 {#self-hosted}

```bash
docker compose -f docker-compose/langwatch/docker-compose.yaml up -d      # ≈ 5 min until /api/health answers 204
uv run --with playwright python -m playwright install chromium            # once
export LANGWATCH_API_KEY=$(uv run --with playwright python docker-compose/langwatch/mint-api-key.py)
```

该辅助脚本会注册一个本地用户，完成引导向导（组织 → 起点 → 第一个项目），并打印该项目的 `sk-lw-…` 密钥。UI 中可在 Settings → API keys 下看到该密钥。在 3.35.0 上该脚本无法执行完毕（见上方提示）；手动方式未在 3.35.0 上重新检查。

```yaml
backends:
  - type: langwatch
    endpoint: http://localhost:5560
    api_key_env: LANGWATCH_API_KEY
logs:
  capture: true
```

启动日志显示 `✓ LangWatch at http://localhost:5560/api/otel/v1/traces`。打开 `http://localhost:5560` → 该项目 → Traces。

### LangWatch 云服务 {#langwatch-cloud}

```bash
export LANGWATCH_API_KEY="sk-lw-..."
```

```yaml
backends:
  - type: langwatch                       # endpoint defaults to https://app.langwatch.ai
    api_key_env: LANGWATCH_API_KEY
logs:
  capture: true
```

## 配置参考 {#configuration-reference}

插件会根据基础地址（`http://localhost:5560`、`/api/otel` 前缀或某个信号的完整 URL）补全 URL，并推导出 `/api/otel/v1/metrics` 和 `/api/otel/v1/logs`。密钥为必填。

| 字段 | 含义 |
|---|---|
| `endpoint` | 基础 URL（`http://localhost:5560`）、`/api/otel` 前缀或完整的 traces URL。默认 `https://app.langwatch.ai`。也可用 `OTEL_LANGWATCH_ENDPOINT` / `LANGWATCH_ENDPOINT`。 |
| `api_key` / `api_key_env` | **必填。** 项目 API 密钥（`sk-lw-…`），以 `Authorization: Bearer` 发送。依次回退到 `OTEL_LANGWATCH_API_KEY`、`LANGWATCH_API_KEY`。 |
| `project` / `project_env` | 可选项目 id，以 `X-Project-Id` 发送；只有服务密钥需要。回退到 `LANGWATCH_PROJECT_ID`。 |
| `metrics` / `logs` / `traces` | 默认全部开启。 |
| `headers` | 额外请求头，合并在最上层（你设置的 `Authorization` 优先；如有需要，可在此添加旧式的 `X-Auth-Token`）。 |

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_LANGWATCH_API_KEY="sk-lw-..."          # enables LangWatch; cloud by default
# export OTEL_LANGWATCH_ENDPOINT=http://localhost:5560
export OTEL_PROJECT_NAME=hermes-otel-langwatch
```

SDK 的 `LANGWATCH_API_KEY`、`LANGWATCH_ENDPOINT` 和 `LANGWATCH_PROJECT_ID` 只填入值，永远不会开启导出。只有端点而没有密钥时会被跳过。

## 实测行为 {#verified-behavior}

检查数据：

```bash
NOW=$(date +%s000); AUTH="X-Auth-Token: $LANGWATCH_API_KEY"
curl -s -H "$AUTH" -X POST http://localhost:5560/api/traces/search -H 'content-type: application/json' \
  -d "{\"pageSize\":3,\"startDate\":$((NOW-3600000)),\"endDate\":$NOW}"
docker exec hermes-otel-langwatch-clickhouse clickhouse-client --password langwatch -d langwatch \
  -q "select table, sum(rows) from system.parts where database='langwatch' and active group by table"
```

使用 hermes-otel 1.x 测得（一个轮次，未记录日期）：

| | 观察结果 |
|---|---|
| 插件 | `✓ LangWatch at http://localhost:5560/api/otel/v1/traces`；3 个 span 批次和 8 个日志批次 `SUCCESS`；该后端开启了指标 |
| ClickHouse | `stored_spans` 5，`log_records` 39，`metric_data_points` 73，`trace_summaries` 4 |
| Search API | 一个 trace，`metadata.thread_id` = Hermes 会话 id，`metrics.total_time_ms` 10 798，`completion_tokens` 262 |

## 注意事项 {#caveats}

- **根 span 的 token 汇总不会发送给 LangWatch。** LangWatch 会对所有 span 的 `gen_ai.usage.*` 求和，因此会话 span 和 `hermes.turn` 上的轮次汇总会使 trace 的 prompt token 翻倍。`langwatch` 类型默认 `root_usage: false`：该条目的导出器发送这些 span 时不带 `gen_ai.usage.*` / `llm.token_count.*`（`hermes.cost.*` 及其他属性保留）。这样 trace 总量就等于 `chat` span 之和。同一配置中的其他后端仍会收到汇总。设置 `root_usage: true` 可强制发送。
- **首次启动慢。** ClickHouse 迁移约需五分钟，之后 `/api/health` 才返回 204。期间 `docker compose ps` 一直显示应用为 `Up`。
- **资源占用大。** 常驻内存约 1.9 GB，应用镜像 2.8 GB；上游建议完整栈使用 4 CPU / 8 GB。随附的栈未包含 NLP 和评估器服务，因此本地无法使用评估和主题聚类。
- 没有读取适配器：请使用 LangWatch 的 UI，或使用本地存储。

## 故障排查 {#troubleshooting}

- **`langwatch requires api_key`**：没有解析到密钥。运行辅助脚本，或从 Settings → API keys 复制密钥。
- **`401`**：密钥属于另一个项目，或者是未设置 `project` 的服务密钥。
- **`up -d` 后几分钟内 UI 中没有任何数据**：迁移仍在运行。等待 `curl -i localhost:5560/api/health` 返回 204。
