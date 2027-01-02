"""A turn opened by what Hermes does for it before it starts.

When the chat model cannot read images, Hermes has another model describe the
ones a person sent and puts the text above their message. That happens before
the agent runs: the call names no session and no turn, and ``on_session_start``
and ``pre_llm_call`` come when it is over. Left alone it is a trace of its own,
and the turn's trace is missing both the call and the wait.

So the call opens the turn. The gateway binds the session id in its context
before the call, and the turn is opened under it. The CLI has no session id of its
own before its first turn (the environment may still name the session that
launched it): the turn is held under :data:`PENDING` and given its id when it
starts, which is safe because that process serves one session. A CLI that hands
its turns to a gateway process is left as it was: its call keeps a trace of its
own, since the turn is opened by another process. ``_start_session_span`` then
*adopts* the open turn and describes it as it would have described a new one.

A turn that never follows is not left to swallow a later one: after
:data:`MAX_GAP_S` without one the early turn is ended by itself.
"""

from __future__ import annotations

import os
from importlib.util import find_spec
from typing import Any, Dict, Optional, Tuple

from .. import span_names as SN
from ..debug_utils import debug_log
from ..span_tracker import turn_key
from .attributes import (
    _gen_ai_attributes,
    _platform_attributes,
    _session_identity_attributes,
    profile_attributes,
    session_env,
)
from .kanban import kanban_remote_parent
from .propagation import remote_parent

#: The auxiliary tasks Hermes runs for a message before its turn starts.
PRE_TURN_TASKS = frozenset({"vision"})
#: The id an early turn is held under while its session has none.
PENDING = "hermes-otel:pending"
#: Longest wait between the early call and the turn it was made for.
MAX_GAP_S = 120.0


def _is_gateway() -> bool:
    """Whether this process serves many sessions (Hermes's own marker). A call it
    cannot name a session for might be anyone's, so none is guessed."""
    return bool(os.environ.get("_HERMES_GATEWAY"))


def _turn_runs_elsewhere() -> bool:
    """Whether this is a CLI whose turns run in the gateway process (newer Hermes):
    the call is made here and the turn starts there, so none opened here would end.
    Asked of the install, not of ``sys.modules``: the CLI describes an image before
    it loads its gateway client."""
    try:
        return find_spec("hermes_cli.gateway_agent") is not None
    except (ImportError, ValueError):
        return False


def _bound_session_id() -> str:
    """The session id bound in this context, never another session's from the
    process environment."""
    try:
        from gateway.session_context import bound_session_env  # type: ignore[import-not-found]

        return str(bound_session_env("HERMES_SESSION_ID") or "").strip()
    except Exception:
        return ""


def early_owner(tracer, task: str) -> Optional[str]:
    """The session a call that names none is made for: its id, :data:`PENDING`
    when it has none yet, ``None`` when it cannot be known."""
    if task not in PRE_TURN_TASKS:
        return None
    session_id = _bound_session_id()
    if session_id:
        return tracer.sessions.current_id(session_id)
    if _is_gateway() or _turn_runs_elsewhere():
        return None
    session_id = tracer.sessions.current_id(session_env("HERMES_SESSION_ID").strip())
    return session_id if session_id and tracer.sessions.seen(session_id) else PENDING


def span_session(owner: Optional[str]) -> Optional[str]:
    """``owner`` as a span may carry it: the placeholder is never an id."""
    return None if owner == PENDING else owner


def turn_parent(tracer) -> Tuple[Any, Dict[str, Any]]:
    """The span a launcher named for this process's turns, with what the turn
    says about it: a kanban claim (#388), else ``HERMES_OTEL_TRACEPARENT`` (#474)."""
    parent = kanban_remote_parent()
    if parent is None and tracer.config.remote_parent:
        parent = remote_parent()
        if parent is not None:
            return parent, {"hermes.trace.remote_parent": True}
    return parent, {}


def open_early_turn(tracer, owner: str) -> None:
    """Open ``owner``'s session span and turn, unless a turn is open."""
    if tracer.spans.has_span(turn_key(owner)):
        if not tracer.sessions.is_early(owner) or not _stale(tracer, owner):
            return
        close_early_turn(tracer, owner)
    session_id = span_session(owner)
    platform = session_env("HERMES_SESSION_PLATFORM") or session_env("HERMES_SESSION_SOURCE")
    attributes: Dict[str, Any] = {}
    attributes.update(_session_identity_attributes(session_id, root=True))
    attributes.update(_gen_ai_attributes(session_id, "invoke_agent"))
    attributes.update(_platform_attributes(platform))
    attributes.update(profile_attributes(tracer))
    parent, about_parent = turn_parent(tracer)
    attributes.update(about_parent)
    scope = tracer.start_session_scope(owner, dict(attributes), parent=parent)
    turn = tracer.start_span(
        name=SN.TURN,
        key=turn_key(owner),
        kind="chain",
        attributes=attributes,
        session_id=owner,
        parent=scope,
    )
    tracer.spans.push_parent(turn, session_id=owner)
    tracer.register_turn(owner)
    tracer.sessions.get_or_create(owner)
    tracer.sessions.mark_early(owner)
    debug_log(f"  turn opened early: session={session_id or 'not known yet'}")


def _stale(tracer, owner: str) -> bool:
    idle = tracer.spans.turn_idle_seconds(owner)
    return idle is not None and idle > MAX_GAP_S


def close_early_turn(tracer, owner: str) -> None:
    """End an early turn no turn followed."""
    tracer._finalize_orphan(owner, reason="turn_not_started")
    tracer.unregister_turn(owner)


def early_turn_of(tracer, session_id: str) -> Optional[str]:
    """The id the early turn waiting for ``session_id`` is held under, if any.
    One that waited too long is ended here and not returned."""
    waiting = tracer.sessions.early_sessions()
    if not waiting:
        return None
    if _is_gateway():
        waiting = [owner for owner in waiting if owner == session_id]
    for owner in waiting:
        if _stale(tracer, owner):
            close_early_turn(tracer, owner)
            continue
        return owner
    return None


def take_early_turn(tracer, session_id: str) -> bool:
    """Make the early turn waiting for ``session_id`` its open turn."""
    owner = early_turn_of(tracer, session_id)
    if owner is None:
        return False
    if owner != session_id:
        if not tracer.spans.migrate_session(owner, session_id):
            close_early_turn(tracer, owner)
            return False
        held = tracer.sessions.pop(owner)
        if held is not None:
            tracer.sessions.get_or_create(session_id).take_early(held)
    tracer.sessions.clear_early(owner)
    return True
