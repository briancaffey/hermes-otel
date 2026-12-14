"""SigNoz dashboard adapter: metrics and logs (#194).

Recorded from SigNoz v0.143.0 (``/api/v4/query_range`` and
``/api/v3/autocomplete/aggregate_attributes``) against a real Hermes turn.
"""

from __future__ import annotations

from typing import Any, Dict, List

import pytest

from hermes_otel.dashboard.backends import signoz as sz
from hermes_otel.dashboard.backends.base import BackendError, LogFilter
from hermes_otel.dashboard.backends.timeconv import ns_from_any
from hermes_otel.severity import otel_severity

CFG = {
    "type": "signoz",
    "endpoint": "https://signoz.lan/v1/traces",
    "api_key": "k",
    "query_port": 443,
    # these tests read cumulative counters; the type's preset is delta (TestDelta)
    "metrics_temporality": "cumulative",
}

CATALOG = {
    "status": "success",
    "data": {
        "attributeKeys": [
            {"key": "hermes.token.usage", "dataType": "float64", "type": "Sum", "isColumn": True},
            {"key": "hermes.message.count", "dataType": "float64", "type": "Sum", "isColumn": True},
            {"key": "hermes.tool.duration.bucket", "dataType": "float64", "type": "Histogram"},
            {"key": "hermes.tool.duration.sum", "dataType": "float64", "type": "Sum"},
            {"key": "hermes.tool.duration.count", "dataType": "float64", "type": "Sum"},
            {"key": "hermes.tool.duration.max", "dataType": "float64", "type": "Gauge"},
            {"key": "hermes.tool.duration.min", "dataType": "float64", "type": "Gauge"},
        ]
    },
}

# hermes.token.usage, increase per hour, grouped by model (two series).
METRICS_GRAPH = {
    "status": "success",
    "data": {
        "resultType": "",
        "result": [
            {
                "queryName": "A",
                "series": [
                    {
                        "labels": {"model": "nvidia/nemotron-3-nano-omni"},
                        "labelsArray": [{"model": "nvidia/nemotron-3-nano-omni"}],
                        "values": [{"timestamp": 1790294400000, "value": "53739"}],
                    },
                    {
                        "labels": {"model": "nvidia/nemotron-3-super"},
                        "labelsArray": [{"model": "nvidia/nemotron-3-super"}],
                        "values": [
                            {"timestamp": 1790294400000, "value": "79423"},
                            {"timestamp": 1790298000000, "value": "100"},
                        ],
                    },
                ],
            }
        ],
    },
}

LOG_ENTRY = {
    "timestamp": "2026-09-25T00:34:58.804Z",
    "data": {
        "attributes_bool": {},
        "attributes_number": {"code.line.number": 173},
        "attributes_string": {
            "code.function.name": "finalize",
            "hermes.session_id": "20260924_203458_4a4dea",
        },
        "body": "[hermes-otel] session 20260924_203458_4a4dea finalized",
        "id": "0lvp5V2AsfACTj1VXzRqsSwZLbk",
        "resources_string": {"service.name": "hermes-agent"},
        "scope_name": "hermes_otel",
        "scope_string": {},
        "severity_number": 9,
        "severity_text": "INFO",
        "span_id": "",
        "trace_id": "aa6bcb4670a7a8a549e55acba84d4f37",
        "trace_flags": 0,
    },
}
LOGS_LIST = {"status": "success", "data": {"result": [{"queryName": "A", "list": [LOG_ENTRY]}]}}

LOGGERS_TABLE = {
    "status": "success",
    "data": {
        "result": [
            {
                "queryName": "A",
                "series": [
                    {
                        "labels": {"scope_name": "gateway.run"},
                        "values": [{"timestamp": 0, "value": "38"}],
                    },
                    {
                        "labels": {"scope_name": "hermes_otel"},
                        "values": [{"timestamp": 0, "value": "73"}],
                    },
                    {"labels": {}, "values": [{"timestamp": 0, "value": "5"}]},
                ],
            }
        ]
    },
}


@pytest.fixture()
def fake_http(monkeypatch):
    """Route the adapter's HTTP calls to recorded responses; keep the request bodies."""
    calls: Dict[str, List[Any]] = {"get": [], "post": []}

    def fake_get(url, headers=None, timeout=10.0):
        calls["get"].append((url, headers))
        assert "autocomplete/aggregate_attributes" in url
        return CATALOG

    def fake_post(url, body, headers=None, timeout=10.0):
        calls["post"].append((url, body, headers))
        source = body["compositeQuery"]["builderQueries"]["A"]["dataSource"]
        panel = body["compositeQuery"]["panelType"]
        if source == "metrics":
            return METRICS_GRAPH
        return LOGS_LIST if panel == "list" else LOGGERS_TABLE

    monkeypatch.setattr(sz, "http_get_json", fake_get)
    monkeypatch.setattr(sz, "http_post_json", fake_post)
    return calls


@pytest.fixture()
def adapter():
    return sz.SigNozAdapter(CFG)


class TestCapabilities:
    def test_status_advertises_metrics_and_logs(self, adapter):
        st = adapter.status()
        assert st["metrics"] is True and st["logs"] is True
        assert st["query_url"] == "https://signoz.lan:443"

    def test_no_api_key_fails_closed(self):
        a = sz.SigNozAdapter({"type": "signoz", "endpoint": "http://localhost:4318/v1/traces"})
        with pytest.raises(BackendError, match="signoz backend entry in hermes_otel.yaml"):
            a.metric_names(0, 1)


class TestMetrics:
    def test_names_skip_histogram_internals_and_are_sorted(self, adapter, fake_http):
        names = [n["name"] for n in adapter.metric_names(0, 3600)]
        assert names == [
            "hermes.message.count",
            "hermes.token.usage",
            "hermes.tool.duration.count",
            "hermes.tool.duration.sum",
        ]
        url, headers = fake_http["get"][0]
        # A personal access token is read from SIGNOZ-API-KEY, a login JWT only as
        # a Bearer; sending both lets either kind of key work (verified on v0.119).
        assert headers == {"SIGNOZ-API-KEY": "k", "Authorization": "Bearer k"}
        assert "dataSource=metrics" in url

    def test_counter_query_asks_for_increase_and_buckets_on_the_shared_grid(
        self, adapter, fake_http
    ):
        start, end = 1790294400 - 3600, 1790298000 + 3600
        out = adapter.metrics_query(
            "hermes.token.usage", start, end, 3600, group_by="model", agg="sum"
        )
        _url, body, _h = fake_http["post"][-1]
        q = body["compositeQuery"]["builderQueries"]["A"]
        assert body["compositeQuery"]["panelType"] == "graph"
        assert q["aggregateAttribute"] == {
            "key": "hermes.token.usage",
            "dataType": "float64",
            "type": "Sum",
            "isColumn": True,
        }
        # the latest cumulative value per process and step; the increases are
        # taken by the adapter (SigNoz's own ``increase`` over-counts one-shot
        # turns that share a step, #297)
        assert (q["timeAggregation"], q["spaceAggregation"], q["stepInterval"]) == (
            "latest",
            "sum",
            3600,
        )
        assert q["groupBy"] == [
            {"key": "model", "type": "tag", "dataType": "string"},
            {"key": "service.instance.id", "type": "tag", "dataType": "string"},
        ]
        assert (body["start"], body["end"], body["step"]) == (start * 1000, end * 1000, 3600)

        assert out["name"] == "hermes.token.usage" and out["kind"] == "Sum" and out["agg"] == "sum"
        assert out["bucketS"] == 3600 and len(out["buckets"]) == 4
        # cumulative per process: a series that starts in the window counts its
        # first value; a drop (another process, or a restart) counts in full
        assert out["series"]["nvidia/nemotron-3-nano-omni"] == [None, 53739.0, None, None]
        assert out["series"]["nvidia/nemotron-3-super"] == [None, 79423.0, 100.0, None]
        assert out["points"] == 3 and out["cumulative"] is True

    def test_points_floored_to_the_step_grid_before_the_window_start_still_count(
        self, adapter, monkeypatch
    ):
        # SigNoz stamps a step's value at the step's start on an epoch-aligned
        # grid: a window opening at :11 gets its first sample back at :00.
        start_s, end_s = 1_791_587_951, 1_791_587_997  # 46 s, 11 s past a minute
        floored_ms = (start_s - start_s % 60) * 1000
        seen = {}

        def fake_query_range(body):
            seen["body"] = body
            return {
                "data": {
                    "result": [
                        {
                            "series": [
                                {
                                    "labels": {"service.instance.id": "p1"},
                                    "values": [{"timestamp": floored_ms, "value": "4"}],
                                },
                                {
                                    "labels": {"service.instance.id": "p2"},
                                    "values": [{"timestamp": floored_ms, "value": "2"}],
                                },
                            ]
                        }
                    ]
                }
            }

        monkeypatch.setattr(adapter, "_metric_kind", lambda name: "Sum")
        monkeypatch.setattr(adapter, "_query_range", fake_query_range)
        out = adapter.metrics_query("hermes.model.usage", start_s, end_s, 60)
        assert seen["body"]["start"] == floored_ms  # asked from the grid boundary
        assert sum(v or 0 for v in out["series"]["_"]) == 6
        assert out["buckets"][0] == floored_ms * 1_000_000

    def test_two_processes_in_one_step_count_their_own_first_values(self, adapter, monkeypatch):
        t = 1790294400000
        data = {
            "data": {
                "result": [
                    {
                        "series": [
                            {
                                "labels": {"service.instance.id": "a"},
                                "values": [
                                    {"timestamp": t, "value": "2"},
                                    {"timestamp": t + 60000, "value": "2"},
                                ],
                            },
                            {
                                "labels": {"service.instance.id": "b"},
                                "values": [{"timestamp": t, "value": "4"}],
                            },
                        ]
                    }
                ]
            }
        }
        monkeypatch.setattr(adapter, "_metric_kind", lambda name: "Sum")
        monkeypatch.setattr(adapter, "_query_range", lambda body: data)
        out = adapter.metrics_query(
            "hermes.model.usage", 1790294400 - 60, 1790294400 + 180, 300, agg="sum"
        )
        assert sum(v for v in out["series"]["_"] if v) == 6.0

    def test_list_rows_carry_the_entry_timestamp_and_numeric_tokens(self):
        rows = sz._extract_v4_list_rows(
            {
                "data": {
                    "result": [
                        {
                            "list": [
                                {
                                    "timestamp": "2026-10-07T01:01:10.739546Z",
                                    "data": {"traceID": "t", "gen_ai.usage.total_tokens": 29070},
                                }
                            ]
                        }
                    ]
                }
            }
        )
        assert (
            rows[0]["timestamp"] == "2026-10-07T01:01:10.739546Z"
            and rows[0]["gen_ai.usage.total_tokens"] == 29070
        )
        assert abs(ns_from_any(rows[0]["timestamp"]) - 1791334870739546000) < 1_000  # float µs
        cols = {c["key"]: c["dataType"] for c in sz._SIGNOZ_SELECT_COLUMNS}
        assert cols["gen_ai.usage.total_tokens"] == "float64" and cols["llm.model_name"] == "string"

    def test_gauge_and_other_aggregates_map_to_builder_verbs(self, adapter, fake_http):
        adapter.metrics_query("hermes.tool.duration.max", 0, 7200, 60, agg="avg")
        q = fake_http["post"][-1][1]["compositeQuery"]["builderQueries"]["A"]
        assert q["aggregateAttribute"]["type"] == "Gauge"
        assert (q["timeAggregation"], q["spaceAggregation"], q["groupBy"]) == ("avg", "avg", [])

        adapter.metrics_query("hermes.token.usage", 0, 7200, 60, agg="last")
        q = fake_http["post"][-1][1]["compositeQuery"]["builderQueries"]["A"]
        assert (q["timeAggregation"], q["spaceAggregation"]) == ("latest", "sum")

    def test_ungrouped_series_use_the_default_label(self, adapter, fake_http):
        out = adapter.metrics_query("hermes.token.usage", 1790294400 - 60, 1790298000 + 60, 3600)
        assert set(out["series"]) == {"_"}


def _core(row):
    """The pre-#268 row keys; the richer fields (span_id, severity_number, event_name, attributes) are asserted separately."""
    return {
        k: row.get(k)
        for k in ("level", "logger", "body", "time_unix_nano", "trace_id", "session_id")
    }


class TestLogs:
    def test_search_builds_filters_and_normalises_records(self, adapter, fake_http):
        f = LogFilter(
            trace_id="aa6bcb4670a7a8a549e55acba84d4f37",
            session="20260924_203458_4a4dea",
            min_level=30,
            logger="hermes_otel",
            text="finalized",
        )
        logs = adapter.logs_search(f, 0, 3600, 50)
        _url, body, _h = fake_http["post"][-1]
        q = body["compositeQuery"]["builderQueries"]["A"]
        assert (q["dataSource"], q["aggregateOperator"], q["limit"]) == ("logs", "noop", 50)
        assert q["orderBy"] == [{"columnName": "timestamp", "order": "desc"}]
        items = {i["key"]["key"]: (i["op"], i["value"], i["key"]) for i in q["filters"]["items"]}
        assert items["trace_id"][:2] == ("=", "aa6bcb4670a7a8a549e55acba84d4f37")
        assert items["trace_id"][2]["isColumn"] is True
        assert items["hermes.session_id"][:2] == ("=", "20260924_203458_4a4dea")
        assert items["hermes.session_id"][2]["type"] == "tag"
        assert items["scope_name"][:2] == ("=", "hermes_otel")
        assert items["severity_number"][:2] == (">=", 13)  # WARNING → OTel WARN
        assert items["body"][:2] == ("contains", "finalized")

        assert logs[0]["attributes"]["hermes.session_id"] == "20260924_203458_4a4dea"
        assert logs[0]["severity_number"] == 9 and logs[0]["event_name"] is None
        assert [_core(r) for r in logs] == [
            {
                "level": "INFO",
                "logger": "hermes_otel",
                "body": "[hermes-otel] session 20260924_203458_4a4dea finalized",
                "time_unix_nano": 1790296498804000000,
                "trace_id": "aa6bcb4670a7a8a549e55acba84d4f37",
                "session_id": "20260924_203458_4a4dea",
            }
        ]

    def test_empty_filter_sends_no_items(self, adapter, fake_http):
        adapter.logs_search(LogFilter(), 0, 60, 10)
        assert (
            fake_http["post"][-1][1]["compositeQuery"]["builderQueries"]["A"]["filters"]["items"]
            == []
        )

    def test_event_filters_use_the_event_name_tag(self, adapter, fake_http):
        # SigNoz has no column for the OTLP event_name field; the plugin also
        # sets ``event.name`` as an attribute, which the query builder can filter.
        adapter.logs_search(LogFilter(event_name="hermes.tool.call"), 0, 60, 10)
        items = fake_http["post"][-1][1]["compositeQuery"]["builderQueries"]["A"]["filters"][
            "items"
        ]
        assert items == [{"key": sz._tag("event.name"), "op": "=", "value": "hermes.tool.call"}]
        adapter.logs_search(LogFilter(events_only=True), 0, 60, 10)
        items = fake_http["post"][-1][1]["compositeQuery"]["builderQueries"]["A"]["filters"][
            "items"
        ]
        assert items == [{"key": sz._tag("event.name"), "op": "exists"}]

    def test_severity_floor_per_python_level(self):
        assert [otel_severity(l) for l in (10, 20, 25, 30, 40, 50, 0)] == [
            5,
            9,
            9,
            13,
            17,
            21,
            1,
        ]

    def test_loggers_group_by_scope_name_and_drop_the_unnamed(self, adapter, fake_http):
        out = adapter.loggers(0, 3600)
        q = fake_http["post"][-1][1]["compositeQuery"]["builderQueries"]["A"]
        assert (q["dataSource"], q["aggregateOperator"], q["reduceTo"]) == ("logs", "count", "sum")
        assert q["groupBy"][0]["key"] == "scope_name" and q["groupBy"][0]["isColumn"] is True
        assert out == [
            {"logger": "hermes_otel", "count": 73},
            {"logger": "gateway.run", "count": 38},
        ]

    def test_missing_fields_do_not_break_a_record(self):
        rec = sz._log_record({"data": {"body": "x"}})
        assert rec["attributes"] == {} and rec["span_id"] is None and rec["severity_number"] == 9
        assert _core(rec) == {
            "level": "INFO",
            "logger": "",
            "body": "x",
            "time_unix_nano": 0,
            "trace_id": None,
            "session_id": None,
        }


class TestCumulativeFlag:
    def test_only_the_counter_fold_marks_a_series_cumulative(self, adapter, fake_http):
        # ``cumulative`` tells the UI the values are per-bucket increases. That
        # is true only when the adapter folded the counter itself (sum / count /
        # last); ``avg`` of a Sum is SigNoz's own aggregate of the raw cumulative
        # values. A second assignment used to overwrite the flag with
        # ``kind == "Sum"`` (#413).
        start, end = 1790294400 - 3600, 1790298000 + 3600
        folded = adapter.metrics_query("hermes.token.usage", start, end, 3600, agg="sum")
        raw = adapter.metrics_query("hermes.token.usage", start, end, 3600, agg="avg")
        assert folded["cumulative"] is True
        assert raw["cumulative"] is False and raw["kind"] == "Sum"


class TestDelta:
    """The ``signoz`` type exports delta by default; a delta Sum is summed
    per step, not read as a running total (v0.154.0, 2026-12-14: one process
    exporting 2, 2, 1, 3 read 8 with ``sum`` and 3 with ``latest``)."""

    def _delta(self):
        cfg = {k: v for k, v in CFG.items() if k != "metrics_temporality"}
        return sz.SigNozAdapter(cfg)

    def test_the_preset_is_delta_and_an_entry_can_say_cumulative(self):
        assert self._delta().delta_metrics is True
        assert sz.SigNozAdapter(CFG).delta_metrics is False

    def test_a_delta_counter_is_summed_per_step_without_the_instance(self, fake_http):
        start, end = 1790294400 - 3600, 1790298000 + 3600
        out = self._delta().metrics_query("hermes.token.usage", start, end, 3600, group_by="model")
        body = fake_http["post"][-1][1]
        q = body["compositeQuery"]["builderQueries"]["A"]
        assert q["timeAggregation"] == "sum"
        assert [g["key"] for g in q["groupBy"]] == ["model"]
        assert out["cumulative"] is False
        # every step's value is kept as it came (no increase fold)
        series = {k: [v for v in vs if v is not None] for k, vs in out["series"].items()}
        assert all(series.values())
