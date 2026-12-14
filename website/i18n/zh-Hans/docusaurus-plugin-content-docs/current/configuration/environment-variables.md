---
sidebar_position: 3
title: "环境变量"
description: "在哪里设置环境变量，以及它们如何与配置文件组合。"
---

# 环境变量 {#environment-variables}

共有两类：

- **`HERMES_OTEL_<FIELD>`** 覆盖 `hermes_otel.yaml` 的一个字段。例如，`HERMES_OTEL_SAMPLE_RATE` 覆盖 `sample_rate`。
- **后端变量**（`OTEL_PHOENIX_ENDPOINT`、`OTEL_LANGSMITH_API_KEY` 等）选择一个后端。只有当文件中没有 `backends:` 列表时才生效。

厂商自己的变量（例如 `LANGSMITH_API_KEY`）本身不选择任何后端。它只是一个后备值，用于你已通过其 `OTEL_*` 变量或 `backends:` 条目选中的后端。

所有变量都列在[环境变量参考](/reference/env-vars)中。

## 优先级 {#precedence}

对每个字段：`HERMES_OTEL_<FIELD>` → `hermes_otel.yaml` 中的值 → 内置默认值。

| 规则 | 说明 |
|---|---|
| 仅文件 | 映射（`headers`、`global_tags`、`resource_attributes`、`common_attributes`、`log_logger_levels`）和 `backends` 没有环境变量。 |
| 列表 | 以逗号分隔：`HERMES_OTEL_DISABLE_SPANS=approval,skill`。 |
| 布尔值 | `true` / `1` / `yes` / `on` 和 `false` / `0` / `no` / `off`，不区分大小写。 |
| 空值 | 视为未设置。 |
| 错误的值 | 记录一条警告并被忽略。使用文件中的值或默认值。 |

## 在哪里设置 {#where-to-set-them}

使用 `~/.hermes/.env`（命名配置档（profile）则用 `<profile home>/.env`）。Hermes 在启动时加载它：

```
OTEL_PHOENIX_ENDPOINT=http://localhost:6006/v1/traces
OTEL_PROJECT_NAME=hermes-agent
HERMES_OTEL_CONTENT_CAPTURE=preview
HERMES_OTEL_SAMPLE_RATE=0.25
```

Hermes 加载 `.env` 时会**覆盖** shell 中的值。两处都设置的变量取 `.env` 中的值。要在 shell 中试用某个值，先从 `.env` 中删除该行。
