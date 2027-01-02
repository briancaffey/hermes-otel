---
sidebar_position: 3
title: "Span attribute reference"
description: "Every attribute the plugin sets, by span type."
---

# Span attribute reference

Every attribute the plugin may set, by span. Why most values are written twice (OpenInference for Phoenix, OTel GenAI for the others) is on [Attribute conventions](/architecture/attributes). The tree the spans form is on [Span hierarchy](/architecture/span-hierarchy).

- **optional** means the attribute is set only when the data exists.
- Content follows `content_capture`. `full` (default) puts the whole prompt and response on `chat <model>` spans. Other content is a preview clipped to `preview_max_chars`, with a `hermes.preview.*` marker when clipped. `off` records no content. See [Conversation capture](/configuration/conversation-capture).
- The **Convention** column says whose vocabulary a name belongs to; `both` means one value spelled for OpenInference and for GenAI readers.

The tables are generated from `hermes_otel/semconv.py` by `scripts/gen_semconv.py`.

## Resource (on every span)

[//]: # (generated:resource:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `service.name` | OTel | string | `hermes-agent`; the named profile (`coder`) with `service_name_from_profile: true`; the `service_name` setting (`HERMES_OTEL_SERVICE_NAME`) over both, `OTEL_SERVICE_NAME` over that, and `resource_attributes:` over everything |
| `service.namespace` | OTel | string | `hermes-agent`, only with `service_name_from_profile: true` and a named profile active (see [Profiles](/configuration/profiles#one-service-per-profile)) |
| `service.instance.id` | OTel | string | UUID generated once per process — keeps two Hermes processes on different metric series |
| `service.version` | OTel | string | Plugin version, read from the shipped `plugin.yaml` |
| `process.pid` | OTel | int | Process id |
| `os.type` | OTel | string | Operating system in the OTel spelling (`darwin`, `linux`, `windows`), from `platform.system()`, so a fleet can be split by platform |
| `host.arch` | OTel | string | CPU architecture in the OTel spelling (`arm64`, `amd64`, `x86` …), from `platform.machine()` |
| `openinference.project.name` | OpenInference | string | `project_name` / `OTEL_PROJECT_NAME` (the Phoenix project); optional |
| `hermes.kanban.task_id`, `hermes.kanban.board`, `hermes.kanban.run_id` | hermes | string | The kanban card, its board and the attempt a dispatcher-spawned worker is running, from `HERMES_KANBAN_TASK` / `_BOARD` / `_RUN_ID`. Only when the task is set: Hermes pins the board into every chat's environment, so the board alone never marks a worker |
| `host.name` | OTel | string | Hostname, only when `host_metrics: true` |
| `wandb.entity`, `wandb.project` | Weave | string | W&B Weave routing (when configured) |
| `telemetry.sdk.name`, `telemetry.sdk.version`, `telemetry.sdk.language` | OTel | string | Set by the OTel SDK |

[//]: # (generated:resource:end)

Each `resource_attributes.*` and `global_tags.*` key from the config is added too; `resource_attributes` wins a conflict.

Each `common_attributes.*` key is set on every span as a span attribute (not on the resource), unless the span already has that key. See [Which attributes reach which signal](/configuration/yaml#which-attributes-reach-which-signal).

## Every span

[//]: # (generated:every-span:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `openinference.span.kind` | OpenInference | string | `AGENT` (`invoke_agent hermes.session`, a sub-agent's too) · `CHAIN` (`hermes.turn`, `hermes.logical_llm_call`) · `LLM` (`chat <model>`) · `TOOL` (`execute_tool <tool>`) · `GENERAL` (skill, approval, human_input, kanban) |
| `traceloop.span.kind` | Traceloop | string | The same span kinds in Traceloop's lowercase vocabulary: `agent` (the session span) · `workflow` (the turn, the logical call) · `tool` (`execute_tool <tool>`) · `task` (everything else; Traceloop has no LLM kind, model spans are identified by `gen_ai.*`) · `unknown`. Filter on this from openllmetry-aware tools such as `opentelemetry-mcp` |
| `hermes.turn.number` | hermes | int | 1-based index of the user prompt within the session. A session resumed in a new process (`hermes -r`) continues from the user prompts in its conversation; after a context compaction the count can only stay or grow. On the turn, its session span and every `hermes.logical_llm_call` / `chat <model>` / `execute_tool <tool>` span of the turn |
| `session.id`, `session_id` | OTel / hermes | string | Hermes session id, on the root and on `hermes.logical_llm_call` / `chat <model>` / `execute_tool <tool>` / a sub-agent's session span; `session_id` is the plugin's oldest spelling of the same value, kept for dashboards built on it |
| `gen_ai.conversation.id` | gen_ai | string | Same id, gen_ai spelling, wherever `gen_ai.operation.name` is set |
| `correlation.id` | hermes | string | A correlation id the host passed on the hook (`correlation_id` / `correlation.id` / `x-correlation-id` …), reused on every span of that session. Hermes 0.21 passes none, so the attribute is absent; group by `session.id` instead |
| `hermes.span.ended_by`, `hermes.span.sweep_reason` | hermes | string | On a child span (`execute_tool <tool>` / `chat <model>` / `hermes.logical_llm_call` / `hermes.approval` / `hermes.skill`) the plugin ended on the operation's behalf because the operation's own end hook never came: `ended_by` is `sweep` and `sweep_reason` says why, `turn_end` (still open at `on_session_end`) · `session_end` (at finalize / reset) · `turn_failed` (every API attempt of the turn failed and the next turn closed it) · `ttl` (the [orphan sweep](/architecture/orphan-sweep), `root_span_ttl_ms`) · `shutdown` · `turn_not_started` (the turn the operation was made for never began). `ended_by` is `superseded`, with no `sweep_reason` and no status, on a `chat <model>` span whose request Hermes retried without firing `post_api_request` or `api_request_error` for it: the span ends when the retry starts. Absent on a normally ended span |
| `user.id`, `hermes.sender.id` | OTel / hermes | string | Gateway sender identity — only with `capture_sender_id: true`. `user.id` is `platform:sender` |

[//]: # (generated:every-span:end)

## `invoke_agent hermes.session`

The root of every trace (span kind `AGENT`, OTel kind `INTERNAL`). One per turn, and the parent of that turn's `hermes.turn`. It ends with its turn, with the turn's status. A delegated sub-agent also gets one, under its parent's turn ([sub-agent session](#sub-agent-session)). An auxiliary call with no turn open gets its own.

[//]: # (generated:session:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `hermes.execution_surface` | hermes | string | Where the agent ran, Hermes's `platform` as NeMo Relay reports it: `cli` (the CLI, `chat -q` and `hermes -z`) · `api_server` · `cron` · `subagent` (a delegated child) · a gateway platform (`telegram`, `discord`, …) · `unknown` when Hermes named none. Also on `hermes.turn` |
| `gen_ai.operation.name`, `gen_ai.agent.name` | gen_ai | string | `invoke_agent` / the agent: the profile's agent name on a top-level turn, the child role on a sub-agent's. NeMo Relay sets `gen_ai.agent.name=hermes.session` (the span's name); the plugin keeps the agent's real name on purpose |
| `session.id`, `hermes.session_id`, `gen_ai.conversation.id` | OTel / hermes / gen_ai | string | The Hermes session id (absent on an auxiliary call made outside any session) |
| `hermes.session.kind`, `hermes.platform` | hermes | string | As on the turn |
| `hermes.turn.number` | hermes | int | The turn's number, set when the turn ends: with the default `trace_scope: turn` the session span covers one turn (the trace stays one per turn); with `trace_scope: session`, the latest turn's |
| `llm.model_name`, `llm.provider`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.provider.name`, `hermes.provider`, `input.value`, `output.value` | OpenInference / gen_ai / hermes | string | `trace_scope: turn` only: copied from the turn when it ends (model, provider, prompt, answer, as the turn carries them under `content_capture`), so a backend's trace list, model filter and free-text search find the turn on the root. Not set with `trace_scope: session`, whose turns may differ |
| `hermes.session.turn_count`, `hermes.session.end_reason` | hermes | int, string | `trace_scope: session` only: how many turns the span covers, and why it ended: `finalize` · `reset` (the session ended) · `idle_timeout` (no turn for `session_idle_timeout_ms`) · `process_exit` |
| `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.usage.total_tokens`, `hermes.cost.usage`, `hermes.cost.status` | gen_ai / hermes | int, float, string | The turn's GenAI usage and cost roll-up, set when the turn ends (every `gen_ai.usage.*` / `hermes.cost.*` the turn carries; the OpenInference `llm.token_count.*` stay on the turn only, so a reader summing them counts the turn once); with `trace_scope: session` the numbers are summed over the span's turns |
| `hermes.trace.remote_parent`, `hermes.session.previous_id` | hermes | bool, string | As on the turn; the span links (`previous_session`, a kanban claim's or remote parent's context) are on this span |
| `hermes.auxiliary.task`, `hermes.span.after_turn` | hermes | string, bool | On the session span opened for an auxiliary call made with no turn open: its task, and `true` when it followed a turn that had ended (then linked to it, `hermes.link=turn_root`) |

[//]: # (generated:session:end)

## `hermes.turn` {#agent--cron-turn-root}

The turn (span kind `CHAIN`). A cron turn carries `hermes.span_kind=cron`. It holds the turn's input and output. Set at **start**:

[//]: # (generated:root-start:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `hermes.session.kind` | hermes | string | `session` · `cron` (from Hermes' `session_type` / `origin` / `run_type` when a host passes one; Hermes 0.21 passes none, so `cron` comes from a cron platform and everything else is `session`) |
| `hermes.session_id` | hermes | string | Session id (pre-existing spelling; `session.id` is the standard one) |
| `llm.model_name` | OpenInference | string | Model the turn started with |
| `hermes.platform` | hermes | string | The Hermes surface the turn ran on: `cli` · `telegram` · `discord` · `cron` · … (never reported as a provider) |
| `hermes.profile` | hermes | string | The Hermes profile that ran the turn: `default`, the profile id under `~/.hermes/profiles/`, or `custom`. Also a resource attribute and the `profile` label on every metric ([profiles](/configuration/profiles)) |
| `hermes.llm.output.chars` | hermes | int | Size of the turn's final response text, observed on `transform_llm_output` ([hooks](/reference/hooks#transform_llm_output)); absent when the finalizer did not run (optional) |
| `llm.provider`, `gen_ai.provider.name`, `gen_ai.system` | both | string | The LLM provider the turn's API calls reported, set at **end**; absent when no API call reported one. Hermes 0.21 passes no provider on `on_session_start`. Each carries its convention's well-known spelling when there is one for the Hermes id (`gen_ai.*`: `x_ai`, `aws.bedrock`, `gcp.vertex_ai`, `gcp.gemini`, `azure.ai.inference`, `openai` for `openai-api` / `openai-codex`; `llm.provider`: `xai`, `aws`, `google`, `azure`, `moonshot`, `minimax`), else the raw id (`openrouter`, `nvidia`, `custom` …) |
| `hermes.provider` | hermes | string | The provider id exactly as Hermes names it (`xai`, `bedrock`, `openai-api`, `openrouter` …), beside the convention spellings in `gen_ai.provider.name` / `llm.provider`, wherever those are set |
| `gen_ai.request.model` | gen_ai | string | Model name |
| `hermes.turn.stop_reason` | hermes | string | Set when `agent_loop_stopped` fires for the turn (`/stop`, the `/new` fast path): the reason Hermes gives; a stopped turn whose end never arrives is swept as `interrupted`, not `timed_out` |
| `hermes.turn.verify_nudges` | hermes | int | How many times `pre_verify` fired this turn (the agent edited code and was about to finish); never the paths or the response |
| `hermes.turn.trigger` | hermes | string | What started the turn: `user` (CLI, TUI, desktop, a gateway platform, ACP), `cron`, `kanban` (a worker), `subagent` (a delegated child), `a2a`, `api` (the API server), `oneshot` (`hermes -z`, an unattended one-shot turn; `chat -q` is `user`), `curator`, `batch` or `system`. `/loop`, `/heartbeat` and `/goal` re-entries and bot-to-bot DMs are not observable at turn start and classify as the turn they ride on |
| `hermes.agent.model_override` | hermes | bool | Whether the turn runs on a model other than the profile's `model.default` (a `delegation.model` child, a kanban `--model` worker, a cron job's own model, `-m`, `/model`); absent when either is unknown |
| `gen_ai.operation.name` | gen_ai | string | `invoke_agent` |
| `gen_ai.agent.name` | gen_ai | string | The host's `agent_name` when it passes one, else the active named profile (`coder`), else `hermes-agent`; Weave shows it as the agent |
| `wandb.is_turn`, `wandb.thread_id` | Weave | bool / string | Marks a Weave conversation turn and groups turns by session |
| `weave.agent.version` | Weave | string | Plugin version (optional) |
| `hermes.trace.remote_parent` | hermes | bool | `true` when the root was parented under the span an outer process named in `HERMES_OTEL_TRACEPARENT` ([env vars](/reference/env-vars#join-an-outer-trace)); absent otherwise |
| `hermes.session.synthesized` | hermes | bool | `true` on continuation turns: Hermes fires `on_session_start` only for a session's first turn, so later turns open their root lazily at the first hook of the turn (optional) |
| `hermes.turn.fork` | hermes | bool | `true` on a turn Hermes ran without `pre_llm_call` or `on_session_end`, such as the background memory and skill review, which shares its parent's session id: the root opens at the fork's first API request and ends when Hermes accepts its final text at `transform_llm_output` (`hermes.turn.exit_reason` `fork_final_reply`), or when the session's next turn starts first: interrupted (`fork_superseded`) if a request or tool was still in flight, else completed at its last span's end (`fork_no_reply`) (optional) |
| `hermes.turn.resumed_after_sweep` | hermes | bool | `true` on a root the plugin reopened because a request, tool, approval or delegation arrived for a turn whose root the [orphan sweep](/architecture/orphan-sweep#spans-that-arrive-after-a-sweep) had already closed as `timed_out`: the rest of that turn's spans nest under it, in a second trace of the same session (optional) |
| `hermes.session.previous_id` | hermes | string | The session this one replaced (`/new`, `/reset`); the root also carries a span link (`hermes.link=previous_session`) to that session's last root (optional) |
| `hermes.session.rotated` | hermes | bool | `true` on a root whose session id was retired mid-turn by a compaction rotation (`post_compaction`): the in-flight turn's state was migrated to the successor id, so the turn closes as `completed` instead of the old root timing out (optional) |
| `hermes.session.rotated_from` | hermes | string | The retired session id this root was opened under; the first one when the turn rotated more than once (optional) |
| `hermes.session.rotation_count` | hermes | int | How many times a compaction rotated the session id during this turn (optional) |
| `hermes.compaction.kind`, `hermes.compaction.reason`, `hermes.compaction.before_tokens`, `hermes.compaction.after_tokens`, `hermes.compaction.messages_removed` | hermes | string / int | Compaction facts from `post_compaction` on a rotated root, of the latest rotation when there were several: `kind` (`summarize`), `reason` (`pre_api`, `post_tool`, `overflow`, ...), and the token counts and message delta at commit (optional) |
| `hermes.session.finalize_reason`, `hermes.session.reset_reason` | hermes | string | Set when a still-open root was closed by `on_session_finalize` / `on_session_reset`, with `hermes.turn.final_status` `finalized` / `reset` (optional) |
| `hermes.link` | hermes | string | On a span **link**: `previous_session` on the link from a replacing session's first session span to the old session's last turn; `turn_root` on the link from the session span of an auxiliary call that started after its turn ended to that turn |
| `hermes.session_id`, `hermes.session.turn_count`, `hermes.session.duration_s`, `hermes.session.finalize_reason`, `hermes.session.reset_reason` | hermes | mixed | On the **log record** `on_session_finalize` / `on_session_reset` emit (exported with `capture_logs`), not on a span |
| `hermes.cron.job_id` | hermes | string | Cron job id, `cron` turns only: from the hook payload, else parsed from the scheduler's `cron_<job id>_<timestamp>` session id (optional) |
| `hermes.session.is_subagent` | hermes | bool | `true` on a delegated child's own root (optional) |
| `hermes.subagent.role`, `hermes.subagent.parent_session_id` | hermes | string | On a delegated child's root (optional) |

[//]: # (generated:root-start:end)

Set at **end** (turn summary; empty/zero aggregators are omitted):

[//]: # (generated:root-end:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `hermes.session.completed`, `hermes.session.interrupted` | hermes | bool | Hook payload flags |
| `hermes.turn.final_status` | hermes | string | `completed` · `interrupted` · `failed` · `incomplete` · `timed_out` · `finalized` · `reset` — from Hermes' `completed` / `interrupted` / `failed` flags (`timed_out` from the orphan sweep; `finalized` / `reset` when a session boundary closed the root; `failed` also when the turn's last API attempt failed and Hermes never ended it). On a `hermes.turn.fork` root Hermes reports no outcome and the plugin infers it: `completed` or `interrupted` |
| `hermes.session.failed` | hermes | bool | Hermes' `failed` flag on `on_session_end` |
| `hermes.turn.exit_reason` | hermes | string | Hermes' `turn_exit_reason` (`interrupted_by_user`, `guardrail_halt`, `context_compression_timeout`, `max_iterations_reached(n/m)` …), when reported. The plugin's own `swept_idle` on a root the [orphan sweep](/architecture/orphan-sweep) closed as `timed_out`: the turn was idle for the TTL, and may still resume in a new root. The plugin's own `turn_not_started` when an image was described for a message whose turn never began. On a `hermes.turn.fork` root, where Hermes reports none, the plugin's own `fork_final_reply` · `fork_no_reply` · `fork_superseded` (how the root was closed, not why the fork's loop stopped) |
| `hermes.turn.tool_count`, `hermes.turn.tools` | hermes | int / string | Distinct tool names (sorted CSV, ≤500 chars) |
| `hermes.turn.tool_targets`, `hermes.turn.tool_commands` | hermes | string | `\|`-joined distinct paths/URLs and shell commands; left out with `capture_tool_target: false` / `capture_tool_command: false` |
| `hermes.turn.tool_outcomes` | hermes | string | Sorted CSV of distinct outcomes |
| `hermes.turn.skill_count`, `hermes.turn.skills` | hermes | int / string | Skills that loaded successfully this turn |
| `hermes.turn.api_call_count` | hermes | int | `pre_api_request` hooks fired |
| `hermes.turn.image_count` | hermes | int | Different images a model looked at for this turn: sent with the prompt or opened by a tool, by the main model or by the `vision` helper. An image the history only carries along is not counted; one sent again at another size is another image (optional; absent when there were none) |
| `hermes.turn.auxiliary.api_call_count`, `hermes.turn.auxiliary.error_count` | hermes | int | Auxiliary LLM attempts that ran under this turn (titling, compression, MoA, vision, …) and how many failed (optional) |
| `hermes.turn.auxiliary.input_tokens`, `hermes.turn.auxiliary.output_tokens` | hermes | int | Their token sum, reported **beside** `gen_ai.usage.*`, never inside it: the `moa` provider's main-loop `chat <model>` span already carries what the MoA facade returns (optional) |
| `hermes.turn.auxiliary.cost.usage`, `hermes.turn.auxiliary.cost.status` | hermes | float / string | Their USD sum, with the same `actual` · `estimated` · `partial` · `included` · `unknown` rule as `hermes.cost.status` (optional) |
| `hermes.cost.usage` | hermes | float | The turn's USD cost: the sum of its API calls' `hermes.cost.usage`, set **only when every call was priced** (optional) |
| `hermes.cost.status` | hermes | string | `actual` (every call provider-reported) · `estimated` · `partial` (some calls priced, some not: no total) · `included` (subscription route) · `unknown` (no price for the model); absent when no call reported usage |
| `gen_ai.response.model` | gen_ai | string | Model at turn end |
| `error.type` | OTel | string | Most recent provider error class this turn (optional) |
| `input.value`, `output.value` | OpenInference | string | First user message / final assistant response of the turn (previews; optional) |
| `input.mime_type` | OpenInference | string | `text/plain` for the user message, or `application/json` when `capture_conversation_history` puts the conversation JSON in `input.value` |
| `gen_ai.input.messages` | gen_ai | string (JSON) | The turn's input in the [OTel GenAI parts schema](#gen-ai-message-schema) |
| `output.mime_type` | OpenInference | string | `text/plain` (the final assistant response) |
| `hermes.preview.input.truncated`, `hermes.preview.input.original_chars`, `hermes.preview.output.truncated`, `hermes.preview.output.original_chars` | hermes | bool, int | Set only when the input / output preview was clipped: `true` and the value's original length (optional) |
| `gen_ai.output.messages` | gen_ai | string (JSON) | The final response in the [OTel GenAI parts schema](#gen-ai-message-schema), with the last request's finish reason |
| `hermes.conversation.message_count` | hermes | int | Message count when conversation capture is on (optional) |
| `hermes.conversation.dropped_messages` | hermes | int | How many of the oldest messages were left out to fit `conversation_history_max_chars`; one placeholder message stands in for them in `input.value` and `gen_ai.input.messages` (set only when some were) |

[//]: # (generated:root-end:end)

The turn also carries its token roll-up under the `chat <model>` keys (`gen_ai.usage.*`, `llm.token_count.*`): the sum of its `chat <model>` spans (optional). A backend entry with `root_usage: false` does not receive it. That is the preset for `opik` and `langwatch`, which sum usage over every span and would count it twice.

## `hermes.logical_llm_call`

One per model step, or per auxiliary call (span kind `CHAIN`), under the turn. It wraps the step's provider requests, including retries and fallbacks (which keep Hermes's `api_request_id`). `OK` when its last request succeeded, `ERROR` when the retries gave up.

[//]: # (generated:llm:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `hermes.call_role` | hermes | string | `primary` (a step of the agent loop) or `auxiliary:<task>` (`auxiliary:title_generation`, `auxiliary:compression`, …), as NeMo Relay names it. Also on each `chat <model>` span |
| `llm.model_name` | OpenInference | string | Model of the step's first request |
| `llm.provider`, `gen_ai.provider.name`, `gen_ai.system` | both | string | The provider of the step's first request, in each convention's spelling |
| `gen_ai.request.model` | gen_ai | string | Model name |
| `gen_ai.operation.name` | gen_ai | string | `chat` |

[//]: # (generated:llm:end)

## `chat <model>`

One per HTTP request to the provider (span kind `LLM`, OTel kind `CLIENT`), under its logical call. Set at **start**:

[//]: # (generated:api-start:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `hermes.call_role` | hermes | string | The call role of the request's logical call: `primary` or `auxiliary:<task>` |
| `llm.model_name`, `llm.provider` | OpenInference | string | Model / provider |
| `gen_ai.request.model`, `gen_ai.system`, `gen_ai.provider.name` | gen_ai | string | Model / provider (`gen_ai.system` is the legacy spelling Langfuse reads); the provider in the GenAI well-known spelling when there is one, else the Hermes id, which `hermes.provider` always carries |
| `gen_ai.operation.name` | gen_ai | string | `chat` |
| `hermes.query_source` | hermes | string | Which loop the call belongs to: `main` (the agent loop), `subagent` (a delegated child's own loop), `auxiliary` (a call Hermes made on the agent's behalf: titling, compression, MoA reference models and aggregator, vision, approval, the kanban decomposer, the `/goal` judge, …; [hooks](/reference/hooks#pre_auxiliary_call--post_auxiliary_call)) |
| `hermes.auxiliary.task` | hermes | string | The auxiliary task, as Hermes names it (`title_generation`, `compression`, `moa_reference`, `moa_aggregator`, `vision`, `approval`, `kanban_decomposer`, `triage_specifier`, `goal_judge`, …); `unknown` when it sent none. Auxiliary spans only |
| `hermes.span.after_turn` | hermes | bool | `true` on an auxiliary call that started after its session's turn had ended (title generation can fire after `on_session_end`): the call nests under an `invoke_agent hermes.session` span of its own, which carries a span link (`hermes.link=turn_root`) to the turn it followed rather than a parent that ended first. Set on that session span and on the `chat <model>` span (optional; auxiliary calls only) |
| `hermes.span.before_turn` | hermes | bool | `true` on an auxiliary call Hermes made for a message before its turn started: an image described for a model that cannot read images. The call opens the turn it is made for, so the turn's duration includes it (optional; `vision` calls only) |
| `hermes.request.image_count` | hermes | int | Images in the request, those carried along in the conversation history and in tool results included. A count, so it is set at every `content_capture` setting (optional; absent when the request has none) |
| `llm.api_mode` | hermes | string | `chat_completions` · `anthropic_messages` · `codex_responses` · … |
| `llm.request.message_count`, `llm.request.approx_input_tokens`, `llm.request.max_tokens` | hermes | int | Request shape as Hermes reports it |
| `llm.request.tool_count` | hermes | int | Tools offered on an auxiliary call, when any (optional; auxiliary spans only) |
| `gen_ai.request.max_tokens`, `gen_ai.request.temperature`, `gen_ai.request.top_p`, `gen_ai.request.top_k`, `gen_ai.request.frequency_penalty`, `gen_ai.request.presence_penalty`, `gen_ai.request.stream`, `gen_ai.request.reasoning.level`, `gen_ai.request.stop_sequences`, `gen_ai.request.choice.count` | gen_ai | mixed | Request parameters, each only when Hermes passes it (optional) |
| `input.value`, `input.mime_type`, `gen_ai.input.messages` | both | string (JSON) | **Full** request messages, one copy per convention: `input.value` as sent to the provider, `gen_ai.input.messages` in the [OTel GenAI parts schema](#gen-ai-message-schema) — `content_capture: full` (the default). [`content_conventions`](/configuration/conversation-capture#one-convention) `genai` / `openinference` keeps one of the two |
| `gen_ai.system_instructions` | gen_ai | string (JSON) | **Full** system prompt as a list of text parts (`[{"type": "text", "content": ...}]`), set only when it travels apart from the message list (an explicit `system_prompt`, the Responses API `instructions`); a system message in the list stays in `gen_ai.input.messages` — `content_capture: full` |
| `gen_ai.tool.definitions` | gen_ai | string (JSON) | The tools the request offered, from Hermes's sanitised request body: `[{"type": "function", "name": ...}]` (NeMo Relay's shape) with [`tool_definitions`](/configuration/conversation-capture#tool-definitions) `names` (the default), plus `description` and `parameters` with `full` — `content_capture: full`; absent when Hermes's request copy was too large to keep (optional) |
| `hermes.content.input_chars` | hermes | int | Size of the captured request JSON — `content_capture: full` |

[//]: # (generated:api-start:end)

Set at **end** (success):

[//]: # (generated:api-end:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `llm.token_count.prompt`, `llm.token_count.completion`, `llm.token_count.total` | OpenInference | int | Whole prompt (incl. cache reads/writes), completion, sum |
| `llm.token_count.prompt_details.cache_read`, `llm.token_count.prompt_details.cache_write` | OpenInference | int | Cache buckets (optional) |
| `llm.token_count.completion_details.reasoning` | OpenInference | int | Reasoning tokens, a subset of completion (optional) |
| `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.usage.total_tokens` | gen_ai | int | Same three totals |
| `gen_ai.usage.cache_read.input_tokens`, `gen_ai.usage.cache_creation.input_tokens` | gen_ai | int | Cache buckets, current spelling (optional) |
| `gen_ai.usage.cache_read_input_tokens`, `gen_ai.usage.cache_creation_input_tokens` | gen_ai | int | Same values, pre-existing alias kept for older dashboards (optional) |
| `gen_ai.usage.reasoning.output_tokens` | gen_ai | int | Reasoning tokens (optional) |
| `gen_ai.response.model`, `gen_ai.response.id` | gen_ai | string | Response model / id, only when the provider reported them (optional) |
| `gen_ai.response.finish_reasons` | gen_ai | string[] | `["stop"]`, `["tool_use"]`, … |
| `llm.response.finish_reason` | hermes | string | Same, scalar |
| `llm.response.duration_ms` | hermes | float | Wall-clock of the request |
| `hermes.api.ttfc_ms` | hermes | float | Streaming calls: milliseconds from the call's start (retries included) to the first response chunk, from Hermes's `started_at` / `first_chunk_at`; absent for a non-streamed call |
| `gen_ai.response.time_to_first_chunk` | gen_ai | float | The same interval in seconds, the GenAI name NeMo Relay sends (optional; streamed calls only) |
| `llm.response.output_chars`, `llm.response.tool_calls` | hermes | int | Assistant content length / tool-call count (optional) |
| `output.value`, `output.mime_type`, `gen_ai.output.messages` | both | string (JSON) | **Full** response: the text and, inside the one assistant message, its tool calls (`tool_call` parts in `gen_ai.output.messages`) — `content_capture: full` (the default) |
| `hermes.content.output_chars` | hermes | int | Size of the captured response — `content_capture: full` |
| `hermes.cost.status` | hermes | string | How Hermes priced this call (`estimate_usage_cost`, the function behind `state.db` and `/usage`): `actual` (provider-reported) · `estimated` (price table or models API) · `included` (subscription route: no charge to report) · `unknown` (no price for the model). Absent on Hermes builds without the pricing module |
| `hermes.cost.source` | hermes | string | Where the price came from, as Hermes reports it (`official_docs_snapshot`, `provider_models_api`, `none`, …) (optional) |
| `hermes.cost.usage` | hermes | float | USD for this call, **only** for `actual` / `estimated`; never `0` for an unknown price or an included route (optional) |

[//]: # (generated:api-end:end)

### `chat <model>` on failure (`api_request_error`)

When the request fails, the span ends with `StatusCode.ERROR`, an `exception` event, and:

[//]: # (generated:api-failure:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `error.message` | OTel | string | The provider error's text, at most 500 characters (optional): the same text as the `exception` event's `exception.message`, on the span so the local store and every backend show it; left out with `capture_error_message: false` |
| `exception.type`, `exception.message`, `exception.escaped` | OTel | string / string / bool | On the `exception` span event the failed request records: the error class, its text and `true` (`exception.type` / `exception.message` also on a forwarded log record with `exc_info`) |
| `error.type` | OTel | string | Error class reported by Hermes (e.g. `RateLimitError`) |
| `http.response.status_code`, `gen_ai.response.status_code` | OTel / gen_ai | int | HTTP status (omitted for network errors) |
| `hermes.retry.count`, `hermes.max_retries`, `hermes.retryable` | hermes | int / int / bool | Retry state for this request |
| `llm.response.duration_ms` | hermes | float | Wall-clock of the failed attempt |

[//]: # (generated:api-failure:end)

The most recent `error.type` is also stamped on the turn at `on_session_end`.

## `execute_tool <tool>`

One per tool call (span kind `TOOL`), under the turn. Keyed by Hermes's `tool_call_id`, so parallel calls never collide.

[//]: # (generated:tool:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `tool.name`, `gen_ai.tool.name` | both | string | Tool name |
| `gen_ai.tool.type` | gen_ai | string | `function` |
| `gen_ai.tool.call.id` | gen_ai | string | Hermes `tool_call_id`; without one, the `task_id`, unless that is only the session id (optional) |
| `gen_ai.operation.name` | gen_ai | string | `execute_tool` |
| `input.value`, `gen_ai.tool.call.arguments` | both | string | Tool args (JSON preview; **full** for `mcp_*` tools in `content_capture: full`) |
| `output.value` | OpenInference | string | Tool result preview |
| `gen_ai.tool.call.result` | gen_ai | string | Tool result as JSON: a plain-text result is a JSON string (preview; **full** for `mcp_*` tools in `content_capture: full`). Clipped plain text still parses; a clipped JSON result does not, so check `hermes.preview.result.truncated` |
| `hermes.preview.input.truncated`, `hermes.preview.input.original_chars`, `hermes.preview.output.truncated`, `hermes.preview.output.original_chars`, `hermes.preview.result.truncated`, `hermes.preview.result.original_chars` | hermes | bool, int | Set only when the args, result, or result-JSON preview was clipped: `true` and the original length (optional) |
| `hermes.tool.result.chars` | hermes | int | Size of the result string the model receives, every tool |
| `hermes.terminal.output.chars`, `hermes.terminal.returncode`, `hermes.terminal.env_type` | hermes | int, int, string | Terminal tool only: the output size as the terminal tool handed it to Hermes' transform stage (after the capture window, before the head+tail limit, whitespace strip and redaction), the exit code and the environment type, observed on `transform_terminal_output` ([hooks](/reference/hooks#transform_terminal_output)) |
| `hermes.terminal.output.truncated`, `hermes.terminal.output.dropped_chars` | hermes | bool, int | Terminal tool only: whether Hermes' output limit cut the output before the model saw it, and by how many characters (`dropped_chars` only when `true`). Read from Hermes' own record of the cut (the `output_total_chars` field of a capture-window spill, or the `[OUTPUT TRUNCATED - N chars omitted …]` notice of the head+tail limit), never from a size comparison, so whitespace stripping, ANSI removal and redaction are not mistaken for truncation |
| `hermes.tool.target` | hermes | string | First non-empty `path` / `file_path` / `target` / `url` / `uri` arg (optional); left out with `capture_tool_target: false` |
| `hermes.tool.command` | hermes | string | First non-empty `command` / `cmd` arg (optional); left out with `capture_tool_command: false` |
| `hermes.tool.outcome` | hermes | string | `error` · `timeout` · `blocked` · `cancelled` from Hermes' hook status or the tool's own result status; `completed` means the tool returned and nothing reported a failure |
| `hermes.tool.blocked_by` | hermes | string | Which governance floor blocked the call — `deny_rule` · `hardline` · `stdin_password_guard` (optional; only when positively classified, `outcome=blocked`) |
| `hermes.tool.decided_by` | hermes | string | `hard_floor` on the tool span when a floor (not a human) blocked the call; see also `hermes.approval.decided_by` on `hermes.approval` spans (optional) |
| `hermes.tool.git_commit` | hermes | bool | `true` when a terminal command was a `git commit` (matched as a word, so `git commit-tree` is not one) that exited 0: the call the commit counter ([metrics](/reference/metrics)) and the `commit` [event](/reference/log-events#commit) came from (optional) |
| `error.message` | OTel | string | Why the call failed when the outcome is `error`: the result's `error` text, else its `message`, else the exit code and the last line of output, as in `exit 124: [Command timed out after 180s]` (optional); left out with `capture_error_message: false` |
| `hermes.skill.name`, `hermes.skill.source` | hermes | string | Bare skill name and `skill_view` / `path_match` when the call loaded a skill (optional) |
| `hermes.tool.cpu.utilization.avg`, `hermes.tool.cpu.utilization.peak` | hermes | float | Process-tree CPU (0..1) during the call — `host_metrics` only |
| `hermes.tool.gpu.utilization.avg`, `hermes.tool.gpu.utilization.peak` | hermes | float | Host GPU busy ratio (0..1) during the call — `host_metrics` + GPU only |

[//]: # (generated:tool:end)

The utilization attributes are absent when host metrics are off or the tool finished between two samples. See [Host & GPU metrics](/configuration/host-metrics).

## `hermes.skill <name>`

One per skill loaded this turn (`skill_spans: true`), under the turn. Opens when the loading tool call ends; closes at turn end.

[//]: # (generated:skill:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `hermes.skill.name`, `gen_ai.skill.name` | hermes / gen_ai | string | Bare skill name as Hermes names it |
| `hermes.skill.source` | hermes | string | `skill_view` · `path_match` |
| `hermes.skill.path` | hermes | string | Directory holding the skill's `SKILL.md`, as reported by `skill_view` (`skill_dir`) or resolved from the file the tool read; omitted when unknown, never derived from the name (optional) |
| `hermes.span_kind` | hermes | string | `skill` |
| `gen_ai.operation.name` | gen_ai | string | `execute_skill` |
| `hermes.skill.result_status` | hermes | string | Turn outcome at close (`completed` · `interrupted` · …) |

[//]: # (generated:skill:end)

## `hermes.approval <pattern>`

One per human-in-the-loop (or smart-guardian) approval prompt, named `hermes.approval <pattern_key>`.

[//]: # (generated:approval:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `hermes.approval.pattern_key`, `hermes.approval.pattern_keys` | hermes | string | Hermes' approval pattern key, when reported (the span is then `hermes.approval <key>`, else `hermes.approval`) |
| `hermes.approval.surface` | hermes | string | `cli` · `telegram` · … (optional) |
| `hermes.approval.command`, `hermes.approval.description` | hermes | string | Gated command and Hermes' description (previews; optional) |
| `gen_ai.tool.call.id` | gen_ai | string | Correlates to the gated `execute_tool <tool>` span (optional) |
| `hermes.span_kind` | hermes | string | `approval` |
| `hermes.approval.granted`, `hermes.approval.timed_out` | hermes | bool | Outcome flags |
| `hermes.approval.choice` | hermes | string | `once` · `session` · `always` · `deny` · `timeout` · `smart_approve` · `smart_deny` · `notify_failed` |
| `hermes.approval.decided_by` | hermes | string | `aux_llm` for smart-guardian verdicts, empty for a human answer (optional) |
| `hermes.approval.duration_ms` | hermes | float | Decision wait time |

[//]: # (generated:approval:end)

## `human_input.*`

One per wait on a person (a `clarify` question, a password prompt), named `human_input.<kind>`, under the turn's in-flight span. An approval wait has its own `hermes.approval` span instead. Hermes redacts the prompt before the plugin sees it.

[//]: # (generated:human-input:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `hermes.span_kind` | hermes | string | `human_input` |
| `hermes.human_input.kind` | hermes | string | Hermes's kind of wait: `clarify`, a password prompt, … (an approval wait has its own `hermes.approval` span and is only counted) |
| `hermes.human_input.prompt` | hermes | string | What the person was asked, as Hermes redacted it; a preview under `content_capture` (optional) |
| `hermes.human_input.outcome` | hermes | string | How the wait ended, as Hermes reports it (`error` when it reported nothing) |
| `hermes.human_input.wait_s` | hermes | float | Seconds the agent waited on the person (optional) |

[//]: # (generated:human-input:end)

## `kanban.*`

One per board transition ([hooks](/reference/hooks#kanban-board-transitions)), opened and closed at once. `kanban.claim`, `kanban.spawn`, `kanban.worker_exit` and `kanban.stale_claim` come from the dispatcher; `kanban.complete` and `kanban.block` from the worker. One run of a card is one trace rooted at `kanban.claim` ([span hierarchy](/architecture/span-hierarchy#kanban)).

[//]: # (generated:kanban:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `hermes.span_kind` | hermes | string | `kanban` |
| `hermes.kanban.event` | hermes | string | `claimed` · `spawned` · `worker_exited` · `stale_claim` · `completed` · `blocked` |
| `hermes.kanban.task_id`, `hermes.kanban.board`, `hermes.kanban.assignee`, `hermes.kanban.run_id` | hermes | string | The card, its board, the profile assigned to it and the attempt (`run_id` as a string); the join across the dispatcher's and the worker's traces |
| `hermes.kanban.worker_pid` | hermes | int | The worker process (`kanban.spawn`, `kanban.worker_exit`, `kanban.stale_claim`) |
| `hermes.kanban.exit_kind`, `hermes.kanban.exit_code`, `hermes.kanban.retry_status` | hermes | string, int, string | How the worker process ended (`clean_exit` · `rate_limited` · `nonzero_exit` · `signaled` · `unknown`), its exit code, and what the dispatcher does next (`kanban.worker_exit`; `retry_status` also on `kanban.stale_claim`) |
| `hermes.kanban.heartbeat_stale` | hermes | bool | Whether the reclaimed claim had stopped heart-beating (`kanban.stale_claim`) |
| `hermes.kanban.outcome` | hermes | string | `completed` · `blocked` on the worker-side spans and on the worker's `hermes.turn`; the dispatcher's own outcome word on `kanban.worker_exit` (`crashed`, `timed_out`, …) |
| `hermes.kanban.summary`, `hermes.kanban.reason` | hermes | string | The worker's hand-off summary (`kanban.complete`) or block reason (`kanban.block`), preview-clipped; absent when `capture_previews=false` |

[//]: # (generated:kanban:end)

The worker's `hermes.turn` additionally carries `hermes.kanban.task_id`, `hermes.kanban.board`, `hermes.kanban.run_id` and `hermes.kanban.outcome` once the card is completed or blocked.

## Sub-agent session {#sub-agent-session}

One per delegated child agent: the child's `invoke_agent hermes.session` (span kind `AGENT`), under the parent's turn, beside its `execute_tool delegate_task`. The child's `hermes.turn` nests under it. A child that runs several turns gets one session span per turn.

[//]: # (generated:subagent:start)

| Attribute | Convention | Type | Meaning |
|---|---|---|---|
| `gen_ai.operation.name`, `gen_ai.agent.name` | gen_ai | string | `invoke_agent` / child role (`gen_ai.agent.name` absent when no role was reported) |
| `hermes.subagent.role`, `hermes.subagent.goal` | hermes | string | Child role (only when Hermes reports one) and delegated goal (preview). The delegation is the child's `invoke_agent hermes.session` span, a child of the parent's turn, with `hermes.span_kind=subagent` and `hermes.execution_surface=subagent`; a child that runs several turns gets one session span per turn, the stop attributes on the last |
| `input.value` | OpenInference | string | The goal preview |
| `hermes.subagent.child_session_id`, `hermes.subagent.child_id` | hermes | string | Child session / sub-agent ids |
| `hermes.subagent.parent_session_id`, `hermes.subagent.parent_turn_id`, `hermes.subagent.parent_id` | hermes | string | Parent identity |
| `hermes.subagent.status`, `hermes.subagent.duration_ms`, `hermes.subagent.summary`, `output.value` | hermes / OpenInference | mixed | On stop: reported `child_status`, wall-clock, result summary |
| `hermes.subagent.model_inherited` | hermes | bool | Set when the child's turn starts, with `gen_ai.request.model` (the child's model): whether the child runs on its parent's model (`false` with `delegation.model` set) |
| `hermes.subagent.usage.input_tokens`, `hermes.subagent.usage.output_tokens`, `hermes.subagent.usage.total_tokens`, `hermes.subagent.api_call_count` | hermes | int | On stop: tokens and API calls of the child's whole subtree (its own turns plus every delegation it made); namespaced so the child's `gen_ai.usage.*` is not counted twice by a reader that sums agent spans |
| `hermes.subagent.cost.usage`, `hermes.subagent.cost.status` | hermes | mixed | On stop: the subtree's USD and pricing status, by the turn root's rule (an amount only when every call was priced) |
| `hermes.subagent.swept` | hermes | bool | `true` when the delegation was closed by its TTL (`subagent_span_ttl_ms`) because `subagent_stop` never arrived |

[//]: # (generated:subagent:end)

## GenAI message schema {#gen-ai-message-schema}

`gen_ai.input.messages`, `gen_ai.output.messages` and `gen_ai.system_instructions` follow the
[OTel GenAI semantic conventions](https://github.com/open-telemetry/semantic-conventions-genai)
(`model/gen-ai/gen-ai-{input,output}-messages.json`): every message is a role plus a list of parts.

```json
[
  {"role": "system", "parts": [{"type": "text", "content": "You are Hermes."}]},
  {"role": "user", "parts": [{"type": "text", "content": "Weather tomorrow?"}]},
  {"role": "assistant", "parts": [
    {"type": "tool_call", "id": "call_1", "name": "web_search", "arguments": {"q": "weather"}}
  ]},
  {"role": "tool", "parts": [{"type": "tool_call_response", "id": "call_1", "response": "sunny"}]}
]
```

Hermes's own message shape (`{"role", "content", "tool_calls"}`) is converted: text and content-part
lists become `text` parts, images `uri` parts, reasoning `reasoning` parts, assistant tool calls
`tool_call` parts (arguments parsed from JSON when they parse) and `role: tool` messages
`tool_call_response` parts; a `developer` role becomes `system`. `input.value` and `output.value`
keep the message list exactly as sent to the provider.
