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
| Does the plugin phone home? | No. Exports go only to the backends in your config, and the readers query only those backends ([Data flows](#data-flows) lists every connection). A turn with an empty config makes no outbound connection from the plugin ([test](https://github.com/briancaffey/hermes-otel/blob/main/tests/integration/test_no_outbound.py)). |
| What content leaves by default? | Every prompt and response in full, and tool arguments and results as previews clipped to 1 200 characters: `content_capture` defaults to `full` ([Conversation capture](/configuration/conversation-capture)). |
| Can content be turned off completely? | On the plugin's own spans and events, yes: `content_capture: "off"` plus `capture_tool_command: false`, `capture_tool_target: false` and `capture_error_message: false`, with log forwarding left off ([Privacy mode](/configuration/privacy#tool-commands-targets-and-error-text); the [FAQ](#questionnaire-ready-faq) has the conditions). |
| Encrypted in transit? | Yes when the endpoint is `https://` (all hosted backends in this repo are): TLS through the OpenTelemetry SDK's HTTP client, with the certificate always verified, and mTLS is available per entry ([gRPC and TLS](/backends/otlp#grpc-and-tls)). The plugin sets no TLS version of its own; the client library's default applies. Plain `http://` is what you typed. |
| Where are credentials stored? | In your `hermes_otel.yaml` (`api_key:` and friends) or in the environment; never in the local store, a span, a metric or a log line ([Credentials](#credentials)). |
| What rests on the agent host? | One SQLite store (mode `0600`, 168 h / 1 000 rows per signal by default) and, only if you enable it, `debug.log` ([At rest on the agent host](#at-rest-on-the-agent-host)). |
| Who can read it there? | The OS account that runs Hermes, and root: both files are `0600`. Hermes Desktop and the web dashboard's OTel tab read through the plugin API, which has no authentication of its own; a local Jaeger or Tempo has no auth ([Who can read it](#who-can-read-it)). |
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
- **Redacted** is `yes` for every row: the pipeline runs secret redaction over each name in `SENSITIVE_ATTRIBUTES`, and over a span's status description, before the local store and every backend see it. On log records the body and every attribute are redacted. Redaction fails open: if the redactor raises, the text goes out unmasked rather than the span being lost. Redaction finds secrets, not personal data ([Personal data](#personal-data)).
- The `chat: start` / `chat: end` rows are the `chat <model>` span, one per provider call; `hermes.turn: end`, `execute_tool`, `hermes.approval`, `human_input.*`, `kanban.*` and `sub-agent session` are the other spans of the turn tree ([Span hierarchy](/architecture/span-hierarchy)). `event` rows are OTel log records on the `hermes_otel` scope ([Log events](/reference/log-events)); `log record` rows are attributes of forwarded Python log records.

### Other data recorded

| Data | Where it appears | Recorded by default? | How to change it |
|---|---|---|---|
| Gateway sender identity (`user.id`, `hermes.sender.id`, `platform:sender`) | `user.id` and `hermes.sender.id` on every span of the turn | off | `capture_sender_id: true` |
| Session, turn, task and trace ids | `session.id`, `gen_ai.conversation.id`, `hermes.turn.number`, `hermes.task.id`, trace and span ids | on | Structural: always recorded, never redacted (they carry no content) |
| Model, provider, token counts, finish reason, cost | `gen_ai.request.model`, `gen_ai.usage.*`, `hermes.cost.*` | on | Not content; never redacted |
| Tool name and outcome, approval decision, status | `gen_ai.tool.name`, `hermes.tool.outcome`, `hermes.approval.decision`, span status | on | `disable_spans: [tool]` drops tool spans (the turn's roll-ups stay) |
| Host CPU, memory and GPU samples | `process.*`, `system.*`, `hw.*` metric points, `hermes.tool.gpu.utilization.*` | off | `host_metrics: true` (on by choice; `host_metrics_interval_ms`, `host_metrics_gpu` tune it) |
| Forwarded Python log records (Hermes and libraries) | log bodies on `logs.capture` | off | `logs.capture: true` turns it on; narrow with `logs.exclude_loggers`, `logs.logger_levels`, `logs.only_in_turn`. `content_capture` does not apply to these bodies; they are only redacted |
| Structured `hermes.*` / GenAI events | event bodies and attributes | off | `logs.events: true` turns them on; `logs.events.content: off` keeps content off them. An explicit `logs.events.content: full` or `preview` applies even when `content_capture` is `off`; only `inherit` follows it |
| Configuration (endpoints, header names, env var names) | Settings view of the dashboard, startup log | on | Credentials are masked unless the view is asked to reveal them |
| Credentials | the config file or the environment only | — | See [Credentials](#credentials) |

### Credentials

- A backend's credential is a field in your `hermes_otel.yaml` (`api_key:`, `ingestion_key:`, `license_key:`, `public_key:` / `secret_key:`, `dsn:`, `user:` / `password:`) or comes from the environment: the variable a `*_env` key names (`api_key_env:` and friends), the backend type's standard variables (for example `OTEL_HONEYCOMB_API_KEY`, then `HONEYCOMB_API_KEY`), or a `${VAR}` reference in the file. See [Short-lived credentials](/configuration/short-lived-credentials).
- A `headers_helper:` command can mint a header per export (#483). The value of a header whose name or value looks like a credential is never logged; other headers the helper prints are written to `debug.log` after secret redaction, and the first 300 characters of the helper's error output (redacted) appear in the error message when it fails.
- The plugin reads a provider key from Hermes only to price a call. It hands the key to Hermes's own cost estimator, which may fetch that provider's price list; the plugin makes no request with it and never records it ([Provider keys](/configuration/privacy#provider-keys)).
- The settings report masks credential fields and auth headers unless it is asked to reveal them: `GET /api/plugins/hermes_otel/settings?reveal=true` returns the values in clear, so anyone who can reach the plugin API can read every backend credential ([Who can read it](#who-can-read-it)). `debug.log` masks any header whose name or value looks like a credential.
- The SDK's `OTEL_EXPORTER_OTLP_*HEADERS` environment variables are ignored: a token exported for another tool never reaches a backend that was not given it (#472). The plugin does this by removing them from the process environment while it builds its exporters and putting them back afterwards.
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
 │            │                        self-hosted     LangSmith, …)            over gRPC
 │            │                        backend
 └────────────┼──────────────────────────────────────┘
              │
   readers: Hermes Desktop · web dashboard OTel tab (deprecated by Hermes)
            via the plugin API at /api/plugins/hermes_otel/ in Hermes's gateway
            query CLI (otel.py): reads the file, or queries a backend, in its own process
```

- **Outward, exports:** one connection per configured backend, to the endpoint that entry resolves to (its `endpoint`, or the vendor's host). At startup `probe_backends` (on by default) resolves each of those hosts and probes each endpoint once; `probe_backends: false` skips it.
- **Outward, readers:** when you open the Desktop page, the Dashboard tab or run `otel.py` against a backend, the reader queries that backend's query API with the credentials from your config. That API can be another port or host than the export endpoint: for a Tempo entry, Tempo on `:3200`, Prometheus on `:9090` and Loki on `:3100` unless `query_port`, `prometheus_url` or `loki_url` say otherwise. With `relay_config` on, the readers also query the endpoints named in NeMo Relay's `plugins.toml`.
- **Outward, pricing:** to price a call the plugin calls Hermes's cost estimator, which may fetch the provider's price list. That request is Hermes's, to the provider Hermes already talks to.
- Nothing else in the plugin opens a socket.
- **Inward:** nothing. The plugin makes no inbound listener of its own; the plugin API routes are mounted in Hermes's gateway, and what protects them is whatever protects that gateway.
- **Backend → agent:** never. The readers query a backend for display ([Query API](/reference/query-api)); exports do not depend on them.
- **Logs and local store** share the pipeline with the backends, behind the same redaction and the same `capture_*` switches, so the file and a backend hold the same text.
- **Other libraries' spans.** When no OpenTelemetry tracer provider is set in the process, the plugin installs its own as the global one, so spans from other instrumented libraries in the Hermes process (the MCP SDK, for example) go through the same pipeline to the same destinations. `content_capture` does not govern them, and on them only the attribute names in the table above are redacted.

## At rest on the agent host

| File | Path | Permission | Lifetime | Off switch |
|---|---|---|---|---|
| Local store | `$HERMES_HOME/hermes_otel_local.db` plus its `-wal` and `-shm` sidecar files (one store per Hermes home / profile; `HERMES_OTEL_LOCAL_STORE_PATH` moves it) | `0600`, created by the first Hermes process that loads the plugin | 1 000 rows per signal (`local_store.max_rows`), 168 h (`local_store.retention_hours`), 200 host samples. Trimmed rows are deleted, not overwritten: SQLite may keep their bytes in free pages until reused | `local_store: false` |
| Debug log | `$HERMES_HOME/plugins/hermes_otel/debug.log` | `0600` | **no rotation**, deleted by hand | `HERMES_OTEL_DEBUG` unset, or anything but `1` / `true` / `yes` / `on` (the file is not created) |
| A 1.x store left behind | `$HERMES_HOME/hermes_otel_live.db`, if this home ran hermes-otel 1.x | as 1.x left it | 2.0 neither reads nor trims it; it can still hold prompts. Find and delete it with `otel.py old-store` ([the old database](/guides/migrating-to-2#the-old-database)) | — |
| `hermes_otel.yaml` | where you put it (normally `$HERMES_HOME/hermes_otel.yaml`) | your file permissions | until you edit it | — (holds endpoints and any inline credentials) |
| Hermes's own `config.yaml` / `.env` | Hermes's own paths | Hermes's | Hermes's | — (holds the `*_env` values, provider keys) |

The local store holds full prompts in `content_capture: full` (the default) and the same redacted text as a backend. With `local_store: false` and no backend, the plugin registers no hooks (only its bundled query skill) and writes nothing but `debug.log`, if that is on. `debug.log` holds hook timings, span names, token counts, export results, SDK error text and the header names a `headers_helper` printed (credential-looking values masked, others redacted). Treat it as carrying span content: that is why it is `0600` ([Debug logging](/development/debug-logging)). On Windows the `0600` mode does not restrict other accounts; the home directory's own permissions do.

One development switch writes more: `HERMES_OTEL_RECORD_HTTP=<dir>` appends every reader request and the backend's response body to `<dir>/exchanges.jsonl`, with auth headers masked and the file's permissions left at the default. It is off unless you set it.

## Who can read it

- **On the host:** the OS account that runs Hermes, and root. The store and `debug.log` are `0600` and per-profile; a second OS user cannot open them.
- **Hermes Desktop** reads the local store and backends through the plugin API. **The web dashboard** (deprecated by Hermes) mounts the same routes at `/api/plugins/hermes_otel/`; its sign-in is Hermes's dashboard auth. The **query CLI** (`otel.py`) does not use the API: it reads the local store file directly, or queries a backend itself with the credentials in your config ([the observability skill](/skill)).
- **The MCP query server** (optional, [Traces over MCP](/configuration/mcp-query-server)) returns what the backend stores to whatever MCP client you registered it in — for Hermes itself, that puts prompts back into the model's context. A local Jaeger or Tempo has no authentication: anyone who reaches its query port can read every trace.
- **A backend** is the backend's own access model: its API keys, its users, its retention. A collector you run is yours to secure; the repo's compose stacks are development conveniences with default credentials by design.
- **The plugin API is not separately authenticated.** It is as open as Hermes's gateway on the interfaces it binds. Whoever can reach it can read the stored prompts and, through `GET /api/plugins/hermes_otel/settings?reveal=true`, every backend credential in clear. Bind the gateway to loopback or put it behind your proxy if the host is shared.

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
| **Secrets in content** — a key in a prompt, a command or a log line | One redaction pass before the local store and every backend (#653): on spans, the names in `SENSITIVE_ATTRIBUTES` and the status description; on events and log records, the body and every attribute. The redactor is Hermes's `agent.redact` plus the plugin's own key/value pass | Pattern-based: a secret of no known shape passes; a masked value keeps a head and tail so it can be identified. The pass fails open: if the redactor raises, the text is exported unmasked. Spans from other libraries are redacted only on those attribute names. `HERMES_REDACT_SECRETS=false` disables the pass |
| **A malicious `headers_helper`** | The command runs without a shell, with the plugin's environment, when the exporter needs headers and when a reader queries the backend; its printed headers go to the request and are logged with credential-looking values masked; it cannot change spans | It is your command with your permissions and can read every variable in the environment, including other backends' keys if they are in the environment. Point it at a minting service and run Hermes with a least-privilege environment |
| **A compromised backend** — it sees every prompt of every turn | Nothing — that is the design. `content_capture: preview` or `off` limits it; per-backend `logs: {events: {content: off}}` narrows events | The backend's own access control and retention; the endpoint's TLS certificate (verify it) |
| **The dashboard exposing prompts and credentials on a shared host** | The plugin API has no authentication of its own; it relies on Hermes's gateway. Its settings route returns backend credentials in clear when asked with `reveal=true` | A shared host or a LAN-bound gateway exposes prompts and those credentials to whoever reaches the gateway; bind to loopback, or put it behind your SSO |
| **Trace-context leakage between turns (the `TRACEPARENT` window)** | The kanban worker takes the dispatcher's trace via `TRACEPARENT`, which the plugin sets in the Hermes process environment from the claim until the worker is spawned, then removes ([Limitations](/reference/limitations#kanban-traces-have-two-edges)) | A command started by a concurrent chat in that window inherits it: one turn's spans nest under another's trace. No content crosses, only parent ids |
| **Log attribution to the wrong user** | A log line gets trace and span ids only from an exact source — the current span, the thread's session tag, or the only session in flight ([Logs](/configuration/logs#where-the-ids-come-from)) | Unattributable lines stay unattributed |
| **A misconfigured TLS trust** | Per-entry `certificate_file`, `client_certificate_file`, `client_key_file` (#469). OTLP/HTTP over `https://` always verifies the certificate | `insecure: true` is a gRPC-only option and means an unencrypted gRPC channel; a wrong CA bundle in `certificate_file` breaks export, not security |
| **Data leaving the host unasked** | No telemetry about the plugin itself; no update check; no discovery of other hosts | The operator runs the network. Egress allow-list to the backend host is sufficient |
| **Denial of the agent loop by the plugin** | Hook callbacks never raise into the loop and never block a call; exports run on their own threads | At the end of a turn the hook waits for the flush, at most `force_flush_wait_ms` (1 500 ms by default; `force_flush_wait_ms: 0` removes the wait), and the local store commits on the hook's thread. A slow backend therefore costs each turn up to that wait, not more |

## Questionnaire-ready FAQ

**Does the plugin phone home?**
No. Its exports go to the endpoints of your configured backends, with one probe of each endpoint at startup that you can turn off (`probe_backends: false`). Its readers query those same backends when you open them, on the backend's query port, which can differ from the export port. To price a call it asks Hermes's cost estimator, which may fetch the provider's price list. A turn with no backend configured opens no socket from the plugin; `tests/integration/test_no_outbound.py` asserts it for the hooks and the export pipeline. There is no update check, no crash reporting, no vendor callback.

**Can content be disabled entirely?**
On everything the plugin itself records, yes: `content_capture: "off"`, `capture_tool_command: false`, `capture_tool_target: false`, `capture_error_message: false`. Then no prompt, response, tool argument, tool result, command, path, URL or error text is on the plugin's spans or events, in the local store or at a backend; structure, timings, token counts, model names, tool names and outcomes, and metrics stay. Three things sit outside those switches: forwarded Python log records (`logs.capture`, off by default, redacted but not content-gated), events when `logs.events.content` is set to `full` or `preview` explicitly (leave it at `inherit` or `off`), and spans other instrumented libraries emit in the Hermes process. See [Privacy mode](/configuration/privacy).

**Is data encrypted in transit?**
With an `https://` endpoint, yes: TLS through the OpenTelemetry SDK's HTTP client, certificate always verified, with optional mTLS per entry. Every hosted backend type in this repo uses `https://`. A plain `http://` endpoint (a local collector) is not encrypted, and neither is a gRPC entry with `insecure: true`.

**Is data encrypted at rest?**
The local store is a plain SQLite file (`0600`); it is not encrypted by the plugin. Use an encrypted home / volume, or turn it off and read from a backend.

**Where are credentials stored?**
In `hermes_otel.yaml` (inline `api_key:` etc.) or the environment: the variable named by a `*_env:` field, the backend type's standard variables, or a `${VAR}` reference in the file. A provider key used for pricing is fetched from Hermes's own store at the moment of the call. The plugin adds no key store of its own. Credential values never become span attributes, metric labels, log records or local store rows. The plugin API can return them in clear to whoever reaches it (`settings?reveal=true`).

**What is retained, and for how long?**
Locally: 1 000 rows per signal and 168 hours in the local store (both configurable), and `debug.log` until you delete it. A store left by hermes-otel 1.x (`hermes_otel_live.db`) is not trimmed by 2.0; `otel.py old-store --delete` removes it. A 1.x opt-out or limit (`dashboard_live: false`, `dashboard_live_retention_hours`) still applies in 2.0. A backend keeps what its plan keeps.

**Which data can carry personal data?**
Anything under [Personal data](#personal-data): message content, tool arguments/results, tool commands and paths, error text, approval and human-input text, kanban and sub-agent text, forwarded log bodies, and the sender id when `capture_sender_id: true`.

**Can the plugin read other files or the Hermes config?**
It reads `hermes_otel.yaml` (or the file `HERMES_OTEL_CONFIG` names, or the older `plugins/hermes_otel/config.yaml`), its own `plugin.yaml`, and the Hermes config for the default model name and for the provider entry that prices a call. It reads the PEM files an entry's `certificate_file`, `client_certificate_file` and `client_key_file` (or the SDK's `OTEL_EXPORTER_OTLP_*CERTIFICATE` / `*CLIENT_KEY` variables) name. With `relay_config` on it reads NeMo Relay's `plugins.toml`. It writes the local store and `debug.log`. It runs three kinds of command: the `headers_helper:` you name; `rocm-smi`, when `host_metrics` is on and the host has an AMD GPU; and `hermes mcp add` / `hermes mcp remove`, only when you run `otel.py mcp --apply`.

**Does it change what Hermes does?**
It does not change a model call, a tool call or an answer: hook callbacks never raise into the loop and never block a call. It does have side effects in the Hermes process. The kanban claim hook sets `TRACEPARENT` in the process environment until the worker is spawned. The `OTEL_EXPORTER_OTLP_*HEADERS` variables are removed from the environment while exporters are built, then restored. Where Hermes offers the hook, outbound MCP requests get a `traceparent` header. `discovery_prompt: true` (off by default) adds a section to the system prompt. The plugin installs the process-wide OpenTelemetry tracer and meter providers when none is set. At the end of a turn the hook waits up to `force_flush_wait_ms` for the flush.

**Is there a compliance certificate or audit?**
No. Apache-2.0 source; the pipeline is in `hermes_otel/pipeline.py`, redaction in `hermes_otel/redaction.py`, and CI runs the Hermes plugin security scanner on every push and pull request (`scripts/scan_plugin_artifact.py`). Report a vulnerability privately per [SECURITY.md](https://github.com/briancaffey/hermes-otel/blob/main/SECURITY.md).

## See also

- [Privacy mode](/configuration/privacy) · [Conversation capture](/configuration/conversation-capture) · [Logs and events](/configuration/logs#what-never-leaves-the-machine)
- [Local store](/configuration/local-store) · [Debug logging](/development/debug-logging) · [Short-lived credentials](/configuration/short-lived-credentials)
- [Limitations](/reference/limitations) · [Span attributes](/reference/span-attributes) · [Query API](/reference/query-api) · [Traces over MCP](/configuration/mcp-query-server)
