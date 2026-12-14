# NeMo Relay: a delegated sub-agent has no model calls or tools in the trace

**Where to file:** NeMo Relay, https://github.com/NVIDIA/NeMo-Relay (not filed).
**Kind:** bug (missing data).

## Summary

When a Hermes turn delegates with `delegate_task`, Relay exports the child's
`invoke_agent hermes.session` span and its `hermes.turn` under the parent's turn, and
nothing under the child's turn: no `hermes.logical_llm_call`, no `chat`, no
`execute_tool`. The child's tokens are therefore missing from the trace.

## Reproduce

Scenarios `subagent-one` and `subagent-two` in [`parity/scenarios.json`](../scenarios.json):

```bash
python3 parity/run.py --dir .parity --only subagent-one,subagent-two
python3 parity/export.py --dir .parity
make parity-report     # checks subagent.model_calls_complete and subagent.tokens_ge_relay
```

## Evidence (run of 2026-12-14 01:31 UTC)

From `parity/reports/2026-12-13-3771e2b.json` and the export in `.parity/data/`:

| | hermes-otel | Relay |
|---|---|---|
| Sub-agent session spans | 3 | 3 |
| Model calls under the sub-agents (`subagent.model_calls_complete`) | 6 | 0 |
| `subagent-one`: spans / depth / tokens | 26 / 6 / 105,237 | 21 / 4 / 89,377 |
| `subagent-two`: spans / depth / tokens | 24 / 6 / 55,564 | 14 / 4 / 27,067 |

In Relay's `subagent-two` trace each child's `hermes.turn` has no children. Both sides saw
the same calls: hermes-otel recorded them from Hermes's hooks in the same process.

The 2026-12-13 experiment with hermes-otel 1.34 measured the same shape (one sub-agent: 7
calls and 54,230 input tokens against Relay's 4 and 32,825).

## Expected

The child's model calls and tool calls under the child's turn, as for the parent.
