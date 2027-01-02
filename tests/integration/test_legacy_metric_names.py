"""``legacy_metric_names``: the three duration histograms 2.0 replaced are
exported again under their 1.x names, units and labels, beside the new ones.

Off by default, so nothing changes for a 2.x user. On, a dashboard or alert
built on ``hermes.tool.duration`` (milliseconds) keeps receiving data while it
is moved to ``gen_ai.execute_tool.duration`` (seconds).
"""

from __future__ import annotations

import pytest

from hermes_otel.hooks import on_post_tool_call, on_pre_tool_call
from hermes_otel.plugin_config import HermesOtelConfig
from hermes_otel.testing import build_inmemory_plugin, install_singleton

LEGACY = ("hermes.tool.duration", "hermes.subagent.duration", "hermes.approval.duration")


def _points(reader, name):
    out = []
    data = reader.get_metrics_data()
    for rm in data.resource_metrics if data else ():
        for sm in rm.scope_metrics:
            for m in sm.metrics:
                if m.name == name:
                    out.extend((m, p) for p in m.data.data_points)
    return out


@pytest.fixture
def pipeline_for(monkeypatch):
    made = []

    def _make(**settings):
        pipeline = build_inmemory_plugin(metrics=True, config=HermesOtelConfig(**settings))
        made.append(pipeline)
        install_singleton(pipeline.plugin)
        return pipeline

    yield _make
    for pipeline in made:
        pipeline.shutdown()
    install_singleton(None)


def _one_tool_call():
    on_pre_tool_call(tool_name="bash", args={"command": "ls"}, task_id="t1", session_id="s1")
    on_post_tool_call(tool_name="bash", args={"command": "ls"}, result="ok", task_id="t1")


def test_off_by_default_only_the_2x_names_are_exported(pipeline_for):
    p = pipeline_for()
    _one_tool_call()
    p.plugin.record_metric("subagent_duration", 1200.0, {"role": "leaf"})
    p.plugin.record_metric("approval_duration", 800.0, {"choice": "once"})
    assert len(_points(p.metric_reader, "gen_ai.execute_tool.duration")) == 1
    for name in LEGACY:
        assert _points(p.metric_reader, name) == []


def test_on_exports_the_1x_tool_histogram_in_milliseconds_beside_the_new_one(pipeline_for):
    p = pipeline_for(legacy_metric_names=True)
    _one_tool_call()
    ((new_metric, new_point),) = _points(p.metric_reader, "gen_ai.execute_tool.duration")
    ((old_metric, old_point),) = _points(p.metric_reader, "hermes.tool.duration")
    assert new_metric.unit == "s" and old_metric.unit == "ms"
    assert old_point.sum == pytest.approx(new_point.sum * 1000.0)
    assert old_point.attributes["tool_name"] == "bash"
    assert old_point.attributes["gen_ai.tool.name"] == "bash"
    assert list(old_point.explicit_bounds)[:4] == [1, 2, 5, 10]  # the 1.x buckets


def test_on_exports_the_subagent_and_approval_histograms(pipeline_for):
    p = pipeline_for(legacy_metric_names=True)
    p.plugin.record_metric("subagent_duration", 1200.0, {"role": "leaf"})
    p.plugin.record_metric("approval_duration", 800.0, {"choice": "once"})
    ((m, point),) = _points(p.metric_reader, "hermes.subagent.duration")
    assert m.unit == "ms" and point.sum == 1200.0 and point.attributes["role"] == "leaf"
    ((m, point),) = _points(p.metric_reader, "hermes.approval.duration")
    assert m.unit == "ms" and point.sum == 800.0 and point.attributes["choice"] == "once"


def test_a_1x_disable_metrics_entry_keeps_its_histogram_off(pipeline_for):
    p = pipeline_for(legacy_metric_names=True, disable_metrics=["hermes.tool.duration"])
    _one_tool_call()
    assert _points(p.metric_reader, "hermes.tool.duration") == []
    assert len(_points(p.metric_reader, "gen_ai.execute_tool.duration")) == 1


def test_the_setting_is_read_from_the_file_and_the_environment(tmp_path, monkeypatch):
    from hermes_otel import plugin_config as pc

    f = tmp_path / "hermes_otel.yaml"
    f.write_text("legacy_metric_names: true\n", encoding="utf-8")
    assert pc.load_config(path=f).legacy_metric_names is True
    monkeypatch.setenv("HERMES_OTEL_LEGACY_METRIC_NAMES", "true")
    assert pc.load_config(path=tmp_path / "absent.yaml").legacy_metric_names is True
    monkeypatch.delenv("HERMES_OTEL_LEGACY_METRIC_NAMES")
    assert pc.load_config(path=tmp_path / "absent.yaml").legacy_metric_names is False
