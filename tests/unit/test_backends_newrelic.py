"""Unit tests for the ``newrelic`` backend resolver (``api-key`` header, four regions, all signals).

No network: these assert the resolved endpoint, headers, region selection and
signal-support flags only. New Relic is SaaS, so live export is verified by
hand (website/docs/backends/newrelic.md) rather than here.
"""

from __future__ import annotations

import pytest

from hermes_otel import backends
from hermes_otel.backend_config import BackendConfig
from hermes_otel.backend_specs import spec_for


class TestNewRelicBackendType:
    def test_us_default_with_inline_license_key(self):
        rb = backends.resolve(BackendConfig(type="newrelic", license_key="NRAK-test"))
        assert rb.type == "newrelic"
        assert rb.display_name == "New Relic"
        assert rb.endpoint == "https://otlp.nr-data.net/v1/traces"
        # New Relic's OTLP intake sends the key as `api-key`, bare.
        assert rb.headers == {"api-key": "NRAK-test"}
        assert rb.supports_traces is True
        assert rb.supports_metrics is True
        assert rb.supports_logs is True

    @pytest.mark.parametrize(
        "region,host",
        [
            ("eu", "otlp.eu01.nr-data.net"),
            ("jp", "otlp.jp.nr-data.net"),
            ("gov", "gov-otlp.nr-data.net"),
        ],
    )
    def test_regions(self, region, host):
        rb = backends.resolve(BackendConfig(type="newrelic", license_key="k", region=region))
        assert rb.endpoint == f"https://{host}/v1/traces"
        assert rb.target("metrics").endpoint == f"https://{host}/v1/metrics"
        assert rb.target("logs").endpoint == f"https://{host}/v1/logs"

    def test_region_is_case_insensitive(self):
        rb = backends.resolve(BackendConfig(type="newrelic", license_key="k", region="EU"))
        assert rb.endpoint == "https://otlp.eu01.nr-data.net/v1/traces"

    def test_unknown_region_raises(self):
        with pytest.raises(ValueError, match="region"):
            backends.resolve(BackendConfig(type="newrelic", license_key="k", region="moon"))

    def test_explicit_endpoint_overrides_region(self):
        rb = backends.resolve(
            BackendConfig(
                type="newrelic",
                license_key="k",
                region="eu",
                endpoint="https://otlp.internal/v1/traces",
            )
        )
        assert rb.endpoint == "https://otlp.internal/v1/traces"

    def test_requires_license_key(self):
        with pytest.raises(ValueError, match="license_key"):
            backends.resolve(BackendConfig(type="newrelic"))

    def test_key_from_env_names(self, monkeypatch):
        monkeypatch.setenv("NEW_RELIC_LICENSE_KEY", "vendor")
        rb = backends.resolve(BackendConfig(type="newrelic"))
        assert rb.headers["api-key"] == "vendor"
        monkeypatch.setenv("OTEL_NEWRELIC_LICENSE_KEY", "preferred")
        rb = backends.resolve(BackendConfig(type="newrelic"))
        assert rb.headers["api-key"] == "preferred"

    def test_license_key_env_field_selects_the_var(self, monkeypatch):
        monkeypatch.setenv("MY_NR_KEY", "named")
        rb = backends.resolve(BackendConfig(type="newrelic", license_key_env="MY_NR_KEY"))
        assert rb.headers["api-key"] == "named"

    def test_endpoint_from_env(self, monkeypatch):
        monkeypatch.setenv("OTEL_NEWRELIC_ENDPOINT", "http://localhost:4318/v1/traces")
        rb = backends.resolve(BackendConfig(type="newrelic", license_key="k"))
        assert rb.endpoint == "http://localhost:4318/v1/traces"

    def test_user_headers_merge_and_override(self):
        rb = backends.resolve(
            BackendConfig(
                type="newrelic",
                license_key="k",
                headers={"api-key": "other", "X-Custom": "v"},
            )
        )
        assert rb.headers == {"api-key": "other", "X-Custom": "v"}

    def test_metrics_target_carries_the_same_header(self):
        rb = backends.resolve(BackendConfig(type="newrelic", license_key="k"))
        assert rb.target("metrics").headers == {"api-key": "k"}
        assert rb.target("logs").headers == {"api-key": "k"}

    def test_signal_support_follows_the_spec_and_can_be_overridden(self):
        spec = spec_for("newrelic")
        assert (spec.metrics, spec.logs) == (True, True)
        rb = backends.resolve(
            BackendConfig(type="newrelic", license_key="k", metrics=False, logs=False)
        )
        assert (rb.supports_metrics, rb.supports_logs) == (False, False)

    def test_temporality_is_left_to_the_sdk_default(self):
        # New Relic accepts cumulative and prefers delta: nothing is forced.
        assert spec_for("newrelic").temporality is None

    def test_env_var_mode_selects_newrelic(self, monkeypatch):
        monkeypatch.setenv("OTEL_NEWRELIC_LICENSE_KEY", "env-key")
        rb = backends.resolve_from_env()
        assert rb is not None
        assert rb.type == "newrelic"
        assert rb.headers["api-key"] == "env-key"

    def test_env_var_mode_endpoint_only(self, monkeypatch):
        monkeypatch.setenv("OTEL_NEWRELIC_ENDPOINT", "http://collector:4318/v1/traces")
        monkeypatch.setenv("OTEL_NEWRELIC_LICENSE_KEY", "env-key")
        rb = backends.resolve_from_env()
        assert rb is not None and rb.endpoint == "http://collector:4318/v1/traces"

    def test_settings_report_lists_the_type(self):
        spec = spec_for("newrelic")
        assert spec is not None
        assert spec.ui_rule == "fixed"
        assert spec.ui_by_region["eu"] == "https://one.eu.newrelic.com"
        assert {name for name, _desc in spec.env_vars} == {
            "OTEL_NEWRELIC_ENDPOINT",
            "OTEL_NEWRELIC_LICENSE_KEY",
            "NEW_RELIC_LICENSE_KEY",
        }
