"""Unit tests for the ``datadog`` backend resolver (``dd-api-key``, ``dd-otlp-source`` on traces, delta metrics).

No network: these assert the resolved endpoints, headers, site selection and
temporality only. Datadog is SaaS, so live export is verified by hand
(website/docs/backends/datadog.md) rather than here.
"""

from __future__ import annotations

import pytest

from hermes_otel import backends
from hermes_otel.backend_config import BackendConfig
from hermes_otel.backend_specs import spec_for

SITES = {
    "us1": "otlp.datadoghq.com",
    "us3": "otlp.us3.datadoghq.com",
    "us5": "otlp.us5.datadoghq.com",
    "eu": "otlp.datadoghq.eu",
    "ap1": "otlp.ap1.datadoghq.com",
    "ap2": "otlp.ap2.datadoghq.com",
    "uk1": "otlp.uk1.datadoghq.com",
    "gov": "otlp.ddog-gov.com",
}


class TestDatadogBackendType:
    def test_us1_default_with_inline_key(self):
        rb = backends.resolve(BackendConfig(type="datadog", api_key="dd-test"))
        assert rb.type == "datadog"
        assert rb.display_name == "Datadog"
        assert rb.endpoint == "https://otlp.datadoghq.com/v1/traces"
        # Agent Observability is selected by dd-otlp-source: llmobs on traces.
        assert rb.headers == {"dd-api-key": "dd-test", "dd-otlp-source": "llmobs"}
        assert rb.supports_traces is True
        assert rb.supports_metrics is True
        assert rb.supports_logs is True

    @pytest.mark.parametrize("region,host", sorted(SITES.items()))
    def test_every_site(self, region, host):
        rb = backends.resolve(BackendConfig(type="datadog", api_key="k", region=region))
        assert rb.endpoint == f"https://{host}/v1/traces"
        assert rb.target("metrics").endpoint == f"https://{host}/v1/metrics"
        assert rb.target("logs").endpoint == f"https://{host}/v1/logs"

    def test_us_is_us1(self):
        rb = backends.resolve(BackendConfig(type="datadog", api_key="k", region="us"))
        assert rb.endpoint == "https://otlp.datadoghq.com/v1/traces"

    def test_region_is_case_insensitive(self):
        rb = backends.resolve(BackendConfig(type="datadog", api_key="k", region="EU"))
        assert rb.endpoint == "https://otlp.datadoghq.eu/v1/traces"

    def test_unknown_region_raises(self):
        with pytest.raises(ValueError, match="region"):
            backends.resolve(BackendConfig(type="datadog", api_key="k", region="mars"))

    def test_explicit_endpoint_overrides_region(self):
        rb = backends.resolve(
            BackendConfig(
                type="datadog",
                api_key="k",
                region="eu",
                endpoint="https://otlp.internal/v1/traces",
            )
        )
        assert rb.endpoint == "https://otlp.internal/v1/traces"

    def test_requires_api_key(self):
        with pytest.raises(ValueError, match="api_key"):
            backends.resolve(BackendConfig(type="datadog"))

    def test_key_from_env_names(self, monkeypatch):
        monkeypatch.setenv("DD_API_KEY", "vendor")
        rb = backends.resolve(BackendConfig(type="datadog"))
        assert rb.headers["dd-api-key"] == "vendor"
        monkeypatch.setenv("OTEL_DATADOG_API_KEY", "preferred")
        rb = backends.resolve(BackendConfig(type="datadog"))
        assert rb.headers["dd-api-key"] == "preferred"

    def test_api_key_env_field_selects_the_var(self, monkeypatch):
        monkeypatch.setenv("MY_DD_KEY", "named")
        rb = backends.resolve(BackendConfig(type="datadog", api_key_env="MY_DD_KEY"))
        assert rb.headers["dd-api-key"] == "named"

    def test_endpoint_from_env(self, monkeypatch):
        monkeypatch.setenv("OTEL_DATADOG_ENDPOINT", "http://agent:4318/v1/traces")
        rb = backends.resolve(BackendConfig(type="datadog", api_key="k"))
        assert rb.endpoint == "http://agent:4318/v1/traces"

    def test_llmobs_header_is_on_traces_only(self):
        rb = backends.resolve(BackendConfig(type="datadog", api_key="k"))
        assert rb.target("traces").headers == {"dd-api-key": "k", "dd-otlp-source": "llmobs"}
        assert rb.target("metrics").headers == {"dd-api-key": "k"}
        assert rb.target("logs").headers == {"dd-api-key": "k"}

    def test_user_headers_merge_into_every_signal(self):
        rb = backends.resolve(
            BackendConfig(
                type="datadog",
                api_key="k",
                headers={"dd-api-key": "other", "compute_stats": "true"},
            )
        )
        for signal in ("traces", "metrics", "logs"):
            headers = rb.target(signal).headers
            assert headers["dd-api-key"] == "other"
            assert headers["compute_stats"] == "true"
        assert rb.target("traces").headers["dd-otlp-source"] == "llmobs"
        assert "dd-otlp-source" not in rb.target("metrics").headers

    def test_metrics_use_delta_temporality_and_it_can_be_overridden(self):
        rb = backends.resolve(BackendConfig(type="datadog", api_key="k"))
        assert rb.metrics_temporality == "delta"
        assert spec_for("datadog").temporality == "delta"
        rb = backends.resolve(
            BackendConfig(type="datadog", api_key="k", metrics_temporality="cumulative")
        )
        assert rb.metrics_temporality == "cumulative"

    def test_signal_support_follows_the_spec_and_can_be_overridden(self):
        rb = backends.resolve(BackendConfig(type="datadog", api_key="k", metrics=False, logs=False))
        assert (rb.supports_metrics, rb.supports_logs) == (False, False)

    def test_headers_helper_stands_in_for_the_key(self):
        rb = backends.resolve(
            BackendConfig(
                type="datadog",
                headers={"dd-api-key": "from-helper"},
                headers_helper="echo dd-api-key=from-helper",
            )
        )
        assert rb.headers["dd-otlp-source"] == "llmobs"

    def test_env_var_mode_selects_datadog(self, monkeypatch):
        monkeypatch.setenv("OTEL_DATADOG_API_KEY", "env-key")
        rb = backends.resolve_from_env()
        assert rb is not None
        assert rb.type == "datadog"
        assert rb.headers["dd-api-key"] == "env-key"

    def test_env_var_mode_endpoint_only(self, monkeypatch):
        monkeypatch.setenv("OTEL_DATADOG_ENDPOINT", "http://collector:4318/v1/traces")
        monkeypatch.setenv("OTEL_DATADOG_API_KEY", "env-key")
        rb = backends.resolve_from_env()
        assert rb is not None and rb.endpoint == "http://collector:4318/v1/traces"

    def test_settings_report_lists_the_type(self):
        spec = spec_for("datadog")
        assert spec is not None
        assert spec.ui_rule == "fixed"
        assert spec.ui_by_region["eu"] == "https://app.datadoghq.eu"
        assert {name for name, _desc in spec.env_vars} == {
            "OTEL_DATADOG_ENDPOINT",
            "OTEL_DATADOG_API_KEY",
            "DD_API_KEY",
        }
