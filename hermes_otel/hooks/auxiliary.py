"""Auxiliary LLM calls: the model calls Hermes makes on the agent's behalf (#389, #733).

``pre_auxiliary_call`` / ``post_auxiliary_call`` fire once per physical provider
attempt at the relay boundary of ``agent.auxiliary_client`` — the funnel every
auxiliary task shares: session titling, context compression, Mixture-of-Agents
reference models and aggregator, vision, approval classification, the kanban
decomposer and triage specifier, the ``/goal`` judge, ... They carry the
``pre_api_request`` / ``post_api_request`` payload shape plus ``aux_task`` and
the identity of the main turn they run under (empty for turn-less callers such
as the kanban dispatcher or a gateway's idle work).

Each attempt is a ``hermes.logical_llm_call`` (``hermes.call_role =
auxiliary:<task>``) wrapping one ``chat <model>`` span tagged
``hermes.query_source=auxiliary`` and ``hermes.auxiliary.task=<aux_task>``,
with the same token, cost and duration attributes as a main-loop request
(``api_call.py`` builds them for both). While the owning turn is open the
logical call is a child of that turn. Usage is accounted on the turn
separately from the main-loop totals (see ``PerSession.add_auxiliary``).

An attempt with no open turn (a turn-less caller, preflight compression, the
title generation that fires after ``on_session_end``) is never a one-span
trace: an ``invoke_agent hermes.session`` span is opened for it (execution
surface from the session or the hook's platform) and closed with it (#733).
When the attempt follows a turn that has already ended, that session span
links to the ended turn (``hermes.link=turn_root``), the attempt is tagged
``hermes.span.after_turn=true``, and its usage is not accounted on any turn:
that turn's roll-up is already exported, and the next turn's must not absorb
it (#588).

An image a person sent is described before their turn starts, by a call that
names no session. It opens the turn it is made for (``early_turn``) and is
tagged ``hermes.span.before_turn=true``.
"""

from __future__ import annotations

import time
from typing import Any, Dict, Optional

from .. import log_events as EV
from .. import span_names as SN
from ..debug_utils import debug_log
from ..helpers import truncate_string
from ..instruments import COMPAT_SESSION_LABEL
from ..redaction import truncate_redacted
from ..semconv import CALL_ROLE_AUXILIARY_PREFIX, QUERY_SOURCE_AUXILIARY
from ._common import _emit_event, _fail_open, as_dict, get_tracer
from .api_call import (
    HookPayload,
    add_exception_event,
    apply_usage,
    duration_seconds,
    ensure_span,
    full_response_attributes,
    image_attributes,
    record_operation_duration,
    request_attributes,
    response_attributes,
    token_suffix,
)
from .attributes import (
    _ID_MAX,
    _gen_ai_attributes,
    _metric_model_labels,
    _model_attributes,
    _platform_attributes,
    _provider_attributes,
    _response_model_attributes,
    _session_identity_attributes,
    agent_name,
    execution_surface,
)
from .early_turn import early_owner, open_early_turn, span_session
from .session import end_fork_turn
from .usage import genai_metric_dims

try:
    from opentelemetry.trace import Link
except ImportError:  # pragma: no cover - opentelemetry is a hard dependency
    Link = None  # type: ignore[assignment]


def auxiliary_span_key(api_request_id: Any, aux_task: Any, started_at: Any) -> str:
    """Build the span-tracking key for one auxiliary provider attempt.

    ``pre_auxiliary_call`` and ``post_auxiliary_call`` share one base payload
    (``agent/auxiliary_hooks.py`` builds it once per attempt), so the
    ``api_request_id`` Hermes assigns is the natural key. Hermes leaves it
    empty for callers that pass no request metadata; then the task name plus
    the attempt's ``started_at`` (identical on both hooks) still pairs them.
    """
    request_id = str(api_request_id or "").strip()
    if request_id:
        return f"aux:{request_id}"
    task = str(aux_task or "").strip() or "unknown"
    return f"aux:{task}:{started_at if started_at is not None else ''}"


def auxiliary_task_name(aux_task: Any) -> str:
    """The auxiliary task as a bounded label (``unknown`` when Hermes sent none)."""
    text = str(aux_task or "").strip().lower()
    return truncate_string(text, 80) if text else "unknown"


def _owning_session(tracer, session_id: Any) -> Optional[str]:
    """The main turn's session id, or None for a turn-less auxiliary call.

    Hermes names the id the turn started under for the whole turn, also after
    a compaction rotated the session (the summarizer's own calls), so a
    retired id is resolved to the one that holds the turn now.
    """
    text = str(session_id or "").strip()
    return tracer.sessions.current_id(text) if text else None


def _scope_keys(key: str) -> tuple:
    """The keys of the attempt's logical call and of its own session span."""
    return f"auxlogical:{key}", f"auxsession:{key}"


def _open_scopes(
    tracer,
    key: str,
    owner: Optional[str],
    task: str,
    model: Any,
    provider: Any,
    platform: Any,
    links: Optional[list],
    start_time: Optional[int] = None,
) -> Any:
    """Open the attempt's ``hermes.logical_llm_call`` (and, with no open turn,
    the session span it nests under); return the logical call span."""
    logical_key, session_key = _scope_keys(key)
    existing = tracer.spans.get_span(logical_key)
    if existing is not None:
        return existing
    root = tracer.spans.get_session_root(owner) if owner else None
    parent = root
    if root is None or links:
        ps = tracer.sessions.peek(owner) if owner else None
        plat = platform or (ps.platform if ps is not None else "")
        surface = execution_surface(plat, is_subagent=bool(ps is not None and ps.is_subagent))
        attrs: Dict[str, Any] = {
            "gen_ai.operation.name": "invoke_agent",
            "gen_ai.agent.name": agent_name(None, getattr(tracer, "profile_name", None)),
            "hermes.execution_surface": surface,
            "hermes.auxiliary.task": task,
        }
        attrs.update(_session_identity_attributes(owner, root=True))
        attrs.update(_gen_ai_attributes(owner, "invoke_agent"))
        attrs.update(_platform_attributes(plat))
        # With no turn under it, the root is all a backend's trace row reads:
        # give it the model, as a turn would (#754).
        attrs.update(_model_attributes(model, provider))
        if links:
            attrs["hermes.span.after_turn"] = True
        parent = tracer.start_span(
            name=SN.SESSION,
            key=session_key,
            kind=SN.AGENT_KIND,
            attributes=attrs,
            session_id=owner,
            links=links,
            sweep_with_turn=False,
            start_time=start_time,
        )
    attrs = {
        "hermes.call_role": f"{CALL_ROLE_AUXILIARY_PREFIX}{task}",
        "hermes.query_source": QUERY_SOURCE_AUXILIARY,
        "hermes.auxiliary.task": task,
    }
    attrs.update(_session_identity_attributes(span_session(owner)))
    attrs.update(_model_attributes(model, provider))
    attrs.update(_gen_ai_attributes(span_session(owner), "chat"))
    return tracer.start_span(
        name=SN.LOGICAL_LLM_CALL,
        key=logical_key,
        kind="chain",
        attributes=attrs,
        session_id=owner,
        parent=parent,
        family="auxiliary",
        start_time=start_time,
    )


def _close_scopes(tracer, key: str, status: str, error_message: Optional[str]) -> None:
    """End the attempt's logical call and its own session span, if it had one."""
    for scope_key in _scope_keys(key):
        tracer.end_span(scope_key, status=status, error_message=error_message)


def after_turn_links(tracer, owner: Optional[str], turn_id: Any = "") -> Optional[list]:
    """A link to the session's last root when the attempt belongs to the
    turn that root closed.

    ``None`` while the owning turn is open (the attempt nests under it), for
    a turn-less caller, for a session whose root this process never closed
    (nothing to link to), and for an attempt whose ``turn_id`` names a newer
    turn than the last one ``pre_llm_call`` reported: preflight compression
    runs before the next turn's root opens and belongs to that turn.
    """
    if not owner or Link is None or tracer.spans.get_session_root(owner) is not None:
        return None
    current = str(turn_id or "").strip()
    last = tracer.sessions.last_turn_id(owner)
    if current and last and current != last:
        return None
    root_ctx = tracer.sessions.root_context(owner)
    if root_ctx is None:
        return None
    return [Link(root_ctx, attributes={"hermes.link": "turn_root"})]


@_fail_open
def on_pre_auxiliary_call(
    aux_task: str = "",
    session_id: str = "",
    model: str = "",
    provider: str = "",
    api_mode: str = "",
    api_request_id: str = "",
    started_at: Any = None,
    message_count: int = 0,
    tool_count: int = 0,
    approx_input_tokens: int = 0,
    max_tokens: Any = None,
    streaming: Any = False,
    **kwargs,
):
    """Open the logical call and ``chat {model}`` span for one auxiliary provider attempt."""
    task = auxiliary_task_name(aux_task)
    debug_log(f"pre_auxiliary_call fired: task={task}, model={model}, session={session_id}")
    tracer = get_tracer()
    if not tracer.is_enabled:
        return

    tracer.sweep_expired_turns()

    owner = _owning_session(tracer, session_id)
    if owner is None:
        owner = early_owner(tracer, task)
        if owner is not None:
            # What the session's next turn would close first, it closes here.
            tracer.close_failed_turn(owner)
            end_fork_turn(tracer, owner, completed=False, exit_reason="fork_superseded")
            open_early_turn(tracer, owner)
    key = auxiliary_span_key(api_request_id, task, started_at)

    attributes = request_attributes(
        tracer,
        HookPayload(kwargs),
        session_id=span_session(owner),
        model=model,
        provider=provider,
        message_count=message_count,
        approx_input_tokens=approx_input_tokens,
        max_tokens=max_tokens,
    )
    attributes["hermes.query_source"] = QUERY_SOURCE_AUXILIARY
    attributes["hermes.auxiliary.task"] = task
    if api_mode:
        attributes["llm.api_mode"] = truncate_string(api_mode, 80)
    if tool_count:
        attributes["llm.request.tool_count"] = tool_count
    if streaming:
        attributes["gen_ai.request.stream"] = True
    attributes["hermes.call_role"] = f"{CALL_ROLE_AUXILIARY_PREFIX}{task}"
    attributes.update(image_attributes(tracer, owner, kwargs))
    if owner and tracer.sessions.is_early(owner):
        attributes["hermes.span.before_turn"] = True
    links = after_turn_links(tracer, owner, kwargs.get("turn_id"))
    if links:
        attributes["hermes.span.after_turn"] = True
    logical = _open_scopes(tracer, key, owner, task, model, provider, kwargs.get("platform"), links)

    # Not pushed as a parent: nothing runs *inside* an auxiliary attempt. The
    # MoA aggregator's tool calls belong to the main loop's turn. Named
    # ``chat <model>`` like the main loop's, so its ``disable_spans`` family
    # is explicit (#479).
    tracer.start_span(
        name=SN.chat(model),
        key=key,
        kind="llm",
        attributes=attributes,
        session_id=owner,
        parent=logical,
        family="auxiliary",
        client=True,
    )
    debug_log(f"  auxiliary span started: key={key}")


@_fail_open
def on_post_auxiliary_call(
    aux_task: str = "",
    session_id: str = "",
    model: str = "",
    provider: str = "",
    base_url: str = "",
    api_mode: str = "",
    api_request_id: str = "",
    started_at: Any = None,
    api_duration: Any = None,
    finish_reason: Any = None,
    response_model: Any = None,
    usage: Any = None,
    error: Any = None,
    error_type: Any = None,
    streaming: Any = False,
    assistant_content_chars: Any = 0,
    assistant_tool_call_count: Any = 0,
    **kwargs,
):
    """End the auxiliary ``chat {model}`` span (and its logical call) with usage, cost and outcome."""
    task = auxiliary_task_name(aux_task)
    debug_log(f"post_auxiliary_call fired: task={task}, model={model}, error={error_type}")
    tracer = get_tracer()
    if not tracer.is_enabled:
        return

    owner = _owning_session(tracer, session_id) or early_owner(tracer, task)
    key = auxiliary_span_key(api_request_id, task, started_at)
    failed = error is not None or bool(error_type)
    err_type = truncate_string(error_type, _ID_MAX) if error_type else ("error" if failed else "")
    err_message = truncate_redacted(error, 500) if error else ""

    attributes: Dict[str, Any] = {
        "hermes.query_source": QUERY_SOURCE_AUXILIARY,
        "hermes.auxiliary.task": task,
        "hermes.call_role": f"{CALL_ROLE_AUXILIARY_PREFIX}{task}",
    }
    attributes.update(_gen_ai_attributes(span_session(owner), "chat"))
    attributes.update(_provider_attributes(provider))
    attributes.update(_response_model_attributes(response_model))
    if err_type:
        attributes["error.type"] = err_type

    model_labels = {
        **_metric_model_labels(model, provider),
        "query_source": QUERY_SOURCE_AUXILIARY,
        # Kept only on the opt-in claude_code.* instruments (#485).
        COMPAT_SESSION_LABEL: span_session(owner),
    }
    totals, cost = apply_usage(
        tracer,
        as_dict(usage),
        attributes,
        model=model,
        provider=provider,
        base_url=base_url,
        response_model=response_model,
        model_labels=model_labels,
        cache_labels={**_metric_model_labels(model, provider), "api_mode": api_mode},
    )
    # After the turn the roll-up is already exported: accounting it would
    # recreate a finalized session's entry or bleed into the next turn.
    links = after_turn_links(tracer, owner, kwargs.get("turn_id"))
    if links:
        attributes["hermes.span.after_turn"] = True
    elif owner:
        tracer.sessions.get_or_create(owner).add_auxiliary(totals, cost, failed=failed)

    duration = duration_seconds(api_duration)
    attributes.update(
        response_attributes(
            api_duration=duration,
            finish_reason=finish_reason,
            assistant_content_chars=assistant_content_chars,
            assistant_tool_call_count=assistant_tool_call_count,
        )
    )
    record_operation_duration(
        tracer,
        duration,
        genai_metric_dims(model, provider, response_model),
        error_type=err_type or None,
    )
    if streaming:
        attributes["gen_ai.request.stream"] = True
    attributes.update(full_response_attributes(tracer, HookPayload(kwargs), finish_reason))

    tracer.record_metric(
        "auxiliary_count",
        1,
        {
            **_metric_model_labels(model, provider),
            "aux_task": task,
            "status": "error" if failed else "ok",
        },
    )

    # The in-flight span, or (post without pre: the pre fired before the plugin
    # loaded, the attempt outlived the orphan sweep, or Hermes skipped it, as it
    # does for a hook still running for another call: two images opened at once)
    # a fresh one so the spend is still visible with the identity the pre hook
    # would have set. It starts when the call did, by Hermes's own measure.
    logical = None
    began = time.time_ns() - int(duration * 1e9) if duration else None
    if tracer.spans.get_span(key) is None:
        logical = _open_scopes(
            tracer, key, owner, task, model, provider, kwargs.get("platform"), links, began
        )
    span, created = ensure_span(
        tracer,
        key,
        name=SN.chat(model),
        session_id=owner,
        model=model,
        provider=provider,
        parent=logical,
        family="auxiliary",
        start_time=began,
    )
    if not created and failed:
        add_exception_event(span, err_type or "error", err_message, keep_empty_message=True)

    _emit_event(
        tracer,
        EV.AUXILIARY_CALL,
        f"auxiliary {task} {model}{token_suffix(attributes)}"
        + (f": {err_type}" if err_type else ""),
        {**attributes, **_model_attributes(model, provider)},
        severity="ERROR" if failed else "INFO",
        session_id=span_session(owner),
        span=tracer.spans.get_span(key),
        content=False,
    )

    status = "error" if failed else "ok"
    message = (err_message or err_type or "auxiliary call failed") if failed else None
    tracer.end_span(key, attributes=attributes, status=status, error_message=message)
    _close_scopes(tracer, key, status, message)
    debug_log(f"  auxiliary span ended: key={key}, status={'error' if failed else 'ok'}")
