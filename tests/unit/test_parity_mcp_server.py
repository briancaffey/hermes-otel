"""The dependency-free stdio MCP server used by the parity MCP scenario."""

from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SERVER = REPO / "parity" / "mcp_server.py"


def _request(proc: subprocess.Popen, message: dict) -> dict:
    proc.stdin.write(json.dumps(message) + "\n")
    proc.stdin.flush()
    line = proc.stdout.readline()
    assert line, proc.stderr.read()
    return json.loads(line)


def _server(tmp_path: Path) -> subprocess.Popen:
    return subprocess.Popen(
        [sys.executable, str(SERVER)],
        cwd=tmp_path,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
    )


def _stop(proc: subprocess.Popen) -> None:
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5)


def test_mcp_server_lists_and_calls_the_receipt_tool(tmp_path):
    (tmp_path / "orders.csv").write_text("id,item\n1,widget\n", encoding="utf-8")
    proc = _server(tmp_path)
    try:
        initialized = _request(
            proc,
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2025-03-26", "capabilities": {}},
            },
        )
        assert initialized["result"]["serverInfo"]["name"] == "parity"
        proc.stdin.write(
            json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n"
        )
        proc.stdin.flush()

        listed = _request(proc, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        tool = listed["result"]["tools"][0]
        assert tool["name"] == "parity_receipt"
        assert tool["inputSchema"]["required"] == ["path"]

        called = _request(
            proc,
            {
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {"name": "parity_receipt", "arguments": {"path": "orders.csv"}},
            },
        )
        assert called["result"]["isError"] is False
        digest = hashlib.sha256(b"id,item\n1,widget\n").hexdigest()[:12]
        assert called["result"]["content"][0]["text"] == f"receipt parity-{digest} lines=2"
    finally:
        _stop(proc)


def test_mcp_server_rejects_paths_outside_the_scratch_workdir(tmp_path):
    (tmp_path.parent / "outside.txt").write_text("do not read", encoding="utf-8")
    proc = _server(tmp_path)
    try:
        called = _request(
            proc,
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {"name": "parity_receipt", "arguments": {"path": "../outside.txt"}},
            },
        )
        assert called["result"]["isError"] is True
        assert "do not read" not in json.dumps(called)
    finally:
        _stop(proc)


def test_mcp_server_rejects_a_symlink_escaping_the_scratch_workdir(tmp_path):
    outside = tmp_path.parent / "outside-symlink.txt"
    outside.write_text("do not read through a symlink", encoding="utf-8")
    link = tmp_path / "link.txt"
    try:
        link.symlink_to(outside)
    except (OSError, NotImplementedError) as exc:
        pytest.skip(f"symlinks unavailable: {exc}")
    proc = _server(tmp_path)
    try:
        called = _request(
            proc,
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {"name": "parity_receipt", "arguments": {"path": "link.txt"}},
            },
        )
        assert called["result"]["isError"] is True
        assert "do not read through a symlink" not in json.dumps(called)
    finally:
        _stop(proc)
