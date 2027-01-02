"""Integration: with no backend configured, a whole turn makes no outbound connection.

Backs the "does the plugin phone home?" answer on
``website/docs/reference/data-handling.md`` (#661): the only destinations are
the backends in the config and the local file. Every socket entry point the
plugin could reach (``connect``, ``connect_ex``, ``create_connection``,
``sendto``, ``getaddrinfo``) is replaced for the length of the turn; a turn
with an empty config, the local store on, host metrics at their default and a
tool call must not touch any of them.
"""

from __future__ import annotations

import socket
from typing import Any, List, Tuple

import pytest
from _helpers import clear_backend_env
from helpers.turns import run_turn

import hermes_otel
from hermes_otel.plugin_config import HermesOtelConfig
from hermes_otel.tracer import HermesOTelPlugin


class _Ctx:
    """The slice of Hermes' plugin context ``register()`` uses."""

    def __init__(self):
        self.hooks = {}
        self.unload = []

    def register_hook(self, name, callback):
        self.hooks[name] = callback

    def on_unload(self, callback):
        self.unload.append(callback)


@pytest.fixture
def no_backend_plugin(monkeypatch, tmp_path):
    """A plugin with no backends and the local store on, initialised for real."""
    import hermes_otel.local_store as local_store_mod
    import hermes_otel.local_store_registry as registry
    import hermes_otel.tracer as tracer_mod

    clear_backend_env(monkeypatch)
    monkeypatch.setattr(local_store_mod, "_default_db_path", lambda: str(tmp_path / "live.db"))
    registry._LOCAL_STORE = None
    plugin = HermesOTelPlugin(config=HermesOtelConfig(backends=()))
    monkeypatch.setattr(tracer_mod, "_tracer", plugin)
    yield plugin
    plugin.shutdown()
    if registry._LOCAL_STORE is not None:
        registry._LOCAL_STORE.close()
    registry._LOCAL_STORE = None


class TestNoOutboundConnections:
    def test_a_turn_with_no_backends_opens_no_socket(self, no_backend_plugin, monkeypatch):
        attempts: List[Tuple[str, Any]] = []

        def trap(name):
            def _spy(*args, **kwargs):
                target = args[1] if name.startswith("socket.socket.") and len(args) > 1 else args
                attempts.append((name, target))
                raise OSError(
                    f"outbound connection attempted during an offline turn: {name} {target}"
                )

            return _spy

        monkeypatch.setattr(socket.socket, "connect", trap("socket.socket.connect"))
        monkeypatch.setattr(socket.socket, "connect_ex", trap("socket.socket.connect_ex"))
        monkeypatch.setattr(socket, "create_connection", trap("socket.create_connection"))
        monkeypatch.setattr(socket.socket, "sendto", trap("socket.socket.sendto"))
        monkeypatch.setattr(socket, "getaddrinfo", trap("socket.getaddrinfo"))

        ctx = _Ctx()
        hermes_otel.register(ctx)
        assert no_backend_plugin.is_enabled is True

        run_turn("no-outbound-session", first=True, tools=("read_file",), end=True)

        assert attempts == []
        # The turn was really recorded: the local store took the spans.
        from hermes_otel.local_store_registry import get_local_store

        store = get_local_store()
        assert store is not None
        names = [row.get("name", "") for row in store.spans()]
        assert any(n.startswith("hermes.turn") for n in names), names
        assert ctx.hooks, "hooks must still be registered with no backend"

    def test_the_probe_never_starts_with_no_backends(self, no_backend_plugin, monkeypatch):
        """``probe_backends`` is on by default and still resolves nothing with no backends."""
        import hermes_otel.probe as probe

        probed: List[Any] = []
        monkeypatch.setattr(
            probe, "start_probe", lambda backends, on_done, **kw: probed.append(list(backends))
        )
        hermes_otel.register(_Ctx())
        assert probed == []
        assert getattr(no_backend_plugin.pipeline, "probe_thread", None) is None
