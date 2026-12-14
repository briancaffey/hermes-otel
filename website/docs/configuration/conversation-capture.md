---
sidebar_position: 6
title: "Conversation capture"
description: "content_capture: full (the default), preview or off — what of the prompts, tool I/O and responses lands on spans, and how to see the complete conversation the model saw."
---

# Conversation capture

One setting decides how much of the conversation content (prompts, tool input and output, responses) the plugin records:

```yaml
# hermes_otel.yaml
content_capture: "full"     # full (default) · preview · off
```

Or `HERMES_OTEL_CONTENT_CAPTURE=full|preview|off`. Quote the value in YAML: a bare `off` is YAML for `false` (the plugin accepts it and reads it as `off`, but `"off"` is clearer).

| Mode | `chat <model>` spans (one per provider call) | `hermes.turn`, session, `execute_tool`, `hermes.approval` and sub-agent spans | Use it when |
|---|---|---|---|
| **`full`** (default) | The complete request as sent to the provider (system prompt, every message, every tool result) and the complete response, unclipped | Clipped previews (`preview_max_chars`, 1200 by default) | You own the backend and want to answer "what did the model actually see and say?" |
| `preview` | No content | Clipped previews, with `hermes.preview.*.truncated` markers when clipped | Storage or bandwidth is tight |
| `off` | No content | No content; names, timings, tokens and status only | Content must not leave the process, see [Privacy mode](/configuration/privacy) |

The dashboard's **Settings** tab shows the mode in force and where it was set.

## What `full` writes

On every `chat` span, once per attribute convention so both Phoenix (OpenInference) and Langfuse or any OTel GenAI reader render it, and never a third copy:

| Attribute | Content |
|---|---|
| `gen_ai.input.messages`, `input.value` (`input.mime_type: application/json`) | The message list: system prompt first, then the history, tool calls and tool results. `input.value` is exactly as sent; `gen_ai.input.messages` is the same list in the [GenAI parts schema](/reference/span-attributes#gen-ai-message-schema) |
| `gen_ai.system_instructions` | The system prompt on its own, as a list of text parts, when it is sent apart from the message list (an explicit system parameter, the Responses API `instructions`). A `system` message inside the list stays in `gen_ai.input.messages` only, so backends do not show it twice |
| `gen_ai.output.messages`, `output.value` | The assistant's reply: its text (`text/plain`) and, inside the one assistant message, the tool calls it made; tool calls alone become the JSON `output.value` |
| `hermes.content.input_chars`, `hermes.content.output_chars` | Sizes, so a backend can chart payload growth without parsing the payload |

Intermediate calls inside a tool loop are included, so "why did the model call that tool?" is answerable from the span that made the call. Phoenix shows the messages in its Input and Output panels; Langfuse in the observation's input and output.

Two things to know:

- **Nothing is clipped by the plugin.** Hermes hands the hook both a sanitised copy of the request, where long strings are cut and end in `...[truncated N chars]`, and the raw `request_messages` list it actually sent. The plugin reads the raw list, so a 15,000-character system prompt arrives whole. A `[truncated N chars]` marker inside captured content means the value came through a payload only the sanitised copy carried; raise `HERMES_PLUGIN_PAYLOAD_MAX_CHARS` in Hermes's environment.
- **It is large and verbatim.** Each `chat` span in a turn repeats the whole prefix, so a long turn stores the conversation several times over, and it is stored on every configured backend. The export batch drops to 64 spans per POST automatically (`span_batch_max_export_batch_size` overrides). See [Limitations](/reference/limitations#full-content-capture-is-the-default-and-large).

Tool spans carry previews in both `full` and `preview` mode: in `full` mode the complete tool result is already inside the next `chat` span's message list, as the model saw it. MCP tool spans (`mcp_*`) are the exception: in `full` mode they carry their full arguments and result.

## One convention instead of two {#one-convention}

The two copies are the same messages in two shapes, so a backend cannot deduplicate them, and a deployment that exports to one kind of backend never reads one of them. `content_conventions` keeps one:

```yaml
content_conventions: "genai"   # or "openinference"; "both" is the default
```

| Value | `chat` spans carry | For |
|---|---|---|
| `both` (default) | `gen_ai.input.messages`, `gen_ai.output.messages` and `input.value`, `output.value` | A mix of backends, or when unsure |
| `genai` | `gen_ai.input.messages`, `gen_ai.output.messages` | Backends that read the OTel GenAI conventions (Langfuse, generic OTLP stores) |
| `openinference` | `input.value`, `output.value` (and their `*.mime_type`) | Phoenix and other OpenInference readers |

The request is most of a span's size, so one copy is close to half the content stored per `chat` span. The setting is also `HERMES_OTEL_CONTENT_CONVENTIONS`, and the plugin logs the value in force at startup.

A copy is dropped only where the other one holds the same content:

- `gen_ai.system_instructions` stays in every mode. It is set only when the instructions travel apart from the message list, so `input.value` does not hold them.
- In `openinference` mode, a reply with both text and tool calls keeps `gen_ai.output.messages`: `output.value` is the text alone, and the tool calls are in the GenAI message only. A reply that is text only, or tool calls only, has one copy.
- Turn, tool, sub-agent and session spans are unchanged. They carry previews, not the full content.
- `hermes.content.input_chars` and `hermes.content.output_chars` are the same in every mode, as are the model, usage and finish-reason attributes of both conventions.

The [`gen_ai.client.inference.operation.details` event](/configuration/logs) copies its content from the span, so it follows the setting. The plugin's own dashboard, Desktop page and `otel.py` read whichever copy a span has.

## Tool definitions {#tool-definitions}

In `full` mode each `chat` span also carries `gen_ai.tool.definitions`, the tools the request offered the model, as NeMo Relay sends them. `tool_definitions` says how much of each tool:

| Value | `gen_ai.tool.definitions` holds |
|---|---|
| `names` (default) | `{"type": "function", "name": ...}` per tool |
| `full` | the same plus `description` and `parameters` (the JSON schema), several KB per span because every request offers every tool |
| `off` | nothing; the attribute is left off |

The list comes from Hermes's sanitised copy of the request (`request["body"]["tools"]`). When that copy was too large for Hermes to keep (over `HERMES_PLUGIN_PAYLOAD_MAX_CHARS`), Hermes replaces it with a preview and the attribute is left off rather than guessed. Environment variable: `HERMES_OTEL_TOOL_DEFINITIONS`.

## Previews and the truncation markers

Outside `chat` spans, content is a preview: ANSI stripped, whitespace collapsed, clipped at `preview_max_chars` (or the per-category `tool_input_preview_max_chars`, `tool_output_preview_max_chars`, `llm_input_preview_max_chars`, `llm_output_preview_max_chars`). When a preview was clipped the span also carries `hermes.preview.input.truncated: true` and `hermes.preview.input.original_chars` (or `output`), so a short-looking value is distinguishable from a clipped one.

## The conversation on the turn span {#the-turn-on-the-llm-span}

`capture_conversation_history: true` additionally attaches the conversation as Hermes held it at the start of the turn to `hermes.turn` (`input.value` as JSON, capped at `conversation_history_max_chars`, 20,000 by default; `gen_ai.input.messages` carries the same messages in the GenAI parts schema). Over the cap, the oldest whole messages are left out (a leading system message is kept while it fits) and one `system` placeholder message, `[N earlier messages dropped by hermes-otel]`, stands in for them, so both attributes stay valid JSON; the span records `hermes.conversation.dropped_messages: N` and `hermes.preview.input.truncated` / `original_chars`. Only when the newest message alone is over the cap are its strings clipped. It predates `content_capture: full` and is mostly redundant with it; keep it for backends where you look at the turn span rather than the per-call spans.

```yaml
capture_conversation_history: true
conversation_history_max_chars: 40000
```

## The pre-1.11 keys

`capture_previews`, `capture_full_prompts` and `capture_full_responses` still work and are kept consistent with `content_capture`: `capture_previews: false` is `off`; either full flag `true` is `full`; a full flag `false` while the other is `true` keeps that side as previews. When `content_capture` is set it wins and a conflicting legacy key is warned about. New configs should use `content_capture` only.
