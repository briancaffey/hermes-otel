---
sidebar_position: 9
title: "Logs and events"
description: "The third signal: Python log records and structured hermes.* / GenAI events, attributed to the turn exactly, redacted, shipped to any OTLP logs backend and the local store."
---

# Logs and events

The logs signal has two switches. Both are **off by default**, and each works without the other.

| Switch | Sends |
|---|---|
| `logs.capture` | Python `logging` records from Hermes's loggers and every library it imports |
| `logs.events.enabled` | The plugin's own structured events: one record per tool call, approval, API error, turn, sub-agent run, model call and more |

One processor runs before every destination. It adds the trace and span ids of the turn the record belongs to, adds the session attributes, drops Hermes's host-internal attributes and redacts secrets. So a log line links to its span in Grafana, SigNoz, OpenObserve and Uptrace, and the local store holds the same record as each backend.

## Configuration

All log settings are under one `logs:` block in `hermes_otel.yaml`:

```yaml
logs:
  capture: true                  # forward Python logging records; off by default
  level: INFO                    # DEBUG, INFO, WARN, ERROR
  attach_logger: null            # null = root logger; or a logger name such as "agent" or "hermes_otel"
  exclude_loggers: [opentelemetry, urllib3, httpx, httpcore, requests, openai,
                    asyncio, hpack, grpc, websockets, charset_normalizer, markdown_it]
  logger_levels: {gateway.config: WARNING}   # per-logger floors
  only_in_turn: false            # drop lines that cannot be tied to a session
  max_attribute_length: 4096     # longest exported string attribute
  batch:
    schedule_delay_ms: 1000
    max_queue_size: 2048
    max_export_batch_size: 512
    export_timeout_ms: 30000
  events:
    enabled: false               # `events: true` is short for `events: {enabled: true}`
    content: inherit             # inherit (follow content_capture) | full | preview | off
    stream_chunks: false         # one llm.chunk event per streamed delta
```

Each key also has a flat field (`capture_logs`, `log_level`, `log_events`, …) and, except `log_logger_levels`, a `HERMES_OTEL_<FIELD>` env var, for example `HERMES_OTEL_CAPTURE_LOGS=true`. If the block and a flat field disagree, the block wins with a warning. The [config schema](/reference/config-schema) lists every field.

`level`, `logger_levels` and `local_store.log_min_level` accept `WARN` or `WARNING`. Stored and exported records use the OTel spellings (`WARN`, `FATAL`).

### Per backend

A backend entry's `logs:` is `true`, `false`, or a mapping. A mapping turns logs on for that backend and narrows the global settings:

```yaml
backends:
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    logs:
      level: WARN                # WARN and above for this backend
      exclude_loggers: [tools]   # added to the global list
      logger_levels: {gateway: ERROR}
      only_in_turn: true
      events: {content: off}     # no content on events for this backend
```

Per-backend settings can only be **stricter**. A wider value logs a warning and the global value stays. Secret redaction is global.

Which backend types accept logs: see [signal support](/backends/overview#signal-support). If no configured backend accepts logs, records still go to the local store, and the startup log says `Logs → local store only`.

### The loop guard

The exporter sends log batches over HTTP with `urllib3`, `requests` and `httpx`. If those loggers were captured, each export would log a line that is exported next, and so on. The default `exclude_loggers` list blocks them, and also the third-party loggers Hermes sets to `WARNING`. If you replace the list, keep `opentelemetry`, `urllib3`, `httpx`, `httpcore` and `requests` in it. To debug the exporter, use `attach_logger: hermes_otel` instead.

## Events

An event is one OTel log record with an `event_name`, emitted on the plugin's own scope (`hermes_otel`). Events do not use Python `logging`, so they work with `logs.capture: false`. They carry the turn's trace context, the session attributes and the same attribute names as the span they mirror. They are redacted like every other record. Metrics stay the totals; an event is the record of one occurrence.

```yaml
logs:
  events:
    enabled: true
    content: inherit
```

`logs.events: true` is the same as `enabled: true`.

`content` controls only the content attributes (`gen_ai.input.messages`, `gen_ai.output.messages`, `gen_ai.system_instructions`, `gen_ai.tool.call.arguments`, `gen_ai.tool.call.result`, `input.value`, `output.value`, the sub-agent goal and summary). `full` keeps what the span has, `preview` clips to `preview_max_chars`, `off` drops them. Ids, counts, statuses and durations always go. Under `content_capture: off` no event has content.

Per backend, `logs: {events: {enabled: false}}` drops events for that backend, and `logs: {events: {content: off}}` removes their content there.

| Event | Emitted on |
|---|---|
| `hermes.turn.start`, `hermes.turn.end` | Turn start and end |
| `hermes.tool.call` | Each tool call |
| `hermes.approval.decision` | Each approval answer |
| `hermes.api.error` | Each failed provider request |
| `hermes.subagent.start`, `hermes.subagent.stop` | Sub-agent runs |
| `hermes.session.finalize` | Session end |
| `hermes.kanban.transition` | Each [kanban board transition](/reference/hooks#kanban-board-transitions) |
| `hermes.auxiliary.call` | Each auxiliary LLM attempt (titling, compression, MoA, vision, …) |
| `gen_ai.client.inference.operation.details` | Each model call: the OTel GenAI inference record |
| `commit` | Each successful `git commit` through the terminal tool (named as opencode-plugin-otel names it) |
| `skill.load` | A skill loaded through a tool call (NeMo Relay's name) |
| `compaction` | A committed compaction (NeMo Relay's name; Hermes reports no skipped or failed attempt) |
| `llm.chunk` | Each streamed delta, only with `stream_chunks: true` (see below) |

Severity, hook and attributes of each event: [log events reference](/reference/log-events). A blocked tool, a denied approval or a blocked kanban card is `WARN`. A failed turn or a non-retryable API error is `ERROR`. `hermes.tool.duration_s` and `hermes.turn.duration_s` exist only on events.

### Stream chunks

The plugin does **not** log each stream chunk by default.

`logs.events.stream_chunks: true` turns it on. It needs `logs.events` on. The plugin then registers Hermes's `on_stream_delta` hook and emits one `llm.chunk` event (`INFO`) per streamed delta.

| Carries | Never carries |
|---|---|
| `hermes.chunk.index` (position in the stream), `hermes.chunk.kind` (`text` or `reasoning`), `hermes.chunk.chars`, `hermes.turn.id`, `hermes.api.iteration`, model, provider | The delta text. Usage, finish reason or choice index per chunk (Hermes does not report them) |

Cost: one log record per delta, so a long answer produces many records. While the switch is off, the plugin does not register the hook, and Hermes queues nothing for it.

### Events in the readers

Hermes Desktop shows an event's name as a badge and can filter to events only or to one event name. `otel.py logs --events-only` and `otel.py logs --event <name>` do the same. Where a backend has no column for the OTLP `event_name`, the adapters filter on the `event.name` attribute the plugin sets on every event.

## Where the ids come from

Hermes logs from its own threads, where the plugin's spans are not the current context. So the plugin attributes each record itself. It never guesses, and it records the method in `hermes.log.attribution`:

| `hermes.log.attribution` | When | Ids used |
|---|---|---|
| `context` | A span was current on the logging thread | The record's own ids |
| `session_tag` | Hermes put its session id on the record, or the record names its session in `hermes.session_id` | The session's innermost open span. Between turns, the latest turn. Before the session's first span, the ids of the session span about to open. |
| `single_session` | Exactly one session has a turn running | That session's innermost open span |
| *(absent)* | Several sessions are active and the line names none | None. A wrong session id is worse than none. |

Hermes sets its session tag only on the agent's turn thread. Tool execution, platform adapters and gateway housekeeping log from other threads, so they depend on the `single_session` tier. On a gateway with several users, those lines stay unattributed.

A correlated record looks like this:

```
{
  body: "tool complete tool=Bash outcome=completed",
  severity_text: "INFO",
  trace_id: "4bf92f3577b34da6...",   # the turn's trace
  span_id:  "00f067aa0ba902b7",       # the innermost open span of that turn
  attributes: {
    "hermes.session_id": "20261003_201501_ab12",
    "gen_ai.conversation.id": "20261003_201501_ab12",
    "hermes.log.attribution": "session_tag",
    "code.function.name": "...", "code.file.path": "...", "code.line.number": 123
  },
  resource: { "service.name": "hermes-agent", "hermes.profile": "default", ... }
}
```

In Grafana, Loki's derived field on `trace_id` opens the Tempo trace, and Tempo's "Logs for this span" runs `{trace_id="<id>"}` against Loki.

## What never leaves the machine

- Hermes puts `hermes_home` and `session_tag` on every record. The processor removes both, and any attribute ending in `.raw_home` or `_home_path`. `session_tag` becomes `hermes.session_id` first.
- Secrets are redacted from the body and every attribute, at any nesting depth, before any destination sees the record. A string under a credential-like map key such as `password` is masked. The redactor is Hermes's `agent.redact` inside Hermes (it honours `security.redact_secrets` / `HERMES_REDACT_SECRETS`), otherwise the built-in set described in [Privacy](/configuration/privacy#secrets-in-span-content).
- Privacy settings: `logs.events.content: inherit` follows `content_capture`. `capture_tool_command`, `capture_tool_target` and `capture_error_message: false` also apply to events and to the `hermes.api.error` body.
- **Forwarded log records are not filtered by privacy mode.** A body is whatever Hermes or a library logged. Secrets are redacted, but other sensitive text passes. Use `exclude_loggers`, `logger_levels` or `only_in_turn: true` to narrow it.

Redaction cost with Hermes's redactor: about 34 µs for a 75-character line, 73 µs per 1 KB, 75 ms per 1 MB of plain text, and up to 580 ms per 1 MB that contains secrets. The built-in set takes 8 µs to 84 µs for the same sizes.

## Startup log

```text
[hermes-otel] ✓ Logs → 2 backend(s), local store (attached to root, level=INFO, events on)
[hermes-otel] ✓ Log events → 2 backend(s), local store (stdlib logs not captured)
[hermes-otel] Logs → local store only (no configured backend accepts OTLP logs: phoenix)
```

| Line | Means |
|---|---|
| `✓ Logs →` | `logs.capture` is on (`events on` when both switches are) |
| `✓ Log events →` | Events only |
| `Logs → local store only` | No configured backend accepts logs |

"Attached to `hermes_otel`" means capture is scoped to that logger, so Hermes's own loggers are not sent. If no line appears, check that `opentelemetry-sdk` is at least 1.35 and that the plugin reads the config file you edited (the About view shows the path).

## How logs fit with the other signals

- Logs, events, traces and metrics share one `Resource` (`service.name`, `service.version`, `hermes.profile`, `global_tags`, `resource_attributes`, `project_name`). `common_attributes` are added to every record. See [Which attributes reach which signal](/configuration/yaml#which-attributes-reach-which-signal).
- Each log-capable backend has its own batch processor, tuned by `logs.batch.*`. A slow backend does not block a fast one.
- Logs are flushed at turn end and at exit, with spans and metrics.
- `hermes -z` disables Python logging for the whole process. While capture is on, the plugin lowers that threshold to just below `level`, so a one-shot run exports logs. Removing the handler restores the threshold.
- On `opentelemetry-sdk` 1.46 and later the plugin uses the `opentelemetry-instrumentation-logging` handler (a declared dependency) instead of the SDK's removed `LoggingHandler`. Nothing else changes.
- One Hermes process can serve several profiles (the desktop app's backend serves all of them). Each profile's copy of the plugin has its own log handler, and takes the records Hermes logged under that profile's home, so a profile's logs go to its own backends and local store.

## Verifying

1. **Local store.** Turn a switch on, run a turn, then run `python3 ${HERMES_SKILL_DIR}/scripts/otel.py logs --since 1h`, or query the file:

   ```bash
   sqlite3 "$HERMES_HOME/hermes_otel_local.db" "select level, json_extract(data,'$.event_name'), trace_id, json_extract(data,'$.attributes.\"hermes.log.attribution\"'), substr(json_extract(data,'$.body'),1,60) from events where kind='log' order by ts desc limit 10"
   ```

   A line logged during a turn has a 32-hex `trace_id` and an attribution value. A line logged between turns has neither.
2. **A backend.** `tests/smoke/test_hermes_openobserve_logs.py` runs a real turn and checks that an attributed record in OpenObserve has a `trace_id` matching a span.
3. **Unit tests.** `tests/unit/test_logs_correlation.py` (ids, attribution, redaction) and `tests/unit/test_log_events.py` (events, content modes, per-backend narrowing).

## See also

- [Log events reference](/reference/log-events): every event, generated from the code.
- [Limitations](/reference/limitations#logs-are-attributed-exactly-or-not-at-all).
