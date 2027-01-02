"""The data-handling page's content inventory is generated from ``semconv.py`` (#661).

Every attribute the pipeline redacts (``semconv.SENSITIVE_ATTRIBUTES``) has a
row on ``website/docs/reference/data-handling.md``, the table is current, each
name has a capture class, and the page is linked from where a reviewer starts
(README, SECURITY.md, the privacy page, the docs sidebar).
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

from hermes_otel import semconv

REPO_ROOT = Path(__file__).resolve().parents[2]
DOC = REPO_ROOT / "website" / "docs" / "reference" / "data-handling.md"


@pytest.fixture(scope="module")
def gen():
    spec = importlib.util.spec_from_file_location(
        "gen_data_handling", REPO_ROOT / "scripts" / "gen_data_handling.py"
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class TestInventory:
    def test_the_generated_table_is_current(self, gen):
        assert gen.main(["--check"]) == 0
        text = DOC.read_text(encoding="utf-8")
        assert text == gen._splice(
            text, gen.MARKER, gen.render_table()
        ), "run: python scripts/gen_data_handling.py"

    def test_every_sensitive_attribute_has_a_row(self, gen):
        listed = {row[0] for row in gen.rows()}
        assert listed == set(semconv.SENSITIVE_ATTRIBUTES)

    def test_every_sensitive_attribute_has_a_capture_class(self, gen):
        missing = [n for n in semconv.SENSITIVE_ATTRIBUTES if gen._class(n) is None]
        assert missing == []
        assert gen.problems() == []

    def test_no_row_names_an_unknown_attribute(self, gen):
        known = set(semconv.SENSITIVE_ATTRIBUTES)
        assert all(row[0] in known for row in gen.rows())

    def test_switch_column_matches_the_three_switches(self, gen):
        switches = {row[5] for row in gen.rows()}
        assert "`content_capture: off`" in switches
        assert "`capture_tool_command: false`" in switches
        assert "`capture_tool_target: false`" in switches
        assert "`capture_error_message: false`" in switches

    def test_the_off_column_matches_the_three_switches(self, gen):
        """An attribute behind its own capture_* switch is kept in every mode."""
        for name, where, full, preview, off, switch in gen.rows():
            if switch.startswith("`capture_"):
                assert off != "—", (name, where)
            else:
                assert off == "—", (name, where)


class TestPageLinks:
    @pytest.mark.parametrize(
        "path",
        ["README.md", "SECURITY.md", "website/docs/configuration/privacy.md"],
    )
    def test_linked_from(self, path):
        assert "data-handling" in (REPO_ROOT / path).read_text(encoding="utf-8")

    def test_in_the_sidebar(self):
        sidebars = (REPO_ROOT / "website" / "sidebars.ts").read_text(encoding="utf-8")
        assert "reference/data-handling" in sidebars
