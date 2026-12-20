"""Approval hooks: one ``hermes.approval <pattern>`` span per human / guardian decision wait."""

from __future__ import annotations

from typing import Any, Dict

from .. import log_events as EV
from .. import span_names as SN
from ..debug_utils import debug_log
from ..helpers import clip_joined, truncate_string
from ._common import _emit_event, _fail_open, _preview_for, _resolve_session_id, get_tracer
from .attributes import _ID_MAX, _gen_ai_attributes
from .session import resume_swept_turn

_APPROVAL_GRANT_CHOICES = frozenset({"once", "session", "always"})
# Smart-guardian verdicts arrive as ``smart_<verdict>`` choices with
# decided_by="aux_llm" (tools/approval_smart.py). smart_approve IS a grant
# (the tool ran); smart_deny/smart_escalate are not.
_SMART_GRANT_CHOICES = frozenset({"smart_approve"})
_SMART_CHOICES = frozenset({"smart_approve", "smart_deny", "smart_escalate"})


def classify_approval_choice(choice: Any, decided_by: Any = None) -> Dict[str, Any]:
    """Normalize an approval ``choice`` into telemetry fields.

    ``choice`` is one of ``once`` / ``session`` / ``always`` / ``deny`` /
    ``timeout``, or a smart-guardian verdict ``smart_approve`` /
    ``smart_deny`` / ``smart_escalate`` fired with decided_by="aux_llm".
    Grants (incl. smart_approve) set ``granted``; ``timeout`` is flagged
    distinctly. A denied or timed-out approval is a legitimate human
    outcome, not an error.
    """
    c = (choice or "").strip().lower() if isinstance(choice, str) else ""
    by = (decided_by or "").strip().lower() if isinstance(decided_by, str) else ""
    granted = c in _APPROVAL_GRANT_CHOICES or c in _SMART_GRANT_CHOICES
    return {
        "choice": c,
        "granted": granted,
        "timed_out": c == "timeout",
        # Who decided: "aux_llm" (smart guardian) vs. the default human
        # answer. Empty when the caller didn't say.
        "decided_by": by or ("aux_llm" if c in _SMART_CHOICES else ""),
    }


def _approval_span_key(session_id: str, tool_call_id: Any, pattern_key: str) -> str:
    """Stable key for an approval span; correlated to the triggering tool call."""
    return f"approval:{session_id}:{tool_call_id or pattern_key or 'cmd'}"


@_fail_open
def on_pre_approval_request(
    command: str = None,
    description: str = None,
    pattern_key: str = None,
    pattern_keys: list = None,
    session_key: str = None,
    surface: str = None,
    turn_id: str = None,
    tool_call_id: str = None,
    **kwargs,
):
    """Open a span while the agent blocks waiting on a human approval decision.

    Observer-only: the return value is ignored by the approval system, so this
    can never veto/alter an approval. Hermes sends no ``session_id`` on this
    hook, so the session comes from ``turn_id`` (which embeds it); the tool is
    correlated via ``tool_call_id``. Fails open.
    """
    debug_log(f"pre_approval_request fired: pattern={pattern_key}, surface={surface}")
    tracer = get_tracer()
    if not tracer.is_enabled:
        return

    tracer.sweep_expired_turns()

    session_id = _resolve_session_id(kwargs, turn_id=turn_id)
    resume_swept_turn(tracer, session_id)
    # No pattern key reported → plain ``approval`` span without the attribute;
    # a placeholder key would read like a real rule (#155).
    pk = truncate_string(pattern_key, _ID_MAX) if pattern_key else ""
    key = _approval_span_key(session_id, tool_call_id, pk)

    attributes: Dict[str, Any] = {"hermes.span_kind": "approval"}
    if pk:
        attributes["hermes.approval.pattern_key"] = pk
    if tool_call_id:
        # Correlates the approval to the tool span / call it gates.
        attributes["gen_ai.tool.call.id"] = truncate_string(tool_call_id, _ID_MAX)
    if surface:
        attributes["hermes.approval.surface"] = truncate_string(surface, 60)
    if pattern_keys:
        attributes["hermes.approval.pattern_keys"] = clip_joined(
            [str(k) for k in pattern_keys], ","
        )
    # command / description follow the same preview policy as tool input.
    cmd = _preview_for(tracer, "tool_input", command)
    if cmd is not None:
        attributes["hermes.approval.command"] = cmd
    if description:
        desc = _preview_for(tracer, None, description)
        if desc is not None:
            attributes["hermes.approval.description"] = desc
    attributes.update(_gen_ai_attributes(session_id, "approval"))

    tracer.spans.mark_started(key)
    tracer.start_span(
        name=SN.approval(pk),
        key=key,
        kind="general",
        attributes=attributes,
        session_id=session_id or None,
        parent=tracer.spans.get_current_parent(session_id or None),
    )
    debug_log(f"  approval span opened: key={key}")


@_fail_open
def on_post_approval_response(
    command: str = None,
    description: str = None,
    pattern_key: str = None,
    pattern_keys: list = None,
    session_key: str = None,
    surface: str = None,
    choice: str = None,
    turn_id: str = None,
    tool_call_id: str = None,
    **kwargs,
):
    """Close the approval span with the human's decision + wait duration."""
    debug_log(f"post_approval_response fired: pattern={pattern_key}, choice={choice}")
    tracer = get_tracer()
    if not tracer.is_enabled:
        return

    session_id = _resolve_session_id(kwargs, turn_id=turn_id)
    pk = truncate_string(pattern_key, _ID_MAX) if pattern_key else ""
    key = _approval_span_key(session_id, tool_call_id, pk)

    verdict = classify_approval_choice(choice, kwargs.get("decided_by"))
    attributes: Dict[str, Any] = {
        "hermes.approval.granted": verdict["granted"],
        "hermes.approval.timed_out": verdict["timed_out"],
    }
    if verdict["choice"]:
        attributes["hermes.approval.choice"] = verdict["choice"]
    if verdict["decided_by"]:
        # Provenance: human answer vs. smart-guardian (aux LLM) verdict.
        attributes["hermes.approval.decided_by"] = verdict["decided_by"]

    elapsed = tracer.spans.pop_elapsed(key)
    duration_ms = None
    if elapsed is not None:
        duration_ms = elapsed * 1000
        attributes["hermes.approval.duration_ms"] = round(duration_ms, 1)

    approval_span = tracer.spans.get_span(key)
    _emit_event(
        tracer,
        EV.APPROVAL_DECISION,
        f"approval {verdict['choice'] or 'unknown'}"
        + (f" for {attributes['gen_ai.tool.name']}" if attributes.get("gen_ai.tool.name") else ""),
        {k: v for k, v in attributes.items() if k.startswith(EV.APPROVAL_PREFIXES)},
        severity="WARN" if (verdict["timed_out"] or verdict["granted"] is False) else "INFO",
        session_id=session_id,
        span=approval_span,
        content=False,
    )
    # A denied or timed-out approval is a valid human outcome, not an error.
    tracer.end_span(key, attributes=attributes, status="ok")

    # ``pattern_key`` is free-form (a command fragment) — never a metric label.
    metric_attrs = {"choice": verdict["choice"] or "unknown"}
    tracer.record_metric("approval_count", 1, metric_attrs)
    if duration_ms is not None:
        tracer.record_metric("approval_wait_s", duration_ms / 1000.0, dict(metric_attrs))
        # the 1.x histogram, only with legacy_metric_names
        tracer.record_metric("approval_duration", duration_ms, dict(metric_attrs))
    debug_log(f"  approval span ended: key={key}, choice={verdict['choice']}, dur={duration_ms}")
