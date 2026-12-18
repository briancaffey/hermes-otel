---
sidebar_position: 13
title: "Host & GPU metrics"
description: "Correlate an agent's turns and tool calls with CPU and GPU load on the machine it runs on — as OTel metrics and span attributes, on every backend."
---

# Host & GPU metrics

An opt-in sampler that shows whether a slow tool call was the tool or a busy machine. It samples the Hermes process tree, the host, and any AMD or NVIDIA GPU at a fixed interval. The readings go out as metrics to every backend that takes metrics, and as average and peak attributes on each `execute_tool` span. They are also copied into the [local store](/configuration/local-store).

**Off by default.** It costs one daemon thread per Hermes process.

## Turn it on

```yaml
# hermes_otel.yaml
host_metrics: true
host_metrics_gpu: auto          # auto | amd | nvidia | off
host_metrics_interval_ms: 1000  # sampling cadence (floor 50); 100–250 for short tool calls
```

Env vars: `HERMES_OTEL_HOST_METRICS`, `HERMES_OTEL_HOST_METRICS_GPU`, `HERMES_OTEL_HOST_METRICS_INTERVAL_MS`.

The startup banner confirms it: `✓ Host metrics sampler on (every 1000 ms, gpu=nvidia)`. It says `gpu=none` when no GPU library answered.

## Requirements

| Signal | Needs | Notes |
|---|---|---|
| CPU (process tree + host) | `psutil` | Ships with hermes-agent. Without it: `⚠ host_metrics=true but psutil is not importable`, and the sampler stays off |
| NVIDIA GPU | `pynvml` | `pip install pynvml` into the Hermes venv. |
| AMD GPU | `amdsmi` | Match your ROCm version (AMD recommends the copy under `/opt/rocm/share/amd_smi`). A `rocm-smi` CLI fallback covers SR-IOV VF partitions |

`auto` tries AMD, then NVIDIA. Set a vendor to force it, or `off` on a host without a GPU.

## Metrics

Semantic-convention names, so existing host dashboards apply. The SDK reads the latest sample at each collection (`flush_interval_ms`).

| Metric | Instrument | Unit | Attributes |
|---|---|---|---|
| `process.cpu.utilization` | gauge | `1` | `cpu.mode` = `user` / `system` |
| `system.cpu.utilization` | gauge | `1` | `cpu.mode` = `user` / `system` |
| `hw.gpu.utilization` | gauge | `1` | `hw.id` (`gpu0`, `gpu1`…), `hw.vendor` |
| `hw.gpu.memory.usage` | up-down counter | `By` | `hw.id`, `hw.vendor` |
| `hw.power` | gauge | `W` | `hw.id`, `hw.vendor`, `hw.type=gpu` |

Utilization is a **0..1 ratio over all logical cores**: one busy core on an 8-core machine reads `0.125`. `process.cpu.utilization` covers Hermes **and every child process** (tool subprocesses, MCP servers it started). An external inference server is not a child and is not counted.

## Span attributes

Each `execute_tool` span carries the load seen while the tool ran:

| Attribute | Type | Meaning |
|---|---|---|
| `hermes.tool.cpu.utilization.avg` | float 0..1 | Mean process-tree CPU during the tool |
| `hermes.tool.cpu.utilization.peak` | float 0..1 | Highest sample |
| `hermes.tool.gpu.utilization.avg` | float 0..1 | Mean host GPU load (only when a GPU was found) |
| `hermes.tool.gpu.utilization.peak` | float 0..1 | Highest GPU sample |

CPU belongs to the tool and its children. GPU is the **host's load at the same time**, not the tool's share. A tool shorter than the sampling interval gets no attributes.

## Reading it

Prometheus-style backends (LGTM) add the unit and use underscores:

```promql
process_cpu_utilization{cpu_mode="user"}
hw_gpu_utilization{hw_id="gpu0"}
hw_power_watts{hw_type="gpu"}
```

Phoenix stores traces only. It shows the span attributes, not the gauges. Add a metrics backend (LGTM, OpenObserve, SigNoz) for both.

## Alternatives

The Collector's [`hostmetrics` receiver](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/receiver/hostmetricsreceiver) emits the same `process.*` / `system.*` metrics. NVIDIA's [DCGM exporter](https://github.com/NVIDIA/dcgm-exporter) covers GPUs in more detail. With `host_metrics` on, the plugin sets the `host.name` resource attribute (override it under `resource_attributes`) so those series join its traces. Only the in-process sampler can put the per-tool load on the span.
