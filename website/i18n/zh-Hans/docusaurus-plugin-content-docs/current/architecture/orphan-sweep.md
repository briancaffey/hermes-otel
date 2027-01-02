---
sidebar_position: 5
title: "孤儿 span 清理"
description: "当 on_session_end 从未触发时（例如宿主在轮次中途崩溃后），插件如何清理过期的会话。"
---

# 孤儿 span 清理

如果某个轮次的结束钩子从未触发，它的 span 会一直在内存中保持打开，后端会显示一个永不结束的 trace（链路追踪）。孤儿清理负责关闭这类轮次。在网关这类长时间运行的进程中，它最为重要。

## 工作原理 {#how-it-works}

清理在以下钩子开始时运行：`on_session_start`、`pre_llm_call`、`pre_api_request`、`api_request_error`、`pre_tool_call`、`pre_approval_request`、`subagent_start` 和 `pre_auxiliary_call`。它关闭所有已**空闲** `root_span_ttl_ms`（默认 10 分钟）的轮次。空闲指该会话没有任何 span 开始或结束。一个运行了一小时但持续发起调用的轮次永远不会被清理。子智能体运行期间，子智能体的活动计入父轮次。

被清理的轮次：

1. 先结束其打开的子 span（[见下文](#children-the-turn-left-open)）；
2. 获得 `hermes.turn.final_status = "timed_out"`、`hermes.turn.exit_reason = "swept_idle"` 和状态 `OK`；
3. 结束并被导出。

例外：

- 被网关停止（`agent_loop_stopped`）的轮次以 `interrupted` 关闭。
- 最后一次 API 尝试失败的轮次以 `failed` 关闭，状态为 `ERROR`，带该次尝试的 `error.type`。
- 子智能体的会话 span 不属于轮次。它们有自己的 TTL，即 `subagent_span_ttl_ms`（默认 24 小时），从子智能体最后一次活动开始计算。`subagent_stop` 始终未到达的子智能体到时以 `hermes.subagent.swept=true` 和状态 `OK` 结束。

关闭会话还会释放插件为它保存的所有内容，因此崩溃的轮次不会在网关的整个生命周期内占用内存。

## 配置 {#configuration}

```yaml
# ~/.hermes/hermes_otel.yaml
root_span_ttl_ms: 600000   # 10 分钟（默认）
```

或者 `HERMES_OTEL_ROOT_SPAN_TTL_MS=300000`。

TTL 应设得比轮次中最长的单个步骤更长，而不是比最长的轮次更长。在整个 TTL 内不触发任何钩子的步骤仍可能被清理：运行超过 10 分钟的 shell 命令或提供商请求。如果你的智能体会运行这类步骤，请调高 TTL。

## 清理之后到达的 span {#spans-that-arrive-after-a-sweep}

清理无法区分被遗弃的轮次和正处于一个长步骤中而保持安静的轮次。打开的子 span 不算作活动，因为丢失结束钩子的轮次常常会留下一个打开的子 span。

因此，当另一个会话在 TTL 之后触发钩子时，一个安静的轮次可能被清理。如果该轮次随后继续，它的下一次请求、工具调用、审批或委派会打开一个新的会话 span 和轮次：

| 属性 | 值 |
|---|---|
| `hermes.turn.resumed_after_sweep` | 新 `hermes.turn` 上为 `true` |
| `hermes.session.synthesized` | `true` |

轮次的其余部分嵌套在它下面，位于第二个具有相同会话 id 的 trace 中。第一个 trace 保留其 `timed_out` 轮次。清理时仍打开的那个步骤已被清理结束（`hermes.span.ended_by=sweep`、`hermes.span.sweep_reason=ttl`），所以它的耗时截止于清理时刻。

## 轮次遗留的打开子 span {#children-the-turn-left-open}

子 span 可能错过自己的结束钩子：`post_tool_call` 从未触发的工具、因流中止而被截断的 `chat` span、超时的审批。每条关闭轮次的路径都会先结束其打开的子 span，因此轮次仍包含它们。它们以状态 `OK` 结束，并带有：

| 属性 | 值 |
|---|---|
| `hermes.span.ended_by` | `sweep` |
| `hermes.span.sweep_reason` | `turn_end`（在 `on_session_end` 时仍打开）· `session_end`（在 finalize 或 reset 时仍打开）· `turn_failed`（所有 API 尝试都失败，由下一个轮次关闭）· `ttl`（孤儿清理）· `shutdown`（进程退出）· `turn_not_started`（为一条消息描述了图像，但其轮次从未开始） |

每个这样的 span 都会使 `hermes.span.swept.count{span_kind, reason}` 加一，因此仪表盘可以在轮次留下未完成的工作时告警。`span_kind` 对 `execute_tool` span 是工具名，对 `chat` 是 `api`，对 `hermes.logical_llm_call` 是 `llm`，对辅助调用的 span 是 `aux`，其余为 `approval`、`skill` 等。

## Hermes 未报告的重试 {#a-retry-hermes-did-not-report}

Hermes 通常在重试前用 `api_request_error` 报告失败的尝试。有些重试不会报告：Unicode 清理后重新发送的提示、去掉图片或快速模式后重新发送的请求、再次请求的被截断的工具调用。此时 `pre_api_request` 会为同一请求再次触发。插件在这一刻结束打开的尝试，重试成为它的兄弟 span：

| 属性 | 值 |
|---|---|
| `hermes.span.ended_by` | `superseded` |

这个 span 没有 `hermes.span.sweep_reason`，状态为 `UNSET`，因为 Hermes 没有说明该尝试如何结束。它的结束时间就是重试的开始时间。它不计入 `hermes.span.swept.count`。

## 限制 {#limits}

- **不是定时器。** 没有后台线程检查过期。清理只在钩子触发时运行。在空闲的进程中，过期的轮次会一直打开，直到下一个钩子。
- **不是崩溃恢复。** 打开的 span 位于进程内存中。硬崩溃（SIGKILL、内存耗尽）时退出处理程序不会运行，因此打开的轮次和仍在导出队列中的 span 会丢失。新进程无法关闭它们。
- **关闭是另一回事。** 正常退出（SIGTERM、`hermes gateway stop`）时，退出处理程序结束所有打开的 span（`hermes.span.sweep_reason=shutdown`）并刷新导出队列。

## 如何检查 {#checking-it}

被清理的轮次表现为 `hermes.turn.final_status = "timed_out"` 的轮次，在另一个钩子触发后结束，结束时间比其最后一个 span 至少晚 `root_span_ttl_ms`。它遗留的子 span 带 `hermes.span.sweep_reason=ttl`。如果某个轮次仍显示为打开，要么 TTL 过去后还没有钩子触发，要么自该轮次最后一个 span 开始或结束以来还没过 TTL。设置 `HERMES_OTEL_DEBUG=true` 时，调试日志会打印 `swept <n> leftover span(s) of session=<id>: ttl`。
