---
sidebar_position: 20
title: "OpenObserve"
description: "OpenObserve: open-source traces, metrics and logs in one container, with HTTP Basic auth."
---

# OpenObserve

[OpenObserve](https://openobserve.ai) is an OpenTelemetry-native platform written in Rust. It takes all three signals on one port and stores them on local disk (S3 in production). The default deployment is one container.

| `type:` | `openobserve` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | traces, metrics, logs |
| Compose stack | `docker-compose/openobserve/`: OpenObserve v1.2.0 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **OpenObserve v1.2.0.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record; metrics: token totals, model calls and 4 tool calls equal the local record; logs: line count per turn equal. Dashboard adapter: Re-checked after the root fix (the session root now carries its turn's model, provider and prompt): every check passed (42 of 42).
:::

## Quickstart

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/openobserve/docker-compose.yaml up -d
export OPENOBSERVE_USER='root@example.com'
export OPENOBSERVE_PASSWORD='Complexpass#123'
```

Open http://localhost:5080 and log in with those credentials.

```yaml
backends:
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    user_env: OPENOBSERVE_USER
    password_env: OPENOBSERVE_PASSWORD
    # stream_name: default

logs:
  capture: true   # Python log lines as OTel logs
```

Restart Hermes. The startup log shows `✓ OpenObserve at http://localhost:5080/api/default/v1/traces`.

## Endpoint

The OTLP URLs are per organization and per signal: `http://HOST:5080/api/<org>/v1/traces` (and `/v1/metrics`, `/v1/logs`). Give the traces URL; the plugin derives the other two. A bare origin (`http://localhost:5080`) is completed with the entry's `org:` (or `OTEL_OPENOBSERVE_ORG`, default `default`). A URL with any path is used as given, so a proxy prefix works.

## What `type: openobserve` does

- Reads `user` / `password`, else the variables `user_env` / `password_env` name, else `OTEL_OPENOBSERVE_USER` / `OTEL_OPENOBSERVE_PASSWORD`, else `OPENOBSERVE_USER` / `OPENOBSERVE_PASSWORD`. Without both the entry is skipped, unless a [`headers_helper`](/configuration/short-lived-credentials) prints the `Authorization` header.
- Sends `Authorization: Basic base64(user:password)` and `stream-name: <stream_name>` (else `OTEL_OPENOBSERVE_STREAM`, default `default`).
- Sends traces, metrics and logs.

Port 5080 serves the UI and OTLP/HTTP; 5081 is OTLP/gRPC (unused). Neither collides with another stack in the repo.

## In the UI

- **Traces:** spans indexed with every attribute; SQL-style search.
- **Metrics:** `hermes_*` series with their resource attributes.
- **Logs:** with `logs: {capture: true}`. A line logged during a turn carries its `trace_id`, `span_id` and `hermes_session_id` (OpenObserve replaces dots with underscores); `hermes_log_attribution` says how the ids were found. Lines between turns or from unattributed threads have an empty `trace_id`. See [OTel logs](/configuration/logs#where-the-ids-come-from).

## Streams and organizations

Data goes to the stream named by the `stream-name` header, `default` without one. Use a stream per environment with `stream_name: hermes-prod`; manage retention under Settings → Streams. For another organization, create it under Settings → Organizations and put its name in the endpoint path. Invite users under Settings → Users; locally the invite token is in the container logs.

## Reading it back {#dashboard}

The read adapter runs SQL over `/api/<org>/_search` with the exporter's `user` / `password`. It reads only the entry's inline values or `user_env` / `password_env`, not the `OTEL_OPENOBSERVE_*` fallbacks, so name them on the entry.

| Key | Meaning |
|---|---|
| `query_port` | search API port (default `5080`) |
| `stream_name` / `stream` | trace stream (default `default`) |
| `logs_stream` | log stream (default: `stream_name`, else `default`) |
| `service_name` | service whose metrics are charted (default: the plugin's `service.name`); metric streams are shared by every service in the org |
| `trace_window_days` | how far back a trace lookup searches (default `90`) |
| `ui_url` | base URL of the "open in OpenObserve" links (default: the query origin) |

The adapter maps underscored attribute names (`llm_model_name`) back to the dotted ones. An event filter returns nothing until the stream has ingested its first event.

## Troubleshooting

**401 in the agent logs.** The credentials do not match `ZO_ROOT_USER_EMAIL` / `ZO_ROOT_USER_PASSWORD` in the compose file. For a password rotated while Hermes runs, use a [`headers_helper`](/configuration/short-lived-credentials#example-a-rotated-password-openobserve); the plugin re-runs it on the first 401 and retries the batch.

**`✓ OpenObserve at ...` but no traces.** The URL needs the org segment (`/api/default/v1/traces`). OpenObserve answers 404 on an unknown path, which the banner cannot see. Set `HERMES_OTEL_DEBUG=true` and check `debug.log` for the failed batch.

**400 on export.** The `stream-name` header is missing or invalid; `docker logs hermes-otel-openobserve` shows the validation error.

**Data gone after recreating.** Data is in the `oo_data` volume: `down` keeps it, `down -v` drops it.

## Production

The compose runs standalone disk mode. For production add object storage (`ZO_S3_*`), etcd or Postgres for metadata, and a TLS proxy in front of 5080. See [OpenObserve's HA docs](https://openobserve.ai/docs/ha_and_production/).

## See also

- [OTel logs](/configuration/logs) and [Multi-backend fan-out](/backends/multi-backend).
- [`docker-compose/openobserve/README.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/openobserve/README.md).
