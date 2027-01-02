"""The live exporter includes Relay's separate `full` projection (#754)."""

from __future__ import annotations

import json
import sys
import time

from parity import export


def test_export_pulls_the_relay_full_stream(tmp_path, monkeypatch):
    exp = tmp_path / "exp"
    (exp / "home").mkdir(parents=True)
    now = time.time()
    (exp / "manifest.json").write_text(
        json.dumps(
            {
                "token": "abc123",
                "turns": [{"start_unix": now - 1, "end_unix": now}],
            }
        ),
        encoding="utf-8",
    )
    meta = {
        "projects": {"hermesotel": "ours", "nemorelay": "relay"},
        "streams": {
            "hermesotel": "ours",
            "nemorelay": "relay",
            "nemorelay_full": "relay_full",
        },
        "relay_service": "nemo-relay-arm",
        "variants": {},
    }
    (exp / "parity_meta.json").write_text(json.dumps(meta), encoding="utf-8")
    queries = []

    monkeypatch.setattr(export, "_env", lambda path: {"OO_BASIC": "Basic test"})
    monkeypatch.setattr(export, "phoenix_spans", lambda project, start: [])
    monkeypatch.setattr(export, "_get", lambda url, headers: {"list": []})

    def fake_search(kind, sql, start_us, end_us, auth):
        queries.append((kind, sql))
        return []

    monkeypatch.setattr(export, "oo_search", fake_search)
    monkeypatch.setattr(sys, "argv", ["export.py", "--dir", str(exp), "--settle", "0"])

    assert export.main() == 0
    assert any("relay_full" in sql for _, sql in queries)
    assert (exp / "data" / "oo_traces_nemorelay_full.json").exists()
    assert (exp / "data" / "oo_logs_nemorelay_full.json").exists()
    summary = json.loads((exp / "data" / "export_summary.json").read_text(encoding="utf-8"))
    assert summary["nemorelay"]["full_oo_spans"] == 0
    assert summary["nemorelay"]["full_oo_logs"] == 0
