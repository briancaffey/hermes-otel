"""The plugin's telemetry vocabulary, in one place (#404).

Every attribute name the plugin emits, the fallback chains readers use to
find a value under either convention (OpenInference ``llm.*`` / ``input.value``
for Phoenix and OTel GenAI ``gen_ai.*`` for everything else), the span-kind
classification and the event names. Pure data: no OpenTelemetry import, so
the dashboard package, the query CLI, the scripts and the generator can all
import it.

What derives from this module:

* The tables of ``website/docs/reference/span-attributes.md`` are rendered
  from :data:`ROWS` by ``scripts/gen_semconv.py`` (``--check`` fails when they
  drift, #523); the page keeps its prose.
* ``dashboard-ui/src/core/semconv.generated.ts`` carries the key chains and the
  span-kind table for ``lib.ts``, written by ``scripts/gen_semconv.py``.
* ``hermes_otel/dashboard/backends/_attrs.KNOWN_ATTRIBUTES`` is
  :data:`ATTRIBUTE_NAMES`.
* ``local_summary.span_kind`` / ``local_store._kind_sql`` and the query CLI (``query_render``,
  ``query_sources``) read the key chains and :data:`SPAN_KINDS` from here.

Adding an attribute: emit it in a hook, add it to a :class:`Row` here (its own,
or an existing row it shares a meaning with), run ``python scripts/gen_semconv.py``
and commit the regenerated TypeScript and reference page. The hook literal is
checked against the registry.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

from .span_names import AGENT_KIND as _AGENT_KIND
from .span_names import TURN as _TURN


@dataclass(frozen=True)
class Row:
    """One row of the span-attributes reference page.

    ``names`` are the attributes the row lists together (one row documents
    a family that shares a meaning); ``where`` is the table the row sits in:
    a page table (see ``TABLES`` in ``scripts/gen_semconv.py``) or one of
    ``event`` / ``log record`` / ``backend`` for names that exist in the
    registry but are documented on the log-events page or only derived by a
    backend. ``group`` is the registry's own topic (session, usage, tool, ...),
    ``type`` and ``doc`` are the row's Type and Meaning cells. An attribute may
    appear in several rows (``gen_ai.operation.name`` is ``invoke_agent`` on a
    root and ``chat`` on a model call); the first row is its home.
    """

    names: Tuple[str, ...]
    where: str
    group: str
    type: str
    doc: str


ROWS: Tuple[Row, ...] = (
    # ── Resource ──
    Row(
        ("service.name",),
        "Resource",
        "resource",
        "string",
        "`hermes-agent`; the named profile (`coder`) with `service_name_from_profile: true`; the `service_name` setting (`HERMES_OTEL_SERVICE_NAME`) over both, `OTEL_SERVICE_NAME` over that, and `resource_attributes:` over everything",
    ),
    Row(
        ("service.namespace",),
        "Resource",
        "resource",
        "string",
        "`hermes-agent`, only with `service_name_from_profile: true` and a named profile active (see [Profiles](/configuration/profiles#one-service-per-profile))",
    ),
    Row(
        ("service.instance.id",),
        "Resource",
        "resource",
        "string",
        "UUID generated once per process — keeps two Hermes processes on different metric series",
    ),
    Row(
        ("service.version",),
        "Resource",
        "resource",
        "string",
        "Plugin version, read from the shipped `plugin.yaml`",
    ),
    Row(("process.pid",), "Resource", "resource", "int", "Process id"),
    Row(
        ("os.type",),
        "Resource",
        "resource",
        "string",
        "Operating system in the OTel spelling (`darwin`, `linux`, `windows`), from `platform.system()`, so a fleet can be split by platform (#476)",
    ),
    Row(
        ("host.arch",),
        "Resource",
        "resource",
        "string",
        "CPU architecture in the OTel spelling (`arm64`, `amd64`, `x86` …), from `platform.machine()` (#476)",
    ),
    Row(
        ("openinference.project.name",),
        "Resource",
        "resource",
        "string",
        "`project_name` / `OTEL_PROJECT_NAME` (the Phoenix project); optional",
    ),
    Row(
        ("hermes.kanban.task_id", "hermes.kanban.board", "hermes.kanban.run_id"),
        "Resource",
        "kanban",
        "string",
        "The kanban card, its board and the attempt a dispatcher-spawned worker is running, from `HERMES_KANBAN_TASK` / `_BOARD` / `_RUN_ID`. Only when the task is set: Hermes pins the board into every chat's environment, so the board alone never marks a worker",
    ),
    Row(
        ("host.name",), "Resource", "resource", "string", "Hostname, only when `host_metrics: true`"
    ),
    Row(
        ("wandb.entity", "wandb.project"),
        "Resource",
        "resource",
        "string",
        "W&B Weave routing (when configured)",
    ),
    Row(
        ("telemetry.sdk.name", "telemetry.sdk.version", "telemetry.sdk.language"),
        "Resource",
        "resource",
        "string",
        "Set by the OTel SDK",
    ),
    # ── Every span ──
    Row(
        ("openinference.span.kind",),
        "Every span",
        "span_kind",
        "string",
        "`AGENT` (`invoke_agent hermes.session`, a sub-agent's too) · `CHAIN` (`hermes.turn`, `hermes.logical_llm_call`) · `LLM` (`chat <model>`) · `TOOL` (`execute_tool <tool>`) · `GENERAL` (skill, approval, human_input, kanban)",
    ),
    Row(
        ("traceloop.span.kind",),
        "Every span",
        "span_kind",
        "string",
        "The same span kinds in Traceloop's lowercase vocabulary: `agent` (the session span) · `workflow` (the turn, the logical call) · `tool` (`execute_tool <tool>`) · `task` (everything else; Traceloop has no LLM kind, model spans are identified by `gen_ai.*`) · `unknown`. Filter on this from openllmetry-aware tools such as `opentelemetry-mcp` (since 1.26.0; earlier releases wrote the OpenInference spelling here, #382)",
    ),
    Row(
        ("hermes.turn.number",),
        "Every span",
        "turn",
        "int",
        "1-based index of the user prompt within the session. A session resumed in a new process (`hermes -r`) continues from the user prompts in its conversation; after a context compaction the count can only stay or grow. On the turn, its session span and every `hermes.logical_llm_call` / `chat <model>` / `execute_tool <tool>` span of the turn",
    ),
    Row(
        ("session.id", "session_id"),
        "Every span",
        "session",
        "string",
        "Hermes session id, on the root and on `hermes.logical_llm_call` / `chat <model>` / `execute_tool <tool>` / a sub-agent's session span; `session_id` is the plugin's oldest spelling of the same value, kept for dashboards built on it",
    ),
    Row(
        ("gen_ai.conversation.id",),
        "Every span",
        "session",
        "string",
        "Same id, gen_ai spelling, wherever `gen_ai.operation.name` is set",
    ),
    Row(
        ("correlation.id",),
        "Every span",
        "session",
        "string",
        "A correlation id the host passed on the hook (`correlation_id` / `correlation.id` / `x-correlation-id` …), reused on every span of that session. Hermes 0.21 passes none, so the attribute is absent; group by `session.id` instead",
    ),
    Row(
        ("hermes.span.ended_by", "hermes.span.sweep_reason"),
        "Every span",
        "turn",
        "string",
        "On a child span (`execute_tool <tool>` / `chat <model>` / `hermes.logical_llm_call` / `hermes.approval` / `hermes.skill`) the plugin ended on the operation's behalf because the operation's own end hook never came: `ended_by` is `sweep` and `sweep_reason` says why, `turn_end` (still open at `on_session_end`) · `session_end` (at finalize / reset) · `turn_failed` (every API attempt of the turn failed and the next turn closed it) · `ttl` (the [orphan sweep](/architecture/orphan-sweep), `root_span_ttl_ms`) · `shutdown` · `turn_not_started` (the turn the operation was made for never began). `ended_by` is `superseded`, with no `sweep_reason` and no status, on a `chat <model>` span whose request Hermes retried without firing `post_api_request` or `api_request_error` for it: the span ends when the retry starts (#701). Absent on a normally ended span (#477)",
    ),
    Row(
        ("user.id", "hermes.sender.id"),
        "Every span",
        "session",
        "string",
        "Gateway sender identity — only with `capture_sender_id: true`. `user.id` is `platform:sender`",
    ),
    # ── invoke_agent hermes.session (2.0, #728) ──
    Row(
        ("hermes.execution_surface",),
        "invoke_agent hermes.session",
        "session",
        "string",
        "Where the agent ran, Hermes's `platform` as NeMo Relay reports it: `cli` (the CLI, `chat -q` and `hermes -z`) · `api_server` · `cron` · `subagent` (a delegated child) · a gateway platform (`telegram`, `discord`, …) · `unknown` when Hermes named none. Also on `hermes.turn`",
    ),
    Row(
        ("gen_ai.operation.name", "gen_ai.agent.name"),
        "invoke_agent hermes.session",
        "model",
        "string",
        "`invoke_agent` / the agent: the profile's agent name on a top-level turn, the child role on a sub-agent's. NeMo Relay sets `gen_ai.agent.name=hermes.session` (the span's name); the plugin keeps the agent's real name on purpose",
    ),
    Row(
        ("session.id", "hermes.session_id", "gen_ai.conversation.id"),
        "invoke_agent hermes.session",
        "session",
        "string",
        "The Hermes session id (absent on an auxiliary call made outside any session)",
    ),
    Row(
        ("hermes.session.kind", "hermes.platform"),
        "invoke_agent hermes.session",
        "session",
        "string",
        "As on the turn",
    ),
    Row(
        ("hermes.turn.number",),
        "invoke_agent hermes.session",
        "turn",
        "int",
        "The turn's number, set when the turn ends: with the default `trace_scope: turn` the session span covers one turn (the trace stays one per turn); with `trace_scope: session`, the latest turn's",
    ),
    Row(
        (
            "llm.model_name",
            "llm.provider",
            "gen_ai.request.model",
            "gen_ai.response.model",
            "gen_ai.provider.name",
            "hermes.provider",
            "input.value",
            "output.value",
        ),
        "invoke_agent hermes.session",
        "model",
        "string",
        "`trace_scope: turn` only: copied from the turn when it ends (model, provider, prompt, answer, as the turn carries them under `content_capture`), so a backend's trace list, model filter and free-text search find the turn on the root. Not set with `trace_scope: session`, whose turns may differ",
    ),
    Row(
        ("hermes.session.turn_count", "hermes.session.end_reason"),
        "invoke_agent hermes.session",
        "session",
        "int, string",
        "`trace_scope: session` only (#735): how many turns the span covers, and why it ended: `finalize` · `reset` (the session ended) · `idle_timeout` (no turn for `session_idle_timeout_ms`) · `process_exit`",
    ),
    Row(
        (
            "gen_ai.usage.input_tokens",
            "gen_ai.usage.output_tokens",
            "gen_ai.usage.total_tokens",
            "hermes.cost.usage",
            "hermes.cost.status",
        ),
        "invoke_agent hermes.session",
        "usage",
        "int, float, string",
        "The turn's GenAI usage and cost roll-up, set when the turn ends (every `gen_ai.usage.*` / `hermes.cost.*` the turn carries; the OpenInference `llm.token_count.*` stay on the turn only, so a reader summing them counts the turn once); with `trace_scope: session` the numbers are summed over the span's turns",
    ),
    Row(
        ("hermes.trace.remote_parent", "hermes.session.previous_id"),
        "invoke_agent hermes.session",
        "session",
        "bool, string",
        "As on the turn; the span links (`previous_session`, a kanban claim's or remote parent's context) are on this span",
    ),
    Row(
        ("hermes.auxiliary.task", "hermes.span.after_turn"),
        "invoke_agent hermes.session",
        "model",
        "string, bool",
        "On the session span opened for an auxiliary call made with no turn open: its task, and `true` when it followed a turn that had ended (then linked to it, `hermes.link=turn_root`)",
    ),
    # ── hermes.turn: start ──
    Row(
        ("hermes.session.kind",),
        "hermes.turn: start",
        "session",
        "string",
        "`session` · `cron` (from Hermes' `session_type` / `origin` / `run_type` when a host passes one; Hermes 0.21 passes none, so `cron` comes from a cron platform and everything else is `session`)",
    ),
    Row(
        ("hermes.session_id",),
        "hermes.turn: start",
        "session",
        "string",
        "Session id (pre-existing spelling; `session.id` is the standard one)",
    ),
    Row(
        ("llm.model_name",), "hermes.turn: start", "model", "string", "Model the turn started with"
    ),
    Row(
        ("hermes.platform",),
        "hermes.turn: start",
        "session",
        "string",
        "The Hermes surface the turn ran on: `cli` · `telegram` · `discord` · `cron` · … (never reported as a provider)",
    ),
    Row(
        ("hermes.profile",),
        "hermes.turn: start",
        "session",
        "string",
        "The Hermes profile that ran the turn: `default`, the profile id under `~/.hermes/profiles/`, or `custom`. Also a resource attribute and the `profile` label on every metric ([profiles](/configuration/profiles))",
    ),
    Row(
        ("hermes.llm.output.chars",),
        "hermes.turn: start",
        "turn",
        "int",
        "Size of the turn's final response text, observed on `transform_llm_output` ([hooks](/reference/hooks#transform_llm_output)); absent when the finalizer did not run (optional)",
    ),
    Row(
        ("llm.provider", "gen_ai.provider.name", "gen_ai.system"),
        "hermes.turn: start",
        "model",
        "string",
        "The LLM provider the turn's API calls reported, set at **end**; absent when no API call reported one. Hermes 0.21 passes no provider on `on_session_start`. Each carries its convention's well-known spelling when there is one for the Hermes id (`gen_ai.*`: `x_ai`, `aws.bedrock`, `gcp.vertex_ai`, `gcp.gemini`, `azure.ai.inference`, `openai` for `openai-api` / `openai-codex`; `llm.provider`: `xai`, `aws`, `google`, `azure`, `moonshot`, `minimax`), else the raw id (`openrouter`, `nvidia`, `custom` …) (#475)",
    ),
    Row(
        ("hermes.provider",),
        "hermes.turn: start",
        "model",
        "string",
        "The provider id exactly as Hermes names it (`xai`, `bedrock`, `openai-api`, `openrouter` …), beside the convention spellings in `gen_ai.provider.name` / `llm.provider`, wherever those are set (#475)",
    ),
    Row(("gen_ai.request.model",), "hermes.turn: start", "model", "string", "Model name"),
    Row(
        ("hermes.turn.stop_reason",),
        "hermes.turn: start",
        "session",
        "string",
        "Set when `agent_loop_stopped` fires for the turn (`/stop`, the `/new` fast path): the reason Hermes gives; a stopped turn whose end never arrives is swept as `interrupted`, not `timed_out`",
    ),
    Row(
        ("hermes.turn.verify_nudges",),
        "hermes.turn: start",
        "session",
        "int",
        "How many times `pre_verify` fired this turn (the agent edited code and was about to finish); never the paths or the response",
    ),
    Row(
        ("hermes.turn.trigger",),
        "hermes.turn: start",
        "session",
        "string",
        "What started the turn: `user` (CLI, TUI, desktop, a gateway platform, ACP), `cron`, `kanban` (a worker), `subagent` (a delegated child), `a2a`, `api` (the API server), `oneshot` (`hermes -z`, an unattended one-shot turn; `chat -q` is `user`), `curator`, `batch` or `system`. `/loop`, `/heartbeat` and `/goal` re-entries and bot-to-bot DMs are not observable at turn start and classify as the turn they ride on (#444)",
    ),
    Row(
        ("hermes.agent.model_override",),
        "hermes.turn: start",
        "model",
        "bool",
        "Whether the turn runs on a model other than the profile's `model.default` (a `delegation.model` child, a kanban `--model` worker, a cron job's own model, `-m`, `/model`); absent when either is unknown",
    ),
    Row(("gen_ai.operation.name",), "hermes.turn: start", "model", "string", "`invoke_agent`"),
    Row(
        ("gen_ai.agent.name",),
        "hermes.turn: start",
        "model",
        "string",
        "The host's `agent_name` when it passes one, else the active named profile (`coder`), else `hermes-agent`; Weave shows it as the agent",
    ),
    Row(
        ("wandb.is_turn", "wandb.thread_id"),
        "hermes.turn: start",
        "model",
        "bool / string",
        "Marks a Weave conversation turn and groups turns by session",
    ),
    Row(
        ("weave.agent.version",),
        "hermes.turn: start",
        "model",
        "string",
        "Plugin version (optional)",
    ),
    Row(
        ("hermes.trace.remote_parent",),
        "hermes.turn: start",
        "session",
        "bool",
        "`true` when the root was parented under the span an outer process named in `HERMES_OTEL_TRACEPARENT` ([env vars](/reference/env-vars#join-an-outer-trace), #474); absent otherwise",
    ),
    Row(
        ("hermes.session.synthesized",),
        "hermes.turn: start",
        "session",
        "bool",
        "`true` on continuation turns: Hermes fires `on_session_start` only for a session's first turn, so later turns open their root lazily at the first hook of the turn (optional)",
    ),
    Row(
        ("hermes.turn.fork",),
        "hermes.turn: start",
        "session",
        "bool",
        "`true` on a turn Hermes ran without `pre_llm_call` or `on_session_end`, such as the background memory and skill review, which shares its parent's session id: the root opens at the fork's first API request and ends when Hermes accepts its final text at `transform_llm_output` (`hermes.turn.exit_reason` `fork_final_reply`), or when the session's next turn starts first: interrupted (`fork_superseded`) if a request or tool was still in flight, else completed at its last span's end (`fork_no_reply`) (optional)",
    ),
    Row(
        ("hermes.turn.resumed_after_sweep",),
        "hermes.turn: start",
        "session",
        "bool",
        "`true` on a root the plugin reopened because a request, tool, approval or delegation arrived for a turn whose root the [orphan sweep](/architecture/orphan-sweep#spans-that-arrive-after-a-sweep) had already closed as `timed_out`: the rest of that turn's spans nest under it, in a second trace of the same session (optional)",
    ),
    Row(
        ("hermes.session.previous_id",),
        "hermes.turn: start",
        "session",
        "string",
        "The session this one replaced (`/new`, `/reset`); the root also carries a span link (`hermes.link=previous_session`) to that session's last root (optional)",
    ),
    Row(
        ("hermes.session.rotated",),
        "hermes.turn: start",
        "session",
        "bool",
        "`true` on a root whose session id was retired mid-turn by a compaction rotation (`post_compaction`): the in-flight turn's state was migrated to the successor id, so the turn closes as `completed` instead of the old root timing out (optional)",
    ),
    Row(
        ("hermes.session.rotated_from",),
        "hermes.turn: start",
        "session",
        "string",
        "The retired session id this root was opened under; the first one when the turn rotated more than once (optional)",
    ),
    Row(
        ("hermes.session.rotation_count",),
        "hermes.turn: start",
        "session",
        "int",
        "How many times a compaction rotated the session id during this turn (optional)",
    ),
    Row(
        (
            "hermes.compaction.kind",
            "hermes.compaction.reason",
            "hermes.compaction.before_tokens",
            "hermes.compaction.after_tokens",
            "hermes.compaction.messages_removed",
        ),
        "hermes.turn: start",
        "session",
        "string / int",
        "Compaction facts from `post_compaction` on a rotated root, of the latest rotation when there were several: `kind` (`summarize`), `reason` (`pre_api`, `post_tool`, `overflow`, ...), and the token counts and message delta at commit (optional)",
    ),
    Row(
        ("hermes.session.finalize_reason", "hermes.session.reset_reason"),
        "hermes.turn: start",
        "session",
        "string",
        "Set when a still-open root was closed by `on_session_finalize` / `on_session_reset`, with `hermes.turn.final_status` `finalized` / `reset` (optional)",
    ),
    Row(
        ("hermes.link",),
        "hermes.turn: start",
        "session",
        "string",
        "On a span **link**: `previous_session` on the link from a replacing session's first session span to the old session's last turn; `turn_root` on the link from the session span of an auxiliary call that started after its turn ended to that turn",
    ),
    Row(
        (
            "hermes.session_id",
            "hermes.session.turn_count",
            "hermes.session.duration_s",
            "hermes.session.finalize_reason",
            "hermes.session.reset_reason",
        ),
        "hermes.turn: start",
        "session",
        "mixed",
        "On the **log record** `on_session_finalize` / `on_session_reset` emit (exported with `capture_logs`), not on a span",
    ),
    Row(
        ("hermes.cron.job_id",),
        "hermes.turn: start",
        "session",
        "string",
        "Cron job id, `cron` turns only: from the hook payload, else parsed from the scheduler's `cron_<job id>_<timestamp>` session id (optional)",
    ),
    Row(
        ("hermes.session.is_subagent",),
        "hermes.turn: start",
        "session",
        "bool",
        "`true` on a delegated child's own root (optional)",
    ),
    Row(
        ("hermes.subagent.role", "hermes.subagent.parent_session_id"),
        "hermes.turn: start",
        "subagent",
        "string",
        "On a delegated child's root (optional)",
    ),
    # ── hermes.turn: end ──
    Row(
        ("hermes.session.completed", "hermes.session.interrupted"),
        "hermes.turn: end",
        "session",
        "bool",
        "Hook payload flags",
    ),
    Row(
        ("hermes.turn.final_status",),
        "hermes.turn: end",
        "turn",
        "string",
        "`completed` · `interrupted` · `failed` · `incomplete` · `timed_out` · `finalized` · `reset` — from Hermes' `completed` / `interrupted` / `failed` flags (`timed_out` from the orphan sweep; `finalized` / `reset` when a session boundary closed the root; `failed` also when the turn's last API attempt failed and Hermes never ended it, #467). On a `hermes.turn.fork` root Hermes reports no outcome and the plugin infers it: `completed` or `interrupted`",
    ),
    Row(
        ("hermes.session.failed",),
        "hermes.turn: end",
        "session",
        "bool",
        "Hermes' `failed` flag on `on_session_end`",
    ),
    Row(
        ("hermes.turn.exit_reason",),
        "hermes.turn: end",
        "turn",
        "string",
        "Hermes' `turn_exit_reason` (`interrupted_by_user`, `guardrail_halt`, `context_compression_timeout`, `max_iterations_reached(n/m)` …), when reported. The plugin's own `swept_idle` on a root the [orphan sweep](/architecture/orphan-sweep) closed as `timed_out`: the turn was idle for the TTL, and may still resume in a new root. The plugin's own `turn_not_started` when an image was described for a message whose turn never began. On a `hermes.turn.fork` root, where Hermes reports none, the plugin's own `fork_final_reply` · `fork_no_reply` · `fork_superseded` (how the root was closed, not why the fork's loop stopped)",
    ),
    Row(
        ("hermes.turn.tool_count", "hermes.turn.tools"),
        "hermes.turn: end",
        "turn",
        "int / string",
        "Distinct tool names (sorted CSV, ≤500 chars)",
    ),
    Row(
        ("hermes.turn.tool_targets", "hermes.turn.tool_commands"),
        "hermes.turn: end",
        "turn",
        "string",
        "`|`-joined distinct paths/URLs and shell commands; left out with `capture_tool_target: false` / `capture_tool_command: false`",
    ),
    Row(
        ("hermes.turn.tool_outcomes",),
        "hermes.turn: end",
        "turn",
        "string",
        "Sorted CSV of distinct outcomes",
    ),
    Row(
        ("hermes.turn.skill_count", "hermes.turn.skills"),
        "hermes.turn: end",
        "turn",
        "int / string",
        "Skills that loaded successfully this turn",
    ),
    Row(
        ("hermes.turn.api_call_count",),
        "hermes.turn: end",
        "turn",
        "int",
        "`pre_api_request` hooks fired",
    ),
    Row(
        ("hermes.turn.image_count",),
        "hermes.turn: end",
        "turn",
        "int",
        "Different images a model looked at for this turn: sent with the prompt or opened by a tool, by the main model or by the `vision` helper. An image the history only carries along is not counted; one sent again at another size is another image (optional; absent when there were none)",
    ),
    Row(
        ("hermes.turn.auxiliary.api_call_count", "hermes.turn.auxiliary.error_count"),
        "hermes.turn: end",
        "turn",
        "int",
        "Auxiliary LLM attempts that ran under this turn (titling, compression, MoA, vision, …) and how many failed (optional)",
    ),
    Row(
        ("hermes.turn.auxiliary.input_tokens", "hermes.turn.auxiliary.output_tokens"),
        "hermes.turn: end",
        "turn",
        "int",
        "Their token sum, reported **beside** `gen_ai.usage.*`, never inside it: the `moa` provider's main-loop `chat <model>` span already carries what the MoA facade returns (optional)",
    ),
    Row(
        ("hermes.turn.auxiliary.cost.usage", "hermes.turn.auxiliary.cost.status"),
        "hermes.turn: end",
        "turn",
        "float / string",
        "Their USD sum, with the same `actual` · `estimated` · `partial` · `included` · `unknown` rule as `hermes.cost.status` (optional)",
    ),
    Row(
        ("hermes.cost.usage",),
        "hermes.turn: end",
        "cost",
        "float",
        "The turn's USD cost: the sum of its API calls' `hermes.cost.usage`, set **only when every call was priced** (optional)",
    ),
    Row(
        ("hermes.cost.status",),
        "hermes.turn: end",
        "cost",
        "string",
        "`actual` (every call provider-reported) · `estimated` · `partial` (some calls priced, some not: no total) · `included` (subscription route) · `unknown` (no price for the model); absent when no call reported usage",
    ),
    Row(("gen_ai.response.model",), "hermes.turn: end", "model", "string", "Model at turn end"),
    Row(
        ("error.type",),
        "hermes.turn: end",
        "error",
        "string",
        "Most recent provider error class this turn (optional)",
    ),
    Row(
        ("input.value", "output.value"),
        "hermes.turn: end",
        "content",
        "string",
        "First user message / final assistant response of the turn (previews; optional)",
    ),
    # ── hermes.turn: model input and output (pre_llm_call / post_llm_call; 1.x llm.*) ──
    Row(
        ("input.mime_type",),
        "hermes.turn: end",
        "content",
        "string",
        "`text/plain` for the user message, or `application/json` when `capture_conversation_history` puts the conversation JSON in `input.value`",
    ),
    Row(
        ("gen_ai.input.messages",),
        "hermes.turn: end",
        "content",
        "string (JSON)",
        "The turn's input in the [OTel GenAI parts schema](#gen-ai-message-schema)",
    ),
    Row(
        ("output.mime_type",),
        "hermes.turn: end",
        "content",
        "string",
        "`text/plain` (the final assistant response)",
    ),
    Row(
        (
            "hermes.preview.input.truncated",
            "hermes.preview.input.original_chars",
            "hermes.preview.output.truncated",
            "hermes.preview.output.original_chars",
        ),
        "hermes.turn: end",
        "content",
        "bool, int",
        "Set only when the input / output preview was clipped: `true` and the value's original length (optional)",
    ),
    Row(
        ("gen_ai.output.messages",),
        "hermes.turn: end",
        "content",
        "string (JSON)",
        "The final response in the [OTel GenAI parts schema](#gen-ai-message-schema), with the last request's finish reason",
    ),
    Row(
        ("hermes.conversation.message_count",),
        "hermes.turn: end",
        "turn",
        "int",
        "Message count when conversation capture is on (optional)",
    ),
    Row(
        ("hermes.conversation.dropped_messages",),
        "hermes.turn: end",
        "turn",
        "int",
        "How many of the oldest messages were left out to fit `conversation_history_max_chars`; one placeholder message stands in for them in `input.value` and `gen_ai.input.messages` (set only when some were)",
    ),
    # ── hermes.logical_llm_call ──
    Row(
        ("hermes.call_role",),
        "hermes.logical_llm_call",
        "model",
        "string",
        "`primary` (a step of the agent loop) or `auxiliary:<task>` (`auxiliary:title_generation`, `auxiliary:compression`, …), as NeMo Relay names it. Also on each `chat <model>` span",
    ),
    Row(
        ("llm.model_name",),
        "hermes.logical_llm_call",
        "model",
        "string",
        "Model of the step's first request",
    ),
    Row(
        ("llm.provider", "gen_ai.provider.name", "gen_ai.system"),
        "hermes.logical_llm_call",
        "model",
        "string",
        "The provider of the step's first request, in each convention's spelling",
    ),
    Row(("gen_ai.request.model",), "hermes.logical_llm_call", "model", "string", "Model name"),
    Row(("gen_ai.operation.name",), "hermes.logical_llm_call", "model", "string", "`chat`"),
    # ── chat <model>: start ──
    Row(
        ("hermes.call_role",),
        "chat: start",
        "model",
        "string",
        "The call role of the request's logical call: `primary` or `auxiliary:<task>`",
    ),
    Row(("llm.model_name", "llm.provider"), "chat: start", "model", "string", "Model / provider"),
    Row(
        ("gen_ai.request.model", "gen_ai.system", "gen_ai.provider.name"),
        "chat: start",
        "model",
        "string",
        "Model / provider (`gen_ai.system` is the legacy spelling Langfuse reads); the provider in the GenAI well-known spelling when there is one, else the Hermes id, which `hermes.provider` always carries (#475)",
    ),
    Row(("gen_ai.operation.name",), "chat: start", "model", "string", "`chat`"),
    Row(
        ("hermes.query_source",),
        "chat: start",
        "model",
        "string",
        "Which loop the call belongs to: `main` (the agent loop), `subagent` (a delegated child's own loop), `auxiliary` (a call Hermes made on the agent's behalf: titling, compression, MoA reference models and aggregator, vision, approval, the kanban decomposer, the `/goal` judge, …; [hooks](/reference/hooks#pre_auxiliary_call--post_auxiliary_call))",
    ),
    Row(
        ("hermes.auxiliary.task",),
        "chat: start",
        "model",
        "string",
        "The auxiliary task, as Hermes names it (`title_generation`, `compression`, `moa_reference`, `moa_aggregator`, `vision`, `approval`, `kanban_decomposer`, `triage_specifier`, `goal_judge`, …); `unknown` when it sent none. Auxiliary spans only",
    ),
    Row(
        ("hermes.span.after_turn",),
        "chat: start",
        "turn",
        "bool",
        "`true` on an auxiliary call that started after its session's turn had ended (title generation can fire after `on_session_end`): the call nests under an `invoke_agent hermes.session` span of its own, which carries a span link (`hermes.link=turn_root`) to the turn it followed rather than a parent that ended first. Set on that session span and on the `chat <model>` span (optional; auxiliary calls only)",
    ),
    Row(
        ("hermes.span.before_turn",),
        "chat: start",
        "turn",
        "bool",
        "`true` on an auxiliary call Hermes made for a message before its turn started: an image described for a model that cannot read images. The call opens the turn it is made for, so the turn's duration includes it (optional; `vision` calls only)",
    ),
    Row(
        ("hermes.request.image_count",),
        "chat: start",
        "model",
        "int",
        "Images in the request, those carried along in the conversation history and in tool results included. A count, so it is set at every `content_capture` setting (optional; absent when the request has none)",
    ),
    Row(
        ("llm.api_mode",),
        "chat: start",
        "model",
        "string",
        "`chat_completions` · `anthropic_messages` · `codex_responses` · …",
    ),
    Row(
        ("llm.request.message_count", "llm.request.approx_input_tokens", "llm.request.max_tokens"),
        "chat: start",
        "model",
        "int",
        "Request shape as Hermes reports it",
    ),
    Row(
        ("llm.request.tool_count",),
        "chat: start",
        "model",
        "int",
        "Tools offered on an auxiliary call, when any (optional; auxiliary spans only)",
    ),
    Row(
        (
            "gen_ai.request.max_tokens",
            "gen_ai.request.temperature",
            "gen_ai.request.top_p",
            "gen_ai.request.top_k",
            "gen_ai.request.frequency_penalty",
            "gen_ai.request.presence_penalty",
            "gen_ai.request.stream",
            "gen_ai.request.reasoning.level",
            "gen_ai.request.stop_sequences",
            "gen_ai.request.choice.count",
        ),
        "chat: start",
        "model",
        "mixed",
        "Request parameters, each only when Hermes passes it (optional)",
    ),
    Row(
        ("input.value", "input.mime_type", "gen_ai.input.messages"),
        "chat: start",
        "content",
        "string (JSON)",
        "**Full** request messages, one copy per convention: `input.value` as sent to the provider, "
        "`gen_ai.input.messages` in the [OTel GenAI parts schema](#gen-ai-message-schema) — `content_capture: full` (the default). [`content_conventions`](/configuration/conversation-capture#one-convention) `genai` / `openinference` keeps one of the two",
    ),
    Row(
        ("gen_ai.system_instructions",),
        "chat: start",
        "content",
        "string (JSON)",
        '**Full** system prompt as a list of text parts (`[{"type": "text", "content": ...}]`), '
        "set only when it travels apart from the message list (an explicit `system_prompt`, the "
        "Responses API `instructions`); a system message in the list stays in "
        "`gen_ai.input.messages` — `content_capture: full`",
    ),
    Row(
        ("gen_ai.tool.definitions",),
        "chat: start",
        "content",
        "string (JSON)",
        'The tools the request offered, from Hermes\'s sanitised request body: `[{"type": "function", "name": ...}]` '
        "(NeMo Relay's shape) with [`tool_definitions`](/configuration/conversation-capture#tool-definitions) `names` (the default), "
        "plus `description` and `parameters` with `full` — `content_capture: full`; absent when Hermes's request copy was "
        "too large to keep (optional)",
    ),
    Row(
        ("hermes.content.input_chars",),
        "chat: start",
        "content",
        "int",
        "Size of the captured request JSON — `content_capture: full`",
    ),
    # ── chat <model>: end ──
    Row(
        ("llm.token_count.prompt", "llm.token_count.completion", "llm.token_count.total"),
        "chat: end",
        "usage",
        "int",
        "Whole prompt (incl. cache reads/writes), completion, sum",
    ),
    Row(
        ("llm.token_count.prompt_details.cache_read", "llm.token_count.prompt_details.cache_write"),
        "chat: end",
        "usage",
        "int",
        "Cache buckets (optional)",
    ),
    Row(
        ("llm.token_count.completion_details.reasoning",),
        "chat: end",
        "usage",
        "int",
        "Reasoning tokens, a subset of completion (optional)",
    ),
    Row(
        ("gen_ai.usage.input_tokens", "gen_ai.usage.output_tokens", "gen_ai.usage.total_tokens"),
        "chat: end",
        "usage",
        "int",
        "Same three totals",
    ),
    Row(
        ("gen_ai.usage.cache_read.input_tokens", "gen_ai.usage.cache_creation.input_tokens"),
        "chat: end",
        "usage",
        "int",
        "Cache buckets, current spelling (optional)",
    ),
    Row(
        ("gen_ai.usage.cache_read_input_tokens", "gen_ai.usage.cache_creation_input_tokens"),
        "chat: end",
        "usage",
        "int",
        "Same values, pre-existing alias kept for older dashboards (optional)",
    ),
    Row(
        ("gen_ai.usage.reasoning.output_tokens",),
        "chat: end",
        "usage",
        "int",
        "Reasoning tokens (optional)",
    ),
    Row(
        ("gen_ai.response.model", "gen_ai.response.id"),
        "chat: end",
        "model",
        "string",
        "Response model / id, only when the provider reported them (optional)",
    ),
    Row(
        ("gen_ai.response.finish_reasons",),
        "chat: end",
        "model",
        "string[]",
        '`["stop"]`, `["tool_use"]`, …',
    ),
    Row(("llm.response.finish_reason",), "chat: end", "model", "string", "Same, scalar"),
    Row(("llm.response.duration_ms",), "chat: end", "model", "float", "Wall-clock of the request"),
    Row(
        ("hermes.api.ttfc_ms",),
        "chat: end",
        "api",
        "float",
        "Streaming calls: milliseconds from the call's start (retries included) to the first response chunk, from Hermes's `started_at` / `first_chunk_at`; absent for a non-streamed call",
    ),
    Row(
        ("gen_ai.response.time_to_first_chunk",),
        "chat: end",
        "api",
        "float",
        "The same interval in seconds, the GenAI name NeMo Relay sends (optional; streamed calls only)",
    ),
    Row(
        ("llm.response.output_chars", "llm.response.tool_calls"),
        "chat: end",
        "model",
        "int",
        "Assistant content length / tool-call count (optional)",
    ),
    Row(
        ("output.value", "output.mime_type", "gen_ai.output.messages"),
        "chat: end",
        "content",
        "string (JSON)",
        "**Full** response: the text and, inside the one assistant message, its tool calls "
        "(`tool_call` parts in `gen_ai.output.messages`) — `content_capture: full` (the default)",
    ),
    Row(
        ("hermes.content.output_chars",),
        "chat: end",
        "content",
        "int",
        "Size of the captured response — `content_capture: full`",
    ),
    Row(
        ("hermes.cost.status",),
        "chat: end",
        "cost",
        "string",
        "How Hermes priced this call (`estimate_usage_cost`, the function behind `state.db` and `/usage`): `actual` (provider-reported) · `estimated` (price table or models API) · `included` (subscription route: no charge to report) · `unknown` (no price for the model). Absent on Hermes builds without the pricing module",
    ),
    Row(
        ("hermes.cost.source",),
        "chat: end",
        "cost",
        "string",
        "Where the price came from, as Hermes reports it (`official_docs_snapshot`, `provider_models_api`, `none`, …) (optional)",
    ),
    Row(
        ("hermes.cost.usage",),
        "chat: end",
        "cost",
        "float",
        "USD for this call, **only** for `actual` / `estimated`; never `0` for an unknown price or an included route (optional)",
    ),
    # ── chat <model> on failure ──
    Row(
        ("error.message",),
        "chat on failure",
        "error",
        "string",
        "The provider error's text, at most 500 characters (optional): the same text as the `exception` event's `exception.message`, on the span so the local store and every backend show it; left out with `capture_error_message: false`",
    ),
    Row(
        ("exception.type", "exception.message", "exception.escaped"),
        "chat on failure",
        "error",
        "string / string / bool",
        "On the `exception` span event the failed request records: the error class, its text and `true` (`exception.type` / `exception.message` also on a forwarded log record with `exc_info`)",
    ),
    Row(
        ("error.type",),
        "chat on failure",
        "error",
        "string",
        "Error class reported by Hermes (e.g. `RateLimitError`)",
    ),
    Row(
        ("http.response.status_code", "gen_ai.response.status_code"),
        "chat on failure",
        "error",
        "int",
        "HTTP status (omitted for network errors)",
    ),
    Row(
        ("hermes.retry.count", "hermes.max_retries", "hermes.retryable"),
        "chat on failure",
        "error",
        "int / int / bool",
        "Retry state for this request",
    ),
    Row(
        ("llm.response.duration_ms",),
        "chat on failure",
        "model",
        "float",
        "Wall-clock of the failed attempt",
    ),
    # ── execute_tool <tool> ──
    Row(("tool.name", "gen_ai.tool.name"), "execute_tool", "tool", "string", "Tool name"),
    Row(("gen_ai.tool.type",), "execute_tool", "tool", "string", "`function`"),
    Row(
        ("gen_ai.tool.call.id",),
        "execute_tool",
        "tool",
        "string",
        "Hermes `tool_call_id`; without one, the `task_id`, unless that is only the session id (optional)",
    ),
    Row(("gen_ai.operation.name",), "execute_tool", "model", "string", "`execute_tool`"),
    Row(
        ("input.value", "gen_ai.tool.call.arguments"),
        "execute_tool",
        "tool",
        "string",
        "Tool args (JSON preview; **full** for `mcp_*` tools in `content_capture: full`)",
    ),
    Row(
        ("output.value",),
        "execute_tool",
        "tool",
        "string",
        "Tool result preview",
    ),
    Row(
        ("gen_ai.tool.call.result",),
        "execute_tool",
        "tool",
        "string",
        "Tool result as JSON: a plain-text result is a JSON string (preview; **full** for `mcp_*` tools in `content_capture: full`). Clipped plain text still parses; a clipped JSON result does not, so check `hermes.preview.result.truncated`",
    ),
    Row(
        (
            "hermes.preview.input.truncated",
            "hermes.preview.input.original_chars",
            "hermes.preview.output.truncated",
            "hermes.preview.output.original_chars",
            "hermes.preview.result.truncated",
            "hermes.preview.result.original_chars",
        ),
        "execute_tool",
        "content",
        "bool, int",
        "Set only when the args, result, or result-JSON preview was clipped: `true` and the original length (optional)",
    ),
    Row(
        ("hermes.tool.result.chars",),
        "execute_tool",
        "tool",
        "int",
        "Size of the result string the model receives, every tool",
    ),
    Row(
        ("hermes.terminal.output.chars", "hermes.terminal.returncode", "hermes.terminal.env_type"),
        "execute_tool",
        "tool",
        "int, int, string",
        "Terminal tool only: the output size as the terminal tool handed it to Hermes' transform stage (after the capture window, before the head+tail limit, whitespace strip and redaction), the exit code and the environment type, observed on `transform_terminal_output` ([hooks](/reference/hooks#transform_terminal_output))",
    ),
    Row(
        ("hermes.terminal.output.truncated", "hermes.terminal.output.dropped_chars"),
        "execute_tool",
        "tool",
        "bool, int",
        "Terminal tool only: whether Hermes' output limit cut the output before the model saw it, and by how many characters (`dropped_chars` only when `true`). Read from Hermes' own record of the cut (the `output_total_chars` field of a capture-window spill, or the `[OUTPUT TRUNCATED - N chars omitted …]` notice of the head+tail limit), never from a size comparison, so whitespace stripping, ANSI removal and redaction are not mistaken for truncation",
    ),
    Row(
        ("hermes.tool.target",),
        "execute_tool",
        "tool",
        "string",
        "First non-empty `path` / `file_path` / `target` / `url` / `uri` arg (optional); left out with `capture_tool_target: false`",
    ),
    Row(
        ("hermes.tool.command",),
        "execute_tool",
        "tool",
        "string",
        "First non-empty `command` / `cmd` arg (optional); left out with `capture_tool_command: false`",
    ),
    Row(
        ("hermes.tool.outcome",),
        "execute_tool",
        "tool",
        "string",
        "`error` · `timeout` · `blocked` · `cancelled` from Hermes' hook status or the tool's own result status; `completed` means the tool returned and nothing reported a failure",
    ),
    Row(
        ("hermes.tool.blocked_by",),
        "execute_tool",
        "tool",
        "string",
        "Which governance floor blocked the call — `deny_rule` · `hardline` · `stdin_password_guard` (optional; only when positively classified, `outcome=blocked`)",
    ),
    Row(
        ("hermes.tool.decided_by",),
        "execute_tool",
        "tool",
        "string",
        "`hard_floor` on the tool span when a floor (not a human) blocked the call; see also `hermes.approval.decided_by` on `hermes.approval` spans (optional)",
    ),
    Row(
        ("hermes.tool.git_commit",),
        "execute_tool",
        "tool",
        "bool",
        "`true` when a terminal command was a `git commit` (matched as a word, so `git commit-tree` is not one) that exited 0: the call the commit counter ([metrics](/reference/metrics)) and the `commit` [event](/reference/log-events#commit) came from (optional)",
    ),
    Row(
        ("error.message",),
        "execute_tool",
        "error",
        "string",
        "Why the call failed when the outcome is `error`: the result's `error` text, else its `message`, else the exit code and the last line of output, as in `exit 124: [Command timed out after 180s]` (optional); left out with `capture_error_message: false`",
    ),
    Row(
        ("hermes.skill.name", "hermes.skill.source"),
        "execute_tool",
        "skill",
        "string",
        "Bare skill name and `skill_view` / `path_match` when the call loaded a skill (optional)",
    ),
    Row(
        ("hermes.tool.cpu.utilization.avg", "hermes.tool.cpu.utilization.peak"),
        "execute_tool",
        "tool",
        "float",
        "Process-tree CPU (0..1) during the call — `host_metrics` only",
    ),
    Row(
        ("hermes.tool.gpu.utilization.avg", "hermes.tool.gpu.utilization.peak"),
        "execute_tool",
        "tool",
        "float",
        "Host GPU busy ratio (0..1) during the call — `host_metrics` + GPU only",
    ),
    # ── hermes.skill <name> ──
    Row(
        ("hermes.skill.name", "gen_ai.skill.name"),
        "hermes.skill",
        "skill",
        "string",
        "Bare skill name as Hermes names it",
    ),
    Row(("hermes.skill.source",), "hermes.skill", "skill", "string", "`skill_view` · `path_match`"),
    Row(
        ("hermes.skill.path",),
        "hermes.skill",
        "skill",
        "string",
        "Directory holding the skill's `SKILL.md`, as reported by `skill_view` (`skill_dir`) or resolved from the file the tool read; omitted when unknown, never derived from the name (optional)",
    ),
    Row(("hermes.span_kind",), "hermes.skill", "span_kind", "string", "`skill`"),
    Row(("gen_ai.operation.name",), "hermes.skill", "model", "string", "`execute_skill`"),
    Row(
        ("hermes.skill.result_status",),
        "hermes.skill",
        "skill",
        "string",
        "Turn outcome at close (`completed` · `interrupted` · …)",
    ),
    # ── hermes.approval <pattern> ──
    Row(
        ("hermes.approval.pattern_key", "hermes.approval.pattern_keys"),
        "hermes.approval",
        "approval",
        "string",
        "Hermes' approval pattern key, when reported (the span is then `hermes.approval <key>`, else `hermes.approval`)",
    ),
    Row(
        ("hermes.approval.surface",),
        "hermes.approval",
        "approval",
        "string",
        "`cli` · `telegram` · … (optional)",
    ),
    Row(
        ("hermes.approval.command", "hermes.approval.description"),
        "hermes.approval",
        "approval",
        "string",
        "Gated command and Hermes' description (previews; optional)",
    ),
    Row(
        ("gen_ai.tool.call.id",),
        "hermes.approval",
        "tool",
        "string",
        "Correlates to the gated `execute_tool <tool>` span (optional)",
    ),
    Row(("hermes.span_kind",), "hermes.approval", "span_kind", "string", "`approval`"),
    Row(
        ("hermes.approval.granted", "hermes.approval.timed_out"),
        "hermes.approval",
        "approval",
        "bool",
        "Outcome flags",
    ),
    Row(
        ("hermes.approval.choice",),
        "hermes.approval",
        "approval",
        "string",
        "`once` · `session` · `always` · `deny` · `timeout` · `smart_approve` · `smart_deny` · `notify_failed`",
    ),
    Row(
        ("hermes.approval.decided_by",),
        "hermes.approval",
        "approval",
        "string",
        "`aux_llm` for smart-guardian verdicts, empty for a human answer (optional)",
    ),
    Row(
        ("hermes.approval.duration_ms",),
        "hermes.approval",
        "approval",
        "float",
        "Decision wait time",
    ),
    # ── human_input.* ──
    Row(("hermes.span_kind",), "human_input.*", "span_kind", "string", "`human_input`"),
    Row(
        ("hermes.human_input.kind",),
        "human_input.*",
        "human_input",
        "string",
        "Hermes's kind of wait: `clarify`, a password prompt, … (an approval wait has its own `hermes.approval` span and is only counted)",
    ),
    Row(
        ("hermes.human_input.prompt",),
        "human_input.*",
        "human_input",
        "string",
        "What the person was asked, as Hermes redacted it; a preview under `content_capture` (optional)",
    ),
    Row(
        ("hermes.human_input.outcome",),
        "human_input.*",
        "human_input",
        "string",
        "How the wait ended, as Hermes reports it (`error` when it reported nothing)",
    ),
    Row(
        ("hermes.human_input.wait_s",),
        "human_input.*",
        "human_input",
        "float",
        "Seconds the agent waited on the person (optional)",
    ),
    # ── kanban.* ──
    Row(("hermes.span_kind",), "kanban.*", "span_kind", "string", "`kanban`"),
    Row(
        ("hermes.kanban.event",),
        "kanban.*",
        "kanban",
        "string",
        "`claimed` · `spawned` · `worker_exited` · `stale_claim` · `completed` · `blocked`",
    ),
    Row(
        (
            "hermes.kanban.task_id",
            "hermes.kanban.board",
            "hermes.kanban.assignee",
            "hermes.kanban.run_id",
        ),
        "kanban.*",
        "kanban",
        "string",
        "The card, its board, the profile assigned to it and the attempt (`run_id` as a string); the join across the dispatcher's and the worker's traces",
    ),
    Row(
        ("hermes.kanban.worker_pid",),
        "kanban.*",
        "kanban",
        "int",
        "The worker process (`kanban.spawn`, `kanban.worker_exit`, `kanban.stale_claim`)",
    ),
    Row(
        ("hermes.kanban.exit_kind", "hermes.kanban.exit_code", "hermes.kanban.retry_status"),
        "kanban.*",
        "kanban",
        "string, int, string",
        "How the worker process ended (`clean_exit` · `rate_limited` · `nonzero_exit` · `signaled` · `unknown`), its exit code, and what the dispatcher does next (`kanban.worker_exit`; `retry_status` also on `kanban.stale_claim`)",
    ),
    Row(
        ("hermes.kanban.heartbeat_stale",),
        "kanban.*",
        "kanban",
        "bool",
        "Whether the reclaimed claim had stopped heart-beating (`kanban.stale_claim`)",
    ),
    Row(
        ("hermes.kanban.outcome",),
        "kanban.*",
        "kanban",
        "string",
        "`completed` · `blocked` on the worker-side spans and on the worker's `hermes.turn`; the dispatcher's own outcome word on `kanban.worker_exit` (`crashed`, `timed_out`, …)",
    ),
    Row(
        ("hermes.kanban.summary", "hermes.kanban.reason"),
        "kanban.*",
        "kanban",
        "string",
        "The worker's hand-off summary (`kanban.complete`) or block reason (`kanban.block`), preview-clipped; absent when `capture_previews=false`",
    ),
    # ── sub-agent session (invoke_agent hermes.session under the parent turn) ──
    Row(
        ("gen_ai.operation.name", "gen_ai.agent.name"),
        "sub-agent session",
        "model",
        "string",
        "`invoke_agent` / child role (`gen_ai.agent.name` absent when no role was reported)",
    ),
    Row(
        ("hermes.subagent.role", "hermes.subagent.goal"),
        "sub-agent session",
        "subagent",
        "string",
        "Child role (only when Hermes reports one) and delegated goal (preview). The delegation is the child's `invoke_agent hermes.session` span, a child of the parent's turn, with `hermes.span_kind=subagent` and `hermes.execution_surface=subagent`; a child that runs several turns gets one session span per turn, the stop attributes on the last",
    ),
    Row(("input.value",), "sub-agent session", "content", "string", "The goal preview"),
    Row(
        ("hermes.subagent.child_session_id", "hermes.subagent.child_id"),
        "sub-agent session",
        "subagent",
        "string",
        "Child session / sub-agent ids",
    ),
    Row(
        (
            "hermes.subagent.parent_session_id",
            "hermes.subagent.parent_turn_id",
            "hermes.subagent.parent_id",
        ),
        "sub-agent session",
        "subagent",
        "string",
        "Parent identity",
    ),
    Row(
        (
            "hermes.subagent.status",
            "hermes.subagent.duration_ms",
            "hermes.subagent.summary",
            "output.value",
        ),
        "sub-agent session",
        "subagent",
        "mixed",
        "On stop: reported `child_status`, wall-clock, result summary",
    ),
    Row(
        ("hermes.subagent.model_inherited",),
        "sub-agent session",
        "subagent",
        "bool",
        "Set when the child's turn starts, with `gen_ai.request.model` (the child's model): whether the child runs on its parent's model (`false` with `delegation.model` set)",
    ),
    Row(
        (
            "hermes.subagent.usage.input_tokens",
            "hermes.subagent.usage.output_tokens",
            "hermes.subagent.usage.total_tokens",
            "hermes.subagent.api_call_count",
        ),
        "sub-agent session",
        "subagent",
        "int",
        "On stop: tokens and API calls of the child's whole subtree (its own turns plus every delegation it made); namespaced so the child's `gen_ai.usage.*` is not counted twice by a reader that sums agent spans",
    ),
    Row(
        ("hermes.subagent.cost.usage", "hermes.subagent.cost.status"),
        "sub-agent session",
        "subagent",
        "mixed",
        "On stop: the subtree's USD and pricing status, by the turn root's rule (an amount only when every call was priced)",
    ),
    Row(
        ("hermes.subagent.swept",),
        "sub-agent session",
        "subagent",
        "bool",
        "`true` when the delegation was closed by its TTL (`subagent_span_ttl_ms`) because `subagent_stop` never arrived",
    ),
    # ── event ──
    Row(
        ("hermes.turn.duration_s",),
        "event",
        "turn",
        "",
        "Turn wall-clock in seconds on the `hermes.turn.end` event",
    ),
    Row(
        ("hermes.tool.duration_s",),
        "event",
        "tool",
        "",
        "Tool wall-clock in seconds on the `hermes.tool.call` event (a tool span's own start and end give its duration)",
    ),
    Row(
        ("hermes.tool.name",),
        "event",
        "tool",
        "",
        "Tool name as the `hermes.tool.call` event carries it",
    ),
    Row(
        ("hermes.compaction.outcome",),
        "event",
        "session",
        "",
        "`committed` on the `compaction` event: Hermes's `post_compaction` fires only for a committed compaction (#736)",
    ),
    Row(
        ("hermes.chunk.index", "hermes.chunk.kind", "hermes.chunk.chars"),
        "event",
        "llm",
        "",
        "On the opt-in `llm.chunk` event (`logs.events.stream_chunks`): the chunk's 0-based position in its stream (counted by the plugin from Hermes's `on_stream_delta` calls), `text` or `reasoning` as Hermes reports it, and the delta's length in characters; the delta text itself is never exported",
    ),
    Row(
        ("hermes.turn.id", "hermes.api.iteration"),
        "event",
        "llm",
        "",
        "Hermes's `turn_id` and loop `iteration` on the `llm.chunk` event, as `on_stream_delta` passes them",
    ),
    Row(
        ("hermes.commit.subject",),
        "event",
        "tool",
        "",
        "First line of the commit message on the `commit` event, read from git's own `[branch sha] subject` confirmation in the tool output; redacted, content-gated, absent when git printed none",
    ),
    Row(
        ("hermes.approval.decision",),
        "event",
        "approval",
        "",
        "Event name of an approval decision, as some backends store it as an attribute",
    ),
    Row(
        ("hermes.api.error",),
        "event",
        "error",
        "",
        "Event name of a failed API request, as some backends store it as an attribute",
    ),
    # ── log record ──
    Row(
        ("exception.stacktrace",),
        "log record",
        "error",
        "",
        "Stack trace of a forwarded log record with `exc_info`",
    ),
    Row(
        ("code.file.path",),
        "log record",
        "log",
        "",
        "Source location of a forwarded log record (OTel semconv)",
    ),
    Row(
        ("code.filepath",),
        "log record",
        "log",
        "",
        "Source location of a forwarded log record (pre-1.33 spelling)",
    ),
    Row(
        ("code.function",),
        "log record",
        "log",
        "",
        "Function of a forwarded log record (pre-1.33 spelling)",
    ),
    Row(
        ("code.function.name",),
        "log record",
        "log",
        "",
        "Function of a forwarded log record (OTel semconv)",
    ),
    Row(
        ("code.line.number",),
        "log record",
        "log",
        "",
        "Line of a forwarded log record (OTel semconv)",
    ),
    Row(
        ("code.lineno",),
        "log record",
        "log",
        "",
        "Line of a forwarded log record (pre-1.33 spelling)",
    ),
    Row(
        ("hermes.log.attribution",),
        "log record",
        "log",
        "",
        "How a forwarded log record was tied to a turn: `context` (an open span) or `session_tag`",
    ),
    # ── backend ──
    Row(
        ("llm.input_messages",),
        "backend",
        "content",
        "",
        "OpenInference message list some backends derive from `gen_ai.input.messages`",
    ),
    Row(
        ("llm.output.content",),
        "backend",
        "content",
        "",
        "OpenInference response text some backends derive from `output.value`",
    ),
    Row(
        ("llm.output.tool_calls",),
        "backend",
        "content",
        "",
        "OpenInference tool-call list some backends derive from `gen_ai.output.messages`",
    ),
    Row(
        ("llm.system_prompt",),
        "backend",
        "content",
        "",
        "OpenInference system prompt some backends derive from `gen_ai.system_instructions`",
    ),
    Row(
        ("gen_ai.tool.type",),
        "backend",
        "tool",
        "",
        "Tool kind (`function` / `extension`) when a backend reports it",
    ),
)


@dataclass(frozen=True)
class Attr:
    """One attribute the plugin may set: its home row's ``group``, ``doc`` and
    ``where`` (the first :class:`Row` that lists the name)."""

    name: str
    group: str
    doc: str = ""
    where: str = ""


def _attributes(rows: Sequence[Row]) -> Tuple[Attr, ...]:
    out: Dict[str, Attr] = {}
    for row in rows:
        for name in row.names:
            out.setdefault(name, Attr(name, row.group, row.doc, row.where))
    return tuple(out.values())


ATTRIBUTES: Tuple[Attr, ...] = _attributes(ROWS)

ATTRIBUTE_NAMES: Tuple[str, ...] = tuple(a.name for a in ATTRIBUTES)
_BY_NAME: Dict[str, Attr] = {a.name: a for a in ATTRIBUTES}


def attribute(name: str) -> Optional[Attr]:
    """The registry entry for ``name``, or ``None``."""
    return _BY_NAME.get(name)


def groups() -> Dict[str, List[Attr]]:
    """``{group: [Attr, ...]}`` in registry order."""
    out: Dict[str, List[Attr]] = {}
    for a in ATTRIBUTES:
        out.setdefault(a.group, []).append(a)
    return out


# ── Fallback chains: where a reader finds a value, first match wins ──────
#
# Both conventions are emitted side by side; a backend may keep one, both,
# or flatten the names. ``first(attrs, KEYS)`` is the one lookup rule.

SESSION_KEYS: Tuple[str, ...] = ("hermes.session_id", "session.id", "session_id")
# Backend search cards may carry a vendor's own session key too.
CARD_SESSION_KEYS: Tuple[str, ...] = (
    "hermes.session_id",
    "langfuse.sessionId",
    "session.id",
    "session_id",
)
MODEL_KEYS: Tuple[str, ...] = ("gen_ai.request.model", "llm.model_name", "gen_ai.response.model")
PROVIDER_KEYS: Tuple[str, ...] = ("gen_ai.provider.name", "llm.provider", "gen_ai.system")
INPUT_TOKEN_KEYS: Tuple[str, ...] = ("gen_ai.usage.input_tokens", "llm.token_count.prompt")
OUTPUT_TOKEN_KEYS: Tuple[str, ...] = ("gen_ai.usage.output_tokens", "llm.token_count.completion")
TOTAL_TOKEN_KEYS: Tuple[str, ...] = ("gen_ai.usage.total_tokens", "llm.token_count.total")
REASONING_TOKEN_KEYS: Tuple[str, ...] = (
    "gen_ai.usage.reasoning.output_tokens",
    "llm.token_count.completion_details.reasoning",
)
CACHE_READ_TOKEN_KEYS: Tuple[str, ...] = (
    "gen_ai.usage.cache_read.input_tokens",
    "gen_ai.usage.cache_read_input_tokens",
    "llm.token_count.prompt_details.cache_read",
)
FINISH_REASON_KEYS: Tuple[str, ...] = (
    "gen_ai.response.finish_reasons",
    "llm.response.finish_reason",
)
INPUT_CONTENT_KEYS: Tuple[str, ...] = (
    "input.value",
    "gen_ai.input.messages",
    "gen_ai.tool.call.arguments",
)
OUTPUT_CONTENT_KEYS: Tuple[str, ...] = (
    "output.value",
    "gen_ai.output.messages",
    "gen_ai.tool.call.result",
)
# Attributes that carry free text the agent, the user or a tool wrote, so a
# credential can appear in them: the pipeline runs secret redaction over these
# (and only these) on every span and span event before export and before the
# local store (#653). Ids, model names, counts and enums are never touched.
# ``tests/unit/test_semconv.py`` fails when a string row in the ``content``
# group is missing here.
SENSITIVE_ATTRIBUTES: frozenset = frozenset(
    {
        *INPUT_CONTENT_KEYS,
        *OUTPUT_CONTENT_KEYS,
        "gen_ai.system_instructions",
        "gen_ai.tool.definitions",
        "hermes.tool.command",
        "hermes.tool.target",
        "hermes.turn.tool_commands",
        "hermes.turn.tool_targets",
        "hermes.approval.command",
        "hermes.approval.description",
        "hermes.human_input.prompt",
        "hermes.subagent.goal",
        "hermes.subagent.summary",
        "hermes.kanban.summary",
        "hermes.kanban.reason",
        "hermes.commit.subject",
        "hermes.api.error",
        "error.message",
        "exception.message",
        "exception.stacktrace",
    }
)
# Text a tool call or a failure leaves on spans and events in every
# ``content_capture`` mode, each group behind its own switch (#669):
# ``capture_tool_command`` / ``capture_tool_target`` / ``capture_error_message``.
# A switched-off group is removed by the pipeline before the local store and
# every exporter, and from events before they are emitted.
TOOL_COMMAND_KEYS: Tuple[str, ...] = ("hermes.tool.command", "hermes.turn.tool_commands")
TOOL_TARGET_KEYS: Tuple[str, ...] = ("hermes.tool.target", "hermes.turn.tool_targets")
ERROR_TEXT_KEYS: Tuple[str, ...] = ("error.message", "exception.message", "exception.stacktrace")
COST_KEYS: Tuple[str, ...] = ("hermes.cost.usage",)
COST_KEY = COST_KEYS[0]
COST_STATUS_KEY = "hermes.cost.status"
# The turn's totals live on the root; a matched api span must not pass for them.
TURN_TOTAL_KEYS: Tuple[str, ...] = (
    "gen_ai.usage.total_tokens",
    "gen_ai.usage.input_tokens",
    "gen_ai.usage.output_tokens",
    "llm.token_count.total",
    "llm.token_count.prompt",
    "llm.token_count.completion",
    "hermes.cost.usage",
)
TURN_NUMBER_KEY = "hermes.turn.number"
PLATFORM_KEY = "hermes.platform"
QUERY_SOURCE_KEY = "hermes.query_source"
# Its values: which loop a model call belongs to.
QUERY_SOURCE_MAIN = "main"
QUERY_SOURCE_SUBAGENT = "subagent"
QUERY_SOURCE_AUXILIARY = "auxiliary"
# ``hermes.call_role`` (#731): NeMo Relay's value set on a logical model call.
CALL_ROLE_KEY = "hermes.call_role"
CALL_ROLE_PRIMARY = "primary"
CALL_ROLE_AUXILIARY_PREFIX = "auxiliary:"
EXECUTION_SURFACE_KEY = "hermes.execution_surface"
# Name prefixes (2.0, #728): what pre_llm_call / post_llm_call record on the
# turn that its end must not overwrite, and the roll-up the session span
# repeats from its turn (GenAI usage and cost, not ``llm.token_count.*``).
TURN_IO_PREFIXES: Tuple[str, ...] = tuple(
    p + "."
    for p in (
        "input",
        "output",
        "gen_ai.input",
        "gen_ai.output",
        "hermes.conversation",
        "hermes.content",
    )
)
SESSION_ROLLUP_PREFIXES: Tuple[str, ...] = tuple(p + "." for p in ("gen_ai.usage", "hermes.cost"))
#: What a ``trace_scope: turn`` session span copies from the one turn it wraps
#: when the turn ends, so a backend's trace list, model filter and free-text
#: search find the turn on the trace root (the 1.x root carried them).
TURN_DESCRIBING_KEYS: Tuple[str, ...] = (
    "llm.model_name",
    "llm.provider",
    "gen_ai.request.model",
    "gen_ai.response.model",
    "gen_ai.provider.name",
    "hermes.provider",
    "input.value",
    "output.value",
    "hermes.turn.image_count",
)


def turn_describing_attributes(turn: Any) -> Dict[str, Any]:
    """The :data:`TURN_DESCRIBING_KEYS` the ended ``turn`` span carries (empty
    values and a missing span give nothing)."""
    attrs = getattr(turn, "attributes", None) or {}
    return {k: attrs[k] for k in TURN_DESCRIBING_KEYS if attrs.get(k) not in (None, "")}


ERROR_TYPE_KEY = "error.type"
TOOL_NAME_KEY = "tool.name"


def first(attrs: Mapping[str, Any], keys: Sequence[str]) -> Any:
    """The first non-empty value of ``keys`` in ``attrs`` (``None`` / ``""`` skip)."""
    for k in keys:
        v = attrs.get(k)
        if v is not None and v != "":
            return v
    return None


# ── Span kinds ────────────────────────────────────────────────────────────
#
# The dashboard's icon and colour per span, the local store's ``kind=`` filter
# and the query CLI agree on this table. A kind is recognised by the span
# name's prefix (``exact`` names match whole), except where the span carries
# ``hermes.span_kind`` (skill, approval and human_input spans, whose names
# vary). Order matters: the first rule that matches wins, and ``other`` is
# none of them.

KIND_OVERRIDE_ATTR = "hermes.span_kind"
# ``cron`` (a cron run's ``hermes.turn``) and ``subagent`` (a delegated child's
# ``invoke_agent hermes.session``) share their name with other turns / sessions.
KIND_OVERRIDES: Tuple[str, ...] = ("skill", "approval", "human_input", "cron", "subagent")


@dataclass(frozen=True)
class KindRule:
    kind: str
    prefixes: Tuple[str, ...] = ()
    exact: Tuple[str, ...] = ()


# The kind ids are the ones the dashboard draws; the names are the 2.0
# tree's (``span_names``): ``agent`` is the ``hermes.turn``, ``session`` the
# ``invoke_agent hermes.session``, ``llm`` the logical call, ``api`` a
# ``chat <model>`` request, ``tool`` an ``execute_tool <tool>``. NeMo Relay's
# GenAI projection uses the same names; its OpenInference projection (what a
# Phoenix project holds, #743) names the session ``hermes.session`` and a
# provider request ``openai.chat_completions``, and a tool by its bare name,
# which only ``openinference.span.kind`` identifies (see
# :data:`OPENINFERENCE_KIND_FALLBACK`).
SPAN_KINDS: Tuple[KindRule, ...] = (
    KindRule(_AGENT_KIND, exact=(_TURN,)),
    KindRule("cron", exact=()),
    KindRule("session", prefixes=("invoke_agent ",), exact=("hermes.session",)),
    KindRule("skill", prefixes=("hermes.skill ",)),
    KindRule("approval", prefixes=("hermes.approval",)),
    KindRule("human_input", prefixes=("human_input.",)),
    KindRule("subagent", exact=()),
    KindRule("llm", exact=("hermes.logical_llm_call",)),
    KindRule("api", prefixes=("chat ",), exact=("chat", "openai.chat_completions")),
    KindRule("tool", prefixes=("execute_tool ",)),
)
#: A span no name rule matched, classified by its OpenInference kind (#743):
#: Relay's OpenInference tool spans are named after the bare tool
#: (``terminal``), and another instrumentation's model calls have names of its
#: own. ``CHAIN`` and the rest stay ``other``: a chain is no particular kind.
OPENINFERENCE_KIND_ATTR = "openinference.span.kind"
OPENINFERENCE_KIND_FALLBACK: Dict[str, str] = {"LLM": "api", "TOOL": "tool", "AGENT": "session"}
KINDS: Tuple[str, ...] = tuple(r.kind for r in SPAN_KINDS) + ("other",)
# Name prefixes per kind, as ``LIKE`` patterns need them (an exact name is its own prefix).
KIND_PREFIXES: Dict[str, Tuple[str, ...]] = {
    r.kind: tuple(dict.fromkeys(r.exact + r.prefixes)) for r in SPAN_KINDS
}


def span_kind(name: str, attrs: Optional[Mapping[str, Any]] = None) -> str:
    """The kind of a span from its name and attributes (``kindOf`` in ``lib.ts``)."""
    a = attrs or {}
    override = a.get(KIND_OVERRIDE_ATTR)
    if override in KIND_OVERRIDES:
        return str(override)
    n = (name or "").lower()
    for rule in SPAN_KINDS:
        if n in rule.exact or any(n.startswith(p) for p in rule.prefixes):
            return rule.kind
    oi = str(a.get(OPENINFERENCE_KIND_ATTR) or "").upper()
    return OPENINFERENCE_KIND_FALLBACK.get(oi, "other")


# Names the generated TypeScript test replays through ``kindOf`` so the two
# classifiers cannot drift (``scripts/gen_semconv.py`` records the answers).
KIND_EXAMPLES: Tuple[Tuple[str, Dict[str, str]], ...] = (
    ("hermes.turn", {}),
    ("hermes.turn", {KIND_OVERRIDE_ATTR: "cron"}),
    ("hermes.turnaround", {}),
    (_AGENT_KIND, {}),
    ("cron", {}),
    ("invoke_agent hermes.session", {}),
    ("invoke_agent hermes.session", {KIND_OVERRIDE_ATTR: "subagent"}),
    ("hermes.skill observability", {}),
    ("execute_tool skill_view", {KIND_OVERRIDE_ATTR: "skill"}),
    ("hermes.approval", {}),
    ("hermes.approval rm_rf", {}),
    ("execute_tool terminal", {KIND_OVERRIDE_ATTR: "approval"}),
    ("human_input.clarify", {}),
    ("human_input.approval", {KIND_OVERRIDE_ATTR: "human_input"}),
    ("hermes.logical_llm_call", {}),
    ("chat gpt-4", {}),
    ("chat", {}),
    ("chatter", {}),
    ("execute_tool terminal", {}),
    ("execute_tool read_file", {KIND_OVERRIDE_ATTR: "nonsense"}),
    ("kanban.claim", {}),
    ("MCP send ping", {}),
    ("", {}),
    # NeMo Relay's OpenInference projection (#743).
    ("hermes.session", {OPENINFERENCE_KIND_ATTR: "AGENT"}),
    ("openai.chat_completions", {OPENINFERENCE_KIND_ATTR: "LLM"}),
    ("terminal", {OPENINFERENCE_KIND_ATTR: "TOOL"}),
    ("anthropic.messages", {OPENINFERENCE_KIND_ATTR: "LLM"}),
    ("retrieve", {OPENINFERENCE_KIND_ATTR: "RETRIEVER"}),
    ("some.chain", {OPENINFERENCE_KIND_ATTR: "CHAIN"}),
    ("terminal", {}),
)


# ── Events (log records with an ``event_name``) ───────────────────────────

EVENT_TURN_START = "hermes.turn.start"
EVENT_TURN_END = "hermes.turn.end"
EVENT_TOOL_CALL = "hermes.tool.call"
EVENT_APPROVAL_DECISION = "hermes.approval.decision"
EVENT_API_ERROR = "hermes.api.error"
EVENT_SUBAGENT_START = "hermes.subagent.start"
EVENT_SUBAGENT_STOP = "hermes.subagent.stop"
EVENT_SESSION_FINALIZE = "hermes.session.finalize"
EVENT_KANBAN_TRANSITION = "hermes.kanban.transition"
EVENT_AUXILIARY_CALL = "hermes.auxiliary.call"
EVENT_INFERENCE_DETAILS = "gen_ai.client.inference.operation.details"
# Bare, as opencode-plugin-otel names it, so one LogQL / SQL filter
# (``event.name = "commit"``) reads both agents (#478).
EVENT_COMMIT = "commit"
# Bare, as NeMo Relay names its marks for the same occurrences (#736).
EVENT_SKILL_LOAD = "skill.load"
EVENT_COMPACTION = "compaction"
EVENT_LLM_CHUNK = "llm.chunk"
EVENT_NAMES: Tuple[str, ...] = (
    EVENT_TURN_START,
    EVENT_TURN_END,
    EVENT_TOOL_CALL,
    EVENT_APPROVAL_DECISION,
    EVENT_API_ERROR,
    EVENT_SUBAGENT_START,
    EVENT_SUBAGENT_STOP,
    EVENT_SESSION_FINALIZE,
    EVENT_KANBAN_TRANSITION,
    EVENT_AUXILIARY_CALL,
    EVENT_INFERENCE_DETAILS,
    EVENT_COMMIT,
    EVENT_SKILL_LOAD,
    EVENT_COMPACTION,
    EVENT_LLM_CHUNK,
)


def unknown_names(names: Iterable[str]) -> List[str]:
    """Those of ``names`` that are not registered (for the drift tests)."""
    return sorted(n for n in set(names) if n not in _BY_NAME)
