"""Guards on the published install artifact — the ``hermes_otel/`` directory.

``hermes plugins install briancaffey/hermes-otel/hermes_otel`` copies *only*
this directory into ``~/.hermes/plugins/hermes_otel/``. Anything a hook touches
at runtime must therefore live inside it, and the dependency list users are
told to install must match what the package actually declares.

Both mistakes are silent: the test suite imports from the repo, so a module
left at the repo root, or a dependency added to ``pyproject.toml`` only, passes
every other test and fails on a user's machine. See issue #53.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
ARTIFACT = REPO_ROOT / "hermes_otel"


def _pyproject_dependencies() -> list:
    """Parse ``[project] dependencies`` without requiring a TOML lib on 3.9/3.10."""
    text = (REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8")
    block = re.search(r"^dependencies = \[(.*?)^\]", text, re.S | re.M)
    assert block, "could not find [project] dependencies in pyproject.toml"
    return re.findall(r'"([^"]+)"', block.group(1))


def _requirements() -> list:
    lines = (ARTIFACT / "requirements.txt").read_text(encoding="utf-8").splitlines()
    return [ln.strip() for ln in lines if ln.strip() and not ln.startswith("#")]


def _manifest_python_dependencies() -> list:
    """Read ``python_dependencies`` from plugin.yaml without a yaml dependency."""
    text = (ARTIFACT / "plugin.yaml").read_text(encoding="utf-8")
    block = re.search(r"^python_dependencies:\n((?:  - .*\n)+)", text, re.M)
    assert block, "plugin.yaml declares no python_dependencies"
    return [ln.strip()[2:].strip() for ln in block.group(1).splitlines()]


class TestArtifactContents:
    """Everything the installed plugin needs must ship inside ``hermes_otel/``."""

    @pytest.mark.parametrize(
        "rel",
        [
            "__init__.py",
            "plugin.yaml",
            "requirements.txt",
            "after-install.md",
            "hooks/__init__.py",
            "hooks/_common.py",
            "hooks/attributes.py",
            "hooks/usage.py",
            "hooks/session.py",
            "hooks/tools.py",
            "hooks/approval.py",
            "hooks/llm.py",
            "hooks/subagent.py",
            "hooks/propagation.py",
            "hooks/skills.py",
            "tracer.py",
            "span_tracker.py",
            "session_state.py",
            "helpers.py",
            "coerce.py",
            "pipeline_env.py",
            "plugin_config.py",
            "backends.py",
            "local_store.py",
            "local_store_registry.py",
            "local_summary.py",
            "buckets.py",
            "log_handler.py",
            "debug_utils.py",
            # Registered as the `hermes_otel:observability` skill by register().
            "skills/observability/SKILL.md",
            # The skill's terminal query tool (#215) and the module it launches.
            "skills/observability/scripts/otel.py",
            "query_cli.py",
            "query_sources.py",
            "query_render.py",
            # Dashboard tab, loaded by the separate `hermes dashboard` process.
            "dashboard/manifest.json",
            "dashboard/plugin_api.py",
            "dashboard/backends/__init__.py",
            "dashboard/dist/index.js",
            "dashboard/dist/style.css",
            # Hermes Desktop plugin, loaded by the Desktop app (#710).
            "desktop/plugin.js",
        ],
    )
    def test_required_file_ships(self, rel):
        assert (ARTIFACT / rel).is_file(), f"{rel} is missing from the install artifact"

    def test_no_runtime_module_left_at_repo_root(self):
        """A module at the repo root would import in tests but not once installed."""
        stray = sorted(p.name for p in REPO_ROOT.glob("*.py"))
        assert stray == [], (
            f"Python modules at the repo root are not installed: {stray}. "
            "Runtime code belongs in hermes_otel/."
        )

    def test_register_resolves_the_bundled_skill(self):
        """``__init__.register`` locates SKILL.md relative to the package."""
        import hermes_otel

        pkg_dir = Path(hermes_otel.__file__).resolve().parent
        assert (pkg_dir / "skills" / "observability" / "SKILL.md").is_file()


class TestDeclaredDependencies:
    """One dependency list, three places users can read it."""

    def test_requirements_matches_pyproject(self):
        assert _requirements() == _pyproject_dependencies()

    def test_manifest_matches_pyproject(self):
        assert _manifest_python_dependencies() == _pyproject_dependencies()


def _pyproject_version() -> str:
    text = (REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8")
    match = re.search(r'^version = "([^"]+)"', text, re.M)
    assert match, "pyproject.toml has no [project] version"
    return match.group(1)


def _manifest_version() -> str:
    text = (ARTIFACT / "plugin.yaml").read_text(encoding="utf-8")
    # release-please's yaml updater writes the value unquoted (``version: 1.5.0``);
    # a hand edit may quote it. Accept both.
    match = re.search(r'^version:\s*"?([0-9][^"\s]*)"?\s*$', text, re.M)
    assert match, "plugin.yaml has no version"
    return match.group(1)


def _release_version() -> str:
    import json

    return json.loads((REPO_ROOT / ".release-please-manifest.json").read_text(encoding="utf-8"))[
        "."
    ]


class TestVersionSingleSource:
    """#101: pyproject.toml, plugin.yaml and the release manifest must agree.

    release-please (release-type ``python`` + the ``extra-files`` entry for
    plugin.yaml) bumps all three together; this test catches a hand edit
    that drifts one of them.
    """

    def test_shipped_versions_match_release(self):
        assert _pyproject_version() == _manifest_version() == _release_version()

    def test_release_please_bumps_plugin_manifest(self):
        import json

        cfg = json.loads((REPO_ROOT / "release-please-config.json").read_text(encoding="utf-8"))
        pkg = cfg["packages"]["."]
        assert pkg["release-type"] == "python"
        paths = [f["path"] for f in pkg.get("extra-files", [])]
        assert "hermes_otel/plugin.yaml" in paths


_NON_RUNTIME_SUFFIXES = (".tsx", ".ts", ".mjs", ".map")
_NON_RUNTIME_NAMES = ("package.json", "package-lock.json", "tsconfig.json", "node_modules")


class TestArtifactHasNoDevFiles:
    """``hermes plugins install`` copies the whole directory, so dev-only files in
    ``hermes_otel/`` reach every user's plugin dir and Hermes' security scanner (#100)."""

    def test_no_dashboard_sources_or_build_tooling_in_artifact(self):
        offenders = []
        for path in ARTIFACT.rglob("*"):
            if "__pycache__" in path.parts:
                continue
            if path.suffix in _NON_RUNTIME_SUFFIXES or path.name in _NON_RUNTIME_NAMES:
                offenders.append(str(path.relative_to(REPO_ROOT)))
        assert offenders == [], offenders

    def test_dashboard_sources_live_in_dashboard_ui(self):
        ui = REPO_ROOT / "dashboard-ui"
        assert (ui / "build.mjs").exists() and (ui / "src" / "index.tsx").exists()
        build = (ui / "build.mjs").read_text(encoding="utf-8")
        assert "../hermes_otel/dashboard/dist/index.js" in build

    def test_desktop_sources_live_in_dashboard_ui(self):
        ui = REPO_ROOT / "dashboard-ui"
        assert (ui / "src" / "desktop" / "plugin.tsx").exists()
        assert "../hermes_otel/desktop/plugin.js" in (ui / "build.mjs").read_text(encoding="utf-8")

    def test_local_store_default_is_outside_the_plugin_dir(self, tmp_path):
        # The root fixture monkeypatches ``_default_db_path`` itself (so real
        # init() writes to a temp dir); check the pure computation instead.
        from hermes_otel import local_store

        assert local_store.default_db_path_for(tmp_path) == str(tmp_path / "hermes_otel_local.db")
        assert not local_store.default_db_path_for(tmp_path).startswith(str(ARTIFACT))
