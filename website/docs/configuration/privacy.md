---
sidebar_position: 5
title: "Privacy mode"
description: "content_capture: off records no prompts, responses, tool arguments or tool results while keeping structural metadata — for shared deployments where content can't leave the process."
---

# Privacy mode

Some of the plugin's most useful telemetry is also the most sensitive: the user's message, the tool arguments, the tool result, the model's response. By default (`content_capture: full`) all of it is recorded, including the complete prompt and response on every `chat` span (one per provider call). In shared deployments (company production, multi-tenant hosting, anywhere the agent handles data that must not leave the process), you need to stop that at the source.

Privacy mode is one setting that does it.

## The switch

```yaml
# config.yaml
content_capture: "off"
```

Or via env var:

```bash
export HERMES_OTEL_CONTENT_CAPTURE=off
```

`capture_previews: false`, the pre-1.11 spelling, still works and means the same thing. The middle setting, `content_capture: preview`, keeps clipped previews (1,200 characters by default) but drops the complete prompts and responses that `full`, the default, records on `chat` spans.

## What gets suppressed

When `content_capture: off`:

- The complete request and response on `chat` spans (`gen_ai.input.messages`, `gen_ai.output.messages`, `gen_ai.system_instructions`, `input.value`, `output.value`)
- `input.value` on `hermes.turn` and the session span (user message)
- `output.value` on `hermes.turn` and the session span (assistant response)
- `input.value` on `execute_tool` spans (tool args)
- `output.value` on `execute_tool` spans (tool result)
- `hermes.approval.command` / `hermes.approval.description` on `hermes.approval` spans (the command awaiting human approval)
- The goal and summary previews on sub-agent session spans
- The conversation-history JSON when [conversation capture](/configuration/conversation-capture) is also enabled

These attributes are **never set** on the span — not "set and then redacted". A reader can't pull them back out.

## What still flows

Everything that isn't user-originated content:

- Span tree (parent/child relationships)
- Span timings (start / end / duration)
- Tool names and outcomes (`tool.name`, `hermes.tool.outcome`)
- Tool commands, tool targets and error text, unless you [switch them off](#tool-commands-targets-and-error-text)
- Token counts (`gen_ai.usage.*`, `llm.token_count.*`)
- Model name, provider, finish reason
- Per-turn summary (tool count, skill count, API call count, final status)
- Approval decisions and wait times (`hermes.approval.choice` / `.granted` / `.timed_out` / `.duration_ms`, `hermes.approval.pattern_key`) — the *outcome* of an approval flows even when the command text is suppressed
- Metrics (all of them — counters and histograms)

So you still get a useful operational view: how many tools ran, which tools they were, how long each took, how many tokens the model burned, and whether the turn completed or timed out. You just don't see the message content.

## Startup banner

When privacy mode is active, the plugin prints a one-line banner so it's not a silent setting:

```text
[hermes-otel] ⚠ content_capture=off — prompts, tool I/O and responses are not recorded
```

If you ever see tool args or user messages in the backend UI that you didn't expect, double-check the banner is present.

## Tool commands, targets and error text {#tool-commands-targets-and-error-text}

`hermes.tool.command` (the shell command passed to `bash`-family tools), `hermes.tool.target` (the file path or URL passed to `read_file`, `web_extract`, etc.) and the text of an error are **not** suppressed by `content_capture: off`. They are what makes a trace debuggable, they are clipped to 500 characters, and they pass through secret redaction like the content attributes (see below), so `curl -H 'Authorization: Bearer …'` or `export GITHUB_TOKEN=…` leaves the machine masked.

A command line, a path, a URL or an error message can still name a customer or quote their data. Three settings leave that text out, each on its own and in any `content_capture` mode:

```yaml
content_capture: "off"
capture_tool_command: false    # HERMES_OTEL_CAPTURE_TOOL_COMMAND
capture_tool_target: false     # HERMES_OTEL_CAPTURE_TOOL_TARGET
capture_error_message: false   # HERMES_OTEL_CAPTURE_ERROR_MESSAGE
```

| Setting (default `true`) | `false` leaves out |
|---|---|
| `capture_tool_command` | `hermes.tool.command` on tool spans, `hermes.turn.tool_commands` on `hermes.turn` |
| `capture_tool_target` | `hermes.tool.target` on tool spans, `hermes.turn.tool_targets` on `hermes.turn` |
| `capture_error_message` | `error.message`, `exception.message` and `exception.stacktrace` (span attributes and the `exception` span event), the span status description, and the error text in the `hermes.api.error` event body |

What stays: tool names, `hermes.tool.outcome`, `error.type`, `exception.type`, the HTTP status code, the `ERROR` span status itself, tokens, cost, timings, model and session identity.

The text is removed in the plugin's export pipeline, in the one pass every finished span goes through before the dashboard's local store and before each backend's exporter, and from [events](/configuration/logs) before they are emitted. Nothing downstream sees it: not a backend, not the local store file, not the `observability` skill. If that pass fails for a span while something is switched off, the span is dropped instead of exported with the text.

With all three `false` and `content_capture: "off"`, no command line, path, URL, prompt, response, tool argument, tool result or error text is on any span or event. The startup log says so:

```text
[hermes-otel] ⚠ content_capture=off — prompts, tool I/O and responses are not recorded
[hermes-otel] ⚠ not recorded: tool commands, tool targets, error messages
```

`disable_spans: [tool]` is not a substitute: it drops the tool spans but `hermes.turn` keeps the roll-ups.

## Secrets in span content

Whatever `content_capture` lets through is redacted before it leaves the process: on every span, for every backend, and in the dashboard's local store. The redactor is Hermes' own `agent.redact` (the one behind `agent.log`) when the plugin runs inside Hermes, and the plugin's built-in set otherwise (provider key prefixes such as `sk-…`, `ghp_…`, `AKIA…`; `Bearer` / `Basic` credentials; `Authorization`, `x-api-key`, `password=` style assignments; the password in `scheme://user:password@host`). `security.redact_secrets: false` or `HERMES_REDACT_SECRETS=false` turns it off, the same switch Hermes uses for its own logs.

**Key/value secrets.** Either redactor is followed by one more pass for credentials written as a pair in free text: `password=…`, `Password: …`, `api_key: …`, `client_secret = "…"`, `?token=…` in a URL, `x-api-key: …`. Hermes' redactor masks such a pair in a config file or an env assignment but leaves a bare `password=…` in a sentence alone, so a credential a user pasted into a prompt used to reach the export (2.0, #738). The key must be a whole word (`db_password` counts; `max_tokens`, `token_count`, `keyboard` do not). The value is judged by its shape, so prose and code survive: a literal or type name (`true`, `null`, `str`), a reference or expression (`$VAR`, `${X}`, an environment lookup, `get_token()`, `self.password`, `<your key>`), and an unquoted lower-case word after a spaced separator (`password = password_input`, `Password: required`) are left as written. A password-class key masks any other value; `token`, `secret` and `*_key` mask only an opaque-looking one (eight or more characters mixing letters with digits or case). It follows the same switch, and it applies to spans, log records and the local store alike.

**What is redacted.** The free-text attributes listed in `SENSITIVE_ATTRIBUTES` in `hermes_otel/semconv.py`: `input.value` / `output.value`, `gen_ai.input.messages` / `gen_ai.output.messages` / `gen_ai.system_instructions`, `gen_ai.tool.call.arguments` / `.result`, `hermes.tool.command` / `.target`, `hermes.turn.tool_commands` / `.tool_targets`, the approval, human-input, subagent and kanban text, `error.message`, the `exception.message` / `exception.stacktrace` of span events, and the span status description. Ids, model names, counts and enums are never touched.

**JSON stays JSON.** A JSON value (a message list, tool arguments, a tool result) is parsed and redacted string by string, then serialised again only if something was masked, so a backend that renders JSON still can. A value under a credential-shaped key (`{"api_key": "…"}`, `{"password": "…"}`) is redacted with its key in view, so an opaque value without a known prefix is still caught.

**What is not.** Redaction is pattern-based: personal data, internal hostnames and secrets with no recognisable shape still flow. `content_capture: off` is the only guarantee that prompt and tool text never leaves the machine, and the [three settings above](#tool-commands-targets-and-error-text) the only guarantee for commands, targets and error text.

**Cost.** The pass runs once per finished span, shared by the local store and every backend: on the thread that ends the span when the local store is on (the default), otherwise on the export thread. Measured with Hermes' redactor on a provider-call span (1.x `api.*`, now `chat`) carrying both conventions: about 6 ms at 30 KB of content, 23 ms at 120 KB and 180 ms at 0.9 MB (a long `capture_conversation_history`). A span with no content attributes costs nothing.

## Provider keys {#provider-keys}

The plugin exports no credential, and it asks Hermes for one in a single place: pricing. To price a call to an endpoint whose model list needs authentication, it finds the `providers:` entry in Hermes's config with the same scheme, host and port as the call, asks Hermes's own `agent.secret_scope.get_secret` for the secret that entry's `key_env` names, and hands the value to Hermes's `estimate_usage_cost`. The plugin does not read the key from the process environment itself: in a gateway that serves several profiles, Hermes answers with the serving profile's key and never another profile's, and on a Hermes build without that function the endpoint is priced with no key. Hermes sends the key as the bearer token of a `GET` to that endpoint's `/models`, the same request it makes for `state.db`. A different host, another port, or `http` where the entry says `https` gets no key. The key never becomes a span attribute, a metric label, a log record or a local-store row, and privacy mode does not change this lookup. See [cost limitations](/reference/limitations#cost-is-hermess-estimate-and-only-when-hermes-has-a-price).

## Interaction with `preview_max_chars`

`preview_max_chars` (default: 1200) is a separate cap. It clips long previews and ends them with `...`. In `off` mode it does nothing, since there is nothing to clip. In `preview` and `full` mode a clipped preview carries `hermes.preview.<input|output>.truncated = true` and `.original_chars`, so a short-looking value can be told from a clipped one.

## Logs and events

The logs signal is off by default on both of its switches. When on:

- **Forwarded log records** (`logs.capture`) are not filtered by privacy mode: a body is whatever Hermes or a library logged. Secrets are redacted before export with Hermes' own `agent.redact` (the redactor behind `agent.log`) or the plugin's built-in set, and Hermes' host-internal record attributes (`hermes_home`, `session_tag`) never leave. Other sensitive text flows unless the logging application redacts it; narrow with `logs.exclude_loggers`, `logs.logger_levels` or `logs.only_in_turn`.
- **Events** (`logs.events.enabled`) follow privacy mode: `logs.events.content: inherit` means `content_capture: off` puts no prompt, response or tool content on any event, `preview` clips it, `full` sends what the span has. A backend entry's `logs: {events: {content: off}}` removes content for that backend alone, so a SaaS log sink can stay content-free while a local one keeps everything.
- The dashboard's local store holds the same records as the backends, redacted the same way, in a file created owner-only. Spans in the local store are redacted too (see [Secrets in span content](#secrets-in-span-content)).

See [Logs and events](/configuration/logs#what-never-leaves-the-machine) for the measured redaction cost and the attribution rules.

## Verifying

To check privacy mode: run a Hermes turn that uses a tool, then inspect the trace. Every `input.value`, `output.value`, `gen_ai.input.messages` and `gen_ai.output.messages` attribute should be **absent** (not empty: absent). Token counts and tool names should still be there. The dashboard's **Settings** tab also shows the mode in force.

In Langfuse, you'll see observations with empty input/output panels. In Phoenix, the Input/Output panels won't render at all for those spans.
