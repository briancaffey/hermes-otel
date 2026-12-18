"""One tracer, local store and debug log per Hermes home in one process (#720).

A plugin installed through the ``hermes_agent.plugins`` entry point is imported
once for the process; a multiplexed gateway then registers it once per profile
on that one module. ``tests/integration/test_profile_scopes.py`` runs whole
turns that way; these are the pieces.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from hermes_otel import debug_utils
from hermes_otel import local_store_registry as registry
from hermes_otel import tracer as tracer_mod
from hermes_otel.testing import install_singleton
from hermes_otel.tracer import HermesOTelPlugin


def make_plugin() -> HermesOTelPlugin:
    return HermesOTelPlugin()


@pytest.fixture()
def homes(monkeypatch, tmp_path):
    """Two homes and a switch for which one is in force."""
    current = {"home": tmp_path / "a"}
    for name in ("a", "b"):
        (tmp_path / name).mkdir()
    monkeypatch.setattr(tracer_mod, "resolve_hermes_home", lambda: current["home"])

    def use(name: str) -> Path:
        current["home"] = tmp_path / name
        return current["home"]

    return use


class TestTracerForHome:
    def test_first_home_takes_the_process_tracer(self, homes):
        homes("a")
        first = tracer_mod.tracer_for_home()
        assert first is tracer_mod._tracer is tracer_mod.get_tracer()

    def test_second_home_gets_its_own_and_keeps_it(self, homes):
        homes("a")
        a = tracer_mod.tracer_for_home()
        homes("b")
        b = tracer_mod.tracer_for_home()
        assert b is not a
        assert tracer_mod.tracer_for_home() is b  # a reload of b
        homes("a")
        assert tracer_mod.tracer_for_home() is a
        assert tracer_mod.get_tracer() is a  # unbound callers keep the first

    def test_an_installed_tracer_serves_the_home_that_registers(self, homes):
        plugin = make_plugin()
        install_singleton(plugin)
        homes("b")
        assert tracer_mod.tracer_for_home() is plugin

    def test_a_replaced_singleton_forgets_the_old_homes(self, homes):
        homes("a")
        tracer_mod.tracer_for_home()
        homes("b")
        old_b = tracer_mod.tracer_for_home()
        replacement = make_plugin()
        install_singleton(replacement)
        assert tracer_mod.tracer_for_home() is replacement
        assert old_b not in tracer_mod._tracers.values()

    def test_one_key_however_the_path_is_spelled(self, homes, tmp_path, monkeypatch):
        homes("a")
        a = tracer_mod.tracer_for_home()
        monkeypatch.setattr(tracer_mod, "resolve_hermes_home", lambda: tmp_path / "b" / ".." / "a")
        assert tracer_mod.tracer_for_home() is a


class TestBindTracer:
    def test_the_hook_sees_its_tracer_and_nothing_stays_bound(self):
        mine, default = make_plugin(), make_plugin()
        install_singleton(default)
        seen = []

        def hook(x, *, y=None):
            seen.append((tracer_mod.get_tracer(), tracer_mod.bound_tracer(), x, y))
            return "result"

        bound = tracer_mod.bind_tracer(mine, hook)
        assert bound(1, y=2) == "result"
        assert seen == [(mine, mine, 1, 2)]
        assert tracer_mod.bound_tracer() is None and tracer_mod.get_tracer() is default
        assert bound.__name__ == "hook" and bound.__wrapped__ is hook

    def test_unbound_after_the_hook_raises(self):
        def hook():
            raise RuntimeError("boom")

        with pytest.raises(RuntimeError):
            tracer_mod.bind_tracer(make_plugin(), hook)()
        assert tracer_mod.bound_tracer() is None

    def test_a_hook_calling_another_profiles_hook_restores_its_own(self):
        a, b = make_plugin(), make_plugin()
        order = []
        inner = tracer_mod.bind_tracer(b, lambda: order.append(tracer_mod.get_tracer()))

        def outer():
            inner()
            order.append(tracer_mod.get_tracer())

        tracer_mod.bind_tracer(a, outer)()
        assert order == [b, a]


class TestWriterForHome:
    @pytest.fixture()
    def db_for(self, monkeypatch, tmp_path):
        current = {"path": str(tmp_path / "a.db")}
        monkeypatch.setattr(registry, "_home_db_path", lambda: current["path"])
        monkeypatch.setattr(registry._ls, "_default_db_path", lambda: current["path"])

        def use(name: str) -> str:
            current["path"] = str(tmp_path / f"{name}.db")
            return current["path"]

        return use

    def test_each_home_writes_to_its_own_file(self, db_for):
        a = registry.get_writer_for_home()
        assert a is registry.get_local_store() and a.db_path == db_for("a")
        path_b = db_for("b")
        b = registry.get_writer_for_home()
        assert b is not a and b.db_path == path_b
        assert registry.get_writer_for_home() is b
        # the dashboard's per-home reader is the same object, not a second connection
        assert registry.get_local_store_for_home() is b
        db_for("a")
        assert registry.get_writer_for_home() is a

    def test_reader_eviction_never_closes_a_writer(self, db_for, monkeypatch, tmp_path):
        registry.get_writer_for_home()
        path_b = db_for("b")
        b = registry.get_writer_for_home()
        monkeypatch.setattr(registry, "MAX_READERS", 0)
        db_for("c")
        registry.get_local_store_for_home()  # a reader for a third home: evicts readers only
        assert registry._STORES_BY_PATH.get(path_b) is b
        b.add_metric("m", 1, {}, 1)  # still open
        b.flush()

    def test_release_forgets_the_writer(self, db_for):
        registry.get_writer_for_home()
        path_b = db_for("b")
        b = registry.get_writer_for_home()
        assert registry.release_local_store(b) is True
        assert path_b not in registry._STORES_BY_PATH and path_b not in registry._WRITER_PATHS
        assert registry.get_writer_for_home() is not b


class TestDebugLogPath:
    @pytest.fixture(autouse=True)
    def _debug_on(self, monkeypatch, tmp_path):
        monkeypatch.setattr(debug_utils, "_DEBUG_ENABLED", True)
        monkeypatch.setattr(debug_utils, "_debug_files", {})
        monkeypatch.setattr(debug_utils, "_first_debug_path", None)
        monkeypatch.setenv("HERMES_HOME", str(tmp_path / "root"))
        yield
        debug_utils.close_debug_log()

    def _log(self, home: Path) -> Path:
        return home / "plugins" / "hermes_otel" / "debug.log"

    def test_a_bound_hook_logs_to_its_tracers_home(self, tmp_path):
        plugin = make_plugin()
        plugin.hermes_home = tmp_path / "profiles" / "b"
        tracer_mod.bind_tracer(plugin, lambda: debug_utils.debug_log("from b"))()
        assert self._log(plugin.hermes_home).read_text(encoding="utf-8") == "from b\n"
        assert not self._log(tmp_path / "root").exists()

    def test_an_unscoped_line_goes_to_the_first_home_logged_for(self, tmp_path, monkeypatch):
        import hermes_otel.hermes_home as home_mod

        scoped = tmp_path / "root" / "profiles" / "a"
        monkeypatch.setattr(home_mod, "resolve_hermes_home", lambda: scoped)
        debug_utils.debug_log("in a's scope")
        monkeypatch.setattr(home_mod, "resolve_hermes_home", lambda: tmp_path / "root")
        debug_utils.debug_log("from a background thread")
        assert (
            self._log(scoped).read_text(encoding="utf-8")
            == "in a's scope\nfrom a background thread\n"
        )
        assert not self._log(tmp_path / "root").exists()

    def test_a_single_home_process_logs_to_that_home(self, tmp_path):
        debug_utils.debug_log("one")
        assert self._log(tmp_path / "root").read_text(encoding="utf-8") == "one\n"
