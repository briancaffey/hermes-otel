---
sidebar_position: 12
title: "W&B Weave"
description: "Send Hermes traces to W&B Weave over OTLP/HTTP, with GenAI agent attributes."
---

# W&B Weave

[W&B Weave](https://docs.wandb.ai/weave/) is W&B's tracing and evaluation product for LLM and agent applications. The plugin exports to Weave's OTLP trace endpoint directly, so you do not need the Weave SDK as a second tracing layer. It runs on W&B Cloud, Dedicated Cloud or Self-Managed, and needs a W&B account.

| `type:` | `weave` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | none (W&B cloud) |
| Checked on 2.0 | not yet |

## Quick start

Create a W&B API key and set it in your shell:

```bash
export WANDB_API_KEY="..."
```

Add the backend to `hermes_otel.yaml`:

```yaml
backends:
  - type: weave
    api_key_env: WANDB_API_KEY
    entity: my-team
    project: hermes-agent
```

The plugin fills in the endpoint `https://trace.wandb.ai/otel/v1/traces`, the `wandb-api-key` header, and the `wandb.entity` and `wandb.project` resource attributes that route the spans. The startup log shows `✓ W&B Weave at https://trace.wandb.ai/otel/v1/traces`. Without a key the entry is skipped at startup.

## Configuration reference

| Field | Meaning |
|---|---|
| `api_key` / `api_key_env` | W&B API key. Falls back to `OTEL_WEAVE_API_KEY`, then `WANDB_API_KEY`. |
| `entity` / `entity_env` | W&B team or user name. Falls back to `WANDB_ENTITY` / `DEFAULT_WANDB_ENTITY`. |
| `project` / `project_env` | W&B project name. Falls back to `WANDB_PROJECT` / `DEFAULT_WANDB_PROJECT`. |
| `base_url` | W&B base URL. `https://trace.wandb.ai` becomes `/otel/v1/traces`; Dedicated Cloud such as `https://acme.wandb.io` becomes `/traces/otel/v1/traces`. Falls back to `OTEL_WEAVE_BASE_URL`, then `WANDB_BASE_URL`. |
| `endpoint` | Optional full OTLP traces URL; overrides `base_url`. Also `OTEL_WEAVE_ENDPOINT` / `WANDB_OTLP_ENDPOINT`. |
| `metrics` / `logs` / `traces` | Per-signal switches. Traces on; metrics and logs off, because W&B documents this endpoint for traces only. |
| `headers` | Extra headers, merged on top of `wandb-api-key`. |

The routing attributes can also go at the top level:

```yaml
resource_attributes:
  wandb.entity: my-team
  wandb.project: hermes-agent

backends:
  - type: weave
    api_key_env: WANDB_API_KEY
```

If both places set `wandb.entity` or `wandb.project`, the values must match. A mismatch or a missing value stops the pipeline at startup with `✗ pipeline init failed: …`.

## Single backend (env vars)

Without a `backends:` list, the plugin picks Weave when `OTEL_WEAVE_API_KEY` (or `OTEL_WEAVE_ENDPOINT` / `OTEL_WEAVE_BASE_URL`) and both routing values are set. `WANDB_API_KEY` alone fills in the key but does not turn export on.

```bash
export OTEL_WEAVE_API_KEY="..."
export WANDB_ENTITY="my-team"
export WANDB_PROJECT="hermes-agent"
# optional:
# export OTEL_WEAVE_ENDPOINT="https://trace.wandb.ai/otel/v1/traces"
# export OTEL_WEAVE_BASE_URL="https://acme.wandb.io"
```

## Agent trace shape

The plugin emits GenAI attributes Weave's Agents UI reads, next to the OpenInference ones:

- `invoke_agent hermes.session` and `hermes.turn`: `gen_ai.operation.name=invoke_agent`, `gen_ai.agent.name`, `gen_ai.conversation.id=<session_id>`. `hermes.turn` also carries `wandb.thread_id=<session_id>` and `wandb.is_turn=true`.
- `chat <model>` spans: `gen_ai.operation.name=chat`, model, provider and usage attributes, and `gen_ai.input.messages` / `gen_ai.output.messages` when content capture allows.
- `execute_tool <tool>` spans: `gen_ai.operation.name=execute_tool`, `gen_ai.tool.name`, `gen_ai.tool.call.id`, and tool arguments and results when content capture allows.
- A sub-agent's session span: `gen_ai.operation.name=invoke_agent`, `gen_ai.agent.name=<role>`.

`content_capture: off` drops message bodies, tool arguments and results, and keeps the structural attributes.

## With a local backend

```yaml
resource_attributes:
  wandb.entity: my-team
  wandb.project: hermes-agent

backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
  - type: weave
    api_key_env: WANDB_API_KEY
```

Each backend has its own batch processor, so W&B latency does not slow the Phoenix export.

## Limitations

- **Traces only by default.** Metrics and logs stay off unless you turn them on.
- **No read adapter.** Use the Weave UI, or read a local backend such as Phoenix or the local store.
- **One Weave project per process.** `wandb.entity` and `wandb.project` are resource attributes on the shared tracer provider, so every span goes to the same project.

## See also

- [Send OpenTelemetry Traces to Weave](https://docs.wandb.ai/weave/guides/tracking/otel)
- [Trace your agents](https://docs.wandb.ai/weave/guides/tracking/trace-agents)
- [Multi-backend fan-out](/backends/multi-backend)
