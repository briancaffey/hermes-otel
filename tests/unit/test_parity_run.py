"""The parity run script's pure parts (#754): answering a run's approval, reading
compaction evidence, and a config overlay that survives a killed run."""

from __future__ import annotations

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
    cfg.write_text("model: x\n")
    exp = SimpleNamespace(home=home, stop_gateways=lambda: [])
    overlay = run.ConfigOverlay(exp, "approvals:\n  mode: manual\n")
    overlay.__enter__()  # killed here: __exit__ never runs
    assert cfg.read_text().endswith("mode: manual\n")
    with run.ConfigOverlay(exp, "approvals:\n  mode: manual\n"):
        assert cfg.read_text().count("approvals:") == 1
    assert cfg.read_text() == "model: x\n"
    assert not (home / "config.yaml.parity-orig").exists()
    with run.ConfigOverlay(exp, None):
        assert cfg.read_text() == "model: x\n"


def test_to_yaml_nests_the_overlay():
    text = run.to_yaml({"auxiliary": {"compression": {"reasoning_effort": "none"}}})
    assert text == "auxiliary:\n  compression:\n    reasoning_effort: none\n"
