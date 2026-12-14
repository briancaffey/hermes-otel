---
sidebar_position: 3
title: "Concepts"
description: "How the plugin maps Hermes lifecycle hooks to OpenTelemetry spans, and why the span tree looks the way it does."
---

# Concepts

Hermes fires lifecycle hooks (callbacks at fixed points of a turn); this plugin turns them into OpenTelemetry spans, metrics and logs. Read this page once and the rest of the docs will read as reference.

## Hermes hooks → OTel spans

Hermes fires lifecycle events as it works through a turn. hermes-otel subscribes to 35 of them (the list is `provides_hooks` in `plugin.yaml`; see the [hooks reference](/reference/hooks)). These eight build the core span tree:

| Hook | When it fires | Span it creates / ends |
|---|---|---|
| `on_session_start` | Start of a session (CLI, Telegram, cron, etc.) | Opens the trace root `invoke_agent hermes.session` and the turn, `hermes.turn`, under it |
| `pre_llm_call` | Hermes is about to start the turn's agent loop | Records the user message on `hermes.turn` (and opens the session span and turn on a later turn of the session) |
| `pre_api_request` | Right before an HTTP request to the provider | Opens `chat {model}` under the model step's `hermes.logical_llm_call`, opening that under the turn for a new step |
| `post_api_request` | HTTP response received | Closes `chat {model}`, attaches token counts |
| `pre_tool_call` | Hermes is about to run a tool | Ends the model step's logical call; opens `execute_tool {name}` under the turn |
| `post_tool_call` | Tool finished (or errored) | Closes `execute_tool {name}`, attaches result |
| `post_llm_call` | The agent loop has its final answer | Records the response on `hermes.turn` |
| `on_session_end` | Turn complete | Closes the logical call, `hermes.turn` and the session span, attaches the turn summary, force-flushes |

The span tree of a turn with one tool call:

```text
invoke_agent hermes.session                (the trace root, one per turn)
└── hermes.turn                            (the turn: user message in, answer out, turn summary)
    ├── hermes.logical_llm_call            (model step 1: the model asks to call a tool)
    │   └── chat claude-sonnet-4-6         (its HTTP round-trip)
    ├── execute_tool bash                  (the tool runs, result returned)
    └── hermes.logical_llm_call            (model step 2: the model sees the result and answers)
        └── chat claude-sonnet-4-6
```

The names and nesting are those NVIDIA NeMo Relay exports for Hermes, so a view built for one reads the other (see [hermes-otel 2.0 and NeMo Relay](/guides/nemo-relay)). 1.x named the same turn `agent` → `llm.{model}` → `api.{model}`, `tool.{name}`; see [Migrating to 2.0](/guides/migrating-to-2).

## Why a logical call around each `chat` span?

Because a single user turn usually involves **several model steps**, and a step can take more than one HTTP request. The typical flow:

1. Hermes sends the prompt → model responds with `tool_calls`
2. Hermes runs each tool → sends tool results back
3. Model responds with final text → turn done

That's two model steps, each a `hermes.logical_llm_call`. If a request fails and Hermes retries it, or falls back to another provider, the retry is a second `chat` span under the same logical call, so a step reads as one thing however many requests it took. Tools run between steps, so an `execute_tool` span is a child of the turn, after the logical call that asked for it. The `hermes.turn` span carries the user message (input) and the final assistant response (output), so at a glance you see what the user asked and what they got back. By default each `chat` span also carries the complete request and response (see [Conversation capture](/configuration/conversation-capture)).

## Dual-convention attributes

Observability vendors use different attribute names for the same LLM facts. hermes-otel writes **both** the OpenTelemetry GenAI convention (`gen_ai.*`, read by Langfuse and most OTel tools) and the [OpenInference](https://arize.com/docs/phoenix/reference/openinference) convention (`llm.*`, read by Phoenix) on the same span, so whichever backend you point at finds the names it expects.

See [Attribute conventions](/architecture/attributes) for the full mapping.

## Non-blocking export

Ending a span puts it on a queue; it does not make a network call. A background `BatchSpanProcessor` worker drains the queue in batches every second and sends them over OTLP/HTTP (or OTLP/gRPC for a `type: otlp` entry with `protocol: grpc`). A slow collector makes the queue grow; it does not block your tool call.

If the agent produces spans faster than the exporter sends them and the bounded queue fills up, the oldest spans are dropped and Hermes keeps running. At the end of each turn the plugin also flushes the queues from a background thread, so the trace shows up right away. See [Batch export tuning](/configuration/batch-export).

## Multi-backend fan-out

One span tree, several destinations:

```yaml
# ~/.hermes/hermes_otel.yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
  - type: langfuse
    public_key_env: LANGFUSE_PUBLIC_KEY
    secret_key_env: LANGFUSE_SECRET_KEY
  - type: jaeger
    endpoint: http://localhost:4318/v1/traces
```

Each backend gets its own `BatchSpanProcessor` with its own worker thread and queue. A slow or unreachable collector only affects its own queue. At startup the plugin also opens one TCP connection to each endpoint and logs whether it is reachable ([`probe_backends`](/reference/config-schema)).

## Privacy mode

The agent's work is full of user text: prompts, tool arguments, tool results. By default (`content_capture: full`) the plugin records it, including the complete prompt and response on every `chat` span. For shared deployments where that content must not leave the process:

```yaml
content_capture: "off"
```

The content attributes (`input.value`, `output.value`, `gen_ai.input.messages` and the rest) are then never set. Metadata (tool names, durations, token counts, outcomes) still flows, so dashboards keep working. See [Privacy mode](/configuration/privacy).

## What's emitted vs. what's not

**Emitted today:**

- Span tree (session / turn / logical call / `chat` / `execute_tool`, plus skills, approvals, sub-agents and kanban)
- Token counts (prompt / completion / cache read / cache write)
- Model name, provider, finish reason
- Tool name + args + result + outcome
- The complete prompt and response on each `chat` span (`content_capture: full`, the default)
- Per-turn summary (tool count, skill count, API count, final status)
- Metrics (counters + histograms), exported every `flush_interval_ms` (60 s by default) and at the end of each turn
- Logs and structured events, when you turn them on ([Logs and events](/configuration/logs))

**Not emitted:**

- OTLP/HTTP with JSON bodies. HTTP exports use protobuf (`http/protobuf`); OTLP/gRPC is available only on a generic `type: otlp` entry ([gRPC and TLS](/backends/otlp#grpc-and-tls)).

See [Limitations](/reference/limitations) for the full list.

## Next

- **[Pick a backend](/backends/overview)** — the comparison table
- **[Span hierarchy](/architecture/span-hierarchy)** — what each span carries, verbatim
- **[Config reference](/reference/config-schema)** — every knob, every env var
