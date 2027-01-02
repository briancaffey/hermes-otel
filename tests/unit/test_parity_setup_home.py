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


def test_hermes_otel_config_keeps_mcp_connection_spans_out_of_the_comparison():
    config = yaml.safe_load(
        setup_home.HERMES_OTEL.format(
            project="p",
            service_name="s",
            trace_scope="turn",
            events="true",
            stream_chunks="false",
            stream="parity_hermesotel",
        )
    )
    assert config["suppress_mcp_traffic_spans"] is True


def _relay(redaction: bool = False) -> str:
    return setup_home.RELAY.format(
        out="/tmp/relay-out",
        service="nemo-relay-arm",
        project="parity-nemo-relay",
        stream="parity_nemorelay",
        full_service="nemo-relay-arm-full",
        full_stream="parity_nemorelay_full",
    ) + (setup_home.RELAY_REDACTION if redaction else "")


def test_default_relay_config_adds_the_full_projection_and_no_redaction():
    tomllib = pytest.importorskip("tomllib")  # Python 3.11+
    components = tomllib.loads(_relay())["components"]
    # The default run measures Relay as it ships: prompts exported as written.
    assert {c["kind"] for c in components} == {"observability"}

    observability = next(c for c in components if c["kind"] == "observability")
    endpoints = observability["config"]["opentelemetry"]["endpoints"]
    by_type = {e["type"]: e for e in endpoints}
    assert set(by_type) == {"openinference", "gen_ai", "full"}
    assert by_type["full"]["endpoint"] != by_type["gen_ai"]["endpoint"]
    assert by_type["full"]["headers"]["stream-name"] == "parity_nemorelay_full"
    assert by_type["full"]["service_name"] == "nemo-relay-arm-full"


def test_redaction_variant_adds_deterministic_relay_redaction():
    tomllib = pytest.importorskip("tomllib")  # Python 3.11+
    assert setup_home.VARIANTS["redaction"] == {"relay_redaction": True}
    components = tomllib.loads(_relay(redaction=True))["components"]
    assert {c["kind"] for c in components} == {"observability", "pii_redaction"}
    redaction = next(c for c in components if c["kind"] == "pii_redaction")
    profiles = redaction["config"]["profiles"]
    builtin = [p["builtin"] for p in profiles]
    assert any(p.get("detector") == "api_key" for p in builtin)
    pattern = next(p["pattern"] for p in builtin if "sk-" in p.get("pattern", ""))
    assert re.fullmatch(pattern, API_KEY_PROBE)
    assert not re.search(pattern, "task-1 risk-based")
    assert any("password=" in p.get("pattern", "") for p in builtin)
