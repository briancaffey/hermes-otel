---
sidebar_position: 1
title: "Installation"
description: "Install hermes-otel from the Hermes plugin catalog, from this repository or with pip, enable it, upgrade it, and verify it loaded."
---

# Installation

The plugin has two parts:

1. **The plugin files** at `~/.hermes/plugins/hermes_otel/`. Hermes finds them through `plugin.yaml`.
2. **The Python dependencies**, which must be importable from the Hermes venv. Hermes 0.21 and later installs them for you from `python_dependencies` in `plugin.yaml`, pinned against Hermes's own lock file, and again after every `hermes update`.

## What leaves your machine

Span data, including prompts, tool arguments and tool output, goes only to the backends you configure. The default is complete text (`content_capture: full`); `preview` clips it to 1200 characters and `off` records none ([Privacy](/configuration/privacy)). With no backend, the plugin writes only to the [local store](/configuration/local-store) under `$HERMES_HOME` and sends nothing.

The packages installed into the Hermes venv are `opentelemetry-api`, `opentelemetry-sdk`, `opentelemetry-exporter-otlp-proto-http`, `opentelemetry-exporter-otlp-proto-grpc`, `opentelemetry-instrumentation-logging` (with its `opentelemetry-instrumentation` base) and PyYAML.

## From the plugin catalog

```bash
hermes plugins install hermes_otel
hermes plugins enable hermes_otel
```

The catalog name, the manifest name, the install directory and the id you enable are all `hermes_otel`. Only the GitHub repository is spelled `hermes-otel`. `hermes plugins list` shows a catalog install as `catalog:community@<sha>`; the catalog pin can lag the newest release.

## From this repository

To run the newest `main`:

```bash
hermes plugins install briancaffey/hermes-otel/hermes_otel --enable
```

The trailing `/hermes_otel` is the plugin package inside the repository. Hermes installs only that folder: the Python modules, `plugin.yaml`, the bundled skill, the Desktop page and the web dashboard tab. Docs, tests and Compose stacks stay in the repository, so Hermes's security scan of the plugin tree does not see them.

## Installed is not enabled

The plugin loads only when it is enabled (`--enable`, or `hermes plugins enable hermes_otel`). A running gateway loads it on restart. To see it in Hermes Desktop, also [switch on its Desktop page](/desktop#turn-it-on).

## Manual dependency install

Hermes does not touch the venv when you install with `--no-deps`, when `security.allow_lazy_installs: false` is set, or on Hermes older than 0.21. Then install the dependencies yourself:

```bash
<hermes venv>/bin/pip install -r ~/.hermes/plugins/hermes_otel/requirements.txt
```

## Upgrading {#upgrading}

| Installed from | Upgrade with |
|---|---|
| Catalog | `hermes plugins update hermes_otel`. It moves only when the catalog pin moves. |
| Repository | `hermes plugins install briancaffey/hermes-otel/hermes_otel --force`, then `hermes plugins enable hermes_otel` (a `--force` reinstall leaves it disabled). `hermes plugins update` refuses a repository install. |
| pip | Change the release in the archive URL and rebuild the image. |

:::warning A reinstall replaces the plugin directory
Anything you keep inside `~/.hermes/plugins/hermes_otel/` is deleted. The plugin itself writes only `debug.log` there (with `HERMES_OTEL_DEBUG` on), so a reinstall also deletes the debug log. The config is `$HERMES_HOME/hermes_otel.yaml` and the local store is `$HERMES_HOME/hermes_otel_local.db`. If an old `config.yaml` is still inside the plugin directory, move it out first:

```bash
mv ~/.hermes/plugins/hermes_otel/config.yaml ~/.hermes/hermes_otel.yaml
```
:::

An install made from the repository root (`briancaffey/hermes-otel` with no `/hermes_otel`) cannot be upgraded in place. Remove it and install again from the subfolder.

Upgrading from 1.x to 2.0 changes span names and config keys: read [Migrating to 2.0](/guides/migrating-to-2) first.

## Installing from a clone

For development, install the package into the Hermes venv in editable mode and link the plugin folder to your working copy:

```bash
git clone https://github.com/briancaffey/hermes-otel.git ~/git/hermes-otel
<hermes venv>/bin/pip install -e ~/git/hermes-otel
ln -s ~/git/hermes-otel/hermes_otel ~/.hermes/plugins/hermes_otel
```

## Installing with pip (PyPI, container images) {#pip}

The package registers itself in Hermes's `hermes_agent.plugins` entry-point group. Installing it into Hermes's Python is enough for Hermes to find it, which suits images with a read-only root filesystem and internal PyPI mirrors.

From PyPI (into the Hermes venv):

```bash
<hermes venv>/bin/pip install "hermes-otel==2.0.1"
```

Pin the exact version in an image or a `requirements.txt`; for a hash-pinned install, resolve the hashes once and check that file into your repository:

```bash
pip download --no-deps "hermes-otel==2.0.1" -d wheelhouse
pip hash wheelhouse/hermes_otel-2.0.1-*.whl   # then install with --require-hashes and the hash lines
```

The official Hermes image has no pip or uv in its venv, so copy uv in:

```dockerfile
FROM nousresearch/hermes-agent:v0.22.5
COPY --from=ghcr.io/astral-sh/uv:0.9.5 /uv /usr/local/bin/uv
RUN uv pip install --no-cache --python /opt/hermes/.venv/bin/python "hermes-otel==2.0.1"
```

Every release publishes the sdist and wheel to PyPI through trusted publishing, with PEP 740 attestations ([Releasing](/development/releasing#pypi)). A version that is not on PyPI yet (a release from before the first PyPI publish, or a commit on `main`) installs from the GitHub release archive instead:

```dockerfile
RUN uv pip install --no-cache --python /opt/hermes/.venv/bin/python \
      https://github.com/briancaffey/hermes-otel/archive/refs/tags/hermes-otel-v2.0.1.tar.gz
```

Then add `hermes_otel` to `plugins.enabled` in the Hermes `config.yaml`, or run `hermes plugins enable hermes_otel` once. `hermes plugins list` shows the source `entrypoint`.

| Difference from a directory install | |
|---|---|
| No web dashboard tab | Hermes reads dashboard tabs only from plugin directories. Traces, metrics and logs are not affected. |
| A directory install wins | If `plugins/hermes_otel/` exists in the Hermes home, Hermes loads that copy and ignores the entry point. |
| Nothing is written next to the code | The config, the local store and the debug log live under `$HERMES_HOME`. |

## Optional extras

| Extra | Install | Purpose |
|---|---|---|
| `pynvml` (NVIDIA) or `amdsmi` (AMD, match your ROCm) | Install into the Hermes venv. | GPU readings for [host metrics](/configuration/host-metrics). CPU readings need only `psutil`, which ships with Hermes. |

## Requirements

- **Python 3.10 or later** for the plugin (CI tests 3.10, 3.11 and 3.13). Hermes's own venv is 3.11 or later.
- **Hermes Agent 0.21 or later** (`requires_hermes` in the manifest). Older builds may load the plugin but are not tested and need the manual dependency install.
- **A backend is optional.** Without one the plugin writes to the local store only. See [Backends](/backends/overview).

## Verifying the install

On startup the plugin prints a banner, for example with Phoenix configured:

```text
[hermes-otel] ✓ Phoenix at http://localhost:6006/v1/traces (traces only)
[hermes-otel] ✓ content_capture=full — complete prompts and responses on every chat span (set content_capture: preview or off to reduce)
[hermes-otel] ✓ Local store active
[hermes-otel] ✓ Phoenix reachable at localhost:6006 (<n> ms)
[hermes-otel] Registered 35 hooks
```

The reachability line comes from a background thread, so it can appear later. 35 is every hook `plugin.yaml` declares. `logs.events.stream_chunks: true` adds `on_stream_delta` (36). A Hermes build that does not know a hook name registers fewer.

If you see `Registered 0 hooks` or no banner:

- Check that `hermes plugins list` shows `hermes_otel` as enabled.
- Check that the SDK imports: `<hermes venv>/bin/python -c "import opentelemetry.sdk"`. A missing SDK logs `✗ OpenTelemetry packages not available`.
- Turn on [debug logging](/development/debug-logging).

## Uninstalling

```bash
hermes plugins remove hermes_otel
```

The OpenTelemetry packages stay in the Hermes venv; remove them with `pip uninstall` if nothing else uses them. To keep the plugin but stop it, run `hermes plugins disable hermes_otel` or set `HERMES_OTEL_ENABLED=false`.
