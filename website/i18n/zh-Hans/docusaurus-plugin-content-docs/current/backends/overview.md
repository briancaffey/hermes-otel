---
sidebar_position: 1
title: "概览"
description: "所有支持的后端汇总在一张表里：接受哪些信号、插件能读回什么、对应的 Compose 栈，以及最近一次在 2.0 上检查的日期。"
---

# 后端概览

插件通过 HTTP 导出 OTLP（通用 `otlp` 类型也支持 gRPC），因此任何 OTLP 接收端都能用。从下面选一个后端，启动它的 Compose 栈，再添加一条 `backends:` 条目即可。每个后端页面开头都列出与本表相同的四项信息。

## 信号支持与读回 {#signal-support}

“接受的信号”是该 `type:` 的条目默认导出的信号；条目上显式设置的 `traces` / `metrics` / `logs` 优先。“可读回”是 Hermes Desktop 和其他读取方能查询的内容，因此也就是 `mode: read_only` 条目能用的全部内容（参见[读写模式](/configuration/read-write-modes)）。“否”表示没有读取适配器：请使用后端自带的 UI 或[本地存储](/configuration/local-store)。

| 后端 | `type:` | 接受的信号 | 可读回 | Compose 栈 | 最近一次在 2.0 上检查 | 托管方式 |
|---|---|---|---|---|---|---|
| [Phoenix](/backends/phoenix) | `phoenix` | trace | trace | `phoenix/`：23.0.0 | 2026-12-14 | 本地 · Arize AX 云服务 |
| [Langfuse](/backends/langfuse) | `langfuse` | trace | trace | `langfuse/`：3.227.1 | 2026-12-14（v3；v4 尚未） | 本地 · 云服务 |
| [LangSmith](/backends/langsmith) | `langsmith` | trace | 否 | 无 | 尚未 | 云服务 |
| [SigNoz](/backends/signoz) | `signoz` | trace、指标、日志 | trace、指标、日志 | `signoz/`：v0.154.0 | 2026-12-14 | 本地 · 云服务 |
| [Jaeger](/backends/jaeger) | `jaeger` | trace | trace | `jaeger/`：1.76.0；`jaeger-v2/`：2.23.0 | 2026-12-14 | 本地 |
| [Zipkin](/backends/zipkin) | `zipkin` | trace | trace | `zipkin/`：zipkin-otel 0.3.0 | 2026-12-14 | 本地 |
| [GreptimeDB](/backends/greptime) | `greptime` | trace、指标、日志 | trace、指标、日志 | `greptime/`：v1.3.2 | 2026-12-14 | 本地 · GreptimeCloud |
| [ClickStack](/backends/clickstack) | `clickstack` | trace、指标、日志 | trace、指标、日志 | `clickstack/`：2.48.0 | 2026-12-14 | 本地 · ClickHouse Cloud |
| [Victoria](/backends/victoria) | `victoria` | trace；设置了对应端点时还有指标和日志 | trace；条目指定了对应存储时还有指标和日志 | `victoria/`：traces v0.13.0、metrics v1.158.0、logs v1.56.0 | 2026-12-14 | 本地 · 云服务 |
| [Aspire Dashboard](/backends/aspire) | `aspire` | trace、指标、日志 | trace、日志 | `aspire/`：13.6.5 | 2026-12-14 | 本地 |
| [Gigapipe](/backends/gigapipe) | `gigapipe` | trace、指标（仅 cumulative）、日志 | trace、指标、日志 | `gigapipe/`：v5.7.0 | 2026-12-14 | 本地 · 云服务 |
| [Agenta](/backends/agenta) | `agenta` | trace | trace | `agenta/`：v0.133.3 | 2026-12-14 | 本地 · 云服务 |
| [Grafana Tempo](/backends/tempo) | `tempo` | trace | trace；配置 `prometheus_url` / `loki_url` 后还有指标和日志 | `tempo/`：Tempo 3.1.2、Grafana 13.4.0 | 2026-12-14 | 本地 · Grafana Cloud |
| [Grafana LGTM](/backends/lgtm) | `lgtm` | trace、指标、日志 | trace、指标、日志 | `lgtm/`：otel-lgtm 0.43.0 | 2026-12-14 | 本地 |
| [Uptrace](/backends/uptrace) | `uptrace` | trace、指标、日志 | trace、指标、日志 | `uptrace/`：2.2.0 | 2026-12-14 | 本地 · 自托管 |
| [OpenObserve](/backends/openobserve) | `openobserve` | trace、指标、日志 | trace、指标、日志 | `openobserve/`：v1.2.0 | 2026-12-14 | 本地 · 自托管 |
| [Parseable](/backends/parseable) | `parseable` | trace、指标、日志 | 否 | `parseable/`：v3.2.9，前置 Collector 0.167.0 | 2026-12-14 | 自托管 · 云服务 |
| [Honeycomb](/backends/honeycomb) | `honeycomb` | trace、指标、日志 | 否 | 无 | 尚未 | 云服务（US / EU） |
| [W&B Weave](/backends/weave) | `weave` | trace | 否 | 无 | 尚未 | W&B 云服务 · 自管理 |
| [Elastic](/backends/elastic) | `elastic` | trace、指标、日志 | 否 | `elastic/`：9.6.0 | 尚未 | Elastic Cloud · 自托管 |
| [OpenLIT](/backends/openlit) | `openlit` | trace、指标、日志 | 否 | `openlit/`：2.2.0 | 2026-12-14 | 本地 · Helm |
| [MLflow](/backends/mlflow) | `mlflow` | trace | 否 | `mlflow/`：v3.18.1 | 2026-12-14 | 本地 · Databricks |
| [Comet Opik](/backends/opik) | `opik` | trace | 否 | `opik/`：2.4.18 | 2026-12-14 | 本地 · 云服务 |
| [Laminar](/backends/laminar) | `laminar` | trace、日志 | 否 | `laminar/`：应用镜像未固定版本 | 尚未 | 本地 · 云服务 |
| [LangWatch](/backends/langwatch) | `langwatch` | trace、指标、日志 | 否 | `langwatch/`：3.35.0 | 2026-12-14 试过，没有读回任何内容 | 本地 · 云服务 |
| [Latitude](/backends/latitude) | `latitude` | trace | 否 | `latitude/`：0.3.126 | 尚未 | 本地 · 云服务 |
| [Azure Monitor](/backends/azure-monitor) | `otlp`（经由 Collector） | trace、指标、日志 | 否 | `collector/`：contrib 0.167.0 | 尚未 | Azure |
| [OpenTelemetry Collector](/backends/collector) | `otlp` | trace、指标、日志 | 否 | `collector/`：contrib 0.167.0 | 2026-12-14 | 任意位置 |
| [otel-desktop-viewer, otel-tui](/backends/viewers) | `otlp` | trace、指标、日志 | 否 | `otel-desktop-viewer/`：v0.9.1；otel-tui v0.7.5 | viewer 2026-12-14；otel-tui 尚未 | 本地 |
| [telemetry.dev](/backends/telemetry) | `otlp` | trace、指标、日志 | 否 | 无 | 尚未 | 云服务 |
| [通用 OTLP](/backends/otlp) | `otlp` | trace、指标、日志（关闭接收端拒收的信号） | 否 | 任意 | 不适用 | 任意位置 |

Compose 栈是 [`docker-compose/`](https://github.com/briancaffey/hermes-otel/tree/main/docker-compose) 下的各个文件夹。“最近一次在 2.0 上检查”是最近一次用 hermes-otel 2.0 实际运行的日期；具体数字见对应后端页面的“实测验证”块。只支持 trace（链路追踪）的后端可以通过[多后端扇出](/backends/multi-backend)搭配一个指标后端。

## 快速选择 {#quick-picks}

| 你想要 | 选用 |
|---|---|
| 一分钟内在笔记本上看到 trace | [Phoenix](/backends/phoenix)（一个容器，UI 在 :6006），或 [Aspire](/backends/aspire)（一个容器，三种信号齐全） |
| 带云服务版的 LLM trace UI | [Langfuse](/backends/langfuse)、[Opik](/backends/opik)、[LangSmith](/backends/langsmith) |
| trace 加上 token、工具和费用指标 | [SigNoz](/backends/signoz)、[LGTM](/backends/lgtm)、[OpenObserve](/backends/openobserve) |
| 在 Grafana 里看全部三种信号，只用一个容器 | [LGTM](/backends/lgtm) |
| 基于 ClickHouse 的 Grafana API | [Gigapipe](/backends/gigapipe) |
| 三种信号存进同一个数据库，用 SQL 查询 | [GreptimeDB](/backends/greptime)、[ClickStack](/backends/clickstack) |
| VictoriaMetrics 系列 | [Victoria](/backends/victoria) |
| 纯粹的分布式追踪 | [Jaeger](/backends/jaeger)、[Zipkin](/backends/zipkin)、[Tempo](/backends/tempo) |
| 让 Claude Code、Cursor 或 Hermes 通过 MCP 搜索 trace | [Jaeger](/backends/jaeger) v1 或 [Tempo](/backends/tempo)，配合 [MCP 查询服务器](/configuration/mcp-query-server) |
| 有免费套餐且支持三种信号的云后端 | [Honeycomb](/backends/honeycomb) |
| trace 与实验放在一起 | [MLflow](/backends/mlflow)、[W&B Weave](/backends/weave) |
| 公司自己的 Collector、New Relic 或 Datadog | [通用 OTLP](/backends/otlp) |
| Azure Application Insights | [Azure Monitor](/backends/azure-monitor)，经由 [Collector](/backends/collector) |
| 同时用多个 | [多后端扇出](/backends/multi-backend) |

## 指标与后端 {#metrics-and-your-backend}

有两项指标设置取决于后端。详见[指标参考](/reference/metrics)。

| 后端 | 需要的 temporality | 预设 | 指数直方图 |
|---|---|---|---|
| Grafana LGTM、Tempo 侧的 Prometheus、Mimir | cumulative（除非开启 `otlp-deltatocumulative`，否则 delta 会被丢弃） | cumulative（默认） | Prometheus 3.8+ 原生直方图；Mimir 仅在开启原生直方图摄入时支持 |
| OpenObserve | cumulative 可用；delta 的处理方式未见文档 | cumulative（默认） | 未见文档 |
| ClickStack | 两者皆可：按发送时的形式存储 | cumulative（默认） | 会存储（`otel_metrics_exponential_histogram`） |
| VictoriaMetrics | 原生支持 cumulative；delta 按发送时的形式存储（用 `sum_over_time` 查询） | cumulative（默认） | 转换为 `vmrange` 直方图 |
| Gigapipe | **仅 cumulative**：delta 数据点会被拒收（`partial_success`） | cumulative（默认） | 转换为 `_bucket` / `_sum` / `_count` |
| Aspire Dashboard | 两者皆可（按发送时的形式存储） | cumulative（默认） | **拒收**；保持 `metrics_histogram: explicit` |
| GreptimeDB | 两者皆可（按发送时的形式存储） | cumulative（默认） | **拒收**（`ExponentialHistogram is not supported yet`）；保持 `metrics_histogram: explicit` |
| SigNoz | 推荐 delta；指数直方图仅支持 delta，且仅限自托管 | `delta` | 仅限自托管 |
| Uptrace | 首选 delta，会转换 cumulative | `delta` | 推荐 |
| Honeycomb | 两者皆可 | cumulative（默认） | 未验证 |
| Parseable、通用 `otlp` | 取决于其后的 Collector | cumulative（默认） | 视情况而定 |
| Elastic | 必须用 delta（Elasticsearch 不处理 cumulative 直方图） | `delta` | 接受 |
| Azure Monitor（经由 Collector） | 按 Microsoft 的说法用 delta；`azuremonitor` 目标会运行 `cumulative_to_delta` | cumulative（默认；由 Collector 转换） | 按 Microsoft 的说法必需；目标不做转换 |
| OpenLIT | cumulative 按发送时的形式存储 | cumulative（默认） | 会存储 |
| Datadog、New Relic、Logfire（通用 `otlp`） | delta（Datadog 拒收 cumulative 求和；Logfire 仪表盘在 cumulative 下保持为空；New Relic 偏好 delta） | 设置 `metrics_temporality: delta` | Datadog 和 New Relic 接受 |

- 用 `metrics_temporality: cumulative | delta` 按条目覆盖，或用顶层键对所有后端生效。
- `metrics_histogram: exponential` 对所有后端生效；只有当它们全部接受时才使用。
- Opik 和 LangWatch 通过对所有 span 的 `gen_ai.usage.*` 求和得出一个 trace 的总量。它们的预设 `root_usage: false` 在发送会话 span 和 `hermes.turn` 时不带轮次的 token 汇总，因此 trace 总量等于各 `chat` span 之和。其他类型会把汇总保留在根 span 上。
- `hermes -z` 只在退出时导出一次指标。新进程产生的单个 cumulative 数据点在 Datadog 和 New Relic 上计为零，在 Prometheus 上五分钟后过期。delta 会完整计入。长期运行的网关不受影响。

## 用环境变量选择单个后端 {#selecting-one-backend-with-environment-variables}

如果 `hermes_otel.yaml` 中没有 `backends:`，则由环境变量选择一个后端。按顺序首个匹配生效：

1. `OTEL_LANGSMITH_API_KEY`（或 `OTEL_LANGSMITH_ENDPOINT`）→ LangSmith
2. Langfuse 凭据 + 一个 `OTEL_LANGFUSE_*` 变量（`OTEL_LANGFUSE_PUBLIC_API_KEY`、`OTEL_LANGFUSE_SECRET_API_KEY` 或 `OTEL_LANGFUSE_ENDPOINT`）→ Langfuse
3. `OTEL_SIGNOZ_ENDPOINT` → SigNoz
4. `OTEL_UPTRACE_ENDPOINT` + DSN → Uptrace
5. `OTEL_OPENOBSERVE_ENDPOINT` + 凭据 → OpenObserve
6. `OTEL_PARSEABLE_ENDPOINT` + `OTEL_PARSEABLE_API_KEY`（或 `PARSEABLE_API_KEY`）→ Parseable
7. `OTEL_WEAVE_API_KEY`（或 `OTEL_WEAVE_ENDPOINT` / `OTEL_WEAVE_BASE_URL`）+ `WANDB_ENTITY` + `WANDB_PROJECT` → W&B Weave
8. `OTEL_HONEYCOMB_API_KEY`（或 `OTEL_HONEYCOMB_ENDPOINT`）→ Honeycomb
9. `OTEL_ELASTIC_ENDPOINT` → Elastic（`OTEL_ELASTIC_API_KEY` 可选；单独设置密钥不会启用导出，因为 Elastic 没有默认主机）
10. `OTEL_OPENLIT_ENDPOINT` → OpenLIT（`OTEL_OPENLIT_API_KEY` 可选，规则相同）
11. `OTEL_MLFLOW_ENDPOINT` → MLflow（`MLFLOW_EXPERIMENT_ID` 可选，默认 `0`）
12. `OTEL_OPIK_API_KEY`（云服务，配合 `OPIK_WORKSPACE`）或 `OTEL_OPIK_ENDPOINT` → Comet Opik
13. `OTEL_LAMINAR_API_KEY`（云服务，或配合 `OTEL_LAMINAR_ENDPOINT`）→ Laminar
14. `OTEL_LANGWATCH_API_KEY`（云服务，或配合 `OTEL_LANGWATCH_ENDPOINT`）→ LangWatch
15. `OTEL_LATITUDE_API_KEY` + `LATITUDE_PROJECT`（云服务，或配合 `OTEL_LATITUDE_ENDPOINT`）→ Latitude
16. `OTEL_AGENTA_API_KEY`（云服务，或配合 `OTEL_AGENTA_ENDPOINT`）→ Agenta
17. `OTEL_CLICKSTACK_ENDPOINT` + `OTEL_CLICKSTACK_API_KEY`（或 `HYPERDX_API_KEY`）→ ClickStack
18. `OTEL_GREPTIME_ENDPOINT` → GreptimeDB（`OTEL_GREPTIME_DB`、`OTEL_GREPTIME_USER` / `OTEL_GREPTIME_PASSWORD` 可选）
19. `OTEL_VICTORIA_ENDPOINT` → VictoriaTraces（`OTEL_VICTORIA_METRICS_ENDPOINT` / `OTEL_VICTORIA_LOGS_ENDPOINT` 用于开启指标和日志）
20. `OTEL_ASPIRE_ENDPOINT` → Aspire Dashboard（`OTEL_ASPIRE_API_KEY` 可选）
21. `OTEL_GIGAPIPE_ENDPOINT` → Gigapipe（`OTEL_GIGAPIPE_USER` / `OTEL_GIGAPIPE_PASSWORD` 可选）
22. `OTEL_JAEGER_ENDPOINT` → Jaeger
23. `OTEL_ZIPKIN_ENDPOINT` → Zipkin
24. `OTEL_TEMPO_ENDPOINT` → Tempo
25. `OTEL_PHOENIX_ENDPOINT` → Phoenix

厂商 SDK 变量（`LANGSMITH_API_KEY`、`LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`、`WANDB_API_KEY`、`HONEYCOMB_API_KEY`、`ELASTIC_API_KEY`、`OPENLIT_API_KEY`、`MLFLOW_TRACKING_TOKEN`、`OPIK_API_KEY`、`LMNR_PROJECT_API_KEY`、`LANGWATCH_API_KEY`、`LATITUDE_API_KEY`、`HYPERDX_API_KEY`、`AGENTA_API_KEY`）只用于补全凭据。它们本身永远不会开启导出，因为其他工具也会设置这些变量，而 Hermes 会把 `$HERMES_HOME/.env` 加载进进程。如果存在这些变量但没有 `OTEL_*` 启用变量，启动日志会给出能开启导出的那个变量名。

`hermes_otel.yaml` 中的 `backends:` 会取代这份列表。参见[多后端扇出](/backends/multi-backend)。

## 在本地运行 {#running-one-locally}

```bash
docker compose -f docker-compose/<name>/docker-compose.yaml up -d
docker compose -f docker-compose/<name>/docker-compose.yaml down -v   # 删除栈及其数据
```

每个文件夹的 README 里有登录信息、`backends:` 片段和一条读回查询。[`docker-compose/README.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/README.md) 里有端口映射、磁盘和内存预算以及测试流程。[后端特殊行为](/backends/quirks)列出了每个后端的不同之处，以及插件如何应对。

有三个栈没有单独的页面，使用 `type: otlp`：

| 栈 | 端点 | 存储内容 | 最近一次在 2.0 上检查 |
|---|---|---|---|
| `sigiro/`（Sigiro 0.1.0，仅二进制镜像） | `http://localhost:4378/v1/traces` | trace、指标、日志 | 2026-12-14 |
| `maple/`（Maple Local v0.6.4，FSL-1.1） | `http://localhost:4388/v1/traces` | trace、指标、日志 | 2026-12-14 |
| `langtrace/`（Langtrace 4.0.11） | `http://localhost:3040/api/trace`，header `x-api-key`，`metrics: false`，`logs: false` | trace（仅字符串和整数属性） | 尚未 |

New Relic 和 Datadog 接收 OTLP，可通过[通用 OTLP](/backends/otlp) 使用；它们目前还没有 Compose 栈或单独页面。
