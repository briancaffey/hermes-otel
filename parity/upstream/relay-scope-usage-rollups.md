# NeMo Relay: token usage on the session and turn spans (feature request)

**Where to file:** NeMo Relay, https://github.com/NVIDIA/NeMo-Relay (not filed).
**Kind:** feature request.

## Summary

Relay's `invoke_agent hermes.session`, `hermes.turn` and `hermes.logical_llm_call` spans
carry no `gen_ai.usage.*`. A backend that lists traces by their root (Phoenix's trace list,
Jaeger, Tempo search) shows no tokens for a Relay trace unless it sums the children itself.
hermes-otel puts the turn's sums on the turn and session spans.

## Reproduce

Any run; compare the root spans' attributes in `.parity/data/oo_traces_nemorelay.json` and
`oo_traces_hermesotel.json`.

## Evidence

`parity/differences.json`, entry `usage-rollups`. The Dashboard reading Relay data had to
sum the `chat` spans to show a Relay trace's tokens (milestone B of the parity work; see
`website/docs/guides/nemo-relay.md`, "Reading Relay's data in the Dashboard").

## The trade-off to mention

A backend that sums usage over every span (Opik, LangWatch) counts a roll-up twice.
hermes-otel strips the roll-up per backend for those (`root_usage: false`); Relay would need
the same switch if it added roll-ups.
