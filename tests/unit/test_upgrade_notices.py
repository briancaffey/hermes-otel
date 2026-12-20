"""What 2.0 says at start to someone whose 1.x install was updated in place.

Hermes updates plugins unattended, so the log is the only place an upgraded
user is told that a 1.x database is still on disk, and that ``traces: false``
now turns a query-only backend off.
"""

from __future__ import annotations

import logging

import pytest

from hermes_otel import local_store
from hermes_otel.backend_config import BackendConfig
from hermes_otel.plugin_config import HermesOtelConfig
from hermes_otel.tracer import HermesOTelPlugin

ENDPOINT = "http://127.0.0.1:9/v1/traces"


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    monkeypatch.setattr(local_store, "_OLD_STORE_WARNED", set())
    monkeypatch.delenv("HERMES_OTEL_LIVE_DB", raising=False)
    monkeypatch.delenv("HERMES_OTEL_LOCAL_STORE_PATH", raising=False)


def _warnings(caplog):
    return [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]


def test_old_store_is_named_once_and_kept(tmp_path, caplog):
    old = tmp_path / "hermes_otel_live.db"
    old.write_bytes(b"1.x data")
    with caplog.at_level(logging.INFO):
        local_store.warn_old_store_files(tmp_path)
        local_store.warn_old_store_files(tmp_path)
    found = _warnings(caplog)
    assert len(found) == 1
    assert str(old) in found[0]
    assert "prompts and responses" in found[0]
    assert old.read_bytes() == b"1.x data"


def test_no_old_store_says_nothing(tmp_path, caplog):
    with caplog.at_level(logging.INFO):
        local_store.warn_old_store_files(tmp_path)
        local_store.warn_old_store_files(None)
    assert _warnings(caplog) == []


def test_old_env_path_is_in_use_when_it_is_the_only_one_set(tmp_path, monkeypatch, caplog):
    # 2.0 keeps writing where HERMES_OTEL_LIVE_DB points, so the file is not left over.
    old = tmp_path / "elsewhere.db"
    old.write_bytes(b"")
    monkeypatch.setenv("HERMES_OTEL_LIVE_DB", str(old))
    with caplog.at_level(logging.INFO):
        local_store.warn_old_store_files(tmp_path / "home")
    assert _warnings(caplog) == []


def test_old_env_path_is_left_over_once_the_new_variable_is_set(tmp_path, monkeypatch, caplog):
    old = tmp_path / "elsewhere.db"
    old.write_bytes(b"")
    monkeypatch.setenv("HERMES_OTEL_LIVE_DB", str(old))
    monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_PATH", str(tmp_path / "new.db"))
    with caplog.at_level(logging.INFO):
        local_store.warn_old_store_files(tmp_path / "home")
    found = _warnings(caplog)
    assert [str(old) in w for w in found] == [True]
    assert "old-store --delete" in found[0]


@pytest.mark.parametrize("source", ["config", "env"])
def test_a_file_2_0_is_told_to_use_is_not_left_over(tmp_path, monkeypatch, caplog, source):
    old = tmp_path / "hermes_otel_live.db"
    old.write_bytes(b"")
    if source == "env":
        monkeypatch.setenv("HERMES_OTEL_LOCAL_STORE_PATH", str(old))
    with caplog.at_level(logging.INFO):
        local_store.warn_old_store_files(tmp_path, str(old) if source == "config" else None)
    assert _warnings(caplog) == []


def test_a_bad_path_never_raises(caplog):
    local_store.warn_old_store_files(object())
    assert _warnings(caplog) == []


def _writers(caplog, **entry):
    plugin = HermesOTelPlugin()
    plugin.config = HermesOtelConfig(
        backends=[BackendConfig(type="jaeger", endpoint=ENDPOINT, **entry)]
    )
    with caplog.at_level(logging.INFO):
        plugin._writers_or_none(plugin._resolve_backends())
    return [r.getMessage() for r in caplog.records]


def test_traces_false_is_reported_as_off_with_the_replacement(caplog):
    said = "\n".join(_writers(caplog, traces=False))
    assert "off, neither exported to nor read" in said
    assert "set mode: read_only" in said
    assert "read_only, nothing exported" not in said


def test_read_only_keeps_its_own_message(caplog):
    said = "\n".join(_writers(caplog, mode="read_only"))
    assert "read_only, nothing exported to it" in said
    assert _warnings(caplog) == []


def test_an_explicit_off_is_not_warned_about(caplog):
    said = "\n".join(_writers(caplog, mode="off"))
    assert "off, neither exported to nor read" in said
    assert _warnings(caplog) == []


def test_metrics_only_entry_is_not_warned_about(caplog):
    plugin = HermesOTelPlugin()
    plugin.config = HermesOtelConfig(
        backends=[BackendConfig(type="otlp", endpoint=ENDPOINT, traces=False, metrics=True)]
    )
    with caplog.at_level(logging.INFO):
        assert plugin._writers_or_none(plugin._resolve_backends())
    assert _warnings(caplog) == []
