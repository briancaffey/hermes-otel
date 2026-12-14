---
sidebar_position: 2
title: Claude Code 仪表盘
description: "在为 Claude Code 遥测数据构建的 Grafana 仪表盘上显示 Hermes：metric_name_compat 开关、LGTM 栈自带的仪表盘、在同一个 Grafana 中并排显示 Claude Code 和 Hermes，以及每个面板对 Hermes 能显示什么、不能显示什么。"
---

# Claude Code 仪表盘

Claude Code 导出 `claude_code.session.count`、`claude_code.token.usage` 和 `claude_code.cost.usage` 等指标。许多团队有基于这些名称构建的 Grafana 仪表盘。Hermes 以 `hermes.*` 名称度量其中四项相同的内容。`metric_name_compat` 开关会以 Claude Code 的名称、单位和标签导出这四项。这样，Claude Code 仪表盘就会把 Hermes 显示为又一个智能体。

## 1. 开关 {#1-the-switch}

```yaml
# hermes_otel.yaml
metric_name_compat: claude_code        # or: both
metric_name_compat_session_id: true    # optional: Claude Code's per-session panels need it

backends:
  - type: lgtm
    endpoint: http://localhost:4318/v1/traces
```

| 值 | 四个共有指标导出的名称 |
|---|---|
| `off`（默认） | `hermes.session.count`、`hermes.token.usage`、`hermes.cost.usage`、`hermes.active_time.total` |
| `claude_code` | **改为**导出 `claude_code.session.count`、`claude_code.token.usage`、`claude_code.cost.usage`、`claude_code.active_time.total`：不会产生重复序列 |
| `both` | 两套名称都导出：这四项各有两个序列 |

在任何模式下，其他指标都不变。Hermes Desktop 继续从本地存储读取 `hermes.*` 名称。对应的环境变量是 `HERMES_OTEL_METRIC_NAME_COMPAT`。逐个名称的对照表以及两处换算（Claude Code 的 `input` 是未命中缓存的提示词；`reasoning` 不是一种 `type`）见[指标参考](/reference/metrics#claude-code-metric-name-compatibility)。

## 2. 社区仪表盘 {#2-the-community-dashboard}

```bash
docker compose -f docker-compose/lgtm/docker-compose.yaml up -d
```

Grafana 启动后有一个 **hermes-otel** 文件夹，其中包含 **Claude Code Metrics (Prometheus)**：[grafana.com 仪表盘 25255](https://grafana.com/grafana/dashboards/25255-claude-code-metrics-prometheus/)（MIT 许可，作者 Rock Martel-Langlois）。除了数据源改为该栈的 Prometheus 外，它未做任何修改。它查询全部八个 Claude Code 指标，包括 `active_time` 和 `query_source` 标签。有自己 Grafana 的团队可以导入同一个 ID：`25255`。

打开 http://localhost:3000 （admin / admin）→ Dashboards → hermes-otel → Claude Code Metrics (Prometheus)。打开开关后运行几个 Hermes 轮次：

![Claude Code Metrics (Prometheus) 仪表盘上的 Hermes 和 Claude Code](/img/claude-code-dashboard-hermes.png)

| 面板 | Hermes | 原因 |
|---|---|---|
| Sessions、Top Sessions by Cost、Sessions by Terminal | 设置 `metric_name_compat_session_id: true` 时每个会话一行；否则整个 Hermes 只有一行 | 插件只有在你主动开启时才会在指标上加 id |
| Total Cost、Cost Over Time、Cost by Model、Cost by query_source | Hermes 自己对每次调用的定价，按模型以及按 `main` / `subagent` / `auxiliary` 划分 | 两个工具使用相同的标签名和取值 |
| Total Tokens、Tokens by Type、Token Usage by Type / Model、Cache hit ratio | `input`（未命中缓存）+ `output` + `cacheRead` + `cacheCreation`；缓存命中率为 `cacheRead / (cacheRead + cacheCreation + input)` | 兼容指标从 Hermes 的完整提示词计数推算出 Claude Code 的 `input` |
| Active Time | 只有 `cli`：轮次的实际耗时 | Hermes 没有与 `user` 对应的键盘操作时间信号 |
| Users、Top Users、Cost by effort | 为空，或只有一行无标签数据 | `user.email`、`user.id`、`organization.id` 和 `effort` 是 Claude Code 的账户属性 |
| Commits、Pull Requests、Lines Added / Removed、Tool Decisions、Edit Decisions by Language | 为空 | Hermes 没有对应项。Hermes 以 `hermes.commit.count` 统计提交，开关不会重命名它 |

把 `organization` 和 `user` 变量保持为 *All*；Hermes 不发送这两个标签。

:::info 一次性运行与 `increase()`
Claude Code 仪表盘用 `increase()` 或 `rate()` 读取计数器，这需要一个序列的两个样本。一次性的 Hermes 运行（`hermes -z`、`hermes chat -q`）对每个序列只导出一次就退出，因此这些面板显示 0。为此，LGTM 栈启动 Prometheus 时使用了 `--enable-feature=created-timestamp-zero-ingestion`，它会在每个序列开始处写入一个 0 样本。在其他 Prometheus（2.50+）上，请开启同一个标志。对于 Mimir、VictoriaMetrics 或托管存储，请查找 created-timestamp（零样本）摄取功能。也可以把 Hermes 作为长期运行的进程（网关、`hermes chat`）运行，它每隔 `flush_interval_ms`（60 秒）导出一次。`increase()` 会做外推，因此一次性运行的 token 计数可能略高于精确值。
:::

## 3. 面向两个智能体的仪表盘 {#3-a-dashboard-for-two-agents}

LGTM 栈还自带第二个仪表盘 **Agents: Hermes and Claude Code**，由 `scripts/grafana/agents_dashboard.py` 生成。社区仪表盘无法按智能体拆分，而且三分之一的图块只适用于 Claude Code。

![Agents: Hermes and Claude Code](/img/agents-hermes-claude-code.png)

它只读取四个共有指标和 `service_name` 标签。Hermes 始终为蓝色，Claude Code 始终为橙色。关键数字用统计图块，对比用表格。时间面板显示每个 5 分钟区间内的数量，而不是速率。`Agent` 和 `Model` 变量作用于每个面板。其缓存命中率查询改编自仪表盘 25255。

## 4. 在同一个 Grafana 中接入 Claude Code {#4-claude-code-on-the-same-grafana}

把 Claude Code 指向 LGTM 的 Collector。它的序列带 `service_name="claude-code"`，Hermes 的序列带 `service_name="hermes-agent"`：

```bash
CLAUDE_CODE_ENABLE_TELEMETRY=1 \
OTEL_METRICS_EXPORTER=otlp OTEL_LOGS_EXPORTER=otlp \
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf \
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
OTEL_METRIC_EXPORT_INTERVAL=10000 \
claude
```

也可以把相同的键放在 Claude Code 用户级设置文件的 `"env"` 下；它会忽略项目设置中的导出器变量。Collector 也在 `4317` 上接受 gRPC。无需设置聚合时间性（temporality）。

检查方法：Explore → Prometheus → `sum by (service_name, type) (claude_code_token_usage_tokens_total)` 会列出两个智能体，`type` 取值相同。

## 5. 其他 Claude Code 仪表盘 {#5-other-claude-code-dashboards}

任何基于 Claude Code 指标名称构建的内容都能读取兼容指标：[Anthropic 的监控指南](https://github.com/anthropics/claude-code-monitoring-guide)、[ColeMurray/claude-code-otel](https://github.com/ColeMurray/claude-code-otel) 仪表盘（它固定了 `job="otel-collector"`：去掉该匹配条件，或把 `service.name` 设为匹配的值）、Grafana Cloud 的 *Claude Code* 集成，以及基于点分名称的 Datadog 或 Honeycomb 看板。从 Loki 读取 Claude Code **事件**（`claude_code.api_request` 等）的仪表盘无法使用：Hermes 的日志事件保留自己的名称（[日志事件](/reference/log-events)）。

Prometheus 名称（`claude_code_token_usage_tokens_total` 等）见[指标参考](/reference/metrics#claude-code-metric-name-compatibility)。
