"""One provider attempt, shared by every hook that records one (#405).

The main loop's ``pre/post_api_request``, the auxiliary ``pre/post_auxiliary_call``
and ``api_request_error`` all describe the same thing: a ``chat <model>`` span
with the request's shape, the response's usage, cost and timing, and a fallback
span when the end arrives without a start. Each used to carry its own copy of
that; the copies live here once. Everything here is attribute and metric
*building*: the hooks keep the span lifecycle (start, push, pop, end), the
session roll-ups and the events, which differ per hook.
"""

from __future__ import annotations

import contextlib
import json
from typing import Any, Dict, Mapping, Optional, Tuple

from ..genai_messages import (
    genai_messages_json,
    output_message_json,
    system_instructions_json,
)
from ..helpers import serialize_full
from ..images import RequestImages
from ..semconv import QUERY_SOURCE_MAIN, QUERY_SOURCE_SUBAGENT
from ._common import as_dict
from .attributes import (
    _gen_ai_attributes,
    _gen_ai_request_param_attributes,
    _model_attributes,
    _session_context_attributes,
    _session_identity_attributes,
)
from .usage import (
    _estimate_cost,
    _record_genai_token_usage,
    _record_prompt_cache_metrics,
    _record_usage_metrics,
    genai_metric_dims,
    normalize_usage,
    usage_attributes,
)


def query_source_for(is_subagent: Any) -> str:
    """``main`` or ``subagent`` for a main-loop API call."""
    return QUERY_SOURCE_SUBAGENT if is_subagent else QUERY_SOURCE_MAIN


class HookPayload:
    """The ``**kwargs`` of an api hook with every alternate spelling read in one place.

    Hermes has sent the request messages as ``request_messages`` and as
    ``messages`` (and inside ``request["body"]``), the response id as
    ``response_id`` and as ``id``, the assistant's reply as the raw
    ``assistant_message`` object and inside ``response``; the hooks no longer
    spell those fallbacks themselves.
    """

    def __init__(self, kwargs: Mapping[str, Any]) -> None:
        self.kwargs = kwargs

    def get(self, key: str, default: Any = None) -> Any:
        return self.kwargs.get(key, default)

    @property
    def body(self) -> Dict[str, Any]:
        """``request["body"]``: Hermes's sanitised view of the request (strings capped)."""
        request = self.kwargs.get("request")
        if isinstance(request, dict) and isinstance(request.get("body"), dict):
            return request["body"]
        return {}

    @property
    def messages(self) -> Any:
        """The exact list sent to the provider: ``request_messages`` (unsanitised)
        first, then ``messages``, then the sanitised ``request["body"]["messages"]``."""
        messages = self.kwargs.get("request_messages") or self.kwargs.get("messages")
        if not messages:
            messages = self.body.get("messages")
        return messages

    @property
    def response_id(self) -> Any:
        """The provider's response id: a ``response_id`` / ``id`` kwarg, else
        ``response["id"]``. Hermes 1.0 sends none of the three; read here so a
        Hermes that adds one is recorded without a plugin change."""
        return (
            self.kwargs.get("response_id")
            or self.kwargs.get("id")
            or as_dict(self.kwargs.get("response")).get("id")
        )

    @property
    def max_tokens(self) -> Optional[int]:
        """The output-token cap of the request: the ``max_tokens`` kwarg (Hermes
        passes the agent's configured cap, ``None`` when it set none), else the
        cap the request body carries (``max_tokens``, ``max_completion_tokens``
        or ``max_output_tokens``: the provider adapter's own default)."""
        body = self.body
        for value in (
            self.kwargs.get("max_tokens"),
            body.get("max_tokens"),
            body.get("max_completion_tokens"),
            body.get("max_output_tokens"),
        ):
            if isinstance(value, bool) or value is None:
                continue
            try:
                number = int(value)
            except (TypeError, ValueError):
                continue
            if number > 0:
                return number
        return None

    def tool_definitions(self, mode: str) -> Optional[str]:
        """``gen_ai.tool.definitions`` for the tools the request offered, as JSON.

        Read from ``request["body"]["tools"]`` (Hermes's sanitised copy of the
        request: strings capped, an oversized payload replaced by a preview,
        in which case there is nothing to read and the attribute is left off).
        ``names`` gives ``{"type", "name"}`` per tool, the shape NeMo Relay
        sends; ``full`` adds ``description`` and ``parameters`` as Hermes
        reported them. Accepts the Chat Completions shape (``{"type":
        "function", "function": {...}}``), the Responses shape (``name`` at the
        top) and Anthropic's (``input_schema``).
        """
        tools = self.body.get("tools")
        if mode == "off" or not isinstance(tools, list):
            return None
        out = []
        for tool in tools:
            if not isinstance(tool, dict) or "_truncated_items" in tool:
                continue
            fn = tool.get("function") if isinstance(tool.get("function"), dict) else tool
            name = fn.get("name")
            if not name:
                continue
            entry: Dict[str, Any] = {"type": str(tool.get("type") or "function"), "name": name}
            if mode == "full":
                if fn.get("description"):
                    entry["description"] = fn["description"]
                params = fn.get("parameters", fn.get("input_schema"))
                if params is not None:
                    entry["parameters"] = params
            out.append(entry)
        return serialize_full(out)

    @property
    def assistant_message(self) -> Tuple[Any, Any]:
        """``(content, tool_calls)`` of the reply, from whichever spelling Hermes
        used: the raw ``assistant_message`` object (``post_api_request``), else
        the sanitised ``response["assistant_message"]`` dict (both hooks)."""
        message = self.kwargs.get("assistant_message")
        if message is None:
            message = as_dict(self.kwargs.get("response")).get("assistant_message")
        if message is None:
            return None, None
        return _field(message, "content"), _field(message, "tool_calls")

    def system_prompt(self) -> Optional[str]:
        """The system prompt sent apart from the message list: an explicit
        kwarg, else the Responses API ``instructions`` (or ``system``) field.
        A system message inside the list is not this: it already travels in
        ``gen_ai.input.messages``."""
        explicit = self.kwargs.get("system_prompt")
        if explicit:
            return str(explicit)
        body = self.body
        instructions = body.get("instructions") or body.get("system")
        return str(instructions) if instructions else None


def _has_system_message(messages: Any) -> bool:
    """Whether the message list carries a system (or developer) message."""
    return isinstance(messages, list) and any(
        _field(m, "role") in ("system", "developer") for m in messages if m is not None
    )


def _field(message: Any, name: str) -> Any:
    """A field of a message Hermes sent as a dict or as an SDK object."""
    return message.get(name) if isinstance(message, dict) else getattr(message, name, None)


# ── the request side ───────────────────────────────────────────────────


def request_attributes(
    tracer,
    payload: HookPayload,
    *,
    session_id: Optional[str],
    model: Any,
    provider: Any,
    message_count: Any,
    approx_input_tokens: Any,
    max_tokens: Any,
) -> Dict[str, Any]:
    """The attributes every ``chat <model>`` span starts with: the request's
    size, the session and model identity in both conventions, the GenAI
    request parameters, the session context, and (in full capture) the
    complete prompt. Hook-specific keys (``llm.api_mode``, the query source,
    the auxiliary task) are added by the caller."""
    attributes: Dict[str, Any] = {
        "llm.request.message_count": message_count,
        "llm.request.approx_input_tokens": approx_input_tokens,
    }
    attributes.update(_session_identity_attributes(session_id))
    attributes.update(_model_attributes(model, provider))
    attributes.update(_gen_ai_attributes(session_id, "chat"))
    attributes.update(_gen_ai_request_param_attributes(payload.kwargs))
    attributes.update(_session_context_attributes(tracer, session_id, payload.kwargs))
    max_tokens = max_tokens or payload.max_tokens
    if max_tokens:
        attributes["llm.request.max_tokens"] = max_tokens
        attributes["gen_ai.request.max_tokens"] = max_tokens
    attributes.update(full_prompt_attributes(tracer, payload))
    attributes.update(tool_definition_attributes(tracer, payload))
    return attributes


def image_attributes(
    tracer, session_id: Optional[str], kwargs: Mapping[str, Any]
) -> Dict[str, Any]:
    """``hermes.request.image_count`` when the request carries images, whoever
    asks for it; the ones its turn brought are counted on the turn. Counts only,
    so at every ``content_capture`` setting."""
    images = RequestImages(HookPayload(kwargs).messages)
    if not images.count:
        return {}
    if session_id:
        tracer.sessions.get_or_create(session_id).images.update(images.current)
    return {"hermes.request.image_count": images.count}


def tool_definition_attributes(tracer, payload: HookPayload) -> Dict[str, Any]:
    """``gen_ai.tool.definitions`` (#732): content, so only in full capture, in
    the shape ``tool_definitions`` asks for (``names`` by default)."""
    cfg = tracer.config
    if not cfg.captures_full_prompts():
        return {}
    definitions = payload.tool_definitions(cfg.tool_definitions)
    return {"gen_ai.tool.definitions": definitions} if definitions else {}


def full_prompt_attributes(tracer, payload: HookPayload) -> Dict[str, Any]:
    """The complete prompt in both conventions (#74), only in full capture.

    ``content_conventions`` (#697) keeps one of the two copies instead: the
    two are the same messages in two shapes, so the other is never read by a
    deployment that exports to one kind of backend.

    Prefers the raw ``request_messages`` list: it is the exact list sent to
    the provider and Hermes does not sanitise it. ``request["body"]`` is the
    sanitised view, where every string is capped at 8,000 chars (1,000 once
    the payload exceeds HERMES_PLUGIN_PAYLOAD_MAX_CHARS) and ends in
    ``...[truncated N chars]``, the opposite of full capture.
    """
    cfg = tracer.config
    if not cfg.captures_full_prompts():
        return {}
    attributes: Dict[str, Any] = {}
    messages = payload.messages
    serialized = serialize_full(messages)
    if serialized is not None:
        # One copy per convention: gen_ai.input.messages in the OTel GenAI
        # parts schema, input.value in the provider's own shape (OpenInference).
        if cfg.emits_genai_content():
            attributes["gen_ai.input.messages"] = genai_messages_json(messages) or serialized
        if cfg.emits_openinference_content():
            attributes["input.value"] = serialized
            attributes["input.mime_type"] = "application/json"
        attributes["hermes.content.input_chars"] = len(serialized)
    # gen_ai.system_instructions is for instructions sent apart from the chat
    # history (an explicit system parameter, the Responses API instructions).
    # A system message inside the list is already in gen_ai.input.messages;
    # repeating it makes backends show the prompt twice.
    # It stays in every content_conventions mode: when it is set, input.value
    # does not hold these instructions, so this is their only copy.
    system_prompt = None if _has_system_message(messages) else payload.system_prompt()
    if system_prompt:
        instructions = system_instructions_json(system_prompt)
        if instructions is not None:
            attributes["gen_ai.system_instructions"] = instructions
    return attributes


# ── the response side ──────────────────────────────────────────────────


def apply_usage(
    tracer,
    usage: Dict[str, Any],
    attributes: Dict[str, Any],
    *,
    model: Any,
    provider: Any,
    base_url: Any,
    response_model: Any,
    model_labels: Dict[str, Any],
    cache_labels: Dict[str, Any],
) -> Tuple[Optional[Dict[str, int]], Optional[Dict[str, Any]]]:
    """Token usage and cost for one attempt: the dual-convention usage
    attributes, the ``hermes.token.usage`` / prompt-cache counters and the
    GenAI token histogram, the cost estimate (#252) as attributes and the ``cost_usage``
    metric, and one ``model_usage`` count. Returns ``(totals, cost)``;
    ``(None, None)`` when the attempt reported no usage.

    ``cache_labels`` is the label set for the prompt-cache metrics: the main
    loop sends its query source with them, the auxiliary hook does not.
    """
    if not usage:
        return None, None
    totals = normalize_usage(usage)
    attributes.update(usage_attributes(totals))
    _record_usage_metrics(tracer, totals, model_labels)
    _record_prompt_cache_metrics(tracer, totals, usage.get("available_fields"), cache_labels)
    # OTel GenAI spec token-usage histogram (dual-write; low cardinality).
    _record_genai_token_usage(
        tracer,
        "gen_ai.client.token.usage",
        totals,
        genai_metric_dims(model, provider, response_model),
    )
    # Hermes's own estimate for this call. An unknown price or a
    # subscription-included route carries a status but no amount, so a
    # missing price never reads as $0.
    cost = _estimate_cost(model, provider, base_url, usage)
    if cost is not None:
        attributes["hermes.cost.status"] = cost["status"]
        if cost["source"]:
            attributes["hermes.cost.source"] = cost["source"]
        if cost["usd"] is not None:
            attributes["hermes.cost.usage"] = cost["usd"]
            tracer.record_metric(
                "cost_usage", cost["usd"], {**model_labels, "cost_status": cost["status"]}
            )
            # Claude Code's name for the same figure (#485); dropped unless
            # metric_name_compat switches it on.
            tracer.record_metric("claude_code.cost.usage", cost["usd"], model_labels)
    tracer.record_metric("model_usage", 1, model_labels)
    return totals, cost


def duration_seconds(value: Any) -> Optional[float]:
    """``api_duration`` as a float, or None when absent or unusable."""
    try:
        return float(value) if value else None
    except (TypeError, ValueError):
        return None


def response_attributes(
    *,
    api_duration: Optional[float],
    finish_reason: Any = None,
    assistant_content_chars: Any = None,
    assistant_tool_call_count: Any = None,
) -> Dict[str, Any]:
    """Timing, finish reason and response size in both conventions (the
    failure path has only the timing)."""
    attributes: Dict[str, Any] = {}
    if api_duration:
        attributes["llm.response.duration_ms"] = round(api_duration * 1000, 1)
    if finish_reason:
        attributes["llm.response.finish_reason"] = finish_reason
        attributes["gen_ai.response.finish_reasons"] = [finish_reason]
    if assistant_content_chars:
        attributes["llm.response.output_chars"] = assistant_content_chars
    if assistant_tool_call_count:
        attributes["llm.response.tool_calls"] = assistant_tool_call_count
    return attributes


def full_response_attributes(
    tracer, payload: HookPayload, finish_reason: Any = None
) -> Dict[str, Any]:
    """The complete response in both conventions (#74), only in full capture:
    one assistant message carrying the text and the tool calls it made, with
    the call's finish reason (backends such as Phoenix require it on every
    ``gen_ai.output.messages`` entry)."""
    if not tracer.config.captures_full_responses():
        return {}
    content, tool_calls = payload.assistant_message
    tool_calls_serialized = serialize_full(tool_calls)
    tool_calls_plain: Any = None
    if tool_calls_serialized is not None:
        try:
            tool_calls_plain = json.loads(tool_calls_serialized)
        except Exception:
            tool_calls_plain = None
    output_messages = output_message_json(
        str(content) if content else None, tool_calls_plain, finish_reason
    )
    if output_messages is None and not content and tool_calls_serialized is None:
        return {}
    cfg = tracer.config
    attributes: Dict[str, Any] = {}
    # content_conventions (#697) drops a copy only where the other one holds
    # the same response. output.value is the text, or the tool calls when
    # there is no text: a reply with both has its tool calls in
    # gen_ai.output.messages alone, so that copy stays in openinference mode.
    text_and_tool_calls = bool(content) and bool(tool_calls_plain)
    if output_messages is not None and (cfg.emits_genai_content() or text_and_tool_calls):
        attributes["gen_ai.output.messages"] = output_messages
    if content:
        output_value, mime_type = str(content), "text/plain"
    else:
        output_value, mime_type = tool_calls_serialized, "application/json"
    if cfg.emits_openinference_content() or output_messages is None:
        attributes["output.value"] = output_value
        attributes["output.mime_type"] = mime_type
    attributes["hermes.content.output_chars"] = len(output_value or "")
    return attributes


def first_chunk_seconds(started_at: Any, first_chunk_at: Any) -> Optional[float]:
    """Seconds from the call's start to its first stream chunk (#396).

    Hermes passes both as wall-clock ``time.time()`` values on
    ``post_api_request`` (``first_chunk_at`` only for a streamed response);
    ``started_at`` is taken before any retry, so this includes retries.
    None when either is missing or the difference is negative.
    """
    try:
        if started_at is None or first_chunk_at is None:
            return None
        s, f = float(started_at), float(first_chunk_at)
    except (TypeError, ValueError):
        return None
    if f < s:
        return None
    return f - s


def record_first_chunk(
    tracer,
    attributes: Dict[str, Any],
    payload: Any,
    labels: Dict[str, Any],
    genai_dims: Optional[Dict[str, Any]] = None,
) -> None:
    """Time to first chunk on the span, in milliseconds (``hermes.api.ttfc_ms``)
    and in seconds (``gen_ai.response.time_to_first_chunk``, the GenAI name
    NeMo Relay sends, #732), and the time-to-first-chunk histograms:
    ``hermes.api.time_to_first_chunk`` with ``labels`` and, given
    ``genai_dims``, ``gen_ai.client.operation.time_to_first_chunk``."""
    seconds = first_chunk_seconds(payload.get("started_at"), payload.get("first_chunk_at"))
    if seconds is None:
        return
    attributes["hermes.api.ttfc_ms"] = round(seconds * 1000, 1)
    attributes["gen_ai.response.time_to_first_chunk"] = round(seconds, 6)
    tracer.record_metric("api_time_to_first_chunk", seconds, labels)
    if genai_dims is not None:
        # The GenAI histogram NeMo Relay exports, with its label keys (#737).
        tracer.record_metric("gen_ai.client.operation.time_to_first_chunk", seconds, genai_dims)


def record_operation_duration(
    tracer, api_duration: Optional[float], dims: Dict[str, Any], error_type: Optional[str] = None
) -> None:
    """The OTel GenAI operation-duration histogram, in SECONDS (the spec
    unit), tagged with ``error.type`` on the failure path so success and
    error durations are queryable from one histogram."""
    if not api_duration:
        return
    if error_type is not None:
        dims = dict(dims)
        dims["error.type"] = error_type
    tracer.record_metric("gen_ai.client.operation.duration", api_duration, dims)


def token_suffix(attributes: Mapping[str, Any]) -> str:
    """`` (in/out tokens)`` for an event body, empty when neither count is known."""
    in_tok = attributes.get("gen_ai.usage.input_tokens")
    out_tok = attributes.get("gen_ai.usage.output_tokens")
    if in_tok is None and out_tok is None:
        return ""
    return f" ({in_tok}/{out_tok} tokens)"


# ── spans that end without a start ─────────────────────────────────────


def ensure_span(
    tracer,
    key: str,
    *,
    name: str,
    session_id: Optional[str],
    model: Any,
    provider: Any,
    links: Optional[list] = None,
    parent: Any = None,
    family: Optional[str] = None,
    start_time: Optional[int] = None,
) -> Tuple[Any, bool]:
    """The in-flight span for ``key``, or a fresh one carrying the identity
    the start hook would have set. Returns ``(span, created)``.

    An end hook can arrive without its start (the start fired before the
    plugin loaded, the attempt outlived the orphan sweep, an error came
    before ``pre_api_request``); the failure or the spend is still recorded
    on a short-lived span rather than lost.
    """
    span = tracer.spans.get_span(key)
    if span is not None:
        return span, False
    identity: Dict[str, Any] = {}
    identity.update(_session_identity_attributes(session_id))
    identity.update(_model_attributes(model, provider))
    span = tracer.start_span(
        name=name,
        key=key,
        kind="llm",
        attributes=identity,
        session_id=session_id,
        links=links,
        parent=parent,
        family=family,
        client=True,
        start_time=start_time,
    )
    return span, True


def add_exception_event(
    span: Any, error_type: str, error_message: Optional[str], *, keep_empty_message: bool = False
) -> None:
    """The OTel semconv ``exception`` event on a span; never raises."""
    if span is None or not hasattr(span, "add_event"):
        return
    attrs: Dict[str, Any] = {"exception.type": error_type, "exception.escaped": True}
    if error_message or keep_empty_message:
        attrs["exception.message"] = error_message or ""
    with contextlib.suppress(Exception):  # never let telemetry raise
        span.add_event("exception", attrs)
