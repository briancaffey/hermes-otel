"""Per-request backend selection and adapter capabilities (#177, #182)."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from hermes_otel.buckets import bucketize
from hermes_otel.dashboard import backends, plugin_api
from hermes_otel.dashboard.backends import langfuse
from hermes_otel.dashboard.backends.base import filter_support_of
from hermes_otel.dashboard.backends.metrics_math import counter_increases

CFG = [
    {"type": "phoenix", "name": "phx", "endpoint": "http://localhost:6006"},
    {
        "type": "openobserve",
        "name": "oo",
        "endpoint": "http://localhost:5080/api/default/v1/traces",
        "user": "u",
        "password": "p",
    },
    {"type": "honeycomb", "name": "hc", "endpoint": "https://api.honeycomb.io"},
]


@pytest.fixture(autouse=True)
def _fresh_adapters():
    """Adapter instances are cached per config identity (#290); never let one
    test's instance (and its project / schema caches) reach the next."""
    backends.clear_caches()
    yield
    backends.clear_caches()


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(backends, "load_config", lambda: (Path("/x/hermes_otel.yaml"), CFG, "oo"))
    monkeypatch.setattr("hermes_otel.dashboard.backends.top_level_config", lambda: {})
    app = FastAPI()
    app.include_router(plugin_api.router)
    with TestClient(app) as c:
        yield c


def _core(row):
    """The pre-#268 row keys; the richer fields (span_id, severity_number, event_name, attributes) are asserted separately."""
    return {
        k: row.get(k)
        for k in ("level", "logger", "body", "time_unix_nano", "trace_id", "session_id")
    }


class TestResolveAdapter:
    def test_pin_then_first_supported(self, monkeypatch):
        monkeypatch.setattr(backends, "load_config", lambda: (None, CFG, "oo"))
        with patch("hermes_otel.dashboard.backends.top_level_config", return_value={}):
            a, _, _, pin = backends.resolve_adapter()
            assert a.cfg["name"] == "oo" and pin == "oo"
            monkeypatch.setattr(backends, "load_config", lambda: (None, CFG, None))
            a, _, _, _ = backends.resolve_adapter()
            assert a.cfg["name"] == "phx"

    def test_by_name_and_by_type(self, monkeypatch):
        monkeypatch.setattr(backends, "load_config", lambda: (None, CFG, "oo"))
        with patch("hermes_otel.dashboard.backends.top_level_config", return_value={}):
            assert backends.resolve_adapter("phx")[0].cfg["name"] == "phx"
            assert backends.resolve_adapter("phoenix")[0].cfg["name"] == "phx"
            # configured but no adapter for the type
            assert backends.resolve_adapter("hc")[0] is None
            with pytest.raises(KeyError) as e:
                backends.resolve_adapter("nope")
            assert "phx, oo, hc" in str(e.value)

    def test_exact_name_beats_first_of_type(self, monkeypatch):
        # Two entries of one type: ``--source lgtm`` must pick the entry NAMED
        # lgtm, not the first lgtm-typed entry that happens to be listed first.
        cfg = [
            {"type": "lgtm", "name": "lgtm-local", "endpoint": "http://localhost:14318/v1/traces"},
            {"type": "lgtm", "name": "lgtm", "endpoint": "https://lgtm.lan/v1/traces"},
        ]
        monkeypatch.setattr(backends, "load_config", lambda: (None, cfg, None))
        with patch("hermes_otel.dashboard.backends.top_level_config", return_value={}):
            assert backends.resolve_adapter("lgtm")[0].cfg["name"] == "lgtm"
            assert backends.resolve_adapter("lgtm-local")[0].cfg["name"] == "lgtm-local"


class TestStatusAndRoutes:
    def test_status_lists_capabilities_and_active(self, client):
        st = client.get("/status").json()
        assert st["active"] == "oo" and st["query_backend_pin"] == "oo"
        by = {b["name"]: b for b in st["available"]}
        phx_filters = by["phx"].pop("filters")
        assert by["phx"] == {
            "type": "phoenix",
            "name": "phx",
            "endpoint": "http://localhost:6006",
            "supported": True,
            "traces": True,
            "metrics": False,
            "logs": False,
            "mode": "read_write",
            "modes": {"traces": "read_write", "metrics": "read_only", "logs": "read_only"},
            "origin": "config",
        }
        # The adapter's declared search-bar support rides along (#292).
        assert phx_filters["model"] == "server" and phx_filters["service"] == "none"
        assert by["oo"]["metrics"] and by["oo"]["logs"] and by["oo"]["supported"]
        assert by["oo"]["filters"]["roots_only"] == "server"
        assert by["hc"] == {
            "type": "honeycomb",
            "name": "hc",
            "endpoint": "https://api.honeycomb.io",
            "supported": False,
            "traces": True,
            "metrics": False,
            "logs": False,
            "mode": "read_write",
            "modes": {"traces": "read_write", "metrics": "read_write", "logs": "read_write"},
            "origin": "config",
        }
        assert st["mode"] == "read_write"
        assert st["local_store"]["readable"] is True
        assert st["metrics"] is True and st["logs"] is True
        assert st["filters"]["free_text"] == "server"  # the active (oo) adapter's

    def test_status_filters_agree_between_the_top_level_and_the_row(self, monkeypatch):
        # Langfuse's v4 override widens the class declaration (roots_only and
        # status_error become server-side). The top level used to spread the
        # declaration while the same backend's row applied the override, so one
        # response said two things about one backend (#519).
        cfg = [
            {
                "type": "langfuse",
                "name": "lf4",
                "endpoint": "http://localhost:3002",
                "public_key": "pk",
                "secret_key": "sk",
                "query_api": "v4",
            }
        ]
        monkeypatch.setattr(backends, "load_config", lambda: (None, cfg, None))
        monkeypatch.setattr("hermes_otel.dashboard.backends.top_level_config", lambda: {})
        app = FastAPI()
        app.include_router(plugin_api.router)
        with TestClient(app) as c:
            st = c.get("/status").json()
        row = {b["name"]: b for b in st["available"]}["lf4"]
        assert st["filters"] == row["filters"]
        assert st["filters"]["roots_only"] == "server" and st["filters"]["status_error"] == "server"
        assert filter_support_of(langfuse.LangfuseAdapter)["roots_only"] == "none"

    def test_status_without_a_config_names_hermes_otel_yaml(self, monkeypatch):
        monkeypatch.setattr(backends, "load_config", lambda: (None, [], None))
        app = FastAPI()
        app.include_router(plugin_api.router)
        with TestClient(app) as c:
            st = c.get("/status").json()
        assert st["configured"] is False
        assert st["reason"].startswith("No hermes_otel.yaml found. Looked at: ")
        assert "config.yaml found" not in st["reason"]

    def test_status_for_a_chosen_backend(self, client):
        st = client.get("/status", params={"backend": "phx"}).json()
        assert st["active"] == "phx" and st["type"] == "phoenix" and st["metrics"] is False

    def test_unknown_backend_is_400_and_unsupported_is_503(self, client):
        r = client.get("/status", params={"backend": "nope"})
        assert r.status_code == 400 and "phx, oo, hc" in r.json()["detail"]
        r = client.get("/traces/search", params={"backend": "hc"})
        assert r.status_code == 503 and "no dashboard adapter" in r.json()["detail"]

    def test_capability_gating(self, client):
        r = client.get("/metrics/names", params={"backend": "phx"})
        assert r.status_code == 503 and "does not serve metrics" in r.json()["detail"]
        r = client.get("/logs/search", params={"backend": "phx"})
        assert r.status_code == 503 and "does not serve logs" in r.json()["detail"]

    def test_search_goes_to_the_chosen_adapter(self, client):
        with patch(
            "hermes_otel.dashboard.backends.phoenix.PhoenixAdapter.search",
            return_value={"traces": [{"traceID": "t", "spanCount": 3}]},
        ) as m:
            r = client.get("/traces/search", params={"backend": "phx", "lookback_hours": 2})
        assert r.status_code == 200 and r.json()["traces"][0]["spanCount"] == 3
        f, start, end, limit = m.call_args[0]
        assert end - start == 7200 and limit == 50

    def test_backend_metrics_and_logs_routes(self, client):
        fake = {
            "name": "hermes_token_usage",
            "agg": "sum",
            "bucketS": 60,
            "buckets": [0],
            "series": {"input": [5.0]},
            "points": 1,
        }
        with (
            patch(
                "hermes_otel.dashboard.backends.openobserve.OpenObserveAdapter.metrics_query",
                return_value=fake,
            ),
            patch(
                "hermes_otel.dashboard.backends.openobserve.OpenObserveAdapter.metric_names",
                return_value=[{"name": "hermes_token_usage", "count": 2}],
            ),
            patch(
                "hermes_otel.dashboard.backends.openobserve.OpenObserveAdapter.logs_search",
                return_value=[{"level": "INFO", "logger": "x", "body": "b", "time_unix_nano": 1}],
            ),
            patch(
                "hermes_otel.dashboard.backends.openobserve.OpenObserveAdapter.loggers",
                return_value=[{"logger": "x", "count": 1}],
            ),
        ):
            assert (
                client.get("/metrics/names", params={"backend": "oo"}).json()["names"][0]["name"]
                == "hermes_token_usage"
            )
            q = client.get(
                "/metrics/query",
                params={"backend": "oo", "name": "hermes_token_usage", "group_by": "token_type"},
            ).json()
            assert q["backend"] == "oo" and q["series"] == {"input": [5.0]}
            assert (
                client.get("/logs/search", params={"backend": "oo", "min_level": 30}).json()[
                    "logs"
                ][0]["body"]
                == "b"
            )
            assert client.get("/loggers", params={"backend": "oo"}).json()["loggers"] == [
                {"logger": "x", "count": 1}
            ]
            assert (
                client.get(
                    "/metrics/query", params={"backend": "oo", "name": "x", "agg": "median"}
                ).status_code
                == 422
            )


class TestBucketHelpers:
    def test_counter_increases_count_a_series_that_started_in_the_window(self):
        # "a" existed before the window (baseline at t=1), "b" starts inside it
        samples = [(1, 10.0, "a"), (5, 12.0, "a"), (6, 7.0, "b"), (9, 7.0, "b")]
        assert counter_increases(samples, window_start_ns=4) == [
            (5, 2.0, "a"),
            (6, 7.0, "b"),
            (9, 0.0, "b"),
        ]
        assert counter_increases(samples, started_in_window={"b"}) == [
            (5, 2.0, "a"),
            (6, 7.0, "b"),
            (9, 0.0, "b"),
        ]
        # without either hint the first sample stays a baseline
        assert counter_increases(samples) == [(5, 2.0, "a"), (9, 0.0, "b")]

    def test_counter_increases_per_series_and_reset(self):
        samples = [(1, 10.0, "a"), (2, 15.0, "a"), (3, 3.0, "a"), (1, 100.0, "b"), (2, 100.0, "b")]
        assert counter_increases(samples) == [(2, 5.0, "a"), (3, 3.0, "a"), (2, 0.0, "b")]

    def test_bucketize_matches_the_local_store_shape(self):
        s = 1_020_000_000_000  # a multiple of the 60 s bucket
        out = bucketize(
            [(s + 5e9, 1, "x"), (s + 65e9, 2, "x"), (s + 70e9, 4, "y")], s, s + 120e9, 60
        )
        assert out["buckets"] == [s, s + 60e9, s + 120e9]
        assert out["series"] == {"x": [1.0, 2.0, None], "y": [None, 4.0, None]}
        assert out["points"] == 3 and out["bucketS"] == 60
        assert bucketize([(s, 1, "x"), (s, 3, "x")], s, s, 60, agg="avg")["series"] == {"x": [2.0]}

    def test_bucketize_counts_a_valueless_point_without_plotting_it(self):
        s = 1_020_000_000_000
        out = bucketize([(s, None, "x"), (s + 1e9, 2, "x"), (s - 61e9, 5, "x")], s, s, 60)
        assert out["series"] == {"x": [2.0]} and out["points"] == 3


class TestOpenObserveMetrics:
    def test_cumulative_rows_become_increases_grouped_by_label(self):
        from hermes_otel.dashboard.backends.openobserve import OpenObserveAdapter

        a = OpenObserveAdapter(CFG[1])
        base_us = 1_700_000_000_000_000
        rows = [
            {
                "_timestamp": base_us + i * 15_000_000,
                "value": v,
                "token_type": t,
                "model": "m",
                "aggregation_temporality": "AGGREGATION_TEMPORALITY_CUMULATIVE",
                "is_monotonic": "true",
                "__name__": "hermes_token_usage",
            }
            for i, (v, t) in enumerate(
                [(100, "input"), (10, "output"), (250, "input"), (16, "output"), (400, "input")]
            )
        ]
        with patch.object(a, "_search", return_value=rows):
            out = a.metrics_query(
                "hermes_token_usage",
                base_us // 1_000_000,
                base_us // 1_000_000 + 60,
                60,
                group_by="token_type",
            )
        assert out["cumulative"] is True
        assert sum(v for v in out["series"]["input"] if v) == 300.0  # 250-100 + 400-250
        assert sum(v for v in out["series"]["output"] if v) == 6.0

    def test_log_rows_map_to_the_live_shape_and_level_filter(self):
        from hermes_otel.dashboard.backends.base import LogFilter
        from hermes_otel.dashboard.backends.openobserve import OpenObserveAdapter

        a = OpenObserveAdapter(CFG[1])
        rows = [
            {
                "_timestamp": 1_700_000_000_000_000,
                "severity": "ERROR",
                "body": "boom",
                "instrumentation_library_name": "tools.terminal",
                "trace_id": "t1",
            },
            {
                "_timestamp": 1_700_000_000_000_001,
                "severity": "INFO",
                "body": "fine",
                "instrumentation_library_name": "agent",
            },
        ]
        with patch.object(a, "_search", return_value=rows) as m:
            out = a.logs_search(LogFilter(min_level=30, text="o"), 0, 10, 50)
            sql = m.call_args[0][0]
        assert all(r["attributes"] == {} and r["severity_number"] for r in out)
        assert _core(out[0]) == {
            "level": "ERROR",
            "logger": "tools.terminal",
            "body": "boom",
            "time_unix_nano": 1_700_000_000_000_000_000,
            "trace_id": "t1",
            "session_id": None,
        }
        # The level is part of the query (#299), not a filter over the page:
        # WARN and above, in every spelling OpenObserve stores.
        assert "severity IN ('WARN', 'WARNING'" in sql and "'ERROR'" in sql and "'FATAL'" in sql
        assert "'INFO'" not in sql
        assert "body LIKE '%o%'" in sql and 'FROM "default"' in sql
        assert "LIMIT 50" in sql


def test_trace_detail_carries_the_backend_ui_link(client):
    with (
        patch(
            "hermes_otel.dashboard.backends.phoenix.PhoenixAdapter.get_trace",
            return_value={"batches": []},
        ),
        patch(
            "hermes_otel.dashboard.backends.phoenix.PhoenixAdapter.trace_url",
            return_value="http://localhost:6006/projects/P/traces/abc",
        ),
    ):
        r = client.get("/traces/abc", params={"backend": "phx"}).json()
    assert r["ui_url"] == "http://localhost:6006/projects/P/traces/abc"
