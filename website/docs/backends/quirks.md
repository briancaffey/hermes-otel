---
sidebar_position: 3
title: "Backend quirks"
description: "How each backend differs (ingest path, auth, routing, signals, temporality, token totals, attribute limits, read API) and what hermes-otel does about each difference."
---

# Backend quirks: what each one does differently, and what hermes-otel does about it

OTLP fixes the wire format. It does not fix the URL, the auth header, which signals are stored, the metric temporality, how tokens are totalled over a trace, attribute limits, or the read API. The plugin carries one answer per `type:`, so a `backends:` entry stays one line of intent.

Part 1 is one matrix per category. Part 2 lists each backend's quirks with the plugin's treatment. Part 3 lists what the plugin normalizes. Every statement comes from `hermes_otel/backend_specs.py`, `hermes_otel/backends.py`, a read adapter under `hermes_otel/dashboard/backends/`, a compose folder README or a backend page. When code and this page disagree, the code is right.

Companion pages: the [overview](/backends/overview) helps you pick a backend, each backend page has the setup, and [`docker-compose/README.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/README.md) is the local-stack manual. The same catalog is [Backend quirks](/backends/quirks) on the site and [`docker-compose/QUIRKS.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/QUIRKS.md) in the repo; the site page is the source.

**Which figures are 2.0.** Figures dated 2026-12-14 come from hermes-otel 2.0 runs (four turns on two models, span tree `invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`, `execute_tool <tool>` under the turn). Every other dated figure was measured with hermes-otel 1.x and is kept as recorded, with 1.x span names: `agent` / `cron` (the turn root), `llm.<model>` (now `hermes.logical_llm_call`), `api.<model>` (now `chat <model>`) and `tool.<name>` (now `execute_tool <name>`). A 2.0 trace has one span more per turn (the session span above `hermes.turn`). The [migration guide](/guides/migrating-to-2) maps each name.

## Part 1: the matrices

Legend: **std** means the standard OTLP/HTTP paths `/v1/traces`, `/v1/metrics`, `/v1/logs`. "completes" means you can give the base URL (or the vendor prefix, or the full traces URL) and the resolver builds the per-signal URLs. "derived" means `/v1/metrics` and `/v1/logs` are built from the traces URL by swapping the last path segment (`pipeline_env.derive_signal_endpoint`).

### A. Where OTLP lands

| Backend | `type:` | Ingest path | Port notes | What the plugin does |
|---|---|---|---|---|
| Phoenix | `phoenix` | std, traces only | ingest and UI share :6006; no redirect from the root, the URL must end in `/v1/traces` | endpoint used as given |
| Langfuse | `langfuse` | vendor prefix `/api/public/otel/v1/traces` | ingest and UI share :3000 | completes root URL, `/api/public/otel` or full URL |
| LangSmith | `langsmith` | `/otel/v1/traces` on `api.smith.langchain.com` (`region: eu` → `eu.api.smith.langchain.com`) | cloud only | `api_key` → `x-api-key`; `project` → `Langsmith-Project`; traces only |
| SigNoz | `signoz` | std | collector :4328 here (upstream 4318); UI/API :3301 | derived |
| Jaeger v1 / v2 | `jaeger` | std | v1 ingest :4318, UI :16686; v2 ingest :4368, UI :16696 | endpoint used as given |
| Agenta | `agenta` | vendor prefix `/api/otlp/v1/traces`, traces only, **protobuf only** (JSON → 400), 10 MB cap | one front door for UI, API and ingest (nginx :3060 here, Traefik :80 upstream) | completes origin, `/api` or `/api/otlp`; cloud host from `region` when unset |
| Gigapipe | `gigapipe` | std, **one port** for ingest, the Tempo / Prometheus / Loki APIs and the UI (:3110 here, 3100 upstream) | 3100 collides with LGTM's Loki, so remapped; ClickHouse unpublished | completes base URL, derived; no default host |
| Aspire Dashboard | `aspire` | std on the OTLP/HTTP port (:4418 here, 18890 in-container) | UI and read API on :18888; OTLP/gRPC 18889 and MCP 18891 unpublished | completes base URL, derived; no default host |
| VictoriaTraces / Logs / Metrics | `victoria` | **three hosts**: `/insert/opentelemetry/v1/traces` on :10428, `/opentelemetry/v1/metrics` on :8428, `/insert/opentelemetry/v1/logs` on :9428 | upstream ports | `endpoint` + `metrics_endpoint` + `logs_endpoint`, each an origin or full URL; a signal without its store is off |
| ClickStack | `clickstack` | std on the bundled Collector :4408 (4318 in-container) | UI :3050 (8080), ClickHouse :8124 (8123) published for reads | completes base URL, derived; no default host |
| GreptimeDB | `greptime` | vendor prefix `/v1/otlp/v1/traces` (+ `/metrics`, `/logs`) | one HTTP port for ingest, SQL, PromQL, Jaeger API and UI (:4398 here, upstream 4000) | completes origin or `/v1/otlp`, derived; **per-signal headers**: the trace pipeline header never reaches metrics or logs |
| Zipkin | `zipkin` | std, traces only | ingest, API v2 and UI share :9411, **on the `zipkin-otel` image only** (stock Zipkin has no OTLP) | completes the origin to `/v1/traces`; no default host |
| Tempo | `tempo` | std | ingest :4358 here, API :3210, Grafana :3020 | endpoint used as given |
| Grafana LGTM | `lgtm` | std | collector :4318 (gRPC :4317), Grafana :3000, Loki :3100, Tempo :3200, Prometheus :9090 | derived; `lgtm` is a self-documenting alias of `otlp` |
| Uptrace | `uptrace` | std | ingest and UI share :14318; gRPC :14317 | derived |
| OpenObserve | `openobserve` | org-prefixed `/api/<org>/v1/traces` | ingest and UI share :5080; gRPC :5081 | derived (the org stays in the path); a wrong path 404s silently |
| Parseable Cloud / Enterprise | `parseable` | std, at the ingestor URL | the query/UI endpoint may refuse ingest in distributed setups | derived, one dataset header per signal |
| Parseable OSS | `otlp` via collector | std on the bundled collector :4348 | UI :8010 | the collector re-encodes to OTLP/JSON because OSS refuses protobuf |
| Honeycomb | `honeycomb` | std on `api.honeycomb.io` or `api.eu1.honeycomb.io` | SaaS | host chosen by `region: us\|eu`, derived |
| W&B Weave | `weave` | `/otel/v1/traces` (SaaS) or `/traces/otel/v1/traces` (dedicated / self-managed) | SaaS | completes from `base_url` |
| Elastic | `elastic` | std, one endpoint for all signals | EDOT Collector :14319 here; ES :19201; Kibana :15602 | strips any `/v1/<signal>` and re-appends `/v1/traces`, derived; no default host |
| OpenLIT | `openlit` | std on :4338 (4318 in-container) | UI :3010 does **not** proxy `/v1/*` (2.1.0) | completes base URL, derived; no default host |
| MLflow | `mlflow` | std, traces only, on the tracking server :5001 (5000 in-container) | one port for UI and ingest | completes base URL |
| Comet Opik | `opik` | vendor prefix `/api/v1/private/otel/v1/traces` | ingest and UI share :5173 (nginx) | completes base, `…/api` or prefix; cloud default host |
| Laminar | `laminar` | std on the **app-server** :8100 (upstream 8000) | UI :5667 does not ingest; gRPC :8101 | completes base URL; cloud default `api.lmnr.ai` |
| LangWatch | `langwatch` | vendor prefix `/api/otel/v1/traces` | ingest, API and UI share :5560 | completes base or prefix, derived; cloud default host |
| Latitude | `latitude` | std, traces only, on the **ingest service** :3002 | web :3000, API :3001, Mailpit :8025 | completes base URL; cloud default `ingest.latitude.so` |
| telemetry.dev | `otlp` | std on `ingest.telemetry.dev` | SaaS | generic; derived |
| Langtrace | `otlp` | custom `/api/trace` (no `/v1/`) | ingest and UI share :3040 | generic, URL used verbatim; nothing derived |
| Sigiro | `otlp` | std :4378 (gRPC :4377) | SQL API :9999, no UI | generic; derived |
| OpenTelemetry Collector (`collector/`) | `otlp` | std :4448 (upstream 4318); health :13133 | the destination is `COLLECTOR_TARGET` (debug, otlphttp, azuremonitor, aws, googlecloud) | generic; derived; the plugin only sees the Collector's 200 |
| otel-desktop-viewer | `otlp` | std :4428 (upstream 4318) | UI and JSON-RPC :3070 (upstream 8000) | generic; derived |
| otel-tui | `otlp` | std :4438 (upstream 4318) | no UI port: a TTY (`docker attach`) | generic; derived |
| Maple Local | `otlp` | std :4388 | ingest and UI share :4388 | generic; derived |

Every type sends OTLP/HTTP with protobuf bodies. Only a generic `type: otlp` entry can switch to OTLP/gRPC (`protocol: grpc`); named types keep their HTTP URL rules. Parseable OSS is the one backend that refuses protobuf, hence its collector.

### B. Authentication

| Backend | Header and scheme | Required? | Where the local key comes from |
|---|---|---|---|
| Phoenix | none locally; Arize cloud takes `api_key: <key>` as an extra header | no | none |
| Langfuse | `Authorization: Basic base64(public:secret)` plus `x-langfuse-ingestion-version: 4` | yes, both keys | seeded by headless init (`lf_pk_hermes_dev` / `lf_sk_hermes_dev`) |
| LangSmith | `x-api-key` (+ `Langsmith-Project`) | yes | cloud account |
| SigNoz | `signoz-ingestion-key` (cloud); nothing self-hosted | cloud only | cloud UI |
| Agenta | `Authorization: ApiKey <project key>` (Bearer accepted too) | yes; a missing key skips the entry | `agenta/mint-api-key.sh` (SuperTokens sign-up, header session, `POST /api/keys`) or the project settings |
| Gigapipe | none by default; `Authorization: Basic` from `user` + `password` for `GIGAPIPE_LOGIN` / `GIGAPIPE_PASSWORD` deployments; `X-Scope-OrgID` is not read | no | none |
| Aspire Dashboard | none in anonymous mode; `x-otlp-api-key` from `api_key` when `DASHBOARD__OTLP__AUTHMODE=ApiKey` (the read API wants the same value as `x-api-key`) | no | none |
| VictoriaTraces / Logs / Metrics | none; `Authorization: Basic` from `user` + `password` for `-httpAuth.*` deployments; logs carry `VL-Stream-Fields: service.name` | no | none |
| ClickStack | **bare** `authorization: <team ingestion key>` (`Bearer` prefix accepted) | **yes**: 401 without; a missing key skips the entry | `clickstack/mint-api-key.sh` (registers the first account, reads the key from the all-in-one's MongoDB) or Team Settings → API Keys |
| GreptimeDB | `Authorization: Basic base64(user:password)` only when both resolve | no locally | none; `X-Greptime-DB-Name` picks the database (default `public`) |
| Jaeger, Zipkin, Tempo, LGTM | none (Grafana Cloud: `Authorization: Basic <token>` via `headers`) | no | none |
| Uptrace | `uptrace-dsn: http://<project_token>@host:14318?grpc=14317` | yes | seeded in `uptrace.yml` (`project_tokens[0].token`) |
| OpenObserve | `Authorization: Basic base64(email:password)` | yes | seeded root user (`root@example.com` / `Complexpass#123`) |
| Parseable (type) | `X-API-Key` | yes | Cloud / Enterprise UI. OSS has no API keys (any `X-API-Key` is a 401), so its collector adds Basic auth |
| Honeycomb | `x-honeycomb-team` | yes | cloud UI; keys are region-specific (a US key is a 401 on EU) |
| W&B Weave | `wandb-api-key` | yes | W&B account |
| Elastic | `Authorization: ApiKey <key>` (not Bearer); omitted when no key resolves | cloud yes, local EDOT no | cloud UI; needs the `apm` app's `event:write` privilege |
| OpenLIT | `Authorization: Bearer <key>`; omitted when none | no (`OTLP_REQUIRE_API_KEY=true` makes it mandatory) | UI; without a key data lands in the `INIT_DB_*` defaults |
| MLflow | `Authorization: Bearer <tracking token>`; omitted when none | no | none locally |
| Comet Opik | `Authorization: <key>` (**bare**, no Bearer) plus `Comet-Workspace` | cloud yes, self-hosted no | cloud UI |
| Laminar | `Authorization: Bearer <project key>` | yes; a missing key skips the entry | `laminar/mint-api-key.sh` (signs in, then `POST /api/cli/api-key`) |
| LangWatch | `Authorization: Bearer sk-lw-…` | yes; a missing key skips the entry | the UI onboarding wizard, `langwatch/mint-api-key.py` (Playwright; broken on 3.35.0, see Part 2) or Postgres |
| Latitude | `Authorization: Bearer <key>` | yes; a missing key skips the entry | UI only (encrypted at rest) |
| telemetry.dev | `Authorization: Bearer td_live_…` via `headers` | yes | cloud UI |
| Langtrace | `x-api-key` via `headers` | yes | UI, or the NextAuth curl recipe in its README |
| Sigiro, Maple, otel-desktop-viewer | none | no | none |
| OpenTelemetry Collector | none on the plugin side; the target's exporter signs (Entra via connection string, SigV4, OAuth) from the container's environment | no | the cloud account |
| otel-tui | none by default; `Authorization: Bearer` when `AUTH_TOKEN` is set | no | the env var you set |

The per-type resolver builds the right header from `api_key` / `api_key_env` / the vendor's env var: Basic (Langfuse, OpenObserve), Bearer (OpenLIT, MLflow, Laminar, LangWatch, Latitude, telemetry.dev), `ApiKey` (Elastic), the bare key (Opik), or a vendor header. The global `headers:` block is merged **under** the resolver's headers, so it cannot clobber the auth. A `headers_helper` on the entry (a command that prints headers, re-run on a 401/403) is merged on top of both; an entry with one needs no static key.

In env-var mode a vendor's own credential variable (`LANGSMITH_API_KEY`, `LANGFUSE_PUBLIC_KEY`, `WANDB_API_KEY`, `HONEYCOMB_API_KEY`, `ELASTIC_API_KEY`, `OPENLIT_API_KEY`, `MLFLOW_TRACKING_TOKEN`, `OPIK_API_KEY`, `LMNR_PROJECT_API_KEY`, `LANGWATCH_API_KEY`, `LATITUDE_API_KEY`, `AGENTA_API_KEY`, `HYPERDX_API_KEY`) never switches export on by itself. Those are often set for other tools, and Hermes loads `$HERMES_HOME/.env` into the process. One plugin-namespaced `OTEL_*` variable is the opt-in.

### C. Routing: where it files your data

| Backend | Routing mechanism | Plugin field |
|---|---|---|
| Phoenix | project = resource attribute `openinference.project.name` | top-level `project_name` |
| Langfuse | project = the key pair | none |
| SigNoz | none | none |
| GreptimeDB | database (`X-Greptime-DB-Name`, default `public`), then `service.name` | `db` / `db_env` |
| ClickStack | the key = the team; `ServiceName` column | `api_key` |
| Agenta | the key = the project; `ag.session.id` from `session.id`; resource attributes dropped | `api_key` |
| Gigapipe | `service.name` (Tempo `rootServiceName`, Prometheus `job`, Loki `service_name` label) | `resource_attributes` (`service.name`) or `service_name_from_profile` |
| Aspire Dashboard | a *resource* = `service.name` + `service.instance.id` (one per Hermes process); the API's `resource=` takes the bare service name only while one instance exists, so the adapter names every instance | `resource_attributes` (`service.name`) or `service_name_from_profile` |
| VictoriaTraces / Logs / Metrics | `service.name` (VictoriaTraces and VictoriaLogs stream field; a VictoriaMetrics label) | `resource_attributes` (`service.name`) or `service_name_from_profile`; `headers: {VL-Stream-Fields: …}` for the log stream key |
| Jaeger / Zipkin / Tempo / LGTM | `service.name` | `resource_attributes` (`service.name`) or `service_name_from_profile` |
| Uptrace | project = the DSN | `dsn` |
| OpenObserve | org in the URL path, stream in the `stream-name` header (default `default`; a bad name is a 400) | `stream_name` |
| Parseable | one dataset per signal: `X-P-Stream: hermes-{traces,metrics,logs}` plus `X-P-Log-Source: otel-{traces,metrics,logs}` | `traces_dataset`, `metrics_dataset`, `logs_dataset` |
| Honeycomb | `x-honeycomb-dataset` is honoured only by Classic keys (required there for every signal); Environments keys route traces by `service.name` and metrics to the `Metrics` dataset | `dataset` (leave unset on a modern key) |
| W&B Weave | **resource attributes** `wandb.entity` and `wandb.project`, on the one shared Resource, so one Weave project per process | `entity`, `project` |
| Elastic | **resource attributes** `data_stream.dataset` / `data_stream.namespace`; the collector appends `.otel`, so `dataset: hermes_otel` lands in `traces-hermes_otel.otel-<namespace>`. Only `[a-z0-9_.]` allowed (no `-`); an invalid value skips the entry | `dataset`, `namespace` |
| OpenLIT | org / project / environment = the key | `api_key` |
| MLflow | **mandatory** `x-mlflow-experiment-id` (400 without it; default `"0"`, the Default experiment); optional `X-MLFLOW-WORKSPACE` | `experiment_id`, `workspace` |
| Comet Opik | `projectName` header (auto-created, default "Default Project"); `Comet-Workspace` on cloud | `project`, `workspace` |
| Laminar | project = the key | `api_key` |
| LangWatch | `X-Project-Id`, needed only with a service key | `project` |
| Latitude | **mandatory** `X-Latitude-Project: <slug>`; spans without it are rejected, so a missing slug skips the entry | `project` |
| Langtrace | project = the key; one ClickHouse table per project id | `headers` |

Weave and Elastic route by **resource attribute**. The plugin has one TracerProvider and so one Resource: those attributes reach every configured backend, and two entries of the same type with different values fail at init.

### D. Which signals it stores, and what happens to the others

"Stored" is what landed from a real Hermes turn, not what vendor docs claim. The failure mode matters because the plugin's debug log only sees the HTTP status.

| Backend | Traces | Metrics | Logs | Failure mode for the missing ones | Plugin default |
|---|---|---|---|---|---|
| Phoenix | yes | no | no | 405 on `/v1/metrics` and `/v1/logs` | traces only: no metrics or logs exporter is created |
| Langfuse | yes | no | no | no such routes | traces only |
| LangSmith | yes | no | no | the OTLP ingest serves traces only | traces only |
| SigNoz | yes | yes | yes | before first-run setup the collector runs a `nop` pipeline and resets the connection | all on |
| Jaeger | yes | no | no | not served (a forced `metrics: true` should 404) | traces only |
| Agenta | yes | no | no | only `/api/otlp/v1/traces` is mounted; ingest is asynchronous via a Redis stream, 200 = accepted | traces only |
| Gigapipe | yes | yes (cumulative only) | yes | delta points rejected one by one in `partial_success`; `/v1/logs` answers 204 | all on |
| Aspire Dashboard | yes | yes (Gauge, Sum, Histogram; **exponential histograms rejected**) | yes | — | all on |
| VictoriaTraces / Logs / Metrics | yes | yes (its own store) | yes (its own store) | an explicit `metrics: true` / `logs: true` without the store skips the entry with a hint | on per named store |
| ClickStack | yes | yes | yes | nothing listens on 4317/4318 until the first team exists (receivers arrive over OpAMP); then 401 without the key | all on |
| GreptimeDB | yes | yes (no exponential histograms) | yes | traces without `X-Greptime-Pipeline-Name: greptime_trace_v1` → 400 "Pipeline is required"; logs **with** it → 400 "Unsupported pipeline for logs" (2026-10-11) | all on; the pipeline header goes on traces only (`metrics_headers` / `logs_headers`); an empty per-signal header set means none |
| Zipkin | yes | no | no | `/v1/metrics` is 404; `/v1/logs` answers 202 but keeps a record only as an annotation on a span named through an `event.name` attribute, which the plugin's records lack, so nothing is stored (2026-10-11) | traces only |
| Tempo | yes | no | no | not served | traces only, even behind a collector that would accept more; set `metrics: true` explicitly |
| Grafana LGTM | yes | yes | yes | — | all on |
| Uptrace | yes | yes | yes | — | all on |
| OpenObserve | yes | yes | yes | — | all on |
| Parseable | yes | yes | yes | OSS: `400 Protobuf ingestion is not supported` without the collector | all on |
| Honeycomb | yes | yes | yes | — | all on |
| W&B Weave | yes | no | no | W&B documents the endpoint for traces only | traces only |
| Elastic | yes | yes | yes | **silent**: the exporter says SUCCESS, the collector's bulk indexer fails if the cluster is red | all on, delta preset |
| OpenLIT | yes | yes | yes | — | all on |
| MLflow | yes | no | no | 404 on `/v1/metrics` and `/v1/logs` | traces only |
| Comet Opik | yes | no | no | 404 under the vendor prefix | traces only |
| Laminar | yes | **no** | yes | `/v1/metrics` answers **200 and stores nothing** | metrics off, logs on |
| LangWatch | yes | yes | yes | — | all on |
| Latitude | yes | no | no | the ingest service has only `/v1/traces` and health routes | traces only |
| telemetry.dev | yes | yes | yes | — | generic `otlp`: all on |
| Langtrace | partial | no | no | not served | generic `otlp`: set `metrics: false`, `logs: false` |
| Sigiro, Maple | yes | yes | yes | — | generic `otlp`: all on |
| OpenTelemetry Collector | yes | yes | yes | per target (`awscloudwatchlogs` is alpha); the Collector's 200 says nothing about the target | generic `otlp`: all on |
| otel-desktop-viewer, otel-tui | yes | yes | yes | — (otel-tui takes no exponential histograms, which the plugin does not emit by default) | generic `otlp`: all on |

A 404/405 or a connection reset shows in the debug log. Laminar's 200-with-nothing and Elastic's red-cluster drop do not. The per-type defaults (`metrics` / `logs` on each `BackendSpec` in `backend_specs.py`) keep users from discovering those. The generic `otlp` type cannot know, so it turns every signal on and you turn off what the receiver rejects.

`hermes -z` (one-shot) disables Python logging process-wide. The plugin lifts that threshold to the capture level while its handler is installed, so one-shot runs export all three signals.

### E. Metrics: temporality, histograms, names

| Backend | Temporality it wants | Plugin preset | Exponential histograms | How the stored name looks |
|---|---|---|---|---|
| Grafana LGTM (Mimir), Tempo-side Prometheus | cumulative; delta is dropped unless `otlp-deltatocumulative` is on | cumulative | Prometheus 3.8+ native histograms; Mimir only with native-histogram ingestion on | `hermes_token_usage_total`; histograms grow `_sum` / `_count` / `_bucket`; units appended (`_seconds`, `_milliseconds`) |
| OpenObserve | cumulative works; delta undocumented | cumulative | undocumented | one **stream per metric**, `_total` dropped (`hermes_token_usage`), histograms split into `_sum` / `_count` / `_bucket` streams |
| SigNoz | recommends delta; exponential histograms delta-only and self-hosted-only | **delta** | self-hosted only | `hermes_token_usage_total`, `.sum` / `.count` / `.bucket` views |
| Uptrace | prefers delta, converts cumulative | **delta** | recommended | dotted names kept; MQL `$m` |
| Elastic | **delta required**: ES does not handle cumulative histograms and converts cumulative counters lossily | **delta** | accepted | ES data streams |
| Honeycomb | either | cumulative | not verified | — |
| OpenLIT | cumulative stored as-is | cumulative | stored | ClickHouse `otel_metrics_*` tables |
| Gigapipe | **cumulative only** (delta rejected per point) | cumulative | converted to `_bucket` / `_sum` / `_count` | Prometheus spelling (`hermes_token_usage_total`, `target_info`, `otel_scope_*`); PromQL served from the 15 s rollup |
| Aspire Dashboard | either, stored as sent | cumulative | **rejected** | dotted OTel names, in the UI only (no metrics read route) |
| VictoriaMetrics | cumulative natively; delta stored as-is since v1.132 | cumulative | converted to `vmrange` histograms | **a server flag**: with `-opentelemetry.usePrometheusNaming` (the bundled stack) `hermes_token_usage_total` / `…_seconds_sum`; without it the dotted OTel names; every resource attribute becomes a label by default |
| ClickStack | either, stored as sent | cumulative | stored (`otel_metrics_exponential_histogram`) | **dotted** names kept (`hermes.token.usage`); one table per type (`otel_metrics_sum` / `_gauge` / `_histogram` with `Count` + `Sum`), `TimeUnix` in seconds, `Attributes` map with the original keys |
| GreptimeDB | either, stored as sent | cumulative | **rejected** ("not supported yet") | one table per metric in Prometheus spelling (`hermes_token_usage_total`, `…_seconds_sum` / `_count` / `_bucket`), `greptime_timestamp` ms + `greptime_value`, one TAG column per label |
| OpenTelemetry Collector | per target: Application Insights wants **delta**, so `azuremonitor` runs `cumulative_to_delta`; AWS and Google Cloud take cumulative | cumulative | — | per target |
| Parseable, generic `otlp`, Sigiro, Maple, otel-desktop-viewer, otel-tui | whatever the store behind it does | cumulative | Sigiro has an `exp_histogram` table | — |
| Datadog, New Relic, Logfire (generic `otlp`) | **delta required** (Datadog rejects cumulative sums; Logfire dashboards stay empty; New Relic prefers delta) | none: set `metrics_temporality: delta` on the entry | Datadog and New Relic accept them | — |
| LangWatch | stored (73 metric points from one turn, 2026-10) | cumulative | — | — |

Presets are the `temporality` field of each `BackendSpec` (`signoz`, `uptrace`, `elastic` → `delta`). An explicit `metrics_temporality` on the entry wins; the top-level key sets every backend. `metrics_histogram: exponential` is global, so use it only when every configured backend accepts base-2 histograms.

**Short-lived runs.** A Prometheus-family store treats a series as stale five minutes after its last sample, so a one-shot turn's single cumulative point drops out of "now" queries: widen the range. Datadog and New Relic treat the first cumulative point as a baseline, so the same turn counts as zero there, but in full as delta. Long-running gateways are unaffected.

### F. Semantics: what the UI understands, and how it totals a trace

| Backend | Attribute namespace it reads | Trace-level token total | Prices calls itself? | Session / thread key |
|---|---|---|---|---|
| Phoenix | OpenInference (`llm.token_count.*`, `input.value`, `openinference.span.kind`) | reads the root's own roll-up | yes, from token counts | `session.id` |
| Langfuse | `gen_ai.*` (including legacy `gen_ai.system`) | reads the root; zero-fills `usage` on non-GENERATION observations | yes | `session.id` |
| LangSmith | `gen_ai.*` through its OTLP ingest | not verified on OTLP | — | not verified |
| SigNoz | `gen_ai.*` in its LLM views; otherwise raw tags | n/a (span table) | via a derived metric | any attribute |
| Agenta | OpenInference, OpenLLMetry **and** OTel GenAI adapters server-side: `ag.type.span` (`agent` / `chat` / `tool`), `ag.metrics.tokens` | **cumulative down the tree**; measured on 1.x (2026-10-11): the root's total equalled the sum of the `api.*` spans, no double count, so `root_usage` stays on | yes, for priced models (`ag.metrics.costs`) | `ag.session.id` ← `session.id` |
| Gigapipe | none; raw tags, TraceQL | n/a | no | any attribute (TraceQL) |
| Aspire Dashboard | **GenAI visualizer** for chat-completion spans (`gen_ai.input.messages` / `gen_ai.output.messages`, tool definitions since 13.1); otherwise raw attributes | n/a | no | any attribute in the UI |
| VictoriaTraces | none; attributes stored with `span_attr:` / `resource_attr:` / `scope_attr:` prefixes, searchable in vmui | n/a | no | any attribute (Jaeger `tags`) |
| ClickStack | none; every attribute searchable in HyperDX's Lucene-style search (`SpanAttributes.gen_ai.usage.input_tokens:>1000`) | n/a | no | any attribute |
| GreptimeDB | none; attributes become typed columns (`"span_attributes.gen_ai.usage.input_tokens"` Int64) | n/a | no | any column; SQL |
| Jaeger, Zipkin, Tempo, LGTM | none; raw tags (Zipkin: every value a string) | n/a | no | any attribute (Tempo: TraceQL; Zipkin: `annotationQuery`) |
| Uptrace, OpenObserve | all attributes searchable, keys **flattened with underscores** | n/a | no | `hermes_session_id` |
| Honeycomb | columns auto-created from whatever arrives (`gen_ai.*`, `llm.*`) | n/a | no | any column |
| W&B Weave | `gen_ai.*`; `wandb.thread_id`, `wandb.is_turn=true` on the root | per call | — | `gen_ai.conversation.id` / `wandb.thread_id` |
| Elastic | raw fields; the Kibana dashboard uses `hermes.token.usage`, `hermes.model.usage`, tool durations | n/a | no | any field |
| OpenLIT | `gen_ai.request.model`, `gen_ai.usage.*`, `gen_ai.tool.*` | n/a | no | `hermes.session_id` on logs |
| MLflow | translators for GenAI semconv, OpenInference and OpenLLMetry | **computes itself** (`mlflow.trace.tokenUsage`), reads the root | yes (`mlflow.trace.cost`, priced models only) | `mlflow.trace.session` = Hermes session id |
| Comet Opik | GenAI semconv and OpenInference; `gen_ai.request.model`, `gen_ai.provider.name` | **sums every span** → root roll-up withheld (`root_usage: false`) | yes (`total_estimated_cost`, null for unknown models) | `thread_id` = Hermes session |
| Laminar | `gen_ai.usage.*`; span types LLM and TOOL (measured on 1.x: `api.*` and `llm.*` typed LLM) | reads the root | yes (0 for unknown models) | — |
| LangWatch | `gen_ai.*` | **sums every span** → root roll-up withheld (`root_usage: false`) | — | `thread_id` = Hermes session |
| Latitude | GenAI semconv, explicitly | per-span columns (`cost_*`) | yes | session column |
| telemetry.dev | `gen_ai.*` only; OpenInference attributes ignored | — | — | `gen_ai.conversation.id` on the root |
| Langtrace | its own `gen_ai.*`-based schema | — | — | — |
| Maple | AI trace index (model, tokens, cost, tool); pickup unverified | — | — | — |

What the plugin does here:

1. It emits **both** conventions on every span: OTel GenAI `gen_ai.*` and OpenInference `llm.*`, so Phoenix, Langfuse and OpenLIT each find the spelling they index.
2. It puts the turn's token total on the session span, on `hermes.turn` **and** on each `chat <model>` span. Backends that total a trace by summing every span (Opik, LangWatch) would count tokens more than once. For those two types (`root_usage: false` on their `BackendSpec`), the exporter bound to that entry sends the session and turn spans without `gen_ai.usage.*` / `llm.token_count.*`. Only that backend's copy changes; every other exporter and the local store keep the roll-up. Phoenix, Langfuse, MLflow and Laminar read the root's numbers.
3. It sets `session.id`, `gen_ai.conversation.id` and the legacy `hermes.session_id`, plus `wandb.thread_id` for Weave, so each backend's "conversation" is a Hermes session.

### G. Attribute limits

| Backend | Limit | Treatment |
|---|---|---|
| Tempo | truncates attribute values at **2048 bytes** by default, which cuts `gen_ai.input.messages` under `content_capture: full` | `tempo/tempo.yaml` sets `distributor.max_attribute_bytes: 131072` |
| Agenta | attributes stored as **nested objects** per namespace (`gen_ai.usage.total_tokens` → `{gen_ai: {usage: {total_tokens}}}`) plus Agenta's `ag.*`; resource attributes dropped; 10 MB batch cap | the adapter flattens to dotted keys and drops the `ag.data` / `ag.meta` copies |
| Gigapipe | every attribute value a **string** on read (`/api/traces/{id}`); log attributes become Loki **labels** (dots → underscores), the scope name is dropped; 64 MiB request cap | the adapter coerces values back; logger filter and loggers list unsupported |
| Aspire Dashboard | 128 attributes per item (`DASHBOARD__TELEMETRYLIMITS__MAXATTRIBUTECOUNT`), no value-length cap by default; 100 000 traces and logs, 50 000 metric points per dimension, oldest evicted | documented |
| VictoriaTraces / Logs | every Jaeger tag typed `string` (`"23571"`, `"false"`), the OTLP status an `error` tag; log field values strings; 1000 fields per line, 64 MiB per trace request, `-search.maxTraces` 1000; VictoriaMetrics 40 labels per series, 4096-char values | the adapter coerces tag values back and reads the status from `error` |
| ClickStack | `SpanAttributes`, `ResourceAttributes`, `LogAttributes` and metric `Attributes` are `Map(String, String)`: every value a **string** | the adapter coerces numbers and booleans back, except on id-like keys |
| GreptimeDB | every attribute key becomes a **column** of `opentelemetry_traces` (the schema grows per new key; `Int64` may widen to `Float64`); the trace table is partitioned 16 ways on the first `trace_id` character | documented; quote dotted column names in SQL |
| Zipkin | every attribute becomes a **string** tag (numbers and booleans unquoted, arrays comma-joined without brackets, kvlists as JSON); span links dropped; INTERNAL spans lose their kind | the adapter coerces numeric and boolean strings back, except on id-like keys |
| Langtrace | keeps **string and int** attributes only; **drops bool and double**; reads only `resourceSpans[0]` of a batch | documented; evaluation-only backend |
| Langfuse | drops the exporter's `tool.` prefix on TOOL observations | the adapter restores it |
| OpenObserve, Uptrace, Loki | dots in attribute names become underscores on storage (`llm.model_name` → `llm_model_name`), irreversibly | the adapters map them back with a `KNOWN_ATTRIBUTES` table; collisions resolve to the name with more dots |
| Uptrace 2.1 | attribute keys carry a type suffix on the read side (`hermes_session_id::str`) | stripped by the adapter |
| LangWatch, Latitude | request caps of 10 MiB and 32 MiB | the span batch drops to 64 under `content_capture: full`, because a 512-span POST of full prompts exceeds receiver limits |
| New Relic (generic `otlp`) | payloads over 1 MB rejected; attribute values at most 4095 chars; at most 128 span attributes and 64 resource attributes | use `content_capture: preview` or a smaller `max_export_batch_size` |
| All (plugin side) | log attribute values are capped by `max_attribute_length` (default 4096, applied after redaction) | configurable |

### H. Reading it back: query API, auth, version splits

Hermes Desktop and the other readers read fifteen types through fourteen read adapters. Each speaks a different API, and four of them (Phoenix, Langfuse, Jaeger, Uptrace) handle API changes between versions of their backend.

| Backend | Read API | Read-side auth vs write-side | Version split | How the adapter finds a turn's root |
|---|---|---|---|---|
| Phoenix | **GraphQL** only, `POST /graphql` | optional Bearer (write: none) | Phoenix 20 removed `rootSpansOnly` / `orphanSpanAsRootSpan`; the adapter introspects the schema once per URL and sends `parent_id is None` instead | `parent_id is None`; the project is never substituted |
| Langfuse | v3: `/api/public/traces`, `/api/public/traces/{id}`, `/api/public/observations`; v4: `/api/public/v2/observations` plus `/api/public/v2/metrics` | same Basic pair | **v3 vs v4**: v4 `events_only` removed `/api/public/traces`, `/observations`, `/sessions` (404 naming `events_only`); probed once per URL, `query_api: v3\|v4` pins; Langfuse Cloud announced the v3 routes' retirement for 2026-11-16 | v3: detail root = the observation with no parent, else a synthetic root. v4: AGENT observations with `isRootObservation` |
| SigNoz | `POST /api/v4/query_range` (query builder) for all three signals; `GET /api/v1/traces/{id}` | **always required**, even on localhost: sent as both `SIGNOZ-API-KEY` and `Authorization: Bearer` (the OSS build has no PAT endpoint, so the key is a 30-minute session JWT) | — | `parentSpanID = ""` |
| Jaeger | v1: `/api/traces`; v2: **`/api/v3/...`** (OTLP-JSON, the only API v2 serves) | optional Bearer (write: none) | **v1 vs v2**: probed once per URL, classic first, because Jaeger 1.x also has an `/api/v3` gateway with snake_case params; `query_api: v1\|v3` pins. v2 answers an empty search with 404 "No traces found" | client-side: the span with no `CHILD_OF` reference; every search names a service |
| Agenta | `POST /api/spans/query` (`TracingQuery`: `windowing` plus `filtering` trees of `{field, key, value, operator}`; no duration field; nested `or` groups dropped) | the same `ApiKey` as the write side | verified on v0.122; v0.133.3 checked 2026-12-14 | `parent_id is null` server-side |
| Gigapipe | three Grafana APIs on one port: Tempo `/api/search` (TraceQL `q`, `start`/`end` in **seconds**), Prometheus `/api/v1/*` (a range-vector instant query answers **empty**), Loki `/loki/api/v1/*` (labels only); see Part 2 | none (Basic when configured) | v5.7.0 checked 2026-12-14 | `nestedSetParent < 0` server-side |
| Aspire Dashboard | `GET /api/telemetry/{resources,traces,spans,logs}` and `/traces/{id}` → **OTLP JSON** with `totalCount` / `returnedCount`; filters (13.6.1): `resource`, `limit`, `offset`, and on logs `traceId` + `search`; **no time window, no metrics route**; `?resource=<unknown>` → 404 | `x-api-key` when the API is key-protected | 13.6+ (the API is new) | client-side: the span with no `parentSpanId` |
| VictoriaTraces / Logs / Metrics | traces: Jaeger v1 JSON under `/select/jaeger` (`service` required, `tags` on plain keys, `operation` exact, `minDuration` with unit, `start`/`end` µs; `limit` ordering undocumented, so the adapter over-fetches 500); metrics: the Prometheus API on VictoriaMetrics; logs: LogsQL `POST /select/logsql/query` → NDJSON; **no Loki query API** | optional Basic (same as write) | VictoriaTraces is pre-1.0 | client-side: the span with no `CHILD_OF` reference |
| ClickStack | ClickHouse HTTP (`POST /?database=…&default_format=JSON`, `output_format_json_quote_64bit_integers=0`): SQL on `otel_traces`, `otel_logs`, `otel_metrics_*`; a bad query is 400/404 with a text body, so every error is a `backend` error, never "not found" | ClickHouse Basic auth (`api` / `api` on the all-in-one; `default` is localhost-only), separate from the write key | — | `ParentSpanId = ''` server-side |
| GreptimeDB | traces: Jaeger v1 JSON under `/v1/jaeger` (`service` required, `start`/`end` µs, `tags` JSON, `operation` exact, `minDuration` with unit; **`limit` keeps arbitrary traces**, so the adapter over-fetches 500 and cuts the page); metrics: SQL raw samples per metric table (PromQL `query_range` works, a range-vector instant query answers an empty body); logs: SQL on `opentelemetry_logs` with `json_get_string(log_attributes, '["key"]')` bracket paths | optional Basic (same as write) | — | client-side: the span with no `CHILD_OF` reference |
| Zipkin | API v2: `/api/v2/traces` (`serviceName`, `spanName` exact, `annotationQuery` as `k=v and k2=v2`, `endTs` + `lookback` in ms, `minDuration` in µs), `/api/v2/trace/{id}` | optional Bearer for a proxy (write: none) | — | client-side: the span with no `parentId`; `annotationQuery` matches any span, so roots-only re-checks the root |
| Tempo / LGTM | Tempo `/api/search` (TraceQL) + `/api/traces/{id}`; Prometheus `/api/v1/query` (range vectors) and `/api/v1/query_range`; Loki `/loki/api/v1/query_range` | none | — | TraceQL `nestedSetParent < 0` with `spss=1`; trace ids re-padded to 32 hex digits because Tempo drops leading zeros |
| Uptrace | `/internal/v1` in **two dialects** (2.1: `/spans/{p}`, `/logs/{p}`, `/metrics/{p}`, ms times, `::str` keys; 2.0: everything under `/tracing/{p}`); MQL for metrics | a **user** token (`user_token_env`), not the DSN's project token | **2.0 vs 2.1**, probed once per process via `/internal/v1/logs/{p}/systems` (2.0 answers with the SPA's HTML); 2.2.0 changed list rows and the trace-id filter (Part 2) | 2.1: `_parent_id = ""` server-side; 2.0: client-side from `parentId` |
| OpenObserve | `POST /api/{org}/_search?type=traces\|metrics\|logs` with SQL; stream schema endpoint for columns | same Basic pair | the parent column is `reference_parent_span_id`, `reference` (a JSON string) or `parent_span_id` depending on the build; tried in order | that column `IS NULL OR = ''` |
| LangSmith, Honeycomb, Weave, Elastic, Parseable, OpenLIT, MLflow, Opik, Laminar, LangWatch, Latitude, `otlp` | **no read adapter**: use the local store or the backend's own UI | — | Honeycomb's Query Data API is Enterprise-only, asynchronous and limited to 7 days | — |

Metric reads have their own quirks, all about **one-shot processes**:

- PromQL `increase()` never counts a series' first sample. The Prometheus adapter reads raw range-vector samples and counts a first sample when the series started inside the window (`counter_increases`).
- SigNoz's `increase` over-counts turns that share a step and stamps each step at its epoch-aligned start. The adapter reads `latest` per process and takes the differences itself.
- Uptrace forward-fills a counter's cumulative value, and its histogram `count($m)` is the number of samples, not observations. The adapter computes `sum($m)/avg($m)`.
- OpenObserve returns numbers as digit strings and lists metric streams without a time bound.

Log reads differ in where the event name lives. Loki and OpenObserve have an `event_name` column; OpenObserve errors on it until the first event is ingested, and the adapter answers empty instead. SigNoz has no column and uses the `event.name` attribute. Uptrace keeps it as the `event_name` attribute, while its own `eventName` is the row kind.

### I. Operations: footprint, first run, and what each folder patches

Resident memory is after one turn (`docker-compose/README.md`, Disk and memory); time to healthy is from the folder READMEs.

| Backend | Containers | Resident | Ready in | First-run step | Upstream breakage the folder works around | Licence |
|---|---|---|---|---|---|---|
| Phoenix | 1 | under 100 MB | ~10 s | none | SQLite dies with the container unless you add a volume | Elastic License 2.0 |
| Langfuse | 6 | ~3 GB | 20-60 s; traces appear 10-20 s after export (async via MinIO) | none (headless init seeds user and keys) | `LANGFUSE_VERSION=4` is a separate data set: `down -v` when switching | MIT core + EE folders |
| SigNoz | 4 (+2 one-shot jobs) | — | 30-60 s; on a fresh volume the collector accepts OTLP only after its migrations (Part 2) | **mandatory** admin registration (`POST /api/v1/register`, 12+ char mixed password) or the collector stays `nop` and resets connections | — | OSS |
| Jaeger v1 / v2 | 1 | ~25 MB | seconds | none | the v1 line ended at 1.76.0 | Apache-2.0 |
| Agenta | 11 (upstream 15-17) | ~2 GB (api ~900 MB) | ~1-2 min | sign up + mint a key (`mint-api-key.sh`) | runner (`SYS_ADMIN` + `/dev/fuse`), playground services, cron, Composio and Traefik (Docker socket) dropped; nginx front door; PostHog key emptied; ~4 GB of images | MIT (ee/ separate) |
| Gigapipe | 2 | ~16 MB + ~300 MB ClickHouse | ~10 s | none | `BULK_MAX_AGE_MS=100` so a one-shot turn is queryable at once; qryn-view UI built into the image | AGPL-3.0 |
| Aspire Dashboard | 1 | ~75 MB | ~10 s | none (anonymous mode) | the `app` user cannot write a volume mounted on a fresh path (crash loop "Access to the path is denied"), so the volume sits on `/home/app`; `PERSISTENCE_MODE=Resume` or the data vanishes on a clean shutdown; no shell for a healthcheck | MIT |
| VictoriaTraces / Logs / Metrics | 3 | ~35 MB total | seconds (`/health` → `OK`) | none | images have no shell, so Compose cannot health-check them; a 30 s `-search.latencyOffset` hides the newest samples | Apache-2.0 |
| ClickStack | 1 (four processes) | ~1.1 GB | ~30 s to healthy; OTLP receivers ~20 s after the first account | create an account (no default login) and mint the ingestion key: `mint-api-key.sh` | upstream leaves ClickHouse unpublished and its `default` user localhost-only, so the folder publishes 8124 and uses `api` / `api`; image 2.6 GB; 3-day TTL | MIT |
| GreptimeDB | 1 | ~95 MB | ~10 s | none | host port 4398 (upstream 4000 collides with dev servers: a Node server on `[::1]:4000` makes `localhost:4000` hang) | Apache-2.0 |
| Zipkin | 1 | ~300 MB | ~20 s (JVM) | none | the stock image has no OTLP: the folder runs `ghcr.io/openzipkin-contrib/zipkin-otel` 0.3.0 (Zipkin 3.6.0), experimental upstream; in-memory store capped at 500 000 spans | Apache-2.0 |
| Tempo | 2 | ~260 MB | search lags 20-30 s | none | metrics-generator removed from config; attribute limit raised (G) | AGPL-3.0 |
| Grafana LGTM | 1 | — | ~30 s | Grafana admin/admin | `spanmetrics` connector dimensions set to the plugin's attribute names; skipped by `all.sh` because of ports 3000 / 4318 | AGPL-3.0 |
| Uptrace | 4 | — | ~20 s (upstream's compose: ~60 s) | none (DSN seeded) | trimmed from upstream's 12 services | OSS + premium features |
| OpenObserve | 1 | — | seconds | none | the compose healthcheck is a false negative | OSS |
| Parseable OSS | 2 | ~190 MB | seconds | none | collector in front: protobuf refused, no API keys | AGPL-3.0 |
| Elastic | 3 | ~1.6 GB | wait for cluster `yellow`/`green` | none | disk watermark disabled (a Docker VM above 90 % leaves every shard unassigned with no plugin-side error); 90 s exporter timeout + queue in `otel.yaml` | Elastic |
| OpenLIT | 2 | ~560 MB | ~30 s | login `user@openlit.io` | collector config mounted (2.1.0 needed it to listen on 4318; 2.2.0 has its own receiver); "Unknown table otel_traces" until the first span | Apache-2.0 |
| MLflow | 1 | ~1.2 GB | ~20 s | none | needs MLflow ≥ 3.6 **and a SQL store** (the file store refuses OTLP); host port 5001 because macOS AirPlay owns 5000 | Apache-2.0 |
| Comet Opik | 7 + a bucket job | ~2.1 GB | ~1-3 min | none | python-backend dropped; `OPIK_USAGE_REPORT_ENABLED=false` | Apache-2.0 |
| Laminar | 5 + init job | ~600 MB | ~1 min | mint a key (B) | the published frontend skips creating the Quickwit `spans_v2` index: a `quickwit-init` job creates it, or span search stays empty | Apache-2.0 |
| LangWatch | 5 | ~1.9 GB | **~5 min** of ClickHouse migrations (`/api/health` → 204) | the onboarding wizard mints the key | NLP and evaluator services dropped | Apache-2.0 |
| Latitude | 13 | — | ~2 min after an ~18 GB pull | magic-link sign-in via Mailpit; create a project; copy the key | ships its **own** Hermes plugin: running both double-traces every turn | MIT |
| Langtrace | 3 | ~780 MB | — | login `admin@langtrace.ai` | upstream ClickHouse healthcheck on `localhost` resolves to `::1` and never passes; 4.45 GB image; last release 2025-04 | AGPL-3.0 |
| Sigiro | 1 | 76 MB | seconds | none | closed source | proprietary |
| OpenTelemetry Collector | 1 | ~40 MB | ~1 s | pick `COLLECTOR_TARGET` (default prints to `docker logs`) | distroless image (health from the host); `${env:}` works in values only, so a custom header name is a copied target | Apache-2.0 |
| otel-desktop-viewer | 1 | ~105 MB | ~1 s | none | the image's CMD is in-memory; the folder adds `--db` on a volume; no shell or curl (healthcheck from the host) | Apache-2.0 |
| otel-tui | 1 (`docker run -d -i -t`, no compose) | ~30 MB | seconds | `docker attach` | needs a TTY and an open stdin; no ENTRYPOINT (`/otel-tui`) | Apache-2.0 |
| Maple Local | 1 | ~340 MB | seconds (`up -d --build`) | none | built from a release tarball; needs `libchdb.so` beside the binary | FSL-1.1 (source-available) |

Anonymous usage telemetry is off in every compose file where upstream has a switch (OpenLIT, Opik, Laminar, Langtrace, Tempo, Grafana, Parseable; ClickStack's Next.js telemetry is off in the image).

### J. Not in the repo, and why

| Candidate | Reason |
|---|---|
| AgentOps | builds from source, needs the Supabase CLI and a JWT exchange the plugin cannot do |
| Monocle | an SDK, not a server |
| Helicone, Lunary | no OTLP ingest |
| Pydantic Logfire | all three signals at `logfire-{us,eu}.pydantic.dev/v1/*`; the header is a **bare write token**; dashboards stay empty on cumulative metrics, so `delta` is needed; self-host is enterprise-only; no type until there is an account to verify against |
| Datadog | agentless intake `otlp.<site>/v1/*`, `dd-api-key` on every signal and **`dd-otlp-source: llmobs`** on traces to land in LLM Observability; metrics intake accepts **delta only**; payload caps 512 KiB / 5.1 MiB / 15 MiB; 3-5 min delay |
| New Relic | `otlp.nr-data.net/v1/*`, `api-key: <license key>`; **1 MB payload cap**, 4095-char values, 128 span attributes; prefers delta |
| Azure Monitor | no static-key OTLP endpoint: needs a Microsoft Entra bearer; requires delta and exponential histograms. Documented through the [Collector's `azuremonitor` target](/backends/azure-monitor) (`azure_monitor` exporter, connection string, `cumulative_to_delta`); that route is not verified |
| (Logfire, Datadog, New Relic, Azure Monitor) | work today through generic `otlp` with `metrics_temporality: delta` |
| Honeycomb, W&B Weave, LangSmith, telemetry.dev | SaaS only; documented on the site, nothing to compose |

## Part 2: each backend's quirks and the treatment

Format: **quirk** → treatment. Facts already in a Part 1 matrix are not repeated.

### Phoenix (`phoenix`)
- Tokens: Phoenix reads OpenInference, not GenAI → the plugin emits both; tokens are on the `chat` spans and Phoenix totals them itself.
- No default endpoint → the entry needs one.
- `status=error` in Phoenix means the **root** span's status; the local store means any span errored. A semantic difference, documented.
- Phoenix 20 dropped the `rootSpansOnly` argument (every search was a 502 on 20.20.0) → the adapter introspects the `Project` type once per URL and switches to `parent_id is None`. Older builds default `orphanSpanAsRootSpan` on, which leaks provider-call spans whose parent was paged out → forced off.
- A project is the service → the `service` filter is `none`. A missing `project_name` is an error that lists the projects, never a silent fallback.
- `attributes` comes back as one nested JSON string → flattened to dotted keys.
- 2.0 (2026-12-14): with `trace_scope: turn` the session root carries the turn's model, provider, prompt and answer, so cards, the model filter and free-text search read them there. Re-checked live (23.0.0, batch B261214-030734): 32 pass, 7 skip, 0 fail.

### Langfuse (`langfuse`, v3 and v4)
- A root URL posted as-is gets a 405 that only the `opentelemetry` logger sees → the resolver completes the vendor prefix; the debug log has a per-batch `SUCCESS|FAILURE` line.
- `docker.io/minio/minio` left Docker Hub → the compose uses `cgr.dev/chainguard/minio`, as upstream does.
- v4 `events_only` removed the v3 trace endpoints → the adapter probes `GET /api/public/traces?limit=1`, treats a 404 naming `events_only` as v4 and reads `/api/public/v2/observations` plus `/api/public/v2/metrics`; `query_api: v3|v4` pins. v4 observations carry no input, output or per-span usage; trace totals come from the metrics query.
- OTLP observations keep the span attributes under `metadata.attributes`, and Langfuse zero-fills its own `usage` on non-GENERATION types → the adapter reads the attributes first and skips `usage` on OTLP observations.
- Ingest is asynchronous through MinIO → traces appear 10-20 s after a SUCCESS.
- Port 3000 collides with Grafana (LGTM) and Latitude.
- Span kinds: observations carry only Langfuse's type (GENERATION, CHAIN, AGENT, TOOL); `metadata.attributes` keeps `openinference.span.kind` / `traceloop.span.kind` but not the OTLP kind → every span reads back INTERNAL. Langfuse drops it, not the adapter (checked on `/api/public/observations`, 3.227.1, 2026-12-14).
- 2.0 (2026-12-14): the session root carries the turn's model, provider, prompt and answer (`trace_scope: turn`). Re-checked live (3.227.1, batch B261214-031408): 28 pass, 11 skip, 0 fail. The root still typed AGENT. v4 not run.

### LangSmith (`langsmith`)
- A regular `backends:` entry over OTLP, so it fans out with the rest. `LANGSMITH_API_KEY` / `LANGSMITH_PROJECT` / `LANGSMITH_ENDPOINT` fill values only once `OTEL_LANGSMITH_*` or an entry names the backend.

### SigNoz (`signoz`)
- On a fresh volume OpAMP gives the collector a `nop` pipeline until an admin exists: every healthcheck is green and every OTLP POST gets a connection reset → the README's headless `POST /api/v1/register` recipe; check `GET /api/v1/version` → `setupCompleted`.
- On a fresh volume (v0.154.0, collector v0.166.0, 2026-12-14) the collector also waits for its schema migrations, about three minutes on a loaded host; a batch sent then was lost (0 spans in ClickHouse) → wait for `Starting health_check extension` in `signoz-otel-collector`'s log before sending.
- SigNoz Cloud does not accept exponential histograms by default.
- The query API sits on the UI port and needs auth even on localhost → `query_port: 3301` plus `api_key_env`. The community build has no PAT endpoint (`/api/v1/pats` answers the SPA page); the only credential is the 30-minute session JWT from `POST /api/v2/sessions/email_password`.
- Trace detail `POST /api/v1/traces/{id}` answers the SPA page on v0.119 → `GET` first, POST only after a 4xx. Histogram parts are **dotted** (`hermes.tool.duration.sum` / `.count`) → folded into one histogram.
- Delta is the preset, and the catalog does not say which temporality a metric has → the adapter takes it from the entry (`metrics_temporality`, else `delta`). Delta Sums are read with `timeAggregation=sum` per step (v0.154.0, 2026-12-14: one process exporting 2, 2, 1, 3 read 3 with `latest`, 8 with `sum`). With `metrics_temporality: cumulative` the adapter reads `timeAggregation=latest` grouped by `service.instance.id`, opens the window on the step grid and computes increases itself (see H).
- A list panel returns only the columns asked for, and numeric attributes come back empty unless requested as `float64`.
- The autocomplete catalogue is one bounded page → one search per metric namespace.
- Ports remapped (4318 → 4328, 4317 → 4327, 8080 → 3301) to coexist with LGTM and Jaeger.
- 2.0 (2026-12-14, batch B261214-034923): 41 of 42; metric totals read 5 of 8 model calls (open, the same shortfall as Uptrace 2.2.0).

### Jaeger (`jaeger`, v1 and v2)
- Not LLM-aware → tokens and messages are plain tags.
- v3 silently ignores `attributes[k]=v` → the tag map goes JSON-encoded in `query.attributes`.
- `tags=` and `operation=` match any span of a trace → with roots-only the adapter re-checks the root.
- Every search names a service → the entry's `service_name`, else the `service.name` the plugin exports under (`resource_attributes.service.name`, `OTEL_SERVICE_NAME`, the top-level `service_name`), else `hermes-agent` (the profile's name with `service_name_from_profile`).
- The query port is the UI port, not the OTLP port → set `query_port` (or `ui_url`) when the endpoint is `:4318`. Host port 4318 collides with LGTM.
- 2.0 (2026-12-14): the adapter dropped span kinds (v1 `span.kind` tag, v3 `kind`) and its roots-only model filter missed a 2.0 session root → both fixed the same day; v1 1.76.0 and v2 2.23.0 then passed 31, skipped 8.

### Agenta (`agenta`)
- Sign-ups are open and sessions are header-based SuperTokens → `mint-api-key.sh` signs up (or in), reads `st-access-token` from the headers and mints a key with `POST /api/keys`.
- Agenta's server types every span and totals `ag.metrics.tokens` down the tree without double counting → no `root_usage` preset.
- `POST /api/spans/query` accepts a nested `or` group but silently drops it → every search field is server-side except the minimum duration; free text runs as two flat queries (input, then output) merged client-side; `service` is `none` (the key is the project). Ingest takes a few seconds.
- The frontend is `agenta-web-mobile` with command `node ./mobile/server.js`, as in upstream's v0.133 compose.
- 2.0 (2026-12-14, v0.133.3): tree 4/4; the first check found cards without a model, and the model filter and free-text search missing 2.0 turns (PASS 19 / FAIL 9). The root fix (the session root now carries the turn's model, provider, prompt and answer) should cover it; not re-checked live on this backend.

### Gigapipe (`gigapipe`, formerly qryn)
- One port for everything → the `lgtm` adapter subclass defaults every sibling URL to the entry's origin.
- `/api/search` with a TraceQL `q` returns one row per trace but `select()` yields no attributes (without `q`, one row per span) → the card is built from `/api/traces/{id}`: the root, or the first matching span on a widened search.
- `/api/traces/{id}` answers `resourceSpans` → `instrumentationLibrarySpans`, every attribute a `stringValue`, no `kind`, the resource reduced to `collector=gigapipe` with the service on `serviceName` → reshaped into `batches` / `scopeSpans`, values coerced, one batch per service. With no `kind` field every span reads back INTERNAL (2026-12-14, v5.7.0): Gigapipe drops it.
- A range-vector instant query answers empty → counters via `query_range` at step 15 with the five-minute look-behind and `counter_increases`; gauges unchanged.
- Loki streams carry every attribute as a label (`hermes_session_id`, `trace_id`, `span_id`), a `level` label and no scope name → LogQL stages on those labels, `level=~` for the severity floor. A nanosecond cursor as `end` dropped the rest of that second → the bound is rounded up to the next second and `strictly_older()` cuts.
- Trace ids are upper-case from a tag search, lower-case from TraceQL → lower-cased and padded.
- 2.0 (2026-12-14, v5.7.0): tree 4/4, metric totals equal the local store; PASS 28 / FAIL 9 before the harness change and the root fix. Not re-checked live after the root fix.

### Aspire Dashboard (`aspire`)
- A resource is one Hermes process; `resource=hermes-agent` fails once there are two → the adapter lists `/api/telemetry/resources` and repeats `resource=<displayName>` for every instance of the service.
- The read API has no time window and few filters (H) → the adapter fetches a bounded page (`search_fetch` 500 traces, `logs_fetch` 5000 records) and applies the window, every structured filter, roots-only and the cursor itself. `status = ok` and free text are client-side.
- Severities arrive as `Information` / `Warning` / `Critical` → the level comes from `severityNumber`; the `aspire.log_id` attribute is dropped on read.
- `/traces/detail/{traceId}` is a real UI route → the "open in" link.
- 2.0 (2026-12-14, 13.6.5): tree 4/4, per-turn log lines equal the local store; PASS 40 / SKIP 2.

### VictoriaTraces / VictoriaLogs / VictoriaMetrics (`victoria`)
- Three stores on three hosts → three endpoints (A); every other type derives `/v1/metrics` / `/v1/logs` from the traces URL.
- VictoriaLogs keys streams on every resource attribute, and `service.instance.id` changes per Hermes process → the type sends `VL-Stream-Fields: service.name` on logs (`headers` overrides).
- Without `-opentelemetry.usePrometheusNaming` VictoriaMetrics keeps dotted names and the Prometheus reader sees no counters → the bundled stack sets the flag.
- The adapter is the Jaeger adapter on `/select/jaeger`, pinned to v1; it coerces string tags and reads the status from `error`.
- VictoriaLogs has no Loki API → a LogsQL reader (`_time:[…)`, field filters, `_msg:~`, `sort by (_time desc)`, `stats by (scope.name) count()`); field names keep their dots.
- A 30 s `-search.latencyOffset` delays the newest samples.
- 2.0 (2026-12-14): tree 4/4; metric totals (8 calls, 4 tools, input 33477) and logs equal the local store; PASS 37 / SKIP 5.

### ClickStack (`clickstack`)
- A missing key skips the entry, because every batch would be a 401. Key fallbacks: `OTEL_CLICKSTACK_API_KEY`, `HYPERDX_API_KEY`.
- The OTLP receivers exist only after a team does → `mint-api-key.sh` registers the first account (`POST /api/register/password`), reads `db.teams.findOne().apiKey` from MongoDB and waits for 4318 to answer.
- Histograms are one table with `Count` and `Sum` → the adapter lists `<name>.sum` / `<name>.count` and reads raw cumulative samples with the five-minute look-behind.
- String map values are coerced back on read (`coerce_tag` in `dashboard/backends/shapes.py`, shared with Zipkin, Victoria and Gigapipe).
- `default` ClickHouse user answers only inside the container → `user: api`, `password: api` on the entry.
- The Collector lower-cases `SeverityText` → upper-cased on read. `otelcol_*` self-metrics land in `otel_metrics_gauge` → `metrics_match` keeps the plugin's namespaces.
- Ports remapped to 3050 / 4407 / 4408 / 8124 (upstream 8080 / 4317 / 4318 / 8123 collide with other stacks).
- 2.0 (2026-12-14, 2.48.0): after the root fix, batch B261214-030734: 42 pass, 0 fail.

### GreptimeDB (`greptime`)
- `X-Greptime-DB-Name` from `db` / `db_env` on every signal.
- The adapter reads metrics as raw samples with SQL and does the counter maths itself, because the PromQL route answers a range-vector instant query with an empty body.
- The Jaeger-compatible API under `/v1/jaeger` speaks the v1 grammar with typed tags → the Jaeger adapter on a `query_path`, pinned to v1.
- Log attribute keys need the bracket path `json_get_string(log_attributes, '["hermes.session_id"]')`; a bare dotted path finds nothing.
- No retention by default (`x-greptime-hints: ttl=7d` under `headers`). No documented deep link → no "open in" link unless `ui_url` is set.
- 2.0 (2026-12-14, v1.3.2): tree 4/4; metric totals (input 33459, output 719) and logs equal the local store; PASS 37 / SKIP 5.

### Zipkin (`zipkin`)
- The `zipkin-otel` image needs 128-bit trace ids, which OTLP always sends.
- Status is the `otel.status_code` tag plus an `error` tag carrying the message; events are annotations whose value is the event name or `"name":{...}` → mapped back to OTLP status and events.
- `annotationQuery` has no quoting, so a value containing ` and ` cannot be searched. Model, session, tool, error status and the raw query go server-side; the kind prefix and roots-only are client-side.
- A span without `service.name` has no `localEndpoint` and is invisible to search → the plugin always sets one.
- In-memory store (`STORAGE_TYPE=mem`), gone on restart. UI lookback 15 min; `/api/v2/traces` default 24 h (`QUERY_LOOKBACK`).
- 2.0 (2026-12-14, 0.3.0): tree 4/4, span kinds kept; PASS 31 / SKIP 8.

### Grafana Tempo (`tempo`)
- Search returns the first `limit` matches in block order, not the newest (3.0.3: `limit=3` over four traces skipped a newer one about half the time) → the adapter over-fetches `search_fetch` (default 500) and sorts.
- `minDuration` is ignored next to `q` → `duration >= Nms` goes into the TraceQL, or client-side with a raw query.
- Span sets have no `name` field and hold at most three spans → roots via `nestedSetParent < 0` with `spss=1`; free text as a second span set ANDed at trace level.
- Older builds reject `| select(...)` with a 4xx → retried once without it.
- No UI of its own → `ui_url` pointing at Grafana gives an Explore link (`grafana_datasource_uid`, default `tempo`).
- 2.0 (2026-12-14, Tempo 3.1.2): tree 4/4; PASS 23 / FAIL 5 before the root fix (cards without a model, model filter). Not re-checked live after the fix.

### Grafana LGTM (`lgtm`)
- Functionally the generic `otlp` type → a separate type so the config says what it is and the banner reads `LGTM`.
- Two processes with byte-identical Resources interleave into one Prometheus series (a sawtooth) → `service.instance.id`, `service.version` and `process.pid` on every Resource.
- Names are mangled (`hermes.token.usage` → `hermes_token_usage_total`, units appended, `{token}` units dropped) → `otlp_metric_name` reverses it for display.
- Loki stores attributes as labels or structured metadata, underscored, depending on `otlp_config` → every filter is a pipeline stage; windows clamped to 30 days (`max_query_length`).
- A `tempo` and an `lgtm` entry feeding the same Tempo return duplicate span ids until compaction → de-duplicated in the detail.
- The bundled collector's `spanmetrics` connector uses the plugin's attribute names (`llm.provider`, `llm.model_name`, `openinference.span.kind`, `hermes.session.kind`, `hermes.tool.outcome`) → RED metrics without Python emitting them.
- Keeps ports 3000 and 4318, so it cannot run beside Langfuse, Latitude or Jaeger.
- 2.0 (2026-12-14, 0.43.0): after the root fix, batch B261214-030734: 42 pass, 0 fail.

### Uptrace (`uptrace`)
- The resolver never parses the DSN. The exporter needs `endpoint` next to `dsn`.
- An auth error on the dialect probe caches nothing, so a fixed token works without a restart.
- Uptrace writes its own spans (service `serve`) and logs into the same project → trace and log queries are pinned to the agent's service name; `service_name: off` removes the pin.
- On 2.2.0 a counter's `$m` and a histogram's `sum($m)` are the amount added in each 30 s interval, for both temporalities → the adapter sums the interval values.
- A cumulative export loses its first point: Uptrace turns cumulative points into deltas against the previous point. Probe 2026-12-14 (one process, four flushes adding 2, 2, 1, 3; 2.2.0): delta export read 8, cumulative read 6. Keep the `delta` preset.
- `_span_id` is an "unsupported attr" for per-span logs → `_parent_id` is used; the end bound is floored to the second.
- Trimmed to 4 containers. Host ports 5432, 8123, 9000 collide with other Postgres / ClickHouse stacks.
- 2.2.0 (2026-12-14): list rows carry `startTime` where 2.1 had `time`, and `where _trace_id in (...)` is refused with a structured error → the adapter reads `startTime` and retries the filter as `_trace_id = ... or ...`. With the root fix, batch B261214-031650: 41 pass, 1 fail. The failure: metric totals read 6 of 9 model calls and about two thirds of the tokens on every re-score. Cause: the adapter folded the per-interval values as running totals; fixed 2026-12-14 (they are now summed).

### OpenObserve (`openobserve`)
- Attribute names are flattened with underscores irreversibly; `replace("_", ".")` invents names like `llm.model.name` → `_attrs.KNOWN_ATTRIBUTES`, drift-tested against `span-attributes.md`.
- A query naming a column the stream has never seen is a 400 → the adapter answers empty; free text ORs only over columns the schema has.
- The stream listing has no time bound → `count_scope: stream`.
- A trace detail needs a window → `trace_window_days` (default 90).
- One container, no port collisions: the safe default.
- v1.2.0 migrates the data volume; v1.1.2 then refuses to start (`Migration file ... is missing`). Do not pin down across that.
- 2.0 (2026-12-14, v1.2.0): after the root fix, batch B261214-030734: 42 pass, 0 fail.

### Parseable (`parseable` for Cloud / Enterprise, `otlp` + collector for OSS)
- Never use `type: parseable` against OSS; use `type: otlp` against the bundled collector.
- `type: parseable` carries three header sets, one per exporter, so each signal lands in its own dataset. Use the ingestor URL, not the query URL.
- Tag `hermes-traces` with `agent-observability` to get the Agents view.

### Honeycomb (`honeycomb`)
- `dataset` is sent on all three exporters: needed by Classic keys, ignored by Environments keys. Leave it unset on a modern key.
- `${VAR}` expands in header values, so `x-honeycomb-team: ${HONEYCOMB_API_KEY}` works; per-backend headers win over the global block.

### W&B Weave (`weave`)
- `WANDB_API_KEY` + entity + project alone do not switch export on → `OTEL_WEAVE_API_KEY` / `_ENDPOINT` / `_BASE_URL` is the opt-in.
- `wandb.entity` / `wandb.project` are copied from the entry (or `resource_attributes`); env-var mode needs both.
- Weave expects `wandb.thread_id` and `wandb.is_turn=true` on the root → set by the plugin.

### Elastic (`elastic`)
- A key alone never opts in, because there is no default host.
- Conflicting `dataset` / `namespace` across entries fail at init.
- Silent drop on a red cluster (D) → the compose disables the disk watermark; `otel.yaml` adds a 90 s timeout, retries and a queue; wait for `yellow`/`green` before the first export.
- `hermes.tool.duration` is a `histogram` through EDOT but an `exponential_histogram` on Elastic Cloud managed OTLP, so no Lens median works on both → the Kibana panel is ES|QL over the tool spans' `duration`.
- Kibana is the UI (`dashboards.ndjson` ships a five-panel dashboard). Elastic Cloud managed OTLP was verified by a contributor, not by the maintainer; both the `.ingest.` and the classic `.apm.` hosts accept the data.

### OpenLIT (`openlit`)
- 2.2.0 runs its own OTLP receiver and took all three signals on 4318 (2026-12-14); the vendored `otel-collector-config.yaml` mount stays in place.
- Harmless "Unknown table otel_traces" errors until the first span.

### MLflow (`mlflow`)
- Experiment id from `experiment_id` / `OTEL_MLFLOW_EXPERIMENT_ID` / `MLFLOW_EXPERIMENT_ID`, default `"0"`.
- The compose uses a SQLite tracking store, because the file store refuses OTLP.
- Computes trace token totals and cost from the span attributes and reads the root → keeps the roll-up. 2.0 (2026-12-14): trace `tokenUsage` equals the chat-span sums.

### Comet Opik (`opik`)
- `_opik_traces_url` completes the UI base, the SDK's `…/api` override, the prefix or the full URL. Every header is optional and omitted when unresolved.
- Opik sums `gen_ai.usage.*` over every span → `root_usage: false` preset. Measured on 1.x: before the preset a turn showed 28 560 tokens for 14 280 real, with the cost doubled too. 2.0 (2026-12-14): each trace's usage equals the sum of its chat spans; spans typed `general` (session, turn), `llm` (logical, chat) and `tool`.
- HTTP only; gRPC errors.
- First start takes one to three minutes while ClickHouse and MySQL migrate.

### Laminar (`laminar`)
- A missing key skips the entry with one message instead of a stream of 401s; `mint-api-key.sh` scripts the key.
- Metrics off by default (D); log records are stored.
- App images are unpinned: upstream publishes commit tags only.

### LangWatch (`langwatch`)
- A service key also needs `X-Project-Id` → `project` / `LANGWATCH_PROJECT_ID`.
- LangWatch sums `gen_ai.usage.*` over every span (measured on 1.x: 48 598 shown for a turn whose calls total 24 299) → `root_usage: false` preset; not re-run after the preset.
- Common wrong paths (`/v1/traces`, `/api/v1/traces`) are rewritten server-side.
- The key exists only after the onboarding wizard.
- 3.35.0 (2026-12-14): `mint-api-key.py` no longer finishes (a splash before the email field, a late confirm-password field, plain radio inputs), and after onboarding `Project.apiKey` holds a `lw-rev…` value while the new `ApiKey` table stays empty → use the UI (not checked on 3.35.0). Nothing was read back on 2.0.

### Latitude (`latitude`)
- Both the key and the project slug are mandatory; a missing one skips the entry.
- Ingest answers 202. Per-span column values were never inspected.
- Latitude ships its own Hermes plugin → running both double-traces every turn.
- 13 containers, about 18 GB of images; the key is encrypted at rest and cannot be read from Postgres.

### telemetry.dev (generic `otlp`)
- One key per project and environment → `headers` with `${VAR}`.
- Sessions come from `gen_ai.conversation.id` on the root → the plugin sets it.

### Langtrace (generic `otlp`, evaluation only)
- Custom path → `type: otlp` with the full URL and `headers`; nothing is derived, so set `metrics: false`, `logs: false`.
- Drops bool and double attributes and reads only the first `resourceSpans` → "partial"; no type of its own. AGPL-3.0, last release 2025-04.
- The compose healthcheck uses `127.0.0.1`, because upstream's `localhost` resolves to `::1`.

### OpenTelemetry Collector (`collector/`, generic `otlp`)
- Azure Monitor, AWS and Google Cloud want signed or exchanged auth that a static-header exporter cannot produce → one contrib Collector in front, `type: otlp` at `:4448`; `COLLECTOR_TARGET` picks the exporter file merged as a second `--config` (debug, otlphttp, azuremonitor, aws, googlecloud). All five validate; debug and otlphttp were verified with real turns; the cloud targets are documented only.
- The plugin's `debug.log` only records the Collector's 200 → exporter errors, retries and drops are in `docker logs hermes-otel-collector`.
- `${env:X}` works in values, not header names → a target with a custom header is a copied file.
- 2.0 (2026-12-14, contrib 0.167.0, `debug`): 28 spans, 17 metric names and 147 log records in the output. 0.167.0 logs `Deprecated component` for the `batch` processor at start-up; it still runs.

### otel-desktop-viewer and otel-tui (generic `otlp`)
- Stock OTLP/HTTP receivers without auth → `type: otlp` with the full `/v1/traces` URL. otel-tui works only attached to a terminal, so it has a `docker run` line, not a compose file.
- The viewer's v0.9 removed the v0.5 JSON-RPC search methods (`searchTraces` / `searchSpans`) → read with the `query` method: read-only DuckDB SQL; `trace_id` is a UUID, span ids are integers, `printf('%016x', span_id)` gives the hex id, attributes via `variant_extract`.
- otel-tui's Metrics tab lists one row per metric **per export batch** (13 metric names appeared three times after one turn). Memory only, with fixed caps; log records from outside a turn show `N/A` as the trace id; a trace with an error span is marked `[!]`.
- 2.0 (2026-12-14): viewer v0.9.1 stored 28 spans, 148 log records and 17 metric names (241 data points) from four turns, read back over `query`. otel-tui 0.7.5 was last checked on 2026-10-11 (1.x).

### Sigiro and Maple Local (generic `otlp`)
- Standard paths, no auth, all three signals, SQL query endpoints (`POST :9999/v1/query`; `POST :4388/local/query`) → generic `otlp`; no read adapter.
- Maple v0.6 warns that ingest, dashboard and queries are open to anyone who can reach the port unless `MAPLE_LOCAL_INGEST_KEY` / `MAPLE_LOCAL_ACCESS_TOKEN` are set.
- 2.0 (2026-12-14, Sigiro 0.1.0, Maple v0.6.4): both stored 28 spans of four turns with the right tree, kinds, status and chat-span tokens, plus logs and metrics, read back over SQL.

## Part 3: what the plugin normalizes

1. **One URL field.** Give the base URL; the type knows the vendor prefix (`/api/public/otel`, `/api/v1/private/otel`, `/api/otel`, `/api/<org>`, `/otel`) and derives the metrics and logs URLs.
2. **One key field.** `api_key` / `api_key_env` becomes Basic, Bearer, `ApiKey`, a bare key, a DSN, `x-honeycomb-team`, `wandb-api-key`, `signoz-ingestion-key` or `X-API-Key`, whichever the backend reads. The global `headers:` cannot clobber it.
3. **Routing without vendor docs.** `project`, `workspace`, `experiment_id`, `dataset`, `namespace`, `stream_name`, `entity` land in the right header or resource attribute. Mandatory ones are checked at startup; a missing one skips the entry with one message.
4. **Only the signals the backend stores.** Traces-only types get no metrics or logs exporter; Laminar gets metrics off. Every default is overridable per entry.
5. **The temporality the backend wants.** Delta for SigNoz, Uptrace and Elastic; cumulative elsewhere; override per entry or globally.
6. **Token totals that are right in every UI.** Both attribute conventions on every span; the root roll-up withheld from the two backends that sum every span.
7. **Isolation.** One `BatchSpanProcessor`, one metric reader and one log processor per backend, each with its own queue. A slow or dead backend never blocks the agent or the other backends.
8. **Headers that cannot misfire.** `${VAR}` expands in header values; per-backend headers win over the global block; a vendor credential alone never switches export on; a `headers_helper` command can mint a short-lived credential and is re-run on a 401/403.
9. **One way to read back.** Fourteen read adapters (GraphQL; TraceQL, PromQL and LogQL; LogsQL; SQL on ClickHouse, GreptimeDB and OpenObserve; SigNoz's query builder; the Jaeger v1 and v3 APIs; Zipkin v2; MQL and the REST APIs of Langfuse, Agenta, Aspire and Uptrace) behind one search bar, one trace-detail shape and one metric panel, with the one-shot counter problem solved per backend.

## Open (as of 2026-12-14)

- Not run on 2.0: Elastic, Laminar, Langtrace, Latitude, Langfuse v4, otel-tui, and the SaaS types. LangWatch 3.35.0 started but nothing was read back (key script broken).
- Root fix not re-checked live on Tempo, Agenta and Gigapipe.
- Metric totals read low on Uptrace 2.2.0 (6 of 9 model calls) and SigNoz v0.154.0 (5 of 8); not investigated.
- Langfuse and Gigapipe return every span as INTERNAL (the backends drop the kind).
- `root_usage: false` checked live on Opik only; LangWatch not re-run.
- Elastic Cloud managed OTLP: contributor-verified only. Latitude per-span columns never inspected. Uptrace 2.0 dialect not re-run since 2.0.2.
- Logfire, Datadog and New Relic need accounts; the Collector's Azure Monitor target is unverified; AgentOps needs a token-exchange design.

## Keeping this page honest

When a backend changes, re-run one turn through it (`docker-compose/README.md`, "The loop"), read the debug log, query the store with the folder's Verify command, and update the row here with the date and version. Edit this site page, then regenerate the repo copy with `python tests/unit/test_quirks_copy.py`; `tests/unit/test_quirks_copy.py` fails when the two differ. If a statement here disagrees with `backend_specs.py`, `backends.py` or an adapter, the code is right: fix this page in the same change.
