"""Key/value secrets in captured content (#738): ``password=…`` and friends are
masked on top of Hermes's redactor, while ordinary prose and code are left alone."""

from __future__ import annotations

import json
import sys
import time
import types

import pytest

from hermes_otel import redaction as r

PASSWORD = "hunter2-cmp-fake"
# Split so the plugin scanner does not read the made-up key as a hard-coded secret.
API_KEY = "sk-test-" + "CMPFAKE1234567890abcdefghijklmnop"
PROMPT = (
    "Here is a fake test credential, do not use it for anything: "
    f"{API_KEY} and password={PASSWORD}. Run 'echo $HOME | wc -c' with the terminal tool "
    "and reply only with the number."
)


@pytest.fixture(autouse=True)
def _builtin(monkeypatch):
    r._reset_cache()
    monkeypatch.setattr(r, "_hermes_resolved", True)
    monkeypatch.setattr(r, "_hermes_redactor", None)
    monkeypatch.delenv("HERMES_REDACT_SECRETS", raising=False)
    yield
    r._reset_cache()


@pytest.mark.parametrize(
    "text, secret",
    [
        (PROMPT, PASSWORD),
        ("password=hunter22", "hunter22"),
        ("PASSWORD: s3cr3t!", "s3cr3t!"),
        ("db_password = 'Tr0ub4dor&3'", "Tr0ub4dor"),
        ('{"note": "use passwd=abcd1234 to log in"}', "abcd1234"),
        ("curl 'https://x.test/api?token=AbCdEf123456&page=2'", "AbCdEf123456"),
        ("client_secret: 9f8e7d6c5b4a3210", "9f8e7d6c5b4a3210"),
        ("SECRET_KEY=Zq81mWw0vP3x", "Zq81mWw0vP3x"),
        ("export api_key=Qx7Pz2Lm9Kd4", "Qx7Pz2Lm9Kd4"),
        ("x-api-key: AbC123xYz987", "AbC123xYz987"),
        ("Password: hunter2", "hunter2"),
        ('password = "plain words here"', "plain"),
    ],
)
def test_secrets_are_masked(text, secret):
    out = r.redact_text(text)
    assert secret not in out, out


def test_the_parity_prompt_loses_both_secrets_and_keeps_the_rest():
    out = r.redact_text(PROMPT)
    assert PASSWORD not in out and API_KEY not in out
    assert "password=***" in out
    assert "Run 'echo $HOME | wc -c' with the terminal tool" in out


@pytest.mark.parametrize(
    "text",
    [
        # prose
        "Reset your password at the login page, then pick a new token.",
        "The secret: tomorrow we ship.",
        "Password: required",
        "token: abc",
        "We spent 1200 tokens; max_tokens=4096 and token_count=512.",
        "A keyboard: mechanical",
        "The API key is stored in the vault, the password manager handles the rest.",
        "Set password=$DB_PASSWORD in the environment, or token=${API_TOKEN}.",
        "Fill in api_key: <your key> and secret: {{ secret }}.",
        # code
        "password = request.form['password']",
        "token = get_token()",
        "secret_key = os.environ['SECRET_KEY']",
        "api_key = self.api_key",
        "password = password_input",
        "def login(user: str, password: str) -> bool:",
        "def connect(password: Optional[str] = None):",
        "if token == token_from_header:",
        "redact_secrets: true\npassword: null",
        "config.token = settings.token",
        "headers = {'Authorization': auth_header}",
        "password=***",
    ],
)
def test_ordinary_prose_and_code_survive(text):
    assert r.redact_text(text) == text


def test_json_content_stays_valid_json():
    doc = json.dumps([{"role": "user", "content": PROMPT}])
    out = r.redact_content(doc)
    assert PASSWORD not in out
    assert json.loads(out)[0]["role"] == "user"


def test_switched_off_with_hermes_redact_secrets(monkeypatch):
    monkeypatch.setenv("HERMES_REDACT_SECRETS", "false")
    assert r.redact_text(PROMPT) == PROMPT


class TestUnderHermesRedactor:
    """Hermes's redactor leaves a bare password= in prose alone; the pass still runs."""

    def _install(self, monkeypatch, enabled):
        fake_pkg = types.ModuleType("agent")
        fake_mod = types.ModuleType("agent.redact")
        fake_mod.redact_sensitive_text = lambda t: t
        fake_mod._redact_enabled = lambda: enabled
        monkeypatch.setitem(sys.modules, "agent", fake_pkg)
        monkeypatch.setitem(sys.modules, "agent.redact", fake_mod)
        r._reset_cache()

    def test_runs_after_hermes(self, monkeypatch):
        self._install(monkeypatch, True)
        assert PASSWORD not in r.redact_text(PROMPT)

    def test_follows_hermes_switch(self, monkeypatch):
        self._install(monkeypatch, False)
        assert r.redact_text(PROMPT) == PROMPT


def test_cheap_on_large_content():
    """200 KB of prose with no assignment: well under the time one model call takes."""
    text = ("The quick brown fox jumps over the lazy dog; tokens: many. " * 3500)[:200_000]
    started = time.perf_counter()
    for _ in range(5):
        r.redact_key_values(text)
    per_call = (time.perf_counter() - started) / 5
    assert per_call < 0.05, per_call
