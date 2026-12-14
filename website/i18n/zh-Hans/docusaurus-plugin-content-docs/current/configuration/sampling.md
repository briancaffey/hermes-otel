---
sidebar_position: 10
title: "采样"
description: "如何对一部分 trace 采样：使用 ParentBased(TraceIdRatioBased)，始终看到完整的 trace，不会是残缺的。"
---

# 采样 {#sampling}

采样随机保留一部分 trace（链路追踪），在导出前丢弃其余部分。

```yaml
sample_rate: 0.25   # 保留 25% 的 trace
```

或 `HERMES_OTEL_SAMPLE_RATE=0.25`。

| 值 | 效果 |
|---|---|
| 未设置或 `null`（默认） | AlwaysOn：保留所有 trace |
| `0.0` 到 `1.0` | 保留的 trace 比例 |
| `0.0` | 没有 trace。与 `enabled: false` 不同，钩子仍会运行，指标仍会记录 |
| 超出 `0.0`–`1.0` | 一条警告，然后按 `null` 处理 |

## 只保留完整的 trace {#whole-traces-only}

采样器是 [`ParentBased(TraceIdRatioBased(rate))`](https://opentelemetry.io/docs/specs/otel/trace/sdk/#parentbased)。由根 span 根据其 trace ID 决定。所有后代都跟随根 span。因此一个 trace 要么完整到达后端，要么完全不到达。

当根 span 加入外部 trace 时（`HERMES_OTEL_TRACEPARENT`，见 [`remote_parent`](/configuration/yaml#joining-an-outer-trace-and-the-startup-probe)），由外部 span 的 sampled 标志决定，而不是比例。

## 建议的比例 {#suggested-rates}

| 情况 | 比例 |
|---|---|
| 本地开发、预发布环境 | `null` |
| 低于 1 轮次/s | `null` 或 `0.5` |
| 1–10 轮次/s | `0.1` – `0.25` |
| 高于 10 轮次/s | `0.01` – `0.05` |

插件在根 span 开始时做决定。它无法做到"以低比例采样但保留所有错误"；那需要在 [OTel Collector](/backends/collector) 中做尾部采样。

## 指标不采样 {#metrics-are-not-sampled}

采样只影响 span。指标始终记录，因此计数和总量保持正确。

## 检查 {#checking-it}

Hermes Desktop 的 Settings 视图显示生效的 `sample_rate` 及其设置来源。插件不记录每个 span 的决定。请比较你运行的轮次和后端中的 trace。本地存储也只保存被采样的 trace。
