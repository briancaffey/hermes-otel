---
sidebar_position: 10
title: "Sampling"
description: "How to sample a fraction of traces — ParentBased(TraceIdRatioBased) so you always see whole traces, never partials."
---

# Sampling

Sampling keeps a random fraction of traces and drops the rest before export.

```yaml
sample_rate: 0.25   # keep 25% of traces
```

Or `HERMES_OTEL_SAMPLE_RATE=0.25`.

| Value | Effect |
|---|---|
| unset or `null` (default) | AlwaysOn: every trace is kept |
| `0.0` to `1.0` | The fraction of traces kept |
| `0.0` | No traces. Unlike `enabled: false`, hooks still run and metrics are still recorded |
| outside `0.0`–`1.0` | A warning, then `null` |

## Whole traces only

The sampler is [`ParentBased(TraceIdRatioBased(rate))`](https://opentelemetry.io/docs/specs/otel/trace/sdk/#parentbased). The root span decides, from its trace ID. Every descendant follows the root. So a trace reaches the backend whole or not at all.

When the root joins an outer trace (`HERMES_OTEL_TRACEPARENT`, see [`remote_parent`](/configuration/yaml#joining-an-outer-trace-and-the-startup-probe)), the outer span's sampled flag decides instead of the rate.

## Suggested rates

| Situation | Rate |
|---|---|
| Local development, staging | `null` |
| Under 1 turn/s | `null` or `0.5` |
| 1–10 turns/s | `0.1` – `0.25` |
| Over 10 turns/s | `0.01` – `0.05` |

The plugin decides when the root starts. It cannot "keep every error at a low rate"; that needs tail sampling in an [OTel Collector](/backends/collector).

## Metrics are not sampled

Sampling affects spans only. Metrics are always recorded, so counts and totals stay correct.

## Checking it

The Settings view in Hermes Desktop shows the `sample_rate` in force and where it was set. The plugin logs no per-span decision. Compare the turns you ran with the traces in the backend. The local store also holds only sampled traces.
