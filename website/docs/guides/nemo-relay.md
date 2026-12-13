---
sidebar_position: 4
title: NeMo Relay and hermes-otel
description: "How NVIDIA NeMo Relay's OpenTelemetry export from Hermes Agent compares with hermes-otel: span trees, names, kinds, tokens, logs, metrics, redaction, what each one misses, how to run both, and how Relay data looks in the hermes-otel Dashboard and Desktop pages."
---

# NeMo Relay and hermes-otel

Hermes Agent ships with [NVIDIA NeMo Relay](https://hermesagent.com/docs/integrations/nemo-relay), which can export OpenTelemetry on its own. hermes-otel is a Hermes plugin that does the same job from lifecycle hooks. The two overlap, and they can run in the same process. This page says what each one sends, where they differ, and which to pick.

The numbers come from one experiment on 2026-12-13: 28 scripted scenarios (35 turns) run once through a single Hermes process with both enabled, so both saw the same model calls. Hermes was at commit `0d1146454c1`, NeMo Relay 0.11.1, hermes-otel 1.34.0, the model an NVIDIA-hosted Nemotron. Traces went to Phoenix and OpenObserve, logs and metrics to OpenObserve. The scripts and the results file are in [`experiments/nemo-relay`](https://github.com/briancaffey/hermes-otel/tree/main/experiments/nemo-relay).

## In short

| | hermes-otel | NeMo Relay |
|---|---|---|
| What it is | A Hermes plugin, written in Python, on the lifecycle hooks | A core Hermes dependency (Rust runtime) that wraps turns, model calls and tools |
| Turned on by | `hermes plugins install` and `hermes_otel.yaml` | A Relay `plugins.toml` named by `HERMES_NEMO_RELAY_PLUGINS_TOML` |
| Scope of one config | Per profile | Per process: the first agent's config applies to every profile it hosts |
| Trace conventions | OpenInference and GenAI attributes on the same span | One convention per endpoint: `openinference`, `gen_ai` or `full` |
| Metrics | 28 instrument families in the run | 1 (`gen_ai.client.operation.time_to_first_chunk`) |
| Logs | Hermes's Python log lines, plus opt-in structured events | One record per streamed chunk (`llm.chunk`), plus a few marks |
| Session id on spans | `session.id` and `gen_ai.conversation.id` | None in this run |
| Secret redaction by default | API-key patterns redacted | None unless the `pii_redaction` component is configured |
| A UI for the data | Dashboard tab and Desktop page, reading back from 20+ backends | None; use the backend's own UI |
| Other outputs | Local live store (SQLite) | ATOF event file, ATIF trajectories |

## The span tree

The same turn (one tool call) from each:

```text
hermes-otel                               NeMo Relay (gen_ai endpoint)
agent                                     invoke_agent hermes.session
└─ llm.<model>                            └─ hermes.turn
   ├─ api.<model>                            ├─ hermes.logical_llm_call
   ├─ tool.terminal                          │  └─ chat <model>
   └─ api.<model>                            ├─ execute_tool terminal
                                             └─ hermes.logical_llm_call
                                                └─ chat <model>
```

Relay's `openinference` endpoint sends the same tree with other names: `hermes.session`, `hermes.turn`, `hermes.logical_llm_call`, `openai.chat_completions`, and tools under their plain name (`terminal`).

| | hermes-otel | NeMo Relay |
|---|---|---|
| Spans in the run (OpenObserve) | 268 | 354 |
| Spans for a one-tool turn | 5 | 7 |
| Depth | 3 (6 with a sub-agent) | 4 |
| Root span | `agent` (one per turn), `cron` for cron runs | `hermes.session` (one per session object) |
| OTel span kind | `INTERNAL` on all 268 | `CLIENT` on the 108 model calls, `INTERNAL` on the rest |
| Span status | OK 260, ERROR 8 | UNSET 183, OK 165, ERROR 6 |
| Extra span types | `subagent.<role>`, `skill.<name>`, `approval.<pattern>`, `cron` | none |

Things that follow from the shape:

- **A gateway session with two turns** is two traces in hermes-otel and one trace in Relay, because Relay's root is the session. Three turns of a resumed CLI session were three traces in both.
- **Where a turn came from** is `hermes.turn.trigger` in hermes-otel and `hermes.execution_surface` in Relay (`cli`, `api_server`, `subagent`, `cron`).
- **Auxiliary model calls** (titles, compression) sit under the turn in Relay with `hermes.call_role` set to `auxiliary:<task>`. hermes-otel marks them `hermes.query_source=auxiliary`; in this run three compression calls arrived as one-span traces outside their turn.

## Model calls and tokens

Token counts on the model-call spans matched exactly in 24 of the 28 scenarios (for example 7,474 input tokens on both sides for a plain chat). The four that differ:

| Scenario | hermes-otel calls / input tokens | Relay calls / input tokens | Why |
|---|---|---|---|
| One sub-agent | 7 / 54,230 | 4 / 32,825 | Relay has the child session and turn spans but not the child's model calls |
| Two sub-agents | 6 / 44,641 | 2 / 16,383 | Same |
| Approval scenario | 4 / 17,539 | 3 / 17,212 | One auxiliary call absent from Relay |
| Compaction attempts | 28 / 447,906 | 28 / 442,756 | Not explained |

If you delegate to sub-agents and bill or budget from telemetry, check this before relying on Relay's totals.

Attributes differ in detail. Relay's GenAI model-call span carries `gen_ai.tool.definitions`, `gen_ai.request.max_tokens` and `gen_ai.response.time_to_first_chunk`, which hermes-otel does not send. Relay reports `gen_ai.provider.name=openai` for an NVIDIA endpoint (the wire protocol), with the real provider in `hermes.provider`; hermes-otel reports `nvidia`. The tool-call finish reason is `tool_call` in Relay and `tool_calls` in hermes-otel.

## Errors

- A failed tool call (`cat` on a missing file): hermes-otel marks the tool span `ERROR`. Relay marked nothing.
- A model that does not exist: both mark the three failed attempts; hermes-otel also marks the turn (`agent`) as failed.

## Logs

| | hermes-otel | NeMo Relay |
|---|---|---|
| Records in the run | 1,432 | 6,069 |
| Size | 1.4 MB | 4.9 MB |
| With a trace id | 501 | 6,069 |
| What they are | Hermes's Python log lines by logger | `llm.chunk` (6,064), `compaction.attempt` (4), `skill.load` (1) |

Relay's logs are the model's stream, one record per chunk. hermes-otel's are the agent's own log lines. With `logs.events.enabled: true`, hermes-otel also emits structured events: `gen_ai.client.inference.operation.details`, `hermes.tool.call`, `hermes.turn.start`, `hermes.turn.end`, `hermes.session.finalize`, `hermes.subagent.start` and `hermes.subagent.stop`.

## Metrics

Relay sent one metric, `gen_ai.client.operation.time_to_first_chunk`. hermes-otel sent 28 families, among them `gen_ai.client.token.usage`, `gen_ai.client.operation.duration`, `gen_ai.execute_tool.duration`, and `hermes.*` counters for sessions, tool duration, sub-agents, skills, approvals, retries, prompt cache and cost. A token or cost dashboard built on metrics needs hermes-otel, or metrics derived from Relay's spans in the backend.

## Prompts, responses and secrets

Both send complete prompts and responses when asked to (`content_capture: full`; Relay's `enable_full_payloads`).

A prompt in the run held a made-up API key and a made-up `password=` value. hermes-otel's export had the key redacted everywhere and the password in clear. Relay's export had both in clear. Relay has a `pii_redaction` component; it was not configured in this run, so this compares the defaults.

## Reading Relay data in the hermes-otel UI

The [Dashboard tab](/dashboard) and the [Desktop page](/desktop) read from a backend through an adapter, so they can show spans that hermes-otel did not write. Pointing a backend entry at Relay's stream or project is enough:

```yaml
# hermes_otel.yaml
backends:
  - type: openobserve
    name: nemo-relay-openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    user: root@example.com
    password_env: OPENOBSERVE_PASSWORD
    stream_name: nemorelay      # the stream Relay's traces go to
    logs_stream: nemorelay
```

![A NeMo Relay trace open in the Hermes Desktop OpenTelemetry page](/img/nemo-relay/desk-relay-oo-trace.jpg)

What worked and what did not, with Relay data as the source:

| View | Result |
|---|---|
| Trace list | Lists every trace with duration, span count and status. No prompt preview, no model, and `0 tok` on every row |
| Waterfall | Correct tree and timings. Token counts show on each model-call row |
| Span inspector | Name, duration, status and the raw attributes. No input/output panes, and every span has kind `other` |
| Sessions | Empty: Relay's spans carry no session id |
| Metrics | Shows whatever is in the backend's metric streams. On OpenObserve the view is not filtered by service, so it showed hermes-otel's metrics under the Relay source |
| Logs | Rows load with time, level and trace id, but the message column is blank for `llm.chunk` records |

The same turn written by hermes-otel, for comparison:

![The same scenario written by hermes-otel](/img/nemo-relay/desk-hotel-oo-trace.jpg)

The gaps are on the hermes-otel side: the adapters and the UI look for hermes-otel's names and its roll-up attributes on the root span. Relay does not put totals on the root.

One more thing seen in the run: 11 of Relay's 34 traces had fewer spans in Phoenix than in OpenObserve (in one case 4 against 11), sometimes without the root. hermes-otel's counts were the same on both backends. The cause was not found.

## Running both

They do not conflict: both were enabled for the whole run and every turn was recorded by both. Three things to know:

- Keep them apart in the backend. Give Relay its own `service_name` and its own Phoenix project or OpenObserve stream. hermes-otel reports `service.name=hermes-agent`.
- Do not set `OTEL_EXPORTER_OTLP_ENDPOINT` (or the per-signal forms) in the environment. Relay adds a GenAI exporter of its own when it sees them. `OTEL_EXPORTER_OTLP_HEADERS` makes Relay skip the endpoints in its file.
- You pay twice: two exporters, and in Relay's case a log record per streamed chunk.

A minimal Relay file for Phoenix and OpenObserve:

```toml
# plugins.toml, named by HERMES_NEMO_RELAY_PLUGINS_TOML in the profile's .env
version = 1

[[components]]
kind = "observability"
enabled = true

[components.config]
version = 4

[components.config.opentelemetry]
enabled = true

# Phoenix: OpenInference names
[[components.config.opentelemetry.endpoints]]
type = "openinference"
endpoint = "http://localhost:6006/v1/traces"
transport = "http_binary"
service_name = "hermes-relay"

[components.config.opentelemetry.endpoints.resource_attributes]
"openinference.project.name" = "hermes-relay"

# OpenObserve: GenAI names
[[components.config.opentelemetry.endpoints]]
type = "gen_ai"
endpoint = "http://localhost:5080/api/default/v1/traces"
transport = "http_binary"
service_name = "hermes-relay"

[components.config.opentelemetry.endpoints.header_env]
"Authorization" = "OO_BASIC"      # an env var holding "Basic <base64 user:password>"

[components.config.opentelemetry.endpoints.headers]
"stream-name" = "nemorelay"
```

`hermes doctor` has a "NeMo Relay Plugins" section that says whether the file was found and applied.

## Which to use

- **Use hermes-otel** when you want metrics, session grouping, sub-agent and skill spans, approvals, cost, redaction of API keys by default, per-profile configuration, or the Dashboard and Desktop pages.
- **Use NeMo Relay** when you already use Relay for its other features (ATOF and ATIF output, its middleware), want standard GenAI span names and `CLIENT` kind out of the box, or want the model's stream chunk by chunk.
- **Use both** when you want Relay's event file or stream logs next to hermes-otel's traces and metrics. Send them to separate projects.

## Not covered by the experiment

- Context compaction did not complete in any attempt, and no turn reached an approval prompt, so neither is compared here.
- MCP tools and the kanban board were not exercised.
- Relay's `full` endpoint type, its `pii_redaction` component and ATIF output were not run.
- Each scenario ran once, against one model.
