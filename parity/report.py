"""Score every parity check and write the report.

    python -m parity.report                                  # the live export in $PARITY_DIR or .parity/
    python -m parity.report --fixture parity/fixtures/2026-12-13
    python -m parity.report --exp <experiment dir> --strict

Writes ``parity/reports/<date>-<short sha>.json`` and ``.md`` (``--name`` sets the
file stem, ``--out`` the directory) and prints the Markdown table. Scenarios
marked ``known_broken`` in ``parity/scenarios.json`` are left out of every check.
Exit code: 0, or 1 with ``--strict`` when a check that ran failed.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

from parity.checks import FAIL, PASS, REGISTRY, REPO, REPORTS, SKIPPED, Result, measures, run_all
from parity.model import Export, load_fixture, load_live

SCENARIOS = REPO / "parity" / "scenarios.json"


def default_exp_dir() -> Path:
    return Path(os.environ.get("PARITY_DIR") or REPO / ".parity")


DIFFERENCES = REPO / "parity" / "differences.json"


def differences(path: Path = DIFFERENCES) -> List[Dict[str, Any]]:
    """The intended differences between the two exports (``parity/differences.json``):
    each with ``id``, ``what``, ``why`` and ``more`` (the side that has more)."""
    if not path.exists():
        return []
    return list(json.loads(path.read_text(encoding="utf-8")).get("differences") or [])


def known_broken(path: Path = SCENARIOS) -> Dict[str, str]:
    """Scenario id -> reason, for the scenarios excluded from pass/fail."""
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return {
        s["id"]: s.get("known_broken_reason", "")
        for s in data.get("scenarios", [])
        if s.get("known_broken")
    }


def git_sha() -> str:
    """HEAD's short sha, with ``-dirty`` when the plugin or the harness has uncommitted changes."""

    def git(*args: str) -> str:
        out = subprocess.run(
            ["git", *args], cwd=REPO, capture_output=True, text=True, encoding="utf-8", check=True
        )
        return out.stdout.strip()

    try:
        sha = git("rev-parse", "--short", "HEAD")
        changed = git("status", "--porcelain", "--", "hermes_otel", "parity", ":!parity/reports")
    except (OSError, subprocess.CalledProcessError):
        return "nogit"
    return sha + ("-dirty" if changed else "")


def _cell(value: Any, limit: int = 90) -> str:
    text = str(value).replace("|", "\\|").replace("\n", " ")
    return text if len(text) <= limit else text[: limit - 1] + "…"


def build(
    ours: Export, relay: Export, excluded: Dict[str, str], source: Dict[str, Any]
) -> Dict[str, Any]:
    results = run_all(ours, relay, exclude_scenarios=excluded)
    counts = {k: sum(1 for r in results if r.status == k) for k in (PASS, FAIL, SKIPPED)}
    return {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "git_sha": git_sha(),
        "source": source,
        "meta": {k: v for k, v in ours.meta.items() if k != "path"},
        "scenarios": {
            "hermes-otel": [s for s in ours.scenarios() if s not in excluded],
            "relay": [s for s in relay.scenarios() if s not in excluded],
            "excluded_known_broken": excluded,
        },
        "summary": counts,
        "checks": [r.to_dict() for r in results],
        "differences": differences(),
        "measures": measures(ours.without(excluded), relay.without(excluded)),
    }


def _observed(result: Dict[str, Any]) -> str:
    obs = result.get("observed") or {}
    keep = {k: v for k, v in obs.items() if not isinstance(v, (dict, list)) or len(v) <= 4}
    return _cell(json.dumps(keep, default=str, ensure_ascii=False)[1:-1].replace('"', ""), 110)


def markdown(report: Dict[str, Any]) -> str:
    src = report["source"]
    s = report["summary"]
    lines = [
        f"# Parity report {report['generated_at'][:10]} ({report['git_sha']})",
        "",
        f"Source: {src.get('kind')} `{src.get('path')}`. "
        f"{s[PASS]} pass, {s[FAIL]} fail, {s[SKIPPED]} skipped.",
    ]
    if src.get("variant"):
        lines.append(f"Config variant: `{src['variant']}` (see `parity/setup_home.py`).")
    excluded = report["scenarios"]["excluded_known_broken"]
    if excluded:
        lines.append(f"Excluded as known broken: {', '.join(sorted(excluded))}.")
    lines += [
        "",
        "| Check | Result | Observed | Issue |",
        "|---|---|---|---|",
    ]
    for c in report["checks"]:
        result = c["status"] if c["status"] != SKIPPED else "skipped"
        lines.append(
            f"| `{c['id']}` | {result} | {_cell(c['reason'], 160)}. {_observed(c)} | #{c['issue']} |"
        )
    m = report.get("measures") or {}
    if m:
        o, r = m.get("hermes-otel") or {}, m.get("relay") or {}
        lines += [
            "",
            "## Measured",
            "",
            "| Measure | hermes-otel | Relay |",
            "|---|---|---|",
        ]
        for key in o:
            lines.append(f"| {key} | {_cell(o.get(key), 120)} | {_cell(r.get(key), 120)} |")
        per = m.get("per_scenario") or {}
        if per:
            lines += [
                "",
                "| Scenario | spans (ours / Relay) | depth | tokens |",
                "|---|---|---|---|",
            ]
            for sid, v in per.items():
                a, b = v.get("hermes-otel") or {}, v.get("relay") or {}
                lines.append(
                    f"| {sid} | {a.get('spans', '-')} / {b.get('spans', '-')} | "
                    f"{a.get('depth', '-')} / {b.get('depth', '-')} | "
                    f"{a.get('tokens', '-')} / {b.get('tokens', '-')} |"
                )
    diffs = report.get("differences") or []
    if diffs:
        lines += [
            "",
            "## Documented differences",
            "",
            "Intended differences between the two exports (`parity/differences.json`).",
            "",
            "| Id | What differs | Why | More on |",
            "|---|---|---|---|",
        ]
        for d in diffs:
            lines.append(
                f"| `{d.get('id')}` | {_cell(d.get('what', ''), 200)} | "
                f"{_cell(d.get('why', ''), 240)} | {d.get('more', '')} |"
            )
    return "\n".join(lines) + "\n"


def load(args: argparse.Namespace):
    if args.fixture:
        path = Path(args.fixture)
        ours, relay = load_fixture(path)
        return ours, relay, {"kind": "fixture", "path": _rel(path)}
    path = Path(args.exp) if args.exp else default_exp_dir()
    ours, relay = load_live(path)
    source = {"kind": "live", "path": _rel(path), "token": ours.meta.get("token")}
    if ours.meta.get("variant"):
        source["variant"] = ours.meta["variant"]
    return ours, relay, source


def _rel(path: Path) -> str:
    try:
        return path.resolve().relative_to(REPO).as_posix()
    except ValueError:
        return str(path)


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    src = ap.add_mutually_exclusive_group()
    src.add_argument("--fixture", help="score a committed fixture directory")
    src.add_argument(
        "--exp", help="score a live experiment directory (default $PARITY_DIR or .parity/)"
    )
    ap.add_argument("--out", default=str(REPORTS), help="report directory")
    ap.add_argument("--name", help="file stem (default <date>-<short sha>)")
    ap.add_argument("--no-write", action="store_true", help="print the table only")
    ap.add_argument("--strict", action="store_true", help="exit 1 when a check that ran failed")
    args = ap.parse_args(argv)
    try:
        ours, relay, source = load(args)
    except FileNotFoundError as exc:
        print(f"parity: {exc}", file=sys.stderr)
        return 2
    # A recording carries the known-broken list of its own run (fixture meta);
    # a live export is scored against today's scenarios.json.
    excluded = ours.meta.get("known_broken")
    if not isinstance(excluded, dict):
        excluded = known_broken()
    report = build(ours, relay, excluded, source)
    md = markdown(report)
    if not args.no_write:
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        stem = args.name or f"{dt.date.today().isoformat()}-{report['git_sha']}"
        if not args.name and ours.meta.get("variant"):
            stem += f"-{ours.meta['variant']}"
        (out / f"{stem}.json").write_text(
            json.dumps(report, indent=1, default=str, ensure_ascii=False) + "\n", encoding="utf-8"
        )
        (out / f"{stem}.md").write_text(md, encoding="utf-8")
        md += f"\nWritten: {_rel(out / (stem + '.json'))} and .md\n"
    print(md, end="")
    if args.strict and report["summary"][FAIL]:
        return 1
    return 0


__all__ = ["REGISTRY", "Result", "build", "known_broken", "main", "markdown"]

if __name__ == "__main__":
    sys.exit(main())
