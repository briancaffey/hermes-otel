"""The documentation parity checks (#750, #751, #752).

``docs.parity_page_matches_report``, ``docs.migration_names_complete``,
``docs.no_v1_names_outside_migration`` and ``docs.site_builds`` read the
working tree, not an export. Here: each one passes on the real tree (so a
regression fails CI, not only a parity run), and each one fails, names what is
wrong and skips only when it says why, on a scratch tree.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

from parity import checks, docs_tables

REPO = checks.REPO


def _outcome(check_id: str, repo: Path, monkeypatch) -> "checks.Result":
    monkeypatch.setattr(checks, "REPO", repo)
    return checks.run_check(check_id, checks.Export("h", "memory"), checks.Export("r", "memory"))


def _scratch(tmp_path: Path, **docs: str) -> Path:
    for rel, text in docs.items():
        path = tmp_path / rel.replace("__", "/")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    return tmp_path


# ── docs.no_v1_names_outside_migration (#752) ───────────────────────────


class TestV1Names:
    def test_a_1x_span_family_named_as_current_is_a_hit(self, tmp_path):
        repo = _scratch(
            tmp_path,
            **{
                "website__docs__index.md": "The tree is `agent` -> `llm.<model>` -> `api.<model>`.\n"
            },
        )
        hits = checks.v1_doc_hits(repo)
        assert [(h[0], h[1], h[2]) for h in hits] == [
            ("website/docs/index.md", 1, "`llm.<model>`"),
            ("website/docs/index.md", 1, "`api.<model>`"),
        ]

    def test_a_passage_that_says_1x_may_name_them(self, tmp_path):
        repo = _scratch(
            tmp_path,
            **{
                "website__docs__backends__x.md": (
                    "Measured with hermes-otel 1.x on 2026-10-08, span names as then:\n\n"
                    "| Spans | `llm.<model>` and two `api.<model>` |\n"
                )
            },
        )
        assert checks.v1_doc_hits(repo) == []

    def test_the_migration_guide_maps_them(self, tmp_path):
        repo = _scratch(
            tmp_path,
            **{"website__docs__guides__migrating-to-2.md": "| `api.<model>` | `chat <model>` |\n"},
        )
        assert checks.v1_doc_hits(repo) == []

    @pytest.mark.parametrize(
        "text",
        [
            "Each span carries `llm.model_name` and `tool.name`.\n",  # attribute keys
            "Both `gen_ai.*` and the OpenInference `llm.*` namespace are emitted.\n",  # 2.0 too
            "`invoke_agent hermes.session` -> `hermes.turn` -> `chat <model>`.\n",  # 2.0 names
        ],
    )
    def test_attribute_namespaces_and_2_0_names_are_not_hits(self, tmp_path, text):
        repo = _scratch(tmp_path, **{"README.md": text})
        assert checks.v1_doc_hits(repo) == []

    def test_every_document_the_sweep_covers_is_scanned(self, tmp_path):
        repo = _scratch(
            tmp_path,
            **{
                "README.md": "`api.<model>`\n",
                "docker-compose__lgtm__README.md": "`tool.<name>`\n",
                "hermes_otel__skills__observability__SKILL.md": "`skill.<name>`\n",
                "plugin.yaml": "description: `subagent.<role>`\n",
                "config.yaml.example": "# `approval.<pattern>`\n",
                "after-install.md": "`api.*`\n",
            },
        )
        tokens = {t for _f, _n, t in checks.v1_doc_hits(repo)}
        assert tokens == {
            "`api.<model>`",
            "`tool.<name>`",
            "`skill.<name>`",
            "`subagent.<role>`",
            "`approval.<pattern>`",
            "`api.*`",
        }

    def test_the_check_fails_and_names_the_file(self, tmp_path, monkeypatch):
        repo = _scratch(tmp_path, **{"website__docs__index.md": "see `api.<model>`\n"})
        out = _outcome("docs.no_v1_names_outside_migration", repo, monkeypatch)
        assert out.status == "fail"
        assert out.observed["files"] == ["website/docs/index.md"]
        assert out.observed["examples"] == ["website/docs/index.md:1 `api.<model>`"]

    def test_the_check_passes_on_a_clean_tree(self, tmp_path, monkeypatch):
        repo = _scratch(tmp_path, **{"website__docs__index.md": "`hermes.turn` only\n"})
        out = _outcome("docs.no_v1_names_outside_migration", repo, monkeypatch)
        assert out.status == "pass" and out.observed["scanned"] == 1

    def test_no_documents_is_a_fail_not_a_pass(self, tmp_path, monkeypatch):
        out = _outcome("docs.no_v1_names_outside_migration", tmp_path, monkeypatch)
        assert out.status == "fail"

    def test_the_real_tree_is_clean(self):
        assert checks.v1_doc_hits(REPO) == []


# ── docs.migration_names_complete (#751) ────────────────────────────────


class TestMigrationNames:
    def _guide(self) -> str:
        return "\n".join(f"| {old} | {new} |" for old, new in checks.V1_TO_2) + "\n"

    def test_the_real_guide_maps_every_1x_name(self):
        out = checks.run_check(
            "docs.migration_names_complete", checks.Export("h", "m"), checks.Export("r", "m")
        )
        assert out.status == "pass"
        assert out.observed["mapped"] == len(checks.V1_TO_2)
        assert out.observed["missing"] == []

    def test_a_missing_pair_is_named(self, tmp_path, monkeypatch):
        old, new = checks.V1_TO_2[3]
        guide = "\n".join(f"| {o} | {n} |" for o, n in checks.V1_TO_2 if o != old) + "\n"
        repo = _scratch(tmp_path, **{"website__docs__guides__migrating-to-2.md": guide})
        out = _outcome("docs.migration_names_complete", repo, monkeypatch)
        assert out.status == "fail"
        assert out.observed["missing"] == [f"{old} -> {new}"]

    def test_a_missing_guide_fails(self, tmp_path, monkeypatch):
        out = _outcome("docs.migration_names_complete", tmp_path, monkeypatch)
        assert out.status == "fail"

    def test_two_names_on_different_lines_do_not_count_as_a_mapping(self, tmp_path, monkeypatch):
        guide = "\n".join(f"| {old} |\n| {new} |" for old, new in checks.V1_TO_2) + "\n"
        repo = _scratch(tmp_path, **{"website__docs__guides__migrating-to-2.md": guide})
        out = _outcome("docs.migration_names_complete", repo, monkeypatch)
        renamed = [p for p in checks.V1_TO_2 if p[0] != p[1]]
        assert out.status == "fail" and len(out.observed["missing"]) == len(renamed)


# ── docs.parity_page_matches_report (#750) ──────────────────────────────


@pytest.fixture
def scratch_parity_repo(tmp_path):
    """The real report, fixture and guide copied into a scratch repo."""
    for rel in (
        "website/docs/guides/nemo-relay.md",
        "parity/reports",
        "parity/fixtures/2026-12-14-2.0",
    ):
        src = REPO / rel
        dst = tmp_path / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if src.is_dir():
            shutil.copytree(src, dst)
        else:
            shutil.copy2(src, dst)
    return tmp_path


class TestParityPage:
    def test_the_real_guide_matches_the_newest_report(self):
        out = checks.run_check(
            "docs.parity_page_matches_report", checks.Export("h", "m"), checks.Export("r", "m")
        )
        assert out.status == "pass"
        assert out.observed["report"] == docs_tables.final_report().name
        assert out.observed["drifted"] == []

    def test_a_stale_number_names_the_drifted_block(self, scratch_parity_repo, monkeypatch):
        page = scratch_parity_repo / "website/docs/guides/nemo-relay.md"
        text = page.read_text(encoding="utf-8")
        start = text.index("[//]: # (generated:parity-headline:start)")
        edited = text[:start] + text[start:].replace("| pass |", "| pas |", 1)
        assert edited != text
        page.write_text(edited, encoding="utf-8")
        out = _outcome("docs.parity_page_matches_report", scratch_parity_repo, monkeypatch)
        assert out.status == "fail"
        assert out.observed["drifted"] == ["parity-headline"]

    def test_a_missing_marker_is_reported(self, scratch_parity_repo, monkeypatch):
        page = scratch_parity_repo / "website/docs/guides/nemo-relay.md"
        page.write_text(
            page.read_text(encoding="utf-8").replace("(generated:parity-checks:end)", "x"),
            encoding="utf-8",
        )
        out = _outcome("docs.parity_page_matches_report", scratch_parity_repo, monkeypatch)
        assert out.status == "fail"
        assert any(name.startswith("parity-checks") for name in out.observed["drifted"])

    def test_no_report_or_no_page_fails(self, tmp_path, monkeypatch):
        out = _outcome("docs.parity_page_matches_report", tmp_path, monkeypatch)
        assert out.status == "fail" and out.observed["drifted"]
        repo = _scratch(tmp_path, **{"website__docs__guides__nemo-relay.md": "x\n"})
        out = _outcome("docs.parity_page_matches_report", repo, monkeypatch)
        assert out.status == "fail" and out.observed["report"] is None


# ── docs.site_builds (#752) ─────────────────────────────────────────────


class TestSiteBuilds:
    def test_no_package_json_fails(self, tmp_path):
        assert checks.website_build(tmp_path).status == "fail"

    def test_without_node_modules_it_skips_and_says_so(self, tmp_path):
        (tmp_path / "website").mkdir()
        (tmp_path / "website" / "package.json").write_text("{}", encoding="utf-8")
        out = checks.website_build(tmp_path)
        assert out.status == "skipped" and "npm ci" in out.reason

    def _with_node_modules(self, tmp_path: Path) -> Path:
        site = tmp_path / "website"
        (site / "node_modules").mkdir(parents=True)
        (site / "package.json").write_text("{}", encoding="utf-8")
        return tmp_path

    def test_a_green_build_passes(self, tmp_path, monkeypatch):
        repo = self._with_node_modules(tmp_path)
        calls = []

        def fake_run(cmd, **kw):
            calls.append((cmd, kw["cwd"], kw.get("shell")))
            return subprocess.CompletedProcess(cmd, 0, "success\n", "")

        monkeypatch.setattr(shutil, "which", lambda name: "/usr/bin/npm")
        monkeypatch.setattr(subprocess, "run", fake_run)
        out = checks.website_build(repo)
        assert out.status == "pass" and out.observed["exit_code"] == 0
        assert len(calls) == 1
        assert calls[0][0] == ["/usr/bin/npm", "run", "build"]
        assert Path(calls[0][1]) == repo / "website"

    def test_a_red_build_fails_with_its_tail(self, tmp_path, monkeypatch):
        repo = self._with_node_modules(tmp_path)
        monkeypatch.setattr(shutil, "which", lambda name: "/usr/bin/npm")
        monkeypatch.setattr(
            subprocess,
            "run",
            lambda cmd, **kw: subprocess.CompletedProcess(cmd, 1, "boom\nBroken link\n", ""),
        )
        out = checks.website_build(repo)
        assert out.status == "fail" and out.observed["exit_code"] == 1
        assert "Broken link" in out.observed["tail"]

    def test_no_npm_on_path_skips(self, tmp_path, monkeypatch):
        repo = self._with_node_modules(tmp_path)
        monkeypatch.setattr(shutil, "which", lambda name: None)
        out = checks.website_build(repo)
        assert out.status == "skipped" and "npm" in out.reason
