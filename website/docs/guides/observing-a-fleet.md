---
sidebar_position: 3
title: Observing a fleet
description: "Several Hermes agents at once — delegated children, kanban workers on other profiles and models, a swarm, Mixture-of-Agents, cron — and what each one looks like in a trace backend: the attribute that identifies it, the span it hangs from, and how to ask what it cost."
---

# Observing a fleet

How each kind of Hermes agent appears in a backend: what identifies it, where it hangs, and how to find its model and cost.

## The surfaces

| Surface | What it is | Identified by | Hangs from | Linked to its parent by | Not linked |
|---|---|---|---|---|---|
| Profile | one agent's home: config, model, skills, plugins | `hermes.profile` on the session span, the turn and the Resource; `profile` on every metric; `gen_ai.agent.name` on the session span; `service.name` with [`service_name_from_profile`](/configuration/profiles#one-service-per-profile) | its own traces | — | — |
| `delegate_task` child | a child agent in the same process (background by default) | its `invoke_agent hermes.session` span (`hermes.execution_surface=subagent`); its turn has `hermes.session.is_subagent=true`, `hermes.turn.trigger=subagent` | the parent's `hermes.turn` | nesting: one trace for the whole tree | a child in another process gets only a span link |
| Kanban worker | a separate `hermes -p <assignee>` process per card run | `hermes.kanban.task_id` / `run_id` on the turn and the Resource, `hermes.turn.trigger=kanban` | the dispatcher's `kanban.claim` (`TRACEPARENT` hand-off) | one trace per run: claim → spawn → worker turn → worker exit | the dependency between two cards |
| Kanban swarm | workers → verifier → synthesizer, as cards | each card is a kanban run | each run's own `kanban.claim` | — | the swarm as one trace |
| Mixture-of-Agents | reference models and an aggregator around the main model | `hermes.logical_llm_call` with `hermes.call_role=auxiliary:moa_reference` / `auxiliary:moa_aggregator`, and their `chat` spans (`hermes.query_source=auxiliary`, `hermes.auxiliary.task`) | the turn | nesting | — |
| Cron | a scheduled job, in-process | `hermes.turn` with `hermes.span_kind=cron`, `hermes.execution_surface=cron`, `hermes.cron.job_id`, `hermes.turn.trigger=cron` | its own trace | — | — |
| A2A inbound | another agent calling this one | `hermes.turn.trigger=a2a` | its own trace | — | the caller's trace (needs a Hermes hook) |
| `message_agent` / rooms | bot-to-bot messages | `hermes.turn.trigger=user` | its own trace | — | the sender (needs a Hermes hook) |

Every `hermes.turn` says **why it ran** (`hermes.turn.trigger`: `user`, `cron`, `kanban`, `subagent`, `a2a`, `api`, `oneshot`, `curator`, `batch`, `system`). `hermes.agent.model_override=true` marks a turn that did not run on its profile's default model.

## A delegation tree

A turn that delegates is one trace:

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

- **What a child cost:** `hermes.subagent.usage.*` and `hermes.subagent.cost.*` on its sub-agent session span. For an orchestrator they include all its delegations. The whole run costs the parent turn's own figures plus its top-level sub-agent session spans. Do not add the parent turn to every span below it.
- **Which model a child used:** `gen_ai.request.model` on its sub-agent session span. `hermes.subagent.model_inherited=false` means `delegation.model` set another model.
- **Background delegation:** the sub-agent session span stays open until `subagent_stop`, across later turns. In a timeline it runs past the end of its parent turn. That is its real duration.

## A kanban run

Each run of a card is one trace across two processes:

```text
kanban.claim                       the dispatcher (the run's root)
├── kanban.spawn
├── invoke_agent hermes.session    the worker process: its own hermes.profile and gen_ai.request.model
│   └── hermes.turn → hermes.logical_llm_call → chat / execute_tool / kanban.complete
└── kanban.worker_exit             when the same dispatcher process sees it exit
```

Board health is in metrics: `hermes.kanban.dispatch.count{outcome}` (dispatcher passes), `hermes.kanban.dispatch.result{kind}` (spawned, crashed, timed out, auto-blocked…), `hermes.kanban.task.updated{field}` (edits).

## Recipes

| Question | Answer |
|---|---|
| Spend per profile | Metrics: `sum by (profile) (increase(hermes_token_usage_total[1h]))`; `hermes_cost_usage_USD_total` for USD where Hermes priced the call. Add `query_source` to split main, sub-agent and auxiliary calls. Spans: group `hermes.turn` by `hermes.profile` and sum `gen_ai.usage.*` |
| One service per agent | `service_name_from_profile: true` in every profile. Service pickers then list `coder`, `reviewer`… A kanban trace crosses services: the dispatcher's profile owns `kanban.claim`, the assignee's the worker's spans. See [Profiles](/configuration/profiles#one-service-per-profile) |
| Cost per agent | In [Hermes Desktop](/desktop#cost-and-tokens-per-agent), open a turn that delegated: the **by agent** table lists the parent's own calls, each top-level delegation and the total. Elsewhere, add the top-level sub-agent session spans' `hermes.subagent.usage.*` / `cost.*` to the parent turn's `gen_ai.usage.*`. Metrics: `sum by (query_source) (increase(hermes_token_usage_total[1h]))` |
| Spend per kanban card | Jaeger: tag `hermes.kanban.task_id=<id>`; the worker's `hermes.turn` has the run's totals. Tempo: `{ span.hermes.kanban.task_id = "<id>" && name = "hermes.turn" }` |
| One turn's delegation tree | Open the parent's trace; the children are nested in it |
| Models in a mixed fleet | Group `hermes.turn` (or sub-agent session spans, `hermes.execution_surface=subagent`) by `gen_ai.request.model`. `hermes.agent.model_override=true` marks `--model`, a cron job's model, `-m`, `/model` |

## Join an outer trace

A CI job, a script or another agent can make the Hermes run a child of its own span. Export the launcher's current W3C `traceparent` before calling `hermes`:

```bash
export HERMES_OTEL_TRACEPARENT="00-<32 hex trace id>-<16 hex span id>-01"
hermes -z "Summarise yesterday's failures"
```

`HERMES_OTEL_TRACESTATE` carries a `tracestate` too. The session span gets `hermes.trace.remote_parent=true`. Export the launcher's spans to the same backend to see the nesting. A malformed value is reported once and ignored. `remote_parent: false` turns this off. The kanban hand-off is separate: it uses plain `TRACEPARENT`, only inside a worker.

## Run it yourself

`scripts/fleet_demo/run_demo.py` builds a three-profile fleet on a scratch board and reads it back from Jaeger:

1. It clones `minimal` into `fleet-worker` and `fleet-reviewer`, each on its own NVIDIA model.
2. It runs `hermes kanban swarm` (two workers → reviewer → synthesizer) through `hermes kanban dispatch`.
3. It checks that each card's run is one trace, and that each worker's turn names its own profile and model.
4. It deletes the profiles it created (`--keep-profiles` keeps them).

```bash
docker compose -f docker-compose/jaeger/docker-compose.yaml up -d
uv run --extra dev python scripts/fleet_demo/run_demo.py --jaeger-url http://localhost:16686
```

The synthesizer card needs the `humanizer` skill; without it that worker exits before its first turn. For delegation and MoA, see the [scenario harness](/development/scenarios#multi-agent-scenarios).

## GenAI convention names

| Convention | Here |
|---|---|
| `invoke_agent` | the `invoke_agent hermes.session` spans: each root, a delegated child, a kanban worker (`hermes.turn` also has `gen_ai.operation.name=invoke_agent`). `gen_ai.agent.name` is the named profile on a root, the role on a sub-agent |
| `invoke_workflow` | not emitted: a board, a swarm or a room has no single span |
| `create_agent` | not applicable: Hermes creates agents in-process |
