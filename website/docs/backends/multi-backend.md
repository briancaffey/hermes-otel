---
sidebar_position: 2
title: "Multi-backend fan-out"
description: "Send the same Hermes spans to several backends in parallel, each on its own non-blocking worker."
---

# Multi-backend fan-out

List several entries under `backends:` and the plugin sends the same span tree to each in parallel. Each entry gets its own `BatchSpanProcessor` (own worker thread, own queue), so a slow or unreachable backend cannot block Hermes or the other backends.

Typical uses: compare two backends on the same traffic; an ops UI (Jaeger, Tempo) next to an LLM UI (Langfuse); a local Phoenix for development plus a cloud backend for retention; the same traces to several projects with different keys.

## Configuration

Fan-out is YAML-only. A non-empty `backends:` list replaces the single-backend env-var detection entirely.

```yaml
# ~/.hermes/hermes_otel.yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces

  - type: langfuse
    public_key_env: LANGFUSE_PUBLIC_KEY
    secret_key_env: LANGFUSE_SECRET_KEY
    base_url: https://cloud.langfuse.com

  - type: signoz
    endpoint: http://localhost:4328/v1/traces
    ingestion_key_env: OTEL_SIGNOZ_INGESTION_KEY

  - type: jaeger
    endpoint: http://localhost:4318/v1/traces

  - type: tempo
    endpoint: http://localhost:4358/v1/traces

  - type: otlp
    name: honeycomb
    endpoint: https://api.honeycomb.io/v1/traces
    headers:
      x-honeycomb-team: ${HONEYCOMB_API_KEY}
```

The startup log prints one line per entry: its `name` (else the type's display name), the traces URL, and `(traces only)` when metrics are off:

```text
[hermes-otel] ✓ Phoenix at http://localhost:6006/v1/traces (traces only)
[hermes-otel] ✓ Langfuse at https://cloud.langfuse.com/api/public/otel/v1/traces (traces only)
[hermes-otel] ✓ SigNoz at http://localhost:4328/v1/traces
[hermes-otel] ✓ Jaeger at http://localhost:4318/v1/traces (traces only)
[hermes-otel] ✓ Tempo at http://localhost:4358/v1/traces (traces only)
[hermes-otel] ✓ honeycomb at https://api.honeycomb.io/v1/traces
```

An entry that cannot be resolved (a missing key, an unknown type) is logged and skipped; the others still start.

## Isolation

- A slow backend backs up only its own queue; the others keep draining.
- An unreachable backend: the plugin logs the failed POSTs and drops the oldest spans in that queue when it fills. The others continue.
- At startup the plugin probes each endpoint on a background thread and logs `✓ <name> reachable at host:port/v1/traces (HTTP 401, 3 ms)`, `⚠ <name> host:port/v1/traces answered HTTP 404 (HTTP 404); check the endpoint path` when the server does not serve that path, or `⚠ <name> unreachable at host:port (Connection refused)`. An `http(s)` endpoint gets one empty, unauthenticated `POST` to its OTLP path; any answer but 404, 405 or a redirect counts as reachable. A redirect is reported with its `Location`, because an export does not follow one. The probe sends no credentials, so a 401 or 403 means the host answered, not that the path is right: a server that checks credentials before it routes (OpenObserve, Datadog) answers 401 or 403 on a wrong path too. An `https` endpoint is verified with the entry's `certificate_file` and client certificate, as the exporter does. A gRPC target (`host:port`) is one TCP connect, shown without a status. The probe sends no telemetry and never gates an export. `hermes otel status` runs the same probe on demand and prints `misconfigured: HTTP 404 at /v1/traces` for a wrong path. `probe_backends: false` turns the startup probe off.
- No backend's latency is on Hermes' hot path: `span.end()` is a queue push.

## Per-backend signals and modes

Every entry gets traces. Metrics and logs follow the type: a traces-only type (Phoenix, Langfuse, Jaeger, Zipkin, Tempo and others) gets no metrics exporter, and logs go only to types that store them. The [overview](/backends/overview) lists every type's defaults. Override per entry with `traces`, `metrics` or `logs`:

```yaml
backends:
  - type: otlp
    name: collector
    endpoint: http://collector:4318/v1/traces
    metrics: true
    logs: true

  # Read-only entry: Hermes Desktop, the web dashboard (deprecated by Hermes)
  # and otel.py read it; nothing is exported to it.
  - type: tempo
    name: tempo-query
    endpoint: http://tempo:3200
    query_port: 3200
    mode: read_only

  - type: jaeger
    endpoint: http://localhost:4318/v1/traces
    metrics: true   # force a metrics export (Jaeger will probably answer 404)
```

Each entry also has a `mode` (`read_write` by default, `write_only`, `read_only`, `off`), and each signal key takes a mode as well as a boolean (`traces: read_only`, `logs: off`, `signals: {metrics: write_only}`). `false` (or bare `off`) means neither exported nor read; `true` keeps the entry's mode. The top-level `mode` is the default for every entry. `traces: false` switches traces off entirely; for a query-only entry use `mode: read_only`. See [read and write modes](/configuration/read-write-modes).

`trace: false` is accepted as an alias for `traces: false`; prefer the plural.

The web dashboard's Settings tab (deprecated by Hermes) shows each entry as a card that opens the backend's UI. Add `ui_url: https://grafana.example.com` when the UI is not on the OTLP endpoint's origin (Grafana for `lgtm` / `tempo`, a Jaeger or SigNoz container on its own port); see [the dashboard tabs](/dashboard#tabs).

## Secrets

Use env-var references, not inline values:

1. **`*_env:` keys** on the named types:
   ```yaml
   - type: langfuse
     public_key_env: LANGFUSE_PUBLIC_KEY
     secret_key_env: LANGFUSE_SECRET_KEY
   ```

2. **`${VAR}` interpolation** inside `headers:`:
   ```yaml
   - type: otlp
     endpoint: https://api.honeycomb.io/v1/traces
     headers:
       x-honeycomb-team: ${HONEYCOMB_API_KEY}
   ```

The config file is plain text that editor plugins, pair sessions and backups can read, even when it is not in git. For a credential that expires while Hermes runs, use a [`headers_helper`](/configuration/short-lived-credentials).

[LangSmith](/backends/langsmith) is an ordinary `type: langsmith` entry, so it fans out like any other.

## Debugging fan-out

```bash
export HERMES_OTEL_DEBUG=true
```

Each backend's batches appear in `~/.hermes/plugins/hermes_otel/debug.log` as `export <backend>: N span(s) -> SUCCESS|FAILURE`, with the SDK's reason for a failure on an `[sdk] …` line. See [Debug logging](/development/debug-logging).
