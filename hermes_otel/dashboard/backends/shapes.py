"""The two shapes every adapter answers with, built in one place (#403).

* a **card row** — one entry of ``search()``'s ``traces`` list, the
  Tempo-style ``{traceID, spanCount, rootServiceName, rootTraceName,
  startTimeUnixNano, durationMs, spanSets}`` the trace list renders;
* an **OTLP span** and the **batches** ``get_trace()`` returns, the OTLP
  JSON ``{batches: [{resource, scopeSpans: [{spans}]}]}`` the span tree
  consumes.

Plus the small decoders every adapter needs on the way: an OTLP ``AnyValue``
unwrapped, an attribute list as a dict, a nested attribute object flattened
to dotted keys, a tolerant integer, a span kind in any spelling.

Between the two sits :class:`SpanRow` (#513): the facts an adapter decodes
its native span into. :func:`card_from_trace` turns a trace's rows into its
list row (the root, or the matched span of a kind filter, with the orphan
and predicate re-checks),
:func:`trace_detail` turns them into the batches; an adapter writes only the
decoder.

Thirteen adapters used to carry their own copy of the card-key table and of
the row literal, and they had drifted (``spanCount`` missing here, ``matched``
meaning two things there). The rules are now these:

* ``CARD_ATTRIBUTE_KEYS`` is the one list of attributes a card carries. An
  adapter that reads a backend-specific source (Langfuse's ``metadata``)
  may read fewer; none invents its own spelling.
* ``spanCount`` is the number of spans in the whole trace, present only when
  the backend told the adapter (a count query, a ``numSpans`` field, the
  spans of a fetched trace). It is never the number of matched spans.
* ``matched`` is that same count when known, else ``1`` (the card's one
  span): what the UI shows next to a card's span set.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field, replace
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple, Union

# The attributes a trace-list card carries, in the order the adapters ask a
# backend for them (the TraceQL ``select()``, SigNoz's ``selectColumns``).
CARD_ATTRIBUTE_KEYS = (
    "llm.model_name",
    "llm.provider",
    "llm.api_mode",
    "gen_ai.usage.input_tokens",
    "gen_ai.usage.output_tokens",
    "gen_ai.usage.total_tokens",
    "llm.response.finish_reason",
    "llm.response.tool_calls",
    "tool.name",
    "input.value",
    "output.value",
    "llm.output.content",
    "hermes.session_id",
    "hermes.turn.number",
    # With ``trace_scope: session`` one trace holds every turn of a session;
    # the session span says how many, so a session row counts turns, not traces.
    "hermes.session.turn_count",
)
CARD_ATTRIBUTE_SET = frozenset(CARD_ATTRIBUTE_KEYS)


def card_attrs(attrs: Dict[str, Any], name: str = "", error: bool = False) -> Dict[str, Any]:
    """The card's attribute dict: the known keys of ``attrs``, the span's
    ``name`` and ``status: error`` when the span failed."""
    keep = {k: v for k, v in attrs.items() if k in CARD_ATTRIBUTE_SET}
    keep["name"] = name or ""
    if error:
        keep["status"] = "error"
    return keep


def to_int(value: Any) -> int:
    """A numeric field (``startTime``, ``duration``), 0 when malformed.

    Not :func:`hermes_otel.coerce.to_int`: OTLP JSON carries nanosecond
    timestamps as 19-digit strings, which ``int(text)`` keeps exact and a
    round trip through ``float`` would not (#522).
    """
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        try:
            return int(float(value))
        except (TypeError, ValueError):
            return 0


# ── OTLP JSON decoding ─────────────────────────────────────────────────


def otlp_unwrap(value: Any) -> Any:
    """An OTLP JSON ``AnyValue`` (``{"stringValue": ...}``) → the Python value;
    ``intValue`` arrives as a digit string and comes back as an int, and the
    empty ``{}`` that :func:`otlp_attr` writes for ``None`` comes back as ``None``."""
    if not isinstance(value, dict):
        return value
    if not value:
        return None
    for key in ("stringValue", "boolValue", "doubleValue"):
        if key in value:
            return value[key]
    if "intValue" in value:
        try:
            return int(value["intValue"])
        except (TypeError, ValueError):
            return value["intValue"]
    if "arrayValue" in value:
        return [otlp_unwrap(v) for v in (value["arrayValue"] or {}).get("values") or []]
    if "kvlistValue" in value:
        return {
            kv.get("key"): otlp_unwrap(kv.get("value"))
            for kv in (value["kvlistValue"] or {}).get("values") or []
        }
    return value


def otlp_attrs_to_dict(items: Any) -> Dict[str, Any]:
    """An OTLP attribute list (``[{key, value}]``) → a flat dict."""
    return {
        a["key"]: otlp_unwrap(a.get("value"))
        for a in (items or [])
        if isinstance(a, dict) and a.get("key")
    }


def flatten_dotted(obj: Any, prefix: str = "", keep_empty: bool = False) -> Dict[str, Any]:
    """A nested attribute object (``{"llm": {"model_name": ...}}``) → dotted
    keys (``{"llm.model_name": ...}``). An empty nested object is dropped
    unless ``keep_empty`` (then it is kept as the value ``{}``)."""
    out: Dict[str, Any] = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            key = f"{prefix}.{k}" if prefix else str(k)
            if isinstance(v, dict) and (v or not keep_empty):
                out.update(flatten_dotted(v, key, keep_empty))
            else:
                out[key] = v
    elif prefix:
        out[prefix] = obj
    return out


# ── OTLP JSON encoding (what get_trace answers) ────────────────────────


def otlp_attr(key: str, value: Any) -> Dict[str, Any]:
    """Wrap ``(key, value)`` into an OTLP attribute entry."""
    if value is None:
        return {"key": key, "value": {}}
    if isinstance(value, bool):
        return {"key": key, "value": {"boolValue": value}}
    if isinstance(value, int):
        return {"key": key, "value": {"intValue": str(value)}}
    if isinstance(value, float):
        return {"key": key, "value": {"doubleValue": value}}
    if isinstance(value, str):
        return {"key": key, "value": {"stringValue": value}}
    # dict / list / anything else: stringify as JSON so the UI can still
    # render it. Preserves structure in a predictable form.
    try:
        return {"key": key, "value": {"stringValue": json.dumps(value, default=str)}}
    except Exception:
        return {"key": key, "value": {"stringValue": str(value)}}


def otlp_attrs_from_dict(d: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Render a flat dict as a list of OTLP attribute entries."""
    return [otlp_attr(k, v) for k, v in d.items() if v is not None]


def otlp_status(code: Union[str, int, None], message: str = "") -> Dict[str, Any]:
    """Normalize various status flavours into an OTLP ``Status`` message."""
    if code is None:
        return {}
    if isinstance(code, int):
        return {"code": code, "message": message or ""}
    norm = str(code).lower()
    if norm in ("error", "status_code_error", "err", "2"):
        return {"code": 2, "message": message or "error"}
    if norm in ("ok", "status_code_ok", "success", "1"):
        return {"code": 1, "message": message or ""}
    return {"code": 0, "message": message or ""}


def otlp_span(
    trace_id: Any,
    span_id: Any,
    parent_id: Any,
    name: Any,
    *,
    start_ns: int,
    end_ns: int,
    attrs: Dict[str, Any],
    status: Dict[str, Any],
    kind: int = 1,
    events: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """One span of the detail tree. A zero start or end is spelled ``"0"``;
    ``kind`` is the OTLP transport kind (1, INTERNAL, for every backend whose
    kinds are semantic); ``events`` is only set when there are some."""
    span: Dict[str, Any] = {
        "traceId": trace_id,
        "spanId": span_id,
        "parentSpanId": parent_id or None,
        "name": name or "",
        "kind": kind,
        "startTimeUnixNano": str(start_ns) if start_ns else "0",
        "endTimeUnixNano": str(end_ns) if end_ns else "0",
        "attributes": otlp_attrs_from_dict(attrs),
        "status": status,
    }
    if events:
        span["events"] = events
    return span


def otlp_event(name: Any, time_ns: Any, attrs: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "name": str(name or ""),
        "timeUnixNano": str(time_ns or 0),
        "attributes": otlp_attrs_from_dict(attrs),
    }


def otlp_batch(resource_attrs: Dict[str, Any], spans: List[Dict[str, Any]]) -> Dict[str, Any]:
    return {
        "resource": {"attributes": otlp_attrs_from_dict(resource_attrs)},
        "scopeSpans": [{"spans": spans}],
    }


def otlp_batches(by_service: Dict[str, List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    """One batch per service, ``service.name`` as its only resource attribute
    (none when the service is unknown), in insertion order."""
    return [
        otlp_batch({"service.name": service} if service else {}, spans)
        for service, spans in by_service.items()
    ]


def attach_root(
    spans_otlp: List[Dict[str, Any]],
    trace_id: str,
    *,
    extra_root_attrs: Union[Dict[str, Any], Callable[[], Dict[str, Any]]],
    synthetic_name: str,
    start_ns: int,
    end_ns: int,
    reason: str,
    synthetic_attrs: Optional[Dict[str, Any]] = None,
) -> None:
    """Give a detail tree exactly one root, in place (#516).

    A root is a span whose parent is missing or not in the tree. Exactly one:
    it is re-parented to None and gains the ``extra_root_attrs`` it lacks (a
    callable is consulted only then, because the lookup may cost a request).
    Several or none: a ``synthetic-<trace_id[:16]>`` span named
    ``synthetic_name``, spanning ``start_ns``..``end_ns``, is inserted first,
    carrying ``synthetic_attrs`` (default: ``extra_root_attrs`` when that is
    a dict) plus the ``synthetic`` marker and its ``reason`` so the UI can
    label it and nobody mistakes it for a span the agent emitted (#159); every
    orphan is re-parented to it.
    """
    span_ids = {sp["spanId"] for sp in spans_otlp}
    roots = [
        sp for sp in spans_otlp if not sp.get("parentSpanId") or sp["parentSpanId"] not in span_ids
    ]
    if len(roots) == 1:
        root = roots[0]
        root["parentSpanId"] = None
        extra = extra_root_attrs() if callable(extra_root_attrs) else extra_root_attrs
        have = {a["key"] for a in root["attributes"]}
        root["attributes"].extend(
            otlp_attrs_from_dict({k: v for k, v in extra.items() if k not in have})
        )
        return
    if synthetic_attrs is None:
        synthetic_attrs = extra_root_attrs if isinstance(extra_root_attrs, dict) else {}
    synthetic_id = f"synthetic-{trace_id[:16]}"
    spans_otlp.insert(
        0,
        otlp_span(
            trace_id,
            synthetic_id,
            None,
            synthetic_name,
            start_ns=start_ns,
            end_ns=end_ns,
            attrs={**synthetic_attrs, "synthetic": True, "synthetic.reason": reason},
            status=otlp_status("ok"),
        ),
    )
    for sp in spans_otlp[1:]:
        if not sp.get("parentSpanId") or sp["parentSpanId"] not in span_ids:
            sp["parentSpanId"] = synthetic_id


def span_count_of(batches: Sequence[Dict[str, Any]]) -> int:
    """The spans in an OTLP ``batches`` list."""
    return sum(
        len((scope or {}).get("spans") or [])
        for b in batches or []
        if isinstance(b, dict)
        for scope in b.get("scopeSpans") or []
    )


# ── the trace-list card ────────────────────────────────────────────────


def card_span_set(
    span_id: Any, name: Any, attrs: Dict[str, Any], span_count: Optional[int] = None
) -> Dict[str, Any]:
    """The row's one span set: the card span and ``matched`` (see the module
    docstring: the trace's span count when known, else 1)."""
    return {
        "spans": [
            {"spanID": span_id, "name": name or "", "attributes": otlp_attrs_from_dict(attrs)}
        ],
        "matched": int(span_count) if span_count else 1,
    }


def card_row(
    trace_id: Any,
    *,
    span_id: Any,
    name: Any,
    attrs: Dict[str, Any],
    start_ns: int,
    duration_ms: int,
    service: Any = "",
    span_count: Optional[int] = None,
) -> Dict[str, Any]:
    """One trace-list row from its card span.

    ``attrs`` is the card's attribute dict (see :func:`card_attrs`: the known
    keys plus ``name`` and ``status``); ``span_count`` the whole trace's span
    count when the backend told it, else ``None`` (the key is then absent and
    ``matched`` is 1).
    """
    row: Dict[str, Any] = {"traceID": trace_id}
    if span_count is not None:
        row["spanCount"] = int(span_count)
    row.update(
        {
            "rootServiceName": str(service or ""),
            "rootTraceName": name or "",
            "startTimeUnixNano": str(start_ns) if start_ns else "0",
            "durationMs": int(duration_ms),
            "spanSets": [card_span_set(span_id, name, attrs, span_count)],
        }
    )
    return row


# ── one typed span: what every adapter decodes its native span into ─────

_SPAN_KINDS = {"internal": 1, "server": 2, "client": 3, "producer": 4, "consumer": 5}


def otlp_kind(value: Any) -> int:
    """A span kind in any backend's spelling → the OTLP ``SpanKind`` number:
    ``2``, ``"2"``, ``"SERVER"``, ``"Server"``, ``"server"`` and
    ``"SPAN_KIND_SERVER"`` are all 2. Unknown or missing is 1 (INTERNAL)."""
    if isinstance(value, int) and not isinstance(value, bool):
        return value or 1
    text = str(value or "").strip().lower()
    if text.isdigit():
        return int(text) or 1
    if text.startswith("span_kind_"):
        text = text[len("span_kind_") :]
    return _SPAN_KINDS.get(text, 1)


_INT_RE = re.compile(r"^-?\d+$")
_FLOAT_RE = re.compile(r"^-?\d+\.\d+(e[+-]?\d+)?$", re.IGNORECASE)
# Keys whose digit-only values are identifiers, never numbers.
_ID_KEY_SUFFIXES = (".id", "_id", "id")


def coerce_tag(key: str, value: Any) -> Any:
    """Undo a backend's stringification of a tag where it is safe (Zipkin,
    VictoriaTraces, ClickStack, Gigapipe): ``"7589"`` → 7589, ``"1442.3"`` →
    1442.3, ``"true"`` → True. A digit-only value on an id-like key
    (``session_id``, ``service.instance.id``) stays a string."""
    if not isinstance(value, str):
        return value
    if value == "true":
        return True
    if value == "false":
        return False
    if key.endswith(_ID_KEY_SUFFIXES):
        return value
    if _INT_RE.match(value):
        try:
            return int(value)
        except ValueError:
            return value
    if _FLOAT_RE.match(value):
        try:
            return float(value)
        except ValueError:
            return value
    return value


def dedupe_spans(data: Any) -> Any:
    """Drop repeated spans (same span id) from an OTLP-JSON trace.

    Two entries that both end in one Tempo (a ``tempo`` entry next to an
    ``lgtm`` gateway that forwards to the same Tempo) store every span twice
    until compaction merges them, and the waterfall would show each span
    doubled. The first copy wins.
    """
    if not isinstance(data, dict):
        return data
    seen: set = set()
    for batch in data.get("batches") or []:
        for scope in batch.get("scopeSpans") or []:
            kept = []
            for sp in scope.get("spans") or []:
                sid = sp.get("spanId")
                if sid and sid in seen:
                    continue
                if sid:
                    seen.add(sid)
                kept.append(sp)
            scope["spans"] = kept
    return data


@dataclass(frozen=True)
class SpanRow:
    """The facts a card or a detail span is built from, whatever the backend
    called them (#513). An adapter's ``_row(sp)`` decodes its native span
    into one; :func:`card_from_trace` and :func:`trace_detail` do the rest.

    ``status`` is the OTLP status (see :func:`otlp_status`) and ``error``
    reads it: one spelling of "this span failed". ``kind`` is the OTLP
    transport kind (see :func:`otlp_kind`; 1 for a backend whose kinds are
    semantic). ``resource`` is the batch the detail puts the span in; ``None``
    means ``{"service.name": service}`` (nothing when the service is unknown).
    """

    trace_id: Any
    span_id: Any
    parent_id: Any
    name: str
    start_ns: int
    end_ns: int
    attrs: Dict[str, Any]
    service: str = ""
    kind: int = 1
    status: Dict[str, Any] = field(default_factory=dict)
    events: Optional[List[Dict[str, Any]]] = None
    resource: Optional[Dict[str, Any]] = None

    @property
    def error(self) -> bool:
        return self.status.get("code") == 2

    @property
    def duration_ns(self) -> int:
        return max(0, self.end_ns - self.start_ns)

    def card(self, span_count: Optional[int] = None) -> Dict[str, Any]:
        """This span as its trace's list row (see :func:`card_row`)."""
        return card_row(
            self.trace_id,
            span_id=self.span_id,
            name=self.name,
            attrs=card_attrs(self.attrs, self.name, self.error),
            start_ns=self.start_ns,
            duration_ms=self.duration_ns // 1_000_000,
            service=self.service,
            span_count=span_count,
        )


def card_from_trace(
    f: Any,
    rows: Sequence[SpanRow],
    *,
    equals: Optional[Dict[str, Any]] = None,
    check_all: bool = False,
    server_roots: bool = False,
) -> Optional[Dict[str, Any]]:
    """One trace's list row, built from the span the filter ``f`` (a
    ``StructuredFilter``) picks among ``rows``, the trace's spans; ``None``
    when the trace has no card under the filter.

    Roots-only: the card is the root (the first row whose parent is absent or
    not among the rows). The backend may have matched ANY span of the trace
    (Jaeger's ``tags=``, Zipkin's ``annotationQuery``, #295), so the root
    must itself satisfy the predicates, and an orphan (its real root outside
    the window) is no root. ``server_roots`` says the backend answered
    roots-only itself (Tempo's ``nestedSetParent < 0`` with every predicate
    on the root): the root is the card as the detail shows it, orphan or not,
    nothing re-checked.

    Widened (a kind or tool filter matches non-root spans): the matched span
    is the first by start satisfying the predicates; none, no card. With a
    name prefix (a kind) the card is that span. Without one (a tool filter,
    the kind "other") the card is the trace's ROOT, since a list row stands
    for the whole trace, and the matched span is its span set: the reason the
    row matched (#558).

    ``equals`` replaces ``f.attr_equals`` (an adapter that folded its raw
    tags into one dict). ``check_all`` is for a backend that applied no
    predicate (Aspire's API has no filters) or matched a span its answer does
    not name (Gigapipe's span set): status and free text are checked here
    too, on the root (roots-only) or on every span by start (widened).
    """
    from .base import root_of, span_matches  # base imports this module's emitters

    if not rows:
        return None
    root = root_of(rows, lambda r: r.span_id, lambda r: r.parent_id)  # type: ignore[arg-type]

    def ok(r: SpanRow) -> bool:
        text = f"{r.attrs.get('input.value', '')}\n{r.attrs.get('output.value', '')}"
        return span_matches(
            f,
            name=r.name,
            attrs=r.attrs,
            duration_ns=r.duration_ns,
            error=r.error if check_all else None,
            text=text if check_all else None,
            equals=equals,
        )

    if f.roots_only:
        if server_roots:
            card = root
        elif root.parent_id:
            return None
        else:
            card = root if ok(root) or ok(_root_as_turn(root, rows)) else None
        if card is None:
            return None
        row = card.card(len(rows))
        return describe_from_rows(row, rows)
    matched = next((r for r in sorted(rows, key=lambda r: r.start_ns) if ok(r)), None)
    if matched is None:
        return None
    if f.name_prefix:
        return matched.card(len(rows))
    return as_root_row(matched.card(len(rows)), root)


def _root_as_turn(root: SpanRow, rows: Sequence[SpanRow]) -> SpanRow:
    """The 2.0 session root with the attributes of its turn that it lacks
    (the model above all), so a roots-only re-check of ``model=`` passes
    where the list row shows that model (``describe_turn``). Any other root
    is returned as is."""
    if root.name not in SESSION_SPANS:
        return root
    turn = next((r for r in rows if r.name == TURN_SPAN and r.parent_id == root.span_id), None)
    if turn is None:
        return root
    return replace(root, attrs={**turn.attrs, **root.attrs})


def as_root_row(row: Dict[str, Any], root: SpanRow) -> Dict[str, Any]:
    """A card row built from a matched span, carded as its trace's ``root``
    (#558): the root's name, start, duration and service (the row's own when
    the root names none); the span set, the span count and everything else
    the row's own, the reason it matched."""
    out = dict(row)
    out.update(
        {
            "rootTraceName": root.name or "",
            "startTimeUnixNano": str(root.start_ns) if root.start_ns else "0",
            "durationMs": root.duration_ns // 1_000_000,
            "rootServiceName": str(root.service or row.get("rootServiceName") or ""),
        }
    )
    return out


# ── the 2.0 root describes its turn (#728) ─────────────────────────────

#: The 2.0 root (every trace's top span) and the span under it a card should
#: describe: the session span carries ids and the usage roll-up, the turn the
#: prompt, the model and the answer.
SESSION_SPAN = "invoke_agent hermes.session"
TURN_SPAN = "hermes.turn"
#: The session span under both of NeMo Relay's names (GenAI, OpenInference).
SESSION_SPANS = (SESSION_SPAN, "hermes.session")


def describe_turn(card: Dict[str, Any], turn_attrs: Dict[str, Any]) -> Dict[str, Any]:
    """A card of a session span with the card attributes its turn has and it
    lacks (prompt, model, answer, tool calls): the list row then reads as the
    turn, as the 1.x root did. Cards of any other span are left alone; the
    root's own values (ids, the usage roll-up, the status) are kept."""
    name = card.get("rootTraceName")
    if name not in SESSION_SPANS:
        return card
    for span_set in card.get("spanSets") or []:
        for span in span_set.get("spans") or []:
            if span.get("name") != name:
                continue
            have = otlp_attrs_to_dict(span.get("attributes"))
            extra = {
                k: v
                for k, v in turn_attrs.items()
                if k in CARD_ATTRIBUTE_SET and have.get(k) in (None, "")
            }
            if extra:
                span["attributes"] = otlp_attrs_from_dict({**have, **extra})
    return card


def describe_turns(page: Dict[str, Any], turns: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    """:func:`describe_turn` over a page; ``turns`` maps trace id to the
    attributes of the trace's first ``hermes.turn`` span."""
    for t in page.get("traces") or []:
        attrs = turns.get(str(t.get("traceID") or ""))
        if attrs:
            describe_turn(t, attrs)
    return page


def first_turn_attrs(rows: Sequence["SpanRow"]) -> Optional[Dict[str, Any]]:
    """The attributes of the earliest ``hermes.turn`` among a trace's rows."""
    turns = [r for r in rows if r.name == TURN_SPAN]
    if not turns:
        return None
    return min(turns, key=lambda r: r.start_ns).attrs


# ── the card reads the model calls when the root has no roll-up (#742) ─

#: Set on a card whose totals were summed from the trace's model calls, so a
#: reader can tell a derived figure from one the root carried.
CARD_USAGE_SOURCE = "hermes.card.usage_source"
_CARD_TOKEN_KEYS = (
    ("gen_ai.usage.total_tokens", "total"),
    ("gen_ai.usage.input_tokens", "input"),
    ("gen_ai.usage.output_tokens", "output"),
)


def _live_dict(r: SpanRow) -> Dict[str, Any]:
    return {
        "name": r.name,
        "start_time_unix_nano": r.start_ns,
        "attributes": r.attrs,
        "span_id": r.span_id,
        "parent_span_id": r.parent_id,
    }


def card_needs_calls(card: Dict[str, Any]) -> bool:
    """True when a card has no positive token total, no model or no prompt:
    what NeMo Relay's root looks like (#742), and a hermes-otel card whose
    turn holds no prompt (content capture off, or the prompt only in the
    model calls' messages). A card with all three needs nothing more, so its
    adapter makes no extra query for it."""
    from hermes_otel import semconv as sc
    from hermes_otel.coerce import optional_number
    from hermes_otel.local_summary import looks_like_scope_value

    attrs: Dict[str, Any] = {}
    for span_set in card.get("spanSets") or []:
        for span in span_set.get("spans") or []:
            attrs.update(otlp_attrs_to_dict(span.get("attributes")))
    if not optional_number(sc.first(attrs, sc.TOTAL_TOKEN_KEYS)):
        return True
    if sc.first(attrs, sc.MODEL_KEYS) is None:
        return True
    prompt = attrs.get("input.value")
    return prompt in (None, "") or looks_like_scope_value(prompt)


def fill_from_calls(card: Dict[str, Any], rows: Sequence[SpanRow]) -> Dict[str, Any]:
    """A card whose root lacks a figure, completed from the trace's model
    calls among ``rows`` (``local_summary.calls_summary``): the token sums when
    the root has no positive total (marked :data:`CARD_USAGE_SOURCE`), the
    model, and the prompt and answer where the root has none or Relay's scope
    JSON. Values the root carries are kept. Cards of a widened search (the
    span set is a matched child) are left alone."""
    from hermes_otel import semconv as sc
    from hermes_otel.coerce import optional_number
    from hermes_otel.local_summary import calls_summary, looks_like_scope_value

    calls = calls_summary(_live_dict(r) for r in rows)
    if not calls["calls"]:
        return card
    root_name = card.get("rootTraceName")
    for span_set in card.get("spanSets") or []:
        for span in span_set.get("spans") or []:
            if span.get("name") != root_name:
                continue
            have = otlp_attrs_to_dict(span.get("attributes"))
            extra: Dict[str, Any] = {}
            if not optional_number(sc.first(have, sc.TOTAL_TOKEN_KEYS)) and calls["total"]:
                for key, part in _CARD_TOKEN_KEYS:
                    if calls[part] is not None:
                        extra[key] = int(calls[part])
                extra[CARD_USAGE_SOURCE] = "model_calls"
            if sc.first(have, sc.MODEL_KEYS) is None and calls["model"]:
                extra["llm.model_name"] = calls["model"]
            for key, value in (("input.value", calls["prompt"]), ("output.value", calls["answer"])):
                if value and (have.get(key) in (None, "") or looks_like_scope_value(have.get(key))):
                    extra[key] = value
            if extra:
                span["attributes"] = otlp_attrs_from_dict({**have, **extra})
    return card


def describe_from_rows(card: Dict[str, Any], rows: Sequence[SpanRow]) -> Dict[str, Any]:
    """A root card described by its trace's ``rows`` (all of them, or the
    turns and model calls an adapter fetched): the turn's attributes
    (:func:`describe_turn`), then what only the model calls hold
    (:func:`fill_from_calls`)."""
    turn = first_turn_attrs(rows)
    if turn:
        describe_turn(card, turn)
    return fill_from_calls(card, rows)


def recard_roots(page: Dict[str, Any], roots: Dict[str, SpanRow]) -> Dict[str, Any]:
    """A widened page of a span-level search (each row a matched span)
    re-carded as the traces' roots, for a filter without a kind (see
    :func:`card_from_trace` and :func:`as_root_row`, #558). ``roots`` is by
    trace id; a trace without a known root keeps its matched card. The page
    was cut and its cursor taken on the matched spans, which is what the
    next query bounds, so only the rows change; they are re-sorted newest
    root first."""
    rows = []
    for t in page.get("traces") or []:
        root = roots.get(str(t.get("traceID") or ""))
        rows.append(t if root is None else as_root_row(t, root))
    rows.sort(key=lambda t: int(t.get("startTimeUnixNano") or 0), reverse=True)
    page["traces"] = rows
    return page


def trace_detail(rows: Sequence[SpanRow], *, truncated: bool = False) -> Dict[str, Any]:
    """What ``get_trace()`` answers: the rows as OTLP batches, one per
    resource in first-seen order (see :attr:`SpanRow.resource`),
    ``span_count`` their number and ``truncated`` as the caller says."""
    groups: Dict[str, Tuple[Dict[str, Any], List[Dict[str, Any]]]] = {}
    for r in rows:
        if r.resource is not None:
            resource = r.resource
        else:
            resource = {"service.name": r.service} if r.service else {}
        key = json.dumps(resource, sort_keys=True, default=str)
        groups.setdefault(key, (resource, []))[1].append(
            otlp_span(
                r.trace_id,
                r.span_id,
                r.parent_id,
                r.name,
                start_ns=r.start_ns,
                end_ns=r.end_ns,
                attrs=r.attrs,
                status=r.status,
                kind=r.kind,
                events=r.events,
            )
        )
    return {
        "batches": [otlp_batch(resource, spans) for resource, spans in groups.values()],
        "span_count": len(rows),
        "truncated": truncated,
    }
