# Hermes Agent: an oversized request payload loses the tool list and `max_tokens`

**Where to file:** Hermes Agent (hermes-agent repository; not filed).
**Kind:** feature request (plugin hook payload).

## Summary

`pre_api_request` hands plugins a sanitised copy of the request body
(`_api_request_payload_for_hook` in `agent/api_request_hooks.py`). When the JSON is longer
than `HERMES_PLUGIN_PAYLOAD_MAX_CHARS` (default 50,000) even with reduced caps,
`_sanitize_hook_payload` replaces the whole body with
`{"_truncated": true, "preview": ...}`. The request's `tools` and `max_tokens` go with it, so
late calls of a long tool loop (where the message list is largest) are the ones whose tool
definitions and token limit a plugin cannot record. The agent's own `max_tokens` argument is
`None` when the provider default applies, so it does not fill the gap.

## Reproduce

Scenario `todo-tool` in [`parity/scenarios.json`](../scenarios.json), a long tool loop:

```bash
python3 parity/run.py --dir .parity --only todo-tool --force
python3 parity/export.py --dir .parity && make parity-report   # attrs.tool_definitions, attrs.max_tokens
```

## Evidence

`parity/differences.json`, entry `oversized-request-payload`: in a todo-tool re-run on
2026-12-13, the last two of 24 calls (48 messages) had no `gen_ai.tool.definitions` and no
`gen_ai.request.max_tokens` on hermes-otel's `chat` span; Relay, reading the request it
sends, had both. In the final full run no request crossed the cap: `attrs.tool_definitions`
96 calls (Relay 90) and `attrs.max_tokens` 102 (Relay 96), both pass.

## Ask

Keep small, structured request fields out of the size cap: pass `max_tokens` (and the other
scalar parameters) and the tool names, or the tools themselves, as their own payload keys
that the preview fallback never replaces.
