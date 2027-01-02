"""Shared plumbing for the hook callbacks: tracer lookup, fail-open, previews,
span-attribute setting.

Nothing here holds state; the tracer singleton owns all of it. Every
submodule imports :func:`get_tracer` from here so a test can swap the
tracer in one place (``hermes_otel.tracer.get_tracer``).
"""

from __future__ import annotations

import contextlib
import functools
from typing import Any, Dict, Optional, Tuple

from .. import tracer as _tracer_mod
from ..debug_utils import debug_log, logger
from ..redaction import clip_redacted


def session_id_from_turn_id(turn_id: Any) -> str:
    """Recover the plugin ``session_id`` from a hook ``turn_id``.

    Hermes builds ``turn_id`` as ``"<session_id>:<task_id>:<hex>"``
    (``agent/turn_context.py``). Hooks that only carry ``turn_id`` (e.g. the
    approval hooks) can therefore recover the session the plugin keys its spans
    on by taking the first segment. Returns ``""`` when unavailable.
    """
    if not isinstance(turn_id, str) or ":" not in turn_id:
        return ""
    head = turn_id.split(":", 1)[0].strip()
    # ``agent/turn_context.py`` uses the literal "session" placeholder when the
    # agent has no session_id yet — that's not a real id to correlate on.
    return "" if head == "session" else head


def get_tracer():
    """The plugin singleton, looked up at call time (patchable in tests)."""
    return _tracer_mod.get_tracer()


_FAIL_OPEN_WARNED: set = set()


def _fail_open(fn):
    """Never let a telemetry handler raise into the agent loop.

    Hermes catches handler exceptions, but a raise still aborts the handler
    mid-way (spans left open, parent stacks unbalanced) and logs a warning per
    call. Catch everything here, log once per (hook, exception type) at
    WARNING and every occurrence to the debug log, and return None.
    """

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except Exception as exc:  # noqa: BLE001 — fail open by design
            key = (fn.__name__, type(exc).__name__)
            debug_log(f"{fn.__name__} failed open: {exc!r}")
            if key not in _FAIL_OPEN_WARNED:
                _FAIL_OPEN_WARNED.add(key)
                logger.warning(
                    "[hermes-otel] %s raised %s: %s — telemetry for this call was dropped "
                    "(further occurrences logged at DEBUG only)",
                    fn.__name__,
                    type(exc).__name__,
                    exc,
                )
            return None

    return wrapper


def set_span_attributes(span: Any, attributes: Dict[str, Any]) -> None:
    """Set the non-None *attributes* on a live span; never raises.

    A no-op for ``None`` and for span objects without the OTel API
    (``INVALID_SPAN`` stand-ins, LangSmith runs); a value the SDK rejects is
    skipped on its own, the rest still land.
    """
    if span is None or not hasattr(span, "set_attribute"):
        return
    for key, value in attributes.items():
        if value is None:
            continue
        with contextlib.suppress(Exception):  # never let telemetry raise
            span.set_attribute(key, value)


def span_context_of(span: Any) -> Any:
    """The ``SpanContext`` of a live span, else ``None``: for ``None``, for span
    objects without the OTel API (``INVALID_SPAN`` stand-ins, LangSmith runs)
    and when the call raises.
    """
    get_ctx = getattr(span, "get_span_context", None)
    if get_ctx is None:
        return None
    try:
        return get_ctx()
    except Exception:
        return None


def as_dict(value: Any) -> Dict[str, Any]:
    """Coerce a hook payload field to a dict, never raising.

    Hermes documents ``usage`` / ``error`` as dicts, but SDK objects
    (pydantic models, dataclasses, SimpleNamespace) and bare strings have been
    seen. A dict passes through; objects expose ``model_dump`` / ``_asdict`` /
    ``__dict__``; a non-empty string becomes ``{"message": value}``; anything
    else is ``{}``.
    """
    if isinstance(value, dict):
        return value
    if value is None:
        return {}
    for attr in ("model_dump", "_asdict"):
        method = getattr(value, attr, None)
        if callable(method):
            with contextlib.suppress(Exception):
                out = method()
                if isinstance(out, dict):
                    return out
    if isinstance(value, str):
        return {"message": value} if value.strip() else {}
    d = getattr(value, "__dict__", None)
    if isinstance(d, dict):
        return dict(d)
    return {}


# Preview kind -> the per-kind config override. Each falls back to the global
# ``preview_max_chars`` when unset (None / 0).
_PREVIEW_LIMITS = {
    "tool_input": "tool_input_preview_max_chars",
    "tool_output": "tool_output_preview_max_chars",
    "llm_input": "llm_input_preview_max_chars",
    "llm_output": "llm_output_preview_max_chars",
}


def _emit_event(
    tracer,
    name: str,
    body: str,
    attributes: Dict[str, Any],
    *,
    severity: str = "INFO",
    session_id: Optional[str] = None,
    span: Any = None,
    content: bool = True,
) -> None:
    """Emit a structured event (#267) with the content attributes gated by
    ``logs.events.content`` (``inherit`` follows ``content_capture``) and
    without the attributes the config omits (``capture_tool_command`` /
    ``capture_tool_target`` / ``capture_error_message``, #669).

    *content=False* drops the content attributes outright (turn-level
    events never repeat prompts). Cheap no-op when events are off.
    """
    if not getattr(tracer.config, "log_events", False):
        return
    try:
        from ..log_events import apply_content_mode, resolve_content_mode
        from ..plugin_config import content_mode

        mode = (
            "off"
            if not content
            else resolve_content_mode(tracer.config.log_events_content, content_mode(tracer.config))
        )
        attrs = apply_content_mode(attributes, mode, tracer.config.preview_max_chars)
        omit = tracer.config.omitted_attributes()
        if omit:
            attrs = {k: v for k, v in attrs.items() if k not in omit}
        tracer.emit_event(name, body, attrs, severity=severity, session_id=session_id, span=span)
    except Exception as exc:  # never into the agent loop
        debug_log(f"event {name} skipped: {type(exc).__name__}: {exc}")


def _preview_limit(tracer, kind: Optional[str]) -> int:
    """The character limit configured for ``kind``, else the global one."""
    cfg = tracer.config
    limit = getattr(cfg, _PREVIEW_LIMITS[kind], None) if kind is not None else None
    return limit or cfg.preview_max_chars


def _preview_for(tracer, kind: Optional[str], value: Any, layout: bool = False) -> Optional[str]:
    """Clip ``value`` with the limit configured for ``kind`` (see ``_PREVIEW_LIMITS``),
    its secrets masked before the cut.

    ``kind=None`` uses the global ``preview_max_chars``. Honors
    ``content_capture`` (None when off) so callers omit the attribute.
    ``layout`` keeps line breaks and indentation (``clip_redacted``).
    """
    if not tracer.config.captures_content():
        return None
    return clip_redacted(value, _preview_limit(tracer, kind), layout)


def _preview_marked(
    tracer, kind: Optional[str], value: Any, layout: bool = False
) -> "Tuple[Optional[str], Optional[int]]":
    """``_preview_for`` plus the original length when the preview was clipped.

    Returns ``(preview, original_chars)``; ``original_chars`` is None when
    nothing was cut, so a short-looking value can be told from a clipped one.
    """
    preview = _preview_for(tracer, kind, value, layout)
    if preview is None or not preview.endswith("..."):
        return preview, None
    try:
        original = len(value if isinstance(value, str) else str(value))
    except Exception:
        return preview, None
    return preview, original if original > len(preview) else None


def _mark_truncated(
    attributes: Dict[str, Any], direction: str, original_chars: Optional[int]
) -> None:
    """``hermes.preview.<direction>.truncated`` / ``.original_chars`` when clipped."""
    if original_chars is None:
        return
    truncated_key, chars_key = _TRUNCATION_KEYS[direction]
    attributes[truncated_key] = True
    attributes[chars_key] = original_chars


_TRUNCATION_KEYS = {
    "input": ("hermes.preview.input.truncated", "hermes.preview.input.original_chars"),
    "output": ("hermes.preview.output.truncated", "hermes.preview.output.original_chars"),
    "result": ("hermes.preview.result.truncated", "hermes.preview.result.original_chars"),
}


def _resolve_session_id(
    kwargs: Dict[str, Any],
    session_id: Optional[str] = None,
    turn_id: Optional[str] = None,
) -> str:
    """One precedence for the session a hook belongs to.

    1. An explicit ``session_id`` argument (hooks whose signature carries one).
    2. ``kwargs["session_id"]`` (tool / api hooks receive it as an extra).
    3. The first segment of ``turn_id`` (``<session_id>:<task_id>:<hex>``) —
       only when the caller passes ``turn_id`` explicitly: the approval hooks
       carry no session id at all, so this is their only source. Tool / api
       hooks never offer it (no Hermes dispatch path sends a real turn_id
       without a session_id, #68). Hermes' ``"session"`` placeholder (no
       session yet) resolves to ``""``.

    Returns ``""`` when nothing applies; callers treat that as "no session".
    """
    if session_id:
        return str(session_id)
    from_kwargs = kwargs.get("session_id")
    if from_kwargs:
        return str(from_kwargs)
    return session_id_from_turn_id(turn_id) if turn_id else ""
