"""Pure trace arithmetic over stored span dicts: the trace-list row the local
store, the dashboard API and the query CLI all build (``summarize_trace``),
its root, totals and delegation roll-ups.

No SQLite here (#518): everything works on the span dicts the store returns,
so the query CLI can summarise a backend's spans the same way.
"""

from __future__ import annotations

import json
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from . import semconv as _sc
from . import span_names as SN
from .coerce import optional_number

# The vocabulary lives in ``semconv`` (#404); these names stay for the readers.
_SESSION_KEYS = _sc.SESSION_KEYS
_MODEL_KEYS = _sc.MODEL_KEYS
_TOKEN_KEYS = _sc.TOTAL_TOKEN_KEYS
_COST_KEYS = _sc.COST_KEYS
# A delegation span's roll-up of the child's whole subtree (#390); the parent's
# root keeps only the parent's own calls.
_SUB_TOKENS = "hermes.subagent.usage.total_tokens"
_SUB_CALLS = "hermes.subagent.api_call_count"
_SUB_COST = "hermes.subagent.cost.usage"

_first = _sc.first


def _session_of(attrs: Dict[str, Any]) -> Optional[str]:
    v = _first(attrs, _SESSION_KEYS)
    return str(v) if v is not None else None


def span_kind(name: str, attrs: Optional[Dict[str, Any]] = None) -> str:
    """The registry's classification (``semconv.span_kind``; ``kindOf`` in ``lib.ts``)."""
    return _sc.span_kind(name, attrs)


def root_of(spans: Sequence[Dict[str, Any]]) -> Tuple[Optional[Dict[str, Any]], bool]:
    """The trace's root span and whether the trace is still **partial**.

    The root is the span with no parent at all (the session span since 2.0). A span whose parent is merely absent from the store is
    *not* promoted to root: the root ends last by construction, so while a
    turn is in flight every stored span is a child. Such a trace is reported
    as partial with its earliest span standing in, so a running turn is never
    summarised as "a tool call named terminal" with a child's token count
    (#291).
    """
    spans = list(spans)
    if not spans:
        return None, True
    root = next((s for s in spans if not s.get("parent_span_id")), None)
    if root is not None:
        return root, False
    ids = {s.get("span_id") for s in spans}
    # Every parent is present except the one(s) above the stored set: the
    # earliest orphan is the best stand-in for the list row.
    orphans = [s for s in spans if s.get("parent_span_id") not in ids]
    pool = orphans or spans
    return min(pool, key=lambda s: int(s.get("start_time_unix_nano") or 0)), True


def card_of(
    spans: Sequence[Dict[str, Any]], root: Optional[Dict[str, Any]]
) -> Optional[Dict[str, Any]]:
    """The span a trace's row is read from: the root, or, when the root is the
    ``invoke_agent hermes.session`` scope (2.0, #728), its ``hermes.turn``.

    The turn carries the turn's figures (number, totals, input and output);
    the session span repeats only the usage roll-up.
    """
    if root is None or root.get("name") != SN.SESSION:
        return root
    rid = root.get("span_id")
    turns = [s for s in spans if s.get("parent_span_id") == rid and s.get("name") == SN.TURN]
    if not turns:
        return root
    return min(turns, key=lambda s: int(s.get("start_time_unix_nano") or 0))


def is_model_call(span: Dict[str, Any]) -> bool:
    """A provider request span: ``chat <model>``, or a span another
    instrumentation names its own way that reads as one (Relay's OpenInference
    ``openai.chat_completions``, #742)."""
    return span_kind(str(span.get("name") or ""), span.get("attributes")) == "api"


def _is_auxiliary(span: Dict[str, Any]) -> bool:
    # Auxiliary attempts (#389) are reported on the turn as
    # hermes.turn.auxiliary.*, never inside the turn's totals.
    return (span.get("attributes") or {}).get(_sc.QUERY_SOURCE_KEY) == _sc.QUERY_SOURCE_AUXILIARY


def _start(span: Dict[str, Any]) -> int:
    return int(span.get("start_time_unix_nano") or 0)


def sum_model_calls(spans: Iterable[Dict[str, Any]], keys: Sequence[str]) -> Optional[float]:
    """``keys`` summed over the main-loop model calls (auxiliary ones left out);
    None when no call reports them."""
    total, seen = 0.0, False
    for s in spans:
        if not is_model_call(s) or _is_auxiliary(s):
            continue
        v = optional_number(_first(s.get("attributes") or {}, keys))
        if v is not None:
            total += v
            seen = True
    return total if seen else None


def _rollup(attrs: Dict[str, Any], keys: Sequence[str]) -> Optional[float]:
    """A roll-up the span carries, or None. Zero is no roll-up: NeMo Relay
    writes ``gen_ai.usage.* = 0`` on its session span and sums nothing."""
    v = optional_number(_first(attrs, keys))
    return v if v else None


def trace_totals(spans: Iterable[Dict[str, Any]]) -> Dict[str, Optional[float]]:
    """Tokens and cost for ONE trace, counted once (#178).

    The root (the session span: the turn's sums with the default trace scope,
    the session's with ``trace_scope: session``) and its turn carry the
    totals, and every model call carries its own, so summing all spans counted
    each call two or three times. Use the root's figure, else the turn's; when
    neither has one (NeMo Relay puts none there, #742; a trace still in
    flight) sum the model calls. Mirrors ``traceTotals`` in
    ``dashboard-ui/src/core/lib.ts``.
    """
    spans = list(spans)
    root, partial = root_of(spans)
    holders = [] if partial else [r for r in (root, card_of(spans, root)) if r is not None]

    def pick(keys: Sequence[str]) -> Optional[float]:
        for h in holders:
            v = _rollup(h.get("attributes") or {}, keys)
            if v is not None:
                return v
        summed = sum_model_calls(spans, keys)
        if summed is not None:
            return summed
        # A real zero (a turn that made no call) stays zero.
        for h in holders:
            v = optional_number(_first(h.get("attributes") or {}, keys))
            if v is not None:
                return v
        return None

    # A root with a cost status but no amount (unknown, included or partial
    # pricing) has no total; never fall back to a subtotal (#252).
    no_cost_total = any(
        "hermes.cost.status" in (h.get("attributes") or {})
        and optional_number(_first(h.get("attributes") or {}, _COST_KEYS)) is None
        for h in holders
    )
    return {"tokens": pick(_TOKEN_KEYS), "cost": None if no_cost_total else pick(_COST_KEYS)}


# ── what a model call says the turn was asked and answered (#742) ─────────


def _maybe_json(value: Any) -> Any:
    if isinstance(value, str) and value.strip()[:1] in ("[", "{"):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


def _message_text(message: Any) -> Optional[str]:
    """The text of one message in the OpenAI (``content``), GenAI (``parts``)
    or OpenInference (``message.content``) shape."""
    if not isinstance(message, dict):
        return None
    if isinstance(message.get("message"), dict):
        message = message["message"]
    content = message.get("content")
    if isinstance(content, str) and content.strip():
        return content
    texts: List[str] = []
    for part in message.get("parts") or (content if isinstance(content, list) else []):
        if isinstance(part, str):
            texts.append(part)
        elif isinstance(part, dict) and part.get("type", "text") == "text":
            t = part.get("content") if part.get("content") is not None else part.get("text")
            if isinstance(t, str):
                texts.append(t)
    text = " ".join(t for t in texts if t.strip())
    return text or None


def _role(message: Any) -> str:
    if isinstance(message, dict) and isinstance(message.get("message"), dict):
        message = message["message"]
    return str((message or {}).get("role") or "") if isinstance(message, dict) else ""


def _messages(attrs: Dict[str, Any], keys: Sequence[str]) -> List[Any]:
    for k in keys:
        v = _maybe_json(attrs.get(k))
        if isinstance(v, list) and v:
            return v
    # An OpenInference list flattened by a backend: llm.input_messages.0.message.role ...
    for k in keys:
        prefix = k + "."
        rows: Dict[int, Dict[str, Any]] = {}
        for key, val in attrs.items():
            if not key.startswith(prefix):
                continue
            idx, _, rest = key[len(prefix) :].partition(".")
            if idx.isdigit():
                rows.setdefault(int(idx), {})[rest.replace("message.", "")] = val
        if rows:
            return [rows[i] for i in sorted(rows)]
    return []


_INPUT_MESSAGE_KEYS = ("gen_ai.input.messages", "llm.input_messages", "input.value")
_OUTPUT_MESSAGE_KEYS = ("gen_ai.output.messages", "llm.output_messages")


def call_prompt(attrs: Dict[str, Any]) -> Optional[str]:
    """The latest user message a model call was sent: what the turn was asked."""
    for m in reversed(_messages(attrs, _INPUT_MESSAGE_KEYS)):
        if _role(m) == "user":
            text = _message_text(m)
            if text:
                return text
    return None


def call_answer(attrs: Dict[str, Any]) -> Optional[str]:
    """The text a model call answered with, or None (a tool-call-only answer)."""
    for m in _messages(attrs, _OUTPUT_MESSAGE_KEYS):
        text = _message_text(m)
        if text:
            return text
    out = attrs.get("llm.output.content")
    if isinstance(out, str) and out.strip():
        return out
    out = attrs.get("output.value")
    if isinstance(out, str) and out.strip() and not looks_like_scope_value(out):
        return out
    return None


def looks_like_scope_value(value: Any) -> bool:
    """A JSON object where a prompt or an answer is expected: NeMo Relay's
    scope input / output (``{"cwd": ...}``, ``{"outcome": "success"}``) on its
    session and turn spans. Never a user message or a model's answer."""
    return isinstance(value, dict) or (isinstance(value, str) and value.strip().startswith("{"))


def looks_like_tool_calls(value: Any) -> bool:
    """A list of tool calls where an answer is expected: a turn that ended on a
    tool call records the call list (``[{"id": "call-…", "name": …,
    "arguments": …}]``) as its output. Never text to show as the answer."""
    if isinstance(value, list):
        items = value
    elif isinstance(value, str) and value.lstrip().startswith("["):
        try:
            items = json.loads(value)
        except ValueError:
            # a preview cut mid-list still opens like one
            head = value.lstrip()[:200]
            return head.startswith('[{"id"') or '"arguments"' in head
    else:
        return False
    return (
        isinstance(items, list)
        and bool(items)
        and all(
            isinstance(i, dict) and ("arguments" in i or "function" in i or "name" in i)
            for i in items
        )
    )


def _not_an_answer(value: Any) -> bool:
    return value in (None, "") or looks_like_scope_value(value) or looks_like_tool_calls(value)


def calls_summary(spans: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    """What a trace's model calls say when the root and the turn do not (#742):
    token sums (``total``/``input``/``output``), the model of the first call,
    the prompt of the first call that names one and the answer of the last.
    Auxiliary calls are left out, as from the turn's totals."""
    calls = sorted((s for s in spans if is_model_call(s) and not _is_auxiliary(s)), key=_start)
    model = None
    prompt = None
    answer = None
    for s in calls:
        a = s.get("attributes") or {}
        model = model or _first(a, _MODEL_KEYS)
        prompt = prompt or call_prompt(a)
    for s in reversed(calls):
        answer = call_answer(s.get("attributes") or {})
        if answer:
            break
    return {
        "calls": len(calls),
        "total": sum_model_calls(calls, _TOKEN_KEYS),
        "input": sum_model_calls(calls, _sc.INPUT_TOKEN_KEYS),
        "output": sum_model_calls(calls, _sc.OUTPUT_TOKEN_KEYS),
        "model": str(model) if model else None,
        "prompt": prompt,
        "answer": answer,
    }


def top_level_turns(spans: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """The trace's own turns: ``hermes.turn`` spans whose parent is the root
    (one per trace with the default scope, every turn of the session with
    ``trace_scope: session``), not a sub-agent's; the root itself for a 1.x
    tree whose root is the turn."""
    spans = list(spans)
    root, partial = root_of(spans)
    if root is None:
        return []
    rid = root.get("span_id")
    turns = [s for s in spans if s.get("name") == SN.TURN and s.get("parent_span_id") == rid]
    if turns:
        return turns
    if span_kind(str(root.get("name") or ""), root.get("attributes")) in (SN.AGENT_KIND, "cron"):
        return [root]
    return []


def top_level_subagents(spans: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """The trace's delegation spans that no other delegation in it made (#447).

    A nested orchestrator's grandchildren are already inside its child's
    roll-up, so only the outermost delegations (a sub-agent's session span)
    are summed. A
    delegation is nested when its parent session is another delegation's
    child session.
    """
    subs: List[Dict[str, Any]] = []
    by_child: Dict[str, int] = {}
    for s in spans:
        if span_kind(str(s.get("name") or ""), s.get("attributes")) != "subagent":
            continue
        # A child that ran several turns has one session span per turn; the
        # delegation is one, and its roll-up is on the last (#734).
        child = str((s.get("attributes") or {}).get("hermes.subagent.child_session_id") or "")
        if child and child in by_child:
            if (s.get("attributes") or {}).get(_SUB_TOKENS) is not None:
                subs[by_child[child]] = s
            continue
        if child:
            by_child[child] = len(subs)
        subs.append(s)
    children = {
        str(c)
        for s in subs
        for c in [(s.get("attributes") or {}).get("hermes.subagent.child_session_id")]
        if c
    }
    return [
        s
        for s in subs
        if str((s.get("attributes") or {}).get("hermes.subagent.parent_session_id") or "")
        not in children
    ]


def subagent_totals(spans: Iterable[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """What the turn's top-level delegations cost: count, tokens, API calls, USD.

    ``None`` when the trace delegated nothing. A figure no delegation reported
    is ``None``; the cost is an amount only when every delegation has one (the
    turn root's pricing rule), never a partial sum.
    """
    top = top_level_subagents(spans)
    if not top:
        return None

    def total(key: str) -> Optional[float]:
        vals = [optional_number((s.get("attributes") or {}).get(key)) for s in top]
        known = [v for v in vals if v is not None]
        return sum(known) if known else None

    costs = [optional_number((s.get("attributes") or {}).get(_SUB_COST)) for s in top]
    return {
        "count": len(top),
        "tokens": total(_SUB_TOKENS),
        "calls": total(_SUB_CALLS),
        "cost": (
            sum(c for c in costs if c is not None) if all(c is not None for c in costs) else None
        ),
    }


# A list row shows the start of what the turn was asked and answered; the
# whole text is on the root span, one request away.
_PREVIEW_CHARS = 240


def _preview(value: Any) -> Optional[str]:
    """The first ``_PREVIEW_CHARS`` characters of a recorded value, or None when there is none."""
    if value is None:
        return None
    text = value if isinstance(value, str) else str(value)
    text = text.strip()
    return text[:_PREVIEW_CHARS] if text else None


def summarize_trace(spans: List[Dict[str, Any]]) -> Dict[str, Any]:
    """One trace-list row from its spans (the shape ``LiveTrace`` uses in the UI).

    The row is named after the trace's root (``invoke_agent hermes.session``
    since 2.0) and reads the turn under it for the turn's facts. ``partial``
    is true while the trace has no root span yet (a turn in flight); the row
    then describes its earliest stored span and the totals are the model
    calls' subtotal so far.
    """
    top, partial = root_of(spans)
    assert top is not None  # spans is non-empty by contract
    root = card_of(spans, top) if not partial else top
    start = min(int(s.get("start_time_unix_nano") or 0) for s in spans)
    end = max(int(s.get("end_time_unix_nano") or s.get("start_time_unix_nano") or 0) for s in spans)
    totals = trace_totals(spans)
    rattrs = root.get("attributes") or {}
    tattrs = top.get("attributes") or {}
    # The delegations are reported next to the turn's own figures only when
    # the root carries those figures: without them (a partial trace, a
    # kanban.claim run, NeMo Relay's data) the totals already sum every model
    # call, children's included, so a split would count them twice.
    own = not partial and (
        _rollup(tattrs, _TOKEN_KEYS) is not None or _rollup(rattrs, _TOKEN_KEYS) is not None
    )
    model = None
    for s in spans:
        model = _first(s.get("attributes") or {}, _MODEL_KEYS)
        if model:
            break
    prompt = rattrs.get("input.value")
    answer = rattrs.get("output.value")
    if not partial and (
        prompt in (None, "") or looks_like_scope_value(prompt) or _not_an_answer(answer)
    ):
        calls = calls_summary(spans)
        if prompt in (None, "") or looks_like_scope_value(prompt):
            prompt = calls["prompt"]
        if _not_an_answer(answer):
            answer = None if _not_an_answer(calls["answer"]) else calls["answer"]
    return {
        "traceId": top.get("trace_id"),
        "rootName": top.get("name"),
        "rootKind": span_kind(top.get("name") or "", tattrs),
        "service": tattrs.get("service.name") or rattrs.get("service.name") or "hermes",
        "startNs": start,
        "endNs": end,
        "durationMs": (end - start) / 1e6,
        "spanCount": len(spans),
        "model": model,
        "tokens": totals["tokens"],
        "cost": totals["cost"],
        "error": any(s.get("status") == "ERROR" for s in spans),
        # The root's session first: a turn Hermes rotated mid-way (compaction
        # with in_place false) carries the child session's id, and a backend's
        # trace row reads the root's (#754).
        "session": _session_of(tattrs)
        or _session_of(rattrs)
        or next(
            (
                _session_of(s.get("attributes") or {})
                for s in spans
                if _session_of(s.get("attributes") or {})
            ),
            None,
        ),
        "turn": optional_number(rattrs.get("hermes.turn.number")),
        "platform": rattrs.get("hermes.platform"),
        "partial": partial,
        # A turn Hermes ran on its own (the background memory and skill review).
        "fork": rattrs.get("hermes.turn.fork") in (True, "true", "True"),
        "subagents": subagent_totals(spans) if own else None,
        # Present only when content capture recorded them (on the turn, else
        # in the model calls).
        "input": None if partial else _preview(prompt),
        "output": None if partial else _preview(answer),
        "turns": len(top_level_turns(spans)) if not partial else 0,
    }
