---
sidebar_position: 4
title: "可观测性技能"
description: "hermes_otel:observability 是插件内置的 Hermes 技能：一个终端查询工具，智能体可在聊天中运行它来列出轮次、把 trace 绘制成 span 树、汇总 token 和费用，并从本地存储或任意已配置的后端读取指标和日志。"
---

# 可观测性技能

插件注册了一个 Hermes 技能：`hermes_otel:observability`。有了它，智能体可以在聊天中回答关于自己过去轮次的问题。它能列出最近的轮次、把一个轮次绘制成 span 树、汇总 token 和费用、找出缓慢或失败的工具、读取指标和日志，以及运行只读 SQL。它读取本地存储或任意具有查询适配器的已配置后端。

插件技能只在请求时加载，因此该技能不在 `<available_skills>` 目录中。可以按名称请求它，也可以直接提问：

```text
Load hermes_otel:observability and show me the tree of my last turn.
Why was my last turn slow?
What did this session cost?
How often was the deployer skill loaded this week?
```

`discovery_prompt: true` 会在每个系统提示词中加入一行提示，让模型在被问到过去的行为时自行使用该技能。它默认关闭，因为它会改变模型每个轮次看到的内容。

## 智能体运行什么 {#what-the-agent-runs}

该技能在其 `SKILL.md` 旁附带一个脚本 `scripts/otel.py`。Hermes 会展开技能文本中的 `${HERMES_SKILL_DIR}`，因此智能体得到一条可用其终端工具运行的命令：

```bash
python3 ${HERMES_SKILL_DIR}/scripts/otel.py trace last
```

你也可以自己运行该脚本。默认安装下它位于 `~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py`。读取本地存储只需要 Python 3。使用 `--source` 查询后端还需要 `PyYAML`，Hermes 会随插件一起安装它。

| 命令 | 显示内容 |
|---|---|
| `status` | Hermes home 和配置档（profile）、本地存储的路径和占用、配置文件、每个后端以及能否查询 |
| `traces` | 最近的轮次，每个一行：时间、根、会话、模型、耗时、token、费用、span、状态 |
| `trace last` · `trace last-2` · `trace <id>` | 以 span 树显示一个轮次，带有耗时、瀑布条和每个 span 的摘要。trace id 的唯一前缀（4 个或更多字符）即可 |
| `span <span-id>` | 一个 span 的所有属性 |
| `sessions` | 每个会话一行：轮次、span、工具调用、错误、token、费用、首次和末次时间 |
| `stats` | 时间窗口内的汇总：轮次、会话、错误、token、费用，每个模型和每个工具各一张表、加载的技能、审批、最慢的轮次 |
| `metrics [name]` | 有数据的指标，或某个指标按分组和按时间桶的汇总 |
| `logs` | 日志记录和结构化事件（`⚡` 标记事件）。筛选：级别、logger、文本、trace、会话、`--event <name>`、`--events-only`。`--follow` 打印本地存储中的新记录 |
| `sql "<select …>"` | 对本地存储运行只读 SQL |
| `mcp-config` | 针对 Jaeger 或 Tempo 条目的 [opentelemetry-mcp](/configuration/mcp-query-server) 配置：`mcp_servers:` 块、`hermes mcp add` 命令、Claude Code 和 Cursor 的配置片段。`--apply` 会运行 `hermes mcp add`（`--force` 覆盖已有配置） |
| `old-store` | 查找 hermes-otel 1.x 留下的存储文件（`hermes_otel_live.db`），2.0 不再读取或清理它；`--delete` 删除它，`--path <file>` 检查自定义位置 |

常用选项：

- 每个命令都支持 `--json`。
- `--since 30m|2h|3d|1w|<ISO time>` 和 `--until` 设置时间窗口。`--limit` 限制行数。
- `--source <backend name or type>` 查询后端而不是本地存储。
- `--db <file>` 读取 `$HERMES_HOME/hermes_otel_local.db` 以外的本地存储。
- `traces` 的筛选：`--session`、`--status error`、`--model`、`--tool`、`--name`、`--text`、`--min-duration`（毫秒）。`stats` 接受 `--session`。
- `trace` 增加 `--attrs`（所有属性）、`--io`（采集的输入和输出，按 `--io-chars` 截断）、`--width` 和 `--no-bars`。

轮次运行期间，`trace last` 指向该轮次；它的根 span 在轮次结束时才到达。`last-2` 是上一个轮次。

## 树的样子 {#what-a-tree-looks-like}

来自[对等测试工具](/development/parity)的一个真实轮次（`skill-use` 场景：加载一个技能，然后运行两条命令）：

```text
$ python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py trace d5ba5e2ade5a
trace d5ba5e2ade5a1593732337450ea61f82 · source local · 2026-12-14 01:35:26 UTC · session local-cb214ab0b219ebe03bc4c3845047db0efddaea08af17033ff5cbc35ac102d86d · model nvidia/nemotron-3.5-lightning-30b-a3b

invoke_agent hermes.session                              4.33 s  ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇
    ↳ turn 1 · 25,626 tok · cli
└── hermes.turn                                          4.33 s  ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇
        ↳ turn 1 · 2 tools · 3 api calls · completed · cli
    ├── hermes.logical_llm_call                          868 ms  ▇▇▇               nvidia
    │   └── chat nvidia/nemotron-3.5-lightning-30b-…     824 ms  ▇▇▇
                ↳ 8,115 → 90 tok · 61 reasoning · 6,336 cached · tool_calls · 1 tool calls
    ├── execute_tool skill_view                          105 ms     ▇              completed
    ├── hermes.skill cmp-inventory-report                3.30 s     ▇▇▇▇▇▇▇▇▇▇▇▇
            ↳ skill_view · completed
    ├── hermes.logical_llm_call                          1.38 s     ▇▇▇▇▇          nvidia
    │   └── chat nvidia/nemotron-3.5-lightning-30b-…     1.34 s     ▇▇▇▇▇
                ↳ 8,488 → 171 tok · 69 reasoning · 6,336 cached · tool_calls · 2 tool calls
    ├── execute_tool terminal                            1.18 s           ▇▇▇▇
            ↳ completed · wc -l < orders.csv
    ├── execute_tool terminal                             89 ms               ▇
            ↳ completed · head -1 orders.csv
    └── hermes.logical_llm_call                          561 ms               ▇▇   nvidia
        └── chat nvidia/nemotron-3.5-lightning-30b-…     529 ms               ▇▇
                ↳ 8,719 → 43 tok · 33 reasoning · 8,448 cached · stop
── 12 spans · 4.33 s · 25,626 tokens
```

摘要列的内容取决于 span 类型：

| span | 摘要 |
|---|---|
| `invoke_agent hermes.session`、`hermes.turn` | 轮次编号、工具和 API 调用次数、轮次的 token 和费用（只在根上统计一次）、最终状态、平台 |
| `hermes.logical_llm_call` | 提供方、消息数量 |
| `chat <model>` | 输入 → 输出 token、推理和缓存 token、费用、结束原因、工具调用、重试 |
| `execute_tool <tool>` | 结果、命令或目标、阻止它的原因 |
| `hermes.approval <pattern>` | 所做的选择和决定者、超时 |
| 子智能体的 `invoke_agent hermes.session` | 角色、状态、目标 |
| `hermes.skill <name>` | 加载方式 |

状态为 `ERROR` 的 span 在其行末显示 `ERROR: <message>`。放不下的摘要会在下一行继续。

## 数据源 {#sources}

**[本地存储](/configuration/local-store)** 是默认数据源。它默认开启，保存插件产生的每个 span（无论有没有后端），上限由 `local_store.max_rows` 和 `local_store.retention_hours` 决定。Hermes Desktop 读取同一个文件。

**已配置的后端**（`--source phoenix`，或条目的 `name:`）通过与 Hermes Desktop 相同的适配器读取。[查询适配器表](/reference/query-api#which-backends-can-the-views-query)列出了哪些后端提供 trace、指标和日志。后端条目的[模式](/configuration/read-write-modes)必须允许读取。`status` 显示每个后端能提供什么。

## SQL 应急通道 {#the-sql-escape-hatch}

本地存储只有一张表：`events`。

- `kind` 为 `span`、`metric` 或 `log`。
- `data` 以 JSON 保存完整记录，属性位于 `$.attributes` 下。
- `ts`、`trace_id`、`span_id`、`parent_span_id`、`session_id`、`name`、`status`、`start_ns`、`end_ns`、`duration_ms`、`level`、`logger` 和 `value` 从 `data` 中复制出来，用于快速筛选。

文件以只读方式打开。只运行 `SELECT`、`WITH`、`EXPLAIN` 和 `PRAGMA` 语句。

```bash
otel.py sql "select name, json_extract(data, '\$.attributes.\"hermes.tool.outcome\"') as outcome, count(*) \
             from events where kind='span' and name like 'execute_tool %' group by 1, 2"
```

## 技能如何指导智能体 {#how-the-skill-guides-the-agent}

技能文本还告诉智能体如何工作：

- 先运行 `status` 了解时间窗口。
- 给出每个计数时，同时给出时间窗口、轮次数量和确切的筛选条件。
- 先检查一个 trace，再做汇总。
- `hermes.skill <name>` span 只证明技能被加载，不证明做出了决策。
- 不要在大量 span 中倾倒完整的提示词。
- 后端有延迟。进程退出后，Prometheus 风格的指标会变为过期。
- 除非开启了 `logs.capture` 或 `logs.events.enabled`，否则 `logs` 为空。

## 限制 {#limits}

- 脚本只显示插件记录下来的内容。使用 `content_capture: off` 时，`--io` 和 `span` 不显示提示词或工具输出。使用 `preview` 时，显示截断后的文本。
- 本地存储有容量上限。更早的历史请查询后端。
- 没有查询适配器的后端类型会被 `status` 列为不可查询。请使用它自己的界面。
