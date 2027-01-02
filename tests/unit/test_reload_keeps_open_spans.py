"""A plugin reload while a turn is running keeps the turn's spans open.

Hermes unloads every plugin and registers it again whenever any plugin is
installed, enabled or updated in the process, and imports the package afresh
for the new registration. The unload callback used to be ``shutdown()``: a
turn in flight lost its open spans to the ``shutdown`` sweep (status unset, no
tokens, no time to first chunk). Seen on 2027-01-02 with Hermes 1.1.3, whose
default-plugin installer reloads a fresh home's gateway four times in its
first half minute.
"""

from __future__ import annotations

import time
from dataclasses import replace

import pytest

import hermes_otel
from hermes_otel import tracer as tracer_mod


class _Ctx:
    """What ``register()`` needs of Hermes' plugin context."""

    def __init__(self):
        self.hooks = {}
        self.unload_callbacks = []

    def register_hook(self, name, callback):
        self.hooks[name] = callback

    def on_unload(self, callback):
        self.unload_callbacks.append(callback)

    def register_skill(self, name, path, description=""):
        pass

    def unload(self):
        for callback in reversed(self.unload_callbacks):
            callback()


def _fresh_import():
    """What a re-imported ``hermes_otel.tracer`` starts with: no tracer."""
    tracer_mod._tracer = None
    tracer_mod._tracers.clear()


@pytest.fixture
def registered(inmemory_otel_setup, monkeypatch):
    """``(exporter, plugin, ctx)``: the plugin registered once, its pipeline up."""
    exporter, plugin = inmemory_otel_setup
    plugin.config_fingerprint = plugin.config.fingerprint()
    monkeypatch.setattr(tracer_mod, "load_config", lambda: plugin.config)
    ctx = _Ctx()
    hermes_otel.register(ctx)
    assert ctx.unload_callbacks == [plugin.release]
    return exporter, plugin, ctx


def _open_turn(ctx):
    ctx.hooks["on_session_start"](session_id="s1", model="m", platform="cli")
    ctx.hooks["pre_tool_call"](tool_name="bash", args={}, task_id="t1", session_id="s1")


def _finish_turn(ctx):
    ctx.hooks["post_tool_call"](
        tool_name="bash", args={}, result="ok", task_id="t1", session_id="s1"
    )
    ctx.hooks["on_session_end"](
        session_id="s1", completed=True, interrupted=False, model="m", platform="cli"
    )


def _ended_by(exporter):
    return {s.name: s.attributes.get("hermes.span.ended_by") for s in exporter.get_finished_spans()}


class TestReloadDuringATurn:
    def test_open_spans_survive_a_reregister(self, registered):
        exporter, plugin, ctx = registered
        _open_turn(ctx)
        assert plugin.spans.active_count() == 3  # session, turn, tool
        pipeline = plugin.pipeline

        ctx.unload()  # the forced discovery unloads ...
        assert plugin.pipeline is pipeline
        assert plugin.spans.active_count() == 3
        assert exporter.get_finished_spans() == ()

        _fresh_import()  # ... imports the package again ...
        reloaded = _Ctx()
        hermes_otel.register(reloaded)  # ... and registers it

        assert tracer_mod.get_tracer() is plugin
        assert plugin.pipeline is pipeline
        assert plugin._release_timer is None and tracer_mod._parked() == {}
        _finish_turn(reloaded)
        assert _ended_by(exporter) == {
            "execute_tool bash": None,
            "hermes.turn": None,
            "invoke_agent hermes.session": None,
        }
        assert all(s.status.status_code.name == "OK" for s in exporter.get_finished_spans())

    def test_hooks_of_the_unloaded_registration_still_land(self, registered):
        """Hermes delivers to the old callbacks until the new ones are in."""
        exporter, plugin, ctx = registered
        _open_turn(ctx)
        ctx.unload()
        ctx.hooks["post_tool_call"](
            tool_name="bash", args={}, result="ok", task_id="t1", session_id="s1"
        )
        assert _ended_by(exporter) == {"execute_tool bash": None}

    def test_an_idle_unload_shuts_down(self, registered):
        _, plugin, ctx = registered
        ctx.unload()
        assert plugin.pipeline is None
        assert tracer_mod._parked() == {}

    def test_a_changed_config_rebuilds(self, registered, monkeypatch):
        exporter, plugin, ctx = registered
        _open_turn(ctx)
        ctx.unload()
        changed = replace(plugin.config, project_name="other")
        monkeypatch.setattr(tracer_mod, "load_config", lambda: changed)
        _fresh_import()

        fresh = tracer_mod.tracer_for_home()

        assert fresh is not plugin
        assert plugin.pipeline is None
        assert set(_ended_by(exporter).values()) == {"sweep"}
        assert len(exporter.get_finished_spans()) == 3

    def test_changed_plugin_code_rebuilds(self, registered, monkeypatch):
        _, plugin, ctx = registered
        _open_turn(ctx)
        ctx.unload()
        monkeypatch.setattr(tracer_mod, "_code_signature", lambda: "another build")
        _fresh_import()
        assert tracer_mod.tracer_for_home() is not plugin
        assert plugin.pipeline is None

    def test_no_reload_within_the_grace_period_shuts_down(self, registered, monkeypatch):
        exporter, plugin, ctx = registered
        monkeypatch.setattr(tracer_mod, "RELOAD_GRACE_S", 0.05)
        _open_turn(ctx)
        ctx.unload()
        deadline = time.monotonic() + 5
        while plugin.pipeline is not None and time.monotonic() < deadline:
            time.sleep(0.01)
        assert plugin.pipeline is None
        assert tracer_mod._parked() == {}
        assert {
            s.attributes.get("hermes.span.sweep_reason") for s in exporter.get_finished_spans()
        } == {"shutdown"}

    def test_shutdown_while_parked_leaves_the_table(self, registered):
        _, plugin, ctx = registered
        _open_turn(ctx)
        ctx.unload()
        timer = plugin._release_timer
        assert timer is not None and tracer_mod._parked()
        plugin.shutdown()
        assert tracer_mod._parked() == {} and plugin._release_timer is None
        timer.join(1)
        assert not timer.is_alive()
