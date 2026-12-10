"""A ``headers_helper`` entry is read by the dashboard with the helper's
headers, as it is exported with them (#600): the adapter sends them on every
read, and a missing static credential is no longer "auth required"."""

from __future__ import annotations

import shlex
import sys
from pathlib import Path

import pytest
from _helpers import clear_backend_env

from hermes_otel.dashboard import backends as dash
from hermes_otel.dashboard.backends import openobserve, tempo
from hermes_otel.dashboard.backends.base import ConfigError, StructuredFilter


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    clear_backend_env(monkeypatch)
    dash.clear_caches()
    yield
    dash.clear_caches()


def _helper(tmp_path: Path, *lines: str) -> str:
    """A helper command that prints ``lines`` (``Name=value``): a script file,
    so the command needs no inline quoting on Windows."""
    path = tmp_path / "helper.py"
    path.write_text("".join(f"print({line!r})\n" for line in lines), encoding="utf-8")
    return f"{shlex.quote(sys.executable)} {shlex.quote(str(path))}"


def _record(monkeypatch, module, answer):
    sent = []

    def fake(url, *args, headers=None, **kwargs):
        sent.append(dict(headers or {}))
        return answer

    monkeypatch.setattr(module, "http_get_json", fake)
    if hasattr(module, "http_post_json"):
        monkeypatch.setattr(module, "http_post_json", fake)
    return sent


# A cold interpreter on a Windows runner can take seconds to start.
SLOW_START_MS = 60_000

OO_HELPER_ONLY = {
    "type": "openobserve",
    "name": "oo",
    "endpoint": "http://localhost:5080/api/default/v1/traces",
}


class TestHelperOnlyEntry:
    def test_openobserve_reads_with_the_helpers_headers(self, monkeypatch, tmp_path):
        entry = {
            **OO_HELPER_ONLY,
            "headers_helper_timeout_ms": SLOW_START_MS,
            "headers_helper": _helper(tmp_path, "Authorization=Basic minted"),
        }
        adapter = dash._instantiate(entry)
        sent = _record(monkeypatch, openobserve, {"hits": []})
        adapter.search(StructuredFilter(), 0, 60, 10)
        assert sent and all(h.get("Authorization") == "Basic minted" for h in sent)

    def test_openobserve_status_is_not_auth_required(self, tmp_path):
        entry = {
            **OO_HELPER_ONLY,
            "headers_helper_timeout_ms": SLOW_START_MS,
            "headers_helper": _helper(tmp_path, "Authorization=Basic minted"),
        }
        assert dash._instantiate(entry).status()["auth_required"] is False

    def test_without_a_helper_the_missing_credential_is_still_reported(self):
        adapter = dash._instantiate(dict(OO_HELPER_ONLY))
        assert adapter.status()["auth_required"] is True
        with pytest.raises(ConfigError):
            adapter._headers()

    def test_the_helpers_headers_win_over_static_ones(self, tmp_path):
        entry = {
            "type": "jaeger",
            "endpoint": "http://localhost:16686",
            "api_key": "static",
            "headers_helper_timeout_ms": SLOW_START_MS,
            "headers_helper": _helper(tmp_path, "Authorization=Bearer minted", "X-Scope=a"),
        }
        assert dash._instantiate(entry)._headers() == {
            "Authorization": "Bearer minted",
            "X-Scope": "a",
        }

    def test_an_adapter_without_credentials_sends_the_helpers_headers(self, monkeypatch, tmp_path):
        entry = {
            "type": "tempo",
            "endpoint": "http://localhost:3200",
            "headers_helper_timeout_ms": SLOW_START_MS,
            "headers_helper": _helper(tmp_path, "X-Scope-OrgID=tenant-1"),
        }
        adapter = dash._instantiate(entry)
        sent = _record(monkeypatch, tempo, {"traces": []})
        adapter.search(StructuredFilter(), 0, 60, 10)
        assert sent and all(h.get("X-Scope-OrgID") == "tenant-1" for h in sent)

    def test_the_helper_runs_once_for_many_reads(self, monkeypatch, tmp_path):
        runs = []
        entry = {
            "type": "jaeger",
            "endpoint": "http://localhost:16686",
            "headers_helper_timeout_ms": SLOW_START_MS,
            "headers_helper": _helper(tmp_path, "Authorization=Bearer minted"),
        }
        adapter = dash._instantiate(entry)
        real = adapter.headers_helper._run
        monkeypatch.setattr(adapter.headers_helper, "_run", lambda: runs.append(1) or real())
        adapter._headers()
        adapter._headers()
        assert len(runs) == 1

    def test_a_failing_helper_is_a_config_error(self, tmp_path):
        entry = {
            **OO_HELPER_ONLY,
            "headers_helper_timeout_ms": SLOW_START_MS,
            "headers_helper": _helper(tmp_path, "not a header"),
        }
        with pytest.raises(ConfigError) as exc:
            dash._instantiate(entry)._headers()
        assert exc.value.kind == "config"

    def test_a_server_less_uptrace_entry_is_still_a_config_error(self, tmp_path):
        entry = {
            "type": "uptrace",
            "headers_helper_timeout_ms": SLOW_START_MS,
            "headers_helper": _helper(tmp_path, "Authorization=Bearer t"),
        }
        adapter = dash._instantiate(entry)
        adapter.query_url = ""
        with pytest.raises(ConfigError, match="names no server"):
            adapter._headers()
