---
slug: /
sidebar_position: 1
title: "hermes-otel"
description: "Hermes Agent 的 OpenTelemetry 插件：自动将 LLM trace、工具调用、token 指标和日志导出到 Phoenix、Langfuse、LangSmith、SigNoz、Jaeger、Zipkin、GreptimeDB、ClickStack、VictoriaMetrics 系列、Aspire Dashboard、Gigapipe、Agenta、Grafana Tempo 和 LGTM、Uptrace、OpenObserve、Parseable、Honeycomb、W&B Weave、Elastic、OpenLIT、MLflow、Comet Opik、Laminar、LangWatch、Latitude，或任意 OTLP Collector。"
hide_table_of_contents: true
displayed_sidebar: docs
---

import Link from '@docusaurus/Link';

<div className="hero--otel">
  <div className="container">
    <h1 className="hero__title--otel">为 Hermes Agent 提供 OpenTelemetry</h1>
    <p className="hero__subtitle--otel">
      一个 Hermes Agent 插件，将每个轮次记录为 OpenTelemetry trace（链路追踪）、指标和日志。数据保存在供 Hermes Desktop 使用的本地存储中，并可发送到 26 种后端中的任意一种或任意 OTLP Collector。
    </p>
    <div className="hero__ctas">
      <Link className="hero__cta hero__cta--primary" to="/getting-started/quickstart">快速开始 →</Link>
      <Link className="hero__cta hero__cta--secondary" to="/backends/overview">浏览后端</Link>
    </div>
    <div className="hero__code-block">
      <span className="prompt">$ </span><span className="cmd">hermes plugins install hermes_otel</span>
    </div>
  </div>
</div>

## 在 Hermes Desktop 中查看 {#see-it-in-hermes-desktop}

插件在 Hermes Desktop 中添加一个 **OpenTelemetry** 页面：实时轮次、带 span 瀑布图的 trace 搜索、会话、指标、日志以及当前生效的设置。它读取本地存储，因此不需要后端。参见 [Hermes Desktop](/desktop)。

![Hermes Desktop 中一个包含 53 个 span 的 trace：一个委派给两个子智能体的轮次](/img/desktop/trace-fullscreen.png)

## 功能 {#what-it-does}

- **每个轮次一棵 span 树。** 每个 Hermes 生命周期钩子都会成为 span 树中的一个 span，这棵树与 NVIDIA NeMo Relay 为 Hermes 导出的结构一致，因此插件和 Relay 可以同时运行（[span 树](/architecture/span-hierarchy)、[NeMo Relay](/guides/nemo-relay)）。
- **适配每个后端的属性。** 每个 span 同时带有 OTel GenAI 名称（`gen_ai.*`）和 OpenInference 名称（`llm.*`），因此 Langfuse、Phoenix 和通用 OTel 工具都能读取（[属性](/architecture/attributes)）。
- **轮次摘要。** 轮次 span 记录工具数量、工具名称、技能、API 调用、token 和最终状态，仪表盘无需做关联查询（[轮次摘要](/architecture/turn-summary)）。
- **多个目的地。** 本地存储和任意数量的后端接收相同的数据，各自使用独立的队列。每个目的地有一个[模式](/configuration/read-write-modes)：读、写或读写。
- **不阻塞。** 结束一个 span 只是一次入队操作。慢速后端不会拖慢智能体（[批量导出](/configuration/batch-export)）。
- **内容由你决定。** `content_capture` 取值为 `full`、`preview` 或 `off`。密钥在导出前脱敏（[隐私](/configuration/privacy)）。
- **指标和日志。** token、费用、工具、会话和错误指标（[指标](/reference/metrics)），以及 Hermes 自身的日志行和结构化事件（[日志](/configuration/logs)）。

## 支持的后端 {#supported-backends}

<div className="backend-grid">
  <Link className="backend-card" to="/backends/phoenix">
    <div className="backend-card__name">Phoenix</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/langfuse">
    <div className="backend-card__name">Langfuse</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/langsmith">
    <div className="backend-card__name">LangSmith</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/signoz">
    <div className="backend-card__name">SigNoz</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/jaeger">
    <div className="backend-card__name">Jaeger</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/zipkin">
    <div className="backend-card__name">Zipkin</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/greptime">
    <div className="backend-card__name">GreptimeDB</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/clickstack">
    <div className="backend-card__name">ClickStack</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/victoria">
    <div className="backend-card__name">VictoriaMetrics 系列</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/aspire">
    <div className="backend-card__name">Aspire Dashboard</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/gigapipe">
    <div className="backend-card__name">Gigapipe (qryn)</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/agenta">
    <div className="backend-card__name">Agenta</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/tempo">
    <div className="backend-card__name">Grafana Tempo</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/lgtm">
    <div className="backend-card__name">Grafana LGTM</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/uptrace">
    <div className="backend-card__name">Uptrace</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/openobserve">
    <div className="backend-card__name">OpenObserve</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/parseable">
    <div className="backend-card__name">Parseable</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/honeycomb">
    <div className="backend-card__name">Honeycomb</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/weave">
    <div className="backend-card__name">W&amp;B Weave</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/elastic">
    <div className="backend-card__name">Elastic</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/openlit">
    <div className="backend-card__name">OpenLIT</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/mlflow">
    <div className="backend-card__name">MLflow</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/opik">
    <div className="backend-card__name">Comet Opik</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/laminar">
    <div className="backend-card__name">Laminar</div>
    <div className="backend-card__desc">Trace、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/langwatch">
    <div className="backend-card__name">LangWatch</div>
    <div className="backend-card__desc">Trace、指标、日志。</div>
  </Link>
  <Link className="backend-card" to="/backends/latitude">
    <div className="backend-card__name">Latitude</div>
    <div className="backend-card__desc">Trace。</div>
  </Link>
  <Link className="backend-card" to="/backends/otlp">
    <div className="backend-card__name">通用 OTLP</div>
    <div className="backend-card__desc">任意 OTLP Collector，HTTP 或 gRPC。</div>
  </Link>
  <Link className="backend-card" to="/backends/multi-backend">
    <div className="backend-card__name">多后端</div>
    <div className="backend-card__desc">同时使用多个后端。</div>
  </Link>
</div>

## Hermes 自身的遥测 {#hermess-own-telemetry}

Hermes 核心通过 OTLP 导出不含内容的[网关监控](https://hermes-agent.nousresearch.com/docs/developer-guide/gateway-monitoring)数据，并内置一个仅支持 Langfuse 的插件。hermes-otel 可与两者并存。

| | 网关监控（核心） | 内置 Langfuse 插件 | hermes-otel |
|---|---|---|---|
| 范围 | 网关和 cron 健康状况，不含内容 | 每次运行的 trace | 每次运行的 trace、指标和日志 |
| 后端 | 任意 OTLP 接收端 | Langfuse | 26 种后端外加通用 OTLP，可同时使用多个 |

## 下一步 {#where-to-go-next}

| | |
|---|---|
| [快速开始](/getting-started/quickstart) | 先在 Hermes Desktop 中看到第一个 trace，再在 Phoenix 中查看 |
| [安装](/getting-started/installation) | 通过插件目录、仓库和 pip 安装；升级 |
| [span 树](/architecture/span-hierarchy) | 每个 span 是什么、带有哪些内容 |
| [本地存储](/configuration/local-store)和[模式](/configuration/read-write-modes) | 数据去向以及读回哪些数据 |
| [后端](/backends/overview) | 选择后端 |
| [NeMo Relay](/guides/nemo-relay) 和[迁移到 2.0](/guides/migrating-to-2) | Relay 对等以及 1.x 到 2.0 的变更 |
| [配置](/configuration/overview)和[参考](/reference/config-schema) | 每个设置、变量、属性和指标 |
