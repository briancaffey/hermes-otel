#!/usr/bin/env python3
"""Which translated docs pages are behind their English source.

    python scripts/i18n_status.py                    # report (zh-Hans)
    python scripts/i18n_status.py --strict           # exit 1 when anything is behind
    python scripts/i18n_status.py --locale zh-Hans

A page under ``website/i18n/<locale>/docusaurus-plugin-content-docs/current``
is *stale* when the last commit that touched its English source under
``website/docs`` is newer than the last commit that touched the translation.
A page that is not committed yet counts as current; an English page that no
longer exists makes the translation an *orphan*.

Generated blocks (``[//]: # (generated:<name>:start)`` to ``:end``) are
rendered into the English page by a script (parity/docs_tables.py,
scripts/gen_semconv.py, scripts/gen_config_docs.py) and are copied unchanged
into a translation. Every block that differs or is missing on either side is
reported, so a regenerated table is copied over again.

``make i18n-status`` runs the report. Without ``--strict`` it always exits 0.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path
from typing import Callable, Dict, List, Optional

REPO = Path(__file__).resolve().parent.parent
DOCS = REPO / "website" / "docs"
I18N = REPO / "website" / "i18n"

_START = re.compile(r"^\[//\]: # \(generated:(?P<name>[\w.-]+):start\)\s*$")


def translated_root(locale: str, i18n: Path = I18N) -> Path:
    return i18n / locale / "docusaurus-plugin-content-docs" / "current"


def generated_blocks(text: str) -> Dict[str, str]:
    """``{name: block}`` for every generator block, markers included."""
    blocks: Dict[str, str] = {}
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        m = _START.match(lines[i])
        if not m:
            i += 1
            continue
        name = m.group("name")
        end = f"[//]: # (generated:{name}:end)"
        j = i + 1
        while j < len(lines) and lines[j].rstrip() != end:
            j += 1
        blocks[name] = "\n".join(lines[i : j + 1])
        i = j + 1
    return blocks


def block_differences(source: str, translation: str) -> List[str]:
    """Names of the generated blocks that are not identical in both pages."""
    a, b = generated_blocks(source), generated_blocks(translation)
    out = []
    for name in sorted(set(a) | set(b)):
        if name not in b:
            out.append(f"{name} (missing in translation)")
        elif name not in a:
            out.append(f"{name} (not in English page)")
        elif a[name] != b[name]:
            out.append(f"{name} (differs)")
    return out


def last_commit_time(path: Path, repo: Path = REPO) -> Optional[int]:
    """Unix time of the last commit touching ``path``; None when never committed."""
    out = subprocess.run(
        ["git", "log", "-1", "--format=%ct", "--", str(path)],
        cwd=repo,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    ).stdout.strip()
    return int(out) if out else None


def status(
    docs: Path,
    translated: Path,
    commit_time: Callable[[Path], Optional[int]] = last_commit_time,
) -> List[Dict[str, object]]:
    """One row per translated page: path, state and block differences.

    state is ``current``, ``stale`` (English committed after the translation)
    or ``orphan`` (no English page).
    """
    rows: List[Dict[str, object]] = []
    for page in sorted(translated.rglob("*.md*")):
        rel = page.relative_to(translated)
        source = docs / rel
        row: Dict[str, object] = {"page": rel.as_posix(), "state": "current", "blocks": []}
        if not source.exists():
            row["state"] = "orphan"
            rows.append(row)
            continue
        en_t, zh_t = commit_time(source), commit_time(page)
        if en_t is not None and zh_t is not None and en_t > zh_t:
            row["state"] = "stale"
        row["blocks"] = block_differences(
            source.read_text(encoding="utf-8"), page.read_text(encoding="utf-8")
        )
        rows.append(row)
    return rows


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--locale", default="zh-Hans")
    ap.add_argument("--strict", action="store_true", help="exit 1 when a page is behind")
    args = ap.parse_args(argv)

    root = translated_root(args.locale)
    if not root.is_dir():
        print(f"no translated docs for {args.locale} under {root}")
        return 1
    rows = status(DOCS, root)
    bad = 0
    for row in rows:
        blocks = row["blocks"]
        if row["state"] == "current" and not blocks:
            continue
        bad += 1
        extra = f"; generated blocks: {', '.join(blocks)}" if blocks else ""
        print(f"{row['state']:8} {row['page']}{extra}")
    total = len(rows)
    english = sum(1 for _ in DOCS.rglob("*.md*"))
    print(f"{args.locale}: {total} of {english} pages translated, {bad} need attention")
    return 1 if (args.strict and bad) else 0


if __name__ == "__main__":
    sys.exit(main())
