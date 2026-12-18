# NeMo Relay: some traces have fewer spans in Phoenix than in OpenObserve

**Where to file:** NeMo Relay, https://github.com/NVIDIA/NeMo-Relay, after ruling out
Phoenix (not filed). **Kind:** bug, cause not yet located.

## Summary

Relay exports each span to Phoenix (its OpenInference projection) and to OpenObserve (its
GenAI projection). In the same run, OpenObserve holds 34 more Relay spans than Phoenix, and
8 of 34 Relay traces are shorter in Phoenix, 3 of them without their root span.
hermes-otel, exporting to the same two backends from the same process, has the same spans in
both (350 and 350). So the loss is on Relay's Phoenix path, or in how Phoenix ingests what
that path sends; this draft does not yet say which.

## Reproduce

```bash
make parity-run          # all 28 scenarios
```

Then count spans per trace in `.parity/data/phoenix_nemorelay.json` (GraphQL export,
paginated to the end by `parity/export.py`) against `.parity/data/oo_traces_nemorelay.json`.

## Evidence (run of 2026-12-14 01:31 UTC)

| | hermes-otel | Relay |
|---|---|---|
| Spans in OpenObserve | 350 | 325 |
| Spans in Phoenix | 350 | 291 |
| Traces shorter in Phoenix | 0 of 33 | 8 of 34 |
| ... of which the root is missing in Phoenix | 0 | 3 |

The five largest gaps (Phoenix / OpenObserve spans): 20 / 31, 3 / 10, 2 / 6, 11 / 14, 18 / 21.
The 34 missing spans by name: `hermes.logical_llm_call` 11, `chat` 11, `execute_tool` 6,
`hermes.turn` 3, `invoke_agent hermes.session` 3. Their OpenObserve status: 17 UNSET, 16 OK,
1 ERROR, so it is not tied to errors.

The 2026-12-13 experiment saw the same with hermes-otel 1.34: 11 of 34 Relay traces shorter
in Phoenix (4 vs 11, 6 vs 16, 10 vs 21), sometimes without the root.

## Before filing

- Read the Phoenix server log for rejected or dropped spans during the run.
- Check whether the missing spans arrive late (export again after several minutes).
- Compare with Relay's ATOF file (`.parity/relay-out/events.jsonl`): its ids are not the
  OpenTelemetry span ids, so the comparison needs the scenario marker or timestamps.
