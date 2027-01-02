"""The parity run script's pure parts (#754): answering a run's approval, reading
compaction evidence, and a config overlay that survives a killed run."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

from parity import checks, run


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


def test_kanban_status_reads_only_the_requested_cards(tmp_path):
    import sqlite3

    assert hasattr(run, "kanban_status")
    db = tmp_path / "kanban.db"
    con = sqlite3.connect(db)
    con.execute("create table tasks (id text, status text)")
    con.executemany("insert into tasks values (?, ?)", [("t1", "done"), ("t2", "ready")])
    con.commit()
    con.close()
    assert run.kanban_status(db, {"t1", "missing"}) == {"t1": "done"}


def test_kanban_scenario_uses_a_scratch_board_and_the_default_assignee(tmp_path, monkeypatch):
    import os
    import subprocess

    assert hasattr(run, "run_kanban")
    exp = SimpleNamespace(
        work=tmp_path,
        home=tmp_path / "home",
        env=dict(
            os.environ,
            HERMES_KANBAN_TASK="outer-task",
            HERMES_KANBAN_HOME="outer-home",
            HERMES_KANBAN_ATTACHMENTS_ROOT="outer-attachments",
            TERMINAL_CWD="outer-cwd",
        ),
        token="abc123",
        stop_gateways=lambda: [],
    )
    out = tmp_path / "out"
    out.mkdir()
    commands = []

    def fake_run(cmd, **kwargs):
        commands.append((cmd, kwargs))
        creating = "create" in cmd
        return subprocess.CompletedProcess(
            cmd,
            0,
            stdout='{"id": "t1"}\n' if creating else "{}\n",
            stderr="",
        )

    monkeypatch.setattr(run.subprocess, "run", fake_run)
    monkeypatch.setattr(run, "kanban_status", lambda db, ids: {"t1": "done"})
    scenario = {
        "id": "kanban",
        "mode": "kanban",
        "covers": "one scratch-board card",
        "prompt": "Complete the card",
        "turn_timeout": 1,
    }
    records = run.run_kanban(exp, scenario, out, "", 1)

    assert records[0]["exit_code"] == 0
    assert records[0]["kanban_task"] == "t1"
    create_cmd, create_kwargs = next((c, kw) for c, kw in commands if "create" in c)
    assert create_cmd[create_cmd.index("--assignee") + 1] == "default"
    assert "CMP-kanban-abc123" in create_cmd[create_cmd.index("--body") + 1]
    env = create_kwargs["env"]
    assert env["HERMES_KANBAN_DB"].endswith("kanban.db")
    assert "CMP-kanban-" in env["HERMES_KANBAN_DB"]
    assert env["HERMES_KANBAN_WORKSPACES_ROOT"]
    assert env["HERMES_KANBAN_HOME"] != "outer-home"
    assert env["HERMES_KANBAN_ATTACHMENTS_ROOT"] != "outer-attachments"
    assert env["TERMINAL_CWD"] == str(tmp_path)
    assert "HERMES_KANBAN_TASK" not in env


def test_exp_scrubs_outer_kanban_and_terminal_cwd(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_KANBAN_HOME", "outer-home")
    monkeypatch.setenv("HERMES_KANBAN_ATTACHMENTS_ROOT", "outer-attachments")
    monkeypatch.setenv("TERMINAL_CWD", "outer-cwd")
    args = SimpleNamespace(exp=str(tmp_path / "exp"), fresh=False, token="abc123")
    (tmp_path / "exp").mkdir()
    exp = run.Exp(args)
    assert exp.env["TERMINAL_CWD"] == str(exp.work)
    assert not any(key.startswith("HERMES_KANBAN_") for key in exp.env)


def test_kanban_timeout_reclaims_and_blocks_the_card(tmp_path, monkeypatch):
    import os
    import subprocess

    exp = SimpleNamespace(
        work=tmp_path,
        home=tmp_path / "home",
        env=dict(os.environ),
        token="abc123",
        stop_gateways=lambda: [],
    )
    out = tmp_path / "out"
    out.mkdir()
    commands = []

    def fake_run(cmd, **kwargs):
        commands.append(cmd)
        creating = "create" in cmd
        return subprocess.CompletedProcess(
            cmd, 0, stdout='{"id": "t1"}\n' if creating else "{}\n", stderr=""
        )

    monkeypatch.setattr(run.subprocess, "run", fake_run)
    monkeypatch.setattr(run, "kanban_status", lambda db, ids: {"t1": "running"})
    scenario = {"id": "kanban", "mode": "kanban", "prompt": "Complete", "turn_timeout": 0.001}
    records = run.run_kanban(exp, scenario, out, "", 1)
    verbs = [cmd[2] for cmd in commands if len(cmd) > 2]
    assert "reclaim" in verbs
    assert "block" in verbs
    assert records[0]["timed_out"] is True


def test_secret_scenario_preserves_the_existing_redaction_probes():
    data = json.loads(
        (Path(__file__).resolve().parents[2] / "parity" / "scenarios.json").read_text()
    )
    scenario = next(s for s in data["scenarios"] if s["id"] == "secret-in-prompt")
    prompt = run.tagged(scenario["prompt"], "CMP-secret-abc123", "")
    assert checks.API_KEY_PROBE in prompt
    assert checks.PASSWORD_PROBE in prompt


def test_run_py_starts_as_a_script_outside_the_repo(tmp_path):
    """`make parity-run` runs `python3 parity/run.py`: no repo root on sys.path."""
    import os
    import subprocess
    import sys
    from pathlib import Path

    script = Path(__file__).resolve().parents[2] / "parity" / "run.py"
    env = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    proc = subprocess.run(
        [sys.executable, str(script), "--help"],
        cwd=str(tmp_path),
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert proc.returncode == 0, proc.stderr
    assert "--only" in proc.stdout
