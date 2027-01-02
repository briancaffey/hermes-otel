"""Which images a model request carries, in every message shape Hermes sends.

Pure functions over plain data: no tracer, no config, no package imports.
"""

from __future__ import annotations

from typing import Any, List, Optional, Set

IMAGE_KINDS = ("image_url", "input_image", "image")
_MAX_DEPTH = 4


def _get(obj: Any, name: str) -> Any:
    return obj.get(name) if isinstance(obj, dict) else getattr(obj, name, None)


def image_ref(part: Any) -> Optional[str]:
    """The URL of an image content part (a ``data:`` one for inline bytes);
    None when it is not an image, or names none.

    OpenAI chat (``image_url: {url}``), OpenAI Responses (``image_url: "…"`` or
    a ``file_id``) and Anthropic (``source: {data | url | file_id}``).
    """
    if _get(part, "type") not in IMAGE_KINDS:
        return None
    image = _get(part, "image_url")
    if image is not None:
        ref = image if isinstance(image, str) else _get(image, "url")
    else:
        source = _get(part, "source")
        data = _get(source, "data")
        if data:
            return f"data:{_get(source, 'media_type') or 'image/*'};base64,{data}"
        ref = _get(source, "url") or _get(source, "file_id")
    ref = ref or _get(part, "file_id")
    return str(ref) if ref else None


def images_in(content: Any, _depth: int = 0) -> List[str]:
    """Every image in one message's content, those inside tool results included."""
    if not isinstance(content, (list, tuple)) or _depth >= _MAX_DEPTH:
        return []
    found: List[str] = []
    for part in content:
        if isinstance(part, str) or part is None:
            continue
        ref = image_ref(part)
        if ref:
            found.append(ref)
        elif _get(part, "type") in ("tool_result", "function_call_output"):
            found.extend(images_in(_get(part, "content") or _get(part, "output"), _depth + 1))
    return found


def _message_images(message: Any) -> List[str]:
    return images_in(_get(message, "content") or _get(message, "output"))


def _is_user_prompt(message: Any) -> bool:
    """A message a person sent: Anthropic puts tool results under ``user`` too."""
    if _get(message, "role") != "user":
        return False
    content = _get(message, "content")
    if not isinstance(content, (list, tuple)):
        return True
    return any(isinstance(p, str) or _get(p, "type") != "tool_result" for p in content)


class RequestImages:
    """The images of one request: how many, and which belong to its turn."""

    __slots__ = ("count", "current")

    def __init__(self, messages: Any) -> None:
        self.count = 0
        #: Identities of the images sent or opened since the last user prompt;
        #: an older one is only carried along with the history.
        self.current: Set[int] = set()
        if not isinstance(messages, (list, tuple)):
            return
        for message in messages:
            if _is_user_prompt(message):
                self.current = set()
            refs = _message_images(message)
            self.count += len(refs)
            self.current.update(hash(r) for r in refs)
