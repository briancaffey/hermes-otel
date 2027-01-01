---
sidebar_position: 8
title: "Query API and backend adapters"
description: "What Hermes Desktop, the web dashboard and the query CLI can read from the local store and from each backend type, and the plugin API routes behind them."
---

# Query API and backend adapters

[Hermes Desktop](/desktop), the [web dashboard](/dashboard) (deprecated by Hermes) and the [query CLI](/skill) read through one plugin API. The gateway mounts it at `/api/plugins/hermes_otel/`. This page lists the sources it reads, what each backend adapter serves, and the routes.

## The local store as a source

The [local store](/configuration/local-store) is the default source.

- Metric names are the OTLP instrument names (`hermes.token.usage`). A Prometheus-style backend shows the same metric as `hermes_token_usage`.
- Rows have indexed columns, so filtering, grouping and bucketing happen in SQLite.
- An older store file is upgraded or recreated on first open. A file that cannot be opened is reported by `GET /local/status` as `live: false` with the error, not as an empty store.
- A trace whose root has not ended (a turn in flight) is listed with `partial: true`. Its totals are the `chat` spans so far.
- A turn is `status=ok` only when none of its spans failed.
- The model filter matches a span's model attribute, not a model name inside a prompt. `%` and `_` in name and text filters are literal.

## Choosing the source

Each view has a **source** picker: `Local store` plus each configured backend that can serve the view.

- Only **readable** destinations are listed. A destination whose [mode](/configuration/read-write-modes) is `write_only`, or `off` for the view's signal, is not a source.
- A source that is not `read_write` shows a badge (`read only`, `mixed`).
- A backend type with no adapter, or one that cannot serve the view's signal, is not listed.
- Desktop remembers the choice. The web dashboard remembers it per browser; a pasted link's `source` wins.
- The API takes the same choice as `backend=<name or type>` on `/status`, `/traces/search`, `/traces/{id}`, `/metrics/*` and `/logs/*`.
- With no choice, `query_backend: <name or type>` in `hermes_otel.yaml` picks the default. Otherwise the first configured backend with a working adapter is used.
- A config edit is picked up on the next request.
- A web dashboard serving several profiles (`?profile=<name>`) reads each profile's own config and local store.

**Errors.** Every backend route answers a failure with `{"detail": "<message>", "kind": "<kind>"}`:

| `kind` | Status | Cause |
|---|---|---|
| `request` | 400 | Unknown backend name, invalid metric name |
| `config` | 503 | No adapter for the type, missing credential or URL, an entry that cannot be set up |
| `auth` | 503 | The backend rejected the key |
| `not_found` | 404 | Only on `/traces/{id}`: no such trace |
| `backend` | 502 | Unreachable, timeout, 5xx, or an answer the adapter could not read |

A backend is contacted once per request. Nothing is retried.

## Which backends can the views query? {#which-backends-can-the-views-query}

| Backend type | Traces | Metrics | Logs | Notes |
|---|---|---|---|---|
| `phoenix` | yes | no | no | GraphQL on the Phoenix port. Reads only `project_name`; never another project. Reads up to 200 projects |
| `openobserve` | yes | yes | yes | SQL over the traces, metrics and logs streams. Needs `user` and `password`. Each trace links to OpenObserve's trace page (`ui_url` overrides the origin). An event filter returns nothing until the stream has ingested its first event |
| `langfuse` | yes | no | no | Public API, 100 per page. Langfuse v4 (`events_only`) is read through `/api/public/v2/observations`; v4 has no input, output or per-span usage. Every span reads back as `INTERNAL`. The API version is probed; `query_api: v3` or `v4` pins it |
| `signoz` | yes | yes | yes | Query-builder API (`/api/v4/query_range`). Needs `api_key`. The adapter computes counter increases itself, because SigNoz's `increase` over-counts one-shot turns |
| `uptrace` | yes | yes | yes | Uptrace 2.x `/internal/v1` API. Needs a **user** token (`user_token_env`, or `UPTRACE_USER_TOKEN`), not the DSN's project token. Metrics via MQL. Log queries are pinned to the service name; `service_name: off` removes the pin |
| `lgtm` | yes | yes | yes | Tempo for traces, Prometheus (`prometheus_url`, default `:9090`) for metrics, Loki (`loki_url`, default `:3100`, `off` to disable) for logs. Each page fetches `search_fetch` traces (default 500) and keeps the newest, because Tempo returns matches in block order. A native TraceQL query replaces the other filters. `ui_url` set to a Grafana Explore URL adds an "open in" link (`grafana_datasource_uid`, default `tempo`). Loki windows are clamped to 30 days |
| `tempo` | yes | optional | optional | As `lgtm`. Add `prometheus_url` and `loki_url` for metrics and logs |
| `jaeger` | yes | no | no | Jaeger v1 (`/api/traces`) and v2 (`/api/v3`). The API is probed; `query_api: v1` or `v3` pins it. Every search names a service: the entry's `service_name`, else the service the plugin exports under |
| `zipkin` | yes | no | no | Needs the `zipkin-otel` image. API v2 on the ingest port. Every search names a service, as for Jaeger. Zipkin stores every tag as a string; the adapter converts values back |
| `greptime` | yes | yes | yes | One HTTP port. Traces through the Jaeger-compatible API (`/v1/jaeger`), metrics and logs through SQL. Every search names a service. Fetches `search_fetch` traces and cuts the page. No "open in" link unless `ui_url` is set |
| `clickstack` | yes | yes | yes | Reads ClickHouse over HTTP (`query_port`, default 8123; `user` / `password`). Every search field is a server predicate. A link to HyperDX when `ui_url` is set |
| `victoria` | yes | optional | optional | VictoriaTraces (Jaeger-compatible, `/select/jaeger`), VictoriaMetrics (`prometheus_url`) and VictoriaLogs (`logs_url`, LogsQL). Every search names a service. No "open in" link unless `ui_url` is set |
| `aspire` | yes | no | yes | The Aspire Dashboard's read API on its UI port (`query_port`, default 18888; `api_key` when key-protected). The API has no filters, so the adapter applies them to the fetched rows. No metrics route |
| `gigapipe` | yes | yes | yes | Through the `lgtm` adapter on one port. Every span reads back as `INTERNAL`. The logger filter is empty, because Gigapipe keeps no scope label. No "open in" link unless `ui_url` names a Grafana |
| `agenta` | yes | no | no | `POST /api/spans/query` with the exporter's project `ApiKey`. Minimum duration is applied to the fetched rows. Ingest takes a few seconds. Resource attributes are not stored |
| `honeycomb`, `weave`, `langsmith`, `parseable`, `elastic`, `openlit`, `mlflow`, `opik`, `laminar`, `langwatch`, `latitude`, `otlp` | no | no | no | No adapter. Use the local store or the backend's own UI |

Backend-specific behaviour that can lose data is on each [backend page](/backends/overview) and in [Backend quirks](/backends/quirks).

### Which search-bar fields reach each backend

`/status` publishes each adapter's handling of each field (`available[].filters`):

- **server**: part of the query the backend runs.
- **client**: applied to the rows the backend returned, so a page can come back short.
- **none**: ignored.

Each search answers with `applied_filters` and `ignored_filters`, so the UI can say which fields did nothing.

| Field | `phoenix` | `langfuse` | `jaeger` | `zipkin` | `greptime` | `clickstack` | `victoria` | `aspire` | `gigapipe` | `agenta` | `lgtm` / `tempo` | `signoz` | `uptrace` | `openobserve` |
|---|---|---|---| --- | --- | --- | --- | --- | --- | --- |---|---|---|---|
| service | none (a project is the service) | none | server (defaults to the agent's service) | server (defaults to the agent's service) | server (defaults to the agent's service) | server | server (defaults to the agent's service) | server (`resource=`) | server | none (the key is the project) | server | server | server | server |
| kind (a span-name prefix) | client (a substring pre-filter, the prefix checked on the rows) | client | client (`operation=` is exact) | client (`spanName=` is exact) | client (`operation=` is exact) | server (`startsWith`) | client (`operation=` is exact) | client | server | server (`startswith`) | server | server | server (`like "x%"`) | server |
| model / session / tool | server | session only | server (tags) | server (`annotationQuery`) | server (tags) | server (`SpanAttributes[k] =`) | server (tags) | client | server | server (`attributes` `eq`) | server | server | server | server |
| min duration | server | client (walks up to five pages) | server | server (µs) | server | server | server | client | server (TraceQL `duration >=`) | client (no duration field) | server (`duration >=` in the TraceQL; client-side on the rows when a native query is set) | server | server | server |
| status = error | server | none | server (`error=true`) | server (`otel.status_code=ERROR`) | server (`error=true`) | server | server (`error=true`) | client | server | server (`is`) | server | server | server | server |
| status = ok | server | none | none (no negative tag search) | none (no negative tag search) | none (no negative tag search) | server | none (no negative tag search) | client | server | server (`is_not`) | server | server | server | server |
| free text | server (`in input.value`) | none | none | none | none | server (input and output values) | none | client (input and output values) | server (input and output) | server (`contains`, one query per target) | server (input and output) | server (`input.value contains`) | server (`input_value contains`) | server (every text column the stream has) |
| native query | server (`filterCondition`) | server (`k=v` query parameters; `page` and `limit` stay the route's) | server (`k=v` tags) | server (`k=v` pairs joined with ` and `) | server (`k=v` tags) | server (SQL predicate, ANDed) | server (`k=v` tags) | none (no query grammar) | server (TraceQL) | server (`k=v` attribute pairs) | server (TraceQL, replaces the predicates; the other fields are reported as ignored, minimum duration is kept client-side) | server (`k=v` items) | server (UQL, appended) | server (SQL, ANDed) |
| roots only | server | none (the list is per trace) | client (the root span itself must match) | client (the root span itself must match) | client (the root span itself must match) | server (`ParentSpanId = ''`) | client (the root span itself must match) | client (the root span itself must match) | server (`nestedSetParent < 0`) | server (`parent_id is null`) | server (`nestedSetParent < 0`) | server | server on 2.1 (`_parent_id = ""`), client on 2.0 (from each row's `parentId`) | server |

**Paging.** Trace search is keyset-paged on every source. The response has `has_more` and `next_before_ns`; pass it back as `before_ns` for the next, older page. A trace detail has `span_count`, and `truncated: true` when the backend's span cap was hit (500 on Phoenix, SigNoz and OpenObserve; 2,000 on Agenta).

## API

All routes are under `/api/plugins/hermes_otel/`. The streaming views poll the cursor endpoints; the query endpoints do the filtering server-side.

| Route | Purpose |
|---|---|
| `GET /local/status` | Whether the store can be read (`live`, with a `reason` and the file `path` when not: the module failed to import, the store could not be created, or the file could not be opened), how full it is, and `write_error` / `pending` while a commit is being retried |
| `GET /local/spans`, `/local/metrics`, `/local/logs` (`since`, `limit`) | Raw rows after a cursor, for streaming |
| `GET /local/traces` (`lookback_hours` or `start_s`/`end_s`, `session`, `status`, `name`, `kind`, `text`, `trace_id`, `model`, `tool`, `min_duration_ms`, `limit`, `before_ns`, `offset`) | One row per trace, newest start first, with totals counted once: `{traces, total, has_more, next_before_ns}`. Pages are keyset-paged like logs: pass `next_before_ns` (the start of the oldest row shown) back as `before_ns` for the next (older) page, so a turn landing meanwhile never shifts it; `offset` still works. `total` ignores the cursor. A row carries `partial: true` while its root span is missing, and `subagents: {count, tokens, calls, cost}` when the turn delegated (else `null`). `input` and `output` are the first 240 characters of the root span's `input.value` / `output.value`, or `null` when content capture did not record them. `kind` accepts every kind the UIs show, including `other`. A window with `start_s` after `end_s` is a `422` |
| `GET /local/traces/{trace_id}` | The trace's spans and its summary row (`partial` included) |
| `GET /local/now` | Every span running now, oldest first, in every process that writes this store: `{live, open, now_ns}`. `now_ns` is the server's clock. Long text is shortened |
| `GET /local/theater/{trace_id}` (`since`, `limit`) | One trace as it runs: the spans that finished after the cursor `since`, the ones running now (`open`), and the next `cursor`. Long text is shortened and the conversation of model calls is left out |
| `GET /local/sessions` (`lookback_hours`, `limit`) | One row per session: turns, spans, errors, tokens, cost, tool calls, `subagentTokens` (the turns' delegations, on top of `tokens`), newest first; `has_more` when more sessions than `limit` exist in the window |
| `GET /local/metrics/names` | Every instrument in the store with its point count (the whole buffer, not a window) |
| window defaults | `lookback_hours` defaults to 1 on the trace, metric and log routes and to 24 on `/local/sessions` and the backend `/loggers` route (`/local/loggers` takes no window and counts the whole store); `start_s` / `end_s` (unix seconds, `0` is the epoch) replace it, and `start_s` after `end_s` is a 422 |
| `GET /local/metrics/query` (`name`, `group_by`, `agg`, `lookback_hours` or `start_s`/`end_s`, `bucket_s`) | Time buckets for one instrument, optionally split by an attribute. More than 5,000 buckets (window ÷ `bucket_s`) is a `422` |
| `GET /local/logs/search` (`trace_id`, `span_id`, `session`, `min_level` on the Python scale: 10 debug, 20 info, 30 warn, 40 error, `logger`, `text`, `event_name`, `events_only`, `lookback_hours` or an absolute `start_s`/`end_s` window, `limit`, `before_ns`) | One page of filtered log lines, newest first: `{logs, next_before_ns, has_more}`. Pass `next_before_ns` back as `before_ns` for the next (older) page. Rows carry the OTel `severity_number` next to the level |
| `GET /local/loggers` | Logger names with counts |
| `GET /settings` (`reveal`) | Every setting with value, default, source and description; the config file raw and as an effective YAML; the environment variables the plugin reads. Credentials are masked unless `reveal=true` |
| `GET /status` (`backend`) | The chosen or default backend, and every configured one with its capabilities (`available[].supported/metrics/logs`) |
| `GET /traces/search` (`backend`, `q`, `service`, `lookback_hours` or `start_s`/`end_s`, `roots_only`, `status`, `min_duration_ms`, `free_text`, `name_prefix`, `name_regex`, `model`, `session`, `tool`, `limit`, `before_ns`) | Backend trace search, newest first: `{traces, has_more, next_before_ns, applied_filters, ignored_filters}`. `model`/`session`/`tool` become attribute equalities, `name_prefix` is the kind filter; each adapter declares what it honours (table above) |
| `GET /traces/{trace_id}` (`backend`) | Backend trace detail as OTLP JSON plus `span_count`, `truncated` and `ui_url`; `404 {"kind": "not_found"}` when the backend has no such trace |
| `GET /metrics/names`, `/metrics/query` (`backend`, `lookback_hours` or `start_s`/`end_s`, same parameters as the local ones) | Metrics from a backend that serves them, in the local routes' shape; every name row carries `otlp_name`, the plugin's dotted instrument name behind the backend's spelling (`hermes_token_usage_total` → `hermes.token.usage`). At most 5,000 buckets per query (`422` otherwise); `name` and `group_by` are validated before they reach a query |
| `GET /logs/search`, `/loggers` (`backend`, `start_s`/`end_s` or `lookback_hours`, same parameters as the local ones, plus `span_id`) | Logs from a backend that serves them, in the local store's record shape |

## Troubleshooting

**The Live view says the plugin API or the local store is unavailable.** `GET /local/status` gives the reason and the path. The gateway could not import the plugin, could not create the store, or could not open the file.

**The Live view is empty and `/local/status` says `live: true`.** Nothing is being written. Check that `local_store.enabled` is `true` and `local_store.mode` writes. Check that the gateway and the reader use the same `HERMES_HOME` (compare `path`).

**A backend source says "Not configured".** No `backends:` entry has a type with an adapter. The message lists the types that do.

**Numbers differ between the local store and a backend for the same turn.** They should match. Open an issue with the trace id and both screenshots.

## Developing the UIs

`dashboard-ui/` builds both UIs from one package: the [Hermes Desktop](/desktop) page and the [web dashboard](/dashboard) tab. Shared logic is in `src/core/`; `dashboard-ui/README.md` describes the layout.

- `npm run build` rebuilds `hermes_otel/desktop/plugin.js` and `hermes_otel/dashboard/dist/`. Both are committed unminified; CI fails if they are stale.
- `npm run check` runs tsc, ESLint and Prettier. `npm test` runs vitest. `make ci-dashboard` runs all of it.
- The web dashboard may use only the host's classes listed in `dashboard-ui/host-classes.txt` (from `scripts/host_css_classes.py`) or its own `dist/style.css`. A unit test enforces this.
- Python routes are tested in `tests/unit/test_dashboard_api.py`.
