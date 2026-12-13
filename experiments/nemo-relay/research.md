# NeMo Relay in Hermes Agent: OpenTelemetry research

Date: 2026-12-13. Read-only research; nothing was run, installed, or changed in `~/.hermes`.

Sources and how they were read:

- Hermes docs page https://hermesagent.com/docs/integrations/nemo-relay (fetched OK). Its source is
  `~/git/hermes-agent/apps/docs/content/en/integrations/nemo-relay.md` (identical content;
  cited below as `nemo-relay.md:LINE`).
- Hermes checkout `~/git/hermes-agent` at `0d1146454c1`. `pyproject.toml:7` says
  `version = "0.0.0"`, so "v1.0.3" is the caller's label, not something the repo states.
- NVIDIA docs: every versioned link on the Hermes page
  (`https://docs.nvidia.com/nemo/relay/v0.11.1/...`) returns **HTTP 404** today; the unversioned
  `https://docs.nvidia.com/nemo/relay/about-nemo-relay/overview` returns 200. I therefore read the docs
  **source at the `0.11.1` git tag** of https://github.com/NVIDIA/NeMo-Relay (`docs/**/*.mdx`) and the
  Rust projection source (`crates/core/src/observability/{openinference,otel,otel_genai}.rs`) via
  `gh api`. Cited as `relay@0.11.1:<path>:LINE`.
- Installed package: `nemo_relay 0.11.1` (py3.14) in the managed Hermes envs
  `~/.hermes/installs/*/environments/*/venv/lib/python3.14/site-packages/nemo_relay` and in
  `~/.hermes/cache/uv/archive-v0/Mi86w-bv-OfR4853/`. The exporter is native Rust
  (`nemo_relay/_native.abi3.so`); there is no Python exporter code to read, so attribute names
  come from the 0.11.1 Rust source and were spot-checked against string literals in the `.so`.
  Also present: a stale `nemo_relay 0.8.3` in `~/git/hermes-agent/venv` (py3.11, not used by the
  launcher, which runs `~/.hermes/tools/python-3.14.9.../bin/python3`), and `0.11.3` in `~/.cache/uv`.

---

## A. What NeMo Relay is; packages, versions, licence

- "Multi-language agent runtime and library for execution scope management, lifecycle events, and
  middleware on tool and LLM calls" (GitHub repo description, `gh api repos/NVIDIA/NeMo-Relay`).
  Core is Rust; Python bindings, a Node package, Go/C FFI, and a separate CLI (`nemo-relay`,
  `nemo-relay-cli-bin`) exist.
- PyPI package `nemo-relay`, import name `nemo_relay`. METADATA: `Summary: Python bindings for the NeMo
  Relay agent runtime`, `License-Expression: Apache-2.0`, `Requires-Python: >=3.11`, author NVIDIA,
  extras `cli`, `langchain`, `langgraph`, `deepagents`, `google-adk`, `langchain-nvidia`
  (`.../nemo_relay-0.11.1.dist-info/METADATA`). GitHub API also reports Apache-2.0.
- Hermes dependency: a **core** dependency, not an extra.
  `pyproject.toml:219-233`: `"nemo-relay>=0.11,<0.12; ((darwin and arm64) or (linux x86_64 / aarch64 and
  'android' not in platform_release) or (win32 AMD64 / ARM64)) and python_version >= '3.14'"`.
  `pyproject.toml:456-458`: `nemo-relay = []` is a "Backwards-compatible no-op alias" extra.
  `uv.lock:3869-3870` pins `nemo-relay 0.11.0`; the installed managed envs have `0.11.1`; upstream
  tags go to `0.11.3` and `1.0.0-rc.7`.
- Platforms (Hermes docs, `nemo-relay.md:75-83`): macOS Apple silicon, Linux glibc/musl x86_64 and
  ARM64, Windows x86_64/ARM64, Python 3.14 only. Not Intel Macs, not Android/Termux. Missing binding:
  Hermes runs with an explicit `NoopRelayRuntime` (`agent/relay_runtime.py:841-857`, created on
  import failure at `:876-880`).

## B. Install and enable (Hermes at 0d1146454c1)

Install: nothing extra. Relay is installed by the normal Hermes install/update on supported
platforms (`nemo-relay.md:83`: "Use the normal Hermes install or update process rather than changing
packages in its managed environment").

Enable: Relay is configured **only** by a Relay `plugins.toml`, not by a Hermes plugin and not by
`config.yaml`.

1. Configuration file discovery (lowest to highest precedence), `relay@0.11.1:docs/configure-plugins/plugin-configuration-files.mdx:372-387`
   and Hermes `relay-shared-metrics.md:84-96`:
   - user: `$XDG_CONFIG_HOME/nemo-relay/plugins.toml` or `~/.config/nemo-relay/plugins.toml`
   - system: `/etc/nemo-relay/plugins.toml` (Windows `%ProgramData%\nemo-relay\plugins.toml`), always wins
   - repository-local `.nemo-relay/plugins.toml` is **not** discovered.
   On this Mac neither `~/.config/nemo-relay` nor `/etc/nemo-relay` exists (checked with `ls`).
2. Per-home override: env var **`HERMES_NEMO_RELAY_PLUGINS_TOML`** = path to a TOML that **replaces the
   user file** (system file still applies). Constant at `hermes_cli/relay_plugin_cutover.py:9`; read
   in `agent/relay_runtime.py:1355-1370` (must parse with `tomllib`; `[[dynamic_plugins]]` is
   rejected; parse failure => Hermes continues **without** Relay plugins, no fallback to discovery,
   `:1367-1370`). Passed to `relay.plugin.initialize({}, additional_plugins_toml=path)` at `:342-351`.
   `hermes migrate relay` writes it into `<home>/.env` (`relay_plugin_migrate.py:1-8`), so `.env`
   is the intended per-home place.
3. Minimal file shape (`nemo-relay.md:91-110`): `version = 1`, `[[components]] kind = "observability"
   enabled = true`, `[components.config] version = 4` (observability config **must** be version 4,
   `relay@0.11.1:.../observability/configuration.mdx:18`).
4. Restart the owning process after any change (`nemo-relay.md:132,299`).

Scope: **per process, not per profile.** "The first hosted agent initializes one Relay plugin host for
the process. Other agents in that process share its middleware, exporter destinations, plugin code,
and plugin credentials" (`nemo-relay.md:297-298`). Code: `_ProcessRelayPluginConfiguration.acquire`
"First host decides for the whole process; later hosts just join" (`agent/relay_runtime.py:301-314`).
Hosts (session scope stacks) are per profile (`RelayHostRegistry`, `:863-882`, keyed by resolved
`HERMES_HOME`, `:1327-1332`).

Managed execution is on only when needed: if the resolved config has no enabled component and no
selected dynamic plugin, Hermes does not route LLM/tool calls through Relay
(`_report_requires_managed_execution`, `agent/relay_runtime.py:182-221`; consumer registration at
`:419-423`; `managed_execution_enabled()` gate in `relay_llm.py:69-70`, `relay_tools.py:21-23`).
Enabling `telemetry.shared_metrics.enabled` also retains managed execution
(`hermes_cli/observability/relay_shared_metrics.py:272-273`).

`hermes doctor` (`hermes_cli/doctor.py:132` registers "NeMo Relay Plugins";
`hermes_cli/doctor_config.py:94-123`): calls Relay's validator via `resolve_plugin_sources()`
(`relay_runtime.py:1383-1401`, `relay.plugin.validate(...)`, does not load plugin code) and prints:
"NeMo Relay is not available on this platform" / "No Relay plugin files found" / "Relay will reject
this plugin configuration" / "Relay plugins enabled (applies to every profile a Hermes process hosts)"
/ "Relay plugin files found, nothing enabled", plus every resolved config path, error and warning.
It also warns on legacy setup (`doctor_config.py:52-91`): `plugins.enabled` containing
`nemo_relay` or `observability/nemo_relay`, and `HERMES_NEMO_RELAY_ATOF_*`/`ATIF_*` vars when no
override is set.

Migration / cutover:

- Legacy plugin keys and env vars: `relay_plugin_cutover.py:11-26`.
- Config migration removes `nemo_relay` / `observability/nemo_relay` from `plugins.enabled`
  (`hermes_cli/config_migrations.py:565-583`).
- `hermes migrate relay [--all-profiles] [--no-validate]` (`hermes_cli/subcommands/migrate.py:31-43`)
  builds `<home>/relay-plugins.toml` from legacy vars via `nemo_relay.observability` dataclasses
  and **writes `[components.config.opentelemetry] enabled = false`** because "Relay 0.10
  auto-exports gen_ai traces (prompt/response content) to any OTEL_EXPORTER_OTLP_* endpoint in the
  process env" (`relay_plugin_migrate.py:44-76`). `hermes update` runs it for every profile.
- Runtime warning when legacy vars are set without an override (`relay_runtime.py:1340-1352`).

## C. How it hooks into Hermes

Relay is **core runtime code, not a lifecycle-hook plugin**. It wraps the execution path:

- Turn facade opens a conversation lease per turn: `agent/turn_facade.py:133-140` ->
  `RelaySessionCoordinator.acquire_conversation` (`relay_runtime.py:1005-1046`).
- Session scope `hermes.session` (ScopeType **Agent**) per Hermes session, pushed once
  (`relay_runtime.py:28, 461-490, 492-522`). Subagents get their own `hermes.session` Agent scope
  parented under the spawning turn, with metadata `nemo_relay_scope_role = "subagent"` (`:476, 556-576`).
- Turn scope `hermes.turn` (ScopeType **Function**) per turn (`:29, 1048-1091`), output
  `{"outcome": ...}` at close (`:1130-1137`).
- Logical model call `hermes.logical_llm_call` (Function) per `api_request_id`, metadata
  `hermes.call_role` (`relay_llm.py:680-700`); each physical provider attempt is a Relay **LLM** scope
  via `relay.llm.execute` / `relay.llm.stream_execute`, named after the API mode:
  `openai.chat_completions`, `openai.responses`, `anthropic.messages`, else the provider name
  (`relay_llm.py:30-52`). Request/response pass through Relay codecs and can be rewritten by Relay
  intercepts (`relay_llm.py:784-814`).
- Tools: `agent/tool_executor.py:780,837` -> `relay_tools.execute` -> `relay.tools.execute(tool_name,
  args, ...)`; a Relay **Tool** scope named by the tool (e.g. `terminal`). Tool request intercepts run
  at Hermes's authorization boundary (`hermes_cli/middleware.py:112-121`).
- Hermes plugin middleware (`llm_request`, `llm_execution`, `tool_request`, `tool_execution`,
  `hermes_cli/middleware.py:19-26`) is a separate Hermes-plugin channel; Relay intercepts are applied
  inside it (tool request) or underneath it (`turn_api_call.py:105-139`).
- Marks: compaction publishes `compaction` (committed) or `compaction.attempt` marks with
  `data_schema {"name":"hermes.compaction","version":"1"}` (`agent/compaction_events.py:25-30`,
  `agent/relay_compaction.py:22, 74-95`).

Events seen (with evidence):

| Hermes event | Recorded? | Evidence |
|---|---|---|
| Sessions, turns | yes (Agent / Function scopes) | `relay_runtime.py:28-29` |
| Primary LLM calls, retries, fallbacks | yes; one logical scope, one LLM scope per attempt; `call_role` `primary`/`fallback`/`delegated` | `turn_api_call.py:105-122` |
| Auxiliary calls (title, compression, vision...) | yes, `call_role = "auxiliary:<task>"` | `agent/auxiliary_client.py:2530-2546` |
| Iteration summary | `call_role = "iteration_summary"` | `chat_completion_helpers.py:2125` |
| LLM calls nested inside a tool (e.g. vision inside a tool) | **no**, run unmanaged by design (#77244) | `relay_runtime.py:935-952, 1275-1287` |
| Tools, incl. skills, memory, MCP tool calls | yes, as ordinary Tool scopes | `nemo-relay.md:31,34`; `tool_executor.py:837` |
| Sub-agents (delegation) | yes, child Agent scope under the turn | `relay_runtime.py:556-576`, `nemo-relay.md:33` |
| Compaction | marks `compaction` / `compaction.attempt` | `relay_compaction.py` |
| Gateway / cron / API server / ACP / Desktop turns | yes when they go through `AIAgent` | `nemo-relay.md:23` |
| Gateway lifecycle, slash commands, message delivery, voice, scheduler bookkeeping | **no** | `nemo-relay.md:51` |
| Approvals | no Relay scope found; only a shared-metrics mark `hermes.tool_approval` when shared metrics are on | `shared_metrics_contract.py:41` |
| Concurrent second turn in the same session | **skipped** (warning) | `relay_runtime.py:1060-1067` |
| Streaming | lifecycle + `llm.chunk` marks (receipt metadata, not text) | `nemo-relay.md:32,53` |

Session segmentation for long gateway sessions: `gateway.telemetry.session_segments.{on_compaction,
max_turns}` in `config.yaml` (`nemo-relay.md:305-315`, `relay_runtime.py:243-262, 1093-1100`); rotated
scopes carry `hermes.session.segment` and `hermes.session.segment_reason` (`:545-547`).

## D. OpenTelemetry output

The exporter is Relay's native Rust exporter (vendored OpenTelemetry Rust SDK 0.33,
`relay@0.11.1:docs/configure-plugins/observability/opentelemetry.mdx:219`). Hermes contributes only
scope names, scope types, inputs/outputs and metadata.

### Signals and routing

`opentelemetry.mdx:169-183`: traces = scope lifecycles (+ projection-specific mark handling) to
`/v1/traces`; logs = non-metric marks to `/v1/logs`; metrics = only marks with the reserved
`nemo.relay.metric_measurements` schema to `/v1/metrics`. Hermes emits **no** metric-schema marks
(grep for `metric_measurements` in hermes-agent: no hits). So Relay OTLP metrics from Hermes are
limited to `gen_ai.client.operation.time_to_first_chunk` (f64 histogram, unit `s`, managed
streaming calls with a known provider, `opentelemetry.mdx:1306-1308`) and the optional
`resource_metrics` plugin. `gen_ai.client.token.usage` is **not** emitted (`opentelemetry.mdx:1252`).
Logs: one LogRecord per non-metric mark (compaction marks etc.), body = sanitized `data`,
attributes under `nemo_relay.*` (`nemo_relay.mark.name`, uuid, parent uuid, category, schema,
metadata, ATOF version), severity from `nemo_relay.log.severity` default `info`
(`opentelemetry.mdx:1029-1069`).

### Exporter configuration (plugins.toml)

`[components.config.opentelemetry] enabled = true` plus `[[components.config.opentelemetry.endpoints]]`
(alias `traces`). Trace endpoint fields (`opentelemetry.mdx:327-350`): `type` (`full` | `gen_ai` |
`openinference`, required), `endpoint` (required; OTLP/HTTP appends `/v1/traces` to a bare
authority), `transport` (`http_binary` default | `grpc`; **no http/json for configured endpoints**),
`tls`, `service_name` (default `unknown_service`), `service_namespace`, `service_version`,
`instrumentation_scope` (default `opentelemetry`), `timeout_millis` (3000), `max_queue_size` (2048),
`max_export_batch_size` (512), `scheduled_delay_millis` (5000), `completed_span_context_ttl_millis`,
`headers`, `header_env`, `header_file`, `resource_attributes`, `mark_projection`,
`mark_exclude_names` (default `["llm.chunk"]`), `attribute_mappings`, `promote_metadata_prefixes`,
`promote_resource_metadata_prefixes`.

- `[components.config.opentelemetry.logs]` / `.metrics`: `enabled`; without `endpoints` Relay derives
  one per **every** trace endpoint by replacing `/v1/traces` (`opentelemetry.mdx:638-681`). Logs
  section: `minimum_severity` (info), queue/batch, `scheduled_delay_millis` 1000. Metrics section:
  `export_interval_millis` 60000, `temporality` `cumulative`|`delta`|`low_memory`,
  `max_instruments` 256, `cardinality_limit` 2000 (`opentelemetry.mdx:1138-1145`).
- File sinks: `[[components.config.opentelemetry.file_sinks]]` with `type`, `output_directory`,
  `format` `json_lines` (OTLP file-exporter spec) or `proto`, `mode` (`opentelemetry.mdx:459-507`).
- Fan-out: **yes**. "NeMo Relay does not impose a maximum number of OpenTelemetry endpoints"; each
  endpoint has an independent exporter and queue (`opentelemetry.mdx:209-210, 814-824`). Constraint:
  two **different** projection types must not share one destination (deterministic IDs would collide);
  loopback names are canonicalised (`localhost` == `127.0.0.1`) (`opentelemetry.mdx:219-229`,
  `configuration.mdx:72-85`). Invalid endpoints are skipped with a warning; activation fails only if
  none can register (`opentelemetry.mdx:300-305`).
- Transport security: remote trace endpoints must be HTTPS; plain HTTP only for loopback or hosts in
  `insecure_http_hosts` (`configuration.mdx:99-143`). OTLP/HTTP never follows redirects.

### Environment variables (automatic exporter)

`opentelemetry.mdx:31-167`:
- Any nonblank `OTEL_EXPORTER_OTLP_ENDPOINT` (or per-signal `..._TRACES/LOGS/METRICS_ENDPOINT`) with
  the observability component enabled **automatically adds** a `gen_ai` trace pipeline plus log and
  metric pipelines, **in addition to** configured endpoints. Opt-out: explicit
  `[components.config.opentelemetry] enabled = false`, or `OTEL_SDK_DISABLED=true` (disables all Relay
  OTLP exporters, not ATOF/ATIF).
- `OTEL_EXPORTER_OTLP_HEADERS` (and per-signal) are accepted **only** by the automatic exporter; if set,
  Relay **skips configured endpoints** "rather than risk sending one credential to multiple
  destinations" (`opentelemetry.mdx:36-41, 163-166, 854-858`).
- `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`, `OTEL_TRACES_SAMPLER(_ARG)`, `OTEL_BSP_*` apply to
  configured endpoints too (a non-default `service_name` overrides `OTEL_SERVICE_NAME`).
  `OTEL_EXPORTER_OTLP_PROTOCOL` (default `http/protobuf`), timeout, compression, temporality and TLS
  file vars apply to automatic exporters. `OTEL_PROPAGATORS` is **not** supported ("Relay does not own
  the process-global propagator"). `NEMO_RELAY_OTEL_INSECURE_HTTP_HOSTS` allowlists plain-HTTP hosts
  for automatic exporters only.

### Resource attributes / service.name

`service.name` = endpoint `service_name` (default `unknown_service`; Hermes docs example uses
`hermes-agent`, `nemo-relay.md:180`); optional `service.namespace`, `service.version`;
`resource_attributes` (Phoenix project via `"openinference.project.name"`, `nemo-relay.md:182-183`);
Relay adds `telemetry.sdk.name/language/version` (reserved; configuring them rejects the endpoint).
`promote_resource_metadata_prefixes` can lift root-scope metadata into resource attributes.

### Span names, kinds, hierarchy (Hermes scopes)

Hierarchy (from Hermes code; `nemo-relay.md:42-45` documents the same):

```text
hermes.session                         Agent     (one per Hermes session; subagent sessions nest under the parent turn)
└── hermes.turn                        Function  (one per turn; output {"outcome": ...})
    ├── hermes.logical_llm_call        Function  (one per api_request_id; metadata hermes.call_role)
    │   └── openai.chat_completions    LLM       (one per provider attempt; or openai.responses / anthropic.messages / <provider>)
    ├── terminal | read_file | ...     Tool      (named by tool)
    ├── [mark] compaction / compaction.attempt / llm.chunk ...
    └── hermes.session (subagent)      Agent     (delegated child)
```

With shared metrics on, Hermes also pushes `hermes.task_run` (Function), `hermes.model_call` (an LLM
scope with an **empty** `LLMRequest`) and `hermes.tool_call` (Tool) on the same stacks
(`relay_shared_metrics.py:363-364, 433, 900`; `shared_metrics_contract.py:36-39`). Because the trace
projections consume every scope, these would likely appear as extra spans in OTLP output
(inference from code; not observed).

Span names and kinds per projection (Relay 0.11.1 source):

| Projection | Span name | OTel SpanKind | Semantic kind |
|---|---|---|---|
| `openinference` | Relay scope name as-is (`openinference.rs:41-43`), so `hermes.session`, `hermes.turn`, `openai.chat_completions`, `terminal` | LLM, Tool, Retriever, Embedder, Reranker = CLIENT; else INTERNAL (`openinference.rs:31-38`) | `openinference.span.kind`: Agent=AGENT, Tool=TOOL, Llm=LLM, Retriever, Embedding, Reranker, Guardrail, Evaluator; Function/Custom/Unknown=**CHAIN** (`openinference.rs:844-852`) |
| `gen_ai` | `"{operation} {qualifier}"`: `invoke_agent <agent name>`, `chat <request model>`, `execute_tool <tool>`; scopes without GenAI semantics keep their name (`otel_genai.rs:58-77`) | Agent, Tool = INTERNAL; Llm, Embedder, Retriever = CLIENT (`otel_genai.rs:80-84`) | `gen_ai.operation.name` (`opentelemetry.mdx:1162-1172`) |
| `full` | scope name | as openinference (`otel.rs:3062-3069`) | `nemo_relay.*` attributes |

So in Phoenix: `hermes.session` AGENT -> `hermes.turn` CHAIN -> `hermes.logical_llm_call` CHAIN ->
`openai.chat_completions` LLM, and tool spans TOOL.

### Attributes and conventions

- `openinference` (`openinference.rs`, attribute literals): `openinference.span.kind`, `input.value`,
  `input.mime_type`, `output.value`, `output.mime_type`, `llm.model_name`, `llm.provider`,
  `llm.invocation_parameters`, `llm.input_messages.*` (system/user/assistant/tool roles, tool results
  as `message.role=tool` + `message.tool_call_id`, `openinference.mdx:44-48`), `llm.output_messages.*`,
  `llm.token_count.prompt/completion/total`, `llm.token_count.prompt_details.cache_read/cache_write`,
  `llm.cost.total` (pricing plugin), `tool.name`, `tool.parameters`, `tool_call.id`,
  `tool_call.function.name/arguments`, `metadata` (JSON of sanitized metadata, i.e. Hermes keys
  `hermes.call_role`, `hermes.execution_surface`, `hermes.provider`, `hermes.relay.runtime_instance`,
  `hermes.relay.schema_version` unless promoted), plus Relay-private `nemo_relay.uuid`,
  `nemo_relay.parent_uuid`, `nemo_relay.scope_type`, `nemo_relay.start.data/input`,
  `nemo_relay.end.data/output`, `nemo_relay.handle_attributes`, `nemo_relay.tool.result.annotation`.
  **No `session.id` / `user.id` literal found in `openinference.rs` / `otel.rs` at 0.11.1**, so Phoenix
  Sessions grouping is probably not populated.
- `gen_ai` (`opentelemetry.mdx:1183-1326`): OTel GenAI semconv (v1.42-era baseline + some newer
  attributes): `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`,
  `gen_ai.response.model/id/finish_reasons`, `gen_ai.request.temperature/max_tokens/top_p/top_k/
  stop_sequences/seed/stream/reasoning.level/...`, `gen_ai.usage.input_tokens/output_tokens/
  cache_read.input_tokens/cache_write.input_tokens/reasoning.output_tokens`,
  `gen_ai.system_instructions`, `gen_ai.input.messages`, `gen_ai.output.messages` (JSON strings),
  `gen_ai.tool.name/type/description/call.id/call.arguments/call.result/definitions`,
  `gen_ai.conversation.id` (only if metadata supplies a conversation/session/thread key),
  `gen_ai.agent.name/description`, `gen_ai.response.time_to_first_chunk`, `error.type`. No
  `nemo_relay.*` fields; marks omitted.
- `full`: Relay hierarchy with `nemo_relay.*` attributes (`nemo_relay.start.metadata`,
  `nemo_relay.end.metadata`, `nemo_relay.model_name`, `nemo_relay.llm.cost.total`, ...) and marks.
- Errors: `error.type` from a closed mapping (`connection_error`, `timeout`, `retryable_status`,
  `context_window`, `model_unavailable`, `authentication`, `invalid_request`, `upstream_error`,
  `internal_error`, `_OTHER`, ...) and `exception` span events with
  `exception.type` (`opentelemetry.mdx:1395-1427`).
- Metadata promotion: `promote_metadata_prefixes = ["hermes."]` would copy Hermes metadata keys to
  top-level span attributes; reserved namespaces (`gen_ai.`, `session.`, `user.`, `llm.`, `input.`,
  ...) cannot be promoted (`opentelemetry.mdx:509-573`).

### Content capture and privacy

- Prompts, responses, tool args and results are **exported by default** in all projections
  (`nemo-relay.md:319`, `opentelemetry.mdx:1175-1181, 1310-1316`). `capture_content` is
  **unsupported** (`opentelemetry.mdx:913`).
- `enable_full_payloads` (default false) only controls whether repeated LLM starts carry the full
  history or just the current user turn (`configuration.mdx:91-97`, `nemo-relay.md:114`).
- Redaction: `pii_redaction` component (builtin detectors such as `email`, `api_key`; the
  `trajectory_context` preset strips opaque payloads), affects exported copies only
  (`nemo-relay.md:242-271`, `opentelemetry.mdx:1313-1315`). Working directory is exported as scope
  input `cwd` (`relay-shared-metrics.md:126-138`). `extra_headers` may appear in copied payloads
  (`nemo-relay.md:323`).
- Relay also injects a W3C `traceparent` header into managed provider requests (Hermes passes it via
  `extra_headers`, `relay_llm.py:806-813`). That traceparent belongs to Relay's trace, not to
  hermes-otel's.

### Trace identity and delivery

Trace/span IDs are derived deterministically from Relay lifecycle UUIDs (`opentelemetry.mdx:219-237`).
Spans are exported when each scope closes; a long-lived gateway session span stays open until the
session closes or is segmented (`relay-shared-metrics.md:102-124`). Full queue drops spans (no
backpressure); OTLP partial success is not reported (`opentelemetry.mdx:760-789`). Shutdown can be
delayed by ~5 s plus one export timeout per endpoint (`configuration.mdx:171-177`).

## E. ATOF, ATIF and "shared metrics"

- **ATOF** (Agent Trajectory Observability Format) 0.1: Relay's canonical JSONL event stream. Two
  kinds, `scope` (`scope_category` `start`/`end`, same `uuid`) and `mark`; envelope `kind`,
  `atof_version`, `uuid`, `parent_uuid`, `timestamp`, `name`, `category`, `category_profile`,
  `attributes`, `data`, `data_schema`, `metadata` (`relay@0.11.1:docs/reference/atof-event-format.mdx:21-120`).
  Written by `[components.config.atof]` sinks (file: `output_directory`, `filename`, `mode`; relative
  paths resolve against **Hermes's working directory**, `nemo-relay.md:102-112`). Hermes adds `data.cwd`
  on `hermes.session`/`hermes.turn` starts (`relay-shared-metrics.md:126-131`).
- **ATIF** (Agent Trajectory Interchange Format, v1.7): one JSON trajectory per top-level Agent scope,
  written when it closes (`nemo-relay.md:204-219`; glossary).
- **Shared metrics**: a Hermes feature (not Relay's), opt-in `telemetry.shared_metrics.enabled` (and
  `send` for upload) in the agent's own `config.yaml` (`nemo-relay.md:327-338`,
  `relay-shared-metrics.md:72-81`). A Relay subscriber `hermes.nemo_relay.shared_metrics.<runtime_id>`
  (`relay_shared_metrics.py:268-273`) turns allowlisted marks/scopes into SQLite counters and immutable
  JSON delta packages:
  `$HERMES_HOME/telemetry/shared_metrics/metrics.sqlite3` and `.../outbox/*.json`
  (`relay-shared-metrics.md:989-1006`). Contract: `hermes_cli/observability/shared_metrics_contract.py`
  (metric names such as `hermes.model_route.count`, `hermes.tool_call.count`,
  `hermes.task_run.duration`, `hermes.compression.count`, lines 56-102) with closed JSON schemas
  `hermes_cli/observability/schemas/hermes.shared_metrics.v1..v4.schema.json`; packages are v4.
  These are **not** OTLP metrics. With a Relay exporter also enabled, its marks can reach Relay
  subscribers (`nemo-relay.md:338`), i.e. OTLP logs / span events. Smoke test:
  `scripts/smoke_nemo_relay_shared_metrics.py` (real CLI turn against a local fake model, checks
  SQLite counters and canary absence; `relay-shared-metrics.md:1058-1076`).

## F. Other Relay features (brief)

Bundled components (`nemo-relay.md:221-236`): `observability`; `pii_redaction` (exported copies only);
`pricing` (cost estimates, `llm.cost.total`); `resource_metrics` (CPU/memory/disk/net/GPU polling,
exported as OTLP metrics); `adaptive` (prompt-cache planning, **response caching that can skip the
real call**; attributes `nemo_relay.response_cache.*`, `nemo_relay.llm.optimization.*` seen in the
binary); `nemo_guardrails` (deprecated). Separately installed: NeMo Switchyard (model routing).
Dynamic native/worker plugins via `[[plugins.dynamic]] manifest = ...` (not sandboxes).

## G. Limitations and edge cases

- Platform/Python: py3.14 only, no Intel Mac, no Termux (`pyproject.toml:233`).
- Process-wide config; first agent wins; restart needed (`nemo-relay.md:292-301`); tests
  `tests/agent/test_relay_runtime_plugins.py::test_first_profile_ambient_plugin_decision_applies_to_later_profile`,
  `test_two_profile_hosts_initialize_once_and_clear_after_final_shutdown`,
  `test_real_binding_keeps_two_profile_trajectories_separate_in_shared_exporters`.
- Fail-open: init failure, malformed explicit TOML, foreign active Relay host => Hermes continues
  without Relay (`relay_runtime.py:316-331`; tests `test_initialization_failure_is_fail_open`,
  `test_malformed_explicit_config_does_not_fall_back_to_discovery`,
  `test_foreign_active_plugin_configuration_is_left_unchanged`).
- Concurrent turns in one session: the second is not instrumented (`relay_runtime.py:1060-1067`).
- Nested managed calls inside a tool callback (aux vision etc.) bypass Relay
  (`tests/agent/test_relay_nested_execution.py`).
- Scope ops bounded to 10 s; a wedged pipeline "costs one lost span" (`relay_runtime.py:36-38, 653-659`).
  Orphaned scopes are drained with output `{"outcome":"cancelled","hermes.orphan_drain":true}`
  (`:714-745`).
- Exported terminal tool errors returned as data are not span errors (`nemo-relay.md:31`).
- Non-OpenAI/Anthropic routes use a generic JSON projection, may lack normalized model fields
  (`nemo-relay.md:36`).
- Crash/forced exit loses buffered records (`nemo-relay.md:325`); queue overflow drops spans.
- Compaction marks: `tests/agent/test_relay_compaction_atof.py`; cwd: `tests/agent/test_relay_atof_cwd.py`;
  segmentation: `tests/agent/test_relay_session_segments.py`.

## H. Can NeMo Relay and hermes-otel run together?

Yes, with no in-process OTel conflict, but they produce **two independent traces** of the same work.

- Separate SDKs: Relay uses its own vendored OpenTelemetry **Rust** SDK inside `_native.abi3.so`
  (`opentelemetry.mdx:219`); it never touches Python's `opentelemetry.trace` global. hermes-otel
  installs the Python global provider only if none is set (`hermes_otel/pipeline.py:82-99`). Hermes
  itself only imports the Python OTel SDK for the separate gateway-monitoring plane
  (`agent/monitoring/otlp_exporter.py`, `[otlp]` extra).
- Different hook points: hermes-otel uses Hermes lifecycle hooks (`pre_api_request`, ...); Relay wraps
  execution inside core (`turn_api_call.py:105-139`, `tool_executor.py:837`). Both see the same calls.
- No context sharing: Relay derives IDs from its own UUIDs and does not read or set the Python OTel
  context or `OTEL_PROPAGATORS`; hermes-otel spans and Relay spans will not share trace IDs.
  Relay's injected provider `traceparent` header points at Relay's trace.
- Gotchas:
  1. Any `OTEL_EXPORTER_OTLP_ENDPOINT` / `*_TRACES_ENDPOINT` in the Hermes process env (hermes-otel
     honours it as an SDK default, `hermes_otel/settings_report.py:513-517`) makes Relay
     **auto-export** gen_ai traces, logs and metrics to the same backend: duplicate traces with
     prompt content. Keep these unset in the scratch `.env`/shell, or set
     `[components.config.opentelemetry] enabled = false` if you only want ATOF.
  2. `OTEL_EXPORTER_OTLP_HEADERS` in the env makes Relay **skip** its configured endpoints.
     (hermes-otel already ignores it, `pipeline_env.py:31-56`.)
  3. `OTEL_SDK_DISABLED=true` disables both Relay OTLP export and the Python SDK used by hermes-otel.
  4. `OTEL_SERVICE_NAME` / `OTEL_RESOURCE_ATTRIBUTES` leak into Relay endpoints unless `service_name`
     is set explicitly. hermes-otel overrides `service.name` itself (`settings_report.py:523-527`).
  5. Same Phoenix project: both write `openinference.project.name`; use different projects
     (`hermes-relay` vs hermes-otel's) to keep the comparison clean.
  6. Name overlap: hermes-otel's root span `agent` with `session.id` vs Relay's `hermes.session` without
     it; hermes-otel `llm.{model}`/`api.{model}` vs Relay `hermes.logical_llm_call`/`openai.chat_completions`;
     hermes-otel `tool.{name}` vs Relay `{name}` (`website/docs/architecture/span-hierarchy.md:13-27`).

## I. Proposed minimal config for a scratch HERMES_HOME

Goal: Relay traces to Phoenix (OpenInference) at `http://localhost:6006` and OTLP/HTTP (GenAI semconv)
at `http://localhost:4318`, with a local ATOF file for ground truth.

`$SCRATCH/relay-plugins.toml`:

```toml
version = 1

[[components]]
kind = "observability"
enabled = true

[components.config]
version = 4
enable_full_payloads = false          # true = full history on every LLM start (closer to hermes-otel full capture)

[components.config.atof]
enabled = true

[[components.config.atof.sinks]]
type = "file"
output_directory = "/ABS/SCRATCH/relay-out"   # absolute: relative paths follow Hermes's cwd
filename = "events.jsonl"
mode = "append"

[components.config.opentelemetry]
enabled = true

# (1) Phoenix, OpenInference projection
[[components.config.opentelemetry.endpoints]]
type = "openinference"
endpoint = "http://localhost:6006/v1/traces"
transport = "http_binary"
service_name = "hermes-agent-relay"
promote_metadata_prefixes = ["hermes."]

[components.config.opentelemetry.endpoints.resource_attributes]
"openinference.project.name" = "hermes-relay"

# (2) Generic OTLP/HTTP collector, GenAI semconv projection (different projection => must be a different destination: it is)
[[components.config.opentelemetry.endpoints]]
type = "gen_ai"
endpoint = "http://localhost:4318/v1/traces"
transport = "http_binary"
service_name = "hermes-agent-relay"
promote_metadata_prefixes = ["hermes."]

# Logs/metrics: list endpoints explicitly, otherwise Relay derives one from EVERY trace endpoint
# (including Phoenix's :6006/v1/logs and /v1/metrics). Drop these two sections if :4318 is traces-only (e.g. Jaeger).
[components.config.opentelemetry.logs]
enabled = true

[[components.config.opentelemetry.logs.endpoints]]
endpoint = "http://localhost:4318/v1/logs"
transport = "http_binary"
service_name = "hermes-agent-relay"

[components.config.opentelemetry.metrics]
enabled = true
temporality = "cumulative"

[[components.config.opentelemetry.metrics.endpoints]]
endpoint = "http://localhost:4318/v1/metrics"
transport = "http_binary"
service_name = "hermes-agent-relay"
```

`$SCRATCH/.env` (Hermes `.env` overrides the shell, so put it here):

```dotenv
HERMES_NEMO_RELAY_PLUGINS_TOML=/ABS/SCRATCH/relay-plugins.toml
# Do NOT set OTEL_EXPORTER_OTLP_*ENDPOINT or OTEL_EXPORTER_OTLP_*HEADERS here (see H.1/H.2)
```

`$SCRATCH/config.yaml`: nothing Relay-specific is required. Leave `telemetry.shared_metrics` off
(otherwise extra `hermes.task_run` / `hermes.model_call` / `hermes.tool_call` scopes, section D).
Optional for gateway runs: `gateway.telemetry.session_segments: {on_compaction: true, max_turns: 1}`
so `hermes.session` spans close and export.

Check before running: `HERMES_HOME=$SCRATCH hermes doctor` should list the TOML under "NeMo Relay
Plugins" and print "Relay plugins enabled". Shell env on this machine already has
`OTEL_EXPORTER_OTLP_CERTIFICATE`, `OTEL_TEMPO_ENDPOINT`, `OTEL_PROJECT_NAME` set (names only checked);
none of them activates Relay's automatic exporter, but confirm no `OTEL_EXPORTER_OTLP_ENDPOINT` is
present in the process that runs the scratch turn. Run the scratch home in its own Hermes process so
the "first agent wins" rule does not pick up another profile's Relay config, and restart it after
editing the TOML. Add a `pii_redaction` component only if you want redacted exports.

To also run hermes-otel in the same home for a side-by-side, give it a different Phoenix project and
service name so the two traces are distinguishable.

## UNCONFIRMED

1. Hermes "v1.0.3": `pyproject.toml` says `0.0.0`; the version label was not verified in the repo.
2. Everything is from docs and source; **no live run** was done. Actual span trees, attribute values
   and Phoenix rendering are unverified.
3. NVIDIA versioned docs URLs on the Hermes page return 404; the GitHub `0.11.1` docs source was used instead.
4. Whether the OpenInference projection emits `session.id` (not found in 0.11.1 source; likely absent)
   and whether `gen_ai.conversation.id` gets set for Hermes (needs a recognised metadata key; Hermes
   metadata keys found are all `hermes.*`).
5. That shared-metrics scopes (`hermes.task_run`, `hermes.model_call`, `hermes.tool_call`) appear as
   OTLP spans when shared metrics and an exporter are both enabled (inferred from code).
6. Whether `llm.chunk` marks are exported as OTLP logs (the default `mark_exclude_names` applies to
   trace projections; the logs pipeline exclusion was not confirmed).
7. Approvals: no Relay scope found for approvals outside the shared-metrics mark; not exhaustively searched.
8. The value of `gen_ai.provider.name` / `llm.provider` Hermes calls produce (depends on codec and metadata).
9. `promote_metadata_prefixes = ["hermes."]` behaviour on Hermes keys (valid per the prefix rules,
   not tested).
10. Phoenix 21 acceptance of Relay's OTLP/HTTP protobuf on `:6006/v1/traces` (standard, but untested here).
