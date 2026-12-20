"""The metric instrument table (#95): one source of truth for creation and
recording, consistent value handling, the GenAI gate applied once, and the
OTLP name mirrored into the local store.
"""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from hermes_otel.instruments import _INSTRUMENTS, InstrumentSpec
from hermes_otel.pipeline import create_instruments
from hermes_otel.plugin_config import HermesOtelConfig
from hermes_otel.testing import attach_pipeline
from hermes_otel.tracer import HermesOTelPlugin

EXPECTED_KEYS = {
    "span_swept",
    "session_count",
    "session_turns",
    "session_duration",
    "token_usage",
    "prompt_cache_tokens",
    "prompt_cache_observations",
    "cost_usage",
    "message_count",
    "model_usage",
    "skill_inferred",
    "subagent_count",
    "auxiliary_count",
    "api_error_count",
    "retry_count",
    "kanban_task_count",
    "kanban_dispatch_count",
    "api_time_to_first_chunk",
    "command_count",
    "commit_count",
    "human_input_count",
    "skill_lifecycle_count",
    "transcription_count",
    "kanban_dispatch_result",
    "kanban_task_updated",
    "approval_count",
    # seconds histograms (#233); the ms ones were removed in 2.0
    "tool_duration_s",
    "approval_wait_s",
    "subagent_run_s",
    "gen_ai.client.token.usage",
    "gen_ai.client.operation.duration",
    "gen_ai.client.operation.time_to_first_chunk",
    "gen_ai.agent.token.usage",
    "active_time",
}

# Claude Code metric-name compatibility (#485): created only when
# ``metric_name_compat`` switches the family on.
COMPAT_KEYS = {
    "claude_code.session.count",
    "claude_code.token.usage",
    "claude_code.cost.usage",
    "claude_code.active_time.total",
}


# The three histograms 2.0 replaced, kept under their 1.x names for
# ``legacy_metric_names: true``.
LEGACY_KEYS = {"tool_duration", "approval_duration", "subagent_duration"}
OPT_IN_KEYS = COMPAT_KEYS | LEGACY_KEYS


class TestTable:
    def test_every_key_the_hooks_record_is_in_the_table(self):
        assert set(_INSTRUMENTS) == EXPECTED_KEYS | COMPAT_KEYS | LEGACY_KEYS
        assert {k for k, s in _INSTRUMENTS.items() if s.legacy} == LEGACY_KEYS

    def test_every_spec_is_complete(self):
        for key, spec in _INSTRUMENTS.items():
            assert spec.kind in ("counter", "histogram"), key
            assert spec.value in ("one", "int", "float", "record"), key
            assert spec.unit, key  # every instrument carries a unit
            assert spec.description, key
            assert (spec.kind == "histogram") == (spec.value == "record"), key
            # gen_ai.execute_tool.duration is the only tool timing since 2.0
            # removed hermes.tool.duration, so emit_genai_metrics does not gate it.
            assert spec.genai == (spec.name.startswith("gen_ai.") and key != "tool_duration_s"), key
            assert bool(spec.compat) == spec.name.startswith("claude_code."), key
            if spec.compat:
                # a compat instrument mirrors a hermes.* key that exists
                assert spec.compat_of in _INSTRUMENTS, key
                assert _INSTRUMENTS[spec.compat_of].name.startswith("hermes."), key
                assert _INSTRUMENTS[spec.compat_of].kind == spec.kind, key

    def test_otlp_names_are_unique_and_conventional(self):
        names = [s.name for s in _INSTRUMENTS.values()]
        assert len(names) == len(set(names))
        for n in names:
            assert n.startswith(("hermes.", "gen_ai.", "claude_code.")), n


class TestSpecPolicies:
    """The routing decisions live on the spec (#507), so the compat and GenAI
    semantics are checked here against the table, without a plugin."""

    @pytest.mark.parametrize("mode", ["off", "claude_code", "both"])
    def test_enabled_pins_every_key_per_compat_mode(self, mode):
        cfg = HermesOtelConfig(metric_name_compat=mode)
        compat_on = mode in ("claude_code", "both")
        for key, spec in _INSTRUMENTS.items():
            if key in LEGACY_KEYS:
                assert spec.enabled(cfg) is False, key
                continue
            assert spec.enabled(cfg) is ((key not in COMPAT_KEYS) or compat_on), key
        # the GenAI gate is not part of ``enabled``: creation ignores it
        assert all(
            spec.enabled(HermesOtelConfig(metric_name_compat=mode, emit_genai_metrics=False))
            for key, spec in _INSTRUMENTS.items()
            if key not in OPT_IN_KEYS
        )

    def test_legacy_instruments_exist_only_when_asked_for(self):
        off, on = HermesOtelConfig(), HermesOtelConfig(legacy_metric_names=True)
        for key in LEGACY_KEYS:
            spec = _INSTRUMENTS[key]
            assert not spec.enabled(off) and not spec.recorded(off), key
            assert spec.enabled(on) and spec.recorded(on), key
            assert spec.unit == "ms" and spec.kind == "histogram", key
        # a 1.x disable_metrics entry still keeps its instrument off
        kept_off = HermesOtelConfig(
            legacy_metric_names=True, disable_metrics=["hermes.tool.duration"]
        )
        assert not _INSTRUMENTS["tool_duration"].enabled(kept_off)
        assert _INSTRUMENTS["subagent_duration"].enabled(kept_off)
        assert _INSTRUMENTS["tool_duration_s"].enabled(kept_off)

    @pytest.mark.parametrize("mode", ["off", "claude_code", "both"])
    def test_create_instruments_creates_exactly_the_enabled_specs(self, mode):
        cfg = HermesOtelConfig(metric_name_compat=mode, emit_genai_metrics=False)
        meter = MagicMock()
        created = create_instruments(meter, cfg)
        assert set(created) == {k for k, s in _INSTRUMENTS.items() if s.enabled(cfg)}

    def test_recorded_is_enabled_plus_the_genai_gate(self):
        for mode in ("off", "claude_code", "both"):
            for genai in (True, False):
                cfg = HermesOtelConfig(metric_name_compat=mode, emit_genai_metrics=genai)
                for key, spec in _INSTRUMENTS.items():
                    expected = spec.enabled(cfg) and (genai or not spec.genai)
                    assert spec.recorded(cfg) is expected, (key, mode, genai)

    def test_recorded_gates_genai_instruments_on_emit_genai_metrics(self):
        on, off = HermesOtelConfig(), HermesOtelConfig(emit_genai_metrics=False)
        for key, spec in _INSTRUMENTS.items():
            if spec.genai:
                assert spec.recorded(on) and not spec.recorded(off), key
            elif not spec.compat and not spec.legacy:
                assert spec.recorded(on) and spec.recorded(off), key

    @pytest.mark.parametrize(
        "mode,compat_recorded", [("off", False), ("claude_code", True), ("both", True)]
    )
    def test_recorded_gates_compat_instruments_on_their_family(self, mode, compat_recorded):
        cfg = HermesOtelConfig(metric_name_compat=mode)
        for key, spec in _INSTRUMENTS.items():
            if spec.compat:
                assert spec.recorded(cfg) is compat_recorded, key
            elif not spec.genai and not spec.legacy:
                assert spec.recorded(cfg), key

    @pytest.mark.parametrize("mode", ["off", "both"])
    def test_exported_everywhere_unless_the_mode_is_exclusive(self, mode):
        cfg = HermesOtelConfig(metric_name_compat=mode)
        for key, spec in _INSTRUMENTS.items():
            assert spec.exported(key, cfg), key

    def test_exclusive_mode_exports_the_twin_instead_of_the_hermes_instrument(self):
        cfg = HermesOtelConfig(metric_name_compat="claude_code")
        replaced = {s.compat_of for s in _INSTRUMENTS.values() if s.compat == "claude_code"}
        assert replaced == {"session_count", "token_usage", "cost_usage", "active_time"}
        for key, spec in _INSTRUMENTS.items():
            assert spec.exported(key, cfg) is (key not in replaced), key

    def test_apply_dispatches_on_the_value_mode(self):
        def spec(value, unit="x"):
            return InstrumentSpec("n", "counter", unit, "d", value)

        inst = MagicMock()
        spec("one").apply(inst, 99, {"a": 1})
        inst.add.assert_called_once_with(1, {"a": 1})
        inst = MagicMock()
        spec("int").apply(inst, 12.9, {})
        inst.add.assert_called_once_with(12, {})
        inst = MagicMock()
        spec("float").apply(inst, 0.0042, {})
        inst.add.assert_called_once_with(0.0042, {})
        inst = MagicMock()
        spec("record").apply(inst, 12.5, {})
        inst.record.assert_called_once_with(12.5, {})
        # Token histograms record whole tokens.
        inst = MagicMock()
        spec("record", unit="{token}").apply(inst, 10.7, {})
        inst.record.assert_called_once_with(10, {})


@pytest.fixture()
def plugin():
    """A plugin with a fake meter so every instrument is a MagicMock."""
    p = HermesOTelPlugin()
    p.config = HermesOtelConfig()
    meter = MagicMock()
    meter.create_counter.side_effect = lambda name, **kw: MagicMock(name=name)
    meter.create_histogram.side_effect = lambda name, **kw: MagicMock(name=name)
    attach_pipeline(p, meter=meter)
    return p


class TestCreation:
    def test_creates_one_instrument_per_key_with_unit_and_description(self, plugin):
        assert set(plugin.pipeline.instruments) == EXPECTED_KEYS
        calls = {
            c.args[0]: c.kwargs
            for c in plugin.pipeline.meter.create_counter.call_args_list
            + plugin.pipeline.meter.create_histogram.call_args_list
        }
        assert calls["hermes.token.usage"] == {
            "unit": "{token}",
            "description": "Tokens consumed by type",
        }
        assert calls["hermes.cost.usage"]["unit"] == "USD"
        assert calls["gen_ai.execute_tool.duration"]["unit"] == "s"
        assert "hermes.tool.duration" not in calls  # removed in 2.0
        assert calls["gen_ai.client.operation.duration"]["unit"] == "s"

    def test_a_failing_instrument_does_not_take_the_others_down(self):
        p = HermesOTelPlugin()
        p.config = HermesOtelConfig()
        meter = MagicMock()

        def counter(name, **kw):
            if name == "hermes.cost.usage":
                raise RuntimeError("boom")
            return MagicMock()

        meter.create_counter.side_effect = counter
        meter.create_histogram.side_effect = lambda name, **kw: MagicMock()
        attach_pipeline(p, meter=meter)
        assert "cost_usage" not in p.pipeline.instruments
        assert "token_usage" in p.pipeline.instruments
        p.record_metric("cost_usage", 1.5, {})  # no AttributeError
        p.record_metric("token_usage", 7, {"token_type": "input"})
        p.pipeline.instruments["token_usage"].add.assert_called_once_with(
            7, {"profile": "default", "token_type": "input"}
        )


class TestRecording:
    def test_value_modes(self, plugin):
        plugin.record_metric("session_count", 99, {"platform": "cli"})
        plugin.pipeline.instruments["session_count"].add.assert_called_once_with(
            1, {"profile": "default", "platform": "cli"}
        )
        plugin.record_metric("token_usage", 12.9, {"token_type": "input"})
        plugin.pipeline.instruments["token_usage"].add.assert_called_once_with(
            12, {"profile": "default", "token_type": "input"}
        )
        plugin.record_metric("cost_usage", 0.0042, {"model": "m"})
        plugin.pipeline.instruments["cost_usage"].add.assert_called_once_with(
            0.0042, {"profile": "default", "model": "m"}
        )
        plugin.record_metric("tool_duration_s", 12.5, {"gen_ai.tool.name": "terminal"})
        plugin.pipeline.instruments["tool_duration_s"].record.assert_called_once_with(
            12.5, {"profile": "default", "gen_ai.tool.name": "terminal"}
        )
        # Token histograms record whole tokens; other histograms keep the float.
        plugin.record_metric("gen_ai.client.token.usage", 10.7, {"gen_ai.token.type": "input"})
        plugin.pipeline.instruments["gen_ai.client.token.usage"].record.assert_called_once_with(
            10, {"profile": "default", "gen_ai.token.type": "input"}
        )
        plugin.record_metric("gen_ai.client.operation.duration", 0.25, {})
        plugin.pipeline.instruments[
            "gen_ai.client.operation.duration"
        ].record.assert_called_once_with(
            0.25,
            {
                "profile": "default",
            },
        )

    def test_unknown_key_is_dropped_with_a_debug_line(self, plugin, monkeypatch):
        store = MagicMock()
        monkeypatch.setattr("hermes_otel.local_store_registry.get_local_store", lambda **kw: store)
        plugin.pipeline.local_store_active = True
        lines = []
        monkeypatch.setattr("hermes_otel.tracer.debug_log", lines.append)
        plugin.record_metric("not_a_metric", 1, {})
        for inst in plugin.pipeline.instruments.values():
            inst.add.assert_not_called()
            inst.record.assert_not_called()
        store.add_metric.assert_not_called()
        assert lines == ["record_metric: unknown metric key 'not_a_metric' dropped"]

    def test_genai_gate_applies_once_in_record_metric(self, plugin):
        plugin.config = HermesOtelConfig(emit_genai_metrics=False)
        plugin.record_metric("gen_ai.client.token.usage", 5, {})
        plugin.record_metric("gen_ai.agent.token.usage", 5, {})
        plugin.record_metric("gen_ai.client.operation.duration", 0.5, {})
        for key in ("gen_ai.client.token.usage", "gen_ai.agent.token.usage"):
            plugin.pipeline.instruments[key].record.assert_not_called()
        plugin.record_metric("token_usage", 5, {})  # hermes.* unaffected
        plugin.pipeline.instruments["token_usage"].add.assert_called_once()

    def test_no_meter_is_fine(self):
        p = HermesOTelPlugin()
        p.config = HermesOtelConfig()
        p.record_metric("token_usage", 5, {})  # nothing to do, nothing raised

    def test_local_store_gets_the_otlp_name(self, plugin, monkeypatch):
        store = MagicMock()
        monkeypatch.setattr("hermes_otel.local_store_registry.get_local_store", lambda **kw: store)
        plugin.pipeline.local_store_active = True
        plugin.record_metric("token_usage", 3, {"token_type": "output"})
        name, value, attrs, ts = store.add_metric.call_args.args
        assert name == "hermes.token.usage" and value == 3
        assert attrs == {"profile": "default", "token_type": "output"}
        assert isinstance(ts, int)

    def test_local_store_respects_the_genai_gate(self, plugin, monkeypatch):
        store = MagicMock()
        monkeypatch.setattr("hermes_otel.local_store_registry.get_local_store", lambda **kw: store)
        plugin.pipeline.local_store_active = True
        plugin.config = HermesOtelConfig(emit_genai_metrics=False)
        plugin.record_metric("gen_ai.client.token.usage", 3, {})
        store.add_metric.assert_not_called()
