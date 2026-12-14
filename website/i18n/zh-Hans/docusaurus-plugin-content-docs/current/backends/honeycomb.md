---
sidebar_position: 11
title: "Honeycomb"
description: "通过 OTLP/HTTP 将 Hermes 的 trace、指标和日志发送到 Honeycomb 云服务。"
---

# Honeycomb

[Honeycomb](https://www.honeycomb.io/) 是一个云端可观测性平台（美国或欧盟区域），提供免费套餐。它直接接收 OTLP/HTTP，无需 Collector。

| `type:` | `honeycomb` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | 无（SaaS） |
| 最近一次在 2.0 上检查 | 尚未 |

:::tip 实测验证
使用 hermes-otel 1.x 在真实的 Honeycomb 免费套餐账号（美国区域，新式 "Environments" 密钥）上测试：一次真实的 `hermes` 轮次将 span 同时分发到 Honeycomb 和 Phoenix，OTLP 导出返回成功，Honeycomb 自动创建了数据集。参见[实测行为](#verified-behavior)。
:::

## 快速开始 {#quick-start}

将摄取密钥放入环境变量：

```bash
export HONEYCOMB_API_KEY="hcaik_..."
```

在 `hermes_otel.yaml` 中添加该后端：

```yaml
backends:
  - type: honeycomb
    region: us                 # us (default) or eu
    api_key_env: HONEYCOMB_API_KEY
```

插件会自动填写摄取端点、`x-honeycomb-team` 请求头和各信号的路径。启动日志显示 `✓ Honeycomb at https://api.honeycomb.io/v1/traces`。数据写入以 `service.name` 命名的数据集（参见[数据集](#datasets)）。

如果自行填写端点和请求头，[通用 OTLP](/backends/otlp) 类型同样可用。`type: honeycomb` 额外提供区域默认值和请求头，默认开启全部三种信号，并在启动时解析不到密钥时跳过该条目。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `region` | `us`（默认）→ `https://api.honeycomb.io/v1/traces`，`eu` → `https://api.eu1.honeycomb.io/v1/traces`。设置了 `endpoint` 或 `OTEL_HONEYCOMB_ENDPOINT` 时忽略。其他值视为错误，跳过该条目。 |
| `api_key` / `api_key_env` | **必填。** 摄取密钥，以 `x-honeycomb-team` 发送。依次回退到 `OTEL_HONEYCOMB_API_KEY`、`HONEYCOMB_API_KEY`。 |
| `dataset` | 可选，以 `x-honeycomb-dataset` 发送。只有 Classic 密钥会遵循它（参见[数据集](#datasets)）。 |
| `endpoint` | 可选，完整的 `/v1/traces` URL；覆盖 `region`。也可用 `OTEL_HONEYCOMB_ENDPOINT`。 |
| `metrics` / `logs` / `traces` | 各信号的开关，默认全部开启。 |
| `headers` | 额外请求头，合并到自动生成的请求头之上。 |

导出使用 OTLP/HTTP（`protocol: grpc` 只存在于 `type: otlp`）。指标和日志的 URL 是将 traces URL 替换为 `/v1/metrics` 和 `/v1/logs`。

## 单一后端（环境变量） {#single-backend-env-vars}

没有 `backends:` 列表时，如果设置了 `OTEL_HONEYCOMB_API_KEY`（使用美国端点），或设置了 `OTEL_HONEYCOMB_ENDPOINT` 且能解析到密钥，插件会选用 Honeycomb。只设置 `HONEYCOMB_API_KEY` 会填入密钥，但不会开启导出。

```bash
export OTEL_HONEYCOMB_API_KEY="hcaik_..."
# export OTEL_HONEYCOMB_ENDPOINT="https://api.eu1.honeycomb.io/v1/traces"   # EU
export OTEL_PROJECT_NAME=hermes-otel-honeycomb
```

## 数据集 {#datasets}

路由方式取决于密钥类型。

**新式 "Environments" 密钥**（大多数账号）：

- trace（链路追踪）写入以 `service.name` 资源属性命名的数据集，首次使用时创建。
- 指标写入该环境默认的 `Metrics` 数据集。
- 日志作为事件摄取。
- `x-honeycomb-dataset` 会被忽略，因此不要设置 `dataset`。通过 `service.name`（例如 `OTEL_PROJECT_NAME`）设置 trace 数据集名称。

**Classic 密钥**（旧式，32 个字符）：每种信号都需要 `x-honeycomb-dataset`。请设置 `dataset`。

三个导出器使用相同的请求头，因此 `dataset` 对所有信号生效。

## 实测行为 {#verified-behavior}

使用 hermes-otel 1.x（未记录日期）在美国区域免费套餐账号上以新式密钥测得，Honeycomb 与 Phoenix 并行：

- 启动：`✓ Honeycomb at https://api.honeycomb.io/v1/traces`；指标和日志只发往 Honeycomb（Phoenix 只接收 trace）。
- 导出：`SpanExportResult.SUCCESS`；整个轮次没有导出错误。
- 摄取：一个以 `service.name` 命名的 trace 数据集（约 16 列 GenAI / `llm.*` 属性），以及默认的 `Metrics` 数据集。配置中的 `dataset:` 对两者都没有影响。
- 未确认：列名和 span 内容。该密钥缺少 `columns` 和 `queries` 权限范围，因此无法通过 API 列出列或执行查询。

## 搭配本地后端 {#with-a-local-backend}

每个后端有独立的批处理器和线程，一个后端变慢不会阻塞其他后端。常见搭配：本地 Phoenix 用于读取 trace，Honeycomb 用于云端存储。

```yaml
query_backend: phoenix
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
  - type: honeycomb
    region: us
    api_key_env: HONEYCOMB_API_KEY

logs:
  capture: true
```

trace 发往两者。指标和日志只发往 Honeycomb。参见[多后端分发](/backends/multi-backend)。

## 限制 {#limitations}

- **仅导出。** 没有读取适配器。Honeycomb 的 [Query Data API](https://api-docs.honeycomb.io/api/query-data) 需要 Enterprise 套餐，是异步的，返回聚合结果而非原始 span，且只覆盖 7 天。请在 Honeycomb 自己的 UI 中查看数据，并将 `query_backend` 指向本地后端或使用本地存储。
- **新式密钥会忽略数据集请求头。** 参见[数据集](#datasets)。

## 故障排查 {#troubleshooting}

**启动时出现 `Unknown API key` / HTTP 401。** 密钥属于另一个区域。将 `region:` 设置为对应区域。

**指标没有写入我指定的数据集。** 使用新式密钥时，指标始终写入 `Metrics`。

**显示 `✓ Honeycomb at ...`，但 UI 中没有数据。** 检查环境（密钥按环境区分）以及以 `service.name` 命名的数据集。摄取可能延迟几秒。

## 另请参阅 {#see-also}

- [通用 OTLP](/backends/otlp)
- [多后端分发](/backends/multi-backend)
- [OTel 日志](/configuration/logs)
- [Send Data to Honeycomb with OpenTelemetry](https://docs.honeycomb.io/send-data/opentelemetry)（上游文档）
