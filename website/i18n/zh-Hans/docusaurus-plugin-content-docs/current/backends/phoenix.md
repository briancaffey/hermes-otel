---
sidebar_position: 2
title: "Phoenix"
description: "在 Docker 中本地运行 Phoenix，或发送到 Arize AX 云服务：基于 OpenInference 的 LLM trace UI。"
---

# Phoenix

[Arize Phoenix](https://github.com/Arize-ai/phoenix) 是基于 [OpenInference](https://arize.com/docs/phoenix/reference/openinference) span 约定的开源 LLM trace（链路追踪）UI。它可以作为单个容器运行，几秒内启动；也可以使用托管的 Arize AX。

| `type:` | `phoenix` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | trace |
| Compose 栈 | `docker-compose/phoenix/`：Phoenix 23.0.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），仓库自带的 compose 栈。在两个模型上跑了四个轮次，其中一个有三次工具调用。**Phoenix 23.0.0。** 读回：trace：2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致。Phoenix 保留的是 OpenInference 的 span 类型，而不是 OTel 的。仪表盘适配器：在修复根 span 之后（会话根 span 现在带有其轮次的模型、提供商和提示词）重新检查，全部通过（32 项通过，7 项跳过）。
:::

## 本地（Docker） {#local-docker}

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/phoenix/docker-compose.yaml up -d
export OTEL_PHOENIX_ENDPOINT="http://localhost:6006/v1/traces"
export OTEL_PROJECT_NAME="hermes-agent"
```

打开 http://localhost:6006 。trace 会出现在 `hermes-agent` 项目中。

## Arize AX 云服务 {#arize-ax-cloud}

摄取密钥放在后端条目的请求头中：

```yaml
# ~/.hermes/hermes_otel.yaml
backends:
  - type: phoenix
    endpoint: https://app.phoenix.arize.com/v1/traces
    headers:
      api_key: ${PHOENIX_API_KEY}
```

## 你会看到什么 {#what-youll-see}

Phoenix 读取插件在每个 span 上写入的 OpenInference 属性（`llm.token_count.*`、`input.value`、`output.value`），这些属性与 `gen_ai.*` 并列。参见 [属性约定](/architecture/attributes)。

- **`invoke_agent hermes.session`** 是顶层 trace。其下的 **`hermes.turn`** 带有轮次摘要（工具数量、技能、最终状态）。
- **`hermes.turn`** 和会话 span 把用户消息显示为 Input，把回复显示为 Output（开启 [对话采集](/configuration/conversation-capture) 时为格式化的 JSON）。
- **`chat <model>`** 带有 `llm.token_count.prompt`、`llm.token_count.completion`、`llm.token_count.total`、`finish_reason` 和 HTTP 耗时。
- **`execute_tool <tool>`** 显示参数（Input）和结果（Output）。错误为 `StatusCode.ERROR`，因此 Phoenix 的错误过滤器可以正常使用。

## 指标和日志 {#metrics-and-logs}

Phoenix 对 `/v1/metrics` 和 `/v1/logs` 返回 `405`。插件不会为 `phoenix` 条目创建指标或日志导出器；启动横幅显示 `✓ Phoenix at … (traces only)`。Phoenix 会根据 span 计算 token 总数和费用。如需插件的指标，可 [扇出](/backends/multi-backend) 到 [SigNoz](/backends/signoz)、[LGTM](/backends/lgtm) 或 [OpenObserve](/backends/openobserve)。如果前面有一个接收指标的 Collector，设置 `metrics: true`。

## 读回数据 {#dashboard}

读取适配器显示条目上 `project_name` 指定的项目，否则显示导出器标记的项目（`HERMES_OTEL_PROJECT_NAME`、顶层键，然后是 `OTEL_PROJECT_NAME`）。项目不存在时报错（`Phoenix project '…' not found; available: …`），绝不会显示其他项目的 trace。如果没有配置项目，它会显示第一个有 trace 的项目，并在状态中注明（`project_resolved`、`project_fallback: true`）。新旧版本的 Phoenix 都能使用：适配器对每个 URL 检查一次 GraphQL schema。

## 故障排查 {#troubleshooting}

**没有 trace。**

- 端点必须以 `/v1/traces` 结尾。
- `curl -I http://localhost:6006` 应返回 `200`。
- 设置 `HERMES_OTEL_DEBUG=true`，运行一个轮次，在 `~/.hermes/plugins/hermes_otel/debug.log` 中查找 `export Phoenix: … -> SUCCESS|FAILURE`；失败时还会有 `[sdk] … Failed to export span batch code: <status>`。

**没有输入/输出预览。** `content_capture: off`（`HERMES_OTEL_CONTENT_CAPTURE=off`）或较旧的 `capture_previews: false` 会屏蔽内容。删除该设置并重启 Hermes。

**token 显示为零。** 计数在 `chat` span 上（汇总在 `hermes.turn` 和会话 span 上），不在 `hermes.logical_llm_call` 上。打开逻辑调用下的 `chat` span。
