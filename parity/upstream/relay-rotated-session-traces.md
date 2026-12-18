# NeMo Relay: a turn whose session id rotates is split into several traces

**Where to file:** NeMo Relay, https://github.com/NVIDIA/NeMo-Relay (not filed).
**Kind:** bug.

## Summary

When Hermes compacts the context with `compression.in_place: false`, the session id rotates
in the middle of a turn. Relay then opens a new trace for each new session id, rooted at a
new `invoke_agent hermes.session` span with the `chat` and `execute_tool` spans directly
under it, with no `hermes.turn` and no `hermes.logical_llm_call`. One user turn becomes
several traces, and only the first has a turn span. hermes-otel keeps the whole turn in one
trace and follows the rotation.

## Reproduce

Scenario `compaction` in [`parity/scenarios.json`](../scenarios.json); its config overlay
sets `compression.in_place: false`, `threshold_tokens: 16000` and `tail_mode: legacy`, and
its prompt chains ten terminal calls. The scenario is slow and not reliable on the hosted
model (its `note` says why); a run that does not compact shows nothing:

```bash
python3 parity/run.py --dir .parity --only compaction
python3 parity/export.py --dir .parity
```

## Evidence (run of 2026-12-14 01:31 UTC)

Counted with `parity.model.load_live('.parity')`:

| | hermes-otel | Relay |
|---|---|---|
| Traces | 1 | 4 |
| Spans | 44 | 41 |
| `hermes.turn` spans | 1 | 1 |
| Tokens | 242,951 | 242,951 |

Relay's four traces: one with the turn (27 spans: 10 logical calls, 10 `chat`, 5
`execute_tool`), and three rooted at a new session span with 6, 5 and 3 spans, each holding
only `chat` and `execute_tool` spans. The tokens are all there; the structure is not.

## Expected

The calls made after the rotation stay in the turn's trace, under the turn and a logical
call, with the new session id as an attribute.
