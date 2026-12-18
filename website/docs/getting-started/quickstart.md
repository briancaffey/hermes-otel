---
sidebar_position: 2
title: "Quickstart"
description: "Install hermes-otel, see your first Hermes trace in Hermes Desktop, then send it to a local Phoenix."
---

# Quickstart

You install the plugin, run one Hermes turn, and open its trace in Hermes Desktop. No backend is needed for that. Then you send the same traces to a local [Phoenix](https://github.com/Arize-ai/phoenix).

## 1. Install the plugin

```bash
hermes plugins install hermes_otel
hermes plugins enable hermes_otel
```

Hermes installs the `opentelemetry-*` packages into its own venv. Other ways to install are in [Installation](/getting-started/installation).

## 2. Run one turn

Restart the gateway so it loads the plugin. Then send Hermes a message that uses a tool, for example "list the files in my home directory":

```bash
hermes
```

The plugin prints a startup banner. With no backend configured it includes:

```text
[hermes-otel] ✓ Local store active
[hermes-otel] Registered 35 hooks
```

The hook count depends on the Hermes version ([Verifying the install](/getting-started/installation#verifying-the-install)).

## 3. Open the trace in Hermes Desktop

1. In Hermes Desktop open **Settings → Plugins** and switch **OpenTelemetry** on.
2. Open **OpenTelemetry** in the navigation (<kbd>Cmd/Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>O</kbd>).
3. Open the turn in **Live** or **Traces**.

The data comes from the [local store](/configuration/local-store), a SQLite file in your Hermes home. See [Hermes Desktop](/desktop) for the views.

![A terminal tool call selected in the Desktop trace inspector](/img/desktop/trace-tool.png)

The trace has this shape:

```text
invoke_agent hermes.session
└── hermes.turn
    ├── hermes.logical_llm_call
    │   └── chat <model>          the model asks to run a command
    ├── execute_tool terminal     the command runs
    └── hermes.logical_llm_call
        └── chat <model>          the model reads the result and answers
```

[The span tree](/architecture/span-hierarchy) explains each span.

## 4. Send traces to Phoenix

Start Phoenix. The Compose file is in the repository, not in the installed plugin:

```bash
mkdir -p ~/hermes-otel-backends && cd ~/hermes-otel-backends
curl -fsSLO https://raw.githubusercontent.com/briancaffey/hermes-otel/main/docker-compose/phoenix/docker-compose.yaml
docker compose -f docker-compose.yaml up -d
```

Add two lines to `~/.hermes/.env`:

```bash
OTEL_PHOENIX_ENDPOINT=http://localhost:6006/v1/traces
OTEL_PROJECT_NAME=hermes-agent
```

One endpoint variable selects one backend. For several backends, use a `backends:` list in `~/.hermes/hermes_otel.yaml` ([Multi-backend](/backends/multi-backend)).

Restart the gateway and run another turn. The banner now shows:

```text
[hermes-otel] ✓ Phoenix at http://localhost:6006/v1/traces (traces only)
[hermes-otel] ✓ Phoenix reachable at localhost:6006 (<n> ms)
```

If it says `Phoenix unreachable`, the container is not up yet. Open http://localhost:6006 and pick the `hermes-agent` project. Phoenix now also appears in the Desktop source picker.

## Next

- [Backends](/backends/overview): pick another destination.
- [Content capture](/configuration/conversation-capture) and [privacy](/configuration/privacy): what text is recorded.
- [Configuration](/configuration/overview): the config file.

:::info Nothing shows up?
Set `HERMES_OTEL_DEBUG=true` in `~/.hermes/.env` (Hermes loads that file over the shell) and read `~/.hermes/plugins/hermes_otel/debug.log`. See [Debug logging](/development/debug-logging).
:::
