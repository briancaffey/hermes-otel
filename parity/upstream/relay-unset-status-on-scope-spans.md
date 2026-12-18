# NeMo Relay: session, turn and logical-call spans end with status UNSET

**Where to file:** NeMo Relay, https://github.com/NVIDIA/NeMo-Relay (not filed).
**Kind:** improvement.

## Summary

Relay sets a span status on `chat` and `execute_tool` spans only. Every
`invoke_agent hermes.session`, `hermes.turn` and `hermes.logical_llm_call` span it exports
ends with status UNSET, including turns that failed. A backend's error filter or error-rate
panel on the root span therefore never counts a failed turn.

## Reproduce

Any full run; scenario `bad-model` (a model id that does not exist) shows a failing turn:

```bash
make parity-run && make parity-report     # check status.never_unset
```

## Evidence (run of 2026-12-14 01:31 UTC)

From `parity/reports/2026-12-13-3771e2b.json`, check `status.never_unset`:

| | hermes-otel | Relay |
|---|---|---|
| Spans | 350 | 325 |
| Spans with status UNSET | 0 | 165 |

Counted in `.parity/data/oo_traces_nemorelay.json`: all 165 Relay session, turn and
logical-call spans are UNSET.

## Expected

OK on a scope that completed, ERROR (with the error type) on one that failed, as the
OpenTelemetry trace API recommends for operations whose outcome is known.
