---
sidebar_position: 5
title: "Kanban demo"
description: "One command that works four cards on a scratch kanban board and reads every kanban span, metric point and event back from the local store and Jaeger."
---

# Kanban demo

`scripts/kanban_demo/run_demo.py` works Hermes' kanban board end to end and reads the telemetry back. It checks the [kanban spans](/architecture/span-hierarchy#kanban) against a real dispatcher and real workers, without touching your own board.

```bash
# a backend running; the profile's hermes_otel.yaml lists it
uv run --extra dev python scripts/kanban_demo/run_demo.py --profile minimal \
    --jaeger-url http://localhost:16686
```

## What happens

1. Every `hermes kanban` call uses a **scratch board** (`HERMES_KANBAN_DB` under `scripts/kanban_demo/out/<token>/board/`). The demo never opens `~/.hermes/kanban.db`, and the gateway's dispatcher never sees these cards.
2. Four cards are created:
   - **complete**: the worker calls `kanban_complete`.
   - **block**: the worker calls `kanban_block` with a reason.
   - **crash**: the worker runs `kill -9 $PPID`. The next dispatch pass finds it dead and `on_kanban_worker_exited` fires.
   - **runaway**: `sleep 900` under a `--max-runtime` cap. The dispatcher kills the worker and auto-blocks the card. Hermes fires no hook for this.
3. `hermes -p <profile> kanban dispatch --json` runs every few seconds until every card is `done` or `blocked`. (The gateway's dispatcher does the same every 60 s.) Dispatcher hooks fire in the `dispatch` processes. Worker hooks fire in each worker. One profile runs everything, so one local store and one backend receive it all.
4. The demo reads the local store: the `kanban.*` spans, each worker trace for a demo card, the `hermes.kanban.task.count` points and the `hermes.kanban.transition` events. With `--jaeger-url`, it also finds every trace tagged with a card id.
5. It scores the checks below and writes `report.md` next to the board.

| Check | What it proves |
|---|---|
| every card ends terminal | the board worked |
| a `kanban.claim` root per card, with `kanban.spawn` under it and a pid | dispatcher hooks fire in the `dispatch` process and never nest under a session |
| `hermes.kanban.dispatch.count` / `.result` record the passes and the 4 spawns | `on_kanban_dispatch_tick` feeds the board-health counters |
| the worker's turn is in the claim's trace (complete, block) | the dispatcher passed the trace context to the worker through `TRACEPARENT` |
| `kanban.complete` has a session and a parent; the worker's root is marked `completed` | the worker hook landed in the worker's own trace |
| `kanban.block` has status OK and the reason | a blocked card is a hand-off, not an error |
| `kanban.worker_exit` fired for the crash card | the next dispatch pass notices a dead worker. A CLI pass reports `exit_kind=unknown`; the gateway's dispatcher knows the kind, and the span is then ERROR |
| no `kanban.*` span for the runaway card | a runtime-cap kill and an auto-block fire no Hermes hook; only the board's event log has them |
| `hermes.kanban.task.count` has claimed / completed / blocked points | the counter reaches the store from both processes |
| `hermes.kanban.transition` events recorded | the events pipeline carries the transitions (`logs.capture` on) |

## Reading it in a backend

Filter on `hermes.kanban.task_id`. It is a resource attribute on every worker span and a span attribute on every `kanban.*` span. One card's story is then: the dispatcher's claim and spawn; the worker's turn (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` and `chat`, `execute_tool kanban_*`) with its `kanban.complete` or `kanban.block`; and, for a killed worker, the dispatcher's `kanban.worker_exit`. Each attempt at a card has its own `hermes.kanban.run_id`.

The scratch board stays in the output directory. `HERMES_KANBAN_DB=<out>/board/kanban.db hermes kanban show <id>` prints a card's event history.

Options: `--runaway-seconds` (the runaway card's runtime cap, default 45), `--tick-seconds` (between dispatch passes, default 8), `--max-wait` (seconds before giving up, default 600), `--hermes-home` (default `~/.hermes/profiles/<profile>`), `--out`, `--token`.
