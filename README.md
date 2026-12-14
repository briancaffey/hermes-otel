<p align="center">
  <a href="https://briancaffey.github.io/hermes-otel/">
    <img src="docs/catalog-banner.png" alt="hermes-otel — OpenTelemetry for Hermes Agent: every turn becomes one trace" width="100%">
  </a>
</p>

<p align="center">
  <a href="https://github.com/briancaffey/hermes-otel/actions/workflows/test.yml"><img src="https://github.com/briancaffey/hermes-otel/actions/workflows/test.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/briancaffey/hermes-otel/actions/workflows/deploy-site.yml"><img src="https://github.com/briancaffey/hermes-otel/actions/workflows/deploy-site.yml/badge.svg" alt="Docs site"></a>
  <a href="https://github.com/briancaffey/hermes-otel/releases"><img src="https://img.shields.io/badge/dynamic/toml?url=https%3A%2F%2Fraw.githubusercontent.com%2Fbriancaffey%2Fhermes-otel%2Fmain%2Fpyproject.toml&amp;query=%24.project.version&amp;prefix=v&amp;label=version&amp;color=3fb950" alt="Version"></a>
  <a href="pyproject.toml"><img src="https://img.shields.io/badge/python-3.9%E2%80%933.13-3776AB?logo=python&amp;logoColor=white" alt="Python 3.9 to 3.13"></a>
  <a href="https://opentelemetry.io/docs/specs/otlp/"><img src="https://img.shields.io/badge/OpenTelemetry-OTLP%20HTTP%20%7C%20gRPC-425cc7?logo=opentelemetry&amp;logoColor=white" alt="OpenTelemetry OTLP over HTTP or gRPC"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/briancaffey/hermes-otel?color=58a6ff" alt="License: Apache-2.0"></a>
</p>

<p align="center">
  <b>OpenTelemetry plugin for <a href="https://github.com/nousresearch/hermes-agent">Hermes Agent</a>.</b><br>
  Every Hermes turn becomes one OpenTelemetry trace, with metrics and logs.
  You read it in Hermes Desktop or send it to any OTLP backend.
</p>

> **2.0 changes span names and config keys.** The span tree now matches NVIDIA NeMo Relay's export for Hermes, and the
> `dashboard_live*` settings are now the `local_store:` block. Coming from 1.x, read
> [Migrating to 2.0](https://briancaffey.github.io/hermes-otel/guides/migrating-to-2) before you upgrade.

![A 53-span trace in Hermes Desktop: a turn that delegated to two sub-agents](website/static/img/desktop/trace-fullscreen.png)

## Install

```bash
hermes plugins install hermes_otel
hermes plugins enable hermes_otel
```

Hermes 0.21 and later installs the Python dependencies into its own venv. Restart the gateway, then switch on **OpenTelemetry** under **Settings → Plugins** in Hermes Desktop. With no backend configured, the plugin writes to a local store and sends nothing.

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
- [NeMo Relay parity](https://briancaffey.github.io/hermes-otel/guides/nemo-relay) and [Migrating to 2.0](https://briancaffey.github.io/hermes-otel/guides/migrating-to-2)
- [Configuration](https://briancaffey.github.io/hermes-otel/configuration/overview) and [reference](https://briancaffey.github.io/hermes-otel/reference/config-schema)
- [Contributing](CONTRIBUTING.md) and [changelog](CHANGELOG.md)

## License

Apache-2.0. See [LICENSE](LICENSE).
