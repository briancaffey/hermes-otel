---
sidebar_position: 1
title: "环境变量参考"
description: "插件读取的每个环境变量，按用途分组。"
---

# 环境变量参考 {#env-var-reference}

插件读取的每个环境变量。在哪里设置它们，以及它们如何与文件组合：见[环境变量](/configuration/environment-variables)。

## 后端选择 {#backend-selection}

这些变量选择一个后端，且仅当文件中没有 `backends:` 列表时生效。厂商密钥的 `OTEL_*` 写法表示选用该后端；厂商自己的变量只是后备值。由 `hermes_otel/backend_specs.py` 生成。

[//]: # (generated:backend-env-vars:start)

| Var | Backend | Effect |
|---|---|---|
| `OTEL_PHOENIX_ENDPOINT` | Phoenix | Single-backend mode: Phoenix OTLP traces URL |
| `OTEL_LANGFUSE_ENDPOINT` | Langfuse | Single-backend mode: Langfuse OTLP traces URL |
| `LANGFUSE_BASE_URL` | Langfuse | Langfuse base URL (alternative to the endpoint) |
| `LANGFUSE_PUBLIC_KEY` | Langfuse | Langfuse public key fallback |
| `LANGFUSE_SECRET_KEY` | Langfuse | Langfuse secret key fallback |
| `OTEL_LANGFUSE_PUBLIC_API_KEY` | Langfuse | Langfuse public key (preferred name) |
| `OTEL_LANGFUSE_SECRET_API_KEY` | Langfuse | Langfuse secret key (preferred name) |
| `OTEL_SIGNOZ_ENDPOINT` | SigNoz | Single-backend mode: SigNoz OTLP URL |
| `OTEL_SIGNOZ_INGESTION_KEY` | SigNoz | SigNoz Cloud ingestion key |
| `OTEL_JAEGER_ENDPOINT` | Jaeger | Single-backend mode: Jaeger OTLP URL |
| `OTEL_ZIPKIN_ENDPOINT` | Zipkin | Single-backend mode: Zipkin OTLP URL (zipkin-otel image) |
| `OTEL_GREPTIME_ENDPOINT` | GreptimeDB | Single-backend mode: GreptimeDB HTTP origin (OTLP under /v1/otlp) |
| `OTEL_GREPTIME_DB` | GreptimeDB | GreptimeDB database for all three signals (X-Greptime-DB-Name; default public) |
| `OTEL_GREPTIME_USER` | GreptimeDB | GreptimeDB user for Basic auth (only with a user provider) |
| `OTEL_GREPTIME_PASSWORD` | GreptimeDB | GreptimeDB password for Basic auth |
| `OTEL_CLICKSTACK_ENDPOINT` | ClickStack | Single-backend mode: ClickStack Collector OTLP/HTTP base |
| `OTEL_CLICKSTACK_API_KEY` | ClickStack | ClickStack ingestion API key (bare authorization header; preferred name) |
| `HYPERDX_API_KEY` | ClickStack | ClickStack / HyperDX ingestion API key fallback (the vendor SDK variable) |
| `OTEL_VICTORIA_ENDPOINT` | Victoria | Single-backend mode: VictoriaTraces origin (OTLP at /insert/opentelemetry/v1/traces) |
| `OTEL_VICTORIA_METRICS_ENDPOINT` | Victoria | VictoriaMetrics origin (OTLP at /opentelemetry/v1/metrics); metrics off without it |
| `OTEL_VICTORIA_LOGS_ENDPOINT` | Victoria | VictoriaLogs origin (OTLP at /insert/opentelemetry/v1/logs); logs off without it |
| `OTEL_VICTORIA_USER` | Victoria | Basic auth user for the Victoria stores (only with -httpAuth.*) |
| `OTEL_VICTORIA_PASSWORD` | Victoria | Basic auth password for the Victoria stores |
| `OTEL_ASPIRE_ENDPOINT` | Aspire Dashboard | Single-backend mode: Aspire Dashboard OTLP/HTTP base |
| `OTEL_ASPIRE_API_KEY` | Aspire Dashboard | Aspire Dashboard OTLP API key (x-otlp-api-key); only in ApiKey auth mode |
| `OTEL_GIGAPIPE_ENDPOINT` | Gigapipe | Single-backend mode: Gigapipe (qryn) OTLP/HTTP base |
| `OTEL_GIGAPIPE_USER` | Gigapipe | Basic auth user for Gigapipe (only with GIGAPIPE_LOGIN/PASSWORD) |
| `OTEL_GIGAPIPE_PASSWORD` | Gigapipe | Basic auth password for Gigapipe |
| `OTEL_AGENTA_ENDPOINT` | Agenta | Agenta origin for a self-hosted stack (cloud by default) |
| `OTEL_AGENTA_API_KEY` | Agenta | Agenta project API key (Authorization: ApiKey; preferred name) |
| `AGENTA_API_KEY` | Agenta | Agenta project API key fallback (the SDK variable) |
| `AGENTA_HOST` | Agenta | Agenta origin fallback (the SDK variable) |
| `OTEL_TEMPO_ENDPOINT` | Tempo | Single-backend mode: Tempo / LGTM OTLP URL |
| `OTEL_UPTRACE_ENDPOINT` | Uptrace | Single-backend mode: Uptrace OTLP URL |
| `OTEL_UPTRACE_DSN` | Uptrace | Uptrace DSN (preferred name) |
| `UPTRACE_DSN` | Uptrace | Uptrace DSN fallback |
| `UPTRACE_USER_TOKEN` | Uptrace | Uptrace user token fallback for the dashboard's query API |
| `OTEL_OPENOBSERVE_ENDPOINT` | OpenObserve | Single-backend mode: OpenObserve OTLP URL |
| `OTEL_OPENOBSERVE_STREAM` | OpenObserve | OpenObserve stream name (default `default`) |
| `OTEL_OPENOBSERVE_ORG` | OpenObserve | OpenObserve org that completes an endpoint given as a bare origin (default `default`) |
| `OTEL_OPENOBSERVE_USER` | OpenObserve | OpenObserve user (preferred name) |
| `OTEL_OPENOBSERVE_PASSWORD` | OpenObserve | OpenObserve password (preferred name) |
| `OPENOBSERVE_USER` | OpenObserve | OpenObserve user fallback |
| `OPENOBSERVE_PASSWORD` | OpenObserve | OpenObserve password fallback |
| `OTEL_PARSEABLE_ENDPOINT` | Parseable | Single-backend mode: Parseable OTLP URL |
| `OTEL_PARSEABLE_API_KEY` | Parseable | Parseable API key (preferred name) |
| `PARSEABLE_API_KEY` | Parseable | Parseable API key fallback |
| `PARSEABLE_TRACES_DATASET` | Parseable | Parseable dataset for traces (default `hermes-traces`) |
| `PARSEABLE_METRICS_DATASET` | Parseable | Parseable dataset for metrics (default `hermes-metrics`) |
| `PARSEABLE_LOGS_DATASET` | Parseable | Parseable dataset for logs (default `hermes-logs`) |
| `OTEL_HONEYCOMB_ENDPOINT` | Honeycomb | Single-backend mode: Honeycomb OTLP URL |
| `OTEL_HONEYCOMB_API_KEY` | Honeycomb | Honeycomb API key (preferred name) |
| `HONEYCOMB_API_KEY` | Honeycomb | Honeycomb API key fallback |
| `OTEL_LOGFIRE_ENDPOINT` | Pydantic Logfire | Single-backend mode: Logfire OTLP URL |
| `OTEL_LOGFIRE_API_KEY` | Pydantic Logfire | Logfire write token (preferred name; enables Logfire in env-var mode) |
| `LOGFIRE_TOKEN` | Pydantic Logfire | Logfire write token fallback |
| `OTEL_NEWRELIC_ENDPOINT` | New Relic | Single-backend mode: New Relic OTLP URL |
| `OTEL_NEWRELIC_LICENSE_KEY` | New Relic | New Relic license key (preferred name; enables New Relic in env-var mode) |
| `NEW_RELIC_LICENSE_KEY` | New Relic | New Relic license key fallback |
| `OTEL_DATADOG_ENDPOINT` | Datadog | Single-backend mode: Datadog OTLP URL |
| `OTEL_DATADOG_API_KEY` | Datadog | Datadog API key (preferred name; enables Datadog in env-var mode) |
| `DD_API_KEY` | Datadog | Datadog API key fallback |
| `OTEL_ELASTIC_ENDPOINT` | Elastic | Single-backend mode: Elastic OTLP URL (mOTLP or EDOT Collector) |
| `OTEL_ELASTIC_API_KEY` | Elastic | Elastic API key (preferred name; needs the endpoint too) |
| `ELASTIC_API_KEY` | Elastic | Elastic API key fallback |
| `OTEL_OPENLIT_ENDPOINT` | OpenLIT | Single-backend mode: OpenLIT OTLP/HTTP URL |
| `OTEL_OPENLIT_API_KEY` | OpenLIT | OpenLIT API key (preferred name; needs the endpoint too) |
| `OPENLIT_API_KEY` | OpenLIT | OpenLIT API key fallback |
| `OTEL_MLFLOW_ENDPOINT` | MLflow | Single-backend mode: MLflow tracking server URL |
| `OTEL_MLFLOW_EXPERIMENT_ID` | MLflow | MLflow experiment id for the x-mlflow-experiment-id header (preferred name) |
| `MLFLOW_EXPERIMENT_ID` | MLflow | MLflow experiment id fallback |
| `OTEL_MLFLOW_API_KEY` | MLflow | MLflow tracking token (preferred name; needs the endpoint too) |
| `MLFLOW_TRACKING_TOKEN` | MLflow | MLflow tracking token fallback |
| `OTEL_OPIK_ENDPOINT` | Comet Opik | Single-backend mode: Opik base URL (default: Comet cloud) |
| `OTEL_OPIK_API_KEY` | Comet Opik | Opik API key (preferred name; enables Opik in env-var mode) |
| `OPIK_API_KEY` | Comet Opik | Opik API key fallback |
| `OPIK_URL_OVERRIDE` | Comet Opik | Opik SDK base URL fallback (…/api form accepted) |
| `OPIK_WORKSPACE` | Comet Opik | Opik workspace for the Comet-Workspace header (cloud) |
| `OPIK_PROJECT_NAME` | Comet Opik | Opik project for the projectName header |
| `OTEL_LAMINAR_ENDPOINT` | Laminar | Single-backend mode: Laminar app-server URL (default: Laminar cloud) |
| `OTEL_LAMINAR_API_KEY` | Laminar | Laminar project API key (preferred name; enables Laminar in env-var mode) |
| `LMNR_PROJECT_API_KEY` | Laminar | Laminar project API key fallback |
| `LMNR_BASE_URL` | Laminar | Laminar SDK base URL fallback |
| `OTEL_LANGWATCH_ENDPOINT` | LangWatch | Single-backend mode: LangWatch base URL (default: LangWatch cloud) |
| `OTEL_LANGWATCH_API_KEY` | LangWatch | LangWatch project API key (preferred name; enables LangWatch in env-var mode) |
| `LANGWATCH_API_KEY` | LangWatch | LangWatch API key fallback |
| `LANGWATCH_ENDPOINT` | LangWatch | LangWatch SDK base URL fallback |
| `LANGWATCH_PROJECT_ID` | LangWatch | LangWatch project id for the X-Project-Id header (service keys) |
| `OTEL_LATITUDE_ENDPOINT` | Latitude | Single-backend mode: Latitude ingest URL (default: Latitude cloud) |
| `OTEL_LATITUDE_API_KEY` | Latitude | Latitude API key (preferred name; enables Latitude in env-var mode) |
| `LATITUDE_API_KEY` | Latitude | Latitude API key fallback |
| `LATITUDE_PROJECT` | Latitude | Latitude project slug for the mandatory X-Latitude-Project header |
| `LATITUDE_INGEST_URL` | Latitude | Latitude ingest URL fallback |
| `OTEL_WEAVE_ENDPOINT` | W&B Weave | Single-backend mode: W&B Weave OTLP URL |
| `WANDB_OTLP_ENDPOINT` | W&B Weave | Weave OTLP URL fallback |
| `OTEL_WEAVE_BASE_URL` | W&B Weave | Weave base URL |
| `WANDB_BASE_URL` | W&B Weave | Weave base URL fallback |
| `OTEL_WEAVE_API_KEY` | W&B Weave | Weave API key (preferred name) |
| `WANDB_API_KEY` | W&B Weave | Weave API key fallback |
| `WANDB_ENTITY` | W&B Weave | Weave entity |
| `WANDB_PROJECT` | W&B Weave | Weave project |
| `DEFAULT_WANDB_ENTITY` | W&B Weave | Weave entity fallback |
| `DEFAULT_WANDB_PROJECT` | W&B Weave | Weave project fallback |
| `OTEL_LANGSMITH_API_KEY` | LangSmith | LangSmith API key (preferred name; the env opt-in) |
| `OTEL_LANGSMITH_ENDPOINT` | LangSmith | LangSmith endpoint override (default `https://api.smith.langchain.com/otel/v1/traces`; `region: eu` picks the EU host) |
| `OTEL_LANGSMITH_PROJECT` | LangSmith | LangSmith project (the `Langsmith-Project` header) |
| `LANGSMITH_API_KEY` | LangSmith | LangSmith API key fallback |
| `LANGSMITH_ENDPOINT` | LangSmith | LangSmith API base fallback (`/otel/v1/traces` is appended) |
| `LANGSMITH_PROJECT` | LangSmith | LangSmith project fallback |

[//]: # (generated:backend-env-vars:end)

## `HERMES_OTEL_*` 覆盖项 {#hermes_otel_-overrides}

`HERMES_OTEL_<FIELD>`（字段名的大写形式）覆盖文件中的一个标量或列表字段。由 `HermesOtelConfig` 生成。

- 列表接受逗号分隔的值：`HERMES_OTEL_DISABLE_SPANS=tool,approval`。
- 映射（`headers`、`global_tags`、`resource_attributes`、`common_attributes`、`log_logger_levels`）和 `backends` 只能在文件中设置。
- 空变量视为未设置。
- 无法解析的值会记录一条警告并被忽略。

[//]: # (generated:env-overrides:start)

| Env var | Maps to | Type | Default |
|---|---|---|---|
| `HERMES_OTEL_ENABLED` | `enabled` | bool | `true` |
| `HERMES_OTEL_MODE` | `mode` | string | `"read_write"` |
| `HERMES_OTEL_RELAY_CONFIG` | `relay_config` | string | `""` |
| `HERMES_OTEL_SAMPLE_RATE` | `sample_rate` | float | `null` |
| `HERMES_OTEL_ROOT_SPAN_TTL_MS` | `root_span_ttl_ms` | int | `600000` |
| `HERMES_OTEL_TRACE_SCOPE` | `trace_scope` | string | `"turn"` |
| `HERMES_OTEL_SESSION_IDLE_TIMEOUT_MS` | `session_idle_timeout_ms` | int | `1800000` |
| `HERMES_OTEL_SUBAGENT_SPAN_TTL_MS` | `subagent_span_ttl_ms` | int | `86400000` |
| `HERMES_OTEL_FLUSH_INTERVAL_MS` | `flush_interval_ms` | int | `60000` |
| `HERMES_OTEL_PREVIEW_MAX_CHARS` | `preview_max_chars` | int | `1200` |
| `HERMES_OTEL_CAPTURE_PREVIEWS` | `capture_previews` | bool | `true` |
| `HERMES_OTEL_TOOL_INPUT_PREVIEW_MAX_CHARS` | `tool_input_preview_max_chars` | int | `null` |
| `HERMES_OTEL_TOOL_OUTPUT_PREVIEW_MAX_CHARS` | `tool_output_preview_max_chars` | int | `null` |
| `HERMES_OTEL_LLM_INPUT_PREVIEW_MAX_CHARS` | `llm_input_preview_max_chars` | int | `null` |
| `HERMES_OTEL_LLM_OUTPUT_PREVIEW_MAX_CHARS` | `llm_output_preview_max_chars` | int | `null` |
| `HERMES_OTEL_PROJECT_NAME` | `project_name` | string | *(unset)* |
| `HERMES_OTEL_SERVICE_NAME` | `service_name` | string | *(unset)* |
| `HERMES_OTEL_SERVICE_NAME_FROM_PROFILE` | `service_name_from_profile` | bool | `false` |
| `HERMES_OTEL_SPAN_BATCH_MAX_QUEUE_SIZE` | `span_batch_max_queue_size` | int | `2048` |
| `HERMES_OTEL_SPAN_BATCH_SCHEDULE_DELAY_MS` | `span_batch_schedule_delay_ms` | int | `1000` |
| `HERMES_OTEL_SPAN_BATCH_MAX_EXPORT_BATCH_SIZE` | `span_batch_max_export_batch_size` | int | `null` |
| `HERMES_OTEL_SPAN_BATCH_EXPORT_TIMEOUT_MS` | `span_batch_export_timeout_ms` | int | `30000` |
| `HERMES_OTEL_FORCE_FLUSH_ON_SESSION_END` | `force_flush_on_session_end` | bool | `true` |
| `HERMES_OTEL_FORCE_FLUSH_WAIT_MS` | `force_flush_wait_ms` | int | `1500` |
| `HERMES_OTEL_CAPTURE_CONVERSATION_HISTORY` | `capture_conversation_history` | bool | `false` |
| `HERMES_OTEL_CONVERSATION_HISTORY_MAX_CHARS` | `conversation_history_max_chars` | int | `20000` |
| `HERMES_OTEL_CONTENT_CAPTURE` | `content_capture` | string | `"full"` |
| `HERMES_OTEL_CONTENT_CONVENTIONS` | `content_conventions` | string | `"both"` |
| `HERMES_OTEL_TOOL_DEFINITIONS` | `tool_definitions` | string | `"names"` |
| `HERMES_OTEL_CAPTURE_FULL_PROMPTS` | `capture_full_prompts` | bool | `true` |
| `HERMES_OTEL_CAPTURE_FULL_RESPONSES` | `capture_full_responses` | bool | `true` |
| `HERMES_OTEL_CAPTURE_SENDER_ID` | `capture_sender_id` | bool | `false` |
| `HERMES_OTEL_CAPTURE_TOOL_COMMAND` | `capture_tool_command` | bool | `true` |
| `HERMES_OTEL_CAPTURE_TOOL_TARGET` | `capture_tool_target` | bool | `true` |
| `HERMES_OTEL_CAPTURE_ERROR_MESSAGE` | `capture_error_message` | bool | `true` |
| `HERMES_OTEL_CAPTURE_LOGS` | `capture_logs` | bool | `false` |
| `HERMES_OTEL_LOG_LEVEL` | `log_level` | string | `"INFO"` |
| `HERMES_OTEL_LOG_ATTACH_LOGGER` | `log_attach_logger` | string | *(unset)* |
| `HERMES_OTEL_LOG_EXCLUDE_LOGGERS` | `log_exclude_loggers` | comma-separated strings | `[opentelemetry, urllib3, httpx, httpcore, requests, openai, asyncio, hpack, grpc, websockets, charset_normalizer, markdown_it]` |
| `HERMES_OTEL_LOG_ONLY_IN_TURN` | `log_only_in_turn` | bool | `false` |
| `HERMES_OTEL_LOG_MAX_ATTRIBUTE_LENGTH` | `log_max_attribute_length` | int | `4096` |
| `HERMES_OTEL_LOG_BATCH_SCHEDULE_DELAY_MS` | `log_batch_schedule_delay_ms` | int | `1000` |
| `HERMES_OTEL_LOG_BATCH_MAX_QUEUE_SIZE` | `log_batch_max_queue_size` | int | `2048` |
| `HERMES_OTEL_LOG_BATCH_MAX_EXPORT_BATCH_SIZE` | `log_batch_max_export_batch_size` | int | `512` |
| `HERMES_OTEL_LOG_BATCH_EXPORT_TIMEOUT_MS` | `log_batch_export_timeout_ms` | int | `30000` |
| `HERMES_OTEL_LOG_EVENTS` | `log_events` | bool | `false` |
| `HERMES_OTEL_LOG_EVENTS_STREAM_CHUNKS` | `log_events_stream_chunks` | bool | `false` |
| `HERMES_OTEL_LOG_EVENTS_CONTENT` | `log_events_content` | string | `"inherit"` |
| `HERMES_OTEL_EMIT_GENAI_METRICS` | `emit_genai_metrics` | bool | `true` |
| `HERMES_OTEL_METRICS_TEMPORALITY` | `metrics_temporality` | string | *(unset)* |
| `HERMES_OTEL_METRICS_HISTOGRAM` | `metrics_histogram` | string | `"explicit"` |
| `HERMES_OTEL_METRICS_LABEL_LIMIT` | `metrics_label_limit` | int | `100` |
| `HERMES_OTEL_METRIC_NAME_COMPAT` | `metric_name_compat` | string | `"off"` |
| `HERMES_OTEL_LEGACY_METRIC_NAMES` | `legacy_metric_names` | bool | `false` |
| `HERMES_OTEL_METRIC_NAME_COMPAT_SESSION_ID` | `metric_name_compat_session_id` | bool | `false` |
| `HERMES_OTEL_DISABLE_METRICS` | `disable_metrics` | comma-separated strings | `[]` |
| `HERMES_OTEL_DISABLE_SPANS` | `disable_spans` | comma-separated strings | `[]` |
| `HERMES_OTEL_SKILL_SPANS` | `skill_spans` | bool | `true` |
| `HERMES_OTEL_REMOTE_PARENT` | `remote_parent` | bool | `true` |
| `HERMES_OTEL_PROBE_BACKENDS` | `probe_backends` | bool | `true` |
| `HERMES_OTEL_DISCOVERY_PROMPT` | `discovery_prompt` | bool | `false` |
| `HERMES_OTEL_LOCAL_STORE_ENABLED` | `local_store_enabled` | bool | `true` |
| `HERMES_OTEL_LOCAL_STORE_PATH` | `local_store_path` | string | `""` |
| `HERMES_OTEL_LOCAL_STORE_MAX_ROWS` | `local_store_max_rows` | int | `1000` |
| `HERMES_OTEL_LOCAL_STORE_RETENTION_HOURS` | `local_store_retention_hours` | float | `168.0` |
| `HERMES_OTEL_LOCAL_STORE_MODE` | `local_store_mode` | string | *(unset)* |
| `HERMES_OTEL_LOCAL_STORE_LOG_MIN_LEVEL` | `local_store_log_min_level` | string | `"INFO"` |
| `HERMES_OTEL_HOST_METRICS` | `host_metrics` | bool | `false` |
| `HERMES_OTEL_HOST_METRICS_GPU` | `host_metrics_gpu` | string | `"auto"` |
| `HERMES_OTEL_HOST_METRICS_INTERVAL_MS` | `host_metrics_interval_ms` | int | `1000` |
| `HERMES_OTEL_SUPPRESS_MCP_PING_SPANS` | `suppress_mcp_ping_spans` | bool | `true` |
| `HERMES_OTEL_SUPPRESS_MCP_TRAFFIC_SPANS` | `suppress_mcp_traffic_spans` | bool | `false` |

[//]: # (generated:env-overrides:end)

## 加入外部 trace {#join-an-outer-trace}

| 变量 | 作用 |
|---|---|
| `HERMES_OTEL_TRACEPARENT` | 由启动 Hermes 的程序（CI 任务、脚本、另一个智能体）设置的 W3C `traceparent`（`00-<trace id>-<span id>-<flags>`）。该进程的每个轮次根 span 都成为该 span 的子 span，并带有 `hermes.trace.remote_parent=true`。格式错误的值只报告一次并被忽略。`remote_parent: false` 关闭此功能。看板工作进程的交接使用普通的 `TRACEPARENT`，且只在工作进程内部；两者互不影响 |
| `HERMES_OTEL_TRACESTATE` | 与上述父 span 一起携带的 W3C `tracestate` |

## 路径 {#paths}

| 变量 | 作用 |
|---|---|
| `HERMES_OTEL_CONFIG` | 配置文件路径。优先于所有其他位置。见[配置概览](/configuration/overview) |
| `HERMES_HOME` | Hermes 的 home（默认 `~/.hermes`）。配置文件、本地存储和调试日志都在它下面。在服务多个配置档（profile）的网关中，每个配置档使用自己的 home（[配置档](/configuration/profiles)） |
| `HERMES_OTEL_LOCAL_STORE_PATH` | [本地存储](/configuration/local-store)文件的路径（默认 `$HERMES_HOME/hermes_otel_local.db`）。等同于 `local_store.path` |

## 2.0 中改名的变量 {#renamed-in-20}

以下每个变量在其替代项未设置时仍会被读取，并在启动时记录一条指明替代项的警告。两者同时设置时以替代项为准。见[迁移到 2.0](/guides/migrating-to-2#the-local-store)。

| 旧变量 | 改用 |
|---|---|
| `HERMES_OTEL_DASHBOARD_LIVE` | `HERMES_OTEL_LOCAL_STORE_ENABLED` |
| `HERMES_OTEL_DASHBOARD_LIVE_MAX_SPANS` | `HERMES_OTEL_LOCAL_STORE_MAX_ROWS` |
| `HERMES_OTEL_DASHBOARD_LIVE_RETENTION_HOURS` | `HERMES_OTEL_LOCAL_STORE_RETENTION_HOURS` |
| `HERMES_OTEL_LOG_LIVE_MIN_LEVEL` | `HERMES_OTEL_LOCAL_STORE_LOG_MIN_LEVEL` |
| `HERMES_OTEL_LIVE_DB` | `HERMES_OTEL_LOCAL_STORE_PATH` |

## OpenTelemetry SDK {#opentelemetry-sdk}

| 变量 | 作用 |
|---|---|
| `OTEL_EXPORTER_OTLP_HEADERS`、`OTEL_EXPORTER_OTLP_TRACES_HEADERS`、`OTEL_EXPORTER_OTLP_METRICS_HEADERS`、`OTEL_EXPORTER_OTLP_LOGS_HEADERS` | **被忽略。** SDK 会把它们添加到每个导出器，因此给某个工具的令牌会发到每个后端。请把请求头写在文件中：顶层 `headers:` 作用于所有后端，条目的 `headers:` 作用于单个后端 |
| `OTEL_SERVICE_NAME` | 设置 `service.name`。顺序为取第一个已设置的：`OTEL_SERVICE_NAME`、`service_name`、配置档名称（开启 [`service_name_from_profile`](/configuration/profiles#one-service-per-profile) 时）、`hermes-agent`。`resource_attributes: {service.name: …}` 优先于以上所有 |
| `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` | 当条目、其类型和顶层 `metrics_temporality` 都没有设置时使用的指标时间性（`cumulative` / `delta`） |

## 调试 {#debug}

| 变量 | 值 | 作用 |
|---|---|---|
| `HERMES_OTEL_DEBUG` | `true` / `1` / `yes` / `on` | 向 `$HERMES_HOME/plugins/hermes_otel/debug.log` 写入详细日志。其他任何值都保持关闭 |

## 布尔值的可接受取值 {#boolean-accepted-values}

| 真 | 假 |
|---|---|
| `true` / `1` / `yes` / `on` | `false` / `0` / `no` / `off` |

不区分大小写。空值视为未设置。其他任何值都会记录一条警告并被忽略；使用文件中的值或默认值。
