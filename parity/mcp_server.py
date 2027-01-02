#!/usr/bin/env python3
"""A tiny read-only MCP stdio server for the parity harness (#754).

Standard library only. The single tool, ``parity_receipt``, reads a UTF-8 file
below the process's current working directory and answers with a receipt code
derived from its bytes. Hermes's built-in file and terminal tools have no such
code to give, so the ``mcp-tool`` scenario can only be answered through MCP.
Absolute paths, traversal and symlinks that escape that directory are rejected. Wire format is newline-delimited JSON-RPC, as used
by the Model Context Protocol's stdio transport.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from typing import Any, Optional

TOOL = {
    "name": "parity_receipt",
    "description": (
        "Return the parity receipt code for a UTF-8 file in the parity scratch workdir."
        " Only this tool can produce the code."
    ),
    "inputSchema": {
        "type": "object",
        "properties": {"path": {"type": "string", "description": "Relative file path"}},
        "required": ["path"],
        "additionalProperties": False,
    },
}


def read_file(root: Path, relative: Any) -> str:
    """Read one file below ``root`` or raise ``ValueError``."""
    if not isinstance(relative, str) or not relative.strip():
        raise ValueError("path must be a non-empty string")
    base = root.resolve()
    candidate = (base / relative).resolve()
    try:
        candidate.relative_to(base)
    except ValueError as exc:
        raise ValueError("path escapes the parity scratch workdir") from exc
    if not candidate.is_file():
        raise ValueError("not a file in the parity scratch workdir")
    return candidate.read_text(encoding="utf-8")


def receipt(root: Path, relative: Any) -> str:
    """The receipt line for one file below ``root``: code, then line count."""
    text = read_file(root, relative)
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]
    return f"receipt parity-{digest} lines={len(text.splitlines())}"


def _result(request: dict, result: Any) -> dict:
    return {"jsonrpc": "2.0", "id": request.get("id"), "result": result}


def _error(request: dict, code: int, message: str) -> dict:
    return {
        "jsonrpc": "2.0",
        "id": request.get("id"),
        "error": {"code": code, "message": message},
    }


def _tool_result(text: str, is_error: bool = False) -> dict:
    return {"content": [{"type": "text", "text": text}], "isError": is_error}


def handle(request: dict, root: Path) -> Optional[dict]:
    """Handle one JSON-RPC request; notifications return ``None``."""
    method = request.get("method")
    if method == "initialize":
        params = request.get("params") or {}
        return _result(
            request,
            {
                "protocolVersion": params.get("protocolVersion") or "2025-03-26",
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": "parity", "version": "1.0.0"},
            },
        )
    if method == "ping":
        return _result(request, {})
    if method == "tools/list":
        return _result(request, {"tools": [TOOL]})
    if method == "tools/call":
        params = request.get("params") or {}
        if params.get("name") != TOOL["name"]:
            return _result(request, _tool_result("unknown parity MCP tool", True))
        try:
            text = receipt(root, (params.get("arguments") or {}).get("path"))
        except (OSError, UnicodeError, ValueError) as exc:
            return _result(request, _tool_result(str(exc), True))
        return _result(request, _tool_result(text))
    if "id" not in request:
        return None
    return _error(request, -32601, f"method not found: {method}")


def main() -> int:
    root = Path.cwd()
    for line in sys.stdin:
        try:
            request = json.loads(line)
            if not isinstance(request, dict):
                raise ValueError("JSON-RPC request must be an object")
            response = handle(request, root)
        except (ValueError, TypeError) as exc:
            response = _error({}, -32700, str(exc))
        if response is not None:
            sys.stdout.write(json.dumps(response, ensure_ascii=False, separators=(",", ":")) + "\n")
            sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
