"""Upgrading a 1.x configuration to 2.x keeps what the user chose.

2.0 renamed the local store's settings. Someone who had switched local
recording off, or capped how much it keeps, must find the same thing after the
upgrade: the 1.x spelling keeps its effect, and the 2.0 spelling wins when both
are written. The cases are the ones a reviewer of the 2.0 release asked for:
recording disabled, short retention, and explicit 2.0 overrides.
"""

from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

from hermes_otel import local_store, query_cli
from hermes_otel import plugin_config as pc
from hermes_otel.plugin_config import HermesOtelConfig

REPO = Path(__file__).resolve().parents[2]
DEFAULTS = HermesOtelConfig()


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    monkeypatch.setattr(pc, "_RENAMED_WARNED", set())
    monkeypatch.setattr(local_store, "_OLD_STORE_WARNED", set())
    for name in list(pc.RENAMED_ENV) + list(pc.RENAMED_ENV.values()):
        monkeypatch.delenv(name, raising=False)


def _load(tmp_path, text):
    f = tmp_path / "hermes_otel.yaml"
    f.write_text(textwrap.dedent(text), encoding="utf-8")
    return pc.load_config(path=f)


class TestRecordingDisabled:
    @pytest.mark.parametrize(
        "text",
        ["dashboard_live: false\n", "dashboard:\n  live: false\n", "dashboard_live: 'no'\n"],
    )
    def test_a_1x_opt_out_in_the_file_stays_off(self, tmp_path, text):
        cfg = _load(tmp_path, text)
        assert cfg.local_store_enabled is False
        assert cfg.local_store_writes() is False

    @pytest.mark.parametrize("value", ["false", "0", "no", "off"])
    def test_a_1x_opt_out_in_the_environment_stays_off(self, tmp_path, monkeypatch, value):
        monkeypatch.setenv("HERMES_OTEL_DASHBOARD_LIVE", value)
        cfg = pc.load_config(path=tmp_path / "absent.yaml")
        assert cfg.local_store_enabled is False

    def test_the_1x_environment_opt_out_beats_a_file_that_enables(self, tmp_path, monkeypatch):
        # the environment wins over the file in 1.x and in 2.x
        monkeypatch.setenv("HERMES_OTEL_DASHBOARD_LIVE", "false")
        assert _load(tmp_path, "local_store: true\n").local_store_enabled is False

    def test_the_settings_report_says_where_the_value_came_from(self, tmp_path, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_DASHBOARD_LIVE", "false")
        _, sources = pc.load_config_with_sources(tmp_path / "absent.yaml", warn=False)
        src = sources["local_store_enabled"]
        assert src.source == "env" and src.env_var == "HERMES_OTEL_DASHBOARD_LIVE"


class TestShortRetention:
    def test_1x_limits_in_the_file_are_kept(self, tmp_path):
        cfg = _load(
            tmp_path,
            """
            dashboard_live_max_spans: 50
            dashboard_live_retention_hours: 1
            log_live_min_level: ERROR
            """,
        )
        assert cfg.local_store_max_rows == 50
        assert cfg.local_store_retention_hours == 1.0
        assert cfg.local_store_log_min_level == "ERROR"

    def test_the_nested_1x_spellings_are_kept(self, tmp_path):
        cfg = _load(
            tmp_path,
            """
            dashboard:
              live_max_spans: 20
              live_retention_hours: 0.5
            logs:
              live_min_level: WARNING
            """,
        )
        assert cfg.local_store_max_rows == 20
        assert cfg.local_store_retention_hours == 0.5
        assert cfg.local_store_log_min_level == "WARNING"

    def test_1x_limits_in_the_environment_are_kept(self, tmp_path, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_DASHBOARD_LIVE_MAX_SPANS", "25")
        monkeypatch.setenv("HERMES_OTEL_DASHBOARD_LIVE_RETENTION_HOURS", "2")
        monkeypatch.setenv("HERMES_OTEL_LOG_LIVE_MIN_LEVEL", "error")
        cfg = pc.load_config(path=tmp_path / "absent.yaml")
        assert cfg.local_store_max_rows == 25
        assert cfg.local_store_retention_hours == 2.0
        assert cfg.local_store_log_min_level == "ERROR"

    def test_the_1x_custom_path_is_kept(self, tmp_path, monkeypatch):
        chosen = tmp_path / "vault" / "otel.db"
        monkeypatch.setenv("HERMES_OTEL_LIVE_DB", str(chosen))
        cfg = pc.load_config(path=tmp_path / "absent.yaml")
        assert cfg.local_store_path == str(chosen)
        assert local_store.store_path_in_use() == str(chosen)

    def test_an_unusable_1x_value_falls_back_to_the_default_not_to_more(self, tmp_path):
        cfg = _load(tmp_path, "dashboard_live_max_spans: many\n")
        assert cfg.local_store_max_rows == DEFAULTS.local_store_max_rows


class TestExplicit2xOverrides:
    def test_the_2x_block_wins_over_the_1x_keys(self, tmp_path):
        cfg = _load(
            tmp_path,
            """
            dashboard_live: false
            dashboard_live_max_spans: 50
            dashboard_live_retention_hours: 1
            local_store:
              enabled: true
              max_rows: 300
              retention_hours: 12
            """,
        )
        assert cfg.local_store_enabled is True
        assert cfg.local_store_max_rows == 300
        assert cfg.local_store_retention_hours == 12.0

    def test_only_the_2x_keys_that_are_written_win(self, tmp_path):
        cfg = _load(
            tmp_path,
            """
            dashboard_live: false
            dashboard_live_max_spans: 50
            local_store:
              max_rows: 300
            """,
        )
        assert cfg.local_store_enabled is False  # nothing in 2.x replaced the opt-out
        assert cfg.local_store_max_rows == 300

    def test_the_bare_2x_switch_wins(self, tmp_path):
        assert _load(tmp_path, "dashboard_live: false\nlocal_store: true\n").local_store_enabled
        cfg = _load(tmp_path, "dashboard_live: true\nlocal_store: false\n")
        assert cfg.local_store_enabled is False

    def test_the_2x_variable_wins_over_the_1x_variable(self, tmp_path, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_DASHBOARD_LIVE", "false")
        monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_ENABLED", "true")
        monkeypatch.setenv("HERMES_OTEL_DASHBOARD_LIVE_RETENTION_HOURS", "1")
        monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_RETENTION_HOURS", "48")
        monkeypatch.setenv("HERMES_OTEL_LIVE_DB", str(tmp_path / "old.db"))
        monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_PATH", str(tmp_path / "new.db"))
        cfg = pc.load_config(path=tmp_path / "absent.yaml")
        assert cfg.local_store_enabled is True
        assert cfg.local_store_retention_hours == 48.0
        assert cfg.local_store_path == str(tmp_path / "new.db")

    def test_a_2x_only_file_is_unchanged(self, tmp_path):
        cfg = _load(tmp_path, "local_store:\n  enabled: false\n  max_rows: 77\n")
        assert cfg.local_store_enabled is False and cfg.local_store_max_rows == 77

    def test_no_settings_at_all_keeps_the_2x_defaults(self, tmp_path):
        cfg = pc.load_config(path=tmp_path / "absent.yaml")
        assert cfg.local_store_enabled is DEFAULTS.local_store_enabled
        assert cfg.local_store_max_rows == DEFAULTS.local_store_max_rows
        assert cfg.local_store_retention_hours == DEFAULTS.local_store_retention_hours


# ── a real plugin start in a home that carries a 1.x file ───────────────────

_TURN = """
import json, logging, sys
logging.basicConfig(level=logging.WARNING, stream=sys.stderr)  # Hermes configures logging; do the same
from hermes_otel.tracer import get_tracer
from hermes_otel import local_store_registry as reg
t = get_tracer()
t.init()
for i in range(40):
    t.start_span(f"hermes.turn", f"k{i}", "general", {"input.value": "secret prompt"}, f"s{i}")
    t.end_span(f"k{i}", {}, None, None)
store = reg._LOCAL_STORE
t.shutdown()
print(json.dumps({
    "enabled": t.config.local_store_enabled,
    "max_rows": getattr(store, "max_rows", None),
    "retention_ns": getattr(store, "retention_ns", None),
    "db_path": str(getattr(store, "db_path", "")) if store else None,
}))
"""


def _start_plugin(home: Path, yaml_text: str, env: dict):
    home.mkdir(parents=True, exist_ok=True)
    (home / "hermes_otel.yaml").write_text(textwrap.dedent(yaml_text), encoding="utf-8")
    clean = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith(("HERMES_OTEL_", "OTEL_", "HERMES_HOME"))
    }
    clean.update({"HERMES_HOME": str(home), "PYTHONPATH": str(REPO), **env})
    done = subprocess.run(
        [sys.executable, "-c", _TURN], env=clean, capture_output=True, text=True, timeout=120
    )
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1]), done.stderr


def _files(home: Path):
    return sorted(p.name for p in home.iterdir() if p.name.startswith("hermes_otel_"))


class TestARealStartWithA1xHome:
    def test_recording_stays_off_and_no_store_file_appears(self, tmp_path):
        state, _ = _start_plugin(tmp_path / "home", "dashboard_live: false\n", {})
        assert state["enabled"] is False
        assert _files(tmp_path / "home") == []

    def test_recording_stays_off_from_the_environment(self, tmp_path):
        state, _ = _start_plugin(tmp_path / "home", "", {"HERMES_OTEL_DASHBOARD_LIVE": "false"})
        assert state["enabled"] is False
        assert _files(tmp_path / "home") == []

    def test_short_retention_reaches_the_store(self, tmp_path):
        state, _ = _start_plugin(
            tmp_path / "home",
            "dashboard_live_max_spans: 15\ndashboard_live_retention_hours: 1\n",
            {},
        )
        assert state["max_rows"] == 15
        assert state["retention_ns"] == int(3600 * 1e9)
        assert "hermes_otel_local.db" in _files(tmp_path / "home")

    def test_the_1x_custom_path_is_where_2x_writes(self, tmp_path):
        chosen = tmp_path / "vault" / "otel.db"
        chosen.parent.mkdir()
        state, _ = _start_plugin(tmp_path / "home", "", {"HERMES_OTEL_LIVE_DB": str(chosen)})
        assert state["db_path"] == str(chosen) and chosen.is_file()
        assert _files(tmp_path / "home") == []

    def test_an_explicit_2x_switch_turns_recording_back_on(self, tmp_path):
        state, _ = _start_plugin(
            tmp_path / "home", "dashboard_live: false\nlocal_store:\n  enabled: true\n", {}
        )
        assert state["enabled"] is True
        assert "hermes_otel_local.db" in _files(tmp_path / "home")

    def test_a_leftover_1x_database_is_named_and_left_alone(self, tmp_path):
        home = tmp_path / "home"
        home.mkdir()
        (home / "hermes_otel_live.db").write_bytes(b"1.x rows")
        _, err = _start_plugin(home, "", {})
        assert str(home / "hermes_otel_live.db") in err and "old-store --delete" in err
        assert (home / "hermes_otel_live.db").read_bytes() == b"1.x rows"


# ── the retired 1.x database ────────────────────────────────────────────────


def _cli(monkeypatch, home, *argv):
    monkeypatch.setenv("HERMES_HOME", str(home))
    out, err = io.StringIO(), io.StringIO()
    code = query_cli.main(["old-store", *argv], out=out, err=err)
    return code, out.getvalue(), err.getvalue()


class TestOldStoreCommand:
    @pytest.fixture
    def home(self, tmp_path):
        home = tmp_path / "home"
        home.mkdir()
        return home

    def _old(self, where: Path) -> Path:
        where.write_bytes(b"x" * 10)
        Path(str(where) + "-wal").write_bytes(b"y" * 5)
        Path(str(where) + "-shm").write_bytes(b"z" * 2)
        return where

    def test_it_finds_the_default_file_and_counts_its_sidecars(self, home, monkeypatch):
        old = self._old(home / "hermes_otel_live.db")
        code, out, _ = _cli(monkeypatch, home, "--json")
        found = json.loads(out)
        assert code == 0 and found["deleted"] == []
        assert [(f["path"], f["bytes"]) for f in found["files"]] == [(str(old), 17)]

    def test_listing_deletes_nothing_and_says_how_to(self, home, monkeypatch):
        old = self._old(home / "hermes_otel_live.db")
        code, out, _ = _cli(monkeypatch, home)
        assert code == 0 and str(old) in out and "--delete" in out
        assert old.is_file()

    def test_delete_removes_the_file_and_its_sidecars(self, home, monkeypatch):
        old = self._old(home / "hermes_otel_live.db")
        code, out, _ = _cli(monkeypatch, home, "--delete")
        assert code == 0 and "deleted" in out
        assert not any(Path(str(old) + s).exists() for s in ("", "-wal", "-shm"))

    def test_a_custom_path_is_found_with_the_option(self, home, tmp_path, monkeypatch):
        old = self._old(tmp_path / "vault.db")
        code, out, _ = _cli(monkeypatch, home, "--path", str(old), "--json")
        assert [f["path"] for f in json.loads(out)["files"]] == [str(old)]

    def test_a_custom_path_is_found_from_the_old_variable(self, home, tmp_path, monkeypatch):
        old = self._old(tmp_path / "vault.db")
        monkeypatch.setenv("HERMES_OTEL_LIVE_DB", str(old))
        monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_PATH", str(tmp_path / "new.db"))
        code, out, _ = _cli(monkeypatch, home, "--json")
        assert [f["path"] for f in json.loads(out)["files"]] == [str(old)]

    def test_the_store_in_use_is_never_offered(self, home, tmp_path, monkeypatch):
        in_use = self._old(tmp_path / "vault.db")
        monkeypatch.setenv("HERMES_OTEL_LIVE_DB", str(in_use))  # 2.x writes here
        code, out, _ = _cli(monkeypatch, home, "--delete", "--json")
        assert json.loads(out)["files"] == [] and in_use.is_file()
        code, _, err = _cli(monkeypatch, home, "--delete", "--path", str(in_use))
        assert code == 1 and "not a 1.x file" in err and in_use.is_file()

    def test_nothing_to_find(self, home, monkeypatch):
        code, out, _ = _cli(monkeypatch, home)
        assert code == 0 and "no 1.x store file found" in out


# ── `otel.py status` says what is left from 1.x ─────────────────────────────


class TestStatusUpgradeNotice:
    @pytest.fixture
    def home(self, tmp_path, monkeypatch):
        home = tmp_path / "home"
        home.mkdir()
        monkeypatch.setenv("HERMES_HOME", str(home))
        # the suite redirects the default config locations; name the file
        monkeypatch.setenv("HERMES_OTEL_CONFIG", str(home / "hermes_otel.yaml"))
        return home

    def _status(self, *argv):
        out = io.StringIO()
        assert query_cli.main(["status", *argv], out=out, err=io.StringIO()) == 0
        return out.getvalue()

    def test_a_clean_2x_home_has_no_notice(self, home):
        (home / "hermes_otel.yaml").write_text("local_store:\n  max_rows: 50\n", encoding="utf-8")
        assert "upgrade" not in json.loads(self._status("--json"))
        assert "left from 1.x" not in self._status()

    def test_renamed_settings_and_an_old_store_are_listed(self, home, monkeypatch):
        (home / "hermes_otel.yaml").write_text("dashboard_live: false\n", encoding="utf-8")
        (home / "hermes_otel_live.db").write_bytes(b"x" * 10)
        monkeypatch.setenv("HERMES_OTEL_DASHBOARD_LIVE_RETENTION_HOURS", "1")
        notes = json.loads(self._status("--json"))["upgrade"]
        assert notes["renamed_settings"] == {
            "dashboard_live": "local_store.enabled",
            "HERMES_OTEL_DASHBOARD_LIVE_RETENTION_HOURS": "HERMES_OTEL_LOCAL_STORE_RETENTION_HOURS",
        }
        assert [e["path"] for e in notes["old_stores"]] == [str(home / "hermes_otel_live.db")]
        text = self._status()
        assert "left from 1.x" in text and "dashboard_live still takes effect" in text
        assert "old-store --delete" in text
