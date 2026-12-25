---
sidebar_position: 2
title: "Privacy mode"
description: "content_capture: off records no prompts, responses, tool arguments or tool results while keeping structural metadata."
---

# Privacy mode

By default (`content_capture: full`) the plugin records the user's message, the model's response, tool arguments and tool results, including the complete prompt and response on every `chat` span. Turn this off when content must not leave the machine.

## The switch

```yaml
content_capture: "off"
```

or `HERMES_OTEL_CONTENT_CAPTURE=off`.

| Value | Records |
|---|---|
| `full` (default) | Complete prompts and responses on `chat` spans, plus previews |
| `preview` | Previews clipped to `preview_max_chars` (1200), no complete prompts or responses |
| `off` | No content |

`capture_previews: false` is an older spelling of `off`.

In `preview` and `full`, a clipped preview ends with `...` and carries `hermes.preview.<input|output>.truncated = true` and `.original_chars`.

## What `off` removes

These attributes are **never set**. They are not set and then redacted, so no reader can recover them.

| Span | Attributes |
|---|---|
| `chat` | `gen_ai.input.messages`, `gen_ai.output.messages`, `gen_ai.system_instructions`, `input.value`, `output.value` |
| `hermes.turn`, `invoke_agent hermes.session` | `input.value` (user message), `output.value` (response) |
| `execute_tool` | `input.value` (arguments), `output.value` (result) |
| `hermes.approval` | `hermes.approval.command`, `hermes.approval.description` |
| Sub-agent sessions | Goal and summary previews |
| Any | The conversation history JSON of [conversation capture](/configuration/conversation-capture) |

What stays: the span tree, timings, tool names and outcomes, token counts, model, provider, finish reason, the turn summary, approval decisions and wait times, and all metrics.

At startup the plugin logs:

```text
[hermes-otel] ⚠ content_capture=off — prompts, tool I/O and responses are not recorded
```

## Tool commands, targets and error text {#tool-commands-targets-and-error-text}

`content_capture: off` does **not** remove three kinds of text, because they make a trace debuggable: the shell command (`hermes.tool.command`), the file path or URL (`hermes.tool.target`) and error text. They pass through secret redaction and are clipped to 500 characters. They can still name a customer or quote their data. Three settings remove them, in any `content_capture` mode:

```yaml
capture_tool_command: false    # HERMES_OTEL_CAPTURE_TOOL_COMMAND
capture_tool_target: false     # HERMES_OTEL_CAPTURE_TOOL_TARGET
capture_error_message: false   # HERMES_OTEL_CAPTURE_ERROR_MESSAGE
```

| Setting (default `true`) | `false` removes |
|---|---|
| `capture_tool_command` | `hermes.tool.command` on tool spans, `hermes.turn.tool_commands` on `hermes.turn` |
| `capture_tool_target` | `hermes.tool.target` on tool spans, `hermes.turn.tool_targets` on `hermes.turn` |
| `capture_error_message` | `error.message`, `exception.message`, `exception.stacktrace` (attributes and the `exception` event), the span status description, and the error text in the `hermes.api.error` event body |

What stays: tool names, `hermes.tool.outcome`, `error.type`, `exception.type`, the HTTP status code, the `ERROR` status, tokens, cost, timings, model and session identity.

The text is removed in the one pass every finished span goes through before the local store and every backend, and from [events](/configuration/logs) before they are emitted. If that pass fails for a span while a setting is `false`, the span is dropped.

With all three `false` and `content_capture: "off"`, no prompt, response, tool argument, tool result, command, path, URL or error text is on any span or event. The startup log adds:

```text
[hermes-otel] ⚠ not recorded: tool commands, tool targets, error messages
```

`disable_spans: [tool]` is not a substitute: `hermes.turn` keeps the roll-ups.

## Secrets in span content

Whatever `content_capture` lets through is redacted before it leaves the process, on every span, for every backend and in the local store.

| Part | Behaviour |
|---|---|
| Redactor | Hermes's own `agent.redact` when running inside Hermes. Otherwise a built-in set: key prefixes (`sk-…`, `ghp_…`, `AKIA…`), `Bearer` / `Basic` credentials, `Authorization`, `x-api-key`, `password=` assignments, and the password in `scheme://user:password@host`. |
| Key/value pass | Runs after the redactor. Catches pairs in free text: `password=…`, `Password: …`, `api_key: …`, `client_secret = "…"`, `?token=…`, `x-api-key: …`. |
| Bearer / Basic pass | Runs after the redactor. Catches `Bearer <token>` and `Basic <base64>` anywhere in text, not only in an `Authorization` header. A Bearer value counts as a token when it has 8 or more characters and mixes letters and digits, or has an unbroken run of 20. A Basic value counts when it decodes to `user:password`. This pass leaves phrases such as "Bearer authentication" alone; the built-in set, used outside Hermes, masks them too. |
| Switch | `security.redact_secrets: false` or `HERMES_REDACT_SECRETS=false` turns all of them off. This is the same switch Hermes uses for its own logs. |
| Attributes | The free-text attributes in `SENSITIVE_ATTRIBUTES` (`hermes_otel/semconv.py`): `input.value`, `output.value`, `gen_ai.*.messages`, `gen_ai.system_instructions`, `gen_ai.tool.call.arguments` / `.result`, `hermes.tool.command` / `.target`, the turn roll-ups, approval, human-input, sub-agent and kanban text, `error.message`, `exception.*` and the status description. Ids, model names, counts and enums are never changed. |
| JSON | A JSON value is parsed and redacted string by string, so it stays valid JSON. A value under a credential-like key (`{"api_key": "…"}`) is always checked. |
| Previews | Text longer than its preview limit is redacted before it is cut, so a cut cannot hide a secret. Commands, paths, URLs and error text, cut at 500 characters, work the same way. |

How the key/value pass decides:

- The key must be a whole word. `db_password` counts. `max_tokens`, `token_count` and `keyboard` do not.
- These values are left as written: literals and type names (`true`, `null`, `str`), references and expressions (`$VAR`, `${X}`, `get_token()`, `self.password`, `<your key>`), and an unquoted lower-case word after a spaced separator (`password = password_input`).
- A password-like key masks any other value. `token`, `secret` and `*_key` mask only an opaque value: eight or more characters that mix letters with digits or case.

**Limits.** Redaction matches patterns. Personal data, internal hostnames and secrets with no known shape still pass. Only `content_capture: off` guarantees that prompt and tool text stays on the machine. Only the [three settings above](#tool-commands-targets-and-error-text) guarantee it for commands, targets and error text.

**Cost.** The pass runs once per finished span, shared by the local store and all backends. With Hermes's redactor on a `chat` span with both attribute conventions, it measured about 6 ms at 30 KB of content, 23 ms at 120 KB and 180 ms at 0.9 MB. A span with no content attributes costs nothing. A value longer than its preview limit is also redacted before the cut, only as far as the preview reaches plus 4,096 characters: 2 to 8 ms per value at the default 1,200 characters, whatever its size.

## Provider keys {#provider-keys}

The plugin exports no credential. It asks Hermes for one only to price a call:

1. It finds the `providers:` entry in Hermes's config with the same scheme, host and port as the call.
2. It asks Hermes's `agent.secret_scope.get_secret` for the secret that entry's `key_env` names. In a gateway with several profiles, Hermes returns only the serving profile's key.
3. It passes the key to Hermes's `estimate_usage_cost`, which sends it as the bearer token of a `GET` to that endpoint's `/models`.

A different host, port or scheme gets no key. On a Hermes build without `get_secret`, the call is priced with no key. The key never becomes an attribute, label, log record or local store row. See [cost limitations](/reference/limitations#cost-is-hermess-estimate-and-only-when-hermes-has-a-price).

## Logs and events

Both log switches are off by default. When on:

- **Forwarded log records** (`logs.capture`) are not filtered by privacy mode. Secrets are redacted, and Hermes's internal record attributes (`hermes_home`, `session_tag`) are dropped. Other text passes; narrow it with `logs.exclude_loggers`, `logs.logger_levels` or `logs.only_in_turn`.
- **Events** (`logs.events.enabled`) follow privacy mode through `logs.events.content: inherit`. A backend entry's `logs: {events: {content: off}}` removes content for that backend only.

See [Logs and events](/configuration/logs#what-never-leaves-the-machine).

## Verifying

Run a turn that uses a tool and open the trace. Every `input.value`, `output.value`, `gen_ai.input.messages` and `gen_ai.output.messages` must be **absent**, not empty. Token counts and tool names must still be there. Check the startup log for the banner above.

## See also

- [Data handling and threat model](/reference/data-handling): the inventory of every content attribute from `semconv.py`, what rests on the host, who can read it, the threat model and the questionnaire FAQ.
- [Conversation capture](/configuration/conversation-capture) · [Logs and events](/configuration/logs#what-never-leaves-the-machine) · [Local store](/configuration/local-store)
