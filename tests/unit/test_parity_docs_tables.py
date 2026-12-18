"""The parity guide's tables are generated from the committed reports (#750):
``make parity-docs`` writes them, this test fails when the page has drifted."""

from __future__ import annotations

import pytest

from parity import docs_tables


def test_page_matches_the_newest_report():
    current = docs_tables.PAGE.read_text(encoding="utf-8")
    assert docs_tables.render_page(current) == current, "run `make parity-docs`"


def test_final_report_is_a_full_run():
    final = docs_tables.final_report()
    assert docs_tables._FINAL.match(final.name)
    assert not final.stem.endswith(docs_tables.VARIANTS)


def test_every_check_of_the_report_is_listed():
    rep = docs_tables._load(docs_tables.final_report())
    table = docs_tables.block_checks(rep, {})
    for c in rep["checks"]:
        assert f"`{c['id']}`" in table


def test_missing_markers_fail_loudly():
    with pytest.raises(SystemExit):
        docs_tables.splice("no markers here", "parity-headline", "x")


def test_variants_fall_back_to_the_newest_earlier_run(tmp_path):
    import json

    def write(name, when):
        (tmp_path / name).write_text(json.dumps({"generated_at": when}), encoding="utf-8")

    write("2026-01-02-bbbbbbb.json", "2026-01-02")
    write("2026-01-01-aaaaaaa-session.json", "2026-01-01")
    write("2026-01-01-ccccccc-session.json", "2026-01-01T12")
    write("2026-01-02-bbbbbbb-chunks.json", "2026-01-02")
    write("baseline-session.json", "2099")  # not a dated report: ignored
    got = docs_tables.newest_variants(tmp_path / "2026-01-02-bbbbbbb.json")
    assert got["session"][0].name == "2026-01-01-ccccccc-session.json"
    assert got["chunks"][0].name == "2026-01-02-bbbbbbb-chunks.json"
