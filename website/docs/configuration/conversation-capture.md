---
sidebar_position: 1
title: "Conversation capture"
description: "content_capture: full (the default), preview or off — what of the prompts, tool I/O and responses lands on spans, and how to see the complete conversation the model saw."
---

# Conversation capture

`content_capture` decides how much conversation content (prompts, tool input and output, responses) the plugin records:

```yaml
content_capture: "full"     # full (default) · preview · off
```

or `HERMES_OTEL_CONTENT_CAPTURE`. Quote `"off"` in YAML for clarity; a bare `off` is read the same way.

| Mode | `chat <model>` spans (one per provider call) | Turn, session, `execute_tool`, `hermes.approval`, sub-agent spans | Use it when |
|---|---|---|---|
| **`full`** (default) | The complete request (system prompt, every message, every tool result) and the complete response, not clipped | Previews clipped at `preview_max_chars` (1200) | You own the backend and want to see what the model saw and said |
| `preview` | No content | Clipped previews | Storage or bandwidth is tight |
| `off` | No content | No content | Content must not leave the machine. See [Privacy mode](/configuration/privacy) |

## What `full` writes

Each `chat` span carries the content once per attribute convention, so OpenInference readers (Phoenix) and OTel GenAI readers (Langfuse and others) both show it:

| Attribute | Content |
|---|---|
| `gen_ai.input.messages`, `input.value` (`application/json`) | The message list: system prompt, history, tool calls and tool results. `input.value` is exactly as sent; `gen_ai.input.messages` is the same list in the [GenAI parts schema](/reference/span-attributes#gen-ai-message-schema). |
| `gen_ai.system_instructions` | The system prompt, only when it is sent apart from the message list (a system parameter, the Responses API `instructions`) |
| `gen_ai.output.messages`, `output.value` | The reply: its text and the tool calls it made |
| `hermes.content.input_chars`, `hermes.content.output_chars` | Sizes, to chart payload growth without parsing |

Calls inside a tool loop are included, so you can see why the model called a tool.

- **The plugin clips nothing.** It reads the raw `request_messages` Hermes sent, not Hermes's shortened copy. If you see a `[truncated N chars]` marker, the value came only through the shortened copy; raise `HERMES_PLUGIN_PAYLOAD_MAX_CHARS` in Hermes's environment.
- **It is large.** Each `chat` span repeats the whole conversation so far, on every backend. The export batch drops to 64 spans per request (`span_batch_max_export_batch_size` overrides). See [Limitations](/reference/limitations#full-content-capture-is-the-default-and-large).

Tool spans carry previews in `full` mode too, because the complete tool result is already in the next `chat` span. MCP tool spans (`mcp_*`) are the exception: in `full` mode they carry their full arguments and result.

## One convention instead of two {#one-convention}

The two copies hold the same messages in two shapes. If your backends read only one convention, keep only that one and store about half as much per `chat` span:

```yaml
content_conventions: "genai"   # genai · openinference · both (default)
```

| Value | `chat` spans carry | For |
|---|---|---|
| `both` (default) | `gen_ai.*.messages` and `input.value` / `output.value` | A mix of backends |
| `genai` | `gen_ai.input.messages`, `gen_ai.output.messages` | OTel GenAI readers (Langfuse, generic OTLP stores) |
| `openinference` | `input.value`, `output.value` and their `*.mime_type` | Phoenix and other OpenInference readers |

Env var: `HERMES_OTEL_CONTENT_CONVENTIONS`. The startup log shows the value in force.

A copy is dropped only where the other holds the same content:

- `gen_ai.system_instructions` stays in every mode.
- In `openinference` mode, a reply with both text and tool calls keeps `gen_ai.output.messages`, because `output.value` holds only the text.
- Other spans, the size attributes, model, usage and finish reason do not change.

The [`gen_ai.client.inference.operation.details` event](/configuration/logs) copies its content from the span, so it follows this setting. Hermes Desktop and `otel.py` read whichever copy a span has.

## Tool definitions {#tool-definitions}

In `full` mode each `chat` span also carries `gen_ai.tool.definitions`: the tools the request offered the model, in NeMo Relay's format. `tool_definitions` (`HERMES_OTEL_TOOL_DEFINITIONS`) sets how much:

| Value | `gen_ai.tool.definitions` holds |
|---|---|
| `names` (default) | `{"type": "function", "name": ...}` per tool |
| `full` | Also `description` and `parameters`. Several KB per span, because every request offers every tool |
| `off` | Nothing |

The list comes from Hermes's shortened copy of the request (`request["body"]["tools"]`). When that copy was over `HERMES_PLUGIN_PAYLOAD_MAX_CHARS`, the attribute is left off.

## Previews

Outside `chat` spans, content is a preview: ANSI codes removed, whitespace collapsed, clipped at `preview_max_chars`. Per-category caps override it: `tool_input_preview_max_chars`, `tool_output_preview_max_chars`, `llm_input_preview_max_chars`, `llm_output_preview_max_chars`. The arguments and result of a tool call (`gen_ai.tool.call.arguments`, `gen_ai.tool.call.result`) keep their line breaks and indentation, so code, diffs and command output stay readable; `input.value` and `output.value` on the same span stay on one line. A clipped preview carries `hermes.preview.input.truncated: true` and `hermes.preview.input.original_chars` (or `output`).

## The conversation on the turn span {#the-turn-on-the-llm-span}

`capture_conversation_history: true` also puts the conversation, as Hermes held it at the start of the turn, on `hermes.turn` (`input.value` as JSON, and `gen_ai.input.messages`).

```yaml
capture_conversation_history: true
conversation_history_max_chars: 40000   # default 20000
```

Over the cap, the oldest whole messages are left out. A leading system message is kept while it fits. One `system` message, `[N earlier messages dropped by hermes-otel]`, takes their place, so the JSON stays valid. The span records `hermes.conversation.dropped_messages: N`. Only a newest message that is alone over the cap is clipped.

With `content_capture: full` this is mostly redundant. Use it for backends where you read the turn span rather than the `chat` spans.

## Older keys

`capture_previews`, `capture_full_prompts` and `capture_full_responses` still work. `capture_previews: false` means `off`. Either full flag `true` means `full`. When `content_capture` is set, it wins, and a conflicting older key logs a warning.
