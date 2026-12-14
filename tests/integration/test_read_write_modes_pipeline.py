"""Integration: read and write modes (2.0).

A ``read_only`` destination never receives an export, including the flush
and shutdown at the end; a ``write_only`` one is exported to like before;
and with nothing written anywhere the plugin builds no pipeline and
registers no hooks, so the agent pays nothing for it.

The backend here is a real HTTP server on 127.0.0.1 that counts OTLP
requests, so "never receives" is measured on the wire, not on a mock.
"""

from __future__ import annotations

import logging
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

import pytest
from _helpers import clear_backend_env

import hermes_otel
from hermes_otel.backend_config import BackendConfig
from hermes_otel.plugin_config import HermesOtelConfig
from hermes_otel.tracer import HermesOTelPlugin


class _Counter(BaseHTTPRequestHandler):
    hits: list = []

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("Content-Length") or 0)
        self.rfile.read(length)
        type(self).hits.append(self.path)
        self.send_response(200)
        self.send_header("Content-Type", "application/x-protobuf")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, *args):  # keep pytest output clean
        return None


@pytest.fixture
def otlp_server():
    class Handler(_Counter):
        hits: list = []

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}", Handler.hits
    finally:
        server.shutdown()
        server.server_close()


class _Ctx:
    def __init__(self):
        self.hooks = {}
        self.skills = []

    def register_hook(self, name, callback):
        self.hooks[name] = callback

    def register_skill(self, *args, **kwargs):
        self.skills.append((args, kwargs))


@pytest.fixture
def make_plugin(monkeypatch, tmp_path):
    import hermes_otel.local_store as local_store_mod
    import hermes_otel.local_store_registry as registry
    import hermes_otel.tracer as tracer_mod

    clear_backend_env(monkeypatch)
    monkeypatch.setattr(local_store_mod, "_default_db_path", lambda: str(tmp_path / "local.db"))
    registry._LOCAL_STORE = None
    made = []

    def build(**kwargs):
        plugin = HermesOTelPlugin(config=HermesOtelConfig(**kwargs))
        monkeypatch.setattr(tracer_mod, "_tracer", plugin)
        made.append(plugin)
        return plugin

    with patch("hermes_otel.pipeline.trace.set_tracer_provider"):
        yield build
    for plugin in made:
        plugin.shutdown()
    if registry._LOCAL_STORE is not None:
        registry._LOCAL_STORE.close()
    registry._LOCAL_STORE = None


def _one_turn(ctx):
    ctx.hooks["on_session_start"](session_id="s1", model="m", platform="cli")
    ctx.hooks["pre_tool_call"](tool_name="bash", args={}, task_id="t1", session_id="s1")
    ctx.hooks["post_tool_call"](
        tool_name="bash", args={}, result="ok", task_id="t1", session_id="s1"
    )
    ctx.hooks["on_session_end"](
        session_id="s1", completed=True, interrupted=False, model="m", platform="cli"
    )


def _entry(url, **kw):
    return BackendConfig(type="otlp", endpoint=f"{url}/v1/traces", **kw)


def test_read_only_backend_never_receives_an_export(otlp_server, make_plugin):
    url, hits = otlp_server
    plugin = make_plugin(backends=[_entry(url, mode="read_only")], local_store_enabled=True)
    ctx = _Ctx()
    hermes_otel.register(ctx)
    assert plugin.is_enabled  # the local store still writes
    _one_turn(ctx)
    plugin.pipeline.force_flush()
    plugin.shutdown()
    assert hits == []


def test_read_write_and_write_only_backends_are_exported_to(otlp_server, make_plugin):
    """The control for the test above: the same server, a writing mode, hits."""
    url, hits = otlp_server
    plugin = make_plugin(backends=[_entry(url, mode="write_only")], local_store_enabled=False)
    ctx = _Ctx()
    hermes_otel.register(ctx)
    _one_turn(ctx)
    plugin.pipeline.force_flush()
    assert "/v1/traces" in hits


def test_top_level_read_only_reaches_every_entry(otlp_server, make_plugin):
    url, hits = otlp_server
    plugin = make_plugin(mode="read_only", backends=[_entry(url)], local_store_enabled=True)
    ctx = _Ctx()
    hermes_otel.register(ctx)
    # read_only at the top: the local store is read_only too, so nothing writes.
    assert plugin.is_enabled is False
    assert ctx.hooks == {}
    assert hits == []


def test_a_per_signal_override_beats_the_top_level_mode(otlp_server, make_plugin):
    url, hits = otlp_server
    plugin = make_plugin(
        mode="read_only",
        backends=[_entry(url, traces_mode="read_write")],
        local_store_enabled=False,
    )
    ctx = _Ctx()
    hermes_otel.register(ctx)
    _one_turn(ctx)
    plugin.pipeline.force_flush()
    assert "/v1/traces" in hits


def test_nothing_written_means_no_pipeline_no_hooks(otlp_server, make_plugin):
    url, hits = otlp_server
    root = logging.getLogger()
    handlers_before = list(root.handlers)
    plugin = make_plugin(
        backends=[_entry(url, mode="read_only")],
        local_store_enabled=True,
        local_store_mode="read_only",
        capture_logs=True,
    )
    ctx = _Ctx()
    hermes_otel.register(ctx)
    assert plugin.is_enabled is False
    assert plugin.pipeline is None or not plugin.pipeline.span_processors
    # No hook is registered, so no hook can cost the agent anything; no log
    # handler is attached; no request reaches the backend.
    assert ctx.hooks == {}
    assert root.handlers == handlers_before
    assert hits == []
    # The skill still registers: the agent can read what others wrote.
    assert ctx.skills


def test_a_read_only_local_store_writes_nothing(otlp_server, make_plugin, tmp_path):
    url, _hits = otlp_server
    plugin = make_plugin(
        backends=[_entry(url)], local_store_enabled=True, local_store_mode="read_only"
    )
    ctx = _Ctx()
    hermes_otel.register(ctx)
    assert plugin.pipeline.local_store_active is False
    _one_turn(ctx)
    plugin.pipeline.force_flush()
    assert not (tmp_path / "local.db").exists()
