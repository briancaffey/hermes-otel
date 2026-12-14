# NeMo Relay vs hermes-otel experiment (2026-12-13)

> **Historical.** This experiment ran hermes-otel 1.34.0, so every hermes-otel span name below is a
> 1.x name (`agent`, `llm.<model>`, `api.<model>`, `tool.<name>`). hermes-otel 2.0 adopted the span
> tree NeMo Relay uses; the current comparison is the
> [parity guide](../../website/docs/guides/nemo-relay.md) and the harness in [`parity/`](../../parity/README.md).
> The files here are kept as recorded.

One Hermes process with both NeMo Relay 0.11.1 and hermes-otel 1.34.0 enabled, 28 scripted
scenarios (35 turns), NVIDIA-hosted Nemotron, traces to Phoenix and OpenObserve, logs and
metrics to OpenObserve. All data is test data from a scratch `HERMES_HOME`.

| File | What it is |
|---|---|
| `research.md` | How NeMo Relay works and exports OpenTelemetry, from docs and source |
| `scenarios.json` | The 28 scenarios and what each one covers |
| `setup_home.py` | Builds the scratch home with both instrumentations |
| `relay-plugins.example.toml` | The Relay configuration used |
| `run_experiment.py` | Runs the scenarios in series, one marker per turn |
| `export_data.py` | Pulls both sides' traces, logs and metrics from the backends |
| `analyze.py` | Pairs turns by marker and compares them |
| `results.json` | The comparison numbers |
| `screenshots/` | Hermes Desktop OpenTelemetry page on each data source |
| `PROPOSED_ISSUES.md` | Draft milestone and issues |

Run order: start the Phoenix and OpenObserve compose stacks, then
`setup_home.py <dir> <env file>`, `run_experiment.py --exp <dir>`, `export_data.py <dir>`,
`analyze.py <dir>`.

The written-up comparison is `website/docs/guides/nemo-relay.md`.
