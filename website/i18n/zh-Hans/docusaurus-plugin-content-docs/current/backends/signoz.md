---
sidebar_position: 7
title: "SigNoz"
description: "把 Hermes 的 trace、指标和日志发送到 SigNoz，自托管或云服务均可。"
---

# SigNoz

[SigNoz](https://signoz.io) 是一个开源可观测性平台，在同一个 UI 中提供 trace（链路追踪）、指标和日志。可以自托管，也可以使用 SigNoz Cloud（有免费套餐和付费套餐）。

| `type:` | `signoz` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | trace、指标、日志 |
| Compose 栈 | `docker-compose/signoz/`：SigNoz v0.154.0、collector v0.166.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 Compose 栈。两个模型共四个轮次，其中一个轮次有三次工具调用。**SigNoz v0.154.0，搭配 signoz-otel-collector v0.166.0 和 ClickHouse 25.12.11.4。** 读回结果：trace：2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；span kind 得以保留；日志：每个轮次的行数一致。指标总量读数偏低（8 次模型调用只读到 5 次，token 约为三分之二）：适配器把 delta 导出当作累计值读取；已于当天修复（见[特殊行为](/backends/quirks)）。仪表盘适配器：42 项检查中 41 项通过（根 span 上的模型和自由文本、过滤、分页、日志）；唯一失败的是指标总量。
:::

## 自托管 {#self-hosted}

自带的 Compose 文件把 OTLP/HTTP 从 4318 移到 **4328**（以便与其他 Collector 同时运行），把 UI 从 8080 移到 **3301**：

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/signoz/docker-compose.yaml up -d
export OTEL_SIGNOZ_ENDPOINT="http://localhost:4328/v1/traces"
```

打开 http://localhost:3301 ，注册第一个管理员用户。在此之前 SigNoz 不接受任何数据（参见[故障排查](#troubleshooting)）。

## SigNoz Cloud {#signoz-cloud}

```bash
export OTEL_SIGNOZ_ENDPOINT="https://ingest.us.signoz.cloud:443/v1/traces"   # 欧盟、印度分别用 eu / in
export OTEL_SIGNOZ_INGESTION_KEY="sz-..."
```

该密钥会作为 `signoz-ingestion-key` header 随 trace、指标和日志一起发送。指标以 delta 形式发送（该类型的预设）。

在 `hermes_otel.yaml` 中：

```yaml
backends:
  - type: signoz
    endpoint: http://localhost:4328/v1/traces
    ingestion_key_env: OTEL_SIGNOZ_INGESTION_KEY   # 仅云服务需要
```

## 你会看到什么 {#what-youll-see}

span 以标准 OTel trace 的形式出现，带有完整的属性集。SigNoz 的 LLM 视图读取 `gen_ai.*` 属性；插件会把它们与 OpenInference 的 `llm.*` 一起发送。指标包括 `hermes.token.usage`、`hermes.model.usage`、`gen_ai.execute_tool.duration` 和 `gen_ai.client.operation.duration`；参见[指标参考](/reference/metrics)。

## 读回 {#dashboard}

查询 API 位于 UI 端口上，即使摄入不需要密钥，查询也需要：

```yaml
  - type: signoz
    endpoint: http://localhost:4328/v1/traces
    query_port: 3301                 # 在 HTTPS ingress 之后为 443
    api_key_env: SIGNOZ_API_KEY      # PAT 或会话 JWT；以 SIGNOZ-API-KEY 和 Bearer 两种方式发送
```

- 指标使用查询构建器（`/api/v4/query_range`）。计数器显示每个桶的增量，无论 delta 还是 cumulative；仪表（gauge）显示每个桶的聚合结果。指标列表来自自动补全 API，不含直方图的 `.bucket` / `.min` / `.max` 序列。
- 日志可按 `trace_id`、`hermes.session_id`、logger（`scope_name`）、严重级别和正文文本过滤。

## 故障排查 {#troubleshooting}

**全新安装后立即出现 connection refused。** Collector 只有在通过 OpAMP 向 SigNoz 服务器注册之后才会打开接收端。在第一个管理员用户存在之前，注册会失败（`signoz` 日志显示 `failed to find or create agent`）。在 UI 中注册或使用 `POST /api/v1/register`；一分钟内即开始摄入。在此之前，每个批次都会被丢弃。在全新的卷上，Collector 还要等待其 schema 迁移完成（在负载较高的主机上约三分钟）；发送前请等 `signoz-otel-collector` 日志中出现 `Starting health_check extension`。

**端口 4318 已被占用。** 另一个 Collector 占用了它。自带的文件使用 4328（`SIGNOZ_OTLP_HTTP_PORT`）。

**云服务：401 或缺少密钥。** header 是 `signoz-ingestion-key`，不是 `Authorization`。请设置 `OTEL_SIGNOZ_INGESTION_KEY`。

**指标到了，trace 没到。** 端点是 trace 的 URL，必须以 `/v1/traces` 结尾；指标和日志的 URL 由它推导得出。
