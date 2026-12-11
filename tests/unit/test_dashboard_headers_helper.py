"""A ``headers_helper`` entry is read by the dashboard with the helper's
headers, as it is exported with them (#600): the adapter sends them on every
read, and a missing static credential is no longer "auth required"."""

from __future__ import annotations

import io
import shlex
import sys
import threading
from pathlib import Path
from urllib import error as urlerror

import pytest
from _helpers import clear_backend_env

from hermes_otel.dashboard import backends as dash
from hermes_otel.dashboard.backends import base, openobserve, tempo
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


def _minting_helper(tmp_path: Path, name: str = "Authorization") -> "tuple[str, Path, Path]":
    """A helper that prints ``name=Bearer <token file>`` and appends a mark to
    a runs file each time: ``(command, token file, runs file)``."""
    token, runs, script = tmp_path / "token", tmp_path / "runs", tmp_path / "mint.py"
    token.write_text("t1", encoding="utf-8")
    runs.write_text("", encoding="utf-8")
    script.write_text(
        f"open({str(runs)!r}, 'a').write('x')\n"
        f"print({name + '=Bearer '!r} + open({str(token)!r}).read())\n",
        encoding="utf-8",
    )
    return f"{shlex.quote(sys.executable)} {shlex.quote(str(script))}", token, runs


def _backend(monkeypatch, accepts, answer=b'{"traces": []}'):
    """Stand in for the backend at ``urlopen``: 200 with ``answer`` when
    ``accepts(request)``, else 401. Returns the status of every request."""
    statuses = []

    class _Answer(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    def urlopen(req, timeout=None):
        ok = accepts(req)
        statuses.append(200 if ok else 401)
        if ok:
            return _Answer(answer)
        raise urlerror.HTTPError(req.full_url, 401, "Unauthorized", {}, io.BytesIO(b"expired"))

    monkeypatch.setattr(base._urlrequest, "urlopen", urlopen)
    return statuses


def _tempo(command: str) -> dict:
    return {
        "type": "tempo",
        "endpoint": "http://localhost:3200",
        "headers_helper_timeout_ms": SLOW_START_MS,
        "headers_helper": command,
    }


class TestRefusedRead:
    """A read the backend refuses re-mints once and is sent once more, as an
    export is: a cached adapter must outlive the token it first minted."""

    def test_an_expired_token_is_reminted_and_the_read_retried(self, monkeypatch, tmp_path):
        command, token, runs = _minting_helper(tmp_path)
        adapter = dash._instantiate(_tempo(command))
        statuses = _backend(
            monkeypatch,
            lambda req: req.get_header("Authorization") == "Bearer " + token.read_text(),
        )
        adapter.search(StructuredFilter(), 0, 60, 10)
        assert (statuses, runs.read_text()) == ([200], "x")

        token.write_text("t2", encoding="utf-8")  # the backend now wants a new token
        adapter.search(StructuredFilter(), 0, 60, 10)
        assert statuses == [200, 401, 200]
        assert runs.read_text() == "xx"

        adapter.search(StructuredFilter(), 0, 60, 10)  # the new set is the cached one
        assert statuses == [200, 401, 200, 200]
        assert runs.read_text() == "xx"

    def test_a_credential_still_refused_is_an_auth_error_after_one_retry(
        self, monkeypatch, tmp_path
    ):
        command, token, runs = _minting_helper(tmp_path)
        adapter = dash._instantiate(_tempo(command))
        statuses = _backend(monkeypatch, lambda req: False)
        token.write_text("t2", encoding="utf-8")
        with pytest.raises(base.BackendError) as exc:
            adapter.get_trace("abc")
        assert exc.value.kind == "auth"
        # run 1 minted t2 already, the re-mint printed t2 again: nothing new to send
        assert statuses == [401]
        assert runs.read_text() == "xx"

    def test_a_refusal_does_not_rerun_the_helper_on_every_read(self, monkeypatch, tmp_path):
        command, _token, runs = _minting_helper(tmp_path)
        adapter = dash._instantiate(_tempo(command))
        _backend(monkeypatch, lambda req: False)
        for _ in range(5):
            with pytest.raises(base.BackendError):
                adapter.get_trace("abc")
        assert runs.read_text() == "xx"  # the first mint and one re-mint, not one per read

        monkeypatch.setattr(base, "REMINT_MIN_INTERVAL_S", 0.0)
        with pytest.raises(base.BackendError):
            adapter.get_trace("abc")
        assert runs.read_text() == "xxx"

    def test_a_static_credential_that_is_refused_runs_nothing(self, monkeypatch):
        adapter = dash._instantiate(
            {"type": "jaeger", "endpoint": "http://localhost:16686", "api_key": "static"}
        )
        statuses = _backend(monkeypatch, lambda req: False)
        with pytest.raises(base.BackendError) as exc:
            adapter.get_trace("abc")
        assert exc.value.kind == "auth" and statuses == [401]

    def test_another_entrys_refusal_does_not_remint_this_helper(self, monkeypatch, tmp_path):
        command, _token, runs = _minting_helper(tmp_path)
        helped = dash._instantiate(_tempo(command))
        static = dash._instantiate(
            {"type": "jaeger", "endpoint": "http://localhost:16686", "api_key": "static"}
        )
        statuses = _backend(
            monkeypatch, lambda req: "t1" in (req.get_header("Authorization") or "")
        )
        helped.search(StructuredFilter(), 0, 60, 10)
        with pytest.raises(base.BackendError):
            static.get_trace("abc")  # same thread, right after the helper's set was sent
        assert statuses == [200, 401]
        assert runs.read_text() == "x"

    def test_a_header_the_helper_stops_printing_is_dropped_from_the_retry(
        self, monkeypatch, tmp_path
    ):
        script, stage = tmp_path / "h.py", tmp_path / "stage"
        stage.write_text("1", encoding="utf-8")
        script.write_text(
            f"new = open({str(stage)!r}).read() == '2'\n"
            "print('Authorization=Bearer new' if new else 'Authorization=Bearer old')\n"
            "print('' if new else 'X-Old=1')\n",
            encoding="utf-8",
        )
        command = f"{shlex.quote(sys.executable)} {shlex.quote(str(script))}"
        adapter = dash._instantiate(_tempo(command))
        seen = []

        def accepts(req):
            seen.append((req.get_header("Authorization"), req.get_header("X-old")))
            return req.get_header("Authorization") == "Bearer new"

        _backend(monkeypatch, accepts)
        adapter._headers()  # the first set is minted, then the helper changes its answer
        stage.write_text("2", encoding="utf-8")
        adapter.search(StructuredFilter(), 0, 60, 10)
        assert seen == [("Bearer old", "1"), ("Bearer new", None)]


class TestIngestOnlyHelper:
    """Uptrace and SigNoz take one credential on ingest and another on their
    query API. A helper that mints only the ingest one does not stand in for
    the query credential: the entry is told what it lacks, nothing is sent."""

    CASES = [
        ("uptrace", "uptrace-dsn=http://project1_secret@localhost:14318?grpc=14317", "user token"),
        ("signoz", "signoz-ingestion-key=abc", "api_key"),
    ]

    def _entry(self, backend: str, tmp_path: Path, *lines: str) -> dict:
        return {
            "type": backend,
            "endpoint": "http://localhost:14318",
            "headers_helper_timeout_ms": SLOW_START_MS,
            "headers_helper": _helper(tmp_path, *lines),
        }

    @pytest.mark.parametrize("backend, line, missing", CASES)
    def test_the_missing_query_credential_is_still_reported(
        self, monkeypatch, tmp_path, backend, line, missing
    ):
        adapter = dash._instantiate(self._entry(backend, tmp_path, line))
        statuses = _backend(monkeypatch, lambda req: True)
        # Not known before the helper has run: /status never runs it.
        assert adapter.status()["auth_required"] is False
        assert adapter.headers_helper.runs == 0

        with pytest.raises(ConfigError) as exc:
            adapter.search(StructuredFilter(), 0, 60, 10)
        assert exc.value.kind == "config"
        assert missing in exc.value.detail
        assert line.partition("=")[0] in exc.value.detail  # names what the helper printed
        assert "secret" not in exc.value.detail and "abc" not in exc.value.detail
        assert statuses == []

        status = adapter.status()
        assert status["auth_required"] is True and status["auth_hint"]

    @pytest.mark.parametrize("backend, line, missing", CASES)
    def test_a_helper_that_mints_the_query_credential_reads(
        self, monkeypatch, tmp_path, backend, line, missing
    ):
        adapter = dash._instantiate(
            self._entry(backend, tmp_path, line, "authorization=Bearer user-token")
        )
        assert adapter._headers()["authorization"] == "Bearer user-token"
        status = adapter.status()
        assert status["auth_required"] is False and "auth_hint" not in status

    def test_signoz_reads_with_a_minted_api_key_header(self, tmp_path):
        adapter = dash._instantiate(self._entry("signoz", tmp_path, "SIGNOZ-API-KEY=minted"))
        assert adapter._headers() == {"SIGNOZ-API-KEY": "minted"}

    @pytest.mark.parametrize("backend, line, missing", CASES)
    def test_a_static_query_credential_is_sent_with_the_helpers_headers(
        self, tmp_path, backend, line, missing
    ):
        key = {"uptrace": "user_token", "signoz": "api_key"}[backend]
        adapter = dash._instantiate({**self._entry(backend, tmp_path, line), key: "static"})
        headers = adapter._headers()
        assert headers["Authorization"] == "Bearer static"
        assert line.partition("=")[0] in headers
        assert adapter.status()["auth_required"] is False


class TestFailingHelper:
    """A helper that fails is not run again for every read the page polls."""

    def _failing(
        self, tmp_path: Path, body: str = "import sys; sys.exit(3)"
    ) -> "tuple[dict, Path]":
        runs, script = tmp_path / "runs", tmp_path / "bad.py"
        runs.write_text("", encoding="utf-8")
        script.write_text(f"open({str(runs)!r}, 'a').write('x')\n{body}\n", encoding="utf-8")
        return _tempo(f"{shlex.quote(sys.executable)} {shlex.quote(str(script))}"), runs

    def test_a_failure_is_remembered_then_the_helper_is_tried_again(self, monkeypatch, tmp_path):
        entry, runs = self._failing(tmp_path)
        adapter = dash._instantiate(entry)
        details = set()
        for _ in range(5):
            with pytest.raises(ConfigError) as exc:
                adapter._headers()
            details.add(exc.value.detail)
        assert runs.read_text() == "x"
        assert len(details) == 1 and "exited 3" in details.pop()

        monkeypatch.setattr(base, "HELPER_FAILURE_TTL_S", 0.0)
        with pytest.raises(ConfigError):
            adapter._headers()
        assert runs.read_text() == "xx"

    def test_a_helper_that_recovers_is_used_after_the_window(self, monkeypatch, tmp_path):
        entry, runs = self._failing(tmp_path)
        adapter = dash._instantiate(entry)
        with pytest.raises(ConfigError):
            adapter._headers()
        (tmp_path / "bad.py").write_text("print('Authorization=Bearer ok')\n", encoding="utf-8")
        with pytest.raises(ConfigError):
            adapter._headers()  # still inside the window
        monkeypatch.setattr(base, "HELPER_FAILURE_TTL_S", 0.0)
        assert adapter._headers() == {"Authorization": "Bearer ok"}

    def test_reads_waiting_on_a_failing_run_do_not_each_run_it(self, tmp_path):
        entry, runs = self._failing(tmp_path, "import sys, time; time.sleep(0.5); sys.exit(3)")
        adapter = dash._instantiate(entry)
        errors = []

        def read():
            try:
                adapter._headers()
            except ConfigError as e:
                errors.append(e.detail)

        threads = [threading.Thread(target=read) for _ in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert len(errors) == 4 and runs.read_text() == "x"


class TestHelperTimeout:
    @pytest.mark.parametrize("value, expected", [(-5, 5000), (0, 5000), ("abc", 5000), (250, 250)])
    def test_only_a_positive_integer_replaces_the_default(self, tmp_path, value, expected):
        entry = {**_tempo(_helper(tmp_path, "X-Scope-OrgID=t")), "headers_helper_timeout_ms": value}
        assert dash._instantiate(entry).headers_helper.timeout_ms == expected
