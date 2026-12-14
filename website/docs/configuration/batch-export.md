---
sidebar_position: 11
title: "Batch export tuning"
description: "Tune the BatchSpanProcessor — queue size, flush cadence, batch size, export timeout — for high-throughput deployments."
---

# Batch export tuning

Ending a span only puts it on a queue; nothing waits on the network. Each backend has its own `BatchSpanProcessor`, with its own queue and worker thread. The defaults suit one user. Tune them only when `debug.log` shows drops or traces arrive late.

## Settings

| Setting | Default | Env var |
|---|---|---|
| `span_batch_max_queue_size` | 2048 | `HERMES_OTEL_SPAN_BATCH_MAX_QUEUE_SIZE` |
| `span_batch_schedule_delay_ms` | 1000 | `HERMES_OTEL_SPAN_BATCH_SCHEDULE_DELAY_MS` |
| `span_batch_max_export_batch_size` | `null`: 512, or 64 when `content_capture` is `full` (the default) | `HERMES_OTEL_SPAN_BATCH_MAX_EXPORT_BATCH_SIZE` |
| `span_batch_export_timeout_ms` | 30000 | `HERMES_OTEL_SPAN_BATCH_EXPORT_TIMEOUT_MS` |
| `force_flush_on_session_end` | `true` | `HERMES_OTEL_FORCE_FLUSH_ON_SESSION_END` |
| `force_flush_wait_ms` | 1500 | `HERMES_OTEL_FORCE_FLUSH_WAIT_MS` |

A batch size above the queue size is lowered to the queue size. An out-of-range value (a `0` queue, a negative timeout) falls back to the default. Both log a warning.

The values are shared by every backend; the queues are not. A slow backend drops from its own queue only.

## How it works

```text
span.end() → [queue, up to 2048 spans] → worker (wakes every 1s) → batch (up to 64 or 512) → OTLP request
```

The worker also wakes early when a full batch is waiting. When the queue is full, each new span pushes out the oldest one and the SDK logs a warning.

## Lost spans

The symptom is fewer traces than expected and `Queue full, dropping …` in `debug.log`. Fixes, most likely first:

| Cause | Change |
|---|---|
| The backend is slower than span production | Sample, or raise `span_batch_max_queue_size` (e.g. `8192`) to absorb bursts |
| Spans pile up between ticks | Lower `span_batch_schedule_delay_ms` (e.g. `250`) |
| Each tick drains less than arrives | Raise `span_batch_max_export_batch_size` (e.g. `1024`) |

## Traces arrive late

The worst-case delay is `schedule_delay_ms` + `export_timeout_ms` + network. Lower `span_batch_schedule_delay_ms` to export sooner.

`force_flush_on_session_end` matters most. At `on_session_end` it flushes every backend's spans, then metrics and logs, so the trace appears just after the turn ends.

- The flush runs on a background thread, with a 500 ms timeout per backend.
- A turn that ends while a flush is queued does not queue another.
- The turn waits at most `force_flush_wait_ms` for the flush. An unreachable collector costs a turn no more than that.
- A one-shot `hermes -z` run exits without `atexit`. This flush is its only export. `force_flush_wait_ms: 0` can lose that run's telemetry.

## Slow shutdown

On a graceful exit, the `atexit` handler ends open spans, flushes each backend (2 s per span processor) and shuts the processors down. An export in flight to an unreachable backend can hold the exit for up to `span_batch_export_timeout_ms`. Lower it (e.g. `5000`) to lose buffered spans rather than wait.

A hard crash (SIGKILL, OOM) skips `atexit`. Spans still queued are lost.

## Logs

Each log-capable backend has its own `BatchLogRecordProcessor`, tuned under `logs:`:

```yaml
logs:
  batch:
    schedule_delay_ms: 1000        # export tick
    max_queue_size: 2048           # queued records before the oldest are dropped
    max_export_batch_size: 512     # records per POST
    export_timeout_ms: 30000       # per-export timeout
  max_attribute_length: 4096       # longest exported string attribute
```

A backend's log filter runs before its queue, so a record it does not accept takes no place. The local store is not batched by the SDK: it commits every 250 ms or every 64 rows. Logs are flushed on the same turn-end and `atexit` paths as spans.

## Checking

With `HERMES_OTEL_DEBUG=true`, each export writes one line to `$HERMES_HOME/plugins/hermes_otel/debug.log`:

```text
export Phoenix: 487 span(s) -> SUCCESS
export Langfuse: 487 span(s) -> FAILURE
export Phoenix logs: N record(s) -> SUCCESS
[sdk] opentelemetry.sdk._shared_internal WARNING: Queue full, dropping …
```

Nothing is printed to stdout. See [Debug logging](/development/debug-logging).
