---
sidebar_position: 1
title: 观测智能体集群
description: "同时运行多个 Hermes 智能体（委派的子智能体、运行在其他配置档和模型上的 kanban worker、swarm、Mixture-of-Agents、cron）时，每一种在 trace 后端中是什么样子：用哪个属性识别它，它挂在哪个 span 下，以及如何查询它的费用。"
---

# 观测智能体集群

每种 Hermes 智能体在后端中如何呈现：用什么识别它，它挂在哪里，以及如何找到它的模型和费用。

## 各种形态 {#the-surfaces}

| 形态 | 是什么 | 识别方式 | 挂在 | 与父级的关联方式 | 未关联 |
|---|---|---|---|---|---|
| 配置档（profile） | 一个智能体的主目录：配置、模型、技能、插件 | 会话 span、轮次和 Resource 上的 `hermes.profile`；每个指标上的 `profile`；会话 span 上的 `gen_ai.agent.name`；使用 [`service_name_from_profile`](/configuration/profiles#one-service-per-profile) 时的 `service.name` | 自己的 trace（链路追踪） | — | — |
| `delegate_task` 子智能体 | 同一进程中的子智能体（默认在后台运行） | 它的 `invoke_agent hermes.session` span（`hermes.execution_surface=subagent`）；它的轮次带 `hermes.session.is_subagent=true`、`hermes.turn.trigger=subagent` | 父智能体的 `hermes.turn` | 嵌套：整棵树是一个 trace | 在其他进程中的子智能体只有一个 span 链接 |
| Kanban worker | 每次卡片运行一个独立的 `hermes -p <assignee>` 进程 | 轮次和 Resource 上的 `hermes.kanban.task_id` / `run_id`，`hermes.turn.trigger=kanban` | 调度器的 `kanban.claim`（通过 `TRACEPARENT` 交接） | 每次运行一个 trace：claim → spawn → worker 轮次 → worker 退出 | 两张卡片之间的依赖 |
| Kanban swarm | worker → 校验者 → 汇总者，以卡片形式存在 | 每张卡片是一次 kanban 运行 | 每次运行自己的 `kanban.claim` | — | 整个 swarm 作为一个 trace |
| Mixture-of-Agents | 围绕主模型的参考模型和聚合模型 | 带 `hermes.call_role=auxiliary:moa_reference` / `auxiliary:moa_aggregator` 的 `hermes.logical_llm_call`，及其 `chat` span（`hermes.query_source=auxiliary`、`hermes.auxiliary.task`） | 轮次 | 嵌套 | — |
| Cron | 进程内的定时任务 | 带 `hermes.span_kind=cron`、`hermes.execution_surface=cron`、`hermes.cron.job_id`、`hermes.turn.trigger=cron` 的 `hermes.turn` | 自己的 trace | — | — |
| A2A 入站 | 另一个智能体调用本智能体 | `hermes.turn.trigger=a2a` | 自己的 trace | — | 调用方的 trace（需要 Hermes 钩子） |
| `message_agent` / rooms | 机器人之间的消息 | `hermes.turn.trigger=user` | 自己的 trace | — | 发送方（需要 Hermes 钩子） |

每个 `hermes.turn` 都说明了**它为什么运行**（`hermes.turn.trigger`：`user`、`cron`、`kanban`、`subagent`、`a2a`、`api`、`oneshot`、`curator`、`batch`、`system`）。`hermes.agent.model_override=true` 标记没有使用其配置档默认模型的轮次。

## 委派树 {#a-delegation-tree}

一个进行委派的轮次是一个 trace：

```text
invoke_agent hermes.session                    the parent's session span (the trace root)
└── hermes.turn                                the parent turn (its own calls only)
    ├── hermes.logical_llm_call → chat <model>
    ├── execute_tool delegate_task
    ├── invoke_agent hermes.session            the orchestrator: gen_ai.agent.name=orchestrator,
    │   │                                      gen_ai.request.model, hermes.subagent.model_inherited,
    │   │                                      hermes.subagent.usage.* / cost.* for its whole subtree
    │   └── hermes.turn                        the child (hermes.turn.trigger=subagent)
    │       ├── hermes.logical_llm_call → chat <model>
    │       ├── execute_tool delegate_task
    │       └── invoke_agent hermes.session    the leaf
    │           └── hermes.turn                the grandchild
    └── hermes.logical_llm_call → chat <model>
```

- **子智能体的费用：**其子智能体会话 span 上的 `hermes.subagent.usage.*` 和 `hermes.subagent.cost.*`。对编排者而言，它们包含其所有委派。整个运行的费用 = 父轮次自身的数值 + 其顶层子智能体会话 span 的数值。不要把父轮次的数值加到它下面的每个 span 上。
- **子智能体使用的模型：**其子智能体会话 span 上的 `gen_ai.request.model`。`hermes.subagent.model_inherited=false` 表示 `delegation.model` 指定了另一个模型。
- **后台委派：**子智能体会话 span 会一直打开到 `subagent_stop`，跨越之后的轮次。在时间线上，它会延续到父轮次结束之后。这是它的真实时长。

## 一次 kanban 运行 {#a-kanban-run}

卡片的每次运行是跨两个进程的一个 trace：

```text
kanban.claim                       the dispatcher (the run's root)
├── kanban.spawn
├── invoke_agent hermes.session    the worker process: its own hermes.profile and gen_ai.request.model
│   └── hermes.turn → hermes.logical_llm_call → chat / execute_tool / kanban.complete
└── kanban.worker_exit             when the same dispatcher process sees it exit
```

看板的健康状况在指标中：`hermes.kanban.dispatch.count{outcome}`（调度器的每一轮调度）、`hermes.kanban.dispatch.result{kind}`（已启动、崩溃、超时、自动阻塞……）、`hermes.kanban.task.updated{field}`（编辑）。

## 查询示例 {#recipes}

| 问题 | 答案 |
|---|---|
| 每个配置档的花费 | 指标：`sum by (profile) (increase(hermes_token_usage_total[1h]))`；Hermes 为调用定价时，用 `hermes_cost_usage_USD_total` 查看美元金额。加上 `query_source` 可区分主调用、子智能体调用和辅助调用。span：按 `hermes.profile` 对 `hermes.turn` 分组，对 `gen_ai.usage.*` 求和 |
| 每个智能体一个服务 | 在每个配置档中设置 `service_name_from_profile: true`。服务选择器随后会列出 `coder`、`reviewer`……一个 kanban trace 会跨越多个服务：调度器的配置档拥有 `kanban.claim`，被分派者的配置档拥有 worker 的 span。参见[配置档](/configuration/profiles#one-service-per-profile) |
| 每个智能体的费用 | 在 [Hermes Desktop](/desktop#cost-and-tokens-per-agent) 中打开一个进行过委派的轮次：**by agent** 表列出父智能体自身的调用、每个顶层委派以及总计。在其他地方，把顶层子智能体会话 span 的 `hermes.subagent.usage.*` / `cost.*` 加到父轮次的 `gen_ai.usage.*` 上。指标：`sum by (query_source) (increase(hermes_token_usage_total[1h]))` |
| 每张 kanban 卡片的花费 | Jaeger：标签 `hermes.kanban.task_id=<id>`；worker 的 `hermes.turn` 带有该次运行的总计。Tempo：`{ span.hermes.kanban.task_id = "<id>" && name = "hermes.turn" }` |
| 一个轮次的委派树 | 打开父智能体的 trace；子智能体嵌套在其中 |
| 混合集群中的模型 | 按 `gen_ai.request.model` 对 `hermes.turn`（或子智能体会话 span，`hermes.execution_surface=subagent`）分组。`hermes.agent.model_override=true` 标记 `--model`、cron 任务的模型、`-m`、`/model` |

## 加入外部 trace {#join-an-outer-trace}

CI 任务、脚本或其他智能体可以让 Hermes 运行成为其自身 span 的子级。在调用 `hermes` 之前，导出启动方当前的 W3C `traceparent`：

```bash
export HERMES_OTEL_TRACEPARENT="00-<32 hex trace id>-<16 hex span id>-01"
hermes -z "Summarise yesterday's failures"
```

`HERMES_OTEL_TRACESTATE` 也可以携带 `tracestate`。会话 span 会带上 `hermes.trace.remote_parent=true`。把启动方的 span 导出到同一个后端，才能看到嵌套关系。格式错误的值只报告一次，然后被忽略。`remote_parent: false` 关闭此功能。kanban 交接是另一回事：它使用普通的 `TRACEPARENT`，且只在 worker 内部使用。

## 自己运行 {#run-it-yourself}

`scripts/fleet_demo/run_demo.py` 在一个临时看板上搭建一个三配置档的集群，并从 Jaeger 读回结果：

1. 把 `minimal` 克隆为 `fleet-worker` 和 `fleet-reviewer`，各自使用自己的 NVIDIA 模型。
2. 通过 `hermes kanban dispatch` 运行 `hermes kanban swarm`（两个 worker → reviewer → synthesizer）。
3. 检查每张卡片的运行是一个 trace，且每个 worker 的轮次标明了它自己的配置档和模型。
4. 删除它创建的配置档（`--keep-profiles` 会保留它们）。

```bash
docker compose -f docker-compose/jaeger/docker-compose.yaml up -d
uv run --extra dev python scripts/fleet_demo/run_demo.py --jaeger-url http://localhost:16686
```

synthesizer 卡片需要 `humanizer` 技能；没有该技能时，这个 worker 会在第一个轮次之前退出。委派和 MoA 参见[场景测试框架](/development/scenarios#multi-agent-scenarios)。

## GenAI 约定名称 {#genai-convention-names}

| 约定 | 本插件 |
|---|---|
| `invoke_agent` | `invoke_agent hermes.session` span：每个根、委派的子智能体、kanban worker（`hermes.turn` 也带 `gen_ai.operation.name=invoke_agent`）。`gen_ai.agent.name` 在根上是命名的配置档，在子智能体上是角色 |
| `invoke_workflow` | 不产生：看板、swarm 或 room 没有单一的 span |
| `create_agent` | 不适用：Hermes 在进程内创建智能体 |
