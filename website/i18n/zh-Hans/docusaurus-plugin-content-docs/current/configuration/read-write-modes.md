---
sidebar_position: 4
title: "读写模式"
description: "向目的地导出、从它读取，或两者兼有：顶层、按后端、按信号以及本地存储的 mode 键。"
---

# 读写模式 {#read-and-write-modes}

每个目的地都有一个**模式**。目的地是指[本地存储](/configuration/local-store)或 `backends:` 中的一个条目。"写"表示插件向那里导出某种信号。"读"表示 Hermes Desktop、Web 仪表盘（Hermes 已弃用）、`otel.py` 和 MCP 查询配置可以读取它。

| 模式 | 写入 | 读取 |
|---|---|---|
| `read_write`（默认） | 是 | 是，如果有读取适配器 |
| `write_only` | 是 | 否 |
| `read_only` | 否 | 是，如果有读取适配器 |
| `off` | 否 | 否 |

只有带查询适配器的后端类型可以读取。见[视图可以查询哪些后端](/reference/query-api#which-backends-can-the-views-query)。

Desktop 的数据源选择器只列出可读的目的地。不是 `read_write` 的条目会显示其模式：

![The source picker: the local store, a read-write Phoenix and a read-only Phoenix entry](/img/desktop/source-picker.png)

## 在哪里设置 {#where-to-set-it}

```yaml
mode: read_write              # 所有目的地的默认值（HERMES_OTEL_MODE）

local_store:
  mode: read_only             # 读取已有文件，不写入任何内容

backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
    mode: write_only          # 该条目的模式
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    traces: read_only         # 按信号：read_write、write_only、read_only 或 off
    metrics: write_only
    logs: off                 # 或 false：既不写入也不读取
```

最具体的值优先：条目的按信号值，然后是条目的 `mode`，然后是顶层 `mode`。`signals: {traces: read_only, metrics: write_only}` 是同一个按信号开关的映射写法。

### 布尔值 {#booleans}

凡是接受模式的地方都可以用布尔值：顶层、`local_store.mode`、条目的 `mode`、信号键。

| 值 | 含义 |
|---|---|
| `false`，或 YAML 中不加引号的 `off` | `off`：既不写入也不读取 |
| `true`，或 YAML 中不加引号的 `on` | 保持原本适用的模式（顶层为 `read_write`） |

因此 `traces: false` 关闭 trace（链路追踪）。只用于查询的条目，请写 `mode: read_only` 或 `traces: read_only`。

后端类型默认不接受的信号（大多数类型的 `logs`），只有当条目用 `true` 或某个写入模式显式指定时才会写入。

## 不写入任何内容时 {#when-nothing-is-written}

当所有目的地都是 `read_only` 或 `off` 时，插件不构建导出管道，也不注册钩子。它不创建 span、指标仪器或日志处理器。读取方仍然可用。启动日志显示 `nothing to write (every destination is read_only or off)`。

## 三种常见配置 {#three-common-setups}

**插件写入并读取。** 这是默认情况：

```yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
```

**NeMo Relay 写入，插件读取。** Relay 导出 trace。安装 hermes-otel 只是为了在 Hermes Desktop 中读取它们。指定 Relay 写入时使用的项目和服务：

```yaml
mode: read_only
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
    project_name: cmp-nemo-relay     # Relay 的 openinference.project.name
    service_name: nemo-relay-arm     # Relay 的 service_name
```

Relay 的根 span 没有模型、token 总数、提示词或回答。读取方从 trace 的模型调用中获取它们（`llm.model_name`、`llm.token_count.*`、`input.value`、`output.value`）。这样 Relay 的 trace 在列表中看起来与 hermes-otel 写入的一样：

![Relay-written traces in a read-only Phoenix entry, read through the plugin in Hermes Desktop](/img/desktop/relay-read.png)

要自动把 Relay 自己的导出器添加为 `read_only` 条目，设置 `relay_config: true`。见 [Relay 与 hermes-otel 并行使用](/guides/nemo-relay#configuring-backends-relay-and-hermes-otel-side-by-side)。

**插件只写入。** 在没有读取方的主机上使用：

```yaml
mode: write_only
backends:
  - type: otlp
    endpoint: http://collector:4318/v1/traces
```
