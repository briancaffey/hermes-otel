---
sidebar_position: 4
title: "工具标识与结果"
description: "插件如何从原始工具参数推断 hermes.tool.target、hermes.tool.command、hermes.tool.outcome 和 hermes.skill.name。"
---

# 工具标识与结果

每个 `execute_tool` span 都带有原始参数和结果。插件还会提取几个普通属性，这样无需解析 JSON 就能按工具做了什么来过滤。每个属性只在输入中有对应内容时才设置。

| 属性 | 取自 | 示例 |
|---|---|---|
| `hermes.tool.target` | `path`、`file_path`、`target`、`url`、`uri` 中第一个非空参数 | `/home/user/config.yaml` |
| `hermes.tool.command` | `command`、`cmd` 中第一个非空参数 | `ls -la ~/Downloads` |
| `hermes.tool.outcome` | 工具的状态和结果（见下文） | `completed` · `error` · `timeout` · `blocked` · `cancelled` |
| `hermes.skill.name` | `skill_view` 的参数，或工具所读文件所在的技能目录 | `git-workflow` |

示例：用 `hermes.tool.target CONTAINS ".hermes/.env"` 过滤出碰过该文件的工具；在 `tool.name = "edit_file"` 条件下按 `hermes.tool.target` 分组，得到被编辑过的文件。

## `hermes.tool.outcome` {#hermestooloutcome}

| 结果 | 含义 | Span 状态 |
|---|---|---|
| `completed` | 工具无错误返回 | `OK` |
| `error` | 工具抛出异常，或其结果带非空的 `error` 或 `"status": "error"` | `ERROR` |
| `timeout` | 工具运行超出其超时时间 | `OK` |
| `blocked` | 某项策略拒绝了该工具（例如命令审批） | `OK` |
| `cancelled` | Hermes 报告该调用已取消 | `OK` |
| 其他任意值 | 工具结果中的自定义 `status` | `OK` |

超时和拦截属于预期情况，因此不会抬高错误率。要对它们告警，请直接按 `hermes.tool.outcome` 过滤。

结果按以下顺序判定：

1. Hermes 传给 `post_tool_call` 的 `status`。`timeout` / `timed_out`、`blocked` 和 `cancelled` / `canceled` 优先。`error` / `failed` 得到 `error`，除非结果中写明了 `blocked`、`timeout` 或 `cancelled`（Hermes 的 terminal 工具把治理拦截报告为 `{"error": "BLOCKED: …", "status": "blocked"}`，结果仍为 `blocked`）。
2. 状态为成功或没有状态时，由结果决定：先看其 `status` 字段（转为小写后原样保留，因此 `partial` 会保留下来），再看非空的 `error`，再看为真的 `timeout` 或 `blocked` 标志。否则为 `completed`。

## `hermes.skill.name` {#hermesskillname}

`hermes.skill.source` 说明技能是如何被发现的：

- **`skill_view`**：`skill_view` 工具的 `name` 参数。插件前缀（`plugin:git-workflow`）会被去掉。
- **`path_match`**：位于 `/skills/` 目录下的路径参数。
  - `…/skills/git-workflow/SKILL.md` 得到 `git-workflow`（位于分类目录内时也一样）。
  - 技能内的文件（`…/skills/git-workflow/reference.md`）得到磁盘上最近一个包含 `SKILL.md` 的父目录。找不到时不报告任何内容。
  - `optional-skills/*/references/` 下的路径从不匹配。

每次检测都会使 `hermes.skill.inferred{skill_name, source}` 加一，并且除非 `skill_spans: false`，还会打开一个 [`hermes.skill` span](/architecture/span-hierarchy#skill)。

这四个属性也都在[轮次摘要](/architecture/turn-summary)中汇总到 `hermes.turn` 上。过滤轮次（`hermes.turn.tool_targets`）时每个轮次只读一个 span，而不必读每个工具 span。
