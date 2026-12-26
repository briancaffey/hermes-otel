---
sidebar_position: 6
title: "hermes_otel.yaml"
description: "The plugin's config file by topic: resource attributes, content, metrics, disabling instruments and span families, lifecycle and backends."
---

# `hermes_otel.yaml`

This page walks through the config file by topic, with defaults. The [config schema](/reference/config-schema) is generated from the code and lists every field. The repository ships an annotated `config.yaml.example`. For where the file lives and how env vars override it, see the [overview](/configuration/overview).

## Project and resource attributes

```yaml
project_name: hermes-agent          # openinference.project.name; Phoenix's project. Env: HERMES_OTEL_PROJECT_NAME, else OTEL_PROJECT_NAME
# service_name: hermes-agent        # service.name; OTEL_SERVICE_NAME wins over it, resource_attributes.service.name over both
service_name_from_profile: false    # each named profile reports as its own service; see /configuration/profiles

resource_attributes:                # merged into the OTel Resource of every signal
  team: platform
  env: prod

common_attributes:                  # stamped on every span, log record and metric point
  team: otel

headers:                            # added to every OTLP request; a backend's own headers win
  X-Scope-OrgID: tenant-a
```

- The plugin sets `service.name`, `service.instance.id`, `service.version`, `process.pid` and `hermes.profile` itself.
- `global_tags` is an older spelling of `resource_attributes`. It is merged in with a warning, and `resource_attributes` wins on a conflict.
- This file is the only source of headers. The SDK's `OTEL_EXPORTER_OTLP_*HEADERS` variables are ignored, so one backend's token never reaches another. For tokens that expire, see [Short-lived credentials](/configuration/short-lived-credentials).

### Which attributes reach which signal {#which-attributes-reach-which-signal}

`resource_attributes` describe the process. They travel on the OTLP Resource, which not every backend indexes per signal (Loki labels, Mimir series, OpenObserve columns). `common_attributes` are put on the data points themselves, so `team=otel` filters traces, logs and metrics on any backend.

| Key | Spans | Log records and events | Metric points | Resource |
|---|---|---|---|---|
| `resource_attributes` (and `global_tags`) | via the Resource | via the Resource | via the Resource | yes |
| `common_attributes` | every span on the plugin's provider, including MCP and httpx spans | every record and event, before redaction and the length cap | every point of the plugin's instruments; not host metrics or the SDK's `otel.sdk.*` series | no |
| `project_name` | via the Resource (`openinference.project.name`) | via the Resource | via the Resource | yes |
| profile | `hermes.profile` on the root span | — | `profile` label | `hermes.profile` |
| session id | `session.id` / `hermes.session.id` on the root | `hermes.session_id` / `gen_ai.conversation.id` | never (only the `claude_code.*` instruments, with `metric_name_compat_session_id`) | no |

Rules for `common_attributes`:

- Values are scalars (string, number, bool). Keys are at most 64 characters.
- Keys under `hermes.`, `gen_ai.` and `service.` are reserved. A rejected entry is dropped with a warning; the rest apply.
- If the plugin already sets a key, the plugin's value wins.
- The values do not multiply metric series, but they are part of each series' identity. Changing a value and restarting starts new series.

## Content capture

```yaml
content_capture: "full"             # full · preview · off
content_conventions: "both"         # both · genai · openinference
tool_definitions: "names"           # names · full · off
preview_max_chars: 1200             # per-category: tool_input_/tool_output_/llm_input_/llm_output_preview_max_chars
capture_conversation_history: false
conversation_history_max_chars: 20000
capture_sender_id: false            # gateway sessions: hermes.sender.id and user.id; can identify people
capture_tool_command: true          # see Privacy: tool commands, targets and error text
capture_tool_target: true
capture_error_message: true
```

See [Conversation capture](/configuration/conversation-capture) and [Privacy mode](/configuration/privacy).

## Sampling

```yaml
sample_rate: null                   # null = every trace; 0.25 = 25% of traces, always whole traces
```

See [Sampling](/configuration/sampling).

## Logs

```yaml
logs:
  capture: false                    # forward Python logging records
  level: INFO
  events:
    enabled: false                  # structured hermes.* / GenAI events
```

See [Logs and events](/configuration/logs) for every key.

## Metrics

```yaml
emit_genai_metrics: true            # also the OTel GenAI metrics (gen_ai.client.*, gen_ai.agent.*)
metrics_temporality: null           # cumulative · delta; null = SDK default; SigNoz, Uptrace, Elastic default to delta
metrics_histogram: explicit         # explicit · exponential
metrics_label_limit: 100            # distinct values per label (such as model) before the rest become "other"; 0 = no cap
metric_name_compat: "off"           # off · claude_code · both; see /guides/claude-code-dashboards
flush_interval_ms: 60000            # how often metrics are exported
```

A backend entry's own `metrics_temporality` wins. See the [metrics reference](/reference/metrics).

## Disabling metrics and span families {#disable}

Two lists switch off single instruments and whole span families. Everything else keeps flowing.

```yaml
disable_metrics:                    # Env: HERMES_OTEL_DISABLE_METRICS=model.usage,token_usage
  - model.usage
  - hermes.approval.wait.duration
disable_spans:                      # Env: HERMES_OTEL_DISABLE_SPANS=approval,skill
  - approval
```

**`disable_metrics`.** A disabled instrument is never created, recorded or exported, including in the local store. `all` disables every instrument. An unknown name logs a warning listing the valid ones; a name removed in 2.0 (`hermes.tool.duration`, `hermes.subagent.duration`, `hermes.approval.duration`) logs one that names its replacement. Each instrument accepts several spellings:

[//]: # (generated:disable-metrics:start)

| Instrument | Also accepted |
|---|---|
| `hermes.span.swept.count` | `span.swept`, `span.swept.count`, `span_swept` |
| `hermes.session.count` | `session.count`, `session_count` |
| `hermes.session.turns` | `session.turns`, `session_turns` |
| `hermes.session.duration` | `session.duration`, `session_duration` |
| `hermes.active_time.total` | `active.time`, `active_time`, `active_time.total` |
| `hermes.token.usage` | `token.usage`, `token_usage` |
| `hermes.prompt_cache.tokens` | `prompt.cache.tokens`, `prompt_cache.tokens`, `prompt_cache_tokens` |
| `hermes.prompt_cache.observations` | `prompt.cache.observations`, `prompt_cache.observations`, `prompt_cache_observations` |
| `hermes.cost.usage` | `cost.usage`, `cost_usage` |
| `hermes.message.count` | `message.count`, `message_count` |
| `hermes.model.usage` | `model.usage`, `model_usage` |
| `hermes.auxiliary.count` | `auxiliary.count`, `auxiliary_count` |
| `hermes.skill.inferred` | `skill.inferred`, `skill_inferred` |
| `hermes.subagent.count` | `subagent.count`, `subagent_count` |
| `hermes.api.error.count` | `api.error.count`, `api_error_count` |
| `hermes.retry.count` | `retry.count`, `retry_count` |
| `hermes.kanban.task.count` | `kanban.task.count`, `kanban_task_count` |
| `hermes.api.time_to_first_chunk` | `api.time.to.first.chunk`, `api.time_to_first_chunk`, `api_time_to_first_chunk` |
| `hermes.command.count` | `command.count`, `command_count` |
| `hermes.commit.count` | `commit.count`, `commit_count` |
| `hermes.human_input.count` | `human.input.count`, `human_input.count`, `human_input_count` |
| `hermes.skill.lifecycle.count` | `skill.lifecycle.count`, `skill_lifecycle_count` |
| `hermes.transcription.count` | `transcription.count`, `transcription_count` |
| `hermes.kanban.dispatch.count` | `kanban.dispatch.count`, `kanban_dispatch_count` |
| `hermes.kanban.dispatch.result` | `kanban.dispatch.result`, `kanban_dispatch_result` |
| `hermes.kanban.task.updated` | `kanban.task.updated`, `kanban_task_updated` |
| `hermes.approval.count` | `approval.count`, `approval_count` |
| `gen_ai.execute_tool.duration` | `tool.duration.s`, `tool_duration_s` |
| `hermes.approval.wait.duration` | `approval.wait.duration`, `approval.wait.s`, `approval_wait_s` |
| `hermes.subagent.run.duration` | `subagent.run.duration`, `subagent.run.s`, `subagent_run_s` |
| `hermes.tool.duration` | `tool.duration`, `tool_duration` |
| `hermes.approval.duration` | `approval.duration`, `approval_duration` |
| `hermes.subagent.duration` | `subagent.duration`, `subagent_duration` |
| `gen_ai.client.token.usage` | — |
| `gen_ai.client.operation.duration` | — |
| `gen_ai.client.operation.time_to_first_chunk` | — |
| `gen_ai.agent.token.usage` | — |
| `claude_code.session.count` | — |
| `claude_code.token.usage` | — |
| `claude_code.cost.usage` | — |
| `claude_code.active_time.total` | — |

[//]: # (generated:disable-metrics:end)

**`disable_spans`.** A disabled span is not recorded. Its children attach to the nearest recorded ancestor: with `llm` disabled, `chat` spans sit directly under `hermes.turn`. The hooks still run, so the family's metrics are still recorded; use `disable_metrics` for those. `all` is refused; to stop whole traces, set a backend's `traces` mode. The session span and `hermes.turn` cannot be switched off. Family names keep their 1.x spelling:

| Family | Spans it switches off |
|---|---|
| `api` | `chat <model>` (one provider request) |
| `llm` | `hermes.logical_llm_call` (one model step) |
| `tool` | `execute_tool <tool>` |
| `approval` | `hermes.approval <pattern>` |
| `skill` | `hermes.skill <name>` |
| `subagent` | a sub-agent's `invoke_agent hermes.session` span |
| `auxiliary` | an auxiliary call's logical call and `chat` span ([Auxiliary calls](/architecture/span-hierarchy#auxiliary)); `api` and `llm` leave these alone |
| `kanban` | `kanban.*` |
| `human_input` | `human_input.<kind>` |

[//]: # (generated:disable-spans:start)

`tool`, `api`, `llm`, `approval`, `skill`, `subagent`, `kanban`, `auxiliary`, `human_input`

[//]: # (generated:disable-spans:end)

The plugin logs both lists at startup.

## Skills and MCP

```yaml
skill_spans: true                   # a hermes.skill <name> span from skill load to turn end; the attribute and counter are recorded either way
suppress_mcp_ping_spans: true       # drop successful MCP keepalive ping spans; failed pings are kept
suppress_mcp_traffic_spans: false   # true drops every MCP connection span sent outside a turn (ping, handshake, tool listing), failed ones included
```

See [Span hierarchy → `hermes.skill`](/architecture/span-hierarchy#skill).

## Joining an outer trace and the startup probe

```yaml
remote_parent: true                 # parent every turn root under HERMES_OTEL_TRACEPARENT when it is set
probe_backends: true                # at startup, one empty POST per http(s) endpoint path (TCP connect for gRPC); logs reachable, unreachable or a wrong path; sends no data
discovery_prompt: false             # add a system-prompt section about telemetry and the observability skill
```

The kanban worker hand-off uses plain `TRACEPARENT` and is separate. See [Join an outer trace](/reference/env-vars#join-an-outer-trace).

## Local store and host metrics

```yaml
local_store:
  enabled: true
  max_rows: 1000
  retention_hours: 168
host_metrics: false                 # CPU and GPU sampling
host_metrics_gpu: auto              # auto · amd · nvidia · off
host_metrics_interval_ms: 1000      # minimum 50
```

See [Local store](/configuration/local-store) and [Host metrics](/configuration/host-metrics).

## Lifecycle

```yaml
trace_scope: turn                   # turn: one trace per turn · session: one trace per session
session_idle_timeout_ms: 1800000    # trace_scope session: end the session span after this long without a turn
root_span_ttl_ms: 600000            # close a turn with no span activity for 10 min (final_status timed_out or interrupted)
subagent_span_ttl_ms: 86400000      # close a sub-agent session span silent for 24 h
force_flush_on_session_end: true    # flush spans, then metrics and logs, at the end of each turn (background, 500 ms per backend)
force_flush_wait_ms: 1500           # how long the turn waits for that flush; bounds what a hermes -z run exports; 0 = no wait
```

See [Orphan-span sweep](/architecture/orphan-sweep) and [Trace scope](/architecture/span-hierarchy#trace-scope).

## Span batch export

Each backend has its own batch processor. The defaults suit almost every workload.

```yaml
span_batch_max_queue_size: 2048     # spans buffered per backend; the oldest are dropped when full
span_batch_schedule_delay_ms: 1000
span_batch_max_export_batch_size: null   # null = 512, or 64 when content_capture is full
span_batch_export_timeout_ms: 30000
```

See [Batch export](/configuration/batch-export).

## Backends

```yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
  - type: langfuse
    public_key_env: LANGFUSE_PUBLIC_KEY
    secret_key_env: LANGFUSE_SECRET_KEY
    base_url: https://cloud.langfuse.com
```

Without a `backends:` list, the plugin uses env-var detection. Common entry keys besides `type` and `endpoint`:

| Key | Use |
|---|---|
| `mode`, `traces`, `metrics`, `logs` | [Read and write modes](/configuration/read-write-modes) per entry and per signal |
| `headers`, `headers_helper` | Static headers; [short-lived credentials](/configuration/short-lived-credentials) |
| `certificate_file` | A private CA |
| `client_certificate_file`, `client_key_file` | mTLS |
| `protocol: grpc`, `insecure` | `type: otlp` only; see [gRPC and TLS](/backends/otlp#grpc-and-tls) |

The [config schema](/reference/config-schema#backends-entries) lists every entry key. See [Multi-backend](/backends/multi-backend).

Credentials resolve the same way for the exporter and the readers. An inline value (`secret_key: ...`) wins over the env var a `*_env` key names, which wins over the vendor's own variable (`LANGFUSE_SECRET_KEY`). Prefer `*_env`, so secrets stay out of the file.
