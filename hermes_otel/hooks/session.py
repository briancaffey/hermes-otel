"""Session hooks: the session scope and turn spans (``invoke_agent hermes.session`` →
``hermes.turn``) and the turn's summary."""

from __future__ import annotations

import contextlib
import re
import time
from typing import Any, Dict, Optional

from .. import log_events as EV
from .. import span_names as SN
from ..debug_utils import debug_log, logger
from ..flush import flush_turn_end
from ..helpers import truncate_string
from ..instruments import COMPAT_SESSION_LABEL
from ..session_state import PerSession
from ..span_tracker import session_scope_key, turn_key
from ._common import _emit_event, _fail_open, get_tracer, set_span_attributes, span_context_of
from .attributes import (
    _ID_MAX,
    _extract_correlation_id,
    _gen_ai_attributes,
    _model_attributes,
    _per_session_sender_attributes,
    _platform_attributes,
    _response_model_attributes,
    _session_identity_attributes,
    _summary_attributes,
    _weave_turn_attributes,
    correlation_attributes,
    execution_surface,
    model_override_attributes,
    profile_attributes,
    session_env,
    turn_trigger_attributes,
)
from .early_turn import take_early_turn, turn_parent
from .usage import _record_genai_token_usage, genai_metric_dims, usage_attributes

try:
    from opentelemetry.trace import Link
except ImportError:  # pragma: no cover — plugin is unusable without OTel
    Link = None  # type: ignore[assignment]


def detect_session_kind(platform: Any, kwargs: Dict[str, Any]) -> str:
    """Classify a run as ``session``, ``cron`` or a host-supplied kind.

    First non-empty of ``session_type`` / ``origin`` / ``run_type`` wins;
    otherwise ``cron`` when the platform, source or trigger mentions cron or a
    cron job id is present; else ``session``.
    """
    for key in ("session_type", "origin", "run_type"):
        value = kwargs.get(key)
        if value:
            return str(value)
    for candidate in (platform, kwargs.get("source"), kwargs.get("trigger")):
        if candidate and "cron" in str(candidate).lower():
            return "cron"
    if kwargs.get("job_id") or kwargs.get("cron_job_id"):
        return "cron"
    return "session"


# Hermes's scheduler names a cron run's session ``cron_<job id>_<YYYYmmdd>_<HHMMSS>``
# (cron/scheduler.py) and passes no job id on on_session_start.
_CRON_SESSION_RE = re.compile(r"^cron_(?P<job>.+)_\d{8}_\d{6}$")


def cron_job_id_from_session(session_id: Any) -> str:
    """The cron job id embedded in a cron run's session id, or ``""``."""
    m = _CRON_SESSION_RE.match(str(session_id or ""))
    return m.group("job") if m else ""


def _annotate_delegation_model(span: Any, model: Any, parent_model: Any) -> None:
    text = truncate_string(model, _ID_MAX) if model else ""
    if not text:
        return
    set_span_attributes(
        span,
        {
            "gen_ai.request.model": text,
            "hermes.subagent.model_inherited": text == str(parent_model) if parent_model else None,
        },
    )


def _root_attributes(
    tracer, session_id: str, model: str, platform: str, provider: Any, kwargs: dict
) -> Dict[str, Any]:
    """The root attributes a turn's start and end both set: platform, profile,
    model and provider, GenAI operation, Weave turn and correlation. The end
    sets them again on purpose: the provider is usually known only once the
    turn's API calls have reported it (#153)."""
    attributes: Dict[str, Any] = {}
    attributes.update(_platform_attributes(platform))
    attributes.update(profile_attributes(tracer))
    attributes.update(_model_attributes(model, provider))
    attributes.update(_gen_ai_attributes(session_id, "invoke_agent"))
    attributes.update(
        _weave_turn_attributes(session_id, kwargs, getattr(tracer, "profile_name", None))
    )
    attributes.update(correlation_attributes(tracer, session_id, kwargs))
    return attributes


def _session_scope_attributes(
    tracer, session_id: str, platform: str, surface: str, kind: str, turn: Dict[str, Any]
) -> Dict[str, Any]:
    """What the ``invoke_agent hermes.session`` span carries at its start: the
    GenAI agent invocation, the session's identity and where it runs. The
    turn's usage roll-up joins it when the turn ends (``tracer.end_turn``)."""
    attributes: Dict[str, Any] = {
        "gen_ai.operation.name": "invoke_agent",
        "hermes.execution_surface": surface,
        "hermes.session.kind": kind,
    }
    attributes.update(_session_identity_attributes(session_id, root=True))
    attributes.update(_gen_ai_attributes(session_id, "invoke_agent"))
    attributes.update(_platform_attributes(platform))
    attributes.update(profile_attributes(tracer))
    for key in ("gen_ai.agent.name", "hermes.trace.remote_parent", "hermes.session.previous_id"):
        if turn.get(key) is not None:
            attributes[key] = turn[key]
    return attributes


def _claim_delegation_scope(tracer, session_id: str, record: Dict[str, Any], model: str):
    """The session span a delegated child's turn nests under.

    ``subagent_start`` opened it in the parent's trace. The child's first turn
    takes it as it is; a later turn of the same child (Relay opens one session
    scope per child turn) ends it and opens the next one in the same place,
    with the same attributes, so ``subagent_stop`` closes the last.
    """
    span = record.get("span")
    if record.get("claimed"):
        key = record.get("key") or f"subagent:{session_id}"
        tracer.end_span(key, status="ok")
        span = tracer.start_span(
            name=SN.SESSION,
            key=key,
            kind=SN.AGENT_KIND,
            attributes=dict(record.get("attributes") or {}),
            session_id=record.get("parent_session_id"),
            parent=record.get("parent_turn"),
            sweep_with_turn=False,
            family="subagent",
        )
        record["span"] = span
        record["context"] = span_context_of(span)
    record["claimed"] = True
    # subagent_start does not carry the child's model; its turn does. Put it
    # on the child's session span: which model the child ran on and whether
    # it is the parent's (#391).
    _annotate_delegation_model(span, model, record.get("parent_model"))
    return span


def _start_session_span(
    session_id: str,
    model: str,
    platform: str,
    extra_kwargs: dict,
    *,
    synthesized: bool,
) -> None:
    """Open the turn: its session scope span, then the ``hermes.turn`` span pushed
    as the session's parent.

    Shared between ``on_session_start`` (first turn of a session) and
    ``on_pre_llm_call`` (lazy fallback for continuation turns, since
    hermes fires on_session_start only on turn 1 but on_session_end
    fires per turn). When ``synthesized=True`` we tag the turn so the
    origin is visible in the backend UI.

    A turn that an image call opened before it started (``early_turn``) is
    taken as it is and described here, with the same attributes.
    """
    tracer = get_tracer()
    early = take_early_turn(tracer, session_id)
    kind = detect_session_kind(platform, extra_kwargs)
    key = turn_key(session_id)
    # Any new root supersedes a "swept" mark left by the TTL sweep.
    tracer.spans.pop_swept(session_id)

    # The root span is where a session's aggregator is born; pin the
    # host-supplied correlation id (if any) so every later span reuses it.
    ps = tracer.sessions.get_or_create(session_id)
    ps.model = str(model or "")
    ps.platform = str(platform or "")
    gateway_key = session_env("HERMES_SESSION_KEY").strip()
    if gateway_key:
        tracer.sessions.remember_session_key(gateway_key, session_id)
    if not ps.correlation_id:
        ps.correlation_id = _extract_correlation_id(extra_kwargs)
    # Count the session when this process first roots it, whichever hook
    # gets there first (#473): a resumed, gateway or cron session has no
    # on_session_start in this process and used to go uncounted.
    if tracer.sessions.first_root(session_id):
        tracer.record_metric("session_count", 1, {"platform": platform or "unknown"})
        # Claude Code's twin (#485): its ``start_type`` is ``fresh`` for a new
        # session and ``resume`` for one picked up again; a root this process
        # had to synthesise is a session it did not start.
        tracer.record_metric(
            "claude_code.session.count",
            1,
            {"start_type": "resume" if synthesized else "fresh", COMPAT_SESSION_LABEL: session_id},
        )

    attributes: Dict[str, Any] = {"hermes.session.kind": kind}
    attributes.update(_session_identity_attributes(session_id, root=True))
    # Hermes passes no provider on on_session_start; a host that does is honoured.
    # Otherwise the provider lands on the root at on_session_end, once the
    # turn's API calls have reported it (#153).
    attributes.update(
        _root_attributes(
            tracer, session_id, model, platform, extra_kwargs.get("provider"), extra_kwargs
        )
    )
    attributes.update(model_override_attributes(model))
    if synthesized:
        attributes["hermes.session.synthesized"] = True
    if kind == "cron":
        # The dashboard's kind for a cron turn (the span name no longer says it).
        attributes["hermes.span_kind"] = "cron"

    cron_job_id = (
        extra_kwargs.get("job_id")
        or extra_kwargs.get("cron_job_id")
        or cron_job_id_from_session(session_id)
    )
    if cron_job_id:
        attributes["hermes.cron.job_id"] = truncate_string(cron_job_id, _ID_MAX)

    # Sub-agent rejoin: if this session is a delegated child (its session_id was
    # registered by on_subagent_start in the parent), its turn nests under the
    # child session span opened in the parent's turn, so the whole multi-agent
    # run is one connected trace. In-process delegation has the live span → real
    # parent. Cross-process only has the SpanContext → the child's own session
    # span links to it instead (best-effort correlation).
    scope = None
    links = None
    record = tracer.spans.get_subagent(session_id)
    if record:
        attributes["hermes.session.is_subagent"] = True
        ps.is_subagent = True
        if record.get("role"):
            attributes["hermes.subagent.role"] = truncate_string(record["role"], _ID_MAX)
        if record.get("parent_session_id"):
            attributes["hermes.subagent.parent_session_id"] = truncate_string(
                record["parent_session_id"], 200
            )
        if span_context_of(record.get("span")) is not None:
            scope = _claim_delegation_scope(tracer, session_id, record, model)
        elif record.get("context") is not None and Link is not None:
            links = [Link(record["context"])]

    surface = execution_surface(platform, is_subagent=bool(record), kind=kind)
    attributes["hermes.execution_surface"] = surface
    attributes.update(turn_trigger_attributes(platform, is_subagent=bool(record)))

    if scope is None:
        parent_override = None
        if not links:
            parent_override, about_parent = turn_parent(tracer)
            attributes.update(about_parent)

        # Session chaining (#29): a session that replaced another (``/new``,
        # ``/reset``, expiry) names it and links to its last turn.
        previous = tracer.sessions.previous_session(session_id)
        if previous:
            attributes["hermes.session.previous_id"] = truncate_string(previous, _ID_MAX)
            prev_ctx = tracer.sessions.root_context(previous)
            if prev_ctx is not None and Link is not None:
                links = list(links or []) + [
                    Link(prev_ctx, attributes={"hermes.link": "previous_session"})
                ]
        scope_attributes = _session_scope_attributes(
            tracer, session_id, platform, surface, kind, attributes
        )
        if early:
            scope = tracer.spans.get_span(session_scope_key(session_id))
            set_span_attributes(scope, scope_attributes)
            for link in links or ():
                with contextlib.suppress(Exception):  # add_link came in OTel 1.23
                    scope.add_link(link.context, link.attributes)
        else:
            scope = tracer.start_session_scope(
                session_id, scope_attributes, parent=parent_override, links=links
            )

    if early:
        set_span_attributes(tracer.spans.get_span(key), attributes)
        debug_log(f"  early turn adopted: key={key}, synthesized={synthesized}")
        return

    span = tracer.start_span(
        name=SN.TURN,
        key=key,
        kind="chain",
        attributes=attributes,
        session_id=session_id,
        parent=scope,
    )
    tracer.spans.push_parent(span, session_id=session_id)
    tracer.register_turn(session_id)
    debug_log(f"  turn started: key={key}, synthesized={synthesized}")


@_fail_open
def on_session_start(session_id: str, model: str, platform: str, **kwargs):
    """Start a top-level session span (or cron span) for the entire run."""
    tracer = get_tracer()
    debug_log(f"on_session_start fired: session={session_id}, platform={platform}")
    if not tracer.is_enabled:
        return

    tracer.sweep_expired_turns()
    if session_id:
        # A previous turn of this session that failed and never ended (#467).
        tracer.close_failed_turn(session_id)
        end_fork_turn(tracer, session_id, completed=False, exit_reason="fork_superseded")
    _start_session_span(session_id, model, platform, kwargs, synthesized=False)


def resume_swept_turn(tracer, session_id: Optional[str]) -> bool:
    """Reopen a root for a turn the TTL sweep closed while it was only quiet.

    The sweep cannot tell an abandoned turn from one stuck in a single
    operation longer than ``root_span_ttl_ms`` with another session firing
    hooks meanwhile. Called by the hooks that open a span inside a turn
    (request, tool, approval, delegation): when the session's root was swept
    and no new one has opened, a synthesized turn tagged
    ``hermes.turn.resumed_after_sweep`` takes the turn's remaining spans, so
    they share one trace and carry the session id instead of each becoming a
    root. Returns True when a root was reopened.
    """
    if not session_id or tracer.spans.has_span(turn_key(session_id)):
        return False
    swept = tracer.spans.pop_swept(session_id)
    if not isinstance(swept, tuple):
        return False
    model, platform = swept
    _start_session_span(session_id, model, platform, {}, synthesized=True)
    set_span_attributes(
        tracer.spans.get_session_root(session_id), {"hermes.turn.resumed_after_sweep": True}
    )
    debug_log(f"  session={session_id} was swept while alive; root reopened")
    return True


def start_fork_root(
    tracer, session_id: str, turn_id: Any, model: str, platform: str, kwargs: dict
) -> None:
    """Root a turn Hermes runs without ``pre_llm_call``, from its first ``pre_api_request``.

    A persistence-disabled fork (the background memory and skill review) shares its
    parent's session id and fires neither ``pre_llm_call`` nor ``on_session_end``. A
    ``turn_id`` no ``pre_llm_call`` reported, with no live root, opens a turn
    tagged ``hermes.turn.fork``; ``end_fork_turn`` closes it.
    """
    current = str(turn_id or "").strip()
    if not session_id or not current or tracer.spans.has_span(turn_key(session_id)):
        return
    if tracer.sessions.turn_seen(current):
        return
    # Seen, but not the session's latest turn: a late auxiliary call of the
    # live turn still has to match ``last_turn_id`` to link to its root.
    tracer.sessions.mark_turn_seen(current)
    _start_session_span(session_id, model, platform, kwargs, synthesized=True)
    tracer.sessions.get_or_create(session_id).fork_turn_id = current
    set_span_attributes(tracer.spans.get_session_root(session_id), {"hermes.turn.fork": True})


def end_fork_turn(
    tracer, session_id: str, *, completed: bool, exit_reason: str, turn_id: Any = None
) -> bool:
    """End a root ``start_fork_root`` opened, the way ``on_session_end`` ends a turn.

    Called from ``transform_llm_output`` with the fork's ``turn_id`` once Hermes
    accepts its final text (``completed``), and when the session's next live turn
    starts first (any fork). Returns False when no fork root is open.

    Hermes fires ``transform_llm_output`` only for a non-empty reply, so a fork
    that finished without one is still open when the next turn starts. It is
    told from an interrupted fork by what is in flight: a request or tool span
    still open means Hermes cut the fork (``fork_superseded``, interrupted);
    none means its loop had already stopped (``fork_no_reply``), and the root
    ends at its last span's end so the idle wait is neither span time nor
    active time.
    """
    ps = tracer.sessions.peek(session_id)
    if ps is None or not ps.fork_turn_id or not tracer.spans.has_span(turn_key(session_id)):
        return False
    if turn_id is not None and str(turn_id).strip() != ps.fork_turn_id:
        return False
    if not completed:
        ps.fork_idle_at = tracer.spans.idle_since(session_id)
        if ps.fork_idle_at is not None:
            completed, exit_reason = True, "fork_no_reply"
    on_session_end(
        session_id,
        completed=completed,
        interrupted=not completed,
        model=ps.model,
        platform=ps.platform,
        turn_exit_reason=exit_reason,
    )
    tracer.spans.drop_session(session_id)
    return True


def _turn_end_attributes(
    tracer, ps: PerSession, session_id: str, model: str, platform: str, hook_args: dict
) -> Dict[str, Any]:
    """What the root learns when the turn ends: the outcome Hermes reported in
    ``hook_args`` (``on_session_end``'s arguments) and everything the turn
    buffered in ``ps`` (I/O, usage, cost, the last API error, the sender, the
    summary). Reads only; records nothing. ``hermes.turn.final_status`` is
    always among the result."""
    completed, interrupted = hook_args["completed"], hook_args["interrupted"]
    # Hermes reports these on the same hook; the plugin used to ignore them and
    # compute its own status (#156).
    failed = bool(hook_args.get("failed"))
    if failed:
        final_status = "failed"
    elif completed:
        final_status = "completed"
    elif interrupted:
        final_status = "interrupted"
    else:
        final_status = "incomplete"
    attributes: Dict[str, Any] = {
        "hermes.session.completed": bool(completed),
        "hermes.session.interrupted": bool(interrupted),
        "hermes.session.failed": failed,
    }
    exit_reason = hook_args.get("turn_exit_reason")
    if exit_reason:
        attributes["hermes.turn.exit_reason"] = truncate_string(exit_reason, 120)
    # Provider: what this turn's API calls reported, else what the host passed.
    provider = ps.provider or hook_args.get("provider")
    attributes.update(_root_attributes(tracer, session_id, model, platform, provider, hook_args))
    attributes.update(_response_model_attributes(ps.response_model))
    if ps.io_captured:
        if ps.io.get("input"):
            attributes["input.value"] = ps.io["input"]
        if ps.io.get("output"):
            attributes["output.value"] = ps.io["output"]
    # What pre_llm_call / post_llm_call recorded for the turn (the 1.x
    # model-call span's input and output): the conversation history when
    # captured, the GenAI message JSON, the truncation marks.
    attributes.update(ps.llm_attributes)
    if ps.usage_updated:
        attributes.update(usage_attributes(ps.usage))
    attributes.update(ps.cost_rollup())
    # Auxiliary calls (#389) are reported beside, never inside, the turn
    # totals: see PerSession.add_auxiliary for why.
    attributes.update(ps.auxiliary_rollup())
    if ps.images:
        attributes["hermes.turn.image_count"] = len(ps.images)
    # Surface the last API error's type on the root so a failed turn shows why.
    if ps.last_error_type:
        attributes["error.type"] = ps.last_error_type
    attributes.update(_per_session_sender_attributes(ps))
    if ps.turn_number:
        attributes["hermes.turn.number"] = ps.turn_number
    if ps.verify_nudges:
        attributes["hermes.turn.verify_nudges"] = ps.verify_nudges
    if ps.stop_reason:
        attributes["hermes.turn.stop_reason"] = ps.stop_reason
    attributes.update(_summary_attributes(ps.turn_summary))
    attributes["hermes.turn.final_status"] = final_status
    return attributes


@_fail_open
def on_session_end(
    session_id: str, completed: bool, interrupted: bool, model: str, platform: str, **kwargs
):
    """Close the top-level session span."""
    tracer = get_tracer()
    debug_log(
        f"on_session_end fired: session={session_id}, completed={completed}, interrupted={interrupted}"
    )
    if not tracer.is_enabled:
        return

    key = turn_key(session_id)
    # Drain the aggregators in one shot: everything this session buffered
    # (I/O, usage totals, turn summary) comes back in a single PerSession. A
    # turn nothing was buffered for drains an empty one, which adds nothing.
    ps = tracer.sessions.pop(session_id) or PerSession()
    hook_args = dict(kwargs, completed=completed, interrupted=interrupted)
    attributes = _turn_end_attributes(tracer, ps, session_id, model, platform, hook_args)
    final_status = attributes["hermes.turn.final_status"]
    # Only failures are ERROR: a reported failure, or a turn that neither
    # completed nor was interrupted. Interruptions are user actions.
    status = "error" if final_status in ("failed", "incomplete") else "ok"

    if ps.usage_updated:
        # OTel GenAI agent-level token-usage histogram (per-turn/session rollup).
        # Prefer the provider captured from this session's API calls over the
        # platform, so the dimension matches the gen_ai.client.* metrics.
        agent_provider = ps.provider or kwargs.get("provider") or platform
        _record_genai_token_usage(
            tracer,
            "gen_ai.agent.token.usage",
            ps.usage,
            genai_metric_dims(model, agent_provider, model, operation="invoke_agent"),
        )
    if ps.is_subagent:
        # A delegated child's turn counts toward its delegation span (#390).
        tracer.sessions.add_delegation_turn(session_id, ps)

    # A fork the next turn found idle ended when its last span did (#695).
    ended_perf, ended_ns = ps.fork_idle_at or (time.perf_counter(), None)

    # Skill windows close first, as children of the still-open root.
    tracer.end_skill_spans(session_id, final_status, end_time=ended_ns)

    root_span = tracer.spans.get_span(key)
    started_at = tracer.spans.turn_started_at(session_id)
    if isinstance(started_at, (int, float)):
        # The turn's wall-clock is the agent loop's active time: Claude
        # Code's ``active_time.total{type=cli}``; ``user`` (typing time) has
        # no Hermes signal and is never recorded (#485).
        active_s = max(0.0, ended_perf - started_at)
        tracer.record_metric(
            "active_time", active_s, {"type": "cli", "platform": platform or "unknown"}
        )
        tracer.record_metric(
            "claude_code.active_time.total",
            active_s,
            {"type": "cli", COMPAT_SESSION_LABEL: session_id},
        )
    _emit_event(
        tracer,
        EV.TURN_END,
        f"turn {attributes.get('hermes.turn.number') or '?'} {final_status}",
        {
            **{
                k: v
                for k, v in attributes.items()
                if k.startswith(EV.TURN_END_PREFIXES) or k in EV.TURN_END_KEYS
            },
            EV.ATTR_TURN_DURATION_S: (
                round(ended_perf - started_at, 3) if started_at is not None else None
            ),
        },
        severity=(
            "ERROR"
            if final_status == "failed"
            else ("WARN" if final_status == "interrupted" else "INFO")
        ),
        session_id=session_id,
        span=root_span,
        content=False,
    )
    # The model step still open (its last attempt failed, or the turn ended
    # inside it) ends with that attempt's outcome.
    tracer.end_logical_call(session_id, failed=ps.last_api_failed, error_type=ps.last_error_type)
    # Children the turn left open (a tool without post_tool_call, a chat
    # request cut mid-stream, an approval that timed out) end here, marked,
    # before the turn so the turn still contains them (#477).
    tracer.end_leftover_children(session_id, "turn_end")
    if not ps.fork_turn_id:
        # A fork's root is not the session's last turn: a late auxiliary call
        # and a replacing session link to the live turn's root.
        _remember_root(tracer, session_id)
    tracer.spans.pop_parent(session_id=session_id)
    tracer.end_turn(session_id, attributes=attributes, status=status, end_time=ended_ns)
    tracer.unregister_turn(session_id)

    # End of a user-visible unit of work. Flush so the trace is visible in
    # the backend UI immediately rather than after span_batch_schedule_delay_ms.
    # Honors config.force_flush_on_session_end for users who'd rather let
    # the batcher do its thing even at turn boundaries.
    if tracer.config.force_flush_on_session_end:
        flush_turn_end(tracer)

    debug_log(f"  session span ended: key={key}, status={status}")


# ── Session boundaries: on_session_finalize / on_session_reset (#29) ─────
#
# Hermes fires on_session_end after every turn and on_session_finalize once,
# at the session's true end (CLI exit, gateway expiry, /new, /reset);
# on_session_reset announces the session that takes over. A session is not
# modelled as one long-lived span (backends export a span only when it ends,
# and a gateway session can live for hours); each turn stays its own trace,
# grouped by session.id / gen_ai.conversation.id. These hooks close whatever
# is still open, record the session's size and length, drop the per-session
# state deterministically, and chain the replacing session to the old one.


def _remember_root(tracer, session_id: str) -> None:
    """Keep the root span's context so a replacing session can link to it."""
    with contextlib.suppress(Exception):
        root = tracer.spans.get_session_root(session_id)
        tracer.sessions.remember_root_context(session_id, span_context_of(root))


_FINAL_STATUS = {"finalize": "finalized", "reset": "reset"}
_REASON_KEY = {"finalize": "hermes.session.finalize_reason", "reset": "hermes.session.reset_reason"}


def _finalize_session(tracer, session_id: str, platform: str, reason: str, *, event: str) -> None:
    """Close an open root, emit the session summary, drop the session's state."""
    key = turn_key(session_id)
    closed_root = tracer.spans.has_span(key)
    if closed_root:
        tracer.end_leftover_children(session_id, "session_end")
        # A turn still in flight (or an orphan) at the session's end: close it
        # as finalized rather than leaving it to the TTL sweep; as failed when
        # every API attempt failed and Hermes skipped on_session_end (#467).
        tracer.end_skill_spans(session_id, event)
        ps = tracer.sessions.peek(session_id) or PerSession()
        attributes, status, error_message = ps.api_failure_close(_FINAL_STATUS[event])
        attributes[_REASON_KEY[event]] = truncate_string(reason, 120)
        _remember_root(tracer, session_id)
        tracer.spans.pop_parent(session_id=session_id)
        tracer.end_turn(
            session_id, attributes=attributes, status=status, error_message=error_message
        )

    # trace_scope: session (#735): the session span outlived its turns and
    # ends with the session.
    closed_scope = tracer.end_session_scope(session_id, event)
    known = tracer.sessions.drop_session(session_id)
    tracer.spans.drop_session(session_id)
    tracer.unregister_turn(session_id)
    tracer.sessions.last_finalized = session_id

    turns = int(known.get("turns") or 0)
    first_seen = known.get("first_seen")
    duration_s = max(0.0, time.time() - first_seen) if first_seen else None
    if not (turns or first_seen or known.get("had_state") or closed_root or closed_scope):
        # A session this process never saw a turn of (a gateway expiry sweep
        # after a restart): nothing to summarise, nothing to log.
        debug_log(f"  session {session_id} unknown here; nothing to finalize")
        return
    if turns or first_seen:
        labels = {"platform": platform or "unknown", "reason": truncate_string(reason, 60)}
        tracer.record_metric("session_turns", turns, labels)
        if duration_s is not None:
            tracer.record_metric("session_duration", duration_s, labels)
    logger.info(
        "[hermes-otel] session %s %s (%s): %d turn(s)%s",
        session_id,
        _FINAL_STATUS[event],
        reason,
        turns,
        f" over {duration_s:.1f}s" if duration_s is not None else "",
        extra={
            "hermes.session_id": session_id,
            "hermes.session.turn_count": turns,
            "hermes.session.duration_s": duration_s if duration_s is not None else 0.0,
            _REASON_KEY[event]: reason,
        },
    )
    _emit_event(
        tracer,
        EV.SESSION_FINALIZE,
        f"session {session_id} {_FINAL_STATUS[event]} ({reason}): {turns} turn(s)"
        + (f" over {duration_s:.1f}s" if duration_s is not None else ""),
        {
            "hermes.session.turn_count": turns,
            "hermes.session.duration_s": round(duration_s, 3) if duration_s is not None else None,
            _REASON_KEY[event]: truncate_string(reason, 120),
            "hermes.platform": platform or None,
        },
        session_id=session_id,
        content=False,
    )
    # The authoritative flush: nothing of this session should wait for the
    # batcher after its end. Background, like the turn-end flush; process
    # exit still flushes synchronously through atexit.
    flush_turn_end(tracer)


@_fail_open
def on_session_finalize(
    session_id: Optional[str] = None, platform: str = "", reason: str = "", **kwargs
):
    """The session's true end (CLI exit, gateway expiry, ``/new``): close, summarise, forget."""
    tracer = get_tracer()
    debug_log(f"on_session_finalize fired: session={session_id}, reason={reason}")
    if not tracer.is_enabled or not session_id:
        return
    _finalize_session(tracer, session_id, platform, reason or "finalize", event="finalize")


@_fail_open
def on_session_reset(
    session_id: Optional[str] = None,
    reason: str = "",
    platform: str = "",
    old_session_id: Optional[str] = None,
    new_session_id: Optional[str] = None,
    **kwargs,
):
    """A new session replaces an old one (``/new``, ``/reset``): finalize the old
    one if it is still known and chain the new one to it."""
    tracer = get_tracer()
    debug_log(
        f"on_session_reset fired: session={session_id}, old={old_session_id}, new={new_session_id}, reason={reason}"
    )
    if not tracer.is_enabled:
        return
    new_id = new_session_id or session_id
    old_id = old_session_id
    if not old_id and tracer.sessions.last_finalized and tracer.sessions.last_finalized != new_id:
        # The CLI finalizes the old session first and names only the new one here.
        old_id = tracer.sessions.last_finalized
    if (
        old_id
        and old_id != new_id
        and (
            tracer.spans.has_span(turn_key(old_id))
            or tracer.sessions.peek(old_id) is not None
            or tracer.sessions.turn_number(old_id)
        )
    ):
        _finalize_session(tracer, old_id, platform, reason or "reset", event="reset")
    if new_id and old_id:
        tracer.sessions.set_previous(new_id, old_id)


# ── Session rotation (compaction) ────────────────────────────────────────
#
# A full compaction may retire the session id mid-turn: the context is
# rebuilt, the conversation continues under a new id, and the core fires
# post_compaction once per committed compaction naming both ids
# (``old_session_id`` is ``""`` when the id was kept). Without handling it,
# the turn's root span and turn-registry entry stay under the retired id:
# the TTL sweep finalizes the root as ``timed_out`` and the successor's
# first LLM call synthesizes a second root instead of continuing the first.
# We re-key the in-flight state so the same root closes the turn and the
# continuation nests under it.


def _emit_compaction(
    tracer, session_id, old_id, kind, reason, before_tokens, after_tokens, messages_removed
) -> None:
    """Relay's ``compaction`` mark for the same occurrence (#736): Relay sends
    ``compaction`` for a committed compaction, ``compaction.attempt`` for one
    it skipped.

    ``post_compaction`` fires once per *committed* compaction, so the outcome
    is always ``committed``; Hermes reports no skipped or failed attempt.
    """
    attrs: Dict[str, Any] = {EV.ATTR_COMPACTION_OUTCOME: "committed"}
    for attr, value in (("hermes.compaction.kind", kind), ("hermes.compaction.reason", reason)):
        if value is not None and str(value):
            attrs[attr] = truncate_string(str(value), 120)
    for attr, value in (
        ("hermes.compaction.before_tokens", before_tokens),
        ("hermes.compaction.after_tokens", after_tokens),
        ("hermes.compaction.messages_removed", messages_removed),
    ):
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            attrs[attr] = int(value)
    if old_id:
        attrs["hermes.session.rotated_from"] = truncate_string(old_id, _ID_MAX)
    tokens = ""
    if "hermes.compaction.before_tokens" in attrs and "hermes.compaction.after_tokens" in attrs:
        tokens = (
            f" ({attrs['hermes.compaction.before_tokens']} -> "
            f"{attrs['hermes.compaction.after_tokens']} tokens)"
        )
    _emit_event(
        tracer,
        EV.COMPACTION,
        f"compaction {attrs.get('hermes.compaction.kind', '')} committed{tokens}".replace(
            "  ", " "
        ),
        attrs,
        session_id=session_id or None,
        content=False,
    )


@_fail_open
def on_post_compaction(
    session_id: Optional[str] = None,
    old_session_id: Optional[str] = None,
    kind: Any = None,
    reason: Any = None,
    before_tokens: Any = None,
    after_tokens: Any = None,
    messages_removed: Any = None,
    **kwargs: Any,
) -> None:
    """A compaction committed: rotate the in-flight turn to the new session id."""
    new_id = str(session_id or "").strip()
    old_id = str(old_session_id or "").strip()
    debug_log(
        f"on_post_compaction fired: new={new_id or '?'}, old={old_id or '?'}, "
        f"kind={kind or '?'}, reason={reason or '?'}"
    )
    tracer = get_tracer()
    if not tracer.is_enabled:
        return
    rotated = bool(new_id and old_id and old_id != new_id)
    if rotated and not tracer.migrate_session(old_id, new_id):
        debug_log("  no in-flight state under the old id; nothing to migrate")
        rotated = False
    _emit_compaction(
        tracer,
        new_id or old_id,
        old_id if old_id != new_id else "",
        kind,
        reason,
        before_tokens,
        after_tokens,
        messages_removed,
    )
    if not rotated:
        return  # Compaction kept the session id: nothing to migrate.
    # The re-keyed root was created under the old id: rewrite its identity
    # and mark the rotation, so backends and evaluators read the turn as one
    # continuation instead of a timed-out root plus a fresh one.
    root = tracer.spans.get_session_root(new_id)
    if root is None:
        return
    # A long turn can rotate more than once: the root keeps the id it was
    # opened under and counts the hops; the compaction facts are the latest.
    ps = tracer.sessions.get_or_create(new_id)
    ps.note_rotation(old_id)
    attrs: Dict[str, Any] = dict(_session_identity_attributes(new_id, root=True))
    attrs["hermes.session.rotated"] = True
    attrs["hermes.session.rotated_from"] = truncate_string(ps.rotated_from, _ID_MAX)
    attrs["hermes.session.rotation_count"] = ps.rotation_count
    for attr, value in (
        ("hermes.compaction.kind", kind),
        ("hermes.compaction.reason", reason),
    ):
        if value is not None:
            attrs[attr] = truncate_string(str(value), 120)
    for attr, value in (
        ("hermes.compaction.before_tokens", before_tokens),
        ("hermes.compaction.after_tokens", after_tokens),
        ("hermes.compaction.messages_removed", messages_removed),
    ):
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            attrs[attr] = int(value)
    set_span_attributes(root, attrs)


# ── Interruption and verification (#396) ─────────────────────────────────


@_fail_open
def on_agent_loop_stopped(
    session_key: Any = None,
    platform: Any = None,
    reason: Any = None,
    invalidation_reason: Any = None,
    **kwargs: Any,
):
    """The gateway stopped a running turn (``/stop``, the ``/new`` fast path).

    The turn is not ended here: Hermes usually still finishes it with
    ``on_session_end(interrupted=True)``, which carries the turn's usage. The
    root is marked instead, so it says why, and so the orphan sweep ends it
    ``interrupted`` rather than ``timed_out`` if no end ever arrives.
    """
    debug_log(f"agent_loop_stopped fired: key={session_key} reason={reason}")
    tracer = get_tracer()
    if not tracer.is_enabled:
        return
    session_id = tracer.sessions.session_for_key(str(session_key or "").strip())
    if not session_id:
        return
    text = truncate_string(str(reason or invalidation_reason or "stopped"), 120)
    ps = tracer.sessions.peek(session_id)
    if ps is not None:
        ps.note_stop(text)
    set_span_attributes(
        tracer.spans.get_span(turn_key(session_id)), {"hermes.turn.stop_reason": text}
    )


@_fail_open
def on_pre_verify(session_id: Any = None, **kwargs: Any) -> None:
    """Count verification nudges (the agent edited code and is about to finish).

    ``pre_verify`` is a decision hook: a dict return keeps the turn going.
    This observer always returns None, and never records the changed paths
    or the final response.
    """
    debug_log(f"pre_verify fired: session={session_id} attempt={kwargs.get('attempt')}")
    tracer = get_tracer()
    if not tracer.is_enabled or not session_id:
        return None
    ps = tracer.sessions.peek(str(session_id))
    if ps is not None:
        ps.note_verify()
    return None
