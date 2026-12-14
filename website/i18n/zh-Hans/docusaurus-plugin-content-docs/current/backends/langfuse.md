---
sidebar_position: 5
title: "Langfuse"
description: "把 Hermes 的 trace 发送到 Langfuse Cloud 或自托管的 Langfuse；插件用你的公钥和私钥构造 Basic 认证。"
---

# Langfuse

[Langfuse](https://langfuse.com) 是开源的 LLM 工程平台，提供 trace（链路追踪）UI、会话分组和费用归因。可以使用 Langfuse Cloud（有免费层和付费层），也可以自托管。

| `type:` | `langfuse` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | trace |
| Compose 栈 | `docker-compose/langfuse/`：Langfuse 3.227.1（v4 用 `LANGFUSE_VERSION=4`） |
| 最近一次在 2.0 上检查 | 2026-12-14（v3；v4 尚未） |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），仓库自带的 compose 栈。在两个模型上跑了四个轮次，其中一个有三次工具调用。**Langfuse 3.227.1。** 读回：trace：2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致。Langfuse 保留的是 observation 类型，而不是 span 类型。仪表盘适配器：在修复根 span 之后（会话根 span 现在带有其轮次的模型、提供商和提示词）重新检查，全部通过（28 项通过，11 项跳过）。span 类型没有保留：Langfuse 不存储 OTLP 类型。
:::

## 云服务 {#cloud}

在 [cloud.langfuse.com](https://cloud.langfuse.com) 创建项目，从 Settings → API Keys 复制公钥和私钥。

```bash
export OTEL_LANGFUSE_PUBLIC_API_KEY="pk-lf-..."
export OTEL_LANGFUSE_SECRET_API_KEY="sk-lf-..."
# Optional; default EU cloud. US: https://us.cloud.langfuse.com
export OTEL_LANGFUSE_ENDPOINT="https://cloud.langfuse.com"
```

端点可以是根地址、`…/api/public/otel` 或完整的 `…/api/public/otel/v1/traces`；插件会补全。插件用这两个密钥构造 `Authorization: Basic ...` 头。

Langfuse 自己的变量（`LANGFUSE_PUBLIC_KEY`、`LANGFUSE_SECRET_KEY`、`LANGFUSE_BASE_URL`）也能提供凭据。但仅有它们不会开启导出：在环境变量模式下需再加一个 `OTEL_LANGFUSE_*` 变量，或者使用 `backends:` 条目。

## 自托管 {#self-hosted}

该栈包含 Langfuse、Postgres、Redis、ClickHouse 和 MinIO：

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/langfuse/docker-compose.yaml up -d   # ClickHouse needs ~60 s
export OTEL_LANGFUSE_PUBLIC_API_KEY="lf_pk_hermes_dev"
export OTEL_LANGFUSE_SECRET_API_KEY="lf_sk_hermes_dev"
export OTEL_LANGFUSE_ENDPOINT="http://localhost:3000"
```

密钥已预置。UI 位于 http://localhost:3000 。

对于 **Langfuse v4**，用 `LANGFUSE_VERSION=4` 启动同一个文件（切换大版本时先 `down -v`）。导出方式不变。v4 默认的 `events_only` 模式移除了 `/api/public/traces`、`/api/public/observations` 和 `/api/public/sessions`；读取适配器会检测到这一点，并通过 v2 API 读取 v4（见 [下文](#dashboard)）。`query_api: v3` 或 `v4` 可以固定使用哪一个。

## 配置文件 {#config-file}

```yaml
# ~/.hermes/hermes_otel.yaml
backends:
  - type: langfuse
    public_key_env: LANGFUSE_PUBLIC_KEY
    secret_key_env: LANGFUSE_SECRET_KEY
    base_url: https://cloud.langfuse.com
    # endpoint: https://cloud.langfuse.com/api/public/otel/v1/traces
```

内联的 `public_key:` / `secret_key:` 也可以用；推荐使用 `*_env` 键。

## 你会看到什么 {#what-youll-see}

Langfuse 把 trace 按会话分组。`invoke_agent hermes.session` 是顶层 trace；`hermes.turn`、逻辑调用、`chat` 和 `execute_tool` span 是其中的 observation。Langfuse 读取 `gen_ai.*`，插件会把它与 OpenInference 属性一起发送（[属性约定](/architecture/attributes)）。

- 用户消息是 `hermes.turn` 和会话 span 上的 `input.value` / `gen_ai.input.messages`；每个 `chat` span 带有完整请求（默认 `content_capture: full`）。
- 回复是 `output.value` / `gen_ai.output.messages`。
- token 是 `chat` span 上的 `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens`。

Langfuse 不接收 OTLP 指标或日志，因此该类型只发送 trace。如需指标，[扇出](/backends/multi-backend) 到第二个后端。

## 读回数据 {#dashboard}

- 根是插件的 `invoke_agent hermes.session` observation。只有当 Langfuse 中不存在唯一一个无父级的 observation 时，读取器才会根据 trace 记录构造一个顶层节点，并标记 `synthetic: true` 和 `synthetic.reason`。
- **v3：** OTLP observation 把它的 span 属性保存在 `metadata.attributes` 下。读取器把这些属性提升到每个 span 上，因此模型和 token 汇总与其他后端一样来自根 span。Langfuse 派生的 `model`、`usage`、`input`、`output` 只作为 SDK 写入的 observation 的后备。对于 OTLP observation 会跳过它的 `usage`，因为 Langfuse 在非 GENERATION 类型上会用零填充该字段。
- **v4**（`events_only`）：trace 列表是 `/api/public/v2/observations` 中的 AGENT 根 observation，每个轮次一个。会话 id、`ERROR` 级别和 `k=v` 参数在服务端过滤；名称前缀和最短耗时在返回的行上过滤。token 总数、费用、observation 数量和模型来自每页一次的 `/api/public/v2/metrics` 查询。v4 API 不提供输入、输出或单个 observation 的用量，因此没有预览和单个 span 的 token，总数位于根上。Langfuse Cloud 已于 2026-11-16 停用 v3 端点，所以云端项目以这种方式读取。
- 每个 span 读回时都是 `INTERNAL`：Langfuse 不存储 OTLP span 类型。

## 故障排查 {#troubleshooting}

**401。** 两个密钥都需要。`LANGFUSE_BASE_URL` / `base_url` 填站点根地址。

**什么都没收到，也没有报错。** 设置 `HERMES_OTEL_DEBUG=true`。`$HERMES_HOME/plugins/hermes_otel/debug.log` 中每个批次一行：`export Langfuse: N span(s) -> SUCCESS` 或 `-> FAILURE`；`opentelemetry` logger 会记录失败背后的 HTTP 状态。

**没有消息内容。** `content_capture: off`（或较旧的 `capture_previews: false`）会屏蔽内容。默认情况下 `input.value` 是最新的用户消息；如需完整历史，开启 [对话采集](/configuration/conversation-capture)。

**自托管栈拒绝连接。** ClickHouse 需要约 60 秒。稍等后重试。
