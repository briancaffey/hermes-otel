---
sidebar_position: 9
title: "Data handling and threat model"
description: "For a security or privacy review: what data the plugin records, where it leaves the process, what rests on the agent host, who can read it, its threat model, and short answers to the usual questionnaire."
---

# Data handling and threat model

hermes-otel runs inside the Hermes Agent process. It records the agent's turns as OpenTelemetry traces, metrics and logs and writes them to the OTLP backends you configure and to a local SQLite file on the same host.

This page answers the questions a security or privacy review asks — what data leaves, where it goes, where it rests, for how long, who can read it, what can go wrong — and points to the page that gives the detail. It links the words the code uses (`content_capture`, `hermes.tool.command`, …) to the reviewer-level ones.

## Summary

| Question | Short answer |
|---|---|
| Does the plugin phone home? | No. It opens no connection except to the backends in your config and the local file; nothing is called unless a `backends:` entry (or a backend's env var) names a destination. A turn with an empty config makes no outbound connection ([test](https://github.com/briancaffey/hermes-otel/blob/main/tests/integration/test_no_outbound.py)). |
| What content leaves by default? | Every prompt, response, tool argument and tool result: `content_capture` defaults to `full` ([Conversation capture](/configuration/conversation-capture)). |
| Can content be turned off completely? | Yes: `content_capture: "off"` plus `capture_tool_command: false`, `capture_tool_target: false` and `capture_error_message: false` ([Privacy mode](/configuration/privacy#tool-commands-targets-and-error-text)). |
| Encrypted in transit? | Yes when the endpoint is `https://` (all hosted backends in this repo are); TLS 1.2+ through the OpenTelemetry SDK's HTTP client, and mTLS is available per entry ([gRPC and TLS](/backends/otlp#grpc-and-tls)). Plain `http://` is what you typed. |
| Where are credentials stored? | In your `hermes_otel.yaml` (`api_key:` and friends) or in the environment variable named by the `*_env` key; never in the local store, a span, a metric or a log line ([Credentials](#credentials)). |
| What rests on the agent host? | One SQLite file (mode `0600`, 168 h / 1 000 rows per signal by default) and, only if you enable it, `debug.log` ([At rest on the agent host](#at-rest-on-the-agent-host)). |
| Who can read it there? | Whoever can read that home directory: Hermes Desktop, the web dashboard's OTel tab and the query CLI read through the plugin API; a local Jaeger or Tempo has no auth ([Who can read it](#who-can-read-it)). |
| Is it audited or certified? | No. The plugin is Apache-2.0 source; the threat model below is the whole of its security posture. |

## Data inventory

### Content that can leave the process

Every string attribute the pipeline runs secret redaction over is listed here. The table is generated from `hermes_otel/semconv.py` (`SENSITIVE_ATTRIBUTES`), so it cannot drift from the code; the `full` / `preview` / `off` columns are the `content_capture` mode in which the attribute is written, and **Switch** is the setting that removes it.

[//]: # (generated:content-inventory:start)

| Attribute | Appears on | `full` | `preview` | `off` | Switch | Redacted |
|---|---|---|---|---|---|---|
| `error.message` | chat on failure | clipped 500 | clipped 500 | clipped 500 | `capture_error_message: false` | yes |
| `error.message` | execute_tool | clipped 500 | clipped 500 | clipped 500 | `capture_error_message: false` | yes |
| `exception.message` | chat on failure | clipped 500 | clipped 500 | clipped 500 | `capture_error_message: false` | yes |
| `exception.stacktrace` | log record | clipped 500 | clipped 500 | clipped 500 | `capture_error_message: false` | yes |
| `gen_ai.input.messages` | chat: start | complete | — | — | `content_capture: off` | yes |
| `gen_ai.input.messages` | hermes.turn: end | preview | preview | — | `content_capture: off` | yes |
| `gen_ai.output.messages` | chat: end | complete | — | — | `content_capture: off` | yes |
| `gen_ai.output.messages` | hermes.turn: end | preview | preview | — | `content_capture: off` | yes |
| `gen_ai.system_instructions` | chat: start | complete | — | — | `content_capture: off` | yes |
| `gen_ai.tool.call.arguments` | execute_tool | preview | preview | — | `content_capture: off` | yes |
| `gen_ai.tool.call.result` | execute_tool | preview | preview | — | `content_capture: off` | yes |
| `gen_ai.tool.definitions` | chat: start | names (`full` with the switch) | — | — | `tool_definitions: off` | yes |
| `hermes.api.error` | event | clipped 500 | clipped 500 | clipped 500 | `capture_error_message: false` | yes |
| `hermes.approval.command` | hermes.approval | preview | preview | — | `content_capture: off` | yes |
| `hermes.approval.description` | hermes.approval | preview | preview | — | `content_capture: off` | yes |
| `hermes.commit.subject` | event | preview | preview | — | `content_capture: off` | yes |
| `hermes.human_input.prompt` | human_input.* | preview | preview | — | `content_capture: off` | yes |
| `hermes.kanban.reason` | kanban.* | preview | preview | — | `content_capture: off` | yes |
| `hermes.kanban.summary` | kanban.* | preview | preview | — | `content_capture: off` | yes |
| `hermes.subagent.goal` | sub-agent session | preview | preview | — | `content_capture: off` | yes |
| `hermes.subagent.summary` | sub-agent session | preview | preview | — | `content_capture: off` | yes |
| `hermes.tool.command` | execute_tool | clipped 500 | clipped 500 | clipped 500 | `capture_tool_command: false` | yes |
| `hermes.tool.target` | execute_tool | clipped 500 | clipped 500 | clipped 500 | `capture_tool_target: false` | yes |
| `hermes.turn.tool_commands` | hermes.turn: end | clipped 500 | clipped 500 | clipped 500 | `capture_tool_command: false` | yes |
| `hermes.turn.tool_targets` | hermes.turn: end | clipped 500 | clipped 500 | clipped 500 | `capture_tool_target: false` | yes |
| `input.value` | chat: start | complete | — | — | `content_capture: off` | yes |
| `input.value` | execute_tool | preview | preview | — | `content_capture: off` | yes |
| `input.value` | hermes.turn: end | preview | preview | — | `content_capture: off` | yes |
| `input.value` | invoke_agent hermes.session | preview | preview | — | `content_capture: off` | yes |
| `input.value` | sub-agent session | preview | preview | — | `content_capture: off` | yes |
| `output.value` | chat: end | complete | — | — | `content_capture: off` | yes |
| `output.value` | execute_tool | preview | preview | — | `content_capture: off` | yes |
| `output.value` | hermes.turn: end | preview | preview | — | `content_capture: off` | yes |
| `output.value` | invoke_agent hermes.session | preview | preview | — | `content_capture: off` | yes |
| `output.value` | sub-agent session | preview | preview | — | `content_capture: off` | yes |

[//]: # (generated:content-inventory:end)

Reading the table:

- **complete** — the whole prompt, response or tool payload as the model saw or produced it.
- **preview** — clipped to `preview_max_chars` (1 200 by default; `tool_input_preview_max_chars`, `tool_output_preview_max_chars`, `llm_input_preview_max_chars`, `llm_output_preview_max_chars` override it per kind), with `hermes.preview.*.truncated` marking a clip.
- **clipped 500** — the command, path/URL or error text, kept in every mode because it makes a trace debuggable.
- **Redacted** is `yes` for every row: the pipeline redacts each name in `SENSITIVE_ATTRIBUTES` before the local store and every backend see it. Redaction finds secrets, not personal data ([Personal data](#personal-data)).
- The `chat: start` / `chat: end` rows are the `chat <model>` span, one per provider call; `hermes.turn: end`, `execute_tool`, `hermes.approval`, `human_input.*`, `kanban.*` and `sub-agent session` are the other spans of the turn tree ([Span hierarchy](/architecture/span-hierarchy)). `event` rows are OTel log records on the `hermes_otel` scope ([Log events](/reference/log-events)); `log record` rows are attributes of forwarded Python log records.

### Other data recorded

| Data | Where it appears | Recorded by default? | How to change it |
|---|---|---|---|
| Gateway sender identity (`user.id`, `hermes.sender.id`, `platform:sender`) | `user.id` and `hermes.sender.id` on every span of the turn | off | `capture_sender_id: true` |
| Session, turn, task and trace ids | `session.id`, `gen_ai.conversation.id`, `hermes.turn.number`, `hermes.task.id`, trace and span ids | on | Structural: always recorded, never redacted (they carry no content) |
| Model, provider, token counts, finish reason, cost | `gen_ai.request.model`, `gen_ai.usage.*`, `hermes.cost.*` | on | Not content; never redacted |
| Tool name and outcome, approval decision, status | `gen_ai.tool.name`, `hermes.tool.outcome`, `hermes.approval.decision`, span status | on | `disable_spans: [tool]` drops tool spans (the turn's roll-ups stay) |
| Host CPU, memory and GPU samples | `process.*`, `system.*`, `hw.*` metric points, `hermes.tool.gpu.utilization.*` | off | `host_metrics: true` (on by choice; `host_metrics_interval_ms`, `host_metrics_gpu` tune it) |
| Forwarded Python log records (Hermes and libraries) | log bodies on `logs.capture` | off | Narrow with `logs.exclude_loggers`, `logs.logger_levels`, `logs.only_in_turn` |
| Structured `hermes.*` / GenAI events | event bodies and attributes | off | `log_events: false`, or `logs.events.content: off` |
| Configuration (endpoints, header names, env var names) | Settings view of the dashboard, startup log | on | Credentials are masked unless the view is asked to reveal them |
| Credentials | the config file or the environment only | — | See [Credentials](#credentials) |

### Credentials

- A backend's credential is a field in your `hermes_otel.yaml` (`api_key:`, `license_key:`, `public_key:` / `secret_key:`, `dsn:`, `user:` / `password:`) or the name of an environment variable (`api_key_env:` and friends). See [Short-lived credentials](/configuration/short-lived-credentials).
- A `headers_helper:` command can mint a header per export (#483); the header value is never logged.
- The plugin reads a provider key from Hermes only to price a call, sends it only to that provider's `/models` endpoint, and never records it ([Provider keys](/configuration/privacy#provider-keys)).
- The settings report masks credential fields and auth headers unless it is asked to reveal them; `debug.log` masks any header whose name or value looks like a credential.
- The SDK's `OTEL_EXPORTER_OTLP_*HEADERS` environment variables are ignored: a token exported for another tool never reaches a backend that was not given it (#472).
- Disable redaction with `HERMES_REDACT_SECRETS=false` (Hermes's own switch) only if you have a reason to; it turns off both the redactor and the key/value pass.

## Data flows

```text
 Hermes Agent process
 ├── agent loop → hook callbacks ───────────────► spans, metrics, log records, events
 │                                                   │
 │                                    one pipeline (redaction, content_capture,
 │                                    omitted attributes, sampling, batch)
 │                                                   │
 │            ┌──────────────────────────────────────┼────────────────────────────────┐
 │            ▼                                      ▼                                ▼
 │     local store                            OTLP/HTTP (protobuf, TLS)         OTLP/gRPC (type: otlp only)
 │     $HERMES_HOME/                           per backend entry,                 per backend entry,
 │     hermes_otel_local.db                    headers from config /              mTLS on request
 │     (SQLite, mode 0600)                     headers_helper                      │
 │            │                                      │                                │
 │            │                              ┌───────┴────────┐                       │
 │            │                              ▼                ▼                       ▼
 │            │                        collector /     SaaS vendor (Honeycomb,   collector / vendor
 │            │                        self-hosted     Datadog, New Relic, …)   over gRPC
 │            │                        backend
 └────────────┼──────────────────────────────────────┘
              │
   readers: Hermes Desktop · web dashboard OTel tab (deprecated by Hermes) · query CLI
            via the plugin API at /api/plugins/hermes_otel/, loopback to the gateway
```

- **Outward:** one connection per configured backend, to the endpoint that entry resolves to (its `endpoint`, or the vendor's host). The `probe_backends` check at startup makes one empty TCP connection to each of those endpoints and no other; `probe_backends: false` skips it. Nothing else in the plugin opens a socket.
- **Inward:** nothing. The plugin makes no inbound listener of its own; the plugin API routes live in Hermes's gateway and Hermes's own auth protects them.
- **Backend → agent:** never. The readers query a backend for display ([Query API](/reference/query-api)); exports do not depend on them.
- **Logs and local store** share the pipeline with the backends, behind the same redaction and the same `capture_*` switches, so the file and a backend hold the same text.

## At rest on the agent host

| File | Path | Permission | Lifetime | Off switch |
|---|---|---|---|---|
| Local store | `$HERMES_HOME/hermes_otel_local.db` (one per Hermes home / profile) | `0600`, created by the gateway | 1 000 rows per signal (`local_store.max_rows`), 168 h (`local_store.retention_hours`), 200 host samples | `local_store: false` |
| Debug log | `$HERMES_HOME/plugins/hermes_otel/debug.log` | the home directory's | **no rotation**, deleted by hand | `HERMES_OTEL_DEBUG` unset (the file is not created) |
| `hermes_otel.yaml` | where you put it (normally `$HERMES_HOME/hermes_otel.yaml`) | your file permissions | until you edit it | — (holds endpoints and any inline credentials) |
| Hermes's own `config.yaml` / `.env` | Hermes's own paths | Hermes's | Hermes's | — (holds the `*_env` values, provider keys) |

The local store holds full prompts in `content_capture: full` (the default) and the same redacted text as a backend. With `local_store: false` and no backend, the plugin writes nothing and registers no hooks. `debug.log` holds hook timings, span names, token counts, export results and SDK error text, never HTTP bodies or header values ([Debug logging](/development/debug-logging)).

## Who can read it

- **On the host:** anyone who can read the Hermes home. The file is `0600` and per-profile; a second OS user cannot open it without the file permission, and root can.
- **Hermes Desktop** reads the local store and backends through the plugin API in the same process. **The web dashboard** (deprecated by Hermes) mounts the same routes at `/api/plugins/hermes_otel/`; its sign-in is Hermes's dashboard auth. The **query CLI** (`otel.py`) uses the same API or the local store file directly ([the observability skill](/skill)).
- **The MCP query server** (optional, [Traces over MCP](/configuration/mcp-query-server)) returns what the backend stores to whatever MCP client you registered it in — for Hermes itself, that puts prompts back into the model's context. A local Jaeger or Tempo has no authentication: anyone who reaches its query port can read every trace.
- **A backend** is the backend's own access model: its API keys, its users, its retention. A collector you run is yours to secure; the repo's compose stacks are development conveniences with default credentials by design.
- **The plugin API is not separately authenticated.** It is as open as Hermes's gateway on the interfaces it binds. Bind the gateway to loopback or put it behind your proxy if the host is shared.

## Personal data

Redaction matches credential shapes, not people. Names, e-mail addresses, phone numbers and customer identifiers inside a prompt, a tool result, a command or a log line pass through as written.

| Personal data | Where | How to keep it out |
|---|---|---|
| The user's message, the model's answer, tool arguments and results | `chat` spans and the turn, tool and sub-agent previews | `content_capture: preview` or `off`; `content_conventions: genai` or `openinference` halves the copy |
| The system prompt | `gen_ai.system_instructions` | `content_capture: preview` or `off` |
| Tool commands and file paths / URLs | `hermes.tool.command`, `hermes.tool.target`, the turn roll-ups | `capture_tool_command: false`, `capture_tool_target: false` |
| Error text and stack traces | `error.message`, `exception.*`, status description, `hermes.api.error` | `capture_error_message: false` |
| Approval commands, human-input prompts, kanban and sub-agent text | `hermes.approval.command`, `hermes.human_input.prompt`, `hermes.kanban.summary`, `hermes.subagent.goal` | `content_capture: off` |
| Gateway sender identity | `user.id`, `hermes.sender.id` | Off unless `capture_sender_id: true` |
| Forwarded log bodies | `logs.capture` records | `logs.exclude_loggers`, `logs.logger_levels`, `logs.only_in_turn`; the switch is off by default |

For anything more, redact or drop attributes in an [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/) between the plugin and the backend: the plugin's redaction is a secret redactor, not a DLP engine.

## Threat model

| Threat | What the plugin does | Residual risk / your part |
|---|---|---|
| **Credential leaks in headers** — a backend gets a token meant for another | Exporter headers come only from the entry (`headers:`, `headers_helper:`); the SDK's `OTEL_EXPORTER_OTLP_*HEADERS` variables are ignored (#472) | Inline `api_key:` in `hermes_otel.yaml` sits in a file — prefer `*_env:` or a helper |
| **Secrets in content** — a key in a prompt, a command or a log line | One redaction pass over `SENSITIVE_ATTRIBUTES` in spans, events and log records, before the local store and every backend (#653); the redactor is Hermes's `agent.redact` inside Hermes | Pattern-based: a secret of no known shape passes; a masked value keeps a head and tail so it can be identified. `HERMES_REDACT_SECRETS=false` disables the pass |
| **A malicious `headers_helper`** | The command runs without a shell, with the plugin's environment, on the export path; its printed headers go to the exporter and are logged masked; it cannot change spans | It is your command with your permissions and can read every variable in the environment, including other backends' keys if they are inline in env. Point it at a minting service and run Hermes with a least-privilege environment |
| **A compromised backend** — it sees every prompt of every turn | Nothing — that is the design. `content_capture: preview` or `off` limits it; per-backend `logs: {events: {content: off}}` narrows events | The backend's own access control and retention; the endpoint's TLS certificate (verify it) |
| **The dashboard exposing prompts on a shared host** | The plugin API rides Hermes's gateway auth; Desktop reads in-process | A shared host or a LAN-bound gateway exposes that auth's reach; bind to loopback, or turn `local_store` off and read only a backend behind your SSO |
| **Trace-context leakage between turns (the `TRACEPARENT` window)** | The kanban worker takes the dispatcher's trace via `TRACEPARENT`, set in the environment for a few milliseconds between claim and spawn ([Limitations](/reference/limitations#kanban-traces-have-two-edges)) | A command started by a concurrent chat in that window inherits it: one turn's spans nest under another's trace. No content crosses, only parent ids |
| **Log attribution to the wrong user** | A log line gets trace and span ids only from an exact source — the current span, the thread's session tag, or the only session in flight ([Logs](/configuration/logs#where-the-ids-come-from)) | Unattributable lines stay unattributed |
| **A misconfigured TLS trust** | Per-entry `certificate_file`, `client_certificate_file`, `client_key_file`, `insecure` (#469) | `insecure: true` is plain HTTP; a wrong CA bundle in `certificate_file` breaks export, not security |
| **Data leaving the host unasked** | No telemetry about the plugin itself; no update check; no discovery of other hosts | The operator runs the network. Egress allow-list to the backend host is sufficient |
| **Denial of the agent loop by the plugin** | Hook callbacks return `None`, never raise into the loop, and never change or block Hermes | A full local store or a slow backend delays exports, not the turn — exports run on their own threads |

## Questionnaire-ready FAQ

**Does the plugin phone home?**
No. The only connections it opens are to the endpoints of your configured backends (plus one empty TCP `probe_backends` connect per endpoint at startup, which you can turn off) and the local file. A turn with no backend configured opens no socket; `tests/integration/test_no_outbound.py` asserts it. There is no update check, no crash reporting, no vendor callback.

**Can content be disabled entirely?**
Yes: `content_capture: "off"`, `capture_tool_command: false`, `capture_tool_target: false`, `capture_error_message: false`. Then no prompt, response, tool argument, tool result, command, path, URL or error text is on any span, event, log record, the local store or a backend; structure, timings, token counts, model names, tool names and outcomes, and metrics stay. See [Privacy mode](/configuration/privacy).

**Is data encrypted in transit?**
With an `https://` endpoint, yes — TLS through the OpenTelemetry SDK's HTTP client, with optional mTLS per entry. Every hosted backend type in this repo uses `https://`. Plain `http://` endpoints (a local collector, `insecure: true`) are not encrypted.

**Is data encrypted at rest?**
The local store is a plain SQLite file (`0600`); it is not encrypted by the plugin. Use an encrypted home / volume, or turn it off and read from a backend.

**Where are credentials stored?**
In `hermes_otel.yaml` (inline `api_key:` etc.) or the environment variable named by the `*_env:` field; a provider key used for pricing is fetched from Hermes's own store at the moment of the call. The plugin adds no key store of its own. Credential values never become span attributes, metric labels, log records or local store rows.

**What is retained, and for how long?**
Locally: 1 000 rows per signal and 168 hours in the local store (both configurable), and `debug.log` until you delete it. A backend keeps what its plan keeps.

**Which data can carry personal data?**
Anything under [Personal data](#personal-data): message content, tool arguments/results, tool commands and paths, error text, approval and human-input text, kanban and sub-agent text, forwarded log bodies, and the sender id when `capture_sender_id: true`.

**Can the plugin read other files or the Hermes config?**
It reads `hermes_otel.yaml` (or `HERMES_OTEL_CONFIG`), the Hermes config only to find a provider entry that matches a call for pricing, and writes the local store and `debug.log`. A `headers_helper:` runs a command you name.

**Does it change what Hermes does?**
No. Every hook returns `None`; the plugin only observes.

**Is there a compliance certificate or audit?**
No. Apache-2.0 source; the pipeline is in `hermes_otel/pipeline.py`, redaction in `hermes_otel/redaction.py`, and CI runs the Hermes plugin security scanner on every release (`scripts/scan_plugin_artifact.py`). Report a vulnerability privately per [SECURITY.md](https://github.com/briancaffey/hermes-otel/blob/main/SECURITY.md).

## See also

- [Privacy mode](/configuration/privacy) · [Conversation capture](/configuration/conversation-capture) · [Logs and events](/configuration/logs#what-never-leaves-the-machine)
- [Local store](/configuration/local-store) · [Debug logging](/development/debug-logging) · [Short-lived credentials](/configuration/short-lived-credentials)
- [Limitations](/reference/limitations) · [Span attributes](/reference/span-attributes) · [Query API](/reference/query-api) · [Traces over MCP](/configuration/mcp-query-server)
