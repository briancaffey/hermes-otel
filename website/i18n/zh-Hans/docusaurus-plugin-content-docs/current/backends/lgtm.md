---
sidebar_position: 18
title: "Grafana LGTM"
description: "Grafana、Loki、Tempo 和 Prometheus 打包在一个容器里：一条 docker compose 命令即可接收 trace、指标和日志。"
---

# Grafana LGTM

[Grafana LGTM](https://github.com/grafana/docker-otel-lgtm)（`grafana/otel-lgtm`）把 Grafana、Loki（日志）、Tempo（trace，即链路追踪）、Prometheus（指标）和一个 OTel Collector 打包进一个镜像。它无需账号即可接收全部三种信号，因此是推荐的本地栈。生产环境请分别运行各个组件。

| `type:` | `lgtm` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | trace、指标、日志 |
| Compose 栈 | `docker-compose/lgtm/`：grafana/otel-lgtm 0.43.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 Compose 栈。两个模型共四个轮次，其中一个轮次有三次工具调用。**grafana/otel-lgtm 0.43.0。** 读回结果：trace：2.0 的 span 树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；指标：token 总量、8 次模型调用和 4 次工具调用与本地记录一致；日志：每个轮次的行数一致。仪表盘适配器：在根 span 修复（会话根 span 现在带有其轮次的模型、提供方和提示词）之后重新检查：所有检查均通过（42 项中 42 项）。
:::

## 快速开始 {#quickstart}

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/lgtm/docker-compose.yaml up -d
```

等待约 30 秒，然后打开 Grafana：http://localhost:3000 （admin / admin）。Tempo、Prometheus 和 Loki 数据源已预先配置好。

```yaml
backends:
  - type: lgtm
    endpoint: http://localhost:4318/v1/traces

logs:
  capture: true      # 可选：把 Python 日志发送到 Loki，附带 trace id
  level: INFO
```

请填写完整的 `/v1/traces` URL。该类型会据此推导出 `/v1/metrics` 和 `/v1/logs`，所以只写 `http://localhost:4318` 是不行的。没有 `OTEL_LGTM_ENDPOINT`：请使用 `backends:` 条目，或者只发 trace 时用 [`OTEL_TEMPO_ENDPOINT`](/backends/tempo)。然后重启 Hermes。

## 为什么用 `type: lgtm` {#why-type-lgtm}

导出时它的行为与 `type: otlp` 相同（通过 OTLP/HTTP 发送到 4318 端口上的 Collector）。专用类型的好处：

- 在配置和启动行中标明是哪个栈（`✓ LGTM at http://localhost:4318/v1/traces`）；
- 带有 Tempo / Prometheus / Loki 的[读取适配器](#dashboard)；`type: otlp` 没有。

指标和日志默认开启；设置 `metrics: false` 或 `logs: false` 可去掉其中之一。如需 OTLP/gRPC，请使用 `type: otlp` 条目，设置 `protocol: grpc`，端口 4317。

:::caution
不要对这个栈使用 `type: tempo`。该类型用于独立部署的 Tempo，只发送 trace。
:::

## 端口 {#ports}

| 端口 | 服务 | 用途 |
|---|---|---|
| 3000 | Grafana | UI（admin / admin） |
| 3100 | Loki | 接收内部 Collector 写入的日志；LogQL 读取 |
| 3200 | Tempo | HTTP 查询 API |
| 4317 | Collector | OTLP gRPC |
| 4318 | Collector | **OTLP HTTP：插件导出到这里** |
| 9090 | Prometheus | UI、查询和 OTLP 写入 |

3000 与 Langfuse 和 Latitude 栈冲突；4318 与 Jaeger v1 栈冲突。请单独运行 LGTM 或重新映射端口。不带名称运行 `docker-compose/all.sh up` 只会启动 Phoenix、Jaeger 和 OpenObserve。

## Spanmetrics {#spanmetrics}

`docker-compose/lgtm/otelcol-config.yaml` 启用了 Collector 的 `spanmetrics` connector。它从每条 trace 推导出 `traces_spanmetrics_calls_total` 和 `traces_spanmetrics_latency_bucket`，按 `llm.provider`、`llm.model_name`、`openinference.span.kind`、`hermes.session.kind` 和 `hermes.tool.outcome` 拆分。可在 `connectors.spanmetrics.dimensions` 下添加维度。桶的范围是 5 ms 到 60 s，可在 `connectors.spanmetrics.histogram.explicit.buckets` 下修改。这些桶只作用于 `traces_spanmetrics_*`，不影响插件自己的直方图。

## 在 Grafana 中查看 {#in-grafana}

- **Trace：** Explore → Tempo。搜索 `service.name=hermes-agent` 或某个 span 名（`invoke_agent hermes.session`、`hermes.turn`、`chat <model>`、`execute_tool <tool>`）。
- **指标：** Explore → Prometheus。查询 `hermes_*`（`hermes_session_count_total`、`hermes_token_usage_total` 等）或 `traces_spanmetrics_*`。设置 `metric_name_compat: claude_code` 后，会话、token、费用和活跃时间计数器分别以 `claude_code_session_count_total`、`claude_code_token_usage_tokens_total`、`claude_code_cost_usage_USD_total` 和 `claude_code_active_time_seconds_total` 的名称到达（见[指标参考](/reference/metrics#claude-code-metric-name-compatibility)）。
- **日志：** Explore → Loki，`{service_name="hermes-agent"}`。每一行都带有当时活跃 span 的 `trace_id` / `span_id`；点击即可打开对应 trace。参见 [OTel 日志](/configuration/logs)。

## 自带的 Grafana 仪表盘 {#bundled-grafana-dashboards}

Compose 文件把 `docker-compose/lgtm/grafana-dashboards/` 预置为文件夹 **hermes-otel**。Grafana 每 10 秒重新扫描一次，所以放进去的 JSON 文件无需重启就会出现。

| 仪表盘 | 来源 | 需要 |
|---|---|---|
| **Agents: Hermes and Claude Code** | 本仓库，由 `scripts/grafana/agents_dashboard.py` 生成；基于四个共享的 `claude_code.*` 指标和 `service_name`，把两个智能体放在同一组坐标轴上 | `metric_name_compat: claude_code`（或 `both`） |
| **Claude Code Metrics (Prometheus)** | [grafana.com 25255](https://grafana.com/grafana/dashboards/25255-claude-code-metrics-prometheus/)，作者 Rock Martel-Langlois，MIT 许可（许可证文件放在 JSON 旁边） | `metric_name_compat: claude_code`（或 `both`）；按会话的面板需要 `metric_name_compat_session_id: true`。指向同一个 Collector 的 Claude Code 也会显示在同样的面板上 |

操作演示：[Claude Code 仪表盘](/guides/claude-code-dashboards)。Prometheus 以 `--enable-feature=created-timestamp-zero-ingestion`（`PROMETHEUS_EXTRA_ARGS`）运行，因此一次性 `hermes -z` 只导出过一次的计数器仍然能算出 `increase()`。自建仪表盘请使用数据源 uid `prometheus`、`tempo` 和 `loki`。

## 读回 {#dashboard}

读取适配器（Hermes Desktop、Web 仪表盘（Hermes 已弃用）、带 `--source lgtm` 的 `observability` 技能）从 Tempo 读取 trace（`query_port`，默认 3200），从 Prometheus 读取指标，从 Loki 读取日志。Compose 栈无需任何设置。在其他环境中，请分别指定各组件：

```yaml
  - type: lgtm
    endpoint: https://lgtm.example/v1/traces
    query_port: 443                        # Tempo 的查询 API
    prometheus_url: https://prometheus.example
    metrics_match: '{__name__=~"hermes_.*"}'   # 可选：在共享的 Prometheus 上缩短指标列表
    loki_url: "off"                        # 或 https://loki.example
    search_fetch: 500                      # 可选：每页拉取的 trace 数
```

- Tempo 按块顺序返回前 `limit` 个匹配项，而不是最新的。适配器每页拉取 `search_fetch` 条 trace，自己保留最新的那些。时间窗口内 trace 超过 500 条时请调大该值。
- 原生 TraceQL 查询会取代结构化过滤条件。最小时长在返回的行上应用，因为 Tempo 在有 `q` 时会忽略 `minDuration`。
- Prometheus 会重命名指标（`hermes.token.usage` → `hermes_token_usage_total`；直方图带 `_sum` / `_count`）。计数器以原始样本读取，由适配器计算增量，因此一次性运行的第一个样本也会计入。仪表（gauge）读取每个桶的最后一个样本。
- 日志对 `trace_id`、`hermes_session_id`、`scope_name` 和 `severity_number` 使用 LogQL 标签过滤，文本则用 `|=`。

## 与其他后端同时使用 {#with-other-backends}

```yaml
backends:
  - type: lgtm
    endpoint: http://localhost:4318/v1/traces
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces

logs:
  capture: true
```

trace 会发往两者。指标和日志只发往 LGTM，因为 Phoenix 只接收 trace。参见[多后端扇出](/backends/multi-backend)。

## 故障排查 {#troubleshooting}

**容器一直处于 `(health: starting)`。** 健康检查等待 `/tmp/ready`，该文件在所有服务都启动后写入。查看 `docker logs hermes-otel-lgtm`；通常是端口冲突。

**Tempo 数据源提示 "connection refused"。** Tempo 比 Grafana 晚约 30 秒启动。等到 `docker ps` 中显示 `(healthy)`。

**显示 `✓ LGTM at ...` 但没有 trace。** 在容器内，`localhost:4318` 指向智能体自己的容器。请使用 `host.docker.internal:4318`（Docker Desktop）或 `172.17.0.1:4318`（Linux），或者使用同一个共享 Docker 网络。

## 另请参阅 {#see-also}

- [Grafana Tempo](/backends/tempo)：独立部署的 Tempo，只支持 trace。
- [`docker-compose/lgtm/README.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/lgtm/README.md)：该栈的 README。
