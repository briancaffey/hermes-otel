---
sidebar_position: 2
title: "配置 schema"
description: "完整的 hermes_otel.yaml schema，逐字段说明。"
---

# 配置 schema {#config-schema}

插件配置文件的每个键。插件读取它找到的第一个文件：`HERMES_OTEL_CONFIG` 中的路径，然后 `~/.hermes/hermes_otel.yaml`，然后旧版的 `~/.hermes/plugins/hermes_otel/config.yaml`（重新安装会替换插件目录并删除它）。按主题的介绍见 [`hermes_otel.yaml`](/configuration/yaml)。

字段表由 `scripts/gen_config_docs.py` 从 `HermesOtelConfig` 生成。

数值字段的 **Bounds**（取值范围）在加载时检查。超出范围的值会记录一条指明该字段的警告，并使用默认值。大于其队列大小的导出批大小会被降为队列大小。

## 顶层 {#top-level}

[//]: # (generated:config-fields:start)

| Field | Type | Default | Description |
|---|---|---|---|
| `enabled` | bool | `true` | Master switch; `false` registers no hooks and exports nothing |
| `mode` | string | `"read_write"` | `read_write` · `write_only` · `read_only` · `off`: the default mode of every destination (the local store and each backend). `read_only` everywhere exports nothing and registers no hooks; the readers still read. A bare `false` / `off` is `off`, `true` / `on` is `read_write`. See [Read and write modes](/configuration/read-write-modes) |
| `relay_config` | string | `""` | Add NeMo Relay's own OTLP exporters as `read_only` backends: `true` finds Relay's plugins file (`HERMES_NEMO_RELAY_PLUGINS_TOML`, then the user file), or give its path. See [Relay and hermes-otel side by side](/guides/nemo-relay#configuring-backends-relay-and-hermes-otel-side-by-side) |
| `sample_rate` | float \| null | `null` | Parent-based trace-ID ratio 0.0–1.0; `null` = AlwaysOn (no sampling). Bounds: 0.0–1.0 |
| `root_span_ttl_ms` | int | `600000` | Orphan-sweep TTL: a turn root with no end hook and no span started or ended for this long is closed. Bounds: ≥ 1 |
| `trace_scope` | string | `"turn"` | `turn` (default): each turn is its own trace under its own `invoke_agent hermes.session` span. `session`: the session span stays open across the session's turns, so every turn of a session is one trace; it ends on finalize or reset, at process exit, or after `session_idle_timeout_ms` without a turn; see [Span hierarchy](/architecture/span-hierarchy#trace-scope) |
| `session_idle_timeout_ms` | int | `1800000` | With `trace_scope: session`: a session span with no turn open for this long is ended (`hermes.session.end_reason=idle_timeout`); the next turn of the session opens a new one. Bounds: ≥ 1 |
| `subagent_span_ttl_ms` | int | `86400000` | Delegation-span TTL: a sub-agent's session span whose `subagent_stop` never arrives is closed once its child session has been silent this long (it outlives the parent's turn by design). Bounds: ≥ 1 |
| `flush_interval_ms` | int | `60000` | Metrics export cadence (PeriodicExportingMetricReader). Bounds: ≥ 1 |
| `preview_max_chars` | int | `1200` | Cap on preview strings (tool args/results, user message, assistant response). Bounds: ≥ 1 |
| `capture_previews` | bool | `true` | Deprecated spelling of `content_capture: off` (when `false`); kept consistent with `content_capture` |
| `tool_input_preview_max_chars` | int \| null | `null` | Per-category cap for tool args previews; `null` = `preview_max_chars`. Bounds: ≥ 1 |
| `tool_output_preview_max_chars` | int \| null | `null` | Per-category cap for tool result previews; `null` = `preview_max_chars`. Bounds: ≥ 1 |
| `llm_input_preview_max_chars` | int \| null | `null` | Per-category cap for LLM input previews; `null` = `preview_max_chars`. Bounds: ≥ 1 |
| `llm_output_preview_max_chars` | int \| null | `null` | Per-category cap for LLM output previews; `null` = `preview_max_chars`. Bounds: ≥ 1 |
| `headers` | map | *(unset)* | Extra HTTP headers on every OTLP request; per-backend `headers:` are merged onto these |
| `global_tags` | map | *(unset)* | Deprecated: merged into `resource_attributes` at load (which wins on a key conflict) |
| `resource_attributes` | map | *(unset)* | Merged into the Resource on top of the defaults `service.name=hermes-agent`, `service.instance.id` (per-process UUID), `service.version`, `process.pid`, `hermes.profile` |
| `common_attributes` | map | *(unset)* | Stamped on every span, log record and metric point (not the Resource), for backends that do not index resource attributes per signal; scalar values, keys of at most 64 chars outside `hermes.` / `gen_ai.` / `service.`. A plugin attribute of the same name wins; changing a value starts new metric series |
| `project_name` | string \| null | *(unset)* | `openinference.project.name` on the Resource (Phoenix project); overrides `OTEL_PROJECT_NAME` |
| `service_name` | string \| null | *(unset)* | `service.name` on traces, metrics and logs; `null` = `hermes-agent` (or the profile name with `service_name_from_profile`). `OTEL_SERVICE_NAME` wins over it, `resource_attributes.service.name` over both |
| `service_name_from_profile` | bool | `false` | A named profile exports as `service.name=<profile>` with `service.namespace=hermes-agent`; the default profile stays `hermes-agent`. `resource_attributes.service.name` still wins |
| `span_batch_max_queue_size` | int | `2048` | Max buffered spans per backend before drops. Bounds: ≥ 1 |
| `span_batch_schedule_delay_ms` | int | `1000` | BatchSpanProcessor worker wake-up cadence. Bounds: ≥ 1 |
| `span_batch_max_export_batch_size` | int \| null | `null` | Max spans per OTLP POST; `null` = 512, or 64 when `content_capture` is `full`. Bounds: ≥ 1 |
| `span_batch_export_timeout_ms` | int | `30000` | Per-export HTTP timeout. Bounds: ≥ 1 |
| `force_flush_on_session_end` | bool | `true` | Flush every backend's span queue at the end of each turn, from a background thread (500 ms per backend, coalesced) |
| `force_flush_wait_ms` | int | `1500` | How long the turn waits for that background flush (spans, then metrics and logs on a second thread) before returning to Hermes; a one-shot run exits right after, so this bounds what it exports; `0` = do not wait. Bounds: ≥ 0 |
| `capture_conversation_history` | bool | `false` | Attach the full message JSON to the `hermes.turn` span |
| `conversation_history_max_chars` | int | `20000` | JSON cap when conversation capture is on. Bounds: ≥ 1 |
| `content_capture` | string | `"full"` | `full` (default): complete prompt and response on every `chat` span · `preview`: clipped previews only · `off`: no content, metadata only; see [Conversation capture](/configuration/conversation-capture) |
| `content_conventions` | string | `"both"` | `both` (default) · `genai` · `openinference` — which convention carries the complete prompt and response on `chat` spans in `full` mode: `gen_ai.input.messages` / `gen_ai.output.messages`, `input.value` / `output.value`, or one copy of each; see [Conversation capture](/configuration/conversation-capture#one-convention) |
| `tool_definitions` | string | `"names"` | `names` (default) · `full` · `off` — `gen_ai.tool.definitions` on `chat` spans in `full` mode: the offered tools' type and name (what NeMo Relay sends), the same plus each tool's description and parameter schema (several KB per call), or nothing; see [Conversation capture](/configuration/conversation-capture#tool-definitions) |
| `capture_full_prompts` | bool | `true` | Deprecated: derived from `content_capture`; `false` keeps prompts as previews in `full` mode |
| `capture_full_responses` | bool | `true` | Deprecated: derived from `content_capture`; `false` keeps responses as previews in `full` mode |
| `capture_sender_id` | bool | `false` | Gateway sessions add `hermes.sender.id` and `user.id` (`platform:sender`) |
| `capture_tool_command` | bool | `true` | `false` leaves the shell command out: `hermes.tool.command` on tool spans and events, `hermes.turn.tool_commands` on the turn root; see [Privacy mode](/configuration/privacy#tool-commands-targets-and-error-text) |
| `capture_tool_target` | bool | `true` | `false` leaves the file path or URL out: `hermes.tool.target` on tool spans and events, `hermes.turn.tool_targets` on the turn root |
| `capture_error_message` | bool | `true` | `false` leaves error text out: `error.message`, `exception.message` / `exception.stacktrace`, the span status description and the text in the `hermes.api.error` event body; `error.type` and the status code stay |
| `capture_logs` | bool | `false` | Attach an OTel LoggingHandler to Python logging; see [OTel logs](/configuration/logs) |
| `log_level` | string | `"INFO"` | Handler level: `DEBUG` / `INFO` / `WARNING` / `ERROR` / `CRITICAL` |
| `log_attach_logger` | string \| null | *(unset)* | Logger to attach to; `null` = root, `hermes_otel` = the plugin only |
| `log_exclude_loggers` | list of strings (env: comma-separated) | `[opentelemetry, urllib3, httpx, httpcore, requests, openai, asyncio, hpack, grpc, websockets, charset_normalizer, markdown_it]` | Logger-name prefixes never forwarded (loop guard + Hermes' noisy third-party loggers); `logs.exclude_loggers` |
| `log_logger_levels` | map | *(unset)* | Per-logger minimum level, e.g. `{gateway.config: WARNING}`; `logs.logger_levels` |
| `log_only_in_turn` | bool | `false` | Drop records the plugin cannot attribute to a session; `logs.only_in_turn` |
| `log_max_attribute_length` | int | `4096` | Longest exported string attribute on a log record (characters); `logs.max_attribute_length`. Bounds: ≥ 1 |
| `log_batch_schedule_delay_ms` | int | `1000` | Log batch processor: export every N ms; `logs.batch.schedule_delay_ms`. Bounds: ≥ 1 |
| `log_batch_max_queue_size` | int | `2048` | Log batch processor: queued records before drops; `logs.batch.max_queue_size`. Bounds: ≥ 1 |
| `log_batch_max_export_batch_size` | int | `512` | Log batch processor: records per export request; `logs.batch.max_export_batch_size`. Bounds: ≥ 1 |
| `log_batch_export_timeout_ms` | int | `30000` | Log batch processor: per-export timeout; `logs.batch.export_timeout_ms`. Bounds: ≥ 1 |
| `log_events` | bool | `false` | Emit structured `hermes.*` / GenAI events (log records with an event name) from the hooks; `logs.events.enabled`, or `logs.events: true` |
| `log_events_stream_chunks` | bool | `false` | Also emit one `llm.chunk` event per streamed chunk Hermes reports (`on_stream_delta`); high volume, off by default; needs `logs.events`; `logs.events.stream_chunks` |
| `log_events_content` | string | `"inherit"` | Content on events: `inherit` (follow `content_capture`) / `full` / `preview` / `off`; `logs.events.content` |
| `emit_genai_metrics` | bool | `true` | Also emit the OTel GenAI spec metrics (`gen_ai.client.*`, `gen_ai.agent.*`) |
| `metrics_temporality` | string \| null | *(unset)* | Metric temporality for OTLP export: `cumulative` (Prometheus family) or `delta` (Datadog, New Relic, Logfire); unset = SDK default; a backend entry's own value wins |
| `metrics_histogram` | string | `"explicit"` | Histogram aggregation: `explicit` (spec bucket boundaries) or `exponential` (base-2, for backends that accept it) |
| `metrics_label_limit` | int | `100` | Distinct values a metric label such as `model` may take per process before the rest fold into `other` (0 = no cap). Bounds: ≥ 0 |
| `metric_name_compat` | string | `"off"` | `off` · `claude_code` · `both` — export session count, token usage, cost and active time under Claude Code's metric names, units and labels (`claude_code.*`) instead of (`claude_code`) or beside (`both`) the `hermes.*` twins, so dashboards built for Claude Code read Hermes; see [Claude Code dashboards](/guides/claude-code-dashboards) |
| `legacy_metric_names` | bool | `false` | Also export the three duration histograms 2.0 replaced, under their 1.x names, units (`ms`) and labels: `hermes.tool.duration`, `hermes.subagent.duration`, `hermes.approval.duration`. For dashboards and alerts built on 1.x while they are moved to the new names; see [Migrating to 2.0](/guides/migrating-to-2#removed-metrics) |
| `metric_name_compat_session_id` | bool | `false` | Also put `session.id` on the `claude_code.*` instruments, as Claude Code does by default (per-session panels need it; one series per session) |
| `disable_metrics` | list of strings (env: comma-separated) | `[]` | Instruments never created, recorded or exported: hook keys (`model_usage`), dotted (`model.usage`) or OTLP names (`hermes.model.usage`), or `all`; an unknown name warns at load. See [Disabling metrics and span families](/configuration/yaml#disable) |
| `disable_spans` | list of strings (env: comma-separated) | `[]` | Span families never recorded (`tool`, `api`, `llm`, `approval`, `skill`, `subagent`, `kanban`, `auxiliary`, `human_input`); a child of a disabled span parents to the nearest recording ancestor. `all` is refused (use a backend's `traces: false`) |
| `skill_spans` | bool | `true` | Open a `hermes.skill <name>` span on each successful skill load, closed at turn end |
| `remote_parent` | bool | `true` | Parent the turn root under the span named by `HERMES_OTEL_TRACEPARENT` (+ `HERMES_OTEL_TRACESTATE`) when an outer process exported them; `false` ignores the variables. The kanban worker hand-off (`TRACEPARENT`) is separate |
| `probe_backends` | bool | `true` | At init, probe each backend endpoint on a background thread and log reachable, unreachable or misconfigured per backend: an http(s) endpoint gets one empty unauthenticated POST to its OTLP path (404/405 = wrong path), a gRPC target one TCP connect; once, never periodic, exports never wait for it |
| `discovery_prompt` | bool | `false` | Register a system-prompt section advertising `hermes_otel:observability` (changes what the model sees every turn; opt-in) |
| `local_store_enabled` | bool | `true` | Keep recent spans, metrics and logs in a SQLite file on this machine for Hermes Desktop, the web dashboard and `otel.py`; `false` opens and writes no file. `local_store.enabled`, or `local_store: false`; see [Local store](/configuration/local-store) |
| `local_store_path` | string | `""` | The local store file; empty = `$HERMES_HOME/hermes_otel_local.db`; `local_store.path` |
| `local_store_max_rows` | int | `1000` | Rows kept per signal (spans, metrics, logs) in the local store; `local_store.max_rows`. Bounds: ≥ 1 |
| `local_store_retention_hours` | float | `168.0` | Rows older than this are dropped from the local store (`0` = only the row cap applies); `local_store.retention_hours`. Bounds: ≥ 0.0 |
| `local_store_mode` | string \| null | *(unset)* | `read_write` · `write_only` · `read_only` · `off`: whether the plugin writes the file and whether the readers open it; unset, `true` or `inherit` = the top-level `mode`, `false` = `off`; `local_store.mode`. See [Read and write modes](/configuration/read-write-modes) |
| `local_store_log_min_level` | string | `"INFO"` | Floor for log records kept in the local store (`INFO` default; the OTLP path keeps `logs.level`); `local_store.log_min_level` |
| `host_metrics` | bool | `false` | Sample CPU/GPU and emit `process.*` / `system.*` / `hw.*` metrics; see [Host & GPU metrics](/configuration/host-metrics) |
| `host_metrics_gpu` | string | `"auto"` | `auto` · `amd` · `nvidia` · `off` — which GPU SDK to probe |
| `host_metrics_interval_ms` | int | `1000` | Host sampling cadence (floor 50 ms). Bounds: ≥ 1 |
| `suppress_mcp_ping_spans` | bool | `true` | Drop successful MCP keepalive `ping` spans before export |
| `suppress_mcp_traffic_spans` | bool | `false` | Drop every MCP connection span sent outside a turn (ping, handshake, tool listing), failed ones included |
| `backends` | list | *(unset)* | Multi-backend fan-out list; see the `backends[]` section |

[//]: # (generated:config-fields:end)

条目会被检查两次。加载文件时，不是映射、缺少 `type` 或含有加载器拒绝的值（例如非布尔值的 `insecure`）的条目会被丢弃并记录警告；如果所有条目都因此被丢弃，该列表视为未设置，运行环境变量后端检测。加载成功但在启动时无法构建的条目（例如缺少端点或凭据）会被跳过并记录警告；如果所有条目都以这种方式被跳过，则不运行环境变量检测，插件只写入本地存储（除非本地存储已关闭）。

## `backends[]` 条目 {#backends-entries}

共享字段（除非注明，都是可选的）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `type` | string | **必填。** 取值之一：`phoenix`、`langfuse`、`signoz`、`jaeger`、`zipkin`、`greptime`、`clickstack`、`victoria`、`aspire`、`gigapipe`、`agenta`、`tempo`、`otlp`、`lgtm`、`uptrace`、`openobserve`、`parseable`、`honeycomb`、`weave`、`langsmith`、`elastic`、`openlit`、`mlflow`、`opik`、`laminar`、`langwatch`、`latitude`（见[后端](/backends/overview)）。别名：`hyperdx`（clickstack）、`victoriatraces`（victoria）、`qryn`（gigapipe）、`openobserver`（openobserve） |
| `name` | string | 日志中显示的友好名称（默认：`type`） |
| `endpoint` | string | 完整的 HTTP trace URL，或 gRPC 的 `host:port` / `https://host:port` origin（不带信号路径）。**必填**，可在此处或该类型的 `OTEL_<TYPE>_ENDPOINT` 变量中设置；有默认值的类型除外：`langfuse` 和 `weave`（由 `base_url` 构建）、`honeycomb`、`agenta` 和 `langsmith`（由 `region` 构建），以及 `opik`、`laminar`、`langwatch` 和 `latitude`（它们的云主机） |
| `metrics_endpoint`、`logs_endpoint` | string | 该信号的完整 URL（gRPC：target），按原样使用，代替从 `endpoint` 推导出的 URL；`victoria` 把它们作为其存储的 origin 读取（见下文） |
| `protocol` | string | `http/protobuf`（默认），通用的 `type: otlp` 条目可用 `grpc`。作用于 trace、指标和日志；`headers_helper` 需要 `http/protobuf` |
| `insecure` | bool | 仅 gRPC：`true` 选择明文，`false` 强制 TLS。未设置时：先看 SDK 的 INSECURE 环境变量，再看端点的 scheme（`http` 为明文；HTTPS / 不带 scheme 的 target 为 TLS）。HTTPS 不能与 `true` 一起使用 |
| `certificate_file` | string | 用于验证服务器的 PEM CA 证书包；未设置时使用 SDK 的 CERTIFICATE 环境变量或系统信任库 |
| `client_certificate_file` | string | 用于 mTLS 的 PEM 客户端证书链；gRPC 还需要 `client_key_file` |
| `client_key_file` | string | 用于 mTLS 的 PEM 客户端私钥；需要 `client_certificate_file` |
| `ui_url` | string | 后端的 Web UI，用于 Settings 视图中的链接。未设置时，链接由类型决定：`endpoint` 的 origin，Jaeger 和 SigNoz 用 `query_port`，Honeycomb、Weave 和 LangSmith 用 SaaS UI，`otlp` 和 `elastic` 没有链接 |
| `traces` | bool 或模式 | `true` 保持条目的模式；`false`（或不加引号的 `off`）即 `off`，既不导出也不读取；或一个模式（仪表盘/仅查询条目用 `read_only`）。`trace` 作为别名也被接受。 |
| `metrics` | bool | 覆盖该后端的指标导出默认值 |
| `metrics_temporality` | string | 该后端指标读取器的 `cumulative` 或 `delta`；覆盖顶层默认值和类型预设（`signoz`、`uptrace`、`elastic` → `delta`） |
| `root_usage` | bool | 把轮次的 token 汇总值（会话 span 和 `hermes.turn` 上的 `gen_ai.usage.*` / `llm.token_count.*`）发送到该后端。`opik` 和 `langwatch` 预设为 `false`，因为它们对所有 span 的用量求和，会把轮次计两次；其他为 `true`。只改变该条目的导出；`chat` span 和 `hermes.cost.*` 保留 |
| `logs` | bool 或映射 | 覆盖日志导出默认值。对 `signoz`、`greptime`、`clickstack`、`victoria`（需 `logs_endpoint`）、`aspire`、`gigapipe`、`uptrace`、`openobserve`、`parseable`、`honeycomb`、`elastic`、`openlit`、`laminar`、`langwatch`、`lgtm` 和 `otlp` 默认开启；其余默认关闭。映射（`level`、`exclude_loggers`、`logger_levels`、`only_in_turn`、`events`）会开启日志并带有按后端的覆盖 |
| `headers` | map | 按后端的 HTTP 请求头 / gRPC metadata（合并到顶层 `headers` 之上；gRPC 名称转为小写） |
| `headers_helper` | string | 一个命令（argv 字符串，不经过 shell），其 stdout（一个 JSON 对象或 `Name=value` 行）生成的请求头，在该条目的每种信号上合并覆盖 `headers` 和类型自己的认证请求头；遇到 401/403 时重新运行一次并重试该批一次（[短期凭据](/configuration/short-lived-credentials)） |
| `headers_helper_timeout_ms` | int | 一次 helper 运行可用的时间；默认 `5000` |

TLS 路径支持 `~` 和 `${VAR_NAME}`。显式路径覆盖按信号的 SDK 环境变量，然后是全局变量。无效文件，或在明文端点上配置的 TLS 凭据，会被拒绝。示例、环境变量和证书轮换见 [gRPC 和 TLS](/backends/otlp#grpc-and-tls)。

### 按类型的字段 {#type-specific-fields}

标为"Dashboard read path"（仪表盘读取路径）的键只由 Hermes Desktop、Web 仪表盘和查询工具读取，导出器从不读取。

**导出的服务名。** 读取路径的 `service_name` 没有值时，默认为插件导出时使用的服务：`resource_attributes.service.name`，否则 `OTEL_SERVICE_NAME`，否则顶层 `service_name`，否则 `hermes-agent`（开启 `service_name_from_profile` 时为配置档名称）。

#### `phoenix` {#phoenix}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** 例如 `http://localhost:6006/v1/traces`。仅 trace（Phoenix 拒绝 `/v1/metrics`） |

#### `langfuse` {#langfuse}

| 字段 | 类型 | 说明 |
|---|---|---|
| `public_key` | string | Langfuse 公钥（内联；不推荐） |
| `public_key_env` | string | 存放公钥的环境变量名 |
| `secret_key` | string | Langfuse 私钥（内联；不推荐） |
| `secret_key_env` | string | 存放私钥的环境变量名 |
| `base_url` | string | Langfuse 基础 URL；插件追加 `/api/public/otel/v1/traces`。默认：`LANGFUSE_BASE_URL`，否则 `https://cloud.langfuse.com` |
| `query_api` | string | Dashboard read path：`v3`（trace 端点）、`v4`（`events_only`：v2 observations + v2 metrics）或 `auto`（默认：每个查询 URL 探测一次） |
| `endpoint` | string | 覆盖值；跳过基于 `base_url` 的构建 |

两个密钥都必填（只有一个的条目会被跳过并记录警告）。插件用它们构建 Basic Auth 请求头。

#### `signoz` {#signoz}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | OTLP 端点（自托管：`http://localhost:4328/v1/traces`；云：`https://ingest.<region>.signoz.cloud:443/v1/traces`） |
| `ingestion_key` | string | SigNoz Cloud 接收密钥（内联；不推荐） |
| `ingestion_key_env` | string | 存放接收密钥的环境变量名 |
| `query_port` | int | Dashboard read path：SigNoz UI/API 端口（默认 `3301`；在 HTTPS ingress 之后为 `443`） |
| `api_key` / `api_key_env` | string | Dashboard read path：SigNoz API 密钥，以 `SIGNOZ-API-KEY` 发送（当前版本的 SigNoz 从服务账号签发）。接收数据从不需要它 |

设置了接收密钥时，插件添加 `signoz-ingestion-key` 请求头。

#### `jaeger` {#jaeger}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** 例如 `http://localhost:4318/v1/traces`。仅 trace（指标/日志关闭） |
| `query_port` | int | Dashboard read path：Jaeger UI/查询端口。默认：`endpoint` 自己的端口，否则 `16686`，因此 OTLP 端点在 `4318` 时请把它设为 `16686` |
| `query_api` | string | Dashboard read path：`v1`（经典的 `/api/traces`）、`v3`（Jaeger v2 的 `/api/v3`）或 `auto`（默认：每个查询 URL 探测一次） |
| `service_name` | string | Dashboard read path：每次搜索指定的服务（默认：导出的服务名） |

#### `zipkin` {#zipkin}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** Zipkin 的 origin，例如 `http://localhost:9411`（会添加 `/v1/traces` 后缀；`/v1/metrics` 或 `/v1/logs` 会被改写）。也可通过 `OTEL_ZIPKIN_ENDPOINT` 设置。仅 trace（指标/日志关闭）。需要 `zipkin-otel` 镜像：原版 Zipkin 没有 OTLP 端点 |
| `query_port` | int | Dashboard read path：提供 API v2 和 UI 的端口（默认：端点的端口，否则 `9411`） |
| `service_name` | string | Dashboard read path：每次搜索指定的服务（默认：导出的服务名） |
| `api_key` / `api_key_env` | string | Dashboard read path：Zipkin 前面的认证代理所用的 bearer token；上游 Zipkin 本身没有 |

见 [Zipkin](/backends/zipkin)。

#### `greptime` {#greptime}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** GreptimeDB 的 HTTP origin，例如 `http://localhost:4398`（自带的栈）或 `http://<host>:4000`；`/v1/otlp` 前缀或任意 `/v1/otlp/v1/<signal>` URL 也可以。也可通过 `OTEL_GREPTIME_ENDPOINT` 设置。trace 带有 `X-Greptime-Pipeline-Name: greptime_trace_v1`；指标和日志不带 |
| `db` / `db_env` | string | 可选数据库（每种信号上的 `X-Greptime-DB-Name`；后备 `OTEL_GREPTIME_DB`；服务器默认 `public`） |
| `user` / `user_env`、`password` / `password_env` | string | 为配置了 user provider 的服务器提供的可选 Basic 认证（后备 `OTEL_GREPTIME_USER` / `OTEL_GREPTIME_PASSWORD`）；任一缺失时省略 |
| `metrics` / `logs` / `traces` | bool | 按信号开关；三者默认都**开启** |
| `query_port` | int | Dashboard read path：HTTP 端口（默认：端点的端口，否则 `4000`） |
| `query_path` | string | Dashboard read path：Jaeger 兼容 API 的路径（默认 `/v1/jaeger`） |
| `search_fetch` | int | Dashboard read path：每次搜索请求的 trace 数，之后在这里截取一页（默认 `500`；GreptimeDB 的 `limit` 保留的是任意的 trace，而不是最新的） |
| `logs_table` | string | Dashboard read path：OTLP 日志表（默认 `opentelemetry_logs`） |
| `metrics_match` | string | Dashboard read path：收窄指标列表的 PromQL 序列选择器（默认：插件的命名空间） |
| `service_name` | string | Dashboard read path：每次 trace 搜索指定的服务（默认：导出的服务名） |

见 [GreptimeDB](/backends/greptime)。

#### `clickstack` {#clickstack}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** ClickStack Collector 的 OTLP/HTTP 基础地址，例如 `http://localhost:4408`（自带的栈）或 `http://<host>:4318`。也可通过 `OTEL_CLICKSTACK_ENDPOINT` 设置。基础 URL 会加上 `/v1/traces`；另外两种信号由此推导 |
| `api_key` / `api_key_env` | string | **必填。** 团队的接收 API 密钥，以裸的 `authorization: <key>` 请求头发送（后备 `OTEL_CLICKSTACK_API_KEY`、`HYPERDX_API_KEY`）；缺少密钥时跳过该条目 |
| `metrics` / `logs` / `traces` | bool | 按信号开关；三者默认都**开启** |
| `query_port` | int | Dashboard read path：ClickHouse HTTP 端口（默认 `8123`；自带的栈上为 `8124`） |
| `user` / `user_env`、`password` / `password_env` | string | Dashboard read path：ClickHouse 凭据（all-in-one 镜像上为 `api` / `api`；其 `default` 用户只在容器内部响应） |
| `database` | string | Dashboard read path：ClickHouse 数据库（默认 `default`） |
| `traces_table`、`logs_table` | string | Dashboard read path：表名（默认 `otel_traces`、`otel_logs`） |
| `metrics_match` | string | Dashboard read path：作用于指标名称的正则表达式（默认：插件的命名空间） |
| `ui_url` | string | Dashboard read path：用于"在其中打开"搜索链接的 HyperDX UI origin |
| `service_name` | string | Dashboard read path：每次 trace 搜索指定的服务（默认：导出的服务名） |

见 [ClickStack](/backends/clickstack)。

#### `victoria` {#victoria}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** VictoriaTraces 的 origin 或接收 URL（`http://localhost:10428` → `/insert/opentelemetry/v1/traces`）。也可通过 `OTEL_VICTORIA_ENDPOINT` 设置 |
| `metrics_endpoint` | string | VictoriaMetrics 的 origin 或接收 URL（`http://localhost:8428` → `/opentelemetry/v1/metrics`）；没有它时指标关闭。也可通过 `OTEL_VICTORIA_METRICS_ENDPOINT` 设置 |
| `logs_endpoint` | string | VictoriaLogs 的 origin 或接收 URL（`http://localhost:9428` → `/insert/opentelemetry/v1/logs`）；没有它时日志关闭。也可通过 `OTEL_VICTORIA_LOGS_ENDPOINT` 设置 |
| `user` / `user_env`、`password` / `password_env` | string | 发送到全部三个存储的可选 Basic 认证（后备 `OTEL_VICTORIA_USER` / `OTEL_VICTORIA_PASSWORD`） |
| `headers` | map | 每种信号上的额外请求头；`VL-Stream-Fields` 条目会替代该类型在日志上发送的默认 `service.name` |
| `metrics` / `logs` / `traces` | bool | 按信号开关；显式的 `metrics: true` / `logs: true` 需要指定对应的存储，否则该条目会被跳过并给出提示 |
| `prometheus_url`、`logs_url` | string | Dashboard read path：VictoriaMetrics 和 VictoriaLogs 的 origin（默认：`metrics_endpoint` / `logs_endpoint`） |
| `query_port`、`query_path`、`search_fetch` | int / string / int | Dashboard read path：VictoriaTraces 的端口（默认为端点的端口，否则 `10428`）、Jaeger 兼容 API 前缀（默认 `/select/jaeger`），以及每次搜索在截取一页之前获取的 trace 数（默认 `500`） |
| `metrics_match`、`service_name` | string | Dashboard read path：指标列表的 PromQL 序列选择器；每次 trace 搜索指定的服务 |

见 [VictoriaMetrics 系列](/backends/victoria)。

#### `aspire` {#aspire}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** Aspire Dashboard 的 OTLP/HTTP 基础地址，例如 `http://localhost:4418`（自带的栈）或 `http://<host>:18890`。也可通过 `OTEL_ASPIRE_ENDPOINT` 设置。基础 URL 会加上 `/v1/traces`；另外两种信号由此推导 |
| `api_key` / `api_key_env` | string | 可选的 OTLP API 密钥 → `x-otlp-api-key`（后备 `OTEL_ASPIRE_API_KEY`）；仅在 `DASHBOARD__OTLP__AUTHMODE=ApiKey` 时使用。仪表盘适配器以 `x-api-key` 发送相同的值 |
| `metrics` / `logs` / `traces` | bool | 按信号开关；三者默认都**开启** |
| `query_port` | int | Dashboard read path：提供 `/api/telemetry/*` 的 UI 端口（默认 `18888`） |
| `ui_url` | string | Dashboard read path：用于 `/traces/detail/{traceId}` 链接的 UI origin（默认：查询 URL） |
| `search_fetch`、`logs_fetch` | int | Dashboard read path：每次查询获取的 trace 和日志记录数，之后在客户端应用时间窗口和过滤条件（默认 `500`、`5000`） |
| `service_name` | string | Dashboard read path：向 API 请求其 Aspire 资源（每个 Hermes 进程一个，通过 `/api/telemetry/resources` 解析）的服务（默认：导出的服务名） |

见 [Aspire Dashboard](/backends/aspire)。

#### `gigapipe` {#gigapipe}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** Gigapipe 的 origin，例如 `http://localhost:3110`（自带的栈）或 `http://<host>:3100`；基础 URL 会加上 `/v1/traces`，另外两种信号由此推导。也可通过 `OTEL_GIGAPIPE_ENDPOINT` 设置 |
| `user` / `user_env`、`password` / `password_env` | string | 可选的 Basic 认证（后备 `OTEL_GIGAPIPE_USER` / `OTEL_GIGAPIPE_PASSWORD`）；任一缺失时省略 |
| `metrics` / `logs` / `traces` | bool | 按信号开关；三者默认都**开启** |
| `query_port`、`prometheus_url`、`loki_url` | int / string | Dashboard read path：全部默认为端点的 origin（一个端口同时提供 Tempo、Prometheus 和 Loki API）；`loki_url: off` 关闭 Logs 标签页 |
| `search_fetch`、`metrics_match`、`loki_selector`、`ui_url` | 同 `lgtm` | Dashboard read path |

见 [Gigapipe](/backends/gigapipe)。

#### `agenta` {#agenta}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | 自托管栈的 Agenta origin，例如 `http://localhost:3060`（origin、`/api`、`/api/otlp` 或完整的 `/api/otlp/v1/traces` URL）。也可通过 `OTEL_AGENTA_ENDPOINT` / `AGENTA_HOST` 设置。未设置时：使用 `region` 对应的 Agenta Cloud |
| `region` | string | `us`（默认）或 `eu`：`endpoint` 未设置时的云主机 |
| `api_key` / `api_key_env` | string | **必填。** 项目 API 密钥 → `Authorization: ApiKey <key>`（后备 `OTEL_AGENTA_API_KEY`、`AGENTA_API_KEY`）；缺少密钥时跳过该条目。仪表盘适配器使用同一密钥读取 |
| `metrics` / `logs` / `traces` | bool | 按信号开关；指标和日志默认**关闭**（Agenta 只挂载了 traces 路由） |
| `ui_url` | string | Dashboard read path：项目的可观测性页面，用于"在其中打开"链接（适配器无法推导出 workspace 和项目 id） |
| `service_name` | string | Dashboard read path：卡片上和详情的 resource 中显示的服务（Agenta 不存储资源属性） |

见 [Agenta](/backends/agenta)。

#### `tempo` {#tempo}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** 仅 trace（指标/日志关闭）；all-in-one 的 Grafana 容器请使用 `type: lgtm` |
| `query_port` | int | Dashboard read path：Tempo 查询 API 端口（默认 `3200`） |
| `prometheus_url` / `loki_url` | string | 可选。指定它们后，Tempo 条目就有与 `lgtm` 相同的仪表盘指标/日志 |
| `search_fetch` | int | Dashboard read path：每页搜索向 Tempo 请求的 trace 数，之后保留最新的 `limit` 个（默认 `500`；Tempo 自己的 `limit` 不是按从新到旧）。`lgtm` 条目也有此字段 |

#### `otlp` {#otlp}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** OTLP trace 端点 |
| `metrics` | bool | 默认：`true`；对只接收 trace 的 Collector 设为 false |
| `logs` | bool | 默认：`true`；如果 Collector 不接受 `/v1/logs`，设为 false |

认证请使用 `headers:`（支持 `${VAR}` 插值）。

#### `lgtm` {#lgtm}

`otlp` 的别名，带有专用的显示名称，并默认开启所有信号。见 [Grafana LGTM](/backends/lgtm)。

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** OTLP trace 端点；对于自带的 `docker-compose/lgtm/docker-compose.yaml` 为 `http://localhost:4318/v1/traces` |
| `metrics` | bool | 默认：`true` |
| `logs` | bool | 默认：`true` |
| `query_port` | int | Dashboard read path：Tempo 查询 API 端口（默认 `3200`） |
| `prometheus_url` | string | 仪表盘指标。默认：Tempo 主机上的 `9090` 端口（otel-lgtm 的布局）；`off` 关闭 |
| `loki_url` | string | 仪表盘日志。默认：Tempo 主机上的 `3100` 端口；`off` 关闭（例如不支持 OTLP 的 Loki） |
| `metrics_match` | string | 可选的仪器列表 Prometheus 序列选择器，例如在共享的 Prometheus 上用 `{__name__=~"hermes_.*"}` |
| `loki_selector` | string | 可选的 LogQL 流选择器，日志过滤条件作用于其上（默认 `{service_name=~".+"}`） |

指向 `grafana/otel-lgtm` 容器时请使用 `type: lgtm`（而不是 `type: tempo`）：`tempo` 只发送 trace，会关闭日志/指标的分发。

#### `uptrace` {#uptrace}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** OTLP trace 端点（自托管：`http://localhost:14318/v1/traces`）。也可通过 `OTEL_UPTRACE_ENDPOINT` 设置 |
| `dsn` | string | Uptrace DSN，每次导出时以 `uptrace-dsn` 请求头发送（内联；不推荐） |
| `dsn_env` | string | 存放 DSN 的环境变量名（后备 `OTEL_UPTRACE_DSN` / `UPTRACE_DSN`） |
| `query_port` | int | Dashboard read path：Uptrace UI/API 端口（默认 `14318`；在 HTTPS ingress 之后为 `443`） |
| `user_token` / `user_token_env` | string | Dashboard read path：Uptrace **用户**令牌（Settings → API tokens）；后备 `UPTRACE_USER_TOKEN`。DSN 的项目令牌只能用于接收数据 |
| `project_id` | int | Dashboard read path：要查询的 Uptrace 项目（默认 `1`） |

三种信号默认都开启。见 [Uptrace](/backends/uptrace)。

#### `openobserve` {#openobserve}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** `http://<host>:5080/api/<org>/v1/traces`，或裸 origin `http://<host>:5080`，插件用 `org` 补全它。也可通过 `OTEL_OPENOBSERVE_ENDPOINT` 设置 |
| `user` / `user_env` | string | Basic 认证用户（后备 `OTEL_OPENOBSERVE_USER` / `OPENOBSERVE_USER`） |
| `password` / `password_env` | string | Basic 认证密码（后备 `OTEL_OPENOBSERVE_PASSWORD` / `OPENOBSERVE_PASSWORD`） |
| `stream_name` | string | 可选的流名称（`OTEL_OPENOBSERVE_STREAM`） |
| `org` | string | 用于补全裸 origin `endpoint` 的组织（`OTEL_OPENOBSERVE_ORG`，默认 `default`）；`endpoint` 带路径时忽略。仪表盘也读取它 |

三种信号默认都开启。见 [OpenObserve](/backends/openobserve)。

#### `parseable` {#parseable}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** Parseable ingestor 的 OTLP trace 端点，以 `/v1/traces` 结尾 |
| `api_key` | string | Parseable API 密钥（内联；不推荐） |
| `api_key_env` | string | 存放密钥的环境变量（后备 `OTEL_PARSEABLE_API_KEY`，然后 `PARSEABLE_API_KEY`）。密钥必填，以 `X-API-Key` 发送 |
| `traces_dataset` | string | trace 数据集（默认：`hermes-traces`） |
| `metrics_dataset` | string | 指标数据集（默认：`hermes-metrics`） |
| `logs_dataset` | string | 日志数据集（默认：`hermes-logs`） |

插件自动提供按信号的 `X-P-Stream` 和 `X-P-Log-Source` 请求头。见 [Parseable](/backends/parseable)。

#### `honeycomb` {#honeycomb}

| 字段 | 类型 | 说明 |
|---|---|---|
| `api_key` | string | Honeycomb 接收密钥（内联；不推荐） |
| `api_key_env` | string | 存放密钥的环境变量名（后备 `OTEL_HONEYCOMB_API_KEY` / `HONEYCOMB_API_KEY`） |
| `region` | string | `us`（默认）或 `eu`；未给出端点时用于选择端点 |
| `dataset` | string | 可选的 `x-honeycomb-dataset` 请求头。只有 Classic 密钥会遵循它；新式的 Environments 密钥会忽略它 |
| `endpoint` | string | 覆盖值；跳过按 region 的默认值。也可通过 `OTEL_HONEYCOMB_ENDPOINT` 设置 |

插件根据密钥自动设置 `x-honeycomb-team`，并开启全部三种信号。数据集路由的细节见 [Honeycomb](/backends/honeycomb)。

#### `weave` {#weave}

| 字段 | 类型 | 说明 |
|---|---|---|
| `api_key` | string | W&B API 密钥（内联；不推荐） |
| `api_key_env` | string | 存放密钥的环境变量名（后备 `OTEL_WEAVE_API_KEY` / `WANDB_API_KEY`） |
| `entity` | string | W&B entity/团队；复制到 Resource 属性 `wandb.entity` |
| `entity_env` | string | 存放 entity 的环境变量名（后备 `WANDB_ENTITY` / `DEFAULT_WANDB_ENTITY`） |
| `project` | string | W&B 项目；复制到 Resource 属性 `wandb.project` |
| `project_env` | string | 存放项目的环境变量名（后备 `WANDB_PROJECT` / `DEFAULT_WANDB_PROJECT`） |
| `base_url` | string | W&B 基础 URL。云的默认值为 `https://trace.wandb.ai`；Dedicated Cloud / Self-Managed 主机（例如 `https://acme.wandb.io`）会追加 `/traces/otel/v1/traces` |
| `endpoint` | string | 覆盖值；跳过基于 `base_url` 的构建。也可通过 `OTEL_WEAVE_ENDPOINT` / `WANDB_OTLP_ENDPOINT` 设置 |

插件自动设置 `wandb-api-key` 请求头。Weave 默认只发送 trace；只有在 W&B 文档说明支持接收这些信号，或你指向兼容的 Collector 时，才设置 `metrics: true` / `logs: true`。`wandb.entity` 和 `wandb.project` 也可以通过顶层 `resource_attributes` 提供；值冲突会导致启动失败。

#### `langsmith` {#langsmith}

| 字段 | 类型 | 说明 |
|---|---|---|
| `api_key` / `api_key_env` | string | **必填。** LangSmith API 密钥，以 `x-api-key` 发送（后备 `OTEL_LANGSMITH_API_KEY` / `LANGSMITH_API_KEY`） |
| `project` / `project_env` | string | 可选项目，以 `Langsmith-Project` 请求头发送（后备 `OTEL_LANGSMITH_PROJECT` / `LANGSMITH_PROJECT`） |
| `region` | string | `us`（默认）或 `eu`；`endpoint` 未设置时选择主机 |
| `endpoint` | string | 覆盖值。API 基础地址会追加 `/otel/v1/traces`。也可通过 `OTEL_LANGSMITH_ENDPOINT` / `LANGSMITH_ENDPOINT` 设置 |

仅 trace。见 [LangSmith](/backends/langsmith)。

#### `elastic` {#elastic}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** Elastic Cloud 托管 OTLP URL（`https://<deployment>.ingest.<region>.<csp>.elastic.cloud`）或自托管 EDOT Collector 的 OTLP/HTTP 基础地址。也可通过 `OTEL_ELASTIC_ENDPOINT` 设置。基础 URL 会追加 `/v1/traces`；`/v1/metrics` 和 `/v1/logs` 由此推导 |
| `api_key` | string | Elastic API 密钥（内联；不推荐）。以 `Authorization: ApiKey <key>` 发送；解析不到密钥时（本地 Collector）完全省略该请求头 |
| `api_key_env` | string | 存放密钥的环境变量名（后备 `OTEL_ELASTIC_API_KEY` / `ELASTIC_API_KEY`） |
| `dataset` | string | 可选；复制到 `data_stream.dataset` Resource 属性。小写字母、数字、`_` 和 `.`，不能有 `-`，最多 100 个字符。Collector 会追加 `.otel` |
| `namespace` | string | 可选；复制到 `data_stream.namespace` Resource 属性，字符规则相同 |
| `metrics_temporality` | string | 该类型预设为 `delta`（Elasticsearch 不接受 cumulative 直方图）；`cumulative` 可覆盖 |

无效的 `dataset` / `namespace` 会在启动时跳过该条目并记录警告，而不会让智能体失败。两个属性都设置在共享的 Resource 上，因此每个已配置的后端都会收到它们；两个值不同的 `elastic` 条目会在启动时冲突。见 [Elastic](/backends/elastic)。

#### `openlit` {#openlit}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** OpenLIT OTLP/HTTP 接收器的基础地址：自带的栈为 `http://localhost:4338`，上游为 `http://<host>:4318`（2.1.0 镜像上 UI 端口不代理 OTLP）。也可通过 `OTEL_OPENLIT_ENDPOINT` 设置。基础 URL 会追加 `/v1/traces`；`/v1/metrics` 和 `/v1/logs` 由此推导 |
| `api_key` | string | OpenLIT API 密钥（内联；不推荐）。以 `Authorization: Bearer <key>` 发送，把接收范围限定到某个组织、项目和环境；解析不到密钥时省略该请求头 |
| `api_key_env` | string | 存放密钥的环境变量名（后备 `OTEL_OPENLIT_API_KEY` / `OPENLIT_API_KEY`） |
| `metrics` / `logs` / `traces` | bool | 按信号开关；三者默认都**开启** |

见 [OpenLIT](/backends/openlit)。

#### `mlflow` {#mlflow}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** MLflow tracking 服务器（自带的栈为 `http://localhost:5001`，上游为 `http://<host>:5000`）。也可通过 `OTEL_MLFLOW_ENDPOINT` 设置。基础 URL 会追加 `/v1/traces` |
| `experiment_id` | string | 接收 trace 的实验，以必需的 `x-mlflow-experiment-id` 请求头发送。默认 `0`（内置的 Default 实验） |
| `experiment_id_env` | string | 存放实验 id 的环境变量名（后备 `OTEL_MLFLOW_EXPERIMENT_ID` / `MLFLOW_EXPERIMENT_ID`） |
| `workspace` | string | 可选；以 `X-MLFLOW-WORKSPACE` 发送 |
| `api_key` / `api_key_env` | string | 可选的 tracking 令牌，以 `Authorization: Bearer <token>` 发送（后备 `OTEL_MLFLOW_API_KEY` / `MLFLOW_TRACKING_TOKEN`） |
| `metrics` / `logs` | bool | 默认**关闭**：服务器没有 `/v1/metrics` 或 `/v1/logs` 路由（404） |

见 [MLflow](/backends/mlflow)。

#### `opik` {#opik}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | Opik 基础 URL：自带的栈为 `http://localhost:5173`，或完整的 `…/api/v1/private/otel/v1/traces` URL。默认 `https://www.comet.com/opik`（Comet 云）。也可通过 `OTEL_OPIK_ENDPOINT` 或 SDK 的 `OPIK_URL_OVERRIDE` 设置 |
| `api_key` / `api_key_env` | string | Comet API 密钥，以裸的 `Authorization: <key>` 请求头发送（Opik 的方案；后备 `OTEL_OPIK_API_KEY` / `OPIK_API_KEY`）。自托管部署不需要 |
| `workspace` | string | Comet workspace → `Comet-Workspace` 请求头（云；后备 `OPIK_WORKSPACE`） |
| `project` / `project_env` | string | Opik 项目 → `projectName` 请求头（后备 `OPIK_PROJECT_NAME`；未设置时 Opik 使用 "Default Project"） |
| `metrics` / `logs` | bool | 默认**关闭**：OTLP 前缀下只有 `/traces` |

见 [Comet Opik](/backends/opik)。

#### `laminar` {#laminar}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | Laminar app-server 基础地址：自带的栈为 `http://localhost:8100`（上游发布 8000；前端端口 5667 不接收数据）。默认 `https://api.lmnr.ai`（Laminar 云）。也可通过 `OTEL_LAMINAR_ENDPOINT` / `LMNR_BASE_URL` 设置 |
| `api_key` / `api_key_env` | string | **必填。** 项目 API 密钥，以 `Authorization: Bearer <key>` 发送（后备 `OTEL_LAMINAR_API_KEY` / `LMNR_PROJECT_API_KEY`）。密钥决定项目 |
| `metrics` | bool | 默认**关闭**：`/v1/metrics` 返回 200 但不存储任何内容。只有前面有 Collector 时才设为 `true` |
| `logs` | bool | 默认**开启**（日志记录会被存储） |

见 [Laminar](/backends/laminar)。

#### `langwatch` {#langwatch}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | LangWatch 基础地址：自带的栈为 `http://localhost:5560`，或 `/api/otel` 前缀，或完整的按信号 URL。默认 `https://app.langwatch.ai`。也可通过 `OTEL_LANGWATCH_ENDPOINT` / `LANGWATCH_ENDPOINT` 设置 |
| `api_key` / `api_key_env` | string | **必填。** 项目 API 密钥（`sk-lw-…`），以 `Authorization: Bearer <key>` 发送（后备 `OTEL_LANGWATCH_API_KEY` / `LANGWATCH_API_KEY`） |
| `project` / `project_env` | string | 可选的项目 id → `X-Project-Id`，仅在使用服务密钥时需要（后备 `LANGWATCH_PROJECT_ID`） |
| `metrics` / `logs` / `traces` | bool | 三者默认都**开启**；插件从 trace URL 推导出 `/api/otel/v1/metrics` 和 `/api/otel/v1/logs` |

见 [LangWatch](/backends/langwatch)。

#### `latitude` {#latitude}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | Latitude 接收基础地址：自带的栈为 `http://localhost:3002`。默认 `https://ingest.latitude.so`（Latitude 云）。也可通过 `OTEL_LATITUDE_ENDPOINT` / `LATITUDE_INGEST_URL` 设置。基础 URL 会追加 `/v1/traces` |
| `api_key` / `api_key_env` | string | **必填。** API 密钥，以 `Authorization: Bearer <key>` 发送（后备 `OTEL_LATITUDE_API_KEY` / `LATITUDE_API_KEY`） |
| `project` / `project_env` | string | **必填。** 用于必需的 `X-Latitude-Project` 请求头的项目 slug（后备 `LATITUDE_PROJECT`）；没有项目的 span 会被拒绝 |
| `metrics` / `logs` | bool | 默认**关闭**：接收服务只有 `/v1/traces` |

见 [Latitude](/backends/latitude)。

## `headers:` 中的环境变量插值 {#env-var-interpolation-in-headers}

在任何 `headers:` 值中，以及 `backends:` 条目的任何其他导出字段（例如 `api_key`、`dsn`、`password` 或 `endpoint`）中，`${VAR_NAME}` 会在加载配置时替换为该环境变量的值：

```yaml
headers:
  Authorization: "Bearer ${OTEL_AUTH_TOKEN}"
  x-honeycomb-team: ${HONEYCOMB_API_KEY}
```

缺失的变量会在启动时记录一条警告，并按字面发送 `${VAR}`，因此认证会明显失败。

请求头*名称*不会展开。读取方以同样方式展开 `${VAR}`，因此同一个凭据可同时用于导出和读回。

## 优先级 {#precedence}

`HERMES_OTEL_*` 变量优先于文件，文件优先于默认值。见[环境变量](/configuration/environment-variables)。

## 校验 {#validation}

启动时插件校验配置，并且：

- 对无法解析为字段类型的值（yaml 或 `HERMES_OTEL_*` 环境变量），记录一条指明该键的警告并保留默认值
- YAML 解析失败时，记录一条警告并使用空配置
- 文件存在但 Hermes venv 中没有安装 `pyyaml` 时，记录一条警告并忽略该文件
- 对无法解析的 `backends:` 条目（缺少端点、未知类型），记录一条警告并跳过它

配置错误从不会让 Hermes 崩溃。最坏情况下，插件会禁用自己并记录原因。
