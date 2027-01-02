"""``hermes_otel.images``: the image parts of every message shape Hermes sends."""

from __future__ import annotations

import pytest

from hermes_otel.images import RequestImages, image_ref

URL = "https://example.test/a.png"
DATA = "data:image/png;base64,AAAA"
ANTHROPIC = {
    "type": "image",
    "source": {"type": "base64", "media_type": "image/png", "data": "AAAA"},
}


@pytest.mark.parametrize(
    "part, ref",
    [
        ({"type": "image_url", "image_url": {"url": URL}}, URL),
        ({"type": "input_image", "image_url": URL}, URL),
        ({"type": "input_image", "file_id": "file-1"}, "file-1"),
        (ANTHROPIC, DATA),
        ({"type": "image", "source": {"type": "url", "url": URL}}, URL),
        ({"type": "image"}, None),
        ({"type": "text", "text": URL}, None),
        ("text", None),
    ],
)
def test_image_ref(part, ref):
    assert image_ref(part) == ref


def test_an_image_a_tool_returned_belongs_to_the_turn():
    images = RequestImages(
        [
            {"role": "user", "content": "draw it, then check it"},
            {"role": "tool", "content": [{"type": "image_url", "image_url": {"url": URL}}]},
        ]
    )
    assert (images.count, len(images.current)) == (1, 1)


def test_an_anthropic_tool_result_is_not_a_new_prompt():
    images = RequestImages(
        [
            {"role": "user", "content": [ANTHROPIC]},
            {"role": "user", "content": [{"type": "tool_result", "content": [ANTHROPIC]}]},
        ]
    )
    # The same image twice in the request, once in the turn.
    assert (images.count, len(images.current)) == (2, 1)


def test_a_responses_tool_output_is_read():
    images = RequestImages(
        [{"type": "function_call_output", "output": [{"type": "input_image", "image_url": URL}]}]
    )
    assert images.count == 1


@pytest.mark.parametrize("messages", [None, "text", [None, 3, {"content": None}], []])
def test_anything_else_has_none(messages):
    assert RequestImages(messages).count == 0
