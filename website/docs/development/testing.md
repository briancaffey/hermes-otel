---
sidebar_position: 3
title: "Testing"
description: "Five test tiers: unit, integration, the credential-free e2e tier (the real hermes binary in CI), E2E against real Phoenix/Langfuse, smoke against a full Hermes gateway."
---

# Testing

Start with the fastest tier that covers your change. Add slower tiers when the change needs them.

## Tiers

| Tier | Marker | What it tests | Needs |
|---|---|---|---|
| **Unit** | (default) | Helpers, `SpanTracker`, tracer init, hook callbacks, backend resolvers, dashboard adapters, golden fixtures | Nothing |
| **Integration** | (default) | The full span pipeline with `InMemorySpanExporter`: hierarchy, token roll-up, metrics, logs | Nothing |
| **E2E (CI)** | `-m e2e_ci` | The real `hermes` binary through the plugin, against a scripted provider and an in-process OTLP receiver | `hermes` on `PATH` |
| **E2E** | `-m e2e` | Export to real Phoenix and Langfuse, read back over GraphQL/REST | Docker |
| **Smoke** | `-m smoke` | A chat through the Hermes API server, then the trace or logs read back from Langfuse, Phoenix or OpenObserve | A Hermes gateway and the backend |

Plain `pytest` runs unit and integration tests, with no Docker and no network. `pyproject.toml` deselects the other tiers. Tests marked `grpc` load grpcio's native library and run last, because a `fork()` after that can crash on macOS.

For real backends and predictable turns, use the [scenario harness](/development/scenarios).

## Running

```bash
uv run --extra dev pytest                                   # unit + integration
uv run --extra dev --extra e2e pytest -m e2e                # all E2E
uv run --extra dev --extra e2e pytest -m phoenix            # one backend (or -m langfuse)
uv run --extra dev --extra e2e pytest -m smoke              # smoke
uv run --extra dev pytest --cov=hermes_otel --cov-report=term-missing
make ci-e2e                                                 # credential-free e2e tier
```

CI fails when total coverage is below 85%, or when a module drops more than one point under its floor in `coverage-floors.json` (`scripts/coverage_floor.py`).

## Unit tests (`tests/unit/`)

- Pure functions: text helpers (`helpers.py`), scalar coercion (`coerce.py`), and each hook family's classifiers.
- `SpanTracker`: span lifecycle, parent stack, `end_all`.
- Plugin init: environment detection, backend priority.
- `NoopSpan` when OpenTelemetry is not installed.
- Hook callbacks with a mocked tracer.
- Golden fixtures in `tests/golden/`: the telemetry of fixed hook sequences, backend resolution per type, and dashboard adapter answers ([CONTRIBUTING.md](https://github.com/briancaffey/hermes-otel/blob/main/CONTRIBUTING.md#golden-fixtures)).

## Integration tests (`tests/integration/`)

A real OpenTelemetry SDK with `InMemorySpanExporter` and `InMemoryMetricReader`, no network. They check attributes, parent-child nesting, token roll-up and metrics. Renaming an attribute fails one of them.

## Credential-free end-to-end tests (`tests/e2e_ci/`)

This tier runs the real `hermes` binary, in CI, with no secret. Each test runs `hermes chat -Q --yolo -q "<prompt>"` in a throwaway `HERMES_HOME` whose plugin is this checkout's `hermes_otel/`. Hermes runs the turns in a gateway it starts for that home; the fixture stops it at the end.

| Test | The turn | The receiver must show |
|---|---|---|
| `test_one_turn_exports_spans_metrics_and_events` | one scripted answer | `invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat scripted-model`; token usage on the root; `hermes.token.usage` by token type; `hermes.turn.start` / `hermes.turn.end` events |
| `test_tool_call_turn_exports_a_tool_span` | a scripted `terminal` call, then an answer | `execute_tool terminal` under the turn, the tool output sent back to the model, the `hermes.tool.call` event, the tool duration histogram, the roll-up on root and turn |
| `test_resumed_turn_is_turn_two` | `hermes chat -r <session>` in a new process | `hermes.turn.number` 2, the replayed conversation in the model request, one more session in `hermes.session.turns` |

Two loopback servers stand in for the outside world (`tests/e2e_ci/_servers.py`):

- **`ScriptedProvider`** is an OpenAI-compatible endpoint that Hermes uses as `provider: custom`. A test loads the answers in order: a completion, or a tool call and then the answer. Hermes's title-generation request is answered separately and does not use a scripted step. Every request is recorded.
- **`OtlpReceiver`** accepts OTLP/HTTP on `/v1/traces`, `/v1/metrics` and `/v1/logs` and decodes spans, metric points and log records. The plugin reaches it through a `type: otlp` backend.

The home is built with the scenario harness's `scripts/scenarios/setup_profile.py` helpers. The agent runs with a clean environment: no `*_API_KEY`, `OTEL_*` or `HERMES_*` variable from your shell.

```bash
make ci-e2e                                          # ~1-2 min the first time, ~30 s after
uv run --extra dev pytest tests/e2e_ci -m e2e_ci     # same, with a temp home removed afterwards
```

| Variable | Effect |
|---|---|
| `HERMES_E2E_HOME` | The Hermes home to build and keep. `make ci-e2e` sets `~/.cache/hermes-otel/e2e-home`, so Hermes stages its runtime venv (about a minute, ~800 MB) only once. Delete the directory to start cold. Unset: a temp home is used and removed. |
| `HERMES_BIN` | The binary to run instead of `hermes` on `PATH`. Without either, the tier skips. |
| `HERMES_E2E_TURN_TIMEOUT` | Seconds per `hermes chat` process (default 300). On timeout the test fails with the process output and the plugin's `debug.log`. |

In CI, the `e2e-hermes` job installs a pinned Hermes (`HERMES_VERSION`) with the plugin's `hermes_otel/requirements.txt` and runs `make ci-e2e` on every pull request. The install uses `scripts/install_hermes_checkout.sh`, which passes hermes-agent's `[tool.uv] override-dependencies` to uv; a plain `pip install -e` cannot resolve hermes-agent main. `.github/workflows/e2e-hermes-main.yml` runs the same tier weekly against hermes-agent main. It is allowed to fail. A failure opens one issue (or comments on the open one); the next green run closes it.

## E2E tests (`tests/e2e/`)

These fire hooks directly and read the result from real backends: Phoenix over GraphQL (`/graphql`), Langfuse over REST (`GET /api/public/observations`). The fixtures start and stop the containers, or reuse one already on the expected port.

```bash
docker compose -f docker-compose/phoenix/docker-compose.yaml up -d
docker compose -f docker-compose/langfuse/docker-compose.yaml up -d
```

The Langfuse stack is pre-seeded: public key `lf_pk_hermes_dev`, secret key `lf_sk_hermes_dev`, endpoint `http://localhost:3000/api/public/otel`.

## Smoke tests (`tests/smoke/`)

These test the whole path. `test_hermes_phoenix.py` reads the trace from Phoenix; `test_hermes_openobserve_logs.py` checks that the turn's log records reach OpenObserve with its trace id.

```text
OpenAI SDK  -->  hermes API server  -->  LLM  -->  OTEL plugin  -->  Langfuse
                 (port 8642)                        (hooks/)       (port 3000)
     \                                                                   /
      `--- pytest sends chat here                 pytest queries here ---`
```

Requirements:

1. The Hermes API server, with the plugin loaded. Set `API_SERVER_ENABLED=true` in `~/.hermes/.env` and run `hermes gateway`.
2. The backend, configured: Langfuse with `OTEL_LANGFUSE_*` in `~/.hermes/.env`, Phoenix with `OTEL_PHOENIX_ENDPOINT`, or OpenObserve with an `openobserve` backend entry and `logs.capture: true`.

A test skips with a message when a service is not reachable. The Langfuse tests poll for up to 60–90 s, because ingestion is asynchronous.

## Tests for a new backend

1. **Unit:** the resolver: env-var precedence, headers, URL normalisation.
2. **Integration:** select the backend, fire a hook sequence, assert on the exported spans.
3. **E2E (optional):** only for backend-specific attributes or authentication.

Examples: `tests/unit/test_backends_honeycomb.py`, `tests/integration/test_multi_backend.py`.

## CI behavior

`.github/workflows/test.yml` runs on every push to `main` and every pull request:

| Job | What it checks |
|---|---|
| `lint` | `uv lock --check`, ruff, black, `scripts/gen_semconv.py --check` |
| `plugin-scan` | `scripts/scan_plugin_artifact.py`: the Hermes plugin scanner on the install artifact and the repository |
| `test` | unit + integration with the 85% coverage gate on Python 3.10, 3.11 and 3.13, then the per-module floors |
| `test-windows` | the suite on Windows, Python 3.11 and 3.13, without the coverage gate |
| `test-otel-floor` | the suite with the OpenTelemetry packages pinned to the declared floor (1.35) |
| `test-otel-newest` | the suite without `uv.lock`, so OpenTelemetry resolves to the newest release the `<2` pins allow |
| `e2e-hermes` | the credential-free e2e tier against a pinned Hermes (`make ci-e2e`) |
| `dashboard-dist` | the committed dashboard and Desktop bundles match a fresh build; tsc, eslint, prettier, vitest |
| `website-build` | the docs site builds |
| `package` | the wheel builds and contains the plugin files |

`make ci` runs the same checks except the Python and Windows matrix, the OpenTelemetry floor (`make ci-floor`), the newest OpenTelemetry (`make ci-newest`) and the e2e tier (`make ci-e2e`).

Other workflows: `e2e-hermes-main.yml` (weekly), `catalog-admission.yml` (the plugin-catalog gates), `plugin-scan-upstream.yml` (the scanner from hermes-agent's tip), `pr-title.yml`, `release-please.yml`, `deploy-site.yml`.

The Docker E2E and smoke tiers do not run in CI. Maintainers run them before a release.

## Hook drift against Hermes

`scripts/hook_audit/hook_audit.py --hermes-agent ~/git/hermes-agent` reads Hermes's `VALID_HOOKS` from the checkout's source and compares it with `provides_hooks` in `hermes_otel/plugin.yaml`. Every Hermes hook must be registered, or listed in the script's `NOT_REGISTERED` with a reason. It exits 1 on:

- a registered hook that Hermes renamed or removed;
- a new hook with no decision;
- a stale skip entry.

`tests/unit/test_hook_audit.py` runs it against `$HERMES_AGENT_DIR` (default `~/git/hermes-agent`) when that checkout exists. Run it after every Hermes update.
