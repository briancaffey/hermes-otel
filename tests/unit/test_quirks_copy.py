"""docker-compose/QUIRKS.md is a copy of website/docs/backends/quirks.md.

The site page is the source. The repo copy has no front matter, and its site
links are absolute (they are read on GitHub). Regenerate the copy with
``python tests/unit/test_quirks_copy.py``.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PAGE = ROOT / "website" / "docs" / "backends" / "quirks.md"
COPY = ROOT / "docker-compose" / "QUIRKS.md"
SITE = "https://briancaffey.github.io/hermes-otel"


def repo_copy(page: str) -> str:
    """The text docker-compose/QUIRKS.md must hold, built from the site page."""
    body = re.sub(r"\A---\n.*?\n---\n\n?", "", page, count=1, flags=re.S)
    return re.sub(r"\]\((/[^)\s]*)\)", lambda m: f"]({SITE}{m.group(1)})", body)


def test_quirks_copy_matches_the_site_page() -> None:
    expected = repo_copy(PAGE.read_text(encoding="utf-8"))
    assert COPY.read_text(encoding="utf-8") == expected, (
        "docker-compose/QUIRKS.md differs from website/docs/backends/quirks.md; "
        "edit the site page, then run: python tests/unit/test_quirks_copy.py"
    )


if __name__ == "__main__":  # pragma: no cover
    COPY.write_text(repo_copy(PAGE.read_text(encoding="utf-8")), encoding="utf-8")
    sys.exit(0)
