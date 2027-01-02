---
sidebar_position: 7
title: "Limitations"
description: "Limits you can hit, and where each one is explained."
---

# Limitations

## Full content capture is large {#full-content-capture-is-the-default-and-large}

`content_capture: full` is the default. It writes the whole prompt and the whole response on every `chat` span, once per attribute convention. Each tool round repeats the prompt prefix, so storage grows with the square of the conversation length. In this mode the export batch drops to 64 spans per request. Use `preview` (1,200-character previews) or `off` to store less. Some backends drop oversized spans without an error; check their limits. See [Conversation capture](/configuration/conversation-capture).

The plugin reads Hermes's raw `request_messages`, so captured messages are whole. A `...[truncated N chars]` marker means the payload came only from Hermes's sanitised copy, which Hermes caps.

## Langfuse needs both keys

The Basic Auth header needs the public and the secret key. A `backends:` entry with only one is skipped with a warning. In env-var mode, Langfuse is skipped without a warning and the next backend is tried.

## gRPC only on `type: otlp`

Every backend uses OTLP over HTTP with protobuf by default. `protocol: grpc` works only on a generic `type: otlp` entry; any other type with it is skipped with a warning. `headers_helper` works only over HTTP. See [gRPC and TLS](/backends/otlp#grpc-and-tls).

## A session is many traces {#a-session-is-a-group-of-traces-not-one-trace}

With the default `trace_scope: turn`, each turn is its own trace. The turns of a session share `session.id` and `gen_ai.conversation.id`. A span is exported only when it ends, and a gateway session can stay open for hours, so a session-long root would arrive late. `trace_scope: session` makes one trace per session; the session span is exported when the session ends or after `session_idle_timeout_ms`. See [Trace scope](/architecture/span-hierarchy#trace-scope).

`hermes.turn.number` is counted per process. A gateway restarted mid-session starts again at 1. A resumed session (`hermes -r`) counts the user prompts Hermes passes; after compaction this can be lower than the true count.

## A stopped gateway loses an idle session span {#a-stopped-gateway-loses-an-idle-session-span}

With `trace_scope: session`, the session span stays open between turns. If the gateway stops while the session is idle, that span is never exported. Its turns are still exported, in one trace, under a parent that never arrives. A graceful gateway stop (SIGTERM, `hermes gateway stop`) runs `on_session_finalize` only for sessions with a turn in progress, then exits through `os._exit`, which skips the plugin's `atexit` shutdown. The span is ended and exported only when the session ends, after `session_idle_timeout_ms`, or when the process exits normally. The default `trace_scope: turn` is not affected. Measured on 2026-12-14 (Hermes checkout 0d1146454c1): in the parity `session` variant, gateway-two-turns had both turns in one trace and no session span, so `tree.depth_match` and `tree.span_count_per_turn` fail ([NeMo Relay guide](/guides/nemo-relay#results)).

## A plugin update or config change splits a running turn {#a-plugin-reload-splits-a-running-turn}

When Hermes installs, enables or updates any plugin, it unloads every plugin in that process, imports it again and registers it again. Hermes updates plugins on its own by default, once a day, and a new home installs its default plugins during its first half minute. If a turn is running at that moment, hermes-otel keeps its pipeline and the turn's open spans, and the new registration takes them over: the turn stays one tree.

The turn is still split in two cases: the reload brings a new version of hermes-otel itself, or the home's hermes-otel configuration changed since the pipeline was built. Then the open spans are ended with `hermes.span.ended_by=sweep` and `hermes.span.sweep_reason=shutdown`, and the rest of the turn is recorded as new traces. Nothing is lost, but that one turn is not one tree. Turns that start after the reload are whole. The same marker is set when hermes-otel is disabled or removed during a turn, 30 seconds after the unload.

Up to 2.4.0 every reload during a turn split it, and the ended spans had no status, tokens or time to first chunk.

## Open spans live in memory

Open spans are held in memory. If Hermes crashes, spans that were open, or queued and not yet exported, are lost. On the next turn the [orphan sweep](/architecture/orphan-sweep) closes stale roots with `hermes.turn.final_status=timed_out`.

## Sub-agents nest only in the same process

Hermes runs delegated children in the same process, so a child's session span nests under the parent's turn. If a child ran in another process, its root would get a span link to the delegation span and `hermes.subagent.parent_session_id`, and become a separate trace. Trace context is not propagated across processes.

## An image passed to a CLI that uses the gateway {#an-image-passed-to-a-cli-that-uses-the-gateway}

Newer Hermes versions run the turns of `hermes chat` in the gateway process. With `hermes chat --image` and a chat model that cannot read images, the CLI process describes the image and the gateway process runs the turn. Hermes passes nothing between them that names the turn, so the description is a trace of its own with no session id. Images sent through Hermes Desktop or a messaging platform, images the chat model reads itself and images opened by a tool are in the turn's trace. Seen with Hermes 1.1.3.

## Delegation spans can outlive their turn

Hermes fires `subagent_stop` for a background `delegate_task` after the parent's turn has ended. The sub-agent span then ends after its parent turn; this is its real duration. A delegation with no stop is closed after `subagent_span_ttl_ms` (24 hours) with `hermes.subagent.swept=true`. On a timeout, `subagent_stop` does not carry Hermes's `timeout_phase` or `last_event_age`, so the span has only `hermes.subagent.status=timeout`.

## Kanban traces have two edges

One run of a card is one trace: the worker joins the dispatcher's `kanban.claim` through `TRACEPARENT`.

- **Environment window.** The plugin sets `TRACEPARENT` in the dispatcher's environment for a few milliseconds between claim and spawn. In a gateway, a command started by a concurrent chat in that window inherits it.
- **Late arrivals.** A worker can outlast a backend's trace-assembly window (Tempo, Jaeger). A one-shot `hermes kanban dispatch` forgets the claim when it exits, so a later `kanban.worker_exit` is its own trace, correlated by `hermes.kanban.task_id` and `run_id`. A worker killed with `kill -9` never exports its root.

## Failed turns close late

A failed provider call ends its `chat` span with `ERROR` through the `api_request_error` hook. When every attempt of a turn fails, Hermes skips `on_session_end`. The root is then closed as `failed` by finalize, the sweep or the next turn. In a gateway with no next message, that can take up to `root_span_ttl_ms` (10 minutes).

Only API failures are `ERROR`. Tool `timeout` and `blocked` outcomes stay `OK`, so they do not inflate error rates.

## Retries inside the provider SDK are not visible

The provider's SDK can retry a failed request by itself, for example after a 502. Hermes reports the whole exchange as one call, so the trace shows one `chat` span with no error, and its duration includes the failed attempt. Retries that Hermes makes itself each get their own span.

## Sampling is head-based

`ParentBased(TraceIdRatioBased(rate))` decides at the root. There is no tail sampling. To keep error or slow traces, run an [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/) with a `tail_sampling` processor. See [Sampling](/configuration/sampling).

## Weave takes traces only

The `weave` type sends traces only by default; Weave's OTLP endpoint takes traces. For metrics or logs, add a second backend. Weave's project is set by resource attributes, so one Hermes process writes to one Weave project. See [Weave](/backends/weave).

## Logs are attributed exactly or not at all

A log line gets trace and span ids only from an exact source: a current span, Hermes's per-thread session tag, or the only session with a turn in flight. Lines from tool and housekeeping threads in a busy gateway stay unattributed rather than attributed to the wrong user. `hermes.log.attribution` says which source applied. See [Logs](/configuration/logs#where-the-ids-come-from).

## Redaction covers secrets, not personal data

Logs and local store rows are redacted for credentials, auth headers, URL userinfo and vault values. Names, e-mail addresses and other personal data are not recognised. Use `content_capture` or a Collector processor for those. Masked values keep a head and tail, so a leaked key can still be identified. See [Privacy](/configuration/privacy).

## The debug log does not rotate

`HERMES_OTEL_DEBUG=true` appends to `$HERMES_HOME/plugins/hermes_otel/debug.log` with no size cap. Turn it off after debugging, or rotate it yourself.

## Metric labels are low-cardinality

Metrics never carry user ids, session ids or tool arguments. Open-ended labels fold into `other` after `metrics_label_limit` values. Use traces for per-session analysis. See [Metrics](/reference/metrics).

## Host metrics are sampled

- Per-tool GPU numbers (`hermes.tool.gpu.utilization.*`) are the whole host's GPU load while the tool ran, not the tool's own use. CPU is the Hermes process tree and is attributable.
- A tool shorter than one sample interval gets no host attributes. Lower `host_metrics_interval_ms` to cover it.
- A model server outside the Hermes process tree counts as host load, not process load.
- Without a GPU SDK (and on macOS) there are no GPU series.

See [Host & GPU metrics](/configuration/host-metrics).

## Cost is Hermes's estimate {#cost-is-hermess-estimate-and-only-when-hermes-has-a-price}

The plugin has no price table. Cost comes from Hermes's `estimate_usage_cost`, so it matches what Hermes shows.

- `hermes.cost.status` is `estimated` for a price-table or models-API price, and `actual` only when the provider reports the charge.
- An unknown model (`unknown`) or a subscription route (`included`) gets no cost and no metric point, never `$0`. A turn with priced and unpriced calls is `partial`, with no total.
- For an endpoint that publishes prices only to an authenticated request, the plugin uses the key named by `key_env` on the matching `providers:` entry. The key goes only to that endpoint and is never recorded. A key stored anywhere else is not used. See [Privacy](/configuration/privacy#provider-keys).
- Auxiliary calls are priced on their own spans and summed as `hermes.turn.auxiliary.*` on the root, beside the turn total.

## Python 3.10 or later

The plugin needs Python 3.10 or later.
