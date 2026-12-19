"""Render the parity guide's tables from the committed reports (#750).

    uv run --extra dev python -m parity.docs_tables            # rewrite the blocks
    uv run --extra dev python -m parity.docs_tables --check    # exit 1 when they drifted

``website/docs/guides/nemo-relay.md`` keeps its prose; every measured number on
it sits between ``[//]: # (generated:parity-<name>:start)`` / ``:end`` marker
lines and is rendered here from files under ``parity/reports/`` (the report
JSON, which carries the checks, the measures and the documented differences
as they were when it was scored) and from the 2.0 fixture for the example
tree. Nothing is typed in. ``make parity-docs`` runs it;
``tests/unit/test_parity_docs_tables.py`` fails when the page has drifted.

The final report is the newest ``<date>-<sha>.json`` in ``parity/reports``
(no variant suffix, not a baseline); its variants are ``<stem>-<variant>.json``.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from parity.checks import REGISTRY, REPORTS
from parity.model import Span, load_fixture

REPO = Path(__file__).resolve().parent.parent
PAGE = REPO / "website" / "docs" / "guides" / "nemo-relay.md"
FIXTURE = REPO / "parity" / "fixtures" / "2026-12-14-2.0"
BASELINE = REPORTS / "2026-12-13-baseline-1.35.0.json"
MEASURED_BEFORE = REPORTS / "2026-12-13-fixture-1.35.0-measures.json"
VARIANTS = ("session", "chunks")
#: The scenarios drawn as example trees, with what each shows.
TREE_SCENARIOS = (
    ("single-tool", "one turn with one tool call"),
    ("subagent-one", "a turn that delegates to one sub-agent"),
)
_FINAL = re.compile(r"^\d{4}-\d{2}-\d{2}-[0-9a-f]{7}\.json$")
_MORE = {"hermes-otel": "hermes-otel", "relay": "NeMo Relay", "neither": "neither"}


def final_report(reports: Path = REPORTS) -> Path:
    """The newest full-run report: ``<date>-<sha>.json`` by ``generated_at``."""
    found = [p for p in reports.glob("*.json") if _FINAL.match(p.name)]
    if not found:
        raise SystemExit(f"no <date>-<sha>.json report in {reports}")
    return max(
        found,
        key=lambda p: (json.loads(p.read_text(encoding="utf-8")).get("generated_at") or "", p.name),
    )


def newest_variants(final: Path) -> Dict[str, Tuple[Path, Dict]]:
    """Each config variant's report: the full run's own, else the newest one
    recorded for any earlier commit (a full run without variant runs keeps
    the last variant results on the page; the file name names its commit)."""
    out: Dict[str, Tuple[Path, Dict]] = {}
    for v in VARIANTS:
        own = final.with_name(f"{final.stem}-{v}.json")
        if own.exists():
            out[v] = (own, _load(own))
            continue
        pat = re.compile(rf"^\d{{4}}-\d{{2}}-\d{{2}}-[0-9a-f]{{7}}-{re.escape(v)}\.json$")
        found = [p for p in final.parent.glob(f"*-{v}.json") if pat.match(p.name)]
        if found:
            best = max(found, key=lambda p: (_load(p).get("generated_at") or "", p.name))
            out[v] = (best, _load(best))
    return out


def _load(path: Path) -> Dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _cell(text: Any) -> str:
    """Text for a Markdown table cell on an MDX page: pipes, braces and angle
    brackets escaped (MDX reads ``{...}`` as an expression, ``<x>`` as JSX)."""
    out = str(text).replace("\n", " ").replace("|", "\\|")
    return out.replace("{", "\\{").replace("}", "\\}").replace("<", "&lt;").replace(">", "&gt;")


def _int(n: Any) -> str:
    return f"{n:,}" if isinstance(n, int) and not isinstance(n, bool) else _cell(n)


# ── blocks ──────────────────────────────────────────────────────────────


def block_source(final: Path, rep: Dict, variants: Dict[str, Tuple[Path, Dict]]) -> str:
    meta = rep.get("meta") or {}
    names = ", ".join(f"`{p.name}`" for p, _ in variants.values())
    return "\n".join(
        [
            f"- Run: one live run of every scenario ({len(rep['scenarios']['hermes-otel'])} "
            f"scored), recorded {meta.get('created', '?')}, model `{meta.get('model', '?')}` "
            f"on provider `{meta.get('provider', '?')}`, hermes-otel from the 2.0 branch (its version "
            f"field still read {meta.get('hermes_otel_version', '?')}; the release sets 2.0.0) with "
            "NeMo Relay 0.11 in the same Hermes process.",
            f"- Report: `parity/reports/{final.name}`, scored at commit `{rep.get('git_sha')}`.",
            f"- Config variants: {names or 'none'}, each a run of the four variant scenarios.",
            f"- Before: `parity/reports/{BASELINE.name}` (hermes-otel 1.35 on the "
            f"`parity/fixtures/2026-12-13` recording).",
        ]
    )


def block_headline(rep: Dict, variants: Dict[str, Tuple[Path, Dict]]) -> str:
    base = _load(BASELINE)["summary"]
    rows = [
        ("hermes-otel 1.35 (baseline)", base),
        ("hermes-otel 2.0, full run", rep["summary"]),
    ]
    rows += [(f"hermes-otel 2.0, `{v}` variant", r["summary"]) for v, (_, r) in variants.items()]
    out = ["| Report | pass | fail | skipped |", "|---|---|---|---|"]
    out += [f"| {label} | {s['pass']} | {s['fail']} | {s['skipped']} |" for label, s in rows]
    return "\n".join(out)


def block_checks(rep: Dict, variants: Dict[str, Tuple[Path, Dict]]) -> str:
    vres = {v: {c["id"]: c for c in r["checks"]} for v, (_, r) in variants.items()}
    head = (
        "| Check | Full run | "
        + " | ".join(f"`{v}`" for v in variants)
        + " | Passes when | Observed in the full run |"
    )
    out = [head, "|" + "---|" * (4 + len(variants))]
    for c in rep["checks"]:
        title = REGISTRY[c["id"]].title if c["id"] in REGISTRY else ""
        vcols = " | ".join(vres[v].get(c["id"], {}).get("status", "") for v in variants)
        out.append(
            f"| `{c['id']}` | {c['status']} | {vcols} | {_cell(title)} | {_cell(c['reason'])} |"
        )
    return "\n".join(out)


def block_measures(rep: Dict) -> str:
    before = _load(MEASURED_BEFORE)["measures"]
    m = rep["measures"]
    out = [
        "| Measure | 2.0 hermes-otel | 2.0 Relay | 1.35 hermes-otel | 1.35 Relay |",
        "|---|---|---|---|---|",
    ]
    for key in m["hermes-otel"]:
        cells = [m["hermes-otel"].get(key), m["relay"].get(key)]
        cells += [before["hermes-otel"].get(key), before["relay"].get(key)]
        out.append(f"| {key} | " + " | ".join(_fmt(c) for c in cells) + " |")
    return "\n".join(out)


def _fmt(v: Any) -> str:
    if isinstance(v, list):
        return ", ".join(str(x) for x in v)
    return _int(v)


def block_scenarios(rep: Dict) -> str:
    per = rep["measures"]["per_scenario"]
    out = [
        "| Scenario | spans (ours / Relay) | depth | tokens |",
        "|---|---|---|---|",
    ]
    for sid in sorted(per):
        o, r = per[sid].get("hermes-otel") or {}, per[sid].get("relay") or {}
        out.append(
            f"| {sid} | {o.get('spans')} / {r.get('spans')} | {o.get('depth')} / {r.get('depth')} "
            f"| {_int(o.get('tokens'))} / {_int(r.get('tokens'))} |"
        )
    return (
        "<details>\n<summary>Spans, depth and tokens per scenario</summary>\n\n"
        + "\n".join(out)
        + "\n\n</details>"
    )


def block_differences(rep: Dict) -> str:
    out = ["| Difference | Which side has more | What differs | Why |", "|---|---|---|---|"]
    for d in rep.get("differences") or []:
        out.append(
            f"| `{d['id']}` | {_MORE.get(d.get('more'), d.get('more'))} | {_cell(d['what'])} | {_cell(d['why'])} |"
        )
    return "\n".join(out)


# ── the example trees ───────────────────────────────────────────────────


def _label(name: str) -> str:
    """The span name with the model replaced (tool names stay: they say what ran)."""
    if name.startswith("chat "):
        return "chat <model>"
    return name


def _render_tree(spans: List[Span]) -> List[str]:
    by_parent: Dict[Optional[str], List[Span]] = {}
    ids = {s.span_id for s in spans}
    for s in spans:
        parent = s.parent_id if s.parent_id in ids else None
        by_parent.setdefault(parent, []).append(s)
    for kids in by_parent.values():
        kids.sort(key=lambda s: (s.start_ns, s.name))
    lines: List[str] = []

    def walk(span: Span, prefix: str, last: bool, top: bool) -> None:
        label = _label(span.name)
        lines.append(label if top else f"{prefix}{'└─ ' if last else '├─ '}{label}")
        kids = by_parent.get(span.span_id, [])
        child_prefix = "" if top else prefix + ("   " if last else "│  ")
        for i, k in enumerate(kids):
            walk(k, child_prefix, i == len(kids) - 1, False)

    for root in by_parent.get(None, []):
        walk(root, "", True, True)
    return lines


def _first_trace(spans: List[Span], scenario: str) -> List[Span]:
    mine = [s for s in spans if s.scenario == scenario]
    if not mine:
        return []
    roots = sorted((s for s in mine if not s.parent_id), key=lambda s: s.start_ns)
    tid = roots[0].trace_id if roots else mine[0].trace_id
    return [s for s in mine if s.trace_id == tid]


def block_tree(scenario: str, fixture: Path = FIXTURE) -> str:
    ours, relay = load_fixture(fixture)
    left = _render_tree(_first_trace(ours.spans, scenario))
    right = _render_tree(_first_trace(relay.spans, scenario))
    width = max([len(x) for x in left] + [len("hermes-otel 2.0")]) + 4
    rows = [f"{'hermes-otel 2.0':<{width}}NeMo Relay 0.11 (gen_ai endpoint)"]
    for i in range(max(len(left), len(right))):
        a = left[i] if i < len(left) else ""
        b = right[i] if i < len(right) else ""
        rows.append(f"{a:<{width}}{b}".rstrip())
    return "```text\n" + "\n".join(rows) + "\n```"


# ── splice ──────────────────────────────────────────────────────────────


def blocks(reports: Path = REPORTS, fixture: Path = FIXTURE) -> Dict[str, str]:
    final = final_report(reports)
    rep = _load(final)
    variants = newest_variants(final)
    out = {
        "parity-source": block_source(final, rep, variants),
        "parity-headline": block_headline(rep, variants),
        "parity-checks": block_checks(rep, variants),
        "parity-measures": block_measures(rep),
        "parity-scenarios": block_scenarios(rep),
        "parity-differences": block_differences(rep),
    }
    for scenario, _what in TREE_SCENARIOS:
        out[f"parity-tree-{scenario}"] = block_tree(scenario, fixture)
    return out


def splice(text: str, name: str, body: str) -> str:
    start = f"[//]: # (generated:{name}:start)"
    end = f"[//]: # (generated:{name}:end)"
    pat = re.compile(re.escape(start) + r".*?" + re.escape(end), re.S)
    if not pat.search(text):
        raise SystemExit(f"markers for {name!r} not found in {PAGE.relative_to(REPO)}")
    return pat.sub(lambda _m: f"{start}\n\n{body}\n\n{end}", text)


def render_page(text: str, reports: Path = REPORTS, fixture: Path = FIXTURE) -> str:
    for name, body in blocks(reports, fixture).items():
        text = splice(text, name, body)
    return text


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="exit 1 when the page drifted")
    args = ap.parse_args(argv)
    current = PAGE.read_text(encoding="utf-8")
    updated = render_page(current)
    if updated == current:
        print(f"{PAGE.relative_to(REPO)}: up to date")
        return 0
    if args.check:
        print(f"DRIFT: {PAGE.relative_to(REPO)} — run make parity-docs")
        return 1
    PAGE.write_text(updated, encoding="utf-8")
    print(f"updated {PAGE.relative_to(REPO)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
