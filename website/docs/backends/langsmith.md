---
sidebar_position: 6
title: "LangSmith"
description: "Send Hermes traces to LangSmith over OTLP, as a regular backends: entry."
---

# LangSmith

[LangSmith](https://smith.langchain.com) is LangChain's tracing platform. It takes OpenTelemetry traces at `https://api.smith.langchain.com/otel` (EU: `https://eu.api.smith.langchain.com/otel`). It is cloud-only (self-host is enterprise), with a free personal tier.

| `type:` | `langsmith` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | none (cloud) |
| Checked on 2.0 | not yet |

## Configuration

In `~/.hermes/hermes_otel.yaml`:

```yaml
backends:
  - type: langsmith
    api_key_env: LANGSMITH_API_KEY   # or api_key: lsv2_... inline
    project: hermes-agent            # optional: the Langsmith-Project header
    # region: eu                     # optional: the EU host
    # endpoint: https://api.smith.langchain.com   # optional: the plugin appends /otel/v1/traces
```

Or from the environment, with no file:

```bash
export OTEL_LANGSMITH_API_KEY="lsv2_..."       # turns LangSmith on in env-var mode
export OTEL_LANGSMITH_PROJECT="hermes-agent"   # optional
```

`LANGSMITH_API_KEY`, `LANGSMITH_PROJECT` and `LANGSMITH_ENDPOINT` (the SDK's API base) fill in values but select nothing on their own. They need the `OTEL_LANGSMITH_*` opt-in or a `backends:` entry ([why](/configuration/environment-variables)).

The plugin sends `x-api-key: <key>` and, when a project is set, `Langsmith-Project: <project>`. Without a project, traces go to the key's default project. Metrics and logs are off: the OTLP ingest serves traces only.

## What you'll see

Each Hermes turn is one trace rooted at `invoke_agent hermes.session`, with `hermes.turn`, `hermes.logical_llm_call`, `chat` and `execute_tool` spans below it. They carry the OTel GenAI attributes (`gen_ai.usage.*`, `gen_ai.request.model`, the conversation id) that LangSmith's ingest maps onto its run fields; see LangSmith's OpenTelemetry docs for the mapping.

There is no read adapter. Read the traces in LangSmith's UI, or use the local store.

## Migrating from `LANGSMITH_TRACING` {#migrating-from-langsmith_tracing}

Up to 1.25 the plugin used LangSmith's run-tree API, selected by `LANGSMITH_TRACING=true`. That path is gone and `LANGSMITH_TRACING` selects nothing.

| 1.25 and older (run-tree client) | Now (OTLP) |
|---|---|
| `LANGSMITH_TRACING=true` + `LANGSMITH_API_KEY` | `OTEL_LANGSMITH_API_KEY=...` (or a `backends:` entry with `api_key_env: LANGSMITH_API_KEY`) |
| `LANGSMITH_PROJECT` | still read; or `OTEL_LANGSMITH_PROJECT` / `project:` on the entry |
| `LANGSMITH_ENDPOINT` (API base) | still read; the plugin appends `/otel/v1/traces` |
| `LANGSMITH_WORKSPACE_ID` | not sent (the OTLP ingest takes the workspace from the key) |
| LangSmith **or** fan-out | LangSmith **and** every other backend |
| `pip install langsmith` for uuid7 run ids | not needed; ids are OTel trace and span ids |

## Troubleshooting

**401 from LangSmith.** The key must be a LangSmith API key (`lsv2_...`). Hermes Desktop's Setup view shows the entry's `x-api-key` header, masked.

**Traces land in the wrong project.** Set `project:` on the entry or `OTEL_LANGSMITH_PROJECT`.

**Nothing exported in env-var mode.** `LANGSMITH_API_KEY` alone is ignored. The plugin logs `LANGSMITH_API_KEY is set, but env-var mode only exports to LangSmith when one of OTEL_LANGSMITH_API_KEY, OTEL_LANGSMITH_ENDPOINT is also set`. Set `OTEL_LANGSMITH_API_KEY`.
