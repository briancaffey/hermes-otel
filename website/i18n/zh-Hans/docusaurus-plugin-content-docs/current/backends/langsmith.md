---
sidebar_position: 6
title: "LangSmith"
description: "通过 OTLP 将 Hermes 的 trace 发送到 LangSmith，作为一个普通的 backends: 条目。"
---

# LangSmith

[LangSmith](https://smith.langchain.com) 是 LangChain 的链路追踪平台。它在 `https://api.smith.langchain.com/otel`（欧盟：`https://eu.api.smith.langchain.com/otel`）接收 OpenTelemetry trace（链路追踪）。它只提供云服务（自托管属于企业版），有免费的个人套餐。

| `type:` | `langsmith` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | 无（云服务） |
| 最近一次在 2.0 上检查 | 尚未 |

## 配置 {#configuration}

在 `~/.hermes/hermes_otel.yaml` 中：

```yaml
backends:
  - type: langsmith
    api_key_env: LANGSMITH_API_KEY   # or api_key: lsv2_... inline
    project: hermes-agent            # optional: the Langsmith-Project header
    # region: eu                     # optional: the EU host
    # endpoint: https://api.smith.langchain.com   # optional: the plugin appends /otel/v1/traces
```

或者不使用文件，直接通过环境变量：

```bash
export OTEL_LANGSMITH_API_KEY="lsv2_..."       # turns LangSmith on in env-var mode
export OTEL_LANGSMITH_PROJECT="hermes-agent"   # optional
```

`LANGSMITH_API_KEY`、`LANGSMITH_PROJECT` 和 `LANGSMITH_ENDPOINT`（SDK 的 API 基础地址）只填入值，单独使用时不会选中任何后端。它们需要配合 `OTEL_LANGSMITH_*` 显式开启，或一个 `backends:` 条目（[原因](/configuration/environment-variables)）。

插件发送 `x-api-key: <key>`，设置了项目时还会发送 `Langsmith-Project: <project>`。没有项目时，trace 发往该密钥的默认项目。指标和日志关闭：OTLP 摄取只接收 trace。

## 你会看到什么 {#what-youll-see}

每个 Hermes 轮次是一个以 `invoke_agent hermes.session` 为根的 trace，其下有 `hermes.turn`、`hermes.logical_llm_call`、`chat` 和 `execute_tool` span。它们带有 OTel GenAI 属性（`gen_ai.usage.*`、`gen_ai.request.model`、会话 id），LangSmith 的摄取会将这些属性映射到其 run 字段上；映射关系请参阅 LangSmith 的 OpenTelemetry 文档。

没有读取适配器。请在 LangSmith 的 UI 中查看 trace，或使用本地存储。

## 从 `LANGSMITH_TRACING` 迁移 {#migrating-from-langsmith_tracing}

1.25 及之前，插件使用 LangSmith 的 run-tree API，通过 `LANGSMITH_TRACING=true` 选中。该路径已移除，`LANGSMITH_TRACING` 不再选中任何后端。

| 1.25 及更早（run-tree 客户端） | 现在（OTLP） |
|---|---|
| `LANGSMITH_TRACING=true` + `LANGSMITH_API_KEY` | `OTEL_LANGSMITH_API_KEY=...`（或一个带 `api_key_env: LANGSMITH_API_KEY` 的 `backends:` 条目） |
| `LANGSMITH_PROJECT` | 仍会读取；也可用 `OTEL_LANGSMITH_PROJECT` / 条目上的 `project:` |
| `LANGSMITH_ENDPOINT`（API 基础地址） | 仍会读取；插件会追加 `/otel/v1/traces` |
| `LANGSMITH_WORKSPACE_ID` | 不发送（OTLP 摄取从密钥中获取工作区） |
| LangSmith **或**多后端分发 | LangSmith **以及**其他所有后端 |
| 需要 `pip install langsmith` 来生成 uuid7 run id | 不需要；id 就是 OTel trace id 和 span id |

## 故障排查 {#troubleshooting}

**LangSmith 返回 401。** 密钥必须是 LangSmith API 密钥（`lsv2_...`）。Hermes Desktop 的 Setup 视图会显示该条目的 `x-api-key` 请求头（已遮盖）。

**trace 写入了错误的项目。** 在条目上设置 `project:`，或设置 `OTEL_LANGSMITH_PROJECT`。

**环境变量模式下没有导出任何数据。** 只设置 `LANGSMITH_API_KEY` 会被忽略。插件会记录 `LANGSMITH_API_KEY is set, but env-var mode only exports to LangSmith when one of OTEL_LANGSMITH_API_KEY, OTEL_LANGSMITH_ENDPOINT is also set`。请设置 `OTEL_LANGSMITH_API_KEY`。
