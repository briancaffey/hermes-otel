# Hermes Agent: no hook ends a provider attempt cut off at `max_tokens` and retried

**Where to file:** Hermes Agent (hermes-agent repository; not filed).
**Kind:** bug (plugin hook coverage).

## Summary

When a provider response stops with `finish_reason: length` and Hermes recovers by retrying
(`agent/turn_truncation.py`), the recovery runs before the response intake that fires
`post_api_request` (`agent/turn_response_intake.py`), and no other hook reports how the
attempt ended. A plugin sees `pre_api_request` for the attempt and then `pre_api_request`
again for the retry. The first attempt's usage, output and time to first chunk are lost to
every plugin, although the provider billed them.

## Reproduce

Scenario `big-prompt` in [`parity/scenarios.json`](../scenarios.json). It only shows when
the model actually runs into `max_tokens`, which happened once:

```bash
python3 parity/run.py --dir .parity --only big-prompt
python3 parity/export.py --dir .parity && make parity-report
```

## Evidence

`parity/differences.json`, entry `truncated-provider-attempt`: in the first full run of
2026-12-13, big-prompt had one truncated attempt. Relay, which reads the provider response
itself, recorded it with 20,638 input and 16,384 output tokens; hermes-otel ended the
attempt as superseded (`hermes.span.ended_by=superseded`, status UNSET) with no usage,
output or TTFC, and the scenario's tokens were 85,323 (hermes-otel) against 122,345
(Relay). The final run's big-prompt had no truncated attempt.

## Ask

Fire `post_api_request` (with `finish_reason: length` and the usage) for an attempt the
truncation recovery retries, before the retry's `pre_api_request`; or fire
`api_request_error` with an error type that says it was truncated.
