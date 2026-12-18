## hermes-otel installed

Hermes 0.21+ has installed the OpenTelemetry packages this plugin needs into
its own virtualenv, and re-applies them after `hermes update`. Enable the
plugin (`hermes plugins enable hermes_otel`) and restart the gateway if one
is running.

Only if you installed with `--no-deps`, disabled lazy installs, or run a
Hermes older than 0.21:

```bash
/path/to/hermes-agent/venv/bin/pip install -r ~/.hermes/plugins/hermes_otel/requirements.txt
```

### What is captured

- `content_capture: full` is the default: every prompt and response goes to
  your backends, unclipped. `preview` keeps 1200-character previews; `off`
  records no content.
- The local store (`$HERMES_HOME/hermes_otel_local.db`) keeps recent spans,
  metrics and logs on this machine, with no backend. It and `debug.log` are
  owner-only (`0600`).
- Nothing leaves the machine until you configure a backend.

### Send to a backend

Set one variable in `$HERMES_HOME/.env`, for example
`OTEL_PHOENIX_ENDPOINT=http://localhost:6006/v1/traces`, or list backends in
`$HERMES_HOME/hermes_otel.yaml`:

```yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
```

Every backend and its variables:
https://briancaffey.github.io/hermes-otel/backends/overview

Keep your settings in `$HERMES_HOME/hermes_otel.yaml`, not in this
directory: an update replaces this directory.

### Verify

Start Hermes and look for these lines in its log:

```text
[hermes-otel] ✓ Phoenix at http://localhost:6006/v1/traces (traces only)
[hermes-otel] Registered 35 hooks
```

To see the traces with no backend, open the **OpenTelemetry** page in Hermes
Desktop (switch the plugin on under Settings → Plugins).

Nothing showing up? Set `HERMES_OTEL_DEBUG=true` in `$HERMES_HOME/.env` and
restart. The plugin then writes `debug.log` in this directory.

Docs: https://briancaffey.github.io/hermes-otel/
