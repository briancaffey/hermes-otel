"""Relay and MCP configuration generated for a #754 parity run."""

from __future__ import annotations

import re

import pytest
import yaml

from parity import setup_home
from parity.checks import API_KEY_PROBE


def test_scratch_home_configures_the_parity_mcp_server():
    config = yaml.safe_load(setup_home.CONFIG.format(work="/tmp/parity/work"))
    server = config["mcp_servers"]["parity"]
    assert server["command"]
    assert server["args"][-1].endswith("parity/mcp_server.py")
    assert server["cwd"] == "/tmp/parity/work"


def test_relay_config_adds_full_projection_and_deterministic_redaction():
    tomllib = pytest.importorskip("tomllib")  # Python 3.11+
    relay = setup_home.RELAY.format(
        out="/tmp/relay-out",
        service="nemo-relay-arm",
        project="parity-nemo-relay",
        stream="parity_nemorelay",
        full_service="nemo-relay-arm-full",
        full_stream="parity_nemorelay_full",
    )
    document = tomllib.loads(relay)
    components = document["components"]
    assert {c["kind"] for c in components} == {"observability", "pii_redaction"}

    observability = next(c for c in components if c["kind"] == "observability")
    endpoints = observability["config"]["opentelemetry"]["endpoints"]
    by_type = {e["type"]: e for e in endpoints}
    assert set(by_type) == {"openinference", "gen_ai", "full"}
    assert by_type["full"]["endpoint"] != by_type["gen_ai"]["endpoint"]
    assert by_type["full"]["headers"]["stream-name"] == "parity_nemorelay_full"
    assert by_type["full"]["service_name"] == "nemo-relay-arm-full"

    redaction = next(c for c in components if c["kind"] == "pii_redaction")
    profiles = redaction["config"]["profiles"]
    builtin = [p["builtin"] for p in profiles]
    assert any(p.get("detector") == "api_key" for p in builtin)
    pattern = next(p["pattern"] for p in builtin if "sk-" in p.get("pattern", ""))
    assert re.fullmatch(pattern, API_KEY_PROBE)
    assert not re.search(pattern, "task-1 risk-based")
    assert any("password=" in p.get("pattern", "") for p in builtin)
