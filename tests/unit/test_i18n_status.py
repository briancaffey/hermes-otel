"""scripts/i18n_status.py: stale translations and drifted generated blocks."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def i18n():
    spec = importlib.util.spec_from_file_location(
        "i18n_status", REPO_ROOT / "scripts" / "i18n_status.py"
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _block(name: str, body: str) -> str:
    return f"[//]: # (generated:{name}:start)\n{body}\n[//]: # (generated:{name}:end)\n"


def test_generated_blocks_are_parsed_with_markers(i18n):
    text = "# T\n" + _block("a", "| x |") + "prose\n" + _block("b-1", "y")
    blocks = i18n.generated_blocks(text)
    assert set(blocks) == {"a", "b-1"}
    assert blocks["a"].splitlines() == [
        "[//]: # (generated:a:start)",
        "| x |",
        "[//]: # (generated:a:end)",
    ]


def test_block_differences(i18n):
    en = _block("a", "1") + _block("b", "2") + _block("c", "3")
    zh = "中文\n" + _block("a", "1") + _block("b", "changed") + _block("d", "4")
    assert i18n.block_differences(en, zh) == [
        "b (differs)",
        "c (missing in translation)",
        "d (not in English page)",
    ]
    assert i18n.block_differences(en, "前言\n" + en) == []


def _tree(tmp_path: Path):
    docs, zh = tmp_path / "docs", tmp_path / "zh"
    for d in (docs / "guides", zh / "guides"):
        d.mkdir(parents=True)
    for name in ("old.md", "fresh.md", "new.md"):
        (docs / "guides" / name).write_text("English\n", encoding="utf-8")
        (zh / "guides" / name).write_text("中文\n", encoding="utf-8")
    (zh / "gone.md").write_text("中文\n", encoding="utf-8")
    times = {
        docs / "guides" / "old.md": 200,
        zh / "guides" / "old.md": 100,
        docs / "guides" / "fresh.md": 100,
        zh / "guides" / "fresh.md": 200,
        docs / "guides" / "new.md": 300,
        # zh/guides/new.md not committed yet: counts as current
    }
    return docs, zh, times


def test_status_states(i18n, tmp_path):
    docs, zh, times = _tree(tmp_path)
    rows = {r["page"]: r["state"] for r in i18n.status(docs, zh, times.get)}
    assert rows == {
        "gone.md": "orphan",
        "guides/fresh.md": "current",
        "guides/new.md": "current",
        "guides/old.md": "stale",
    }


def test_status_reports_block_drift(i18n, tmp_path):
    docs, zh, _ = _tree(tmp_path)
    (docs / "guides" / "fresh.md").write_text(_block("t", "new"), encoding="utf-8")
    (zh / "guides" / "fresh.md").write_text("中文\n" + _block("t", "old"), encoding="utf-8")
    rows = {r["page"]: r for r in i18n.status(docs, zh, lambda p: None)}
    assert rows["guides/fresh.md"]["state"] == "current"
    assert rows["guides/fresh.md"]["blocks"] == ["t (differs)"]


def test_last_commit_time_reads_git(i18n):
    t = i18n.last_commit_time(Path("README.md"), REPO_ROOT)
    assert t is None or t > 1_600_000_000
    assert i18n.last_commit_time(Path("no/such/file.md"), REPO_ROOT) is None


def test_the_repo_translations_keep_generated_blocks(i18n):
    root = i18n.translated_root("zh-Hans")
    if not root.is_dir():
        pytest.skip("no zh-Hans docs")
    drift = {
        r["page"]: r["blocks"] for r in i18n.status(i18n.DOCS, root, lambda p: None) if r["blocks"]
    }
    assert drift == {}, "copy the English generated blocks into the translation"
