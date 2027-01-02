"""What the theater asks for every second: spans small enough to send that often.

The store keeps a span as it was recorded, which for a model call is the whole
conversation it was sent. A screen that follows a turn needs who ran, what it
was asked to do and how it ended, so these copies leave the conversation out,
carry a tool's arguments and result once instead of twice, and shorten long
text from the middle: how a command's output starts says what it is, and how it
ends says what happened.

The text is already redacted when it reaches the store, so cutting it here
cannot split a secret the redactor would have caught.
"""

from __future__ import annotations

import json
from typing import Any, Dict, List

#: Characters kept of one piece of text, at its start and at its end.
HEAD_CHARS = 2400
TAIL_CHARS = 2400
_MAX_DEPTH = 8

_CONVERSATION = (
    "gen_ai.input.messages",
    "gen_ai.system_instructions",
    "gen_ai.tool.definitions",
)
# The same value under a display name and under its GenAI name. The GenAI one
# keeps its line breaks and indentation; the other is a preview without them.
_TWICE = (
    ("input.value", "gen_ai.tool.call.arguments"),
    ("output.value", "gen_ai.tool.call.result"),
)


def shorten(text: str) -> str:
    """``text`` with its middle left out when it is long."""
    cut = len(text) - HEAD_CHARS - TAIL_CHARS
    if cut <= 200:
        return text
    return f"{text[:HEAD_CHARS]}\n… {cut:,} characters left out …\n{text[-TAIL_CHARS:]}"


def _shorten_tree(value: Any, depth: int = 0) -> Any:
    if isinstance(value, str):
        return shorten(value)
    if depth >= _MAX_DEPTH:
        return None if isinstance(value, (dict, list)) else value
    if isinstance(value, dict):
        return {k: _shorten_tree(v, depth + 1) for k, v in value.items()}
    if isinstance(value, list):
        return [_shorten_tree(v, depth + 1) for v in value]
    return value


def _shorten_attribute(value: Any) -> Any:
    """A long string shortened; inside a JSON document, so it still parses."""
    if not isinstance(value, str) or len(value) <= HEAD_CHARS + TAIL_CHARS + 200:
        return value
    if value.lstrip()[:1] in ("{", "["):
        try:
            return json.dumps(_shorten_tree(json.loads(value)), ensure_ascii=False)
        except (ValueError, RecursionError):
            pass
    return shorten(value)


def slim(span: Dict[str, Any]) -> Dict[str, Any]:
    """One stored span as the theater is sent it."""
    attrs = dict(span.get("attributes") or {})
    for key in _CONVERSATION:
        attrs.pop(key, None)
    name = str(span.get("name") or "")
    if name.startswith("chat"):
        attrs.pop("input.value", None)
    for display, full in _TWICE:
        if attrs.get(full) not in (None, ""):
            attrs.pop(display, None)
    return {**span, "attributes": {k: _shorten_attribute(v) for k, v in attrs.items()}}


def slim_all(spans: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [slim(s) for s in spans]
