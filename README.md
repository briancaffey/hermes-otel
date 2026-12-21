<p align="center">
  <a href="https://briancaffey.github.io/hermes-otel/">
    <img src="docs/catalog-banner.png" alt="hermes-otel, OpenTelemetry for Hermes Agent: a turn's span tree as the plugin shows it in Hermes Desktop" width="100%">
  </a>
</p>

<p align="center">
  <a href="https://github.com/briancaffey/hermes-otel/actions/workflows/test.yml"><img src="https://github.com/briancaffey/hermes-otel/actions/workflows/test.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/briancaffey/hermes-otel/actions/workflows/deploy-site.yml"><img src="https://github.com/briancaffey/hermes-otel/actions/workflows/deploy-site.yml/badge.svg" alt="Docs site"></a>
  <a href="https://github.com/briancaffey/hermes-otel/releases"><img src="https://img.shields.io/badge/dynamic/toml?url=https%3A%2F%2Fraw.githubusercontent.com%2Fbriancaffey%2Fhermes-otel%2Fmain%2Fpyproject.toml&amp;query=%24.project.version&amp;prefix=v&amp;label=version&amp;color=3fb950" alt="Version"></a>
  <a href="pyproject.toml"><img src="https://img.shields.io/badge/python-3.10%E2%80%933.13-3776AB?logo=python&amp;logoColor=white" alt="Python 3.10 to 3.13"></a>
  <a href="https://opentelemetry.io/docs/specs/otlp/"><img src="https://img.shields.io/badge/OpenTelemetry-OTLP%20HTTP%20%7C%20gRPC-425cc7?logo=opentelemetry&amp;logoColor=white" alt="OpenTelemetry OTLP over HTTP or gRPC"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/briancaffey/hermes-otel?color=58a6ff" alt="License: Apache-2.0"></a>
</p>

<p align="center">
  <b>OpenTelemetry plugin for <a href="https://github.com/nousresearch/hermes-agent">Hermes Agent</a>.</b><br>
  Every Hermes turn becomes one OpenTelemetry trace, with metrics and logs.
  You read it in Hermes Desktop or send it to any OTLP backend.
</p>

> **2.0 is a breaking release.** Span names and some config keys changed. Coming from 1.x, read
> [Migrating to 2.0](https://briancaffey.github.io/hermes-otel/guides/migrating-to-2). Hermes updates plugins
> on its own by default, so a 1.x install moves to 2.0 without asking.

![A trace in Hermes Desktop: a turn that delegated to two sub-agents](website/static/img/desktop/trace-fullscreen.png)

## What you get

- **Traces.** One tree per turn: session, turn, model calls, tool calls, skills, approvals and sub-agents.
- **Metrics.** Tokens, cost, tool and model-call durations, sessions and errors.
- **Logs.** Hermes's own log lines with their trace ids, and optional structured events.
- **A local store and Hermes Desktop.** Search traces, sessions, metrics and logs with no backend.
- **Any backend.** 26 backend types plus generic OTLP over HTTP or gRPC, several at once.
- **Privacy controls.** Secrets are redacted before export. `content_capture` is `full`, `preview` or `off`. [Data handling and threat model](https://briancaffey.github.io/hermes-otel/reference/data-handling) answers the security-review questions in one page.

## Works with NVIDIA NeMo Relay

Hermes Agent ships with [NVIDIA NeMo Relay](https://hermesagent.com/docs/integrations/nemo-relay), which can export OpenTelemetry traces on its own. hermes-otel 2.0 is compatible with it:

- **The same trace shape.** The plugin uses Relay's span names, nesting and span kinds, so a query or dashboard built for one works on the other.
- **They run together.** Both can be on in the same Hermes process.
- **It reads Relay's data.** Hermes Desktop can show traces that Relay wrote.

On top of that shared tree, the plugin adds:

| | NeMo Relay 0.11 | hermes-otel 2.0 |
|---|---|---|
| Metrics | 1 metric family | 27 metric families |
| Logs | Its marks and one record per streamed chunk | Hermes's log lines and structured events |
| Sub-agents | The child's session and turn | The child's model calls and tools too |
| Span status | On model calls and tools | On every span |
| Tokens and cost | Tokens on model calls, no cost | Tokens and cost, also summed on the turn and session |
| Secrets in prompts | Exported as written by default | Redacted by default |
| Reading it back | Your backend's UI | Also Hermes Desktop and a local store |

It is not a strict superset. Relay runs inside Hermes and records a few things that Hermes passes to no plugin, such as the provider's response id. The [NeMo Relay guide](https://briancaffey.github.io/hermes-otel/guides/nemo-relay) lists them, with the measured comparison and the trade-offs.

## Install

```bash
hermes plugins install hermes_otel
hermes plugins enable hermes_otel
```

Needs Hermes Agent 0.21 or later; tested on 1.0.6. Hermes installs the Python dependencies into its own venv. Restart the gateway, then switch on **OpenTelemetry** under **Settings → Plugins** in Hermes Desktop. With no backend configured, the plugin writes to a local store and sends nothing.

## Smallest config

One backend needs one line in `~/.hermes/.env`:

```bash
OTEL_PHOENIX_ENDPOINT=http://localhost:6006/v1/traces
```

For several backends, use `~/.hermes/hermes_otel.yaml`:

```yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
  - type: lgtm
    endpoint: http://localhost:4318/v1/traces
```

By default the complete prompt and response are recorded. Set `content_capture: preview` or `off` to record less ([privacy](https://briancaffey.github.io/hermes-otel/configuration/privacy)).

## Documentation

- [Quickstart](https://briancaffey.github.io/hermes-otel/getting-started/quickstart): first trace in Hermes Desktop
- [Installation](https://briancaffey.github.io/hermes-otel/getting-started/installation): catalog, repository and pip installs, upgrades
- [Hermes Desktop](https://briancaffey.github.io/hermes-otel/desktop): the OpenTelemetry page
- [The span tree](https://briancaffey.github.io/hermes-otel/architecture/span-hierarchy)
- [Local store](https://briancaffey.github.io/hermes-otel/configuration/local-store) and [read and write modes](https://briancaffey.github.io/hermes-otel/configuration/read-write-modes)
- [Backends](https://briancaffey.github.io/hermes-otel/backends/overview): 26 backend types plus generic OTLP, with Compose stacks in [`docker-compose/`](docker-compose/)
- [NeMo Relay](https://briancaffey.github.io/hermes-otel/guides/nemo-relay) and [Migrating to 2.0](https://briancaffey.github.io/hermes-otel/guides/migrating-to-2)
- [Configuration](https://briancaffey.github.io/hermes-otel/configuration/overview) and [reference](https://briancaffey.github.io/hermes-otel/reference/config-schema)
- [Data handling and threat model](https://briancaffey.github.io/hermes-otel/reference/data-handling): the security-review page
- [简体中文文档](https://briancaffey.github.io/hermes-otel/zh-Hans/)
- [Contributing](CONTRIBUTING.md) and [changelog](CHANGELOG.md)

## License

Apache-2.0. See [LICENSE](LICENSE).
