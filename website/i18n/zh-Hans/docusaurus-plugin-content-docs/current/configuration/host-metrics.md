---
sidebar_position: 13
title: "主机与 GPU 指标"
description: "把智能体的轮次和工具调用与其所在机器的 CPU 和 GPU 负载关联起来：以 OTel 指标和 span 属性的形式，发往每个后端。"
---

# 主机与 GPU 指标 {#host--gpu-metrics}

一个需手动开启的采样器，用来判断一次慢的工具调用是工具本身慢还是机器繁忙。它以固定间隔对 Hermes 进程树、主机以及任何 AMD 或 NVIDIA GPU 采样。读数作为指标发往每个接收指标的后端，并作为平均值和峰值属性写到每个 `execute_tool` span 上。它们也会复制到[本地存储](/configuration/local-store)。

**默认关闭。** 每个 Hermes 进程占用一个守护线程。

## 开启 {#turn-it-on}

```yaml
# hermes_otel.yaml
host_metrics: true
host_metrics_gpu: auto          # auto | amd | nvidia | off
host_metrics_interval_ms: 1000  # 采样间隔（下限 50）；短工具调用用 100–250
```

环境变量：`HERMES_OTEL_HOST_METRICS`、`HERMES_OTEL_HOST_METRICS_GPU`、`HERMES_OTEL_HOST_METRICS_INTERVAL_MS`。

启动横幅会确认：`✓ Host metrics sampler on (every 1000 ms, gpu=nvidia)`。没有 GPU 库响应时显示 `gpu=none`。

## 依赖 {#requirements}

| 信号 | 需要 | 说明 |
|---|---|---|
| CPU（进程树 + 主机） | `psutil` | 随 hermes-agent 提供。缺少时：`⚠ host_metrics=true but psutil is not importable`，采样器保持关闭 |
| NVIDIA GPU | `pynvml` | 在 Hermes venv 中 `pip install pynvml`。 |
| AMD GPU | `amdsmi` | 与你的 ROCm 版本匹配（AMD 推荐使用 `/opt/rocm/share/amd_smi` 下的副本）。`rocm-smi` CLI 后备方案覆盖 SR-IOV VF 分区 |

`auto` 先尝试 AMD，再尝试 NVIDIA。设置某个厂商可强制使用它；在没有 GPU 的主机上设为 `off`。

## 指标 {#metrics}

使用语义约定名称，因此现有的主机仪表盘可以直接使用。SDK 在每次采集时（`flush_interval_ms`）读取最新样本。

| 指标 | 仪器 | 单位 | 属性 |
|---|---|---|---|
| `process.cpu.utilization` | gauge | `1` | `cpu.mode` = `user` / `system` |
| `system.cpu.utilization` | gauge | `1` | `cpu.mode` = `user` / `system` |
| `hw.gpu.utilization` | gauge | `1` | `hw.id`（`gpu0`、`gpu1`…）、`hw.vendor` |
| `hw.gpu.memory.usage` | up-down counter | `By` | `hw.id`、`hw.vendor` |
| `hw.power` | gauge | `W` | `hw.id`、`hw.vendor`、`hw.type=gpu` |

利用率是**相对于所有逻辑核心的 0..1 比例**：8 核机器上一个核心满载读数为 `0.125`。`process.cpu.utilization` 覆盖 Hermes **及其所有子进程**（工具子进程、它启动的 MCP 服务器）。外部推理服务器不是子进程，不计入。

## span 属性 {#span-attributes}

每个 `execute_tool` span 携带工具运行期间观测到的负载：

| 属性 | 类型 | 含义 |
|---|---|---|
| `hermes.tool.cpu.utilization.avg` | float 0..1 | 工具运行期间进程树 CPU 的平均值 |
| `hermes.tool.cpu.utilization.peak` | float 0..1 | 最高样本 |
| `hermes.tool.gpu.utilization.avg` | float 0..1 | 主机 GPU 负载的平均值（仅在找到 GPU 时） |
| `hermes.tool.gpu.utilization.peak` | float 0..1 | 最高 GPU 样本 |

CPU 属于工具及其子进程。GPU 是**同一时段主机的负载**，不是工具所占的份额。运行时间短于采样间隔的工具不会获得这些属性。

## 读取 {#reading-it}

Prometheus 风格的后端（LGTM）会加上单位并使用下划线：

```promql
process_cpu_utilization{cpu_mode="user"}
hw_gpu_utilization{hw_id="gpu0"}
hw_power_watts{hw_type="gpu"}
```

Phoenix 只存储 trace（链路追踪）。它显示 span 属性，不显示 gauge。要两者兼有，请添加一个指标后端（LGTM、OpenObserve、SigNoz）。

## 替代方案 {#alternatives}

Collector 的 [`hostmetrics` receiver](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/receiver/hostmetricsreceiver) 发出相同的 `process.*` / `system.*` 指标。NVIDIA 的 [DCGM exporter](https://github.com/NVIDIA/dcgm-exporter) 对 GPU 的覆盖更细。开启 `host_metrics` 时，插件会设置 `host.name` 资源属性（可在 `resource_attributes` 下覆盖），以便这些序列与其 trace 关联。只有进程内采样器能把每个工具的负载写到 span 上。
