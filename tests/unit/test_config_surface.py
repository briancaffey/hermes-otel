"""The config surface is one thing (#93): every field is loadable from yaml,
every scalar field is overridable from ``HERMES_OTEL_<FIELD>``, invalid values
warn instead of vanishing, and the reference docs are generated from the same
dataclass — so a new knob cannot be half-wired or undocumented.
"""

from __future__ import annotations

import logging
import re
import subprocess
import sys
from pathlib import Path

import pytest

from hermes_otel.plugin_config import HermesOtelConfig, field_kinds, load_config

REPO_ROOT = Path(__file__).resolve().parents[2]
_SAMPLE = {
    "bool": ("false", False),
    "int": ("42", 42),
    "float": ("0.5", 0.5),
    "str": ("x", "x"),
    "list": ("a.b, c", ("a.b", "c")),
}


def _scalar_fields():
    return [(n, k) for n, k in field_kinds().items() if k in _SAMPLE]


class TestEnvOverrides:
    @pytest.mark.parametrize("name,kind", _scalar_fields())
    def test_every_scalar_field_is_env_overridable(self, name, kind, monkeypatch, tmp_path):
        raw, expected = _SAMPLE[kind]
        if name == "host_metrics_gpu":
            raw, expected = "nvidia", "nvidia"
        if name == "log_level":
            raw, expected = "debug", "DEBUG"
        if name == "metrics_temporality":
            raw, expected = "delta", "delta"
        if name == "metrics_histogram":
            raw, expected = "exponential", "exponential"
        if name == "metric_name_compat":
            raw, expected = "claude_code", "claude_code"
        if name == "content_capture":
            raw, expected = "preview", "preview"
        if name == "content_conventions":
            raw, expected = "genai", "genai"
        if name == "tool_definitions":
            raw, expected = "full", "full"
        if name == "trace_scope":
            raw, expected = "session", "session"
        if name == "local_store_log_min_level":
            raw, expected = "warn", "WARN"
        if name in ("mode", "local_store_mode"):
            raw, expected = "Read-Only", "read_only"
        if name == "log_events_content":
            raw, expected = "preview", "preview"
        if name == "disable_metrics":
            raw, expected = "message.count, token_usage", (
                "hermes.message.count",
                "hermes.token.usage",
            )
        if name == "disable_spans":
            raw, expected = "approval, Tool", ("approval", "tool")
        monkeypatch.setenv(f"HERMES_OTEL_{name.upper()}", raw)
        cfg = load_config(path=tmp_path / "nonexistent.yaml")
        assert getattr(cfg, name) == expected, name

    def test_maps_and_backends_are_yaml_only(self):
        assert {n for n, k in field_kinds().items() if k not in _SAMPLE} == {
            "headers",
            "global_tags",
            "resource_attributes",
            "common_attributes",
            "log_logger_levels",
            "backends",
        }

    def test_invalid_env_value_warns_and_is_ignored(self, monkeypatch, tmp_path, caplog):
        monkeypatch.setenv("HERMES_OTEL_FLUSH_INTERVAL_MS", "soon")
        with caplog.at_level(logging.WARNING, logger="hermes_otel"):
            cfg = load_config(path=tmp_path / "nonexistent.yaml")
        assert cfg.flush_interval_ms == HermesOtelConfig().flush_interval_ms
        assert any("HERMES_OTEL_FLUSH_INTERVAL_MS" in r.getMessage() for r in caplog.records)


class TestYamlCoercion:
    def test_invalid_yaml_value_warns_and_keeps_default(self, tmp_path, caplog):
        pytest.importorskip("yaml")
        path = tmp_path / "hermes_otel.yaml"
        path.write_text("preview_max_chars: lots\nheaders: not-a-map\n", encoding="utf-8")
        with caplog.at_level(logging.WARNING, logger="hermes_otel"):
            cfg = load_config(path=path)
        assert cfg.preview_max_chars == 1200 and cfg.headers is None
        msgs = " ".join(r.getMessage() for r in caplog.records)
        assert "preview_max_chars" in msgs and "headers" in msgs

    @pytest.mark.parametrize("name,kind", _scalar_fields())
    def test_every_scalar_field_loads_from_yaml(self, name, kind, tmp_path):
        pytest.importorskip("yaml")
        raw, expected = _SAMPLE[kind]
        if name == "host_metrics_gpu":
            raw, expected = "amd", "amd"
        if name == "log_level":
            raw, expected = "warning", "WARNING"
        if name == "metrics_temporality":
            raw, expected = "delta", "delta"
        if name == "metrics_histogram":
            raw, expected = "exponential", "exponential"
        if name == "metric_name_compat":
            raw, expected = "claude_code", "claude_code"
        if name == "content_capture":
            raw, expected = "preview", "preview"
        if name == "content_conventions":
            raw, expected = "genai", "genai"
        if name == "tool_definitions":
            raw, expected = "full", "full"
        if name == "trace_scope":
            raw, expected = "session", "session"
        if name == "local_store_log_min_level":
            raw, expected = "warn", "WARN"
        if name in ("mode", "local_store_mode"):
            raw, expected = "Read-Only", "read_only"
        if name == "log_events_content":
            raw, expected = "preview", "preview"
        if name == "disable_metrics":
            raw, expected = "message.count, token_usage", (
                "hermes.message.count",
                "hermes.token.usage",
            )
        if name == "disable_spans":
            raw, expected = "approval, Tool", ("approval", "tool")
        path = tmp_path / "hermes_otel.yaml"
        path.write_text(f"{name}: {raw}\n", encoding="utf-8")
        assert getattr(load_config(path=path), name) == expected


class TestGeneratedDocs:
    def test_reference_tables_match_the_dataclass(self):
        proc = subprocess.run(
            [sys.executable, str(REPO_ROOT / "scripts" / "gen_config_docs.py")],
            capture_output=True,
            text=True,
            cwd=REPO_ROOT,
        )
        assert proc.returncode == 0, (
            "config-schema.md / env-vars.md drifted from HermesOtelConfig — run\n"
            "  uv run --extra dev python scripts/gen_config_docs.py --write\n" + proc.stdout
        )

    @pytest.mark.parametrize("name,kind", _scalar_fields())
    def test_every_env_overridable_field_is_in_the_reference(self, name, kind):
        # List fields too (#587): the env table once skipped them.
        ref = (REPO_ROOT / "website" / "docs" / "reference" / "env-vars.md").read_text(
            encoding="utf-8"
        )
        assert f"| `HERMES_OTEL_{name.upper()}` | `{name}` |" in ref

    def test_every_backend_env_var_is_in_the_reference(self):
        src = "".join(
            (REPO_ROOT / "hermes_otel" / f).read_text(encoding="utf-8")
            for f in ("backends.py", "local_store.py", "plugin_config.py")
        )
        names = set(re.findall(r'"([A-Z][A-Z0-9_]{5,})"', src))
        names |= {"HERMES_OTEL_CONFIG", "HERMES_HOME", "HERMES_OTEL_DEBUG"}
        names -= {
            n for n in names if n.startswith("HERMES_OTEL_") and n[12:].lower() in field_kinds()
        }
        names -= {"UTF_8"}  # not an env var
        ref = (REPO_ROOT / "website" / "docs" / "reference" / "env-vars.md").read_text(
            encoding="utf-8"
        )
        missing = sorted(
            n for n in names if f"`{n}`" not in ref and f"`{n}` " not in ref and n not in ref
        )
        assert missing == [], f"document in env-vars.md: {missing}"
