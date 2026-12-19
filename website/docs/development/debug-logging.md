---
sidebar_position: 8
title: "Debug logging"
description: "Turn on HERMES_OTEL_DEBUG=true for hook firings, span start/end, token counts, export results and the SDK's export errors in a dedicated log file."
---

# Debug logging

Without debug mode the plugin logs a few startup lines through Hermes's logger: one per backend, whether each backend answered the startup probe, the content-capture mode and the hook count. Debug mode adds a detailed log file.

## Enabling

Set `HERMES_OTEL_DEBUG=true` in `$HERMES_HOME/.env` and restart Hermes. Hermes loads `.env` over the shell, so an `export` in the shell has no effect when `.env` sets the variable ([Environment variables](/configuration/environment-variables)).

The log file is:

```
$HERMES_HOME/plugins/hermes_otel/debug.log     # ~/.hermes/plugins/hermes_otel/debug.log by default
```

- The file is owner-only (`0600`), because span lines can contain prompt and tool content.
- It is append-only and never rotated. Delete it when you are done.
- It is opened once per process and closed when the tracer shuts down.

## What gets logged

Lines have no timestamps and no levels. They are in the order things happen.

**Hook firings and span lifecycle.** Indented lines belong to the hook above them:

```text
on_session_start fired: session=s1, platform=api_server
start_span: invoke_agent hermes.session (key=session:s1, kind=agent)
start_span: hermes.turn (key=turn:s1, kind=chain)
pre_api_request fired: model=gpt-4, provider=openai, session=s1
start_span: hermes.logical_llm_call (key=logical:s1, kind=chain)
start_span: chat gpt-4 (key=api:api1, kind=llm)
post_api_request fired: model=gpt-4, finish=tool_calls
  ending span: key=api:api1, usage={'prompt_tokens': 200, 'output_tokens': 30, 'total_tokens': 230, 'cache_read_tokens': 50}
  chat span ended: status=ok, tokens=230
pre_tool_call fired: tool=bash
start_span: execute_tool bash (key=bash:tool1, kind=tool)
post_tool_call fired: tool=bash
  span ended: status=ok, outcome=completed
on_session_end fired: session=s1, completed=True, interrupted=False
end_span: key=turn:s1
end_span: key=session:s1
```

**Export results.** One line per batch that a span or log exporter sends: the backend, the batch size and the SDK's result.

```text
export Phoenix: 12 span(s) -> SUCCESS
export Langfuse: 1 span(s) -> FAILURE
export SigNoz logs: 4 record(s) -> SUCCESS
```

**The SDK's warnings and errors**, copied from the `opentelemetry` loggers. The reason for a `FAILURE` is here:

```text
[sdk] opentelemetry.exporter.otlp.proto.http.trace_exporter ERROR: Failed to export span batch code: 404, reason: Not Found
```

Metric batches have no `export …` line. A failing metrics endpoint shows here as `Failed to export metrics batch …`.

**Startup and credential lines.** The reachability probe per backend (`[hermes-otel] ✓ Phoenix reachable at localhost:6006/v1/traces (HTTP 401, 2 ms)`, `⚠ … /v1/traces answered HTTP 404 … check the endpoint path`, or `⚠ … unreachable at …`). For an entry with a `headers_helper`, one line per run that names the headers it printed. Values that look like credentials are masked.

**Fail-open reports.** A hook that raised is caught and logged as `<hook> failed open: <exception>`. The same failure is also logged once at WARNING on the `hermes_otel` logger.

## What is not in the file

- **No HTTP bodies or header values.** A header whose name or value looks like a credential is masked whole; other values go through the redactor.
- **No prompt, tool-argument or tool-result text.** Hook lines carry tool names, model names, ids, statuses and token counts. User text can appear only inside an exception message from a hook that failed open.
- **No queue depths.** When the SDK's batch queue overflows, the SDK logs a warning, which appears as an `[sdk] … WARNING` line.

## Typical problems

### Spans do not reach the backend

Run one turn and `tail -f` the log. Check, in this order:

1. `<hook> fired:` lines. None means the plugin is not registered (`hermes plugins list`).
2. `start_span:` and `end_span:` lines. Spans are created and closed.
3. `export <backend>: … -> SUCCESS`. The batch left the process and the backend accepted it. A `FAILURE` comes with an `[sdk] … ERROR` line: `404` or `405` means a wrong endpoint path; `401` means wrong credentials.
4. No `export` line after the turn ended: the batch is not sent yet. The processor flushes at `on_session_end` when `force_flush_on_session_end` is on, else every `span_batch_schedule_delay_ms`.

### Wrong parent/child nesting

Follow the `start_span:` lines. The key names the span (`session:`, `turn:`, `logical:`, `api:`, or the tool name), and the order shows which span was open when the next one started. A missing `end_span:` line usually means an error path skipped a `post_*` hook.

### Token counts are zero

Find the `ending span: key=api:…, usage={...}` line under `post_api_request`. An empty or missing `usage` means the provider returned no usage data. That is not a plugin bug.

## Cost

A debug line is a buffered write to one open file. Measured with `timeit` over 20 000 lines: about 2.4 µs per line with debug on, about 40 ns per call with it off. A busy turn writes a few hundred lines.

## Disabling

Remove `HERMES_OTEL_DEBUG` from `.env` (or set it to `false`) and restart Hermes. The file stays until you delete it.
