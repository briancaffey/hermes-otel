---
sidebar_position: 11
title: "批量导出调优"
description: "为高吞吐部署调整 BatchSpanProcessor：队列大小、刷新节奏、批大小、导出超时。"
---

# 批量导出调优 {#batch-export-tuning}

结束一个 span 只是把它放入队列；不会等待网络。每个后端有自己的 `BatchSpanProcessor`，带有独立的队列和工作线程。默认值适合单个用户。只有当 `debug.log` 显示丢弃或 trace（链路追踪）到达较晚时才需要调整。

## 设置 {#settings}

| 设置 | 默认值 | 环境变量 |
|---|---|---|
| `span_batch_max_queue_size` | 2048 | `HERMES_OTEL_SPAN_BATCH_MAX_QUEUE_SIZE` |
| `span_batch_schedule_delay_ms` | 1000 | `HERMES_OTEL_SPAN_BATCH_SCHEDULE_DELAY_MS` |
| `span_batch_max_export_batch_size` | `null`：512；当 `content_capture` 为 `full`（默认）时为 64 | `HERMES_OTEL_SPAN_BATCH_MAX_EXPORT_BATCH_SIZE` |
| `span_batch_export_timeout_ms` | 30000 | `HERMES_OTEL_SPAN_BATCH_EXPORT_TIMEOUT_MS` |
| `force_flush_on_session_end` | `true` | `HERMES_OTEL_FORCE_FLUSH_ON_SESSION_END` |
| `force_flush_wait_ms` | 1500 | `HERMES_OTEL_FORCE_FLUSH_WAIT_MS` |

大于队列大小的批大小会被降为队列大小。超出范围的值（队列为 `0`、超时为负数）回退到默认值。两种情况都会记录警告。

这些值由所有后端共享；队列不共享。慢的后端只从自己的队列中丢弃。

## 工作原理 {#how-it-works}

```text
span.end() → [queue, up to 2048 spans] → worker (wakes every 1s) → batch (up to 64 or 512) → OTLP request
```

当有一个满批等待时，工作线程也会提前唤醒。队列满时，每个新 span 会挤出最旧的一个，SDK 记录一条警告。

## 丢失 span {#lost-spans}

症状是 trace 少于预期，并且 `debug.log` 中出现 `Queue full, dropping …`。修复方法，按可能性从高到低：

| 原因 | 调整 |
|---|---|
| 后端比 span 产生得慢 | 采样，或调高 `span_batch_max_queue_size`（例如 `8192`）以吸收突发 |
| span 在两次触发之间堆积 | 调低 `span_batch_schedule_delay_ms`（例如 `250`） |
| 每次触发清空的少于到达的 | 调高 `span_batch_max_export_batch_size`（例如 `1024`） |

## trace 到达较晚 {#traces-arrive-late}

最坏情况下的延迟是 `schedule_delay_ms` + `export_timeout_ms` + 网络。调低 `span_batch_schedule_delay_ms` 可更早导出。

`force_flush_on_session_end` 最重要。在 `on_session_end` 时，它刷新每个后端的 span，然后是指标和日志，因此 trace 会在轮次结束后很快出现。

- 刷新在后台线程中运行，每个后端超时 500 ms。
- 在已有刷新排队时结束的轮次不会再排一个。
- 轮次最多等待刷新 `force_flush_wait_ms`。不可达的 Collector 让一个轮次多花的时间不超过此值。
- 一次性的 `hermes -z` 运行退出时不执行 `atexit`。这次刷新是它唯一的导出。`force_flush_wait_ms: 0` 可能丢失该次运行的遥测数据。

## 关闭缓慢 {#slow-shutdown}

正常退出时，`atexit` 处理器结束未结束的 span，刷新每个后端（每个 span 处理器 2 s），然后关闭处理器。发往不可达后端的进行中导出最多可让退出等待 `span_batch_export_timeout_ms`。调低它（例如 `5000`），宁可丢失缓冲的 span 也不等待。

硬崩溃（SIGKILL、OOM）会跳过 `atexit`。仍在队列中的 span 会丢失。

## 日志 {#logs}

每个支持日志的后端都有自己的 `BatchLogRecordProcessor`，在 `logs:` 下调整：

```yaml
logs:
  batch:
    schedule_delay_ms: 1000        # 导出触发间隔
    max_queue_size: 2048           # 丢弃最旧记录前可排队的记录数
    max_export_batch_size: 512     # 每次 POST 的记录数
    export_timeout_ms: 30000       # 每次导出的超时
  max_attribute_length: 4096       # 导出的字符串属性的最大长度
```

后端的日志过滤器在其队列之前运行，因此它不接受的记录不占位置。本地存储不经过 SDK 批处理：它每 250 ms 或每 64 行提交一次。日志与 span 走相同的轮次结束和 `atexit` 刷新路径。

## 检查 {#checking}

设置 `HERMES_OTEL_DEBUG=true` 后，每次导出会向 `$HERMES_HOME/plugins/hermes_otel/debug.log` 写一行：

```text
export Phoenix: 487 span(s) -> SUCCESS
export Langfuse: 487 span(s) -> FAILURE
export Phoenix logs: N record(s) -> SUCCESS
[sdk] opentelemetry.sdk._shared_internal WARNING: Queue full, dropping …
```

不会向 stdout 打印任何内容。见[调试日志](/development/debug-logging)。
