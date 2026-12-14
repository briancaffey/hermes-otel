---
sidebar_position: 3
title: "轮次摘要"
description: "汇总在 hermes.turn span 上的轮次级属性，仪表盘无需跨子 span 做 JOIN。"
---

# 轮次摘要

在 `on_session_end` 时，插件把轮次的摘要加到 `hermes.turn` span 上。有了它，关于一个轮次的问题只需过滤一个 span，而不必跨其子 span 做关联。

| 属性 | 类型 | 含义 |
|---|---|---|
| `hermes.turn.tool_count` | int | 调用过的不同工具名的数量 |
| `hermes.turn.tools` | string | 不同的工具名，排序后以逗号分隔 |
| `hermes.turn.tool_targets` | string | 不同的文件路径和 URL，以 `\|` 分隔，按首次出现的顺序 |
| `hermes.turn.tool_commands` | string | 不同的 shell 命令，以 `\|` 分隔，按首次出现的顺序 |
| `hermes.turn.tool_outcomes` | string | 不同的工具结果，排序后以逗号分隔 |
| `hermes.turn.skill_count` | int | 推断出的不同技能的数量 |
| `hermes.turn.skills` | string | 不同的技能名，排序后以逗号分隔 |
| `hermes.turn.api_call_count` | int | 轮次中主循环的 `pre_api_request` 调用数；辅助调用记在 `hermes.turn.auxiliary.*` 中 |
| `hermes.turn.final_status` | string | 轮次如何结束（见下文） |

- 空值不写入：没有工具调用的轮次没有 `hermes.turn.tool_count`。
- 每个字符串上限 500 个字符，被截断时以 `...` 结尾。过长的目标和命令列表会丢掉最后的条目；每个 `execute_tool` span 上仍有各自的值。
- 去重按字符串精确匹配（不忽略大小写）。

示例：

| 问题 | 在 `hermes.turn` 上的过滤条件 |
|---|---|
| 哪些轮次碰过 `credentials.json`？ | `hermes.turn.tool_targets CONTAINS "credentials.json"` |
| 哪些轮次运行过 `rm`？ | `hermes.turn.tool_commands CONTAINS "rm"` |
| 哪些轮次失败了？ | `hermes.turn.final_status = "failed"` 或 `hermes.turn.tool_outcomes CONTAINS "error"` |

## `final_status` {#final_status}

| 值 | 含义 | Span 状态 |
|---|---|---|
| `completed` | 轮次正常结束（`on_session_end`） | `OK` |
| `interrupted` | 用户中止了轮次（Ctrl-C、`/stop` 等） | `OK` |
| `incomplete` | 轮次结束时没有最终回答 | `ERROR` |
| `failed` | Hermes 报告了失败，或所有 API 尝试都失败（见下文） | `ERROR`，带 `error.type` |
| `timed_out` | [孤儿清理](/architecture/orphan-sweep)关闭了该轮次 | `OK` |
| `finalized` / `reset` | `on_session_finalize` / `on_session_reset` 关闭了一个仍打开的轮次 | `OK` |

错误率组件读取的是 span 状态，因此中断和清理不计为错误。

**所有 API 尝试都失败的轮次。** 当提供商无法访问时，Hermes 为每次尝试触发 `api_request_error`，但不会触发 `post_llm_call` 或 `on_session_end`。轮次由最先发生的事件关闭：`on_session_finalize`（CLI 退出）、孤儿清理，或网关中该会话的下一个轮次。它以 `ERROR`、`final_status=failed`、`hermes.session.failed=true` 和最后一次尝试的 `error.type` 关闭轮次及其会话 span。下一个轮次开始自己的 trace（链路追踪）。
