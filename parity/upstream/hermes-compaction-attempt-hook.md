# Hermes Agent: no hook for a skipped or failed compaction

**Where to file:** Hermes Agent (hermes-agent repository; not filed).
**Kind:** feature request (plugin hook).

## Summary

Hermes builds a record for every compaction attempt with an outcome (`committed`,
`aborted`, `failed`, `skipped`, `blocked`; `agent/compaction_events.py`). The built-in
NeMo Relay integration receives every record (`emit_compaction_mark`, as `compaction` or
`compaction.attempt`), but plugins get `post_compaction` only for a committed one:
`_publish` fires the hook only when the record's event name is the committed mark. A plugin
therefore cannot record a compaction that was skipped (stale generation, watermark
unavailable) or failed (summary failed), which is exactly the case an operator wants to see.

## Reproduce

Scenario `compaction` in [`parity/scenarios.json`](../scenarios.json); a run on the hosted
model sometimes skips or refuses a summary (see the scenario's `note`):

```bash
python3 parity/run.py --dir .parity --only compaction
python3 parity/export.py --dir .parity
make parity-report      # check logs.mark_names_match lists no_hermes_hook marks
```

## Evidence

`parity/differences.json`, entry `skipped-compaction-mark`: Relay sends a
`compaction.attempt` mark for a compaction it skipped; hermes-otel has no counterpart. A
committed compaction is a `compaction` record on both sides (3 each in the final full run).
The final run had no skipped attempt, so `logs.mark_names_match` passed with an empty
`no_hermes_hook` list; the gap shows on a run that skips one.

## Ask

Fire `post_compaction` for every attempt with an `outcome` argument (and the failure class
when there is one), or add a `post_compaction_attempt` hook with the same payload. Existing
subscribers that expect committed compactions only can filter on `outcome`.
