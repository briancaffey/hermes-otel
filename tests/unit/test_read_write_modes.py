"""Read and write modes (2.0): the pure rule, the config surface, the
exporter's per-signal decision and the readers' gate."""

from __future__ import annotations

import logging

import pytest

from hermes_otel import modes
from hermes_otel import plugin_config as pc
from hermes_otel.backend_config import BackendConfig, coerce_backends
from hermes_otel.backends import signal_modes, signals_for
from hermes_otel.plugin_config import HermesOtelConfig


class TestParse:
    @pytest.mark.parametrize(
        "raw,expected",
        [
            ("read_write", "read_write"),
            ("Read-Only", "read_only"),
            ("ro", "read_only"),
            ("wo", "write_only"),
            ("rw", "read_write"),
            ("off", "off"),
            ("false", "off"),
            (False, "off"),
            ("nonsense", None),
            (True, None),
            (1, None),
            (None, None),
        ],
    )
    def test_parse_mode(self, raw, expected):
        assert modes.parse_mode(raw) == expected

    @pytest.mark.parametrize("raw", [True, "true", "On", "yes", "inherit"])
    def test_true_inherits(self, raw):
        assert modes.inherits(raw)

    @pytest.mark.parametrize("raw", [False, None, "off", "read_only", 1])
    def test_other_values_do_not_inherit(self, raw):
        assert not modes.inherits(raw)

    def test_reads_and_writes(self):
        assert modes.writes("read_write") and modes.reads("read_write")
        assert modes.writes("write_only") and not modes.reads("write_only")
        assert not modes.writes("read_only") and modes.reads("read_only")
        assert not modes.writes("off") and not modes.reads("off")


class TestSignalRule:
    @pytest.mark.parametrize("base", ["read_write", "write_only", "read_only"])
    def test_false_is_off(self, base):
        """``logs: false`` and YAML's bare ``logs: off`` mean what they say:
        neither exported nor read."""
        assert modes.signal_mode(base, False) == "off"
        assert modes.signal_mode(base, "false") == "off"

    @pytest.mark.parametrize("base", ["read_write", "write_only", "read_only"])
    def test_true_inherits_the_entry_mode(self, base):
        assert modes.signal_mode(base, True) == base
        assert modes.signal_mode(base, "on") == base

    def test_a_mode_string_replaces_the_entry_mode(self):
        assert modes.signal_mode("read_only", "write_only") == "write_only"
        assert modes.signal_mode("read_write", "off") == "off"

    def test_true_and_mappings_keep_the_entry_mode(self):
        assert modes.signal_mode("read_only", True) == "read_only"
        assert modes.signal_mode("read_write", {"level": "INFO"}) == "read_write"

    def test_type_preset_turns_an_inherited_write_into_a_read(self):
        out = modes.entry_modes(None, {}, "read_write", {"traces": True, "metrics": False})
        assert out == {"traces": "read_write", "metrics": "read_only", "logs": "read_write"}

    def test_an_explicit_write_beats_the_type_preset(self):
        out = modes.entry_modes(None, {"metrics": True}, None, {"metrics": False})
        assert out["metrics"] == "read_write"

    def test_entry_mode_beats_the_top_level(self):
        assert modes.entry_modes("write_only", {}, "read_only")["traces"] == "write_only"

    def test_overall(self):
        assert modes.overall({"traces": "read_only", "metrics": "off"}) == "read_only"
        assert modes.overall({"traces": "read_only", "metrics": "read_write"}) == "mixed"
        assert modes.overall({"traces": "off"}) == "off"


class TestBackendEntries:
    def test_signals_mapping_and_entry_mode_parse(self):
        (bc,) = coerce_backends(
            [
                {
                    "type": "openobserve",
                    "endpoint": "http://localhost:5080/api/default/v1/traces",
                    "mode": "read_only",
                    "signals": {"metrics": "write_only", "logs": "off"},
                }
            ]
        )
        assert bc.mode == "read_only"
        assert (bc.metrics_mode, bc.logs_mode) == ("write_only", "off")

    def test_an_invalid_entry_mode_warns_and_falls_back(self, caplog):
        with caplog.at_level(logging.WARNING, logger="hermes_otel"):
            (bc,) = coerce_backends([{"type": "jaeger", "mode": "sometimes"}])
        assert bc.mode is None
        assert "sometimes" in caplog.text

    def test_exporter_writes_only_writing_signals(self):
        bc = BackendConfig(
            type="openobserve",
            endpoint="http://localhost:5080/api/default/v1/traces",
            mode="read_only",
            metrics_mode="write_only",
        )
        assert signals_for(bc) == {"traces": False, "metrics": True, "logs": False}
        assert signal_modes(bc)["traces"] == "read_only"

    def test_top_level_mode_is_the_default(self):
        bc = BackendConfig(type="jaeger", endpoint="http://localhost:4318/v1/traces")
        assert signals_for(bc, "read_only") == {"traces": False, "metrics": False, "logs": False}
        assert signals_for(bc, "write_only")["traces"] is True


class TestConfigSurface:
    def test_top_level_mode_from_yaml_and_env(self, tmp_path, monkeypatch):
        f = tmp_path / "hermes_otel.yaml"
        f.write_text("mode: write_only\n", encoding="utf-8")
        assert pc.load_config(path=f).mode == "write_only"
        monkeypatch.setenv("HERMES_OTEL_MODE", "ro")
        assert pc.load_config(path=f).mode == "read_only"

    @pytest.mark.parametrize(
        "text,expected",
        [("off", "off"), ("false", "off"), ("on", "read_write"), ("true", "read_write")],
    )
    def test_bare_booleans_at_the_top_level(self, tmp_path, text, expected):
        f = tmp_path / "hermes_otel.yaml"
        f.write_text(f"mode: {text}\n", encoding="utf-8")
        assert pc.load_config(path=f).mode == expected

    @pytest.mark.parametrize("env,expected", [("false", "off"), ("on", "read_write")])
    def test_boolean_words_in_the_env(self, tmp_path, monkeypatch, env, expected):
        monkeypatch.setenv("HERMES_OTEL_MODE", env)
        assert pc.load_config(path=tmp_path / "none.yaml").mode == expected

    @pytest.mark.parametrize(
        "text,expected",
        [("off", "off"), ("false", "off"), ("on", "write_only"), ("true", "write_only")],
    )
    def test_bare_booleans_in_the_local_store_block(self, tmp_path, text, expected):
        f = tmp_path / "hermes_otel.yaml"
        f.write_text(f"mode: write_only\nlocal_store:\n  mode: {text}\n", encoding="utf-8")
        cfg = pc.load_config(path=f)
        assert cfg.local_store_effective_mode() == expected

    def test_top_level_off_writes_and_reads_nothing(self):
        cfg = HermesOtelConfig(mode="off")
        bc = BackendConfig(type="jaeger", endpoint="http://localhost:4318/v1/traces")
        assert set(signal_modes(bc, cfg.mode).values()) == {"off"}
        assert not cfg.local_store_writes() and not cfg.local_store_reads()

    @pytest.mark.parametrize(
        "text,expected", [("off", "off"), ("false", "off"), ("on", "read_only")]
    )
    def test_bare_booleans_on_a_backend_entry(self, text, expected, caplog):
        import yaml

        raw = yaml.safe_load(
            f"- {{type: jaeger, endpoint: 'http://localhost:4318/v1/traces', mode: {text}}}"
        )
        with caplog.at_level(logging.WARNING, logger="hermes_otel"):
            (bc,) = coerce_backends(raw)
        assert set(signal_modes(bc, "read_only").values()) == {expected}
        assert "is not one of" not in caplog.text

    @pytest.mark.parametrize("text", ["off", "false"])
    def test_bare_off_on_a_signal_is_off(self, text):
        import yaml

        raw = yaml.safe_load(
            f"- {{type: jaeger, endpoint: 'http://localhost:4318/v1/traces', traces: {text}}}"
        )
        (bc,) = coerce_backends(raw)
        assert signal_modes(bc)["traces"] == "off"

    def test_local_store_mode_follows_the_top_level(self):
        cfg = HermesOtelConfig(mode="write_only")
        assert cfg.local_store_effective_mode() == "write_only"
        assert cfg.local_store_writes() and not cfg.local_store_reads()

    def test_local_store_mode_overrides(self):
        cfg = HermesOtelConfig(mode="write_only", local_store_mode="read_only")
        assert cfg.local_store_effective_mode() == "read_only"
        assert not cfg.local_store_writes() and cfg.local_store_reads()

    def test_a_disabled_local_store_is_off(self):
        cfg = HermesOtelConfig(local_store_enabled=False)
        assert cfg.local_store_effective_mode() == "off"
        assert not cfg.local_store_reads()


class TestDashboardReaders:
    @pytest.fixture
    def home(self, tmp_path, monkeypatch):
        from hermes_otel.dashboard import backends as db

        monkeypatch.setenv("HERMES_HOME", str(tmp_path))
        monkeypatch.setenv(pc.CONFIG_PATH_ENV, str(tmp_path / "hermes_otel.yaml"))
        monkeypatch.delenv("HERMES_OTEL_MODE", raising=False)
        monkeypatch.delenv("HERMES_OTEL_RELAY_CONFIG", raising=False)
        db.clear_caches()
        yield tmp_path
        db.clear_caches()

    def test_write_only_entries_are_not_read(self, home):
        from hermes_otel.dashboard import backends as db

        (home / "hermes_otel.yaml").write_text(
            "backends:\n"
            "  - {type: jaeger, name: out, endpoint: 'http://localhost:4318/v1/traces', mode: write_only}\n"
            "  - {type: phoenix, name: in, endpoint: 'http://localhost:6006/v1/traces', mode: read_only}\n",
            encoding="utf-8",
        )
        _path, backends, _pin = db.load_config()
        by_name = {b["name"]: b for b in backends}
        assert db.readable(by_name["in"]) and not db.readable(by_name["out"])
        assert db.entry_modes(by_name["in"])["traces"] == "read_only"

    @pytest.mark.parametrize("value", [False, "false", "off"])
    def test_false_signal_is_neither_read_nor_written(self, home, value):
        from hermes_otel.dashboard import backends as db

        entry = {"type": "jaeger", "endpoint": "http://localhost:4318/v1/traces", "traces": value}
        assert db.entry_modes(entry)["traces"] == "off"
        assert not db.readable(entry)

    @pytest.mark.parametrize("value", [True, "true", "on"])
    def test_true_signal_inherits(self, home, value):
        from hermes_otel.dashboard import backends as db

        entry = {"type": "jaeger", "mode": "read_only", "traces": value}
        assert db.entry_modes(entry)["traces"] == "read_only"

    def test_top_level_mode_from_the_file(self, home):
        from hermes_otel.dashboard import backends as db

        (home / "hermes_otel.yaml").write_text("mode: write_only\n", encoding="utf-8")
        assert db.default_mode() == "write_only"
        assert not db.readable({"type": "jaeger"})


class TestRenamedKeys:
    @pytest.fixture(autouse=True)
    def _fresh(self, monkeypatch):
        monkeypatch.setattr(pc, "_RENAMED_WARNED", set())
        for old in pc.RENAMED_ENV:
            monkeypatch.delenv(old, raising=False)

    @pytest.mark.parametrize(
        "yaml_text,old,new",
        [
            ("dashboard_live: false\n", "dashboard_live", "local_store.enabled"),
            ("dashboard_live_max_spans: 50\n", "dashboard_live_max_spans", "local_store.max_rows"),
            ("dashboard:\n  live: false\n", "dashboard.live", "local_store.enabled"),
            (
                "logs:\n  live_min_level: ERROR\n",
                "logs.live_min_level",
                "local_store.log_min_level",
            ),
        ],
    )
    def test_old_key_warns_once_and_is_ignored(self, tmp_path, caplog, yaml_text, old, new):
        f = tmp_path / "hermes_otel.yaml"
        f.write_text(yaml_text, encoding="utf-8")
        with caplog.at_level(logging.WARNING, logger="hermes_otel"):
            cfg = pc.load_config(path=f)
            pc.load_config(path=f)
        hits = [r.getMessage() for r in caplog.records if old in r.getMessage()]
        assert len(hits) == 1 and new in hits[0]
        defaults = HermesOtelConfig()
        assert cfg.local_store_enabled == defaults.local_store_enabled
        assert cfg.local_store_max_rows == defaults.local_store_max_rows
        assert cfg.local_store_log_min_level == defaults.local_store_log_min_level

    def test_old_env_var_warns_and_is_ignored(self, tmp_path, caplog, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_LIVE_DB", str(tmp_path / "old.db"))
        monkeypatch.setenv("HERMES_OTEL_DASHBOARD_LIVE", "false")
        with caplog.at_level(logging.WARNING, logger="hermes_otel"):
            cfg = pc.load_config(path=tmp_path / "absent.yaml")
        assert cfg.local_store_enabled is True and cfg.local_store_path == ""
        text = caplog.text
        assert "HERMES_OTEL_LIVE_DB" in text and "HERMES_OTEL_LOCAL_STORE_PATH" in text
        assert "HERMES_OTEL_DASHBOARD_LIVE" in text and "HERMES_OTEL_LOCAL_STORE_ENABLED" in text

    def test_local_store_block_and_false_shorthand(self, tmp_path):
        f = tmp_path / "hermes_otel.yaml"
        f.write_text(
            "local_store:\n  path: /tmp/x.db\n  max_rows: 50\n  retention_hours: 1\n"
            "  mode: read_only\n  log_min_level: warning\n",
            encoding="utf-8",
        )
        cfg = pc.load_config(path=f)
        assert (cfg.local_store_path, cfg.local_store_max_rows) == ("/tmp/x.db", 50)
        assert cfg.local_store_retention_hours == 1.0
        assert cfg.local_store_mode == "read_only"
        assert cfg.local_store_log_min_level == "WARNING"
        f.write_text("local_store: false\n", encoding="utf-8")
        assert pc.load_config(path=f).local_store_enabled is False


class TestCliAndMcpReaders:
    @pytest.fixture
    def cfg_file(self, tmp_path, monkeypatch):
        from hermes_otel.dashboard import backends as db

        path = tmp_path / "hermes_otel.yaml"
        monkeypatch.setenv("HERMES_HOME", str(tmp_path))
        monkeypatch.setenv(pc.CONFIG_PATH_ENV, str(path))
        for var in ("HERMES_OTEL_MODE", "HERMES_OTEL_RELAY_CONFIG", "HERMES_OTEL_LOCAL_STORE_PATH"):
            monkeypatch.delenv(var, raising=False)
        for name in ("ENABLED", "MODE", "MAX_ROWS", "RETENTION_HOURS", "LOG_MIN_LEVEL"):
            monkeypatch.delenv(f"HERMES_OTEL_LOCAL_STORE_{name}", raising=False)
        db.clear_caches()
        yield path
        db.clear_caches()

    def _args(self, **kw):
        import argparse

        return argparse.Namespace(**{"source": None, "db": None, **kw})

    def test_source_live_names_its_replacement(self, cfg_file):
        from hermes_otel.query_sources import CliError, resolve_source

        with pytest.raises(CliError, match="--source local"):
            resolve_source(self._args(source="live"))

    def test_a_write_only_local_store_is_not_read(self, cfg_file):
        from hermes_otel.query_sources import CliError, resolve_source

        cfg_file.write_text("local_store:\n  mode: write_only\n", encoding="utf-8")
        with pytest.raises(CliError, match="write_only"):
            resolve_source(self._args())

    def test_db_bypasses_the_mode_and_opens_read_only(self, cfg_file, tmp_path):
        from hermes_otel.local_store import LocalStore
        from hermes_otel.query_sources import resolve_source

        path = tmp_path / "x.db"
        LocalStore(db_path=str(path)).close()
        cfg_file.write_text("local_store: false\n", encoding="utf-8")
        src = resolve_source(self._args(db=str(path)))
        assert src.store.read_only is True
        src.store.close()

    def test_a_write_only_backend_is_refused_by_name(self, cfg_file):
        from hermes_otel.query_sources import CliError, resolve_source

        cfg_file.write_text(
            "backends:\n  - {type: jaeger, name: out, endpoint: 'http://localhost:4318/v1/traces',"
            " query_port: 16686, mode: write_only}\n",
            encoding="utf-8",
        )
        with pytest.raises(CliError, match="not readable"):
            resolve_source(self._args(source="out"))

    def test_mcp_config_skips_an_entry_whose_traces_are_not_read(self, cfg_file):
        from hermes_otel import mcp_config

        result = mcp_config.query_target(
            {"type": "jaeger", "endpoint": "http://localhost:4318/v1/traces", "mode": "write_only"}
        )
        assert isinstance(result, mcp_config.NotQueryable)
        assert "write_only" in result.reason
