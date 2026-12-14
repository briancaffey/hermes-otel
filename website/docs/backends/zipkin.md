---
sidebar_position: 7
title: "Zipkin"
description: "Send Hermes traces to Zipkin through the zipkin-otel image: one container, read back by the read adapter."
---

# Zipkin

[Zipkin](https://zipkin.io) (Apache-2.0) is a distributed-tracing UI. The stock `openzipkin/zipkin` image has **no OTLP endpoint**; use the [`zipkin-otel`](https://github.com/openzipkin-contrib/zipkin-otel) image, which adds `POST /v1/traces` on the query port (9411), next to the UI and API v2. Open source, no account.

| `type:` | `zipkin` |
|---|---|
| Signals accepted | traces |
| Read back (`mode: read_only`) | traces |
| Compose stack | `docker-compose/zipkin/`: zipkin-otel 0.3.0 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **zipkin-otel 0.3.0.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; span kinds kept. Dashboard adapter: every check passed.
:::

## Quick start

```bash
docker compose -f docker-compose/zipkin/docker-compose.yaml up -d
```

The origin is enough; the type appends `/v1/traces`:

```yaml
backends:
  - type: zipkin
    endpoint: http://localhost:9411
```

The startup banner reads `✓ Zipkin at http://localhost:9411/v1/traces (traces only)`. Open http://localhost:9411/zipkin, widen the lookback from the default 15 minutes if needed, and search for service `hermes-agent`. Or from the shell:

```bash
curl -s 'http://localhost:9411/api/v2/traces?serviceName=hermes-agent&limit=5' \
  | python3 -c "import json,sys; [print(len(t),'spans', sorted(s['name'] for s in t)) for t in json.load(sys.stdin)]"
```

For a Zipkin elsewhere, point `endpoint` at its query port. It must run the `zipkin-otel` module: `curl -s http://<host>:9411/health` lists `OpenTelemetryHttpCollector{}`.

## What `type: zipkin` does

[Generic OTLP](/backends/otlp) with `metrics: false` and `logs: false` also works. `type: zipkin`:

1. Completes `endpoint` to the traces URL (a bare origin gets `/v1/traces`; a `/v1/metrics` or `/v1/logs` URL is rewritten).
2. Keeps metrics and logs **off**. `/v1/metrics` answers 404. `/v1/logs` answers 202 but keeps a record only as an annotation on a span named by an `event.name` attribute, which the plugin's records do not carry.
3. Prints `✓ Zipkin at <endpoint> (traces only)` at startup.
4. Enables the read adapter.

## Configuration reference

| Field | Meaning |
|---|---|
| `endpoint` | **Required.** Zipkin origin, e.g. `http://localhost:9411`. Also `OTEL_ZIPKIN_ENDPOINT` |
| `query_port` | Read path: the port serving API v2 and the UI (default: the endpoint's port, else `9411`) |
| `service_name` | Read path: the service every search names (default: the `service.name` the plugin exports under) |
| `api_key` / `api_key_env` | Read path: a bearer token for an authenticating proxy; Zipkin has no auth |
| `metrics` / `logs` / `traces` | Per-signal switches. Metrics and logs default off; `metrics: true` only makes sense with a collector in front |
| `headers` | Extra headers on OTLP requests, for a proxy |

No temporality preset (no metrics). The root keeps its token roll-up; Zipkin totals nothing.

## Single backend (env vars)

```bash
export OTEL_ZIPKIN_ENDPOINT=http://localhost:9411
export OTEL_PROJECT_NAME=hermes-otel-zipkin
```

## What you'll see

A standard trace tree. Token counts, model names and message content are tags on each span, in both spellings: look for `gen_ai.usage.input_tokens` or `llm.token_count.prompt`.

What Zipkin changes on the way in (the module's `SpanTranslator`):

- **Every attribute is a string tag**: `"7589"`, `"true"`, `"1442.3"`. Arrays are comma-joined without brackets; kvlists are JSON.
- The OTLP status becomes the `otel.status_code` tag (`OK` / `ERROR`); on ERROR an `error` tag carries the message.
- Span events become annotations: the event name, or `"name":{...}` when the event had attributes. Span links are dropped.
- `service.name` becomes `localEndpoint.serviceName`; a span without it is invisible to search. INTERNAL spans have no kind.

## Read adapter

Hermes Desktop and the other readers use API v2 on the same port:

- Search: `/api/v2/traces` with `serviceName`, `annotationQuery` (`key=value and key2=value2`) for the model, session, tool and error filters, `spanName` (exact match, no prefix) and `minDuration`, inside an `endTs` + `lookback` window. Detail: `/api/v2/trace/{id}`.
- Number and boolean tag values are converted back (except on id-like keys). Annotations become span events again. Roots are spans without a `parentId`.
- `annotationQuery` matches any span of a trace, so a roots-only search re-checks the filter on the root.
- `status = ok` and free text cannot be expressed (API v2 has no negative or body search).
- Each trace links to Zipkin's `/zipkin/traces/{id}` page.

## Caveats

- **Use the `zipkin-otel` image.** `openzipkin/zipkin` and `openzipkin/zipkin-slim` have no `/v1/traces`. The module is experimental upstream and needs 128-bit trace ids (OTLP always sends them).
- Storage is in memory by default (`STORAGE_TYPE=mem`, capped at 500 000 spans): everything is gone when the container stops. Elasticsearch, Cassandra and MySQL stores are also supported.
- The UI searches the last 15 minutes by default; `/api/v2/traces` defaults to 24 hours (`QUERY_LOOKBACK`).
- `annotationQuery` cannot express a value containing ` and ` (no quoting).
- About 300 MB resident.

## Troubleshooting

- **`zipkin requires endpoint`**: no `endpoint:` and no `OTEL_ZIPKIN_ENDPOINT`. There is no default host.
- **Exports succeed but nothing appears**: the server is the stock image (check `/health` for `OpenTelemetryHttpCollector{}`), or the UI lookback is too short.
- **`404` on `/v1/traces`**: stock Zipkin image, or a reverse proxy that forwards only `/zipkin` and `/api`.
