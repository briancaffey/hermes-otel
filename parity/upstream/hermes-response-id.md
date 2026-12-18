# Hermes Agent: `post_api_request` carries no provider response id

**Where to file:** Hermes Agent (hermes-agent repository; not filed).
**Kind:** feature request (plugin hook payload).

## Summary

The OpenTelemetry GenAI conventions put the provider's response id on the inference span as
`gen_ai.response.id`. A plugin cannot set it: `post_api_request` (and
`post_auxiliary_call`) pass a sanitised response payload with `model`,
`upstream_provider`, `finish_reason`, `assistant_message` and `usage`, built in
`agent/api_request_hooks.py` (`_api_response_payload_for_hook`), and no `id`. NeMo Relay,
which runs inside Hermes and reads the raw response, sets it on non-streamed calls.

## Reproduce

Any parity run, then compare `chat` spans:

```bash
make parity-run QUICK=1 && make parity-report    # check attrs.chat_keys_superset lists the gap
```

## Evidence (run of 2026-12-14 01:31 UTC)

| | hermes-otel | Relay |
|---|---|---|
| `chat` spans in OpenObserve | 108 | 101 |
| ... with `gen_ai.response.id` | 0 | 10 |

`attrs.chat_keys_superset` in `parity/reports/2026-12-13-3771e2b.json` passes with this one
key recorded as a hook gap. Hermes v1.0.3, checkout `0d1146454c1f`.

## Ask

Add the provider's response id (`response.id` for OpenAI-compatible and Anthropic
responses; the last chunk's id for a streamed call, when the provider sends one) to the
`post_api_request` and `post_auxiliary_call` payloads, for example as `response_id`.
