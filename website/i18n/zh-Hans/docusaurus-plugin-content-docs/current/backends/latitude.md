---
sidebar_position: 19
title: "Latitude"
description: "将 Hermes 的 trace 发送到自托管的 Latitude 摄取服务或 Latitude 云服务（OpenTelemetry GenAI 语义约定）。"
---

# Latitude

[Latitude](https://github.com/latitude-dev/latitude-llm)（MIT）是一个基于 OpenTelemetry GenAI 语义约定构建的提示词工程与智能体可观测性平台。它的摄取服务接收 OTLP trace（链路追踪），需要 Bearer 密钥和必填的项目请求头。每个 span 存储时会带上从插件 `gen_ai.*` 属性中提取的操作、提供商、模型、token、费用和工具字段。可以自托管（十二个容器加 Mailpit，镜像约 18 GB，或使用仓库内的 Helm chart），也可以使用 Latitude 云服务（有免费套餐）。

| `type:` | `latitude` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/latitude/`：Latitude 0.3.126（`latitude.env`） |
| 最近一次在 2.0 上检查 | 尚未 |

:::tip 实测验证
使用 hermes-otel 1.x 于 2026-10-09 测得：一次真实的 `hermes` 轮次经 `type: latitude` 发送到随附的 compose 栈，两个 span 批次均为 `SUCCESS`；随后 Latitude 的 ClickHouse 中，请求头所指定的项目下有 5 个 span、1 个 trace 和 1 个会话。参见[实测行为](#verified-behavior)。
:::

## 快速开始 {#quick-start}

### 自托管 {#self-hosted}

```bash
docker compose -f docker-compose/latitude/docker-compose.yaml up -d    # pulls ≈ 18 GB; first start ≈ 2 min
```

1. 打开 `http://localhost:3000`，输入任意邮箱。
2. 在 `http://localhost:8025` 的 Mailpit 中打开魔法链接。
3. 资料填写步骤会创建一个组织和第一个项目。项目的 slug 在 URL 中，例如 `hermes-otel-s-project`。
4. 从 Settings → Organization → Keys 复制 API 密钥（点击被遮盖的密钥）。

```yaml
backends:
  - type: latitude
    endpoint: http://localhost:3002           # the ingest service, not the UI on 3000
    api_key_env: LATITUDE_API_KEY
    project: hermes-otel-s-project            # the project slug
```

启动日志显示 `✓ Latitude at http://localhost:3002/v1/traces (traces only)`。

### Latitude 云服务 {#latitude-cloud}

```bash
export LATITUDE_API_KEY="..."
export LATITUDE_PROJECT="my-project"
```

```yaml
backends:
  - type: latitude                            # endpoint defaults to https://ingest.latitude.so
    api_key_env: LATITUDE_API_KEY
    project_env: LATITUDE_PROJECT
```

## 配置参考 {#configuration-reference}

Latitude 会拒绝未指明项目的 span。缺少密钥或项目时，会输出一条消息并跳过该条目。自托管的基础地址会被规范化为 `/v1/traces`。

| 字段 | 含义 |
|---|---|
| `endpoint` | 摄取服务基础地址：随附的栈为 `http://localhost:3002`。默认 `https://ingest.latitude.so`。也可用 `OTEL_LATITUDE_ENDPOINT` / `LATITUDE_INGEST_URL`。 |
| `api_key` / `api_key_env` | **必填。** API 密钥，以 `Authorization: Bearer` 发送。依次回退到 `OTEL_LATITUDE_API_KEY`、`LATITUDE_API_KEY`。 |
| `project` / `project_env` | **必填。** 项目 slug，以 `X-Latitude-Project` 发送。回退到 `LATITUDE_PROJECT`。 |
| `metrics` / `logs` | 默认关闭：摄取服务只有 `/v1/traces` 和健康检查路由。 |
| `headers` | 额外请求头，合并在最上层（你设置的 `X-Latitude-Project` 优先）。 |

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_LATITUDE_API_KEY="..."           # enables Latitude together with the project
export LATITUDE_PROJECT="my-project"
# export OTEL_LATITUDE_ENDPOINT=http://localhost:3002
export OTEL_PROJECT_NAME=hermes-otel-latitude
```

`LATITUDE_API_KEY`、`LATITUDE_PROJECT` 和 `LATITUDE_INGEST_URL` 只填入值，永远不会开启导出。只有密钥而没有项目时会被跳过。

## 实测行为 {#verified-behavior}

在该栈的 ClickHouse 中检查数据：

```bash
docker exec latitude-clickhouse-1 clickhouse-client -q \
  "SELECT table, sum(rows) FROM system.parts WHERE active AND database = 'latitude' GROUP BY table"
```

使用 hermes-otel 1.x 于 2026-10-09 测得，一个轮次：

| | 观察结果 |
|---|---|
| 插件 | `✓ Latitude at http://localhost:3002/v1/traces (traces only)`；`export Latitude: 4 span(s) -> SUCCESS`、`1 span(s) -> SUCCESS`；没有指标 reader |
| ClickHouse | `latitude.spans` 5，`latitude.traces` 1，`latitude.sessions` 1 |

`spans` 表有 `operation`、`provider`、`model`、`tokens_input` / `tokens_output` / `tokens_total`、`cost_*`、`tool_name` / `tool_input` / `tool_output`、`input_messages` / `output_messages` 等列，均从 `gen_ai.*` 填充。未检查每个 span 的具体值。

## 注意事项 {#caveats}

- **仅 trace。** 如需 token、工具和费用指标，请添加第二个后端（[多后端](/backends/multi-backend)）。日志保留在本地存储中。
- **仓库中最重的栈。** 镜像约 18 GB，十二个容器。`latitude.env` 保留了上游的示例密钥：对外暴露前请重新生成 `LAT_MASTER_ENCRYPTION_KEY` 和 `LAT_BETTER_AUTH_SECRET`。端口 3000–3002 沿用上游设置；3000 与 Langfuse 和 Grafana 冲突。
- **Latitude 自带一个 Hermes 插件**（`latitude-telemetry-hermes`）。同时运行两者会使每个轮次被追踪两次。
- **API 密钥在存储时加密**，因此无法从 Postgres 读取。请从 Keys 页面复制。
- 没有读取适配器：请使用 Latitude 的 UI，或使用本地存储。

## 故障排查 {#troubleshooting}

- **`latitude requires project`**：将 `project` 设置为项目 URL 中的 slug（`/projects/<slug>/…`）。
- **`401`**：密钥错误，或者用某个组织的密钥访问了另一个组织的项目。
- **摄取日志中出现带 "project" 的 `4xx`**：该 slug 不存在于密钥所属的组织中。
