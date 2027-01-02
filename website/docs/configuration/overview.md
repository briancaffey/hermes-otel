---
sidebar_position: 5
title: "Overview"
description: "How to configure hermes-otel: the config file, env vars, and when a change takes effect."
---

# Configuration overview

hermes-otel reads two sources:

1. **Environment variables.** Pick one backend, hold secrets, and override any scalar setting (`HERMES_OTEL_*`).
2. **The config file** `hermes_otel.yaml`. Shape the telemetry and list several backends.

Both are optional. With nothing set, the plugin writes to the [local store](/configuration/local-store) only. One backend variable, for example `OTEL_PHOENIX_ENDPOINT`, is enough to export.

An env var wins over the file, and the file wins over the default. See [Environment variables](/configuration/environment-variables) for the details.

## Where the config file lives

The plugin checks three locations in this order:

| Order | Location | Notes |
|---|---|---|
| 1 | `$HERMES_OTEL_CONFIG` | An explicit path. Used even if the file is missing, so a typo is reported. |
| 2 | `$HERMES_HOME/hermes_otel.yaml` | **Recommended.** It survives an upgrade. `$HERMES_HOME` defaults to `~/.hermes`. |
| 3 | `$HERMES_HOME/plugins/hermes_otel/config.yaml` | Still read, but **deleted by every reinstall**, which replaces the plugin directory. See [Upgrading](/getting-started/installation#upgrading). |

If both 2 and 3 exist, 2 wins and the plugin logs a warning.

The repository ships an annotated template, `config.yaml.example`:

```bash
curl -o ~/.hermes/hermes_otel.yaml \
  https://raw.githubusercontent.com/briancaffey/hermes-otel/main/config.yaml.example
```

In string values, `${VAR}` is replaced with the environment variable's value when the file loads. An unset variable stays as literal text and logs one warning.

The file needs `PyYAML`. Hermes installs it with the plugin's other dependencies (`hermes plugins enable hermes_otel`). If PyYAML is missing, or the YAML is malformed, the plugin logs one warning and uses env vars and defaults. It never crashes Hermes.

## One backend or several

| How | Set | Behaviour |
|---|---|---|
| Env vars | One backend's variables | If several backends are set, the first in `ENV_PRIORITY` (`hermes_otel/backend_specs.py`) wins: LangSmith first, Phoenix last. |
| File | A `backends:` list | Env-var detection is skipped. An invalid entry is skipped with a warning. If every entry fails at startup (for example, a missing endpoint), the plugin writes to the local store only (unless the local store is off). If every entry is dropped while the file loads (for example, no `type`), env-var detection runs as if there were no list. See the [config schema](/reference/config-schema#backends-entries). See [Multi-backend](/backends/multi-backend). |

Each destination can also read, write or both. See [Read and write modes](/configuration/read-write-modes).

## Where to find a setting

| I want to… | See |
|---|---|
| Pick a backend | [Backends overview](/backends/overview) |
| Send to several backends | [Multi-backend](/backends/multi-backend) |
| Sample traces | [Sampling](/configuration/sampling) |
| Hide or redact content | [Privacy](/configuration/privacy) |
| Capture the full conversation | [Conversation capture](/configuration/conversation-capture) |
| Export logs | [Logs](/configuration/logs) |
| Tune batch export | [Batch export](/configuration/batch-export) |
| See every field | [Config schema](/reference/config-schema) |
| See every env var | [Env var reference](/reference/env-vars) |

## When a change takes effect

The plugin reads its configuration when Hermes loads it: at the start of every `hermes` process, and when Hermes reloads its plugins. A gateway started before an edit keeps its old values until it restarts or reloads.

On a reload, the plugin compares a **fingerprint** of the resolved configuration: a SHA-256 over the file, the `HERMES_OTEL_*` overrides and the defaults, with key order ignored and secrets hashed.

- Same fingerprint: nothing changes. Exporters keep running, and a turn that is running stays one trace.
- Different fingerprint: the plugin flushes and shuts down the old pipeline, then builds a new one. It logs both short fingerprints, for example `config changed (0a1b2c3d4e5f → 9f8e7d6c5b4a)`. Spans still open are ended with `hermes.span.ended_by=sweep` and exported by the old pipeline.

The About view in Hermes Desktop shows the short fingerprint, so you can check which configuration the gateway runs. A credential read through a `<field>_env` variable is not part of the fingerprint; the variable's name is.

## Turn the plugin off without uninstalling

```bash
export HERMES_OTEL_ENABLED=false
```

or, in the config file:

```yaml
enabled: false
```

The plugin logs `Disabled via config (enabled=false)`. It builds no pipeline and registers no hooks. Restart Hermes after setting it back to `true`.
