---
sidebar_position: 30
title: "Comet Opik"
description: "Send Hermes traces to a self-hosted Opik or Comet cloud: threads per session, span types, model, usage and cost per call."
---

# Comet Opik

[Opik](https://github.com/comet-ml/opik) (Apache-2.0) is Comet's LLM evaluation and tracing platform. It maps both conventions the plugin emits (`gen_ai.*` and OpenInference `llm.*`) onto its own model: a thread per Hermes session, a type per span (`llm`, `tool`, `general`), and model, provider, usage and estimated cost per call. Run it self-hosted (seven containers, about 2.1 GB resident, or the Helm chart) or on Comet cloud (free tier).

| `type:` | `opik` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | `docker-compose/opik/`: Opik 2.4.18 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Opik 2.4.18.** Read back: 28 spans typed `general` (session, turn), `llm` (logical, chat) and `tool`; the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; each trace's usage equals the sum of its chat spans.
:::

## Quick start

### Self-hosted

```bash
docker compose -f docker-compose/opik/docker-compose.yaml up -d    # first start ≈ 1 min (migrations)
```

```yaml
backends:
  - type: opik
    endpoint: http://localhost:5173
    project: hermes-agent          # optional; Opik's "Default Project" otherwise
```

The startup log shows `✓ Comet Opik at http://localhost:5173/api/v1/private/otel/v1/traces (traces only)`. Open `http://localhost:5173` (no login) → Projects → hermes-agent → Traces.

### Comet cloud

```bash
export OPIK_API_KEY="..."          # Comet API key
export OPIK_WORKSPACE="my-team"
```

```yaml
backends:
  - type: opik                      # endpoint defaults to https://www.comet.com/opik
    api_key_env: OPIK_API_KEY
    workspace: my-team
    project: hermes-agent
```

## Configuration reference

The traces URL is a vendor path (`/api/v1/private/otel/v1/traces`); the plugin completes it from the base. The key goes in a **bare** `Authorization` header, not `Bearer`. Headers with no value are omitted, which is what a self-hosted stack wants.

| Field | Meaning |
|---|---|
| `endpoint` | Opik base URL (`http://localhost:5173`), the SDK's `…/api` form, or a full traces URL. Default `https://www.comet.com/opik`. Also `OTEL_OPIK_ENDPOINT` / `OPIK_URL_OVERRIDE`. |
| `api_key` / `api_key_env` | Comet API key, sent as bare `Authorization`. Cloud only. Falls back to `OTEL_OPIK_API_KEY`, then `OPIK_API_KEY`. |
| `workspace` | Comet workspace, sent as `Comet-Workspace`. Cloud only. Falls back to `OPIK_WORKSPACE`. |
| `project` / `project_env` | Opik project, sent as `projectName`. Falls back to `OPIK_PROJECT_NAME`; "Default Project" when unset. |
| `metrics` / `logs` | Off by default: only `/traces` exists under the OTLP prefix. |
| `headers` | Extra headers, merged on top (your `Authorization` wins). |

## Single backend (env vars)

```bash
export OTEL_OPIK_API_KEY="..."     # cloud: enables Opik, default host
export OPIK_WORKSPACE="my-team"
# or, self-hosted:
export OTEL_OPIK_ENDPOINT=http://localhost:5173
export OTEL_PROJECT_NAME=hermes-otel-opik
```

The Opik SDK's variables (`OPIK_API_KEY`, `OPIK_URL_OVERRIDE`, `OPIK_WORKSPACE`, `OPIK_PROJECT_NAME`) fill in values but never turn export on.

## Check the data

```bash
curl -s 'http://localhost:5173/api/v1/private/traces?project_name=hermes-agent&size=5'
curl -s 'http://localhost:5173/api/v1/private/spans?project_name=hermes-agent&size=20'
```

Each trace's `thread_id` is the Hermes session id. Cost is `null` for models missing from Opik's price table (seen with `nvidia/nemotron-3-nano-omni` on 1.x); OpenAI and Anthropic models get `total_estimated_cost`.

## Caveats

- **The root's token roll-up is not sent to Opik.** Opik sums usage over every span, so the turn's roll-up on the session span and `hermes.turn` would double the trace's tokens and cost. The `opik` type defaults to `root_usage: false`: this entry's exporter sends those two spans without `gen_ai.usage.*` / `llm.token_count.*` (`hermes.cost.*` and the rest stay). Opik's trace totals then equal the sum of the `chat` spans. Other backends in the same config still get the roll-up. Set `root_usage: true` to send it anyway.
- **Traces only.** `/metrics` and `/logs` under the OTLP prefix answer 404. For token, tool and cost metrics add a second backend ([multi-backend](/backends/multi-backend)).
- The bundled stack leaves out Opik's Python evaluator backend, guardrails and demo data. Online evaluation rules that run Python need the upstream `python-backend`.
- No read adapter: use Opik's UI or REST API, or the local store.

## Troubleshooting

- **`401`**: cloud without a key or workspace. Set `api_key_env` and `workspace`.
- **Traces land in "Default Project"**: set `project` (or `OPIK_PROJECT_NAME`). Opik creates the project on first use.
- **`404` on every export**: the base URL is wrong (use the Opik base or its `/api` form, not the frontend's `/projects` page), or migrations are still running (`docker compose … ps` shows `hermes-otel-opik-backend` healthy after about a minute).
