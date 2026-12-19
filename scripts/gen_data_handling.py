#!/usr/bin/env python3
"""Generate the content-attribute inventory on the data-handling page (#661).

    python scripts/gen_data_handling.py            # rewrite the table
    python scripts/gen_data_handling.py --check    # exit 1 when it drifted

The page ``website/docs/reference/data-handling.md`` is written for a security
reviewer. Its inventory table is rendered from ``hermes_otel/semconv.py``
between ``[//]: # (generated:content-inventory:start)`` / ``:end`` markers, the
way ``gen_semconv.py`` fills the reference tables, so it cannot drift:

- the attribute names are :data:`semconv.SENSITIVE_ATTRIBUTES` (every name the
  pipeline runs secret redaction over) plus the key tuples beside it;
- the span or event a name appears on is the ``where`` its row carries in
  :data:`semconv.ROWS` (``event`` / ``log record`` when it has no span row);
- the capture columns follow :data:`log_events.CONTENT_ATTRIBUTES` (gated by
  ``content_capture``), the three switches in ``omitted_attributes()`` and the
  preview clipping the hooks apply.

A sensitive name with no class below, a name in a class that semconv no longer
has, or a name missing from the table, fails the check: a new content
attribute cannot be added to ``semconv.py`` without a row here.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Dict, List, Tuple

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "scripts")]

from gen_config_docs import _splice  # noqa: E402

from hermes_otel import log_events, semconv  # noqa: E402

DOC = ROOT / "website" / "docs" / "reference" / "data-handling.md"
MARKER = "content-inventory"

# ── grouping ───────────────────────────────────────────────────────────────
CHAT_FULL = "chat-full"  # complete on chat spans in full; absent otherwise
PREVIEW = "preview"  # previews in full and preview; absent in off
TOOL_DEFS = "tool-defs"  # gen_ai.tool.definitions
TOOL_CMD = "tool-command"  # behind capture_tool_command
TOOL_TGT = "tool-target"  # behind capture_tool_target
ERR_TEXT = "error-text"  # behind capture_error_message
API_ERROR = "api-error"  # the hermes.api.error event body, behind capture_error_message

_CHAT_SPANS = ("chat: start", "chat: end", "chat on failure", "hermes.logical_llm_call")


def _class(name: str) -> str | None:
    if name in semconv.INPUT_CONTENT_KEYS or name in semconv.OUTPUT_CONTENT_KEYS:
        return CHAT_FULL
    if name == "gen_ai.system_instructions":
        return CHAT_FULL
    if name == "gen_ai.tool.definitions":
        return TOOL_DEFS
    if name in semconv.TOOL_COMMAND_KEYS:
        return TOOL_CMD
    if name in semconv.TOOL_TARGET_KEYS:
        return TOOL_TGT
    if name in semconv.ERROR_TEXT_KEYS:
        return ERR_TEXT
    if name == "hermes.api.error":
        return API_ERROR
    if name in log_events.CONTENT_ATTRIBUTES or name in (
        "hermes.approval.command",
        "hermes.approval.description",
        "hermes.human_input.prompt",
    ):
        return PREVIEW
    return None


def _cells(cls: str, name: str, where: str) -> Tuple[str, str, str, str]:
    """(``full``, ``preview``, ``off``, switch) for one attribute on one span."""
    if cls == CHAT_FULL and where in _CHAT_SPANS:
        return ("complete", "—", "—", "`content_capture: off`")
    if cls == CHAT_FULL:
        return ("preview", "preview", "—", "`content_capture: off`")
    if cls == PREVIEW:
        return ("preview", "preview", "—", "`content_capture: off`")
    if cls == TOOL_DEFS:
        return ("names (`full` with the switch)", "—", "—", "`tool_definitions: off`")
    if cls == TOOL_CMD:
        return ("clipped 500", "clipped 500", "clipped 500", "`capture_tool_command: false`")
    if cls == TOOL_TGT:
        return ("clipped 500", "clipped 500", "clipped 500", "`capture_tool_target: false`")
    if cls in (ERR_TEXT, API_ERROR):
        return ("clipped 500", "clipped 500", "clipped 500", "`capture_error_message: false`")
    return ("?", "?", "?", "?")


def _places() -> Dict[str, List[str]]:
    places: Dict[str, List[str]] = {name: [] for name in semconv.SENSITIVE_ATTRIBUTES}
    for row in semconv.ROWS:
        for name in row.names:
            if name in places and row.where not in places[name]:
                places[name].append(row.where)
    return places


def rows() -> List[Tuple[str, str, str, str, str, str]]:
    places = _places()
    out: List[Tuple[str, str, str, str, str, str]] = []
    for name in sorted(semconv.SENSITIVE_ATTRIBUTES):
        cls = _class(name)
        if cls is None:  # pragma: no cover - reported by problems()
            continue
        for where in sorted(places[name]) or ["event"]:
            full, preview, off, switch = _cells(cls, name, where)
            out.append((name, where, full, preview, off, switch))
    return out


def render_table() -> str:
    lines = [
        "| Attribute | Appears on | `full` | `preview` | `off` | Switch | Redacted |",
        "|---|---|---|---|---|---|---|",
    ]
    for name, where, full, preview, off, switch in rows():
        lines.append(f"| `{name}` | {where} | {full} | {preview} | {off} | {switch} | yes |")
    return "\n".join(lines)


def problems() -> List[str]:
    out: List[str] = []
    for name in sorted(semconv.SENSITIVE_ATTRIBUTES):
        if _class(name) is None:
            out.append(f"`{name}` is in SENSITIVE_ATTRIBUTES with no capture class in this script")
    places = _places()
    for name, where in places.items():
        if not where and not name.startswith("hermes.api."):
            out.append(f"`{name}` is in SENSITIVE_ATTRIBUTES but has no row in semconv.ROWS")
    if DOC.exists():
        text = DOC.read_text(encoding="utf-8")
        if _splice(text, MARKER, render_table()) != text:
            out.append(f"{DOC.relative_to(ROOT)} is stale; run python scripts/gen_data_handling.py")
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--check", action="store_true", help="verify instead of write")
    args = ap.parse_args(argv)
    found = problems()
    if args.check:
        for p in found:
            print(f"data-handling: {p}")
        if found:
            return 1
        print(f"data-handling: ✓ {len(semconv.SENSITIVE_ATTRIBUTES)} content attributes current")
        return 0
    if DOC.exists():
        text = DOC.read_text(encoding="utf-8")
        new = _splice(text, MARKER, render_table())
        if new != text:
            DOC.write_text(new, encoding="utf-8")
            print(f"wrote {DOC.relative_to(ROOT)}")
    for p in found:
        if "stale" not in p:
            print(f"data-handling: {p}")
    return 1 if [p for p in found if "stale" not in p] else 0


if __name__ == "__main__":
    sys.exit(main())
