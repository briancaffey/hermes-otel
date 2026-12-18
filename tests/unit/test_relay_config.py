"""``relay_config``: NeMo Relay's OTLP exporters as read_only backends (2.0).

The TOML here is the shape of the working Relay config in
``experiments/nemo-relay/relay-plugins.example.toml``.
"""

from __future__ import annotations

import base64
import sys

import pytest

from hermes_otel import relay_config as rc

pytestmark = pytest.mark.skipif(sys.version_info < (3, 11), reason="tomllib needs 3.11")

RELAY_TOML = """
[[components]]
kind = "observability"
enabled = true

[components.config.opentelemetry]
enabled = true

[[components.config.opentelemetry.endpoints]]
type = "openinference"
endpoint = "http://localhost:6006/v1/traces"
transport = "http_binary"
service_name = "nemo-relay-arm"
[components.config.opentelemetry.endpoints.resource_attributes]
"openinference.project.name" = "cmp-nemo-relay"

[[components.config.opentelemetry.endpoints]]
type = "gen_ai"
endpoint = "http://localhost:5080/api/default/v1/traces"
transport = "http_binary"
service_name = "nemo-relay-arm"
[components.config.opentelemetry.endpoints.header_env]
"Authorization" = "OO_BASIC_TEST"
[components.config.opentelemetry.endpoints.headers]
"stream-name" = "nemorelay"

[[components.config.opentelemetry.endpoints]]
type = "gen_ai"
endpoint = "http://localhost:4318/v1/traces"
"""


@pytest.fixture
def relay_file(tmp_path, monkeypatch):
    path = tmp_path / "relay-plugins.toml"
    path.write_text(RELAY_TOML, encoding="utf-8")
    monkeypatch.setenv(
        "OO_BASIC_TEST", "Basic " + base64.b64encode(b"root@example.com:pw").decode()
    )
    return path


class TestInferType:
    @pytest.mark.parametrize(
        "endpoint,expected",
        [
            ("http://localhost:6006/v1/traces", "phoenix"),
            ("http://phoenix.lan/api/default/v1/traces", "openobserve"),
            ("http://localhost:5080/v1/traces", "openobserve"),
            ("https://cloud.langfuse.com/api/public/otel/v1/traces", "langfuse"),
            ("http://localhost:14318/v1/traces", "uptrace"),
            ("http://localhost:4318/v1/traces", None),
            ("not a url", None),
        ],
    )
    def test_infer(self, endpoint, expected):
        assert rc.infer_type(endpoint) == expected


class TestEntries:
    def test_entries_are_read_only_with_credentials_resolved(self, relay_file):
        entries, report = rc.entries_from_file(relay_file)
        by_type = {e["type"]: e for e in entries}
        assert set(by_type) == {"phoenix", "openobserve"}
        assert all(e["mode"] == "read_only" for e in entries)
        assert by_type["phoenix"]["project_name"] == "cmp-nemo-relay"
        assert by_type["phoenix"]["service_name"] == "nemo-relay-arm"
        oo = by_type["openobserve"]
        assert (oo["user"], oo["password"], oo["stream_name"]) == (
            "root@example.com",
            "pw",
            "nemorelay",
        )
        assert "headers" not in oo  # both headers were turned into adapter settings

    def test_report_names_the_endpoint_whose_type_is_unknown_and_holds_no_secret(self, relay_file):
        _entries, report = rc.entries_from_file(relay_file)
        unknown = [r for r in report if r["type"] is None]
        assert len(unknown) == 1 and "type not inferred" in unknown[0]["note"]
        assert "pw" not in repr(report) and "Basic" not in repr(report)

    def test_a_missing_header_variable_is_reported(self, relay_file, monkeypatch):
        monkeypatch.delenv("OO_BASIC_TEST")
        _entries, report = rc.entries_from_file(relay_file)
        oo = next(r for r in report if r["type"] == "openobserve")
        assert "OO_BASIC_TEST" in oo["note"]

    def test_a_missing_service_name_is_relays_default_not_ours(self, tmp_path):
        path = tmp_path / "p.toml"
        path.write_text(
            RELAY_TOML.replace('service_name = "nemo-relay-arm"\n', ""), encoding="utf-8"
        )
        entries, report = rc.entries_from_file(path)
        assert entries and all(e["service_name"] == rc.RELAY_DEFAULT_SERVICE for e in entries)
        row = next(r for r in report if r["type"] == "phoenix")
        assert row["service_name"] == "unknown_service" and "no service_name" in row["note"]

    def test_both_notes_are_kept(self, tmp_path, monkeypatch):
        path = tmp_path / "p.toml"
        path.write_text(
            RELAY_TOML.replace('service_name = "nemo-relay-arm"\n', ""), encoding="utf-8"
        )
        monkeypatch.delenv("OO_BASIC_TEST", raising=False)
        _entries, report = rc.entries_from_file(path)
        oo = next(r for r in report if r["type"] == "openobserve")
        assert "no service_name" in oo["note"] and "OO_BASIC_TEST" in oo["note"]

    def test_disabled_component_is_skipped(self, tmp_path):
        path = tmp_path / "p.toml"
        path.write_text(
            RELAY_TOML.replace("enabled = true", "enabled = false", 1), encoding="utf-8"
        )
        assert rc.entries_from_file(path) == ([], [])


class TestFind:
    def test_true_uses_the_hermes_variable_first(self, relay_file, monkeypatch):
        monkeypatch.setenv(rc.ENV_VAR, str(relay_file))
        assert rc.find_file(True)[0] == relay_file
        assert rc.find_file("true")[0] == relay_file

    def test_true_falls_back_to_the_user_file(self, tmp_path, monkeypatch):
        monkeypatch.delenv(rc.ENV_VAR, raising=False)
        monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path))
        (tmp_path / "nemo-relay").mkdir()
        user = tmp_path / "nemo-relay" / "plugins.toml"
        user.write_text(RELAY_TOML, encoding="utf-8")
        assert rc.find_file("true")[0] == user

    def test_off_and_missing(self, tmp_path):
        assert rc.find_file("")[0] is None
        path, why = rc.find_file(str(tmp_path / "nope.toml"))
        assert path is None and "does not exist" in why

    def test_load_never_raises(self, tmp_path):
        bad = tmp_path / "bad.toml"
        bad.write_text("[[[", encoding="utf-8")
        entries, status = rc.load(str(bad))
        assert entries == [] and "error" in status


class TestReaders:
    def test_dashboard_lists_relay_entries_after_the_file_entries(
        self, relay_file, tmp_path, monkeypatch
    ):
        from hermes_otel import plugin_config as pc
        from hermes_otel.dashboard import backends as db

        cfg = tmp_path / "hermes_otel.yaml"
        cfg.write_text(
            f"relay_config: {relay_file}\n"
            "backends:\n  - {type: jaeger, endpoint: 'http://localhost:4318/v1/traces'}\n",
            encoding="utf-8",
        )
        monkeypatch.setenv(pc.CONFIG_PATH_ENV, str(cfg))
        monkeypatch.delenv("HERMES_OTEL_RELAY_CONFIG", raising=False)
        monkeypatch.delenv("HERMES_OTEL_MODE", raising=False)
        db.clear_caches()
        try:
            _path, backends, _pin = db.load_config()
        finally:
            db.clear_caches()
        assert [b["type"] for b in backends] == ["jaeger", "phoenix", "openobserve"]
        assert db.entry_modes(backends[1]) == {
            "traces": "read_only",
            "metrics": "read_only",
            "logs": "read_only",
        }

    def test_settings_destinations_mark_relay_rows(self, relay_file):
        from hermes_otel.plugin_config import HermesOtelConfig

        rows = rc.relay_destinations(HermesOtelConfig(relay_config=str(relay_file)))
        assert [r["type"] for r in rows] == ["phoenix", "openobserve", "unknown"]
        assert all(r["origin"] == "relay" and r["mode"] == "read_only" for r in rows)
        assert rows[2]["enabled"] is False and "type not inferred" in rows[2]["note"]

    def test_the_exporter_never_sees_relay_entries(self, relay_file):
        """relay_config adds nothing to ``backends``: the pipeline cannot write to Relay's backends."""
        from hermes_otel.plugin_config import HermesOtelConfig

        cfg = HermesOtelConfig(relay_config=str(relay_file))
        assert not cfg.backends
