"""Tests for hermes_otel.log_handler — the OTel logs pipeline.

Covers the three parts the tracer depends on:

* :func:`build_log_processors` — filters by ``supports_logs``, builds one
  :class:`BatchLogRecordProcessor` per log-capable backend.
* :func:`install_handler` — attaches an OTel ``LoggingHandler`` to the
  right Python logger, sets level appropriately, is idempotent across
  repeated installs, and filters out OTel-internal logger records.
* :mod:`hermes_otel.severity` — the level spellings the pipeline is configured with.
"""

from __future__ import annotations

import logging
from unittest.mock import MagicMock, patch

import pytest

from hermes_otel import log_handler
from hermes_otel.backends import _ResolvedBackend
from hermes_otel.severity import otel_severity, python_level
from hermes_otel.testing import attach_logs, attach_pipeline

# ── python_level ───────────────────────────────────────────────────────────


class TestPythonLevel:
    def test_named_levels(self):
        assert python_level("DEBUG") == logging.DEBUG
        assert python_level("INFO") == logging.INFO
        assert python_level("warning") == logging.WARNING
        assert python_level("Error") == logging.ERROR

    def test_otel_spellings_and_trace(self):
        assert python_level("WARN") == logging.WARNING and python_level("FATAL") == logging.CRITICAL
        assert python_level("trace") == 5  # below DEBUG, where OTel puts it (#521)

    def test_numeric_level(self):
        assert python_level("20") == 20
        assert python_level("40") == 40

    def test_unknown_falls_back_to_default(self):
        assert python_level("bogus") == logging.INFO
        assert python_level("") == logging.INFO
        assert python_level(None) == logging.INFO

    def test_custom_default(self):
        assert python_level(None, default=logging.WARNING) == logging.WARNING


# ── Endpoint derivation ─────────────────────────────────────────────────────


class TestDeriveLogsEndpoint:
    def test_swaps_traces_suffix(self):
        rb = _ResolvedBackend(type="otlp", endpoint="http://localhost:4318/v1/traces")
        assert rb.target("logs").endpoint == "http://localhost:4318/v1/logs"

    def test_passthrough_when_no_traces_suffix(self):
        # Some backends expose non-suffixed OTLP endpoints; leave them alone
        # so the caller can hand the exporter what they explicitly configured.
        rb = _ResolvedBackend(type="otlp", endpoint="http://collector.example/otlp")
        assert rb.target("logs").endpoint == "http://collector.example/otlp"


# ── build_log_processors ────────────────────────────────────────────────────


@pytest.fixture
def fake_otlp_exporter():
    """Stub OTLPLogExporter so tests don't open real network sockets."""
    with patch.object(log_handler, "OTLPLogExporter", new=MagicMock()) as m:
        yield m


class TestBuildLogProcessors:
    def test_skips_backends_that_dont_support_logs(self, fake_otlp_exporter):
        backends = [
            _ResolvedBackend(
                type="tempo",
                endpoint="http://tempo:4318/v1/traces",
                supports_logs=False,
            ),
            _ResolvedBackend(
                type="otlp",
                endpoint="http://otlp:4318/v1/traces",
                supports_logs=True,
            ),
        ]
        procs = log_handler.build_log_processors(backends)
        assert len(procs) == 1
        _proc, backend = procs[0]
        assert backend.type == "otlp"

    def test_empty_list_when_nothing_supports_logs(self, fake_otlp_exporter):
        backends = [
            _ResolvedBackend(type="phoenix", endpoint="x", supports_logs=False),
            _ResolvedBackend(type="jaeger", endpoint="x", supports_logs=False),
        ]
        assert log_handler.build_log_processors(backends) == []

    def test_uses_derived_logs_endpoint(self, fake_otlp_exporter):
        backends = [
            _ResolvedBackend(
                type="otlp",
                endpoint="http://collector:4318/v1/traces",
                supports_logs=True,
            )
        ]
        log_handler.build_log_processors(backends)
        fake_otlp_exporter.assert_called_once()
        call_kwargs = fake_otlp_exporter.call_args.kwargs
        assert call_kwargs["endpoint"] == "http://collector:4318/v1/logs"

    def test_empty_logs_headers_replace_the_trace_headers(self, fake_otlp_exporter):
        # GreptimeDB (#363): the trace pipeline header must not reach /v1/logs
        # (400 "Unsupported pipeline for logs"), so an empty ``logs_headers``
        # means "none", not "fall back to the trace headers".
        backends = [
            _ResolvedBackend(
                type="greptime",
                endpoint="http://g:4000/v1/otlp/v1/traces",
                headers={"X-Greptime-Pipeline-Name": "greptime_trace_v1"},
                logs_headers={},
                supports_logs=True,
            )
        ]
        log_handler.build_log_processors(backends, extra_headers={"X-Global": "b"})
        kwargs = fake_otlp_exporter.call_args.kwargs
        assert kwargs["endpoint"] == "http://g:4000/v1/otlp/v1/logs"
        assert kwargs["headers"] == {"X-Global": "b"}

    def test_merges_extra_headers_over_backend_headers(self, fake_otlp_exporter):
        backends = [
            _ResolvedBackend(
                type="otlp",
                endpoint="http://c:4318/v1/traces",
                headers={"X-From-Backend": "a", "X-Both": "backend"},
                supports_logs=True,
            )
        ]
        log_handler.build_log_processors(
            backends,
            extra_headers={"X-Global": "b", "X-Both": "global"},
        )
        headers = fake_otlp_exporter.call_args.kwargs["headers"]
        # Per-backend headers win on key collision (they carry resolver-built
        # auth): the _ResolvedBackend.target rule the span and metric exporters use too.
        assert headers == {
            "X-From-Backend": "a",
            "X-Global": "b",
            "X-Both": "backend",
        }

    def test_exporter_failure_is_isolated(self):
        backends = [
            _ResolvedBackend(type="otlp", endpoint="x", supports_logs=True),
            _ResolvedBackend(type="otlp", endpoint="y", supports_logs=True),
        ]
        # First backend explodes, second must still succeed.
        with patch.object(
            log_handler,
            "OTLPLogExporter",
            side_effect=[RuntimeError("boom"), MagicMock()],
        ):
            procs = log_handler.build_log_processors(backends)
        assert len(procs) == 1


# ── install_handler ─────────────────────────────────────────────────────────


@pytest.fixture
def clean_root_logger():
    """Strip any handlers we install and restore the root logger on teardown."""
    root = logging.getLogger()
    saved_handlers = list(root.handlers)
    saved_level = root.level
    yield root
    # Remove anything this test installed and restore prior state.
    for h in list(root.handlers):
        if getattr(h, log_handler._HANDLER_MARKER, False):
            root.removeHandler(h)
    root.setLevel(saved_level)
    # Preserve handlers the test framework may have added.
    for h in list(root.handlers):
        if h not in saved_handlers:
            root.removeHandler(h)
    for h in saved_handlers:
        if h not in root.handlers:
            root.addHandler(h)


class TestInstallHandler:
    def _fake_processors(self, n=1):
        return [
            (MagicMock(), _ResolvedBackend(type="otlp", endpoint="x", supports_logs=True))
            for _ in range(n)
        ]

    def _resource(self):
        from opentelemetry.sdk.resources import Resource

        return Resource.create({"service.name": "hermes-otel-test"})

    def test_returns_none_when_no_processors(self):
        provider = log_handler.install_handler(
            resource=self._resource(),
            processors=[],
            level=logging.INFO,
        )
        assert provider is None

    def test_attaches_to_root_by_default(self, clean_root_logger):
        log_handler.install_handler(
            resource=self._resource(),
            processors=self._fake_processors(),
            level=logging.INFO,
        )
        markers = [
            h for h in clean_root_logger.handlers if getattr(h, log_handler._HANDLER_MARKER, False)
        ]
        assert len(markers) == 1

    def test_attaches_to_named_logger_when_requested(self, clean_root_logger):
        log_handler.install_handler(
            resource=self._resource(),
            processors=self._fake_processors(),
            level=logging.INFO,
            attach_logger="hermes_otel_test_scoped",
        )
        target = logging.getLogger("hermes_otel_test_scoped")
        try:
            markers = [h for h in target.handlers if getattr(h, log_handler._HANDLER_MARKER, False)]
            assert len(markers) == 1
            # Root gets nothing — scoped install must not leak.
            root_markers = [
                h
                for h in clean_root_logger.handlers
                if getattr(h, log_handler._HANDLER_MARKER, False)
            ]
            assert root_markers == []
        finally:
            for h in list(target.handlers):
                if getattr(h, log_handler._HANDLER_MARKER, False):
                    target.removeHandler(h)

    def test_is_idempotent_across_reinstalls(self, clean_root_logger):
        log_handler.install_handler(
            resource=self._resource(),
            processors=self._fake_processors(),
            level=logging.INFO,
        )
        log_handler.install_handler(
            resource=self._resource(),
            processors=self._fake_processors(),
            level=logging.INFO,
        )
        log_handler.install_handler(
            resource=self._resource(),
            processors=self._fake_processors(),
            level=logging.INFO,
        )
        markers = [
            h for h in clean_root_logger.handlers if getattr(h, log_handler._HANDLER_MARKER, False)
        ]
        assert len(markers) == 1, "should replace, not stack, prior installs"

    def test_raises_target_level_to_match_handler(self, clean_root_logger):
        clean_root_logger.setLevel(logging.ERROR)
        log_handler.install_handler(
            resource=self._resource(),
            processors=self._fake_processors(),
            level=logging.DEBUG,
        )
        assert clean_root_logger.level <= logging.DEBUG

    def test_leaves_target_level_alone_when_already_low_enough(self, clean_root_logger):
        clean_root_logger.setLevel(logging.DEBUG)
        log_handler.install_handler(
            resource=self._resource(),
            processors=self._fake_processors(),
            level=logging.WARNING,
        )
        # We only LOWER the effective level — never raise it.
        assert clean_root_logger.level == logging.DEBUG

    def test_provider_shutdown_flushes_every_backend(self, tmp_path):
        """opentelemetry-sdk 1.46 calls ``shutdown(timeout_millis=...)`` on each processor in
        turn; one that cannot take it stops the loop before the backends' batchers flush."""
        from helpers.otel_logs import InMemoryLogExporter
        from opentelemetry.sdk._logs.export import BatchLogRecordProcessor

        from hermes_otel.local_store import LocalStore

        first, second = InMemoryLogExporter(), InMemoryLogExporter()
        backend = _ResolvedBackend(type="otlp", endpoint="x", supports_logs=True)
        store = LocalStore(db_path=str(tmp_path / "live.db"))
        name = "hermes_otel_test_shutdown"
        # The enricher and the live sink run first; each backend's batcher holds the
        # line until the provider shuts down.
        provider = log_handler.install_handler(
            resource=self._resource(),
            processors=[
                (BatchLogRecordProcessor(exporter, schedule_delay_millis=60_000), backend)
                for exporter in (first, second)
            ],
            level=logging.INFO,
            attach_logger=name,
            local_store=store,
        )
        try:
            logging.getLogger(name).warning("queued line")
            provider.shutdown()
        finally:
            log_handler.uninstall_handler(name)
            store.close()

        for exporter in (first, second):
            assert [r.log_record.body for r in exporter.get_finished_logs()] == ["queued line"]


# ── OTel-internal filter ────────────────────────────────────────────────────


class TestLgtmBackendType:
    """The `lgtm` backend type: alias over `otlp` with nicer display name."""

    def test_lgtm_resolves_as_logs_capable(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        rb = backends.resolve(
            BackendConfig(type="lgtm", endpoint="http://localhost:4318/v1/traces")
        )
        assert rb.type == "lgtm"
        assert rb.display_name == "LGTM"
        assert rb.supports_metrics is True
        assert rb.supports_logs is True

    def test_lgtm_requires_endpoint(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        with pytest.raises(ValueError, match="endpoint"):
            backends.resolve(BackendConfig(type="lgtm"))

    def test_lgtm_allows_name_override(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        rb = backends.resolve(
            BackendConfig(
                type="lgtm",
                name="prod-lgtm",
                endpoint="http://collector:4318/v1/traces",
            )
        )
        assert rb.display_name == "prod-lgtm"

    def test_tempo_remains_traces_only(self):
        """Sanity: don't let LGTM's addition change tempo's behavior."""
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        rb = backends.resolve(
            BackendConfig(type="tempo", endpoint="http://localhost:4318/v1/traces")
        )
        assert rb.supports_metrics is False
        assert rb.supports_logs is False


class TestUptraceBackendType:
    """The `uptrace` backend type: DSN-based auth, all three signals."""

    def test_uptrace_resolves_with_dsn(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        rb = backends.resolve(
            BackendConfig(
                type="uptrace",
                endpoint="http://localhost:14318/v1/traces",
                dsn="http://project1_secret@localhost:14318?grpc=14317",
            )
        )
        assert rb.type == "uptrace"
        assert rb.display_name == "Uptrace"
        assert rb.supports_metrics is True
        assert rb.supports_logs is True
        assert rb.headers is not None
        assert rb.headers.get("uptrace-dsn") == (
            "http://project1_secret@localhost:14318?grpc=14317"
        )

    def test_uptrace_requires_endpoint(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        with pytest.raises(ValueError, match="endpoint"):
            backends.resolve(BackendConfig(type="uptrace", dsn="http://t@h:14318"))

    def test_uptrace_requires_dsn(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        with pytest.raises(ValueError, match="dsn"):
            backends.resolve(
                BackendConfig(
                    type="uptrace",
                    endpoint="http://localhost:14318/v1/traces",
                )
            )

    def test_uptrace_dsn_from_env(self, monkeypatch):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        monkeypatch.setenv("UPTRACE_DSN", "http://token@host:14318?grpc=14317")
        rb = backends.resolve(
            BackendConfig(
                type="uptrace",
                endpoint="http://localhost:14318/v1/traces",
            )
        )
        assert rb.headers["uptrace-dsn"] == "http://token@host:14318?grpc=14317"

    def test_uptrace_user_headers_merge_on_top(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        rb = backends.resolve(
            BackendConfig(
                type="uptrace",
                endpoint="http://localhost:14318/v1/traces",
                dsn="http://t@h:14318",
                headers={"X-Extra": "1"},
            )
        )
        assert rb.headers["X-Extra"] == "1"
        assert rb.headers["uptrace-dsn"] == "http://t@h:14318"


class TestOpenObserveBackendType:
    """The `openobserve` backend: Basic auth + stream-name, all three signals."""

    def test_openobserve_resolves_with_basic_auth(self):
        import base64

        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        rb = backends.resolve(
            BackendConfig(
                type="openobserve",
                endpoint="http://localhost:5080/api/default/v1/traces",
                user="root@example.com",
                password="Complexpass#123",
            )
        )
        assert rb.type == "openobserve"
        assert rb.display_name == "OpenObserve"
        assert rb.supports_metrics is True
        assert rb.supports_logs is True
        expected_auth = base64.b64encode(b"root@example.com:Complexpass#123").decode()
        assert rb.headers["Authorization"] == f"Basic {expected_auth}"
        assert rb.headers["stream-name"] == "default"

    def test_openobserve_requires_endpoint(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        with pytest.raises(ValueError, match="endpoint"):
            backends.resolve(BackendConfig(type="openobserve", user="u", password="p"))

    def test_openobserve_requires_credentials(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        with pytest.raises(ValueError, match="user and password"):
            backends.resolve(
                BackendConfig(
                    type="openobserve",
                    endpoint="http://localhost:5080/api/default/v1/traces",
                )
            )

    def test_openobserve_credentials_from_env(self, monkeypatch):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        monkeypatch.setenv("OPENOBSERVE_USER", "root@example.com")
        monkeypatch.setenv("OPENOBSERVE_PASSWORD", "Complexpass#123")
        rb = backends.resolve(
            BackendConfig(
                type="openobserve",
                endpoint="http://localhost:5080/api/default/v1/traces",
            )
        )
        assert "Authorization" in rb.headers

    def test_openobserve_custom_stream_name(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        rb = backends.resolve(
            BackendConfig(
                type="openobserve",
                endpoint="http://localhost:5080/api/myorg/v1/traces",
                user="u",
                password="p",
                stream_name="my-stream",
            )
        )
        assert rb.headers["stream-name"] == "my-stream"


class TestParseableBackendType:
    """Parseable backend uses signal-specific dataset and source headers."""

    def test_parseable_resolves_all_signal_headers(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        rb = backends.resolve(
            BackendConfig(
                type="parseable",
                endpoint="https://parseable.example.com/v1/traces",
                api_key="p-key",
            )
        )

        assert rb.type == "parseable"
        assert rb.display_name == "Parseable"
        assert rb.supports_metrics is True
        assert rb.supports_logs is True
        assert rb.headers == {
            "X-API-Key": "p-key",
            "X-P-Stream": "hermes-traces",
            "X-P-Log-Source": "otel-traces",
        }
        assert rb.metrics_headers["X-P-Stream"] == "hermes-metrics"
        assert rb.metrics_headers["X-P-Log-Source"] == "otel-metrics"
        assert rb.logs_headers["X-P-Stream"] == "hermes-logs"
        assert rb.logs_headers["X-P-Log-Source"] == "otel-logs"

    def test_parseable_custom_datasets_and_headers(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        rb = backends.resolve(
            BackendConfig(
                type="parseable",
                endpoint="https://parseable.example.com/v1/traces",
                api_key="p-key",
                traces_dataset="prod-traces",
                metrics_dataset="prod-metrics",
                logs_dataset="prod-logs",
                headers={"X-Tenant": "acme"},
            )
        )

        assert rb.headers["X-P-Stream"] == "prod-traces"
        assert rb.metrics_headers["X-P-Stream"] == "prod-metrics"
        assert rb.logs_headers["X-P-Stream"] == "prod-logs"
        assert rb.logs_headers["X-Tenant"] == "acme"

    def test_parseable_requires_endpoint_and_api_key(self):
        from hermes_otel import backends
        from hermes_otel.backend_config import BackendConfig

        with pytest.raises(ValueError, match="endpoint"):
            backends.resolve(BackendConfig(type="parseable", api_key="p-key"))
        with pytest.raises(ValueError, match="api_key"):
            backends.resolve(
                BackendConfig(
                    type="parseable",
                    endpoint="https://parseable.example.com/v1/traces",
                )
            )

    def test_parseable_resolves_from_env(self, monkeypatch):
        from hermes_otel import backends

        monkeypatch.setenv("OTEL_PARSEABLE_ENDPOINT", "https://parseable.example.com/v1/traces")
        monkeypatch.setenv("PARSEABLE_API_KEY", "env-key")
        monkeypatch.setenv("PARSEABLE_TRACES_DATASET", "env-traces")

        rb = backends.resolve_from_env()

        assert rb.type == "parseable"
        assert rb.headers["X-API-Key"] == "env-key"
        assert rb.headers["X-P-Stream"] == "env-traces"


class TestDefaultLoggerRulesFilter:
    """``_LoggerRulesFilter()`` with no rules carries the built-in exclusions."""

    def _record(self, name: str, level: int = logging.DEBUG) -> logging.LogRecord:
        return logging.LogRecord(
            name=name,
            level=level,
            pathname=__file__,
            lineno=1,
            msg="test",
            args=(),
            exc_info=None,
        )

    def test_drops_opentelemetry_records(self):
        f = log_handler._LoggerRulesFilter()
        assert f.filter(self._record("opentelemetry.sdk._logs.export")) is False

    @pytest.mark.parametrize(
        "logger_name",
        [
            "urllib3.connectionpool",
            "urllib3.util.retry",
            "httpx",
            "httpcore.http11",
            "requests.adapters",
        ],
    )
    def test_drops_http_client_records(self, logger_name):
        """HTTP-client DEBUG logs would loop if we forwarded them."""
        f = log_handler._LoggerRulesFilter()
        assert f.filter(self._record(logger_name)) is False

    def test_keeps_application_records(self):
        f = log_handler._LoggerRulesFilter()
        assert f.filter(self._record("hermes_otel.hooks", level=logging.INFO)) is True
        assert f.filter(self._record("hermes.gateway", level=logging.INFO)) is True
        assert f.filter(self._record("myapp.module", level=logging.INFO)) is True


# ── tracer wiring ──────────────────────────────────────────────────────────


class TestTracerLogsPipelineWiring:
    """Integration between plugin_config, backends, and tracer for the logs path."""

    def _capable_backend(self):
        return _ResolvedBackend(
            type="otlp",
            endpoint="http://localhost:4318/v1/traces",
            display_name="OTLP",
            supports_logs=True,
        )

    def test_skipped_when_capture_logs_false(self):
        from opentelemetry.sdk.resources import Resource

        from hermes_otel.plugin_config import HermesOtelConfig
        from hermes_otel.tracer import HermesOTelPlugin

        plugin = HermesOTelPlugin(config=HermesOtelConfig(capture_logs=False))
        with patch.object(log_handler, "build_log_processors") as mock_build:
            pipeline = attach_logs(plugin, [self._capable_backend()], resource=Resource.create({}))
        mock_build.assert_not_called()
        assert pipeline.logger_provider is None
        assert pipeline.log_processors == []

    def test_installs_handler_when_capture_logs_true(self, clean_root_logger):
        from opentelemetry.sdk.resources import Resource

        from hermes_otel.plugin_config import HermesOtelConfig
        from hermes_otel.tracer import HermesOTelPlugin

        cfg = HermesOtelConfig(capture_logs=True, log_level="DEBUG")
        plugin = HermesOTelPlugin(config=cfg)

        with patch.object(log_handler, "OTLPLogExporter", new=MagicMock()):
            pipeline = attach_logs(
                plugin, [self._capable_backend()], resource=Resource.create({"service.name": "t"})
            )

        assert pipeline.logger_provider is not None
        assert len(pipeline.log_processors) == 1
        # Handler reached the root logger with our marker.
        markers = [
            h for h in clean_root_logger.handlers if getattr(h, log_handler._HANDLER_MARKER, False)
        ]
        assert len(markers) == 1

    def test_warns_when_no_backend_supports_logs(self, caplog):
        from opentelemetry.sdk.resources import Resource

        from hermes_otel.plugin_config import HermesOtelConfig
        from hermes_otel.tracer import HermesOTelPlugin

        cfg = HermesOtelConfig(capture_logs=True)
        plugin = HermesOTelPlugin(config=cfg)
        traces_only = _ResolvedBackend(type="tempo", endpoint="x", supports_logs=False)

        with caplog.at_level("WARNING", logger="hermes_otel"):
            pipeline = attach_logs(plugin, [traces_only], resource=Resource.create({}))

        assert pipeline.logger_provider is None
        assert any("no configured backend accepts OTLP logs" in r.message for r in caplog.records)

    def test_local_store_alone_gets_a_provider(self, clean_root_logger, caplog, tmp_path):
        from opentelemetry.sdk.resources import Resource

        from hermes_otel import local_store_registry as reg
        from hermes_otel.local_store import LocalStore
        from hermes_otel.plugin_config import HermesOtelConfig
        from hermes_otel.tracer import HermesOTelPlugin

        plugin = HermesOTelPlugin(
            config=HermesOtelConfig(capture_logs=True, local_store_enabled=True)
        )
        store = LocalStore(db_path=str(tmp_path / "live.db"))
        pipeline = attach_pipeline(plugin, resource=Resource.create({}), local_store_active=True)
        traces_only = _ResolvedBackend(type="tempo", endpoint="x", supports_logs=False)
        with (
            patch.object(reg, "get_local_store", return_value=store),
            caplog.at_level("INFO", logger="hermes_otel"),
        ):
            attach_logs(plugin, [traces_only])
        try:
            assert pipeline.logger_provider is not None
            assert pipeline.log_processors == []
            assert any("local store only" in r.message for r in caplog.records)
            # Only the plugin's own warnings count: an earlier test's shut-down
            # global MeterProvider makes the OTel SDK log one of its own here.
            assert not any(
                r.levelname == "WARNING" and r.name.startswith("hermes_otel")
                for r in caplog.records
            )
        finally:
            log_handler.uninstall_handler(None)
            store.close()

    def test_force_flush_drains_logger_provider(self):
        from hermes_otel.pipeline import Pipeline

        pipeline = Pipeline(logger_provider=MagicMock())
        pipeline.force_flush()
        pipeline.logger_provider.force_flush.assert_called_once_with(timeout_millis=2000)


def _fake(prefix: str, body: str) -> str:
    """A credential-shaped string assembled at runtime (never a literal key in source)."""
    return prefix + body


def _pipeline(resolve=None, tracker=None, local_store=None, redact=True):
    """A real provider: enricher, optional live sink, in-memory exporter; one scoped logger."""
    from helpers.otel_logs import InMemoryLogExporter, logging_handler
    from opentelemetry.sdk._logs import LoggerProvider
    from opentelemetry.sdk._logs.export import SimpleLogRecordProcessor
    from opentelemetry.sdk.resources import Resource

    exporter = InMemoryLogExporter()
    provider = LoggerProvider(resource=Resource.create({}))
    provider.add_log_record_processor(
        log_handler.HermesLogProcessor(resolve=resolve, tracker=tracker, redact=redact)
    )
    if local_store is not None:
        provider.add_log_record_processor(log_handler.LocalStoreLogProcessor(local_store))
    provider.add_log_record_processor(SimpleLogRecordProcessor(exporter))
    handler = logging_handler(level=logging.INFO, logger_provider=provider)
    lg = logging.getLogger("test.enricher")
    lg.setLevel(logging.INFO)
    lg.propagate = False
    lg.addHandler(handler)
    return lg, exporter, handler


class TestHermesLogProcessor:
    """Attribution never guesses, host internals never leave, secrets never leave (#265)."""

    @pytest.fixture()
    def span(self):
        from opentelemetry.sdk.trace import TracerProvider

        tracer = TracerProvider().get_tracer("t")
        s = tracer.start_span("session.abc", attributes={"hermes.platform": "telegram"})
        try:
            yield s
        finally:
            s.end()

    @pytest.fixture()
    def pipe(self):
        holder: dict = {"found": None, "tracker": None}
        lg, exporter, handler = _pipeline(
            resolve=lambda: holder["found"], tracker=_FakeTracker(holder)
        )
        try:
            yield lg, exporter, holder
        finally:
            lg.removeHandler(handler)

    def test_single_session_tier(self, pipe, span):
        lg, exporter, holder = pipe
        holder["found"] = ("sess-1", span)
        lg.info("tool terminal completed")
        (rec,) = exporter.get_finished_logs()
        ctx = span.get_span_context()
        r = rec.log_record
        assert r.trace_id == ctx.trace_id and r.span_id == ctx.span_id
        assert r.trace_flags == ctx.trace_flags
        assert r.attributes["hermes.session_id"] == "sess-1"
        assert r.attributes["gen_ai.conversation.id"] == "sess-1"
        assert r.attributes["hermes.log.attribution"] == "single_session"

    def test_unattributed_without_a_session(self, pipe):
        lg, exporter, holder = pipe
        lg.info("gateway housekeeping")
        (rec,) = exporter.get_finished_logs()
        attrs = rec.log_record.attributes or {}
        assert not rec.log_record.trace_id
        assert "hermes.session_id" not in attrs and "hermes.log.attribution" not in attrs

    def test_context_tier_keeps_a_current_span(self, pipe, span):
        from opentelemetry import trace as otel_trace
        from opentelemetry.sdk.trace import TracerProvider

        lg, exporter, holder = pipe
        holder["found"] = ("sess-1", span)  # would be used by the single-session tier
        tracer = TracerProvider().get_tracer("t")
        with tracer.start_as_current_span("current") as current:
            lg.info("inside a current span")
        (rec,) = exporter.get_finished_logs()
        assert rec.log_record.trace_id == current.get_span_context().trace_id
        assert rec.log_record.trace_id != span.get_span_context().trace_id
        assert rec.log_record.attributes["hermes.log.attribution"] == "context"
        assert otel_trace.get_current_span() is otel_trace.INVALID_SPAN

    def test_session_tag_tier_is_exact_under_concurrent_sessions(self, pipe, span):
        lg, exporter, holder = pipe
        holder["found"] = None  # two sessions active: the single-session rule abstains
        holder["tracker"] = {"sess-2": span}
        lg.info("worker line", extra={"session_tag": " [sess-2]"})
        (rec,) = exporter.get_finished_logs()
        r = rec.log_record
        assert r.trace_id == span.get_span_context().trace_id
        assert r.attributes["hermes.session_id"] == "sess-2"
        assert r.attributes["hermes.platform"] == "telegram"  # from the session root span
        assert r.attributes["hermes.log.attribution"] == "session_tag"
        assert "session_tag" not in r.attributes

    def test_session_tag_without_an_open_span_keeps_the_session(self, pipe):
        lg, exporter, holder = pipe
        lg.info("between turns", extra={"session_tag": " [sess-9]"})
        (rec,) = exporter.get_finished_logs()
        r = rec.log_record
        assert not r.trace_id
        assert r.attributes["hermes.session_id"] == "sess-9"
        assert r.attributes["hermes.log.attribution"] == "session_tag"

    def test_single_session_rule_abstains_when_the_record_names_another_session(self, pipe, span):
        lg, exporter, holder = pipe
        holder["found"] = ("sess-1", span)
        lg.info("line from another session", extra={"session_tag": " [sess-7]"})
        (rec,) = exporter.get_finished_logs()
        r = rec.log_record
        assert not r.trace_id  # sess-7 has no open span; sess-1's ids must not be borrowed
        assert r.attributes["hermes.session_id"] == "sess-7"

    def test_host_internal_attributes_are_dropped(self, pipe):
        lg, exporter, holder = pipe
        lg.info(
            "with hermes extras",
            extra={"hermes_home": "/Users/me/.hermes", "session_tag": "", "job_home_path": "/x"},
        )
        (rec,) = exporter.get_finished_logs()
        attrs = rec.log_record.attributes
        assert "hermes_home" not in attrs and "session_tag" not in attrs
        assert "job_home_path" not in attrs
        assert attrs["code.function.name"]  # the SDK's own attributes survive

    def test_body_and_string_attributes_are_redacted(self, pipe, monkeypatch):
        from hermes_otel import redaction

        monkeypatch.setattr(redaction, "_hermes_resolved", True)
        monkeypatch.setattr(redaction, "_hermes_redactor", None)  # exercise the built-in set
        lg, exporter, holder = pipe
        lg.info(
            "calling with Authorization: Bearer "
            + _fake("sk-proj-", "abcdefghijklmnopqrstuvwxyz0123456789"),
            extra={
                "request_headers": "x-api-key: " + _fake("hcaik_", "0123456789abcdef"),
                "header_lines": [
                    "accept: */*",
                    "x-api-key: " + _fake("hcaik_", "0123456789abcdef"),
                ],
                "header_map": {
                    "accept": "*/*",
                    "x-api-key": _fake("hcaik_", "0123456789abcdef"),
                    "lines": [["x-api-key: " + _fake("hcaik_", "0123456789abcdef")]],
                },
                "raw_header": ("x-api-key: " + _fake("hcaik_", "0123456789abcdef")).encode(),
                "count": 3,
            },
        )
        (rec,) = exporter.get_finished_logs()
        r = rec.log_record
        assert _fake("hcaik_", "0123456789abcdef") not in repr(dict(r.attributes))
        assert r.attributes["header_map"]["accept"] == "*/*"
        assert isinstance(r.attributes["raw_header"], bytes)
        assert _fake("sk-proj-", "abcdefghijklmnopqrstuvwxyz0123456789") not in r.body
        assert r.body.startswith("calling with Authorization: Bearer sk-pro")
        assert _fake("hcaik_", "0123456789abcdef") not in r.attributes["request_headers"]
        assert r.attributes["header_lines"][0] == "accept: */*"
        assert _fake("hcaik_", "0123456789abcdef") not in r.attributes["header_lines"][1]
        assert r.attributes["count"] == 3

    def test_redaction_can_be_disabled_for_the_processor(self, span):
        lg, exporter, handler = _pipeline(redact=False)
        try:
            lg.info("token=" + _fake("sk-", "abcdefghijklmnopqrstuvwxyz"))
        finally:
            lg.removeHandler(handler)
        (rec,) = exporter.get_finished_logs()
        assert rec.log_record.body == "token=" + _fake("sk-", "abcdefghijklmnopqrstuvwxyz")

    def test_processor_never_raises(self):
        proc = log_handler.HermesLogProcessor(resolve=lambda: 1 / 0, tracker=object())

        class Broken:
            def __getattr__(self, name):
                raise RuntimeError(name)

        proc.on_emit(Broken())  # swallowed


class _FakeTracker:
    """Just enough of SpanTracker for the session_tag tier."""

    def __init__(self, holder):
        self._holder = holder

    def get_current_parent(self, session_id):
        return (self._holder.get("tracker") or {}).get(session_id)

    def get_session_root(self, session_id):
        return (self._holder.get("tracker") or {}).get(session_id)

    def correlation_span(self, session_id):
        return (self._holder.get("tracker") or {}).get(session_id)


class TestLiveSinkOnTheProvider:
    def test_live_rows_match_the_exported_record(self, tmp_path, monkeypatch):
        from hermes_otel import redaction
        from hermes_otel.local_store import LocalStore

        monkeypatch.setattr(redaction, "_hermes_resolved", True)
        monkeypatch.setattr(redaction, "_hermes_redactor", None)
        store = LocalStore(db_path=str(tmp_path / "live.db"))
        lg, exporter, handler = _pipeline(local_store=store)
        try:
            lg.warning(
                "secret " + _fake("sk-", "abcdefghijklmnopqrstuvwxyz0123"),
                extra={"session_tag": " [s-1]"},
            )
        finally:
            lg.removeHandler(handler)
            store.flush()
        (rec,) = exporter.get_finished_logs()
        (row,) = store.logs()
        store.close()
        assert row["body"] == rec.log_record.body  # redacted identically
        assert _fake("sk-", "abcdefghijklmnopqrstuvwxyz0123") not in row["body"]
        assert row["session_id"] == "s-1" == rec.log_record.attributes["hermes.session_id"]
        assert row["attributes"]["hermes.log.attribution"] == "session_tag"
        assert row["level"] == "WARN" == rec.log_record.severity_text

    def test_live_sink_drops_noise_and_debug(self, tmp_path):
        from hermes_otel.local_store import LocalStore

        store = LocalStore(db_path=str(tmp_path / "live.db"))
        lg, exporter, handler = _pipeline(local_store=store)
        try:
            logging.getLogger("gateway.config").propagate = False
            lg.info("Plugin platform 'raft' available but not configured")
            lg.info("kept")
        finally:
            lg.removeHandler(handler)
            store.flush()
        assert len(exporter.get_finished_logs()) == 2  # the backend still gets both
        assert [r["body"] for r in store.logs()] == ["kept"]
        store.close()

    def test_install_handler_registers_the_enricher_first_then_live_then_exporters(
        self, clean_root_logger, fake_otlp_exporter, tmp_path
    ):
        from opentelemetry.sdk.resources import Resource

        from hermes_otel.backends import _ResolvedBackend
        from hermes_otel.local_store import LocalStore

        store = LocalStore(db_path=str(tmp_path / "live.db"))
        backend = _ResolvedBackend(type="otlp", endpoint="http://x/v1/traces", supports_logs=True)
        processors = log_handler.build_log_processors([backend])
        provider = log_handler.install_handler(
            resource=Resource.create({}),
            processors=processors,
            level=logging.INFO,
            context_resolver=lambda: None,
            local_store=store,
        )
        assert provider is not None
        chain = provider._multi_log_record_processor._log_record_processors
        assert isinstance(chain[0], log_handler.HermesLogProcessor)
        assert isinstance(chain[1], log_handler.LocalStoreLogProcessor)
        assert len(chain) == 3
        store.close()

    def test_install_handler_with_local_store_only(self, clean_root_logger, tmp_path):
        from opentelemetry.sdk.resources import Resource

        from hermes_otel.local_store import LocalStore

        store = LocalStore(db_path=str(tmp_path / "live.db"))
        provider = log_handler.install_handler(
            resource=Resource.create({}), processors=[], level=logging.INFO, local_store=store
        )
        assert provider is not None
        chain = provider._multi_log_record_processor._log_record_processors
        assert [type(c).__name__ for c in chain] == ["HermesLogProcessor", "LocalStoreLogProcessor"]
        store.close()

    def test_otel_severity_bands(self):
        f = otel_severity
        assert (f(logging.DEBUG), f(logging.INFO), f(logging.WARNING)) == (5, 9, 13)
        assert (f(logging.ERROR), f(logging.CRITICAL), f(0)) == (17, 21, 1)


@pytest.fixture
def restore_logging_disable():
    """Put the process-wide ``logging.disable`` threshold back after the test."""
    saved = logging.root.manager.disable
    yield
    logging.disable(saved)


class TestGlobalDisable:
    """``hermes -z`` calls ``logging.disable(CRITICAL)``; capture must still see records."""

    def _install(self, level=logging.INFO):
        from opentelemetry.sdk.resources import Resource

        seen = []
        proc = MagicMock()
        proc.on_emit.side_effect = lambda rec: seen.append(rec)
        provider = log_handler.install_handler(
            resource=Resource.create({"service.name": "hermes-otel-test"}),
            processors=[(proc, _ResolvedBackend(type="otlp", endpoint="x", supports_logs=True))],
            level=level,
        )
        return provider, proc

    def test_records_reach_the_processor_under_logging_disable(
        self, clean_root_logger, restore_logging_disable
    ):
        logging.disable(logging.CRITICAL)
        _provider, proc = self._install()
        logging.getLogger("hermes.oneshot.test").info("tool ran")
        assert proc.on_emit.called, "logs.capture got nothing while logging.disable was set"

    def test_below_capture_level_stays_suppressed(self, clean_root_logger, restore_logging_disable):
        logging.disable(logging.CRITICAL)
        _provider, proc = self._install(level=logging.INFO)
        logging.getLogger("hermes.oneshot.test").debug("chatty")
        assert not proc.on_emit.called

    def test_uninstall_restores_the_threshold(self, clean_root_logger, restore_logging_disable):
        logging.disable(logging.CRITICAL)
        self._install()
        assert logging.root.manager.disable < logging.INFO
        log_handler.uninstall_handler()
        assert logging.root.manager.disable == logging.CRITICAL

    def test_untouched_when_nothing_is_disabled(self, clean_root_logger, restore_logging_disable):
        logging.disable(logging.NOTSET)
        self._install()
        assert logging.root.manager.disable == logging.NOTSET


class TestHandlerPerHome:
    """One process serves several Hermes homes: each keeps its own handler and its own records."""

    def _install(self, store, home):
        from opentelemetry.sdk.resources import Resource

        return log_handler.install_handler(
            resource=Resource.create({}),
            processors=[],
            level=logging.INFO,
            local_store=store,
            home=home,
        )

    def _emit(self, body, home):
        record = logging.LogRecord("agent.turn", logging.INFO, __file__, 1, body, None, None)
        if home is not None:
            record.hermes_home = home
        logging.getLogger().handle(record)

    def _bodies(self, store):
        store.flush()
        return [row["body"] for row in store.logs()]

    def test_a_second_home_does_not_take_the_first_homes_handler(self, clean_root_logger, tmp_path):
        from hermes_otel.local_store import LocalStore

        a = LocalStore(db_path=str(tmp_path / "a.db"))
        b = LocalStore(db_path=str(tmp_path / "b.db"))
        self._install(a, "/homes/a")
        self._install(b, "/homes/b")
        assert len(log_handler._own_handlers(clean_root_logger)) == 2

        self._emit("turn in a", "/homes/a")
        self._emit("turn in b", "/homes/b")
        self._emit("no home on the record", None)

        assert self._bodies(a) == ["turn in a", "no home on the record"]
        assert self._bodies(b) == ["turn in b", "no home on the record"]
        a.close()
        b.close()

    def test_reinstalling_one_home_replaces_only_its_handler(self, clean_root_logger, tmp_path):
        from hermes_otel.local_store import LocalStore

        a = LocalStore(db_path=str(tmp_path / "a.db"))
        b = LocalStore(db_path=str(tmp_path / "b.db"))
        self._install(a, "/homes/a")
        self._install(b, "/homes/b")
        self._install(b, "/homes/b")
        homes = [
            getattr(h, log_handler._HANDLER_HOME_ATTR)
            for h in log_handler._own_handlers(clean_root_logger)
        ]
        assert homes == ["/homes/a", "/homes/b"]
        a.close()
        b.close()

    def test_uninstalling_one_home_leaves_the_other_and_the_level(
        self, clean_root_logger, tmp_path
    ):
        from hermes_otel.local_store import LocalStore

        clean_root_logger.setLevel(logging.WARNING)
        a = LocalStore(db_path=str(tmp_path / "a.db"))
        b = LocalStore(db_path=str(tmp_path / "b.db"))
        self._install(a, "/homes/a")
        self._install(b, "/homes/b")

        log_handler.uninstall_handler(home="/homes/b")
        assert clean_root_logger.level == logging.INFO  # a still needs INFO records
        self._emit("after b left", "/homes/a")
        assert self._bodies(a) == ["after b left"]
        assert self._bodies(b) == []

        log_handler.uninstall_handler(home="/homes/a")
        assert log_handler._own_handlers(clean_root_logger) == []
        assert clean_root_logger.level == logging.WARNING  # what the first handler found
        a.close()
        b.close()

    def test_the_pipeline_installs_for_its_own_home(self, clean_root_logger, tmp_path, monkeypatch):
        from hermes_otel import pipeline as pipeline_mod

        monkeypatch.setenv("HERMES_HOME", str(tmp_path / "home"))
        assert pipeline_mod._resolved_home() == str((tmp_path / "home").resolve())
