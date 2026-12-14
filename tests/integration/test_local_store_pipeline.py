"""Integration: the live span processor + record_metric tap feed the store.

Mirrors conftest's in-memory plugin wiring but adds a ``_LocalStoreSpanProcessor`` and
flips ``_local_store_active`` on — the same shape the zero-config (no-backend) path
produces in ``_init_otlp_pipeline``.
"""

import pytest

from hermes_otel import hooks
from hermes_otel.local_store import LocalStore
from hermes_otel.local_store_registry import get_local_store
from hermes_otel.plugin_config import HermesOtelConfig


@pytest.fixture()
def live_plugin(tmp_path):
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider

    import hermes_otel.local_store_registry as ls
    import hermes_otel.tracer as tracer_mod
    from hermes_otel.pipeline import _LocalStoreSpanProcessor
    from hermes_otel.testing import attach_pipeline
    from hermes_otel.tracer import HermesOTelPlugin

    ls._LOCAL_STORE = LocalStore(db_path=str(tmp_path / "live.db"))  # fresh tmp store
    store = get_local_store()

    provider = TracerProvider(resource=Resource.create({"service.name": "live-test"}))
    provider.add_span_processor(_LocalStoreSpanProcessor(store))

    plugin = HermesOTelPlugin()
    attach_pipeline(plugin, tracer=provider.get_tracer("live-test"), local_store_active=True)
    plugin.config = HermesOtelConfig(local_store_enabled=True)

    prev = tracer_mod._tracer
    tracer_mod._tracer = plugin
    try:
        yield store, plugin
    finally:
        tracer_mod._tracer = prev
        if ls._LOCAL_STORE is not None:
            ls._LOCAL_STORE.close()
        ls._LOCAL_STORE = None
        provider.shutdown()


class TestLivePipeline:
    def test_span_processor_shutdown_leaves_store_for_other_signals(self, monkeypatch):
        import hermes_otel.local_store_registry as registry
        from hermes_otel.pipeline import _LocalStoreSpanProcessor

        class Store:
            closed = False

            def close(self):
                self.closed = True

        store = Store()
        monkeypatch.setattr(registry, "_LOCAL_STORE", store)
        monkeypatch.setattr(registry, "_STORES_BY_PATH", {"live.db": store})
        _LocalStoreSpanProcessor(store).shutdown()

        # Pipeline.shutdown closes the shared store only after logs and metrics
        # have shut down; a span processor must not tear it down early.
        assert store.closed is False
        assert registry._LOCAL_STORE is store
        assert registry._STORES_BY_PATH == {"live.db": store}

    def test_pipeline_releases_store_after_logger_shutdown(self, monkeypatch, tmp_path):
        import sqlite3

        import hermes_otel.local_store_registry as registry
        from hermes_otel.local_store import LocalStore
        from hermes_otel.pipeline import Pipeline

        store = LocalStore(db_path=str(tmp_path / "shutdown-order.db"))
        other_store = LocalStore(db_path=str(tmp_path / "other.db"))
        monkeypatch.setattr(registry, "_LOCAL_STORE", store)
        monkeypatch.setattr(registry, "_STORES_BY_PATH", {"other.db": other_store})
        logger_state = {}

        class Provider:
            def __init__(self, name):
                self.name = name

            def shutdown(self):
                if self.name == "logs" and not logger_state.get("logs_shutdown"):
                    logger_state["logs_shutdown"] = True
                    logger_state["store_was_open"] = store._closed is False
                    store.add_log({"body": "last log", "level": "INFO", "logger": "test"})

        pipeline = Pipeline(
            tracer_provider=Provider("traces"),
            logger_provider=Provider("logs"),
            local_store_active=True,
            local_store=store,
        )
        pipeline.shutdown()
        pipeline.shutdown()

        assert logger_state["store_was_open"] is True
        assert store._closed is True
        assert registry._LOCAL_STORE is None
        assert registry._STORES_BY_PATH == {"other.db": other_store}
        with sqlite3.connect(store.db_path) as conn:
            (body,) = conn.execute(
                "SELECT json_extract(data, '$.body') FROM events WHERE kind='log'"
            ).fetchone()
        assert body == "last log"
        other_store.close()

    def test_pipeline_retries_failed_store_release_on_repeated_shutdown(self, monkeypatch):
        import hermes_otel.local_store_registry as registry
        from hermes_otel.pipeline import Pipeline

        class Store:
            close_calls = 0

            def close(self):
                self.close_calls += 1
                return self.close_calls > 1

        store = Store()
        monkeypatch.setattr(registry, "_LOCAL_STORE", store)
        monkeypatch.setattr(registry, "_STORES_BY_PATH", {"live.db": store})
        pipeline = Pipeline(local_store_active=True, local_store=store)

        pipeline.shutdown()
        assert store.close_calls == 1
        assert pipeline.local_store is store
        assert registry._LOCAL_STORE is store

        pipeline.shutdown()
        assert store.close_calls == 2
        assert pipeline.local_store is None
        assert pipeline.local_store_active is False
        assert registry._LOCAL_STORE is None
        assert registry._STORES_BY_PATH == {}

    def test_plugin_retries_store_release_after_the_current_pipeline_drains(self, monkeypatch):
        """A pipeline built after a failed release shares that store, so the
        retry must not close it before this pipeline's providers shut down."""
        import hermes_otel.local_store_registry as registry
        from hermes_otel.pipeline import Pipeline
        from hermes_otel.tracer import HermesOTelPlugin

        events = []

        class Store:
            close_calls = 0

            def close(self):
                self.close_calls += 1
                events.append("store.close")
                return self.close_calls > 1

        class Provider:
            def shutdown(self):
                events.append("logs.shutdown")

        store = Store()
        monkeypatch.setattr(registry, "_LOCAL_STORE", store)
        monkeypatch.setattr(registry, "_STORES_BY_PATH", {"live.db": store})
        plugin = HermesOTelPlugin()
        plugin.pipeline = Pipeline(local_store_active=True, local_store=store)
        plugin.shutdown()  # the release fails; the old pipeline is retained
        events.clear()

        plugin.pipeline = Pipeline(
            logger_provider=Provider(), local_store_active=True, local_store=store
        )
        plugin.shutdown()

        assert events[0] == "logs.shutdown"
        assert "store.close" in events[1:]
        assert registry._LOCAL_STORE is None
        assert plugin._pending_local_store_releases == []

    def test_plugin_retries_store_release_after_pipeline_is_forgotten(self, monkeypatch):
        import hermes_otel.local_store_registry as registry
        from hermes_otel.pipeline import Pipeline
        from hermes_otel.tracer import HermesOTelPlugin

        class Store:
            close_calls = 0

            def close(self):
                self.close_calls += 1
                return self.close_calls > 1

        store = Store()
        monkeypatch.setattr(registry, "_LOCAL_STORE", store)
        monkeypatch.setattr(registry, "_STORES_BY_PATH", {"live.db": store})
        plugin = HermesOTelPlugin()
        pipeline = Pipeline(local_store_active=True, local_store=store)
        plugin.pipeline = pipeline

        plugin.shutdown()
        assert store.close_calls == 1
        assert plugin.pipeline is None
        assert registry._LOCAL_STORE is store

        plugin.shutdown()
        assert store.close_calls == 2
        assert registry._LOCAL_STORE is None
        assert registry._STORES_BY_PATH == {}

    def test_full_turn_lands_in_store(self, live_plugin):
        store, _ = live_plugin
        hooks.on_session_start(session_id="s1", model="gpt-4", platform="telegram")
        hooks.on_pre_tool_call(
            tool_name="bash", args={"command": "ls"}, task_id="t1", session_id="s1"
        )
        hooks.on_post_tool_call(
            tool_name="bash", args={}, result="ok", task_id="t1", session_id="s1"
        )
        hooks.on_session_end(
            session_id="s1", completed=True, interrupted=False, model="gpt-4", platform="telegram"
        )

        spans = store.spans()
        names = sorted(s["name"] for s in spans)
        assert "hermes.turn" in names and "execute_tool bash" in names
        # span dicts carry the trace tree + attributes the dashboard renders
        agent = next(s for s in spans if s["name"] == "hermes.turn")
        assert len(agent["trace_id"]) == 32 and len(agent["span_id"]) == 16
        assert agent["status"] in ("OK", "UNSET")
        assert agent["attributes"].get("hermes.session.kind") == "session"
        # tool span is a child (has a parent in the same trace)
        tool = next(s for s in spans if s["name"] == "execute_tool bash")
        assert tool["parent_span_id"] is not None
        assert tool["trace_id"] == agent["trace_id"]

    def test_metrics_tapped_without_meterprovider(self, live_plugin):
        # No MeterProvider is wired (local-store-only), yet record_metric still feeds
        # the local store because the tap runs before the meter guard.
        store, plugin = live_plugin
        assert plugin.pipeline.meter is None
        hooks.on_session_start(session_id="s2", model="gpt-4", platform="cli")
        names = [m["name"] for m in store.metrics()]
        assert "hermes.session.count" in names  # the OTLP name, as the backends see it (#95)

    def test_incremental_cursor(self, live_plugin):
        store, _ = live_plugin
        hooks.on_session_start(session_id="s3", model="gpt-4", platform="cli")
        cur = store.cursor()
        assert store.spans(since=cur) == []
        hooks.on_session_end(
            session_id="s3", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )
        fresh = store.spans(since=cur)
        assert any(s["name"] == "hermes.turn" for s in fresh)


class TestRootSpanCommitsImmediately:
    """A one-shot `hermes -z` exits without atexit, so the turn's last spans
    must be on disk the moment the root span ends, not on the writer thread's
    next tick (#215)."""

    def test_root_span_end_is_committed_without_flush(self, live_plugin):
        import sqlite3

        store, _ = live_plugin
        hooks.on_session_start(session_id="s9", model="gpt-4", platform="cli")
        hooks.on_pre_tool_call(
            tool_name="bash", args={"command": "ls"}, task_id="t9", session_id="s9"
        )
        hooks.on_post_tool_call(
            tool_name="bash", args={}, result="ok", task_id="t9", session_id="s9"
        )
        hooks.on_session_end(
            session_id="s9", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )

        # A raw connection sees only committed rows; do NOT call store.flush().
        raw = sqlite3.connect(store.db_path)
        try:
            names = sorted(r[0] for r in raw.execute("SELECT name FROM events WHERE kind='span'"))
        finally:
            raw.close()
        assert "hermes.turn" in names and "execute_tool bash" in names

    def test_child_span_end_stays_batched(self, live_plugin):
        import sqlite3

        store, plugin = live_plugin
        hooks.on_session_start(session_id="s8", model="gpt-4", platform="cli")
        hooks.on_pre_tool_call(
            tool_name="bash", args={"command": "ls"}, task_id="t8", session_id="s8"
        )
        hooks.on_post_tool_call(
            tool_name="bash", args={}, result="ok", task_id="t8", session_id="s8"
        )
        # The tool span (a child) is queued, not necessarily committed yet: the
        # hot path pays no disk commit (#91). Either state is acceptable here;
        # the invariant is that flush() makes it visible.
        store.flush()
        raw = sqlite3.connect(store.db_path)
        try:
            names = [r[0] for r in raw.execute("SELECT name FROM events WHERE kind='span'")]
        finally:
            raw.close()
        assert "execute_tool bash" in names and "hermes.turn" not in names
        hooks.on_session_end(
            session_id="s8", completed=True, interrupted=False, model="gpt-4", platform="cli"
        )
