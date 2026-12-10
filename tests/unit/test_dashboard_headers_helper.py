"""A ``headers_helper`` entry is read by the dashboard with the helper's
headers, as it is exported with them (#600): the adapter sends them on every
read, and a missing static credential is no longer "auth required"."""

from __future__ import annotations

import shlex
import sys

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


def _helper(*lines: str) -> str:
    """A helper command that prints ``lines`` (``Name=value``)."""
    script = "print(" + repr("\n".join(lines)) + ")"
    return f"{shlex.quote(sys.executable)} -c {shlex.quote(script)}"


def _failing_helper() -> str:
    return f"{shlex.quote(sys.executable)} -c 'import sys; sys.exit(3)'"


def _record(monkeypatch, module, answer):
    sent = []

    def fake(url, *args, headers=None, **kwargs):
        sent.append(dict(headers or {}))
        return answer

    monkeypatch.setattr(module, "http_get_json", fake)
    if hasattr(module, "http_post_json"):
        monkeypatch.setattr(module, "http_post_json", fake)
    return sent


OO_HELPER_ONLY = {
    "type": "openobserve",
    "name": "oo",
    "endpoint": "http://localhost:5080/api/default/v1/traces",
}


class TestHelperOnlyEntry:
    def test_openobserve_reads_with_the_helpers_headers(self, monkeypatch):
        entry = {**OO_HELPER_ONLY, "headers_helper": _helper("Authorization=Basic minted")}
        adapter = dash._instantiate(entry)
        sent = _record(monkeypatch, openobserve, {"hits": []})
        adapter.search(StructuredFilter(), 0, 60, 10)
        assert sent and all(h.get("Authorization") == "Basic minted" for h in sent)

    def test_openobserve_status_is_not_auth_required(self):
        entry = {**OO_HELPER_ONLY, "headers_helper": _helper("Authorization=Basic minted")}
        assert dash._instantiate(entry).status()["auth_required"] is False

    def test_without_a_helper_the_missing_credential_is_still_reported(self):
        adapter = dash._instantiate(dict(OO_HELPER_ONLY))
        assert adapter.status()["auth_required"] is True
        with pytest.raises(ConfigError):
            adapter._headers()

    def test_the_helpers_headers_win_over_static_ones(self):
        entry = {
            "type": "jaeger",
            "endpoint": "http://localhost:16686",
            "api_key": "static",
            "headers_helper": _helper("Authorization=Bearer minted", "X-Scope=a"),
        }
        assert dash._instantiate(entry)._headers() == {
            "Authorization": "Bearer minted",
            "X-Scope": "a",
        }

    def test_an_adapter_without_credentials_sends_the_helpers_headers(self, monkeypatch):
        entry = {
            "type": "tempo",
            "endpoint": "http://localhost:3200",
            "headers_helper": _helper("X-Scope-OrgID=tenant-1"),
        }
        adapter = dash._instantiate(entry)
        sent = _record(monkeypatch, tempo, {"traces": []})
        adapter.search(StructuredFilter(), 0, 60, 10)
        assert sent and all(h.get("X-Scope-OrgID") == "tenant-1" for h in sent)

    def test_the_helper_runs_once_for_many_reads(self, monkeypatch):
        runs = []
        entry = {
            "type": "jaeger",
            "endpoint": "http://localhost:16686",
            "headers_helper": _helper("Authorization=Bearer minted"),
        }
        adapter = dash._instantiate(entry)
        real = adapter.headers_helper._run
        monkeypatch.setattr(adapter.headers_helper, "_run", lambda: runs.append(1) or real())
        adapter._headers()
        adapter._headers()
        assert len(runs) == 1

    def test_a_failing_helper_is_a_config_error(self):
        entry = {**OO_HELPER_ONLY, "headers_helper": _failing_helper()}
        with pytest.raises(ConfigError) as exc:
            dash._instantiate(entry)._headers()
        assert exc.value.kind == "config"

    def test_a_server_less_uptrace_entry_is_still_a_config_error(self):
        entry = {"type": "uptrace", "headers_helper": _helper("Authorization=Bearer t")}
        adapter = dash._instantiate(entry)
        adapter.query_url = ""
        with pytest.raises(ConfigError, match="names no server"):
            adapter._headers()
