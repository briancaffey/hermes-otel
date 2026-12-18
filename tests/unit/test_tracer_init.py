"""Tests for HermesOTelPlugin.init() environment detection logic."""

import base64
from unittest.mock import patch

from _helpers import clear_backend_env as _clear_backend_env

from hermes_otel.backend_config import BackendConfig
from hermes_otel.pipeline import Pipeline
from hermes_otel.plugin_config import HermesOtelConfig
from hermes_otel.tracer import HermesOTelPlugin

# init() hands the resolved backends to build_pipeline (its second argument);
# these tests stub it with a bare Pipeline so no exporter is built.
_BUILD = "hermes_otel.tracer.build_pipeline"


def _env_backend(mock_pipeline):
    """The single resolved backend init() handed to build_pipeline."""
    backends = mock_pipeline.call_args[0][1]
    assert len(backends) == 1, backends
    return backends[0]


def _assert_env_backend(mock_pipeline, endpoint, headers, display_name):
    mock_pipeline.assert_called_once()
    rb = _env_backend(mock_pipeline)
    assert rb.endpoint == endpoint
    assert rb.headers == headers
    assert rb.display_name == display_name


class TestInitPhoenix:
    def test_init_with_otel_endpoint(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            _assert_env_backend(mock_otlp, "http://localhost:6006/v1/traces", None, "Phoenix")

    def test_unexpected_pipeline_error_disables_the_plugin_with_a_traceback(
        self, monkeypatch, caplog
    ):
        """The plugin fails open (#505): a bug in pipeline init is logged with
        its traceback and leaves telemetry off; it never raises into Hermes'
        register()."""
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, side_effect=RuntimeError("boom")):
            with caplog.at_level("ERROR", logger="hermes_otel"):
                assert plugin.init() is False
        assert plugin.is_enabled is False
        failed = [r for r in caplog.records if "pipeline init failed" in r.getMessage()]
        assert len(failed) == 1 and failed[0].exc_info is not None
        assert "boom" in (failed[0].exc_text or str(failed[0].exc_info[1]))

    def test_init_during_interpreter_shutdown_is_quiet(self, monkeypatch, caplog):
        """``hermes chat -q`` failing early runs the first init at exit: the
        SDK cannot start threads then. That is not a plugin failure: no error
        line, no traceback, telemetry stays off."""
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        plugin = HermesOTelPlugin()
        err = RuntimeError("cannot schedule new futures after interpreter shutdown")
        with patch(_BUILD, side_effect=err):
            with caplog.at_level("DEBUG", logger="hermes_otel"):
                assert plugin.init() is False
        assert plugin.is_enabled is False
        assert not [r for r in caplog.records if r.levelname in ("ERROR", "WARNING")]

    def test_init_no_endpoint_returns_false(self, monkeypatch):
        _clear_backend_env(monkeypatch)

        # With the local store disabled, no backend means truly nothing to do.
        plugin = HermesOTelPlugin(config=HermesOtelConfig(local_store_enabled=False))
        assert plugin.init() is False
        assert plugin.is_enabled is False

    def test_init_no_backend_live_only_succeeds(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        import hermes_otel.local_store_registry as ls

        # Zero-config default: no backend, but the in-process local store keeps
        # the plugin enabled (the dashboard's Local store source). Patch the global
        # provider set so we don't mutate process-wide OTel state.
        plugin = HermesOTelPlugin(config=HermesOtelConfig(local_store_enabled=True))
        with patch("hermes_otel.pipeline.trace.set_tracer_provider"):
            try:
                assert plugin.init() is True
                assert plugin.is_enabled is True
                assert plugin.pipeline.local_store_active is True
            finally:
                if ls._LOCAL_STORE is not None:
                    ls._LOCAL_STORE.close()
                ls._LOCAL_STORE = None  # don't leak the singleton into other tests

    def test_all_invalid_backends_fall_back_to_live_only(self, monkeypatch, caplog):
        """Every ``backends:`` entry invalid → local-store-only like an empty config,
        with the warning kept (#610)."""
        _clear_backend_env(monkeypatch)
        import hermes_otel.local_store_registry as ls

        bad = [BackendConfig(type="nope", endpoint="http://x"), BackendConfig(type="langfuse")]
        plugin = HermesOTelPlugin(config=HermesOtelConfig(backends=bad, local_store_enabled=True))
        with patch("hermes_otel.pipeline.trace.set_tracer_provider"):
            try:
                with caplog.at_level("INFO", logger="hermes_otel"):
                    assert plugin.init() is True
                assert plugin.is_enabled is True
                assert plugin.pipeline.local_store_active is True
            finally:
                plugin.shutdown()
                if ls._LOCAL_STORE is not None:
                    ls._LOCAL_STORE.close()
                ls._LOCAL_STORE = None
        messages = [r.getMessage() for r in caplog.records]
        assert any("config.backends had no valid entries" in m for m in messages)
        assert any("local-store-only mode" in m for m in messages)

    def test_one_valid_backend_is_kept_beside_an_invalid_one(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        entries = [
            BackendConfig(type="nope", endpoint="http://x"),
            BackendConfig(type="jaeger", endpoint="http://localhost:4318/v1/traces"),
        ]
        plugin = HermesOTelPlugin(
            config=HermesOtelConfig(backends=entries, local_store_enabled=True)
        )
        with patch(_BUILD, return_value=Pipeline()) as mock_pipeline:
            assert plugin.init() is True
        assert [rb.type for rb in mock_pipeline.call_args[0][1]] == ["jaeger"]

    def test_init_with_explicit_endpoint_arg(self, monkeypatch):
        _clear_backend_env(monkeypatch)

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init(endpoint="http://custom:8080/v1/traces") is True
            _assert_env_backend(mock_otlp, "http://custom:8080/v1/traces", None, "Phoenix")


class TestInitLangfuse:
    def test_init_with_langfuse_plugin_vars(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_LANGFUSE_PUBLIC_API_KEY", "pk-lf-test")
        monkeypatch.setenv("OTEL_LANGFUSE_SECRET_API_KEY", "sk-lf-test")
        monkeypatch.setenv("OTEL_LANGFUSE_ENDPOINT", "https://langfuse.example.com/api/public/otel")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            mock_otlp.assert_called_once()
            rb = _env_backend(mock_otlp)
            assert rb.endpoint == "https://langfuse.example.com/api/public/otel/v1/traces"
            assert rb.display_name == "Langfuse"
            headers = rb.headers
            expected_auth = base64.b64encode(b"pk-lf-test:sk-lf-test").decode()
            assert headers["Authorization"] == f"Basic {expected_auth}"
            assert headers["x-langfuse-ingestion-version"] == "4"

    def test_init_with_langfuse_standard_vars(self, monkeypatch):
        # The SDK-standard keys fill in credentials once an OTEL_LANGFUSE_*
        # variable opts in, but never enable export on their own.
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("LANGFUSE_PUBLIC_KEY", "pk-lf-std")
        monkeypatch.setenv("LANGFUSE_SECRET_KEY", "sk-lf-std")
        monkeypatch.setenv("LANGFUSE_BASE_URL", "https://cloud.langfuse.com")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            assert mock_otlp.call_args[0][1] == []

        monkeypatch.setenv("OTEL_LANGFUSE_ENDPOINT", "https://cloud.langfuse.com")
        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            endpoint = _env_backend(mock_otlp).endpoint
            assert endpoint == "https://cloud.langfuse.com/api/public/otel/v1/traces"

    def test_langfuse_defaults_to_eu_cloud(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_LANGFUSE_PUBLIC_API_KEY", "pk")
        monkeypatch.setenv("OTEL_LANGFUSE_SECRET_API_KEY", "sk")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            endpoint = _env_backend(mock_otlp).endpoint
            assert endpoint == "https://cloud.langfuse.com/api/public/otel/v1/traces"


class TestInitLangSmith:
    """LangSmith is an OTLP preset since #415; ``LANGSMITH_TRACING`` selects nothing."""

    def test_env_opt_in_selects_langsmith_over_otlp(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_LANGSMITH_API_KEY", "lsv2_test_key")
        monkeypatch.setenv("LANGSMITH_PROJECT", "hermes")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_pipeline:
            assert plugin.init() is True
        _assert_env_backend(
            mock_pipeline,
            "https://api.smith.langchain.com/otel/v1/traces",
            {"x-api-key": "lsv2_test_key", "Langsmith-Project": "hermes"},
            "LangSmith",
        )
        rb = _env_backend(mock_pipeline)
        assert rb.type == "langsmith" and rb.supports_metrics is False

    def test_langsmith_takes_priority_over_langfuse(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_LANGSMITH_API_KEY", "lsv2_key")
        monkeypatch.setenv("OTEL_LANGFUSE_PUBLIC_API_KEY", "pk-lf")
        monkeypatch.setenv("OTEL_LANGFUSE_SECRET_API_KEY", "sk-lf")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_pipeline:
            assert plugin.init() is True
        assert _env_backend(mock_pipeline).type == "langsmith"

    def test_vendor_variables_alone_select_nothing(self, monkeypatch, caplog):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("LANGSMITH_TRACING", "true")
        monkeypatch.setenv("LANGSMITH_API_KEY", "lsv2_key")

        # local_store_enabled off so the assertion isolates the opt-in rule.
        plugin = HermesOTelPlugin(config=HermesOtelConfig(local_store_enabled=False))
        with caplog.at_level("INFO", logger="hermes_otel"):
            assert plugin.init() is False
        text = " ".join(r.getMessage() for r in caplog.records)
        assert "LANGSMITH_API_KEY is set" in text and "OTEL_LANGSMITH_API_KEY" in text


class TestInitSigNoz:
    def test_init_self_hosted(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_SIGNOZ_ENDPOINT", "http://localhost:4328/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            _assert_env_backend(mock_otlp, "http://localhost:4328/v1/traces", None, "SigNoz")

    def test_init_cloud_with_ingestion_key(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_SIGNOZ_ENDPOINT", "https://ingest.us.signoz.cloud:443/v1/traces")
        monkeypatch.setenv("OTEL_SIGNOZ_INGESTION_KEY", "sz-key-abc123")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            rb = _env_backend(mock_otlp)
            assert rb.headers == {"signoz-ingestion-key": "sz-key-abc123"}
            assert rb.display_name == "SigNoz"

    def test_langfuse_takes_priority_over_signoz(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_LANGFUSE_PUBLIC_API_KEY", "pk")
        monkeypatch.setenv("OTEL_LANGFUSE_SECRET_API_KEY", "sk")
        monkeypatch.setenv("OTEL_SIGNOZ_ENDPOINT", "http://localhost:4328/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            assert _env_backend(mock_otlp).display_name == "Langfuse"


class TestInitJaeger:
    def test_init_local_jaeger(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_JAEGER_ENDPOINT", "http://localhost:4318/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            _assert_env_backend(mock_otlp, "http://localhost:4318/v1/traces", None, "Jaeger")

    def test_signoz_takes_priority_over_jaeger(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_SIGNOZ_ENDPOINT", "http://localhost:4328/v1/traces")
        monkeypatch.setenv("OTEL_JAEGER_ENDPOINT", "http://localhost:4318/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            assert _env_backend(mock_otlp).display_name == "SigNoz"

    def test_jaeger_takes_priority_over_phoenix(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_JAEGER_ENDPOINT", "http://localhost:4318/v1/traces")
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            assert _env_backend(mock_otlp).display_name == "Jaeger"
            assert _env_backend(mock_otlp).endpoint == "http://localhost:4318/v1/traces"

    def test_jaeger_skips_metrics_init(self, monkeypatch):
        """Jaeger is traces-only — _init_metrics must short-circuit."""
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_JAEGER_ENDPOINT", "http://localhost:4318/v1/traces")

        from opentelemetry.sdk.trace import TracerProvider

        plugin = HermesOTelPlugin()
        # Let the real _init_otlp run so _init_metrics is called with backend_name="Jaeger".
        real_tp = TracerProvider
        with patch("hermes_otel.pipeline.TracerProvider", side_effect=lambda **k: real_tp(**k)):
            plugin.init()
        # No meter provider should have been created for a traces-only backend.
        assert plugin.pipeline.meter is None
        assert plugin.pipeline.meter_provider is None


class TestInitTempo:
    def test_init_local_tempo(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_TEMPO_ENDPOINT", "http://localhost:4318/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            _assert_env_backend(mock_otlp, "http://localhost:4318/v1/traces", None, "Tempo")

    def test_jaeger_takes_priority_over_tempo(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_JAEGER_ENDPOINT", "http://localhost:4318/v1/traces")
        monkeypatch.setenv("OTEL_TEMPO_ENDPOINT", "http://localhost:4318/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            assert _env_backend(mock_otlp).display_name == "Jaeger"

    def test_tempo_takes_priority_over_phoenix(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_TEMPO_ENDPOINT", "http://localhost:4318/v1/traces")
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            assert _env_backend(mock_otlp).display_name == "Tempo"

    def test_tempo_skips_metrics_init(self, monkeypatch):
        """Tempo is traces-only — _init_metrics must short-circuit."""
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_TEMPO_ENDPOINT", "http://localhost:4318/v1/traces")

        from opentelemetry.sdk.trace import TracerProvider

        plugin = HermesOTelPlugin()
        real_tp = TracerProvider
        with patch("hermes_otel.pipeline.TracerProvider", side_effect=lambda **k: real_tp(**k)):
            plugin.init()
        assert plugin.pipeline.meter is None
        assert plugin.pipeline.meter_provider is None


class TestInitWeave:
    def test_env_init_uses_pipeline_to_preserve_resource_attrs(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_WEAVE_API_KEY", "wandb_key")
        monkeypatch.setenv("WANDB_ENTITY", "team")
        monkeypatch.setenv("WANDB_PROJECT", "proj")

        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_pipeline:
            assert plugin.init() is True
            backends_arg = mock_pipeline.call_args[0][1]
            assert len(backends_arg) == 1
            assert backends_arg[0].type == "weave"
            assert backends_arg[0].resource_attributes == {
                "wandb.entity": "team",
                "wandb.project": "proj",
            }

    def test_weave_backend_resource_attrs_reach_provider(self, monkeypatch):
        _clear_backend_env(monkeypatch)

        from opentelemetry.sdk.trace import TracerProvider

        cfg = HermesOtelConfig(
            backends=(
                BackendConfig(
                    type="weave",
                    api_key="wandb_key",
                    entity="team",
                    project="proj",
                ),
            )
        )
        plugin = HermesOTelPlugin(config=cfg)
        captured = {}
        real_tp = TracerProvider

        def _spy(**kwargs):
            captured["resource"] = kwargs["resource"]
            return real_tp(**kwargs)

        with (
            patch("hermes_otel.pipeline.TracerProvider", side_effect=_spy),
            patch("hermes_otel.pipeline.trace.set_tracer_provider"),
        ):
            assert plugin.init() is True

        attrs = dict(captured["resource"].attributes)
        assert attrs["wandb.entity"] == "team"
        assert attrs["wandb.project"] == "proj"
        assert plugin.pipeline.meter is None

    def test_weave_can_use_top_level_resource_attrs(self, monkeypatch):
        _clear_backend_env(monkeypatch)

        rb_config = BackendConfig(type="weave", api_key="wandb_key")
        cfg = HermesOtelConfig(
            resource_attributes={
                "wandb.entity": "team",
                "wandb.project": "proj",
            },
            backends=(rb_config,),
        )
        from hermes_otel import backends as _backends
        from hermes_otel.pipeline import build_resource

        resource = build_resource(cfg, "default", [_backends.resolve(rb_config)])
        attrs = dict(resource.attributes)
        assert attrs["wandb.entity"] == "team"
        assert attrs["wandb.project"] == "proj"

    def test_conflicting_weave_resource_attrs_fail_init(self, monkeypatch):
        _clear_backend_env(monkeypatch)

        cfg = HermesOtelConfig(
            resource_attributes={
                "wandb.entity": "team-a",
                "wandb.project": "proj",
            },
            backends=(
                BackendConfig(
                    type="weave",
                    api_key="wandb_key",
                    entity="team-b",
                    project="proj",
                ),
            ),
        )
        plugin = HermesOTelPlugin(config=cfg)
        assert plugin.init() is False


class TestInitOtelUnavailable:
    def test_returns_false_when_otel_not_available(self, monkeypatch):
        import hermes_otel.tracer as tracer_mod

        monkeypatch.setattr(tracer_mod, "_OTEL_AVAILABLE", False)

        plugin = HermesOTelPlugin()
        assert plugin.init() is False


class TestConfigDisabled:
    def test_init_returns_false_when_config_disabled(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        from hermes_otel.plugin_config import HermesOtelConfig

        plugin = HermesOTelPlugin(config=HermesOtelConfig(enabled=False))
        # The pipeline should NOT be wired because we short-circuit on disabled.
        with patch(_BUILD) as mock_otlp:
            assert plugin.init() is False
            mock_otlp.assert_not_called()


class TestResourceAttributes:
    def test_resource_attributes_merged(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        from opentelemetry.sdk.trace import TracerProvider

        from hermes_otel.plugin_config import HermesOtelConfig

        cfg = HermesOtelConfig(
            resource_attributes={"env": "prod", "region": "us-east-1"},
            global_tags={"team": "platform"},
            project_name="cfg-project",
        )
        plugin = HermesOTelPlugin(config=cfg)
        captured = {}

        real_tp = TracerProvider

        def _spy(**kwargs):
            captured["resource"] = kwargs["resource"]
            return real_tp(**kwargs)

        with patch("hermes_otel.pipeline.TracerProvider", side_effect=_spy):
            plugin.init()

        attrs = dict(captured["resource"].attributes)
        assert attrs["service.name"] == "hermes-agent"
        assert attrs["env"] == "prod"
        assert attrs["region"] == "us-east-1"
        assert attrs["team"] == "platform"
        assert attrs["openinference.project.name"] == "cfg-project"

    def test_resource_attributes_override_global_tags(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        from opentelemetry.sdk.trace import TracerProvider

        from hermes_otel.plugin_config import HermesOtelConfig

        cfg = HermesOtelConfig(
            global_tags={"env": "staging"},
            resource_attributes={"env": "prod"},
        )
        plugin = HermesOTelPlugin(config=cfg)
        captured = {}
        real_tp = TracerProvider

        def _spy(**kwargs):
            captured["resource"] = kwargs["resource"]
            return real_tp(**kwargs)

        with patch("hermes_otel.pipeline.TracerProvider", side_effect=_spy):
            plugin.init()
        assert dict(captured["resource"].attributes)["env"] == "prod"

    def test_user_can_override_service_name(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        from opentelemetry.sdk.trace import TracerProvider

        from hermes_otel.plugin_config import HermesOtelConfig

        cfg = HermesOtelConfig(resource_attributes={"service.name": "custom-svc"})
        plugin = HermesOTelPlugin(config=cfg)
        captured = {}
        real_tp = TracerProvider

        def _spy(**kwargs):
            captured["resource"] = kwargs["resource"]
            return real_tp(**kwargs)

        with patch("hermes_otel.pipeline.TracerProvider", side_effect=_spy):
            plugin.init()
        assert dict(captured["resource"].attributes)["service.name"] == "custom-svc"

    def test_project_name_env_fallback(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")
        monkeypatch.setenv("OTEL_PROJECT_NAME", "env-project")

        from opentelemetry.sdk.trace import TracerProvider

        from hermes_otel.plugin_config import HermesOtelConfig

        plugin = HermesOTelPlugin(config=HermesOtelConfig())
        captured = {}
        real_tp = TracerProvider

        def _spy(**kwargs):
            captured["resource"] = kwargs["resource"]
            return real_tp(**kwargs)

        with patch("hermes_otel.pipeline.TracerProvider", side_effect=_spy):
            plugin.init()
        assert dict(captured["resource"].attributes)["openinference.project.name"] == "env-project"

    def test_config_project_name_supersedes_env(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")
        monkeypatch.setenv("OTEL_PROJECT_NAME", "env-project")

        from opentelemetry.sdk.trace import TracerProvider

        from hermes_otel.plugin_config import HermesOtelConfig

        cfg = HermesOtelConfig(project_name="cfg-wins")
        plugin = HermesOTelPlugin(config=cfg)
        captured = {}
        real_tp = TracerProvider

        def _spy(**kwargs):
            captured["resource"] = kwargs["resource"]
            return real_tp(**kwargs)

        with patch("hermes_otel.pipeline.TracerProvider", side_effect=_spy):
            plugin.init()
        assert dict(captured["resource"].attributes)["openinference.project.name"] == "cfg-wins"


class TestSampling:
    def test_no_sampler_when_rate_none(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        from opentelemetry.sdk.trace import TracerProvider

        from hermes_otel.plugin_config import HermesOtelConfig

        plugin = HermesOTelPlugin(config=HermesOtelConfig(sample_rate=None))
        captured = {}
        real_tp = TracerProvider

        def _spy(**kwargs):
            captured["kwargs"] = kwargs
            return real_tp(**kwargs)

        with patch("hermes_otel.pipeline.TracerProvider", side_effect=_spy):
            plugin.init()
        assert "sampler" not in captured["kwargs"]

    def test_sampler_attached_when_rate_set(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")

        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.sampling import ParentBased

        from hermes_otel.plugin_config import HermesOtelConfig

        plugin = HermesOTelPlugin(config=HermesOtelConfig(sample_rate=0.3))
        captured = {}
        real_tp = TracerProvider

        def _spy(**kwargs):
            captured["kwargs"] = kwargs
            return real_tp(**kwargs)

        with patch("hermes_otel.pipeline.TracerProvider", side_effect=_spy):
            plugin.init()
        sampler = captured["kwargs"].get("sampler")
        assert isinstance(sampler, ParentBased)


class TestEnvBackendKeepsCapabilities:
    """#90: env-configured backends must reach the pipeline fully resolved."""

    def test_signoz_env_keeps_logs_support(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_SIGNOZ_ENDPOINT", "https://ingest.us.signoz.cloud:443/v1/traces")
        monkeypatch.setenv("OTEL_SIGNOZ_INGESTION_KEY", "sz-key")
        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            rb = _env_backend(mock_otlp)
            assert rb.type == "signoz"
            assert rb.supports_logs is True
            assert rb.supports_metrics is True

    def test_parseable_env_keeps_per_signal_headers(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PARSEABLE_ENDPOINT", "http://localhost:8000/v1/traces")
        monkeypatch.setenv("OTEL_PARSEABLE_API_KEY", "pk")
        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            rb = _env_backend(mock_otlp)
            assert rb.type == "parseable"
            assert rb.metrics_headers and rb.logs_headers
            assert rb.metrics_headers.get("X-P-Stream") != rb.headers.get("X-P-Stream")

    def test_phoenix_env_is_traces_only(self, monkeypatch):
        _clear_backend_env(monkeypatch)
        monkeypatch.setenv("OTEL_PHOENIX_ENDPOINT", "http://localhost:6006/v1/traces")
        plugin = HermesOTelPlugin()
        with patch(_BUILD, return_value=Pipeline()) as mock_otlp:
            assert plugin.init() is True
            rb = _env_backend(mock_otlp)
            assert rb.supports_logs is False
