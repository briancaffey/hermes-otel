"""The parity run script's pure parts (#754): answering a run's approval, reading
compaction evidence, and a config overlay that survives a killed run."""

from __future__ import annotations

import json
from types import SimpleNamespace

from parity import run


def test_approval_reply_for_a_session_authority_run():
    status = {
        "status": "waiting_for_approval",
        "execution_generation": 3,
        "pending_controls": [
            {"kind": "clarify", "prompt_id": "c1"},
            {
                "kind": "approval",
                "prompt_id": "a1",
                "execution_generation": 3,
                "command": "rm -rf x",
            },
        ],
    }
    body, command = run.approval_reply(status, "deny")
    assert body == {"request_id": "a1", "execution_generation": 3, "choice": "deny"}
    assert command == "rm -rf x"


def test_approval_reply_for_the_older_run_store():
    body, command = run.approval_reply({"approval": {"command": "rm -rf y"}}, "once")
    assert body == {"choice": "once"} and command == "rm -rf y"


def test_compacted_reads_the_state_db_not_the_log():
    assert run.compacted({"child_sessions": 1})
    assert run.compacted({"compacted_messages": 2})
    # Started twice, refused once, no rewrite: not compacted.
    assert not run.compacted({"log_started": 2, "log_no_progress": 0, "log_refused": 1})


def test_config_overlay_puts_back_what_a_killed_run_left(tmp_path):
    home = tmp_path / "home"
    home.mkdir()
    cfg = home / "config.yaml"
    cfg.write_text("model: x\n", encoding="utf-8")
    exp = SimpleNamespace(home=home, stop_gateways=lambda: [])
    overlay = run.ConfigOverlay(exp, "approvals:\n  mode: manual\n")
    overlay.__enter__()  # killed here: __exit__ never runs
    assert cfg.read_text(encoding="utf-8").endswith("mode: manual\n")
    with run.ConfigOverlay(exp, "approvals:\n  mode: manual\n"):
        assert cfg.read_text(encoding="utf-8").count("approvals:") == 1
    assert cfg.read_text(encoding="utf-8") == "model: x\n"
    assert not (home / "config.yaml.parity-orig").exists()
    with run.ConfigOverlay(exp, None):
        assert cfg.read_text(encoding="utf-8") == "model: x\n"


def test_to_yaml_nests_the_overlay():
    text = run.to_yaml({"auxiliary": {"compression": {"reasoning_effort": "none"}}})
    assert text == "auxiliary:\n  compression:\n    reasoning_effort: none\n"


def test_summary_reads_every_number_from_the_reports(tmp_path):
    from parity import summary

    def rep(p, f, s, spans, tokens, variant=None):
        side = {"spans": spans, "tokens": tokens}
        return {
            "source": {"variant": variant} if variant else {},
            "summary": {"pass": p, "fail": f, "skipped": s},
            "scenarios": {"hermes-otel": ["plain-chat"], "excluded_known_broken": {}},
            "checks": [{"id": "x.y", "status": "fail", "reason": "why"}] if f else [],
            "measures": {
                "hermes-otel": side,
                "relay": side,
                "per_scenario": {
                    "plain-chat": {
                        "hermes-otel": {"tokens": tokens},
                        "relay": {"tokens": tokens - 1},
                    }
                },
            },
        }

    paths = {}
    for name, data in {
        "before": rep(12, 34, 7, 107, 7636),
        "measured": rep(13, 33, 10, 107, 7636),
        "after": rep(55, 1, 3, 901, 8245),
        "session": rep(43, 1, 13, 38, 100, variant="session"),
    }.items():
        paths[name] = tmp_path / f"{name}.json"
        paths[name].write_text(json.dumps(data), encoding="utf-8")
    out = tmp_path / "SUMMARY.md"
    summary.main(
        [
            "--before", str(paths["before"]),
            "--measured-before", str(paths["measured"]),
            "--after", str(paths["after"]),
            "--variant", str(paths["session"]),
            "--out", str(out),
        ]
    )  # fmt: skip
    text = out.read_text(encoding="utf-8")
    assert "| 1.35 baseline | 12 | 34 | 7 |" in text
    assert "| 2.0 full run | 55 | 1 | 3 |" in text
    assert "| 2.0 variant `session` | 43 | 1 | 13 |" in text
    assert "| spans | 107 | 107 | 901 | 901 |" in text
    assert "| single turn | 7636 / 7635 | 8245 / 8244 | 1 |" in text
    assert "- `x.y`: why" in text


def test_openobserve_usage_on_a_span_sent_without_usage_is_dropped():
    from parity.model import span_from_oo

    row = {
        "span_id": "s1",
        "trace_id": "t1",
        "operation_name": "chat m",
        "gen_ai_usage_input_tokens": 5585,
        "gen_ai_usage_output_tokens": 0,
        "gen_ai_usage_cost_status": "unpriced",
        "hermes_span_ended_by": "superseded",
    }
    vocab = {}
    unsent = span_from_oo(row, vocab, reference={"s1": {"hermes.span.ended_by": "superseded"}})
    assert unsent.attr("gen_ai.usage.input_tokens") is None
    assert unsent.attr("gen_ai.usage.cost_status") == "unpriced"
    sent = span_from_oo(row, vocab, reference={"s1": {"llm.token_count.prompt": 5585}})
    assert sent.attr("gen_ai.usage.input_tokens") == 5585
    assert span_from_oo(row, vocab).attr("gen_ai.usage.input_tokens") == 5585
