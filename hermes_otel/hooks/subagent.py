"""Sub-agent delegation hooks: the child's ``invoke_agent hermes.session`` span in the
parent's trace (2.0, #734; 1.x ``subagent.<role>``).

``subagent_start`` opens the child's session span as a child of the parent's
turn (a sibling of ``execute_tool delegate_task``), with execution surface
``subagent``. The child's turns nest under it (``_start_session_span``); a
child that runs more than one turn gets one session span per turn, like
Relay. ``subagent_stop`` closes the last with the child's outcome and the
delegation's cost roll-up.
"""

from __future__ import annotations

from typing import Any, Dict, Optional

from .. import log_events as EV
from .. import span_names as SN
from ..debug_utils import debug_log
from ..helpers import truncate_string
from ..redaction import truncate_redacted
from ._common import _emit_event, _fail_open, _preview_for, get_tracer, span_context_of
from .attributes import (
    _ID_MAX,
    _gen_ai_attributes,
    _session_identity_attributes,
    correlation_attributes,
)
from .session import resume_swept_turn

# child_status values hermes-agent reports on subagent_stop that indicate a
# clean finish. Anything explicitly failure-like maps to an error span; unknown
# / empty values default to OK so a missing status never inflates error rates
# (mirrors the tool-outcome policy in on_post_tool_call).
_SUBAGENT_ERROR_STATUSES = frozenset(
    # ``stalled``: Hermes's stall monitor gave up on a silent child and
    # reports it as a crash (async_delegation._stalled_result), #392.
    {
        "error",
        "errored",
        "failed",
        "failure",
        "cancelled",
        "canceled",
        "timeout",
        "timed_out",
        "stalled",
    }
)


def subagent_span_key(child_session_id: Any) -> Optional[str]:
    """Build the span-tracking key for a delegated child agent.

    Keyed on ``child_session_id`` because that is the value the child's own
    ``on_session_start`` carries, so the child root span can rejoin the
    delegation span started in the parent. Returns None when there is no
    usable id (handler then no-ops, fail-open).
    """
    if child_session_id is None:
        return None
    text = str(child_session_id).strip()
    if not text:
        return None
    return f"subagent:{text}"


def subagent_status_to_span_status(child_status: Any) -> str:
    """Map a hermes ``child_status`` to ``"ok"`` / ``"error"``.

    Explicit failure-like statuses become ``"error"``; everything else
    (including unknown / empty) is ``"ok"`` so an absent status never
    pollutes error rates.
    """
    if child_status is None:
        return "ok"
    text = str(child_status).strip().lower()
    if not text:
        return "ok"
    if text in _SUBAGENT_ERROR_STATUSES:
        return "error"
    return "ok"


@_fail_open
def on_subagent_start(
    parent_session_id: str = None,
    child_session_id: str = None,
    child_role: str = None,
    child_goal: str = None,
    **kwargs,
):
    """Open a delegation span when a parent agent spawns a child agent.

    The span lives in the *parent's* trace, nested under whatever the parent
    has in flight (its api/llm span for the turn that called ``delegate_task``).
    Its ``SpanContext`` is stashed by ``child_session_id`` so the child's own
    root span (created later from its own ``on_session_start``) rejoins this
    trace — see the sub-agent rejoin block in ``_start_session_span``.
    """
    debug_log(
        f"subagent_start fired: parent={parent_session_id}, child={child_session_id}, "
        f"role={child_role}"
    )
    tracer = get_tracer()
    if not tracer.is_enabled:
        return

    tracer.sweep_expired_turns()

    key = subagent_span_key(child_session_id)
    if key is None:
        # No child session id → nothing to correlate the child run back to.
        debug_log("  subagent_start: no child_session_id, skipping")
        return

    # No role reported → no role attribute; a placeholder role would be
    # indistinguishable from a real one (#155).
    role = truncate_string(child_role, _ID_MAX) if child_role else ""

    attributes: Dict[str, Any] = {
        "hermes.span_kind": "subagent",
        "hermes.execution_surface": "subagent",
        "hermes.session.is_subagent": True,
        "hermes.subagent.child_session_id": truncate_string(child_session_id, _ID_MAX),
    }
    if role:
        attributes["gen_ai.agent.name"] = role
        attributes["hermes.subagent.role"] = role
    # The child's session: its own id (the parent's is hermes.subagent.parent_session_id).
    attributes.update(_session_identity_attributes(str(child_session_id), root=True))
    attributes.update(_gen_ai_attributes(str(child_session_id), "invoke_agent"))
    if parent_session_id:
        attributes["hermes.subagent.parent_session_id"] = truncate_string(
            parent_session_id, _ID_MAX
        )
    for src, dest in (
        ("parent_turn_id", "hermes.subagent.parent_turn_id"),
        ("child_subagent_id", "hermes.subagent.child_id"),
        ("parent_subagent_id", "hermes.subagent.parent_id"),
    ):
        value = kwargs.get(src)
        if value:
            attributes[dest] = truncate_string(value, _ID_MAX)
    goal_preview = _preview_for(tracer, "tool_input", child_goal)
    if goal_preview is not None:
        attributes["hermes.subagent.goal"] = goal_preview
        attributes["input.value"] = goal_preview
    attributes.update(correlation_attributes(tracer, parent_session_id, kwargs))

    resume_swept_turn(tracer, parent_session_id)

    # A child of the parent's turn. NOT pushed as a parent: the parent
    # session keeps working on its own stack; this span is a side branch the
    # child's turns rejoin via the tracker's sub-agent registry.
    parent_turn = tracer.spans.get_session_root(parent_session_id) if parent_session_id else None
    span = tracer.start_span(
        name=SN.SESSION,
        key=key,
        kind=SN.AGENT_KIND,
        attributes=attributes,
        session_id=parent_session_id,
        parent=parent_turn,
        # Outlives the parent's turn: background delegation fires
        # subagent_stop turns later (#392). Its own TTL applies instead.
        sweep_with_turn=False,
        family="subagent",
    )

    parent_ps = tracer.sessions.peek(parent_session_id) if parent_session_id else None
    record: Dict[str, Any] = {
        "span": span,
        "role": role or None,
        "parent_session_id": parent_session_id,
        # The parent turn's model, so the child's root can say whether it
        # inherited it (delegation.model unset) or runs on its own (#391).
        "parent_model": parent_ps.model if parent_ps is not None else "",
        "context": span_context_of(span),
        # For the session span of the child's next turn (_claim_delegation_scope).
        "key": key,
        "attributes": attributes,
        "parent_turn": parent_turn,
    }
    tracer.spans.register_subagent(child_session_id, record)
    debug_log(f"  sub-agent session span started: key={key}")
    _emit_event(
        tracer,
        EV.SUBAGENT_START,
        f"sub-agent {attributes.get('hermes.subagent.role') or 'worker'} started",
        {k: v for k, v in attributes.items() if k.startswith(EV.SUBAGENT_PREFIXES)},
        session_id=parent_session_id,
        span=span,
    )


@_fail_open
def on_subagent_stop(
    parent_session_id: str = None,
    child_session_id: str = None,
    child_role: str = None,
    child_summary: str = None,
    child_status: str = None,
    duration_ms: float = None,
    **kwargs,
):
    """Close the delegation span when a child agent returns or fails."""
    debug_log(
        f"subagent_stop fired: child={child_session_id}, status={child_status}, "
        f"duration_ms={duration_ms}"
    )
    tracer = get_tracer()
    if not tracer.is_enabled:
        return

    key = subagent_span_key(child_session_id)
    if key is None:
        debug_log("  subagent_stop: no child_session_id, skipping")
        return

    record = tracer.spans.pop_subagent(child_session_id)
    tracer.spans.end_delegation(child_session_id)
    role = (record.get("role") if record else None) or (
        truncate_string(child_role, _ID_MAX) if child_role else ""
    )

    status = subagent_status_to_span_status(child_status)
    attributes: Dict[str, Any] = {}
    reported = truncate_string(child_status, 120) if child_status else ""
    if reported:
        attributes["hermes.subagent.status"] = reported
    if duration_ms is not None:
        try:
            attributes["hermes.subagent.duration_ms"] = round(float(duration_ms), 1)
        except (TypeError, ValueError):
            pass
    summary_preview = _preview_for(tracer, "tool_output", child_summary)
    if summary_preview is not None:
        attributes["hermes.subagent.summary"] = summary_preview
        attributes["output.value"] = summary_preview

    # What the child's subtree cost: its own turns plus any delegations it
    # made (a nested orchestrator), passed up one level so a grandchild is
    # counted once at every level above it (#390).
    totals = tracer.sessions.pop_delegation(child_session_id)
    if totals is not None:
        attributes.update(totals.attributes())
        parent_ps = tracer.sessions.peek(parent_session_id) if parent_session_id else None
        if parent_ps is not None and parent_ps.is_subagent:
            tracer.sessions.add_delegation_subtree(parent_session_id, totals)

    error_message = None
    if status == "error":
        # The summary is content: with content_capture off the status
        # description carries the child's status word only.
        summary_text = child_summary if tracer.config.captures_content() else None
        error_message = truncate_redacted(summary_text or child_status, 500)

    child_span = tracer.spans.get_span(key)
    _emit_event(
        tracer,
        EV.SUBAGENT_STOP,
        f"sub-agent {role or attributes.get('hermes.subagent.role') or 'worker'} "
        f"{attributes.get('hermes.subagent.status') or status}",
        {
            **{k: v for k, v in attributes.items() if k.startswith(EV.SUBAGENT_PREFIXES)},
            "hermes.subagent.child_session_id": truncate_string(child_session_id, _ID_MAX),
        },
        severity="ERROR" if status == "error" else "INFO",
        session_id=parent_session_id or (record.get("parent_session_id") if record else None),
        span=child_span,
    )
    tracer.end_span(key, attributes=attributes, status=status, error_message=error_message)

    # Metrics. ``status`` stays the coarse ok|error (existing dashboards filter
    # on it); ``child_status`` carries what Hermes reported, lower-cased — a
    # bounded set (completed / failed / timeout ...), so still low cardinality.
    metric_attrs: Dict[str, Any] = {"role": role or "unknown", "status": status}
    if reported:
        metric_attrs["child_status"] = reported.strip().lower()[:60]
    tracer.record_metric("subagent_count", 1, metric_attrs)
    if duration_ms is not None:
        try:
            tracer.record_metric(
                "subagent_run_s", float(duration_ms) / 1000.0, {"role": role or "unknown"}
            )
            # the 1.x histogram, only with legacy_metric_names
            tracer.record_metric(
                "subagent_duration", float(duration_ms), {"role": role or "unknown"}
            )
        except (TypeError, ValueError):
            pass
    debug_log(f"  subagent span ended: key={key}, status={status}")
