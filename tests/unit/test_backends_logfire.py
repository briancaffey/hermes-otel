"""Unit tests for the ``logfire`` backend resolver (bare token, us/eu regions, all three signals).

No network: these assert the resolved endpoint, headers, region selection and
signal-support flags only. Logfire is SaaS, so live export is verified by hand
in the Logfire UI (website/docs/backends/logfire.md) rather than here.
"""

from __future__ import annotations

import pytest

from hermes_otel import backends
from hermes_otel.backend_config import BackendConfig
from hermes_otel.backend_specs import spec_for


class TestLogfireBackendType:
    def test_us_default_with_inline_token(self):
        rb = backends.resolve(BackendConfig(type="logfire", api_key="pylf_v1_us_abc"))
        assert rb.type == "logfire"
        assert rb.display_name == "Pydantic Logfire"
        assert rb.endpoint == "https://logfire-us.pydantic.dev/v1/traces"
        # The docs send the bare token: no Bearer prefix.
        assert rb.headers == {"Authorization": "pylf_v1_us_abc"}
        assert rb.supports_traces is True
        assert rb.supports_metrics is True
        assert rb.supports_logs is True

    def test_eu_region_endpoint(self):
        rb = backends.resolve(BackendConfig(type="logfire", api_key="k", region="eu"))
        assert rb.endpoint == "https://logfire-eu.pydantic.dev/v1/traces"

    def test_region_is_case_insensitive(self):
        rb = backends.resolve(BackendConfig(type="logfire", api_key="k", region="US"))
        assert rb.endpoint == "https://logfire-us.pydantic.dev/v1/traces"

    def test_unknown_region_raises(self):
        with pytest.raises(ValueError, match="region"):
            backends.resolve(BackendConfig(type="logfire", api_key="k", region="apac"))

    def test_explicit_endpoint_overrides_region(self):
        rb = backends.resolve(
            BackendConfig(
                type="logfire",
                api_key="k",
                region="eu",
                endpoint="https://logfire.internal/v1/traces",
            )
        )
        assert rb.endpoint == "https://logfire.internal/v1/traces"

    def test_requires_token(self):
        with pytest.raises(ValueError, match="api_key"):
            backends.resolve(BackendConfig(type="logfire"))

    def test_token_from_env_names(self, monkeypatch):
        monkeypatch.setenv("LOGFIRE_TOKEN", "vendor")
        rb = backends.resolve(BackendConfig(type="logfire"))
        assert rb.headers["Authorization"] == "vendor"
        monkeypatch.setenv("OTEL_LOGFIRE_API_KEY", "preferred")
        rb = backends.resolve(BackendConfig(type="logfire"))
        assert rb.headers["Authorization"] == "preferred"

    def test_api_key_env_field_selects_the_var(self, monkeypatch):
        monkeypatch.setenv("MY_LOGFIRE", "named")
        rb = backends.resolve(BackendConfig(type="logfire", api_key_env="MY_LOGFIRE"))
        assert rb.headers["Authorization"] == "named"

    def test_endpoint_from_env(self, monkeypatch):
        monkeypatch.setenv("OTEL_LOGFIRE_ENDPOINT", "http://localhost:4318/v1/traces")
        rb = backends.resolve(BackendConfig(type="logfire", api_key="k"))
        assert rb.endpoint == "http://localhost:4318/v1/traces"

    def test_user_headers_merge_and_override(self):
        rb = backends.resolve(
            BackendConfig(
                type="logfire",
                api_key="k",
                headers={"Authorization": "other", "X-Custom": "v"},
            )
        )
        assert rb.headers == {"Authorization": "other", "X-Custom": "v"}

    def test_metrics_target_and_logs_target_are_derived(self):
        rb = backends.resolve(BackendConfig(type="logfire", api_key="k"))
        assert rb.target("metrics").endpoint == "https://logfire-us.pydantic.dev/v1/metrics"
        assert rb.target("logs").endpoint == "https://logfire-us.pydantic.dev/v1/logs"
        assert rb.target("metrics").headers == {"Authorization": "k"}

    def test_signal_support_follows_the_spec_and_can_be_overridden(self):
        spec = spec_for("logfire")
        assert (spec.metrics, spec.logs) == (True, True)
        rb = backends.resolve(BackendConfig(type="logfire", api_key="k", metrics=False, logs=False))
        assert (rb.supports_metrics, rb.supports_logs) == (False, False)

    def test_env_var_mode_selects_logfire(self, monkeypatch):
        monkeypatch.setenv("OTEL_LOGFIRE_API_KEY", "pylf_env")
        rb = backends.resolve_from_env()
        assert rb is not None
        assert rb.type == "logfire"
        assert rb.headers["Authorization"] == "pylf_env"

    def test_env_var_mode_endpoint_only(self, monkeypatch):
        monkeypatch.setenv("OTEL_LOGFIRE_ENDPOINT", "http://collector:4318/v1/traces")
        monkeypatch.setenv("OTEL_LOGFIRE_API_KEY", "pylf_env")
        rb = backends.resolve_from_env()
        assert rb is not None and rb.endpoint == "http://collector:4318/v1/traces"

    def test_settings_report_lists_the_type(self):
        spec = spec_for("logfire")
        assert spec is not None
        assert spec.ui_rule == "fixed"
        assert spec.ui_by_region["eu"] == "https://logfire-eu.pydantic.dev"
        assert {name for name, _desc in spec.env_vars} == {
            "OTEL_LOGFIRE_API_KEY",
            "OTEL_LOGFIRE_ENDPOINT",
            "LOGFIRE_TOKEN",
        }
