"""Secret redaction for exported telemetry (#265): Hermes's redactor when present, a built-in floor otherwise."""

from __future__ import annotations

import sys
import types

import pytest

from hermes_otel import redaction as r


@pytest.fixture(autouse=True)
def _fresh_cache():
    r._reset_cache()
    yield
    r._reset_cache()


class TestBuiltinFallback:
    @pytest.fixture(autouse=True)
    def _no_hermes(self, monkeypatch):
        monkeypatch.setattr(r, "_hermes_resolved", True)
        monkeypatch.setattr(r, "_hermes_redactor", None)
        monkeypatch.delenv("HERMES_REDACT_SECRETS", raising=False)

    def _cases(self):
        """(text, substring that must vanish, substring that must survive); keys assembled at runtime."""
        k = lambda prefix, body: prefix + body  # noqa: E731
        return [
            (
                "Authorization: Bearer " + k("sk-proj-", "abcdefghijklmnopqrstuvwxyz0123456789"),
                "abcdefghijklmnopqrstuvwxyz",
                "Bearer sk-pro",
            ),
            (
                "authorization: Basic " + k("dXNlcjpw", "YXNzd29yZA=="),
                "dXNlcjpwYXNzd29yZA==",
                "Basic ",
            ),
            (
                "OPENAI_API_KEY=" + k("sk-", "abcdefghijklmnopqrstuvwxyz"),
                "abcdefghijklmnopqrstuvwxyz",
                "OPENAI_API_KEY=sk-abc",
            ),
            (
                "LANGFUSE_SECRET_KEY=" + k("sk-lf-", "12345678-abcd-efgh-ijkl-123456789012"),
                "12345678-abcd",
                "sk-lf-",
            ),
            (
                '{"x-api-key": "' + k("hcaik_", "0123456789abcdef") + '"}',
                "hcaik_" + "0123456789abcdef",
                '"x-api-key": "',
            ),
            (k("ghp_", "ABCDEFGHIJKLMNOPQRSTUVWXYZ012345"), "CDEFGHIJKLMNOPQRSTUVWXYZ0", "ghp_AB"),
            ("password: hunter2!", "hunter2", "password: "),
            (
                "https://user:p4ssw0rd@host.example/path",
                "p4ssw0rd",
                "https://user:***@host.example/path",
            ),
            (
                k("AKIA", "IOSFODNN7EXAMPLE") + " and " + k("xoxb-", "1234567890-abcdefghij"),
                "IOSFODNN7EXAMPLE",
                "xoxb-1",
            ),
        ]

    def test_credential_shapes_are_masked(self):
        for text, gone, kept in self._cases():
            out = r.redact_text(text)
            assert gone not in out, text
            assert kept in out, (text, out)
            assert out != text

    @pytest.mark.parametrize(
        "text",
        [
            "tool terminal completed in 0.3s (status=ok, task=t1)",
            "retrying after 429 from openrouter (attempt 2)",
            "bearer of bad news",
            "the key to success is persistence",
            "https://example.com/path?x=1",
            "",
        ],
    )
    def test_ordinary_text_is_untouched(self, text):
        assert r.redact_text(text) == text

    def test_non_strings_pass_through(self):
        assert r.redact_text(None) is None
        assert r.redact_text(42) == 42

    def test_mask_shape_matches_hermes(self):
        assert r.mask("short") == "***"
        assert r.mask("abcdefghijklmnopqrstuvwxyz") == "abcdef***wxyz"

    def test_env_switch_disables_the_fallback(self, monkeypatch):
        monkeypatch.setenv("HERMES_REDACT_SECRETS", "false")
        text = "token=" + "sk-" + "abcdefghijklmnopqrstuvwxyz"
        assert r.redact_text(text) == text
        assert r.redaction_source() == "off"

    def test_source_is_builtin(self):
        assert r.redaction_source() == "builtin"

    def test_attributes_are_redacted_in_place_strings_only(self):
        attrs = {"a": "x-api-key: " + "hcaik_" + "0123456789abcdef", "n": 7, "b": "", "c": None}
        r.redact_attributes(attrs)
        assert "0123456789abcdef" not in attrs["a"]
        assert attrs["n"] == 7 and attrs["b"] == "" and attrs["c"] is None
        r.redact_attributes(None)  # no-op

    def test_strings_inside_a_sequence_attribute_are_redacted(self):
        # A log attribute may be a sequence of strings; span attributes already
        # go through redact_value, which covers them.
        secret = "hcaik_" + "0123456789abcdef"
        attrs = {"t": ("ok", "x-api-key: " + secret), "l": ["x-api-key: " + secret, 3], "n": (1, 2)}
        r.redact_attributes(attrs)
        assert isinstance(attrs["t"], tuple) and attrs["t"][0] == "ok"
        assert secret not in attrs["t"][1] and secret not in attrs["l"][0]
        assert attrs["l"][1] == 3 and attrs["n"] == (1, 2)

    def test_strings_inside_a_mapping_attribute_are_redacted(self):
        # A log record's `extra` can carry a dict; the SDK exports it as a map.
        secret = "hcaik_" + "0123456789abcdef"
        attrs = {"headers": {"accept": "*/*", "x-api-key": secret, "n": 2}}
        before = attrs["headers"]
        r.redact_attributes(attrs)
        assert attrs["headers"] is not before and before["x-api-key"] == secret  # a copy
        assert attrs["headers"]["accept"] == "*/*" and attrs["headers"]["n"] == 2
        assert secret not in attrs["headers"]["x-api-key"]

    def test_a_mapping_key_marks_its_value_as_a_secret(self):
        # No recognisable shape: the value is a secret only because of its key.
        out = r.redact_value({"password": "correct-horse-battery", "user": "ana"})
        assert out == {"password": "correc***tery", "user": "ana"}

    def test_nested_sequences_and_mappings_are_followed(self):
        secret = "hcaik_" + "0123456789abcdef"
        line = "x-api-key: " + secret
        value = {"calls": [{"lines": (line, "ok")}, [line]], "depth": [[["plain"]]]}
        out = r.redact_value(value)
        assert secret not in repr(out)
        assert isinstance(out["calls"][0]["lines"], tuple) and out["calls"][0]["lines"][1] == "ok"
        assert isinstance(out["calls"][1], list)
        assert out["depth"] is value["depth"]  # untouched branches are the same objects

    def test_text_held_as_bytes_is_redacted_and_stays_bytes(self):
        secret = "hcaik_" + "0123456789abcdef"
        out = r.redact_value(("x-api-key: " + secret).encode())
        assert isinstance(out, bytes) and secret.encode() not in out
        assert out.startswith(b"x-api-key: ")
        arr = r.redact_value(bytearray(("x-api-key: " + secret).encode()))
        assert isinstance(arr, bytearray) and secret.encode() not in arr
        binary = b"\xff\xfe\x00 not text"
        assert r.redact_value(binary) is binary  # undecodable bytes pass through

    def test_a_value_with_nothing_to_mask_is_the_same_object(self):
        for clean in ({"a": ["b", 1], "c": {"d": None}}, [["x"], ("y",)], b"plain", 3.5, None):
            assert r.redact_value(clean) is clean

    def test_a_value_nested_without_end_does_not_raise(self):
        loop: list = ["x-api-key: " + "hcaik_" + "0123456789abcdef"]
        loop.append(loop)
        out = r.redact_value(loop)
        assert "0123456789abcdef" not in out[0]

    def test_a_failure_inside_a_value_returns_it_unchanged(self):
        class Broken(dict):
            def items(self):
                raise RuntimeError("boom")

        value = Broken(a="b")
        assert r.redact_value(value) is value


class TestHermesRedactor:
    def test_hermes_redactor_is_preferred_when_importable(self, monkeypatch):
        fake_pkg = types.ModuleType("agent")
        fake_mod = types.ModuleType("agent.redact")
        calls = []

        def redact_sensitive_text(text):
            calls.append(text)
            return "<hermes>" + text

        fake_mod.redact_sensitive_text = redact_sensitive_text
        monkeypatch.setitem(sys.modules, "agent", fake_pkg)
        monkeypatch.setitem(sys.modules, "agent.redact", fake_mod)
        assert r.redact_text("hello") == "<hermes>hello"
        assert r.redaction_source() == "hermes"
        assert calls == ["hello"]

    def test_hermes_redactor_failure_returns_the_original(self, monkeypatch):
        fake_pkg = types.ModuleType("agent")
        fake_mod = types.ModuleType("agent.redact")

        def boom(text):
            raise RuntimeError("no")

        fake_mod.redact_sensitive_text = boom
        monkeypatch.setitem(sys.modules, "agent", fake_pkg)
        monkeypatch.setitem(sys.modules, "agent.redact", fake_mod)
        assert (
            r.redact_text("token=" + "sk-" + "abcdefghijklmnopqrstuvwxyz")
            == "token=" + "sk-" + "abcdefghijklmnopqrstuvwxyz"
        )

    def test_import_result_is_cached(self, monkeypatch):
        fake_pkg = types.ModuleType("agent")
        fake_mod = types.ModuleType("agent.redact")
        fake_mod.redact_sensitive_text = lambda t: "h:" + t
        monkeypatch.setitem(sys.modules, "agent", fake_pkg)
        monkeypatch.setitem(sys.modules, "agent.redact", fake_mod)
        assert r.redact_text("a") == "h:a"
        monkeypatch.delitem(sys.modules, "agent.redact")
        assert r.redact_text("b") == "h:b"  # still the cached callable


def test_settings_report_uses_the_one_redaction_engine():
    """The report's name-based masking is defined once, in redaction.py (#405)."""
    from hermes_otel import redaction, settings_report

    assert settings_report.MASK == redaction.REPORT_MASK
    for name in ("is_secret_name", "is_header_secret_name", "is_secret_value", "mask_env_value"):
        assert getattr(settings_report, name) is getattr(redaction, name)
    assert redaction.mask_header_pairs("Authorization=Bearer abc,x-team=blue") == (
        f"Authorization={redaction.REPORT_MASK},x-team=blue"
    )
