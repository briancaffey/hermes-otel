---
sidebar_position: 3
title: "本地存储"
description: "插件保存最近 span、指标和日志的 SQLite 文件：它在哪里、如何写入、开销多少，以及何时关闭它。"
---

# 本地存储 {#local-store}

本地存储是本机上的一个 SQLite 文件。它保存插件最近产生的 span、指标和日志记录。[Hermes Desktop](/desktop)、[Web 仪表盘](/dashboard)（Hermes 已弃用）和[可观测性技能](/skill)的 `otel.py` 都读取它，因此无需后端即可使用。默认开启。

在 Hermes Desktop 中，它是数据源选择器里的 **Local store** 项。**About** 视图显示它的路径和行数：

![The About view: the local store and two Phoenix entries with their modes](/img/desktop/about.png)

## 设置 {#settings}

```yaml
local_store:
  enabled: true          # false：不打开也不写入任何文件
  path: ""               # 默认 $HERMES_HOME/hermes_otel_local.db
  max_rows: 1000         # 每个信号
  retention_hours: 168   # 0：只受行数上限约束
  mode: read_write       # 未设置：使用顶层 mode；见读写模式
  log_min_level: INFO    # 存储中保留的最低日志级别
```

- `local_store: false` 是 `enabled: false` 的简写。
- 每个键都有对应的环境变量：`HERMES_OTEL_LOCAL_STORE_ENABLED`、`_PATH`、`_MAX_ROWS`、`_RETENTION_HOURS`、`_MODE`、`_LOG_MIN_LEVEL`。
- `mode` 遵循[读写模式](/configuration/read-write-modes)。`read_only` 让读取方可以打开文件，同时不写入任何内容。
- 1.x 的 `dashboard_live*` 键和 `HERMES_OTEL_DASHBOARD_LIVE*` 变量仍然生效，并记录一条指明替代项的警告；两者同时设置时以 2.0 的名称为准。留在磁盘上的 1.x 数据库不会被清理：见[旧数据库](/guides/migrating-to-2#the-old-database)。

## 文件位置 {#where-the-file-is}

默认是 `$HERMES_HOME/hermes_otel_local.db`，每个 Hermes home 一个文件。每个配置档（profile）各有一个。文件以 `0600` 权限创建，因为它可能包含完整的提示词和回复。

网关写入该文件。提供插件 API 的进程打开同一文件来读取。

## 上限 {#limits}

| 上限 | 值 |
|---|---|
| 每个信号的行数 | `max_rows`。span、指标和日志分别裁剪，因此繁忙的 logger 不会挤掉 span。 |
| 主机样本（CPU、GPU） | 200 行，单独的上限 |
| 时长 | 早于 `retention_hours` 的行被删除。 |

该存储是最近活动的缓冲区，而不是历史记录。需要历史记录请配置后端。

## 如何写入 {#how-it-is-fed}

存储与后端位于同一管道中，经过同样的过滤器。span 使用与后端相同的处理（`redact_span`）进行脱敏，因此存储和每个后端保存相同的文本。

| 信号 | 加入管道的位置 | 在产生数据的线程上 | 在写入线程上 |
|---|---|---|---|
| span | 一个 span 处理器，在添加 `common_attributes` 之后。成功的 MCP `ping` span 被过滤掉。 | 一次入队追加 | 脱敏、转换为行、JSON |
| 指标 | `record_metric`，与 OTLP 仪器并列，使用 OTLP 名称 | 一个 dict，一次追加 | JSON |
| 日志 | 一个日志处理器，在补充信息和脱敏之后，从 `local_store.log_min_level` 起 | 一个 dict，一次追加 | JSON |

写入线程每 0.25 s 提交一次排队的行，或在排队达到 64 行时立即提交。根 span 结束时，队列在调用线程上提交。这样可以保留一次性 `hermes -z` 运行的最后一个轮次，因为它退出时不执行 `atexit`。提交失败时最多保留 5000 行供下次尝试。

## 开销 {#what-it-costs}

`scripts/bench_local_store.py` 每种情况结束 10 000 个 span，并为每次 `span.end()` 计时。该调用在智能体的线程上运行所有 span 处理器。每个 span 有 14 个属性，其中两个是 400 字符的字符串。运行三次，Python 3.13.2，Apple 芯片 Mac：

```bash
uv run python scripts/bench_local_store.py --spans 10000
```

| 情况 | 中位数 µs | p99 µs |
|---|---|---|
| 无处理器 | 2.2–3.1 | 5.0–12.0 |
| 仅本地存储 | 6.2–10.5 | 20.0–125.2 |
| 仅 OTLP 批处理器 | 5.7–8.1 | 17.6–132.2 |
| 本地存储和 OTLP 批处理 | 11.1–14.1 | 57.9–302.2 |
| 每个数据点 `add_metric` | 3.6–3.7 | 26.9–54.0 |

带存储时一次 span 结束的开销大约等于 OTLP 批处理入队的开销。转换工作仍然发生，只是在写入线程上。在繁忙的机器上数值会相差约两倍，p99 会增大，因为写入线程要争夺 GIL。

## 与后端的区别 {#how-it-differs-from-a-backend}

后端是一个 OTLP 端点。插件通过网络向它导出，读取方通过适配器查询它。本地存储是一个文件，插件直接写入，读取方直接打开。因此它不是 `backends:` 中的一项。

它报告与后端相同的状态字段（enabled、mode、信号、行数、大小、路径）。在 `GET /settings`、`GET /about` 和 About 视图中，它列在所有目的地的第一位。

## 何时关闭 {#when-to-turn-it-off}

- 你只从后端读取，不希望磁盘上有额外内容。
- home 位于只读或网络文件系统上，SQLite 锁不可靠。
- 你希望每次 span 结束的开销最小（见上文）。

存储关闭且没有后端时，插件无处可写，不注册任何钩子。
