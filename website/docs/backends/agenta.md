---
sidebar_position: 15
title: "Agenta"
description: "Send Hermes traces to Agenta, an open-source LLMOps platform with native OTLP ingest and a spans query API the plugin reads."
---

# Agenta

[Agenta](https://github.com/Agenta-AI/agenta) (MIT outside `ee/`) is an open-source LLMOps platform with native OTLP trace ingest. It runs locally (docker compose, eleven containers) or as Agenta Cloud (US / EU, free tier). It reads the OpenInference, OpenLLMetry and OTel GenAI conventions, so spans arrive with span types, token roll-ups and sessions filled in.

| `type:` | `agenta` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | traces |
| Compose stack | `docker-compose/agenta/`: Agenta v0.133.3 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Agenta v0.133.3 (api and web-mobile).** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; span kinds kept. Dashboard adapter: the span tree matches, but trace cards show no model, the model filter finds no 2.0 turn and free-text search for the prompt finds nothing (open). After the root fix (the session root now carries its turn's model, provider and prompt) the model and free-text gaps should be gone; not re-checked live on this backend.
:::

## Quick start

```bash
docker compose -f docker-compose/agenta/docker-compose.yaml up -d      # ~1-2 min
export OTEL_AGENTA_API_KEY="$(docker-compose/agenta/mint-api-key.sh)"
```

The script creates a local account (sign-ups are open on a fresh stack), signs in through SuperTokens and mints a project API key with `POST /api/keys`. Then declare the backend:

```yaml
backends:
  - type: agenta
    endpoint: http://localhost:3060          # the type appends /api/otlp/v1/traces
    api_key_env: OTEL_AGENTA_API_KEY
```

The startup banner reads `✓ Agenta at http://localhost:3060/api/otlp/v1/traces (traces only)`. Open http://localhost:3060 (default login `hermes@example.com` / `HermesOtel-local-1`). The turn is under Observability in the default project.

For Agenta Cloud, leave `endpoint` out and set `region: us` (default) or `eu`. The key comes from the project's settings.

## What `type: agenta` does

The [generic OTLP](/backends/otlp) type also works, with a hand-written `Authorization` header and `metrics: false`, `logs: false`. `type: agenta` instead:

1. Completes `endpoint` to `<origin>/api/otlp/v1/traces` (an origin, `/api`, `/api/otlp` or the full URL all work), or uses the cloud host for `region`.
2. Reads the key from `api_key` / `api_key_env` (then `OTEL_AGENTA_API_KEY`, then the SDK's `AGENTA_API_KEY`) and sends `Authorization: ApiKey <key>`. With no key the entry is skipped at startup.
3. Keeps metrics and logs off: Agenta mounts only the traces route.
4. Turns on the read adapter for the entry.

## Configuration reference

| Field | Meaning |
|---|---|
| `endpoint` | Agenta's origin for a self-hosted stack, e.g. `http://localhost:3060`. Also `OTEL_AGENTA_ENDPOINT` or the SDK's `AGENTA_HOST`. Unset means Agenta Cloud. |
| `region` | `us` (default) or `eu`, for the cloud host when `endpoint` is unset. |
| `api_key` / `api_key_env` | **Required.** A project API key → `Authorization: ApiKey <key>` (fallbacks `OTEL_AGENTA_API_KEY`, `AGENTA_API_KEY`). Prefer `api_key_env`. |
| `metrics` / `logs` / `traces` | Per-signal switches; metrics and logs default **off** (no such routes). |
| `headers` | Extra headers, merged over the generated ones. |
| `ui_url` | Read side: the project's observability page, `http://<host>/w/<workspace>/p/<project>/observability`, for an "open in" link. |
| `service_name` | Read side: the service shown on cards and in the detail's resource, because Agenta does not store resource attributes. Unset means the plugin's own `service.name`. |

No metric-temporality preset (no metrics). The root keeps its token roll-up: Agenta's cumulative total on the root equals the sum of the provider-call spans, so nothing is double-counted.

## Single backend (env vars)

```bash
export OTEL_AGENTA_API_KEY=...                       # alone: Agenta Cloud (US)
export OTEL_AGENTA_ENDPOINT=http://localhost:3060    # self-hosted
export OTEL_PROJECT_NAME=hermes-otel-agenta
```

`AGENTA_API_KEY` alone never switches export on. One `OTEL_AGENTA_*` variable is the opt-in.

## What you'll see

Agenta types every span from its GenAI attributes and groups the turn under the plugin's session (`session.id` → `ag.session.id`). It computes `ag.metrics.tokens` (`cumulative` down the tree, `incremental` per span), `ag.metrics.duration` and, for priced models, `ag.metrics.costs`. The original attributes stay next to Agenta's own under their namespaces (`gen_ai`, `llm`, `hermes`, `openinference`, `input`, `output`).

## Read adapter

Hermes Desktop and the other readers query Agenta through `POST /api/spans/query` with the same project key.

- **Search**: a `TracingQuery` with `windowing` (`oldest` / `newest`, `order: descending`) and `filtering` conditions:
  - `parent_id is null` for roots only;
  - `span_name is` / `startswith` for the name and kind filters, and `span_name is execute_tool <name>` for the tool filter;
  - `attributes` with a dotted `key` and `eq` (`hermes.session_id`, `llm.model_name` or `gen_ai.request.model`, and `k=v` pairs from the raw box);
  - `status_code is` / `is_not STATUS_CODE_ERROR`;
  - free text as `contains` on `input.value`, `output.value`, `ag.data.outputs` and `ag.unsupported.data.inputs`.

  The API accepts a nested `or` group but drops it, so each "or" runs as one query per key, merged client-side. The grammar has no duration field, so the minimum duration is applied to the fetched rows. Span counts come from one more query over the page's trace ids.
- **Detail**: Agenta's nested attribute objects are flattened to dotted keys. Its `ag.data.*`, `ag.meta.*` and `ag.unsupported.*` copies of inputs and outputs are dropped (the plugin's `input.value` and `gen_ai.*.messages` carry them); `ag.metrics.*` and `ag.type.*` are kept. The resource is the entry's `service_name`.
- Current Agenta no longer stores `llm.model_name`, `tool.name` or a root's `input.value` / `output.value` as sent. It keeps `gen_ai.request.model`, `gen_ai.tool.name` and the span name, and moves the text to `ag.data.outputs` / `ag.unsupported.data.inputs`. The search asks both the old and the new keys, and a span missing one of those four keys shows the moved value under it.
- `service` is not a filter (the key is the project). No "open in" link unless `ui_url` names the observability page.

## Caveats

- **Protobuf only** on the OTLP route (the plugin's default). Batches over 10 MB get 413.
- **Asynchronous ingest**: spans pass through a Redis stream and appear a few seconds after export. A 200 means accepted, not stored.
- **Heavy**: eleven containers, about 4 GB of images, about 2 GB resident (api ~900 MB). The upstream stack adds a sandbox runner (needs `SYS_ADMIN` + `/dev/fuse`), playground services, a mobile UI and Traefik.
- **Resource attributes are dropped** on ingest.
- The query API rejects `not_exists` and `eq` on `parent_id` / `status_code` ("only supports comparison and list operators").
- Sign-ups are open on a fresh stack. The compose header lists the local secrets to change before exposing the port.

## Troubleshooting

- **`agenta requires api_key`**: no key resolved. Run `mint-api-key.sh` or copy one from the project settings.
- **401 on every export**: the key belongs to another stack or was deleted (`GET /api/keys` lists the existing prefixes). A request without a key is also 401; a JSON body is 400.
- **Spans missing right after a turn**: ingest is asynchronous; wait a few seconds.
- **Reader says `Agenta needs api_key`**: the adapter reads the same `api_key_env` as the exporter; set it on the entry.
