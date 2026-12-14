---
sidebar_position: 19
title: "Uptrace"
description: "Uptrace: open-source traces, metrics and logs on ClickHouse and Postgres, with a DSN per project."
---

# Uptrace

[Uptrace](https://uptrace.dev) is an open-source OpenTelemetry backend. It stores traces, metrics and logs in ClickHouse and keeps users, projects and alerts in Postgres. Each project has its own ingestion DSN. Premium features need a licence key.

| `type:` | `uptrace` |
|---|---|
| Signals accepted | traces, metrics, logs |
| Read back (`mode: read_only`) | traces, metrics, logs |
| Compose stack | `docker-compose/uptrace/`: Uptrace 2.2.0 |
| Checked on 2.0 | 2026-12-14 |

:::tip Verified live
2026-12-14, hermes-otel 2.0 (unreleased branch), bundled compose stack. Four turns on two models, one with three tool calls. **Uptrace 2.2.0.** Read back: traces: the 2.0 tree (`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool` under the turn), status and chat-span tokens equal the plugin's local record (all four turns in the re-run; the first run lost one to host load); logs: line count per turn equal. Dashboard adapter: Re-run on a quieter host after the root fix and two adapter fixes for 2.2.0 (`startTime` on list rows, no `_trace_id in`): 41 of 42 pass; metric totals read 6 of 9 model calls: the adapter folded Uptrace's per-interval values as running totals; fixed the same day (see [quirks](/backends/quirks)).
:::

## Quickstart

The bundled compose runs ClickHouse, Postgres, Redis and Uptrace only:

```bash
cd ~/.hermes/plugins/hermes_otel
docker compose -f docker-compose/uptrace/docker-compose.yaml up -d
```

Wait about 20 s for the ClickHouse migrations. Open http://localhost:14318 and log in as `admin@uptrace.local` / `admin`.

```yaml
backends:
  - type: uptrace
    endpoint: http://localhost:14318/v1/traces
    dsn_env: UPTRACE_DSN

logs:
  capture: true   # Python log lines as OTel logs
```

```bash
export UPTRACE_DSN='http://project1_secret@localhost:14318?grpc=14317'
```

That DSN belongs to the seeded project (`hermes-agent` in org `hermes-otel`, token `project1_secret`). An inline `dsn:` also works; keep secrets out of the file.

## What `type: uptrace` does

- Reads the DSN from `dsn:`, else the variable `dsn_env:` names, else `OTEL_UPTRACE_DSN`, else `UPTRACE_DSN`. With none set the entry is skipped at startup.
- Sends it as the `uptrace-dsn` header on every request; Uptrace routes by it. `type: otlp` cannot build this header.
- Sends traces, metrics and logs, metrics as delta (the type's preset).

## Ports

| Port | Service | Purpose |
|---|---|---|
| 5432 | Postgres | metadata |
| 8123 | ClickHouse | HTTP |
| 9000 | ClickHouse | native protocol |
| 14317 | Uptrace | OTLP/gRPC |
| 14318 | Uptrace | **UI and OTLP/HTTP: the plugin exports here** |

14318 avoids 4318, which LGTM, Jaeger and an upstream SigNoz install use (the bundled SigNoz stack maps 4328). A host PostgreSQL on 5432 is the likely conflict: stop it or remap (`ports: ["5433:5432"]`).

## In the UI

- **Traces:** every attribute is searchable; group by `llm.model_name`, `openinference.span.kind`, `hermes.session.kind`.
- **Metrics:** PromQL over `hermes_*`, for example `hermes_session_count_total`, `hermes_token_usage_total`.
- **Logs:** with `logs: {capture: true}`. A line logged during a turn carries its `trace_id`, `span_id`, `hermes.session_id` and `hermes.log.attribution`. Lines between turns, or from another thread while several sessions run, have no trace id. See [OTel logs](/configuration/logs#where-the-ids-come-from).

## Reading it back {#dashboard}

The read adapter uses Uptrace's `/internal/v1` API. It authenticates with a **user** token, not the DSN's project token:

```yaml
  - type: uptrace
    endpoint: http://localhost:14318/v1/traces
    dsn_env: UPTRACE_DSN
    user_token_env: UPTRACE_USER_TOKEN   # Settings → API tokens; the stack seeds user1_secret
    # query_port: 443                    # behind an HTTPS ingress
    # project_id: 1
```

- The API differs between Uptrace versions. The adapter probes once per process and shows the result as `api_dialect` in its status. It reads 2.0, 2.1 and 2.2 (2.2 list rows carry `startTime`, and 2.2 refuses `_trace_id in (...)`, so the adapter sends `or` terms).
- Metrics use MQL. A counter supports only its per-interval sum; other aggregates fall back to it.
- Logs filter on level, `_trace_id`, `hermes_session_id`, `otel_library_name` (logger), `event_name` and text. Log queries are pinned to the agent's service name, so Uptrace's own lines stay out; `service_name: off` removes the pin.
- Timestamps are milliseconds and attribute keys arrive with underscores; the adapter maps them back to the dotted names.

## Rotating the DSN

The seeded token is for local use. To change it, edit `project_tokens[0].token` in `docker-compose/uptrace/uptrace.yml`, restart (`seed_data.update: true` applies it on boot) and update `UPTRACE_DSN`. Or rotate it in Settings → Projects.

For production: turn off `seed_data` after bootstrap, set a real `service.secret`, point `ch_cluster` at a real ClickHouse cluster, add TLS behind a proxy and replace the seeded users. See [Uptrace's production docs](https://uptrace.dev/get/hosted/production).

## Troubleshooting

**`unauthorized` in the agent logs.** The `uptrace-dsn` header is missing or does not match `project_tokens[0].token`.

**`✓ Uptrace at ...` but no traces.** First traces can take 10–30 s. Then check `docker logs hermes-otel-uptrace` for ClickHouse errors.

**ClickHouse unhealthy.** Another ClickHouse (a SigNoz stack) holds 8123 or 9000.

**Postgres unhealthy.** A host PostgreSQL holds 5432.

## See also

- [OTel logs](/configuration/logs) and [Multi-backend fan-out](/backends/multi-backend).
- [`docker-compose/uptrace/README.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/uptrace/README.md).
