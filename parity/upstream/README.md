# Upstream report drafts (#753)

Drafts of reports for NeMo Relay and Hermes Agent, one per finding from the parity
harness. **None of them has been filed.** Each names where it would go, how to reproduce
it with the harness, and the measured evidence with the file it comes from. Read the
evidence again against a fresh run before filing: numbers move between runs because each
scenario runs once against a hosted model.

Common setup for every draft (see [`parity/README.md`](../README.md)):

- Hermes Agent v1.0.3 (`hermes --version`: local checkout `0d1146454c1f`), one Hermes
  process with NeMo Relay and hermes-otel 2.0 (`v2` branch, version string 1.35.0) both on.
- Model `nvidia/nemotron-3.5-lightning-30b-a3b` on NVIDIA's hosted endpoint.
- The local Phoenix (`docker-compose/phoenix`) and OpenObserve (`docker-compose/openobserve`)
  stacks; each side exports to its own Phoenix project and OpenObserve stream.
- The NeMo Relay version is not in its export (its Resource carries only the Rust
  OpenTelemetry SDK, `telemetry.sdk.version` 0.32.1). The parity home's `uv` cache holds
  `nemo_relay` 0.11.0; the 2026-12-13 experiment recorded 0.11.1. Confirm the version in
  the Hermes runtime venv before filing.
- Evidence comes from the run exported to `.parity/data/` (created 2026-12-14 01:31 UTC,
  local and not committed) and its committed score,
  [`parity/reports/2026-12-13-3771e2b.json`](../reports/2026-12-13-3771e2b.json), unless a
  draft says otherwise. [`parity/differences.json`](../differences.json) documents each
  difference.

One scenario at a time:

```bash
python3 parity/setup_home.py --dir .parity --env-file <file with NVIDIA_API_KEY>
python3 parity/run.py --dir .parity --only <scenario-id>
python3 parity/export.py --dir .parity
make parity-report
```

## NeMo Relay

| Draft | Finding |
|---|---|
| [relay-secrets-in-export.md](relay-secrets-in-export.md) | A test API key and password in the prompt reach both backends verbatim |
| [relay-subagent-model-calls.md](relay-subagent-model-calls.md) | A delegated sub-agent's session and turn are exported with no model calls or tools under them |
| [relay-unset-status-on-scope-spans.md](relay-unset-status-on-scope-spans.md) | Session, turn and logical-call spans end with status UNSET |
| [relay-phoenix-short-traces.md](relay-phoenix-short-traces.md) | Some Relay traces have fewer spans in Phoenix than in OpenObserve |
| [relay-rotated-session-traces.md](relay-rotated-session-traces.md) | A turn whose session id rotates is split into several traces with no turn span |
| [relay-scope-usage-rollups.md](relay-scope-usage-rollups.md) | Feature request: token usage on the session and turn spans |

## Hermes Agent

| Draft | Finding |
|---|---|
| [hermes-response-id.md](hermes-response-id.md) | `post_api_request` carries no provider response id |
| [hermes-compaction-attempt-hook.md](hermes-compaction-attempt-hook.md) | No hook for a skipped or failed compaction |
| [hermes-truncated-attempt-hook.md](hermes-truncated-attempt-hook.md) | No hook ends a provider attempt that was cut off at `max_tokens` and retried |
| [hermes-oversized-request-payload.md](hermes-oversized-request-payload.md) | An oversized request payload loses the tool list and `max_tokens` |

## Differences not drafted

These are design choices on one side, not defects, so no report is drafted:
`one-trace-per-turn` (hermes-otel's default; `trace_scope: session` matches Relay),
`plugin-only-spans` (Relay records approvals and skill loads as attributes or marks),
`logs-and-metrics` (each side exports what its runtime has), `stream-chunks` (per-chunk
records are opt-in in hermes-otel), `file-sink` (the Collector's file exporter covers it)
and `openobserve-cost-columns` (OpenObserve's own derivation).
