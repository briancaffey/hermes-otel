"""Active-span registry + parent-span stack for the hermes-otel plugin.

Hermes fires ``pre_*`` and ``post_*`` hooks independently; between the
two we need to keep a handle on the currently-open span so the ``post_*``
hook can end it. :class:`SpanTracker` is that registry, plus the parent
stack that lets tool spans nest correctly under whichever LLM / API
call is currently in flight.

Two parent stacks run in parallel:

* ``_session_parent_stacks`` — a plain ``dict`` keyed by ``session_id``.
  Primary source of parent context. hermes-agent dispatches hooks across
  threads / async tasks; a :class:`~contextvars.ContextVar` alone cannot
  carry the session span from ``on_session_start`` into subsequent hooks
  when those hooks fire on different workers. The session-keyed stack is
  shared state guarded by one re-entrant lock: every mutation here is a
  multi-step read-modify-write (``setdefault(...).append``, pop-then-drop
  when empty), which the GIL does *not* make atomic.

* ``_PARENT_STACK`` ContextVar — fallback for hooks that fire without
  a ``session_id`` (e.g. synthetic test calls) and for keeping nesting
  correct inside a single task when multiple sessions share a worker
  thread. Isolated per-task / per-thread so concurrent sessions do
  not cross-contaminate.

:meth:`SpanTracker.get_current_parent` prefers the session-keyed stack
and falls back to the ContextVar.

Span keys are namespaced strings: ``session:<session_id>`` (the session
scope span, :func:`session_scope_key`), ``turn:<session_id>`` (the turn,
:func:`turn_key`), ``logical:<session_id>`` (the open model step,
:func:`logical_key`), ``api:<task_id>``, ``aux:<request_id>``,
``<tool_name>:<tool_call_id>`` (the task id on a Hermes without tool-call
ids), ``approval:<session_id>:<tool_call_id>``, ``skill:<session_id>:<name>``,
``human_input:<request_id>`` and ``subagent:<child_session_id>``. The same
keys index the pending-start table (:meth:`SpanTracker.mark_started`), the
one place the plugin remembers *when* a pre-hook fired so its post-hook can
measure the run or the wait.
"""

from __future__ import annotations

import contextvars
import threading
import time
from collections import OrderedDict
from typing import Any, Dict, List, Optional, Tuple

# Imported at module load on purpose: SpanTracker.end_span() needs Status /
# StatusCode, and the plugin is unusable without the OTel API anyway, so
# failing fast here beats a NameError on the first closed span.
try:
    from opentelemetry.trace import (
        NonRecordingSpan,
        SpanContext,
        Status,
        StatusCode,
        TraceFlags,
    )

    _OTEL_AVAILABLE = True
except ImportError:  # pragma: no cover — the plugin is unusable without OTel
    _OTEL_AVAILABLE = False
    Status = None  # type: ignore[assignment]
    StatusCode = None  # type: ignore[assignment]
    NonRecordingSpan = SpanContext = TraceFlags = None  # type: ignore[assignment]


def _context_of(span: Any) -> Any:
    """``span``'s valid SpanContext, or None."""
    try:
        ctx = span.get_span_context() if span is not None else None
    except Exception:
        return None
    return ctx if ctx is not None and getattr(ctx, "is_valid", False) else None


def _placeholder(ctx: Any) -> Any:
    """A non-recording span carrying ``ctx`` (for log correlation), or None."""
    if ctx is None or NonRecordingSpan is None:
        return None
    return NonRecordingSpan(ctx)


# Per-context parent span stack. Using ContextVar (not threading.local)
# ensures isolation across both threads AND asyncio coroutines: each
# async task and each thread gets its own independent stack because
# contextvars copy-on-write at task / thread boundaries.
#
# Default is None (not []) to avoid sharing a single list across contexts.
_PARENT_STACK: contextvars.ContextVar[Optional[list]] = contextvars.ContextVar(
    "hermes_otel_parent_stack", default=None
)


def turn_key(session_id: Any) -> str:
    """The key of a session's open ``hermes.turn`` span."""
    return f"turn:{session_id}"


def session_scope_key(session_id: Any) -> str:
    """The key of a session's ``invoke_agent hermes.session`` span (a top-level
    session; a delegated child's lives under ``subagent:<child id>``)."""
    return f"session:{session_id}"


#: Keys whose span, once ended, is a session's latest context for log correlation.
_CORRELATED_PREFIXES = ("turn:", "session:", "subagent:")


def logical_key(session_id: Any) -> str:
    """The key of a session's open ``hermes.logical_llm_call`` (one at a time)."""
    return f"logical:{session_id}"


SWEEP_REASONS = ("turn_end", "session_end", "turn_failed", "ttl", "shutdown")


def sweep_attributes(reason: str) -> dict:
    """The marker set on a span the plugin ended on the operation's behalf (#477).

    ``reason`` is one of :data:`SWEEP_REASONS`: ``turn_end`` (open at
    ``on_session_end``), ``session_end`` (open at finalize / reset),
    ``turn_failed`` (the turn's API attempts all failed and the next turn
    closed it), ``ttl`` (the orphan sweep) or ``shutdown``.
    """
    return {"hermes.span.ended_by": "sweep", "hermes.span.sweep_reason": reason}


def superseded_attributes() -> dict:
    """The marker set on a span that was still open when its key was started
    again (#701): a provider attempt Hermes retried without firing
    ``post_api_request`` or ``api_request_error`` for it."""
    return {"hermes.span.ended_by": "superseded"}


class SpanTracker:
    """Active-span registry + parent-span stack. See module docstring.

    Every method that touches the shared dicts takes ``self._lock`` (a
    re-entrant lock, so ``end_all`` can call ``end_span``). The ContextVar
    stack is per-context and needs no lock.
    """

    def __init__(self):
        self._lock = threading.RLock()
        # See the module docstring for the key namespaces.
        self._active_spans: Dict[str, Any] = {}
        # session_id -> [parent, ...]. Lives in plain memory so every
        # thread / task that handles a hook for this session sees the
        # same stack. See module docstring for rationale.
        self._session_parent_stacks: Dict[str, list] = {}
        # session_id -> {skill_name: span_key}. Skills are *overlapping*
        # execution windows opened when a skill is loaded and closed at the
        # turn boundary — they are tracked here (NOT on the parent stack) so
        # several can be active at once without disturbing tool/LLM nesting.
        self._session_skill_spans: Dict[str, Dict[str, str]] = {}
        # span key -> perf_counter start, for every hook pair that measures a
        # run or a wait (tool calls, approvals, human-input requests). Flat
        # (not per-session): the keys namespace themselves.
        self._started_at: Dict[str, float] = {}
        # Raw terminal output size per tool key, recorded by the
        # transform_terminal_output observer and read back in post_tool_call.
        self._tool_output_chars: Dict[str, int] = {}
        # Tool calls Hermes started with no ``tool_call_id``, by
        # (tool name, task id): each one's span key and a mark of its
        # arguments, so ``post_tool_call`` ends the span its call opened (#759).
        self.pending_tool_calls: Dict[Tuple[str, str], List[Tuple[str, str]]] = {}
        # Sub-agent delegation registry: delegated child's session_id -> record
        # about the delegation span opened in the parent on ``subagent_start``
        # (``{"span", "context", "role", "parent_session_id"}``), so the child's
        # own root span can rejoin the parent trace on ``on_session_start``.
        # Process-local: in-process delegation parents the child root directly
        # under the delegation span (one connected trace); cross-process
        # delegation degrades to attribute-only correlation. Bounded (oldest
        # out) like the per-session tables in SessionState: a child whose
        # session never starts would otherwise pin its record for ever.
        self._subagent_registry: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
        # When each open delegation last showed life, child_session_id ->
        # perf_counter: its start, then every span the child session starts or
        # ends (``touch_session``). Separate from the registry, which the
        # child's own session end may drop: the delegation span itself lives
        # until subagent_stop (#392).
        self._delegation_active_at: Dict[str, float] = {}
        # Turn registry for the orphan sweep (#405): session_id -> perf_counter
        # start time, and session_id -> the active span keys opened under it
        # (api:/tool: keys do not embed the session id), so a timed-out turn's
        # sub-spans can be finalized before its root.
        self._turn_started_at: Dict[str, float] = {}
        # session_id -> perf_counter of the turn's last hook activity (a span
        # started or ended for the session, ``touch_session``). The sweep's
        # TTL is measured from here, not from the turn's start: a long turn
        # that is still working is not an orphan.
        self._turn_active_at: Dict[str, float] = {}
        # Sessions whose root the TTL sweep closed: session_id -> (model,
        # platform), so a span that arrives for the turn afterwards can reopen
        # a root instead of becoming a one-span trace. Dropped when the
        # session opens its next root. Bounded like ``_session_keys``.
        self._swept_turns: "OrderedDict[str, tuple]" = OrderedDict()
        self._session_keys: "OrderedDict[str, set]" = OrderedDict()
        # session_id -> (perf_counter, epoch ns) of the last span that ended
        # under the session's open turn; dropped with the turn's keys.
        self._last_span_end: Dict[str, tuple] = {}
        # Log correlation (#736). session_id -> SpanContext of the session's
        # latest ended turn or session span (what a record logged after the
        # turn, at finalize, carries), and session_id -> the ids reserved for
        # the session's next session span (what a record logged before the
        # session's first span carries; ``start_session_scope`` uses them).
        # ``id_generator`` is the pipeline's ReservableIdGenerator, set by the
        # tracer; ``reservations`` is off when a launcher parents the session
        # span elsewhere (TRACEPARENT), whose trace id cannot be known early.
        # ``trace_scope: session`` (#735): session_id -> perf_counter when the
        # session's last turn ended, for every session span left open between
        # turns. The idle sweep ends the span once this is older than
        # ``session_idle_timeout_ms``; a new turn takes the entry out.
        self._scope_idle_since: Dict[str, float] = {}
        self._last_context: "OrderedDict[str, Any]" = OrderedDict()
        self._reserved: "OrderedDict[str, Any]" = OrderedDict()
        self.id_generator: Any = None
        self.reservations = True

    # Per-session tables keyed by a session id Hermes may never close: the
    # same cap SessionState uses for its own.
    _MAX_SESSIONS = 4096

    def _remember(self, table: "OrderedDict[str, Any]", key: str, value: Any) -> None:
        table[key] = value
        table.move_to_end(key)
        while len(table) > self._MAX_SESSIONS:
            table.popitem(last=False)

    def _parent_stack(self) -> list:
        """Return this context's parent span stack, creating it if needed."""
        stack = _PARENT_STACK.get()
        if stack is None:
            stack = []
            _PARENT_STACK.set(stack)
        return stack

    # ── Active spans ─────────────────────────────────────────────────────

    def start_span(self, key: str, span) -> None:
        """Store an active span by key."""
        with self._lock:
            self._active_spans[key] = span

    def get_span(self, key: str):
        """Get an active span by key."""
        with self._lock:
            return self._active_spans.get(key)

    def has_span(self, key: str) -> bool:
        """True when a span is tracked under ``key``."""
        with self._lock:
            return key in self._active_spans

    def discard(self, key: str):
        """Forget a tracked span without ending it; returns it (or None).

        For callers that close a span by other means than ``span.end()``.
        """
        with self._lock:
            return self._active_spans.pop(key, None)

    def active_count(self) -> int:
        with self._lock:
            return len(self._active_spans)

    # ── Parent stacks ────────────────────────────────────────────────────

    def push_parent(self, span, session_id: Optional[str] = None) -> None:
        """Mark ``span`` as the current parent.

        When ``session_id`` is provided the span is also pushed onto the
        session-keyed stack so hooks on a different thread / task for
        the same session still see it.
        """
        self._parent_stack().append(span)
        if session_id:
            with self._lock:
                self._session_parent_stacks.setdefault(session_id, []).append(span)

    def pop_parent(self, session_id: Optional[str] = None) -> None:
        """Remove the current parent span.

        Pops both the ContextVar stack (best-effort — may be empty if
        the pop lands on a different thread than the push) and the
        session-keyed stack when a ``session_id`` is given.
        """
        stack = self._parent_stack()
        if stack:
            stack.pop()
        if session_id:
            with self._lock:
                s = self._session_parent_stacks.get(session_id)
                if s:
                    s.pop()
                    if not s:
                        self._session_parent_stacks.pop(session_id, None)

    def remove_parent(self, span) -> None:
        """Take ``span`` off the parent stacks wherever it sits (by identity).

        For a span that is ended out of order: ``pop_parent`` only removes the
        top entry, so a span left lower in a stack would keep parenting every
        later span of the session after it is gone (#701).
        """
        stack = _PARENT_STACK.get()
        if stack:
            stack[:] = [sp for sp in stack if sp is not span]
        with self._lock:
            for sid, session_stack in list(self._session_parent_stacks.items()):
                if any(sp is span for sp in session_stack):
                    session_stack[:] = [sp for sp in session_stack if sp is not span]
                    if not session_stack:
                        self._session_parent_stacks.pop(sid, None)

    def get_session_root(self, session_id: Optional[str] = None):
        """Return the session's *root* span (bottom of the stack), or None.

        Skill spans nest under this turn-level root rather than whatever tool /
        LLM span happens to be in flight, so a skill reads as active for the
        whole turn.
        """
        if session_id:
            with self._lock:
                s = self._session_parent_stacks.get(session_id)
                if s:
                    return s[0]
        return None

    def get_current_parent(self, session_id: Optional[str] = None):
        """Return the current parent span, or None.

        Prefers the session-keyed stack (survives thread boundaries).
        Falls back to the ContextVar stack for callers that don't know
        the ``session_id``.
        """
        if session_id:
            with self._lock:
                s = self._session_parent_stacks.get(session_id)
                if s:
                    return s[-1]
        stack = self._parent_stack()
        return stack[-1] if stack else None

    def single_active_session(self):
        """``(session_id, root_span)`` when exactly one session has a turn in
        flight, else ``None``.

        Log lines are written on the agent's threads, where the plugin's spans
        are not on the OpenTelemetry context, so ``trace.get_current_span()``
        sees nothing. With one active session (the CLI, or a quiet gateway)
        the line can be attributed to that session's root span without
        guessing; with several it stays unattributed rather than wrong.
        """
        with self._lock:
            live = [(sid, st[0]) for sid, st in self._session_parent_stacks.items() if st]
        return live[0] if len(live) == 1 else None

    # ── Log correlation (#736) ───────────────────────────────────────────

    def correlation_span(self, session_id: Optional[str]) -> Any:
        """The span a log record or event of ``session_id`` should carry ids of.

        The innermost open span of the session (its stack, else its open
        session span, which in ``trace_scope: session`` outlives the turns);
        else the session's latest ended turn (a record written after the turn,
        or at finalize); else, for a delegated child, its delegation span; else,
        for a session that has not opened a span in this process yet, a
        placeholder carrying the ids reserved for its next session span, so a line Hermes logs before the first hook still lands
        in the trace that follows. ``None`` when none applies.
        """
        if not session_id:
            return None
        sid = str(session_id)
        with self._lock:
            stack = self._session_parent_stacks.get(sid)
            if stack:
                return stack[-1]
            scope = self._active_spans.get(session_scope_key(sid))
            if scope is not None:
                return scope
            ctx = self._last_context.get(sid)
            record = self._subagent_registry.get(sid) if ctx is None else None
        if record is not None:
            # A delegated child before its first span: its session span will
            # open under the delegation, so the delegation's ids are the
            # truthful ones (the reserved ids would not be used).
            span = record.get("span")
            if _context_of(span) is not None:
                return span
            return _placeholder(record.get("context"))
        if ctx is None:
            ctx = self.reserve_session_context(sid)
        return _placeholder(ctx)

    def remember_context(self, session_id: str, span: Any) -> None:
        """Keep ``span``'s context as the session's latest ended span."""
        ctx = _context_of(span)
        if ctx is None or not session_id:
            return
        with self._lock:
            self._remember(self._last_context, str(session_id), ctx)

    def reserve_session_context(self, session_id: str) -> Any:
        """The context reserved for ``session_id``'s next session span, made on
        first use; ``None`` when reservations are off or the pipeline has no
        reservable id generator."""
        gen = self.id_generator
        if gen is None or not self.reservations or SpanContext is None:
            return None
        with self._lock:
            ctx = self._reserved.get(session_id)
            if ctx is None:
                trace_id, span_id = gen.reserve()
                ctx = SpanContext(
                    trace_id, span_id, is_remote=False, trace_flags=TraceFlags(TraceFlags.SAMPLED)
                )
                self._remember(self._reserved, session_id, ctx)
            return ctx

    def pop_reserved(self, session_id: str) -> Any:
        """The ids reserved for ``session_id`` (and forget them), or None."""
        with self._lock:
            return self._reserved.pop(str(session_id), None)

    def drop_session(self, session_id: str) -> None:
        """Forget every per-session record for ``session_id``.

        Used by the orphan sweep: the session's parent stack, open skill
        spans and delegation record are dropped so later hooks rebuild state
        from scratch. The calling context's ContextVar stack is only pruned
        of *that session's* spans (matched by identity); whatever the caller's
        own session pushed there stays, because the sweep usually runs from a
        different, live session's hook.
        """
        with self._lock:
            dropped = self._session_parent_stacks.pop(session_id, None) or []
            self._session_skill_spans.pop(session_id, None)
            self._subagent_registry.pop(session_id, None)
        if dropped:
            stack = _PARENT_STACK.get()
            if stack:
                stack[:] = [sp for sp in stack if not any(sp is d for d in dropped)]

    def migrate_session(self, old_id: str, new_id: str) -> bool:
        """Re-key this process's in-flight state from a retired session id to
        its successor (a compaction that rotated the session mid-turn).

        Hermes commits such a compaction between the turn's last LLM call and
        the successor's first hook and fires ``post_compaction`` naming both
        ids. Without the move, the turn's root span and TTL record stay under
        the retired id: the sweep finalizes the root as ``timed_out`` and the
        successor's spans have no root to nest under (orphan api/tool spans).
        The parent stack moves intact, so nesting survives and the same root
        span — not a new one — closes the turn.

        The turn's start and last activity move as they are: the rotation
        itself is not activity. Span keys that embed the session id follow it: the turn
        (``turn:{old}``), its session scope (``session:{old}``), an open model
        step (``logical:{old}``), open
        skill spans (``skill:{old}:…``) and a pending approval
        (``approval:{old}:…``) are renamed everywhere a key is stored (the
        active spans, their start times, the skill→key mapping and the
        turn's active-key set), so the successor's ``end_span`` lookups,
        which build keys from the id they were fired with, still find them,
        and the orphan sweep, which walks the active-key set, still ends
        them. Tool and api spans are keyed by tool call / task id, not
        session, and keep their keys.

        The successor must have no in-flight state of its own (the core
        rotates into a fresh id); when it does, nothing is moved and the
        legacy behavior stands (fail open). Returns True when anything was
        under the old id.
        """
        if not old_id or not new_id or old_id == new_id:
            return False

        def rekeyed(key: str) -> str:
            for family in ("turn", "session", "logical"):
                if key == f"{family}:{old_id}":
                    return f"{family}:{new_id}"
            for family in ("skill", "approval"):
                prefix = f"{family}:{old_id}:"
                if key.startswith(prefix):
                    return f"{family}:{new_id}:{key[len(prefix):]}"
            return key

        with self._lock:
            if (
                self._session_parent_stacks.get(new_id)
                or self._turn_started_at.get(new_id)
                or self._active_spans.get(turn_key(new_id)) is not None
            ):
                return False
            moved = False
            for table in (self._active_spans, self._started_at):
                for key in [k for k in table if rekeyed(k) != k]:
                    table[rekeyed(key)] = table.pop(key)
                    moved = True
            # Per-session tables: the value moves as it is.
            for per_session in (
                self._session_parent_stacks,
                self._turn_started_at,
                self._turn_active_at,
                self._last_span_end,
                # The rotated session itself is a delegated child: the
                # parent's rejoin record follows it so subagent_stop still
                # finds it.
                self._subagent_registry,
                self._delegation_active_at,
                self._scope_idle_since,
            ):
                value = per_session.pop(old_id, None)
                if value is not None:
                    per_session[new_id] = value
                    moved = True
            keys = self._session_keys.pop(old_id, None)
            if keys is not None:
                self._session_keys[new_id] = {rekeyed(k) for k in keys}
                moved = True
            skills = self._session_skill_spans.pop(old_id, None)
            if skills:
                self._session_skill_spans[new_id] = {
                    skill: rekeyed(key) for skill, key in skills.items()
                }
                moved = True
            return moved

    # ── Skill spans ──────────────────────────────────────────────────────

    def has_skill_span(self, session_id: str, skill: str) -> bool:
        """True when a skill span for ``skill`` is already open this session."""
        with self._lock:
            return skill in self._session_skill_spans.get(session_id, {})

    def register_skill_span(self, session_id: str, skill: str, key: str) -> None:
        """Track an open skill span so it can be closed at the turn boundary."""
        with self._lock:
            self._session_skill_spans.setdefault(session_id, {})[skill] = key

    def pop_skill_spans(self, session_id: str) -> Dict[str, str]:
        """Return and clear all open skill spans for a session (skill -> key)."""
        with self._lock:
            return self._session_skill_spans.pop(session_id, {})

    # ── Pending starts ───────────────────────────────────────────────────

    def mark_started(self, key: str, started_at: Optional[float] = None) -> None:
        """Remember when the operation tracked under ``key`` began.

        ``started_at`` is a ``time.perf_counter()`` value; it defaults to now.
        """
        with self._lock:
            self._started_at[key] = started_at if started_at is not None else time.perf_counter()

    def has_started(self, key: str) -> bool:
        """True while a start is pending under ``key``."""
        with self._lock:
            return key in self._started_at

    def pop_started(self, key: str) -> Optional[float]:
        """Forget and return the ``perf_counter`` start recorded under ``key``, or None."""
        with self._lock:
            return self._started_at.pop(key, None)

    def pop_elapsed(self, key: str) -> Optional[float]:
        """Seconds since :meth:`mark_started` was called for ``key``, forgetting
        the start; None when no start is pending (the pre-hook never fired)."""
        started = self.pop_started(key)
        return time.perf_counter() - started if started is not None else None

    def record_tool_output_chars(self, key: str, chars: int) -> None:
        with self._lock:
            self._tool_output_chars[key] = chars

    def pop_tool_output_chars(self, key: str) -> Optional[int]:
        with self._lock:
            return self._tool_output_chars.pop(key, None)

    # ── Sub-agent delegation ─────────────────────────────────────────────

    def register_subagent(
        self, child_session_id: str, record: Dict[str, Any], started_at: Optional[float] = None
    ) -> None:
        """Remember the delegation span opened for ``child_session_id``."""
        with self._lock:
            self._remember(self._subagent_registry, str(child_session_id), record)
            self._delegation_active_at[str(child_session_id)] = (
                started_at if started_at is not None else time.perf_counter()
            )

    def end_delegation(self, child_session_id: Optional[str]) -> None:
        """Forget a delegation's start time (its span has ended)."""
        if not child_session_id:
            return
        with self._lock:
            self._delegation_active_at.pop(str(child_session_id), None)

    def expired_delegations(self, ttl_seconds: float) -> list:
        """Child session ids whose delegation has shown no life (its start,
        then any span of the child session) for more than ``ttl_seconds``."""
        with self._lock:
            now = time.perf_counter()
            return [
                cid
                for cid, active in self._delegation_active_at.items()
                if now - active > ttl_seconds
            ]

    def get_subagent(self, child_session_id: Optional[str]) -> Optional[Dict[str, Any]]:
        """The delegation record for a child session, or None."""
        if not child_session_id:
            return None
        with self._lock:
            return self._subagent_registry.get(str(child_session_id))

    def pop_subagent(self, child_session_id: Optional[str]) -> Optional[Dict[str, Any]]:
        """Remove and return the delegation record, or None."""
        if not child_session_id:
            return None
        with self._lock:
            return self._subagent_registry.pop(str(child_session_id), None)

    # ── Turn registry (orphan sweep) ─────────────────────────────────────

    def register_turn(self, session_id: str, started_at: Optional[float] = None) -> None:
        """Record the start time of a session's turn for TTL tracking.

        The start is also the turn's first activity. ``started_at`` is a
        ``time.perf_counter()``-style monotonic value (seconds, arbitrary
        epoch). Defaults to ``now``; tests pass a back-dated value to
        simulate a turn that has been silent since, without monkeypatching
        ``time``.
        """
        if not session_id:
            return
        with self._lock:
            started = started_at if started_at is not None else time.perf_counter()
            self._turn_started_at[session_id] = started
            self._turn_active_at[session_id] = started

    def unregister_turn(self, session_id: str) -> None:
        """Forget a session's turn start (normal end)."""
        with self._lock:
            self._turn_started_at.pop(session_id, None)
            self._turn_active_at.pop(session_id, None)

    # A delegation chain deeper than this is not followed when a child's
    # activity is credited to the sessions waiting on it.
    _MAX_DELEGATION_DEPTH = 16

    def touch_session(self, session_id: Optional[str]) -> None:
        """Note hook activity for ``session_id``: a span started or ended.

        Refreshes the session's open turn and, when the session is a delegated
        child, its delegation and the turn of each session waiting on it: a
        parent fires no hook of its own while ``delegate_task`` runs the
        child. Sessions with no open turn are left alone.
        """
        if not session_id:
            return
        with self._lock:
            now = time.perf_counter()
            sid = str(session_id)
            for _ in range(self._MAX_DELEGATION_DEPTH):
                if sid in self._turn_started_at:
                    self._turn_active_at[sid] = now
                if sid in self._delegation_active_at:
                    self._delegation_active_at[sid] = now
                record = self._subagent_registry.get(sid) or {}
                parent = str(record.get("parent_session_id") or "")
                if not parent or parent == sid:
                    return
                sid = parent

    def mark_swept(self, session_id: str, model: str, platform: str) -> None:
        """Remember that the TTL sweep closed this session's root."""
        with self._lock:
            self._remember(self._swept_turns, session_id, (model, platform))

    def pop_swept(self, session_id: Optional[str]) -> Optional[tuple]:
        """Forget and return ``(model, platform)`` of a session whose root the
        TTL sweep closed, or None when it was not swept."""
        if not session_id:
            return None
        with self._lock:
            return self._swept_turns.pop(session_id, None)

    def turn_started_at(self, session_id: Optional[str]) -> Optional[float]:
        """When the session's current turn started, or None."""
        if not session_id:
            return None
        with self._lock:
            return self._turn_started_at.get(session_id)

    def expired_turns(self, ttl_seconds: float) -> list:
        """Sessions whose open turn has had no hook activity (its start, then
        any span started or ended for the session) for ``ttl_seconds``."""
        with self._lock:
            if not self._turn_started_at:
                return []
            now = time.perf_counter()
            return [
                sid
                for sid, started in self._turn_started_at.items()
                if now - self._turn_active_at.get(sid, started) > ttl_seconds
            ]

    def turn_idle_seconds(self, session_id: str) -> Optional[float]:
        """Seconds since the session's open turn last did anything; None without one."""
        with self._lock:
            started = self._turn_started_at.get(session_id)
            if started is None:
                return None
            return time.perf_counter() - self._turn_active_at.get(session_id, started)

    # ── Session spans kept open between turns (trace_scope: session, #735) ──

    def mark_scope_idle(self, session_id: str, since: Optional[float] = None) -> None:
        """The session's turn ended and its session span stays open."""
        with self._lock:
            self._scope_idle_since[session_id] = since if since is not None else time.perf_counter()

    def scope_busy(self, session_id: str) -> None:
        """A turn opened under the session's open span."""
        with self._lock:
            self._scope_idle_since.pop(session_id, None)

    def idle_scopes(self, timeout_seconds: float) -> list:
        """Sessions whose open session span has had no turn for ``timeout_seconds``."""
        with self._lock:
            if not self._scope_idle_since:
                return []
            now = time.perf_counter()
            return [
                sid
                for sid, since in self._scope_idle_since.items()
                if now - since > timeout_seconds and sid not in self._turn_started_at
            ]

    def link_key(self, session_id: str, key: str) -> None:
        """Remember that ``key`` was opened under ``session_id``."""
        with self._lock:
            keys = self._session_keys.get(session_id)
            if keys is None:
                keys = set()
                self._remember(self._session_keys, session_id, keys)
            keys.add(key)

    def unlink_key(self, key: str) -> None:
        """Forget ``key`` in every session's active-key set."""
        with self._lock:
            for sid, keys in list(self._session_keys.items()):
                if key in keys:
                    keys.discard(key)
                    self._last_span_end[sid] = (time.perf_counter(), time.time_ns())
                    self.touch_session(sid)
                if not keys:
                    self._session_keys.pop(sid, None)

    def idle_since(self, session_id: str) -> Optional[tuple]:
        """``(perf_counter, epoch ns)`` of the last span that ended under the
        session's open turn, when nothing but the session span, the turn and its skill windows is
        still open; ``None`` while a request or tool is in flight, or when no
        span of the turn has ended yet."""
        with self._lock:
            open_keys = self._session_keys.get(session_id) or ()
            if any(not k.startswith(("turn:", "session:", "skill:")) for k in open_keys):
                return None
            return self._last_span_end.get(session_id)

    def pop_session_keys(self, session_id: str) -> set:
        """Return and forget the active keys opened under ``session_id``."""
        with self._lock:
            self._turn_started_at.pop(session_id, None)
            self._turn_active_at.pop(session_id, None)
            self._last_span_end.pop(session_id, None)
            return self._session_keys.pop(session_id, set())

    def clear_turns(self) -> None:
        with self._lock:
            self._turn_started_at.clear()
            self._turn_active_at.clear()
            self._swept_turns.clear()
            self._session_keys.clear()
            self._last_span_end.clear()

    # ── Ending spans ─────────────────────────────────────────────────────

    def end_span(
        self,
        key: str,
        attributes: Optional[dict] = None,
        status: Optional[str] = None,
        error_message: Optional[str] = None,
        end_time: Optional[int] = None,
    ) -> None:
        """End and remove a tracked span.

        Args:
            key: The tracking key for the span.
            attributes: Final attributes to set before ending.
            status: ``"ok"`` or ``"error"``. ``None`` skips status-setting.
            error_message: Description attached when ``status == "error"``.
            end_time: Epoch nanoseconds to end the span at; ``None`` ends it now.
        """
        with self._lock:
            span = self._active_spans.pop(key, None)
            ctx = _context_of(span) if span and key.startswith(_CORRELATED_PREFIXES) else None
            if ctx is not None:
                self._remember(self._last_context, key.split(":", 1)[1], ctx)
        if not span:
            return

        if attributes:
            for k, v in attributes.items():
                span.set_attribute(k, v)

        if status == "error":
            span.set_status(Status(status_code=StatusCode.ERROR, description=error_message or ""))
        elif status == "ok":
            # Set an explicit empty description so backends don't render "None".
            span.set_status(Status(status_code=StatusCode.OK, description=""))

        if end_time is None:
            span.end()
        else:
            span.end(end_time=end_time)

    def end_all(self, attributes: Optional[dict] = None) -> None:
        """End every tracked span and drop all shared state (cleanup).

        Clears the session-keyed stacks, skill spans, pending starts and the
        delegation registry, plus *this* context's ContextVar stack. Other
        contexts' ContextVar stacks are unreachable from here and are left
        as they are. ``attributes`` are set on every span ended here (the
        shutdown sweep marker, #477).
        """
        with self._lock:
            keys = list(self._active_spans.keys())
        for key in keys:
            self.end_span(key, attributes=attributes)
        with self._lock:
            self._active_spans.clear()
            self._session_parent_stacks.clear()
            self._session_skill_spans.clear()
            self._started_at.clear()
            self._tool_output_chars.clear()
            self.pending_tool_calls.clear()
            self._subagent_registry.clear()
            self._delegation_active_at.clear()
            self._scope_idle_since.clear()
        stack = _PARENT_STACK.get()
        if stack is not None:
            stack.clear()
