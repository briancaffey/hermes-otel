"""The built Hermes Desktop plugin, ``hermes_otel/desktop/plugin.js``.

Hermes Desktop loads that one file as an ES module. Its loader accepts only
imports of the app's own SDK and React, and the plugin catalog refuses a
handful of constructs outright. A bundle that breaks either rule fails in the
app (or at catalog admission), not in ``npm run build``, so the rules are
checked here against the committed file.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

ARTIFACT = Path(__file__).resolve().parents[2] / "hermes_otel"
BUNDLE = ARTIFACT / "desktop" / "plugin.js"

# The specifiers the Desktop plugin loader maps (apps/desktop/src/sdk/runtime.ts).
ALLOWED_IMPORTS = {"@hermes/plugin-sdk", "react", "react/jsx-runtime", "react/jsx-dev-runtime"}

# What the catalog's admission lint refuses in a plugin.js
# (hermes_cli/plugin_validate_desktop.py, ``_FORBIDDEN``), and one of the two
# cues it asks a reviewer to look at, which this plugin has no reason to trip.
FORBIDDEN = {
    "dynamic code evaluation": r"(?<![\w$.])eval\(|\bnew\s+Function\(",
    "dynamic import": r"\bimport\(",
    "remote import": r"\bimport\s+(?:[^;'\"]*?\bfrom\s*)?['\"][a-zA-Z][\w+.-]*:",
    "script injection": r"createElement\(\s*['\"]script['\"]\s*\)|<script\b",
    "app DOM reach (selector)": r"\[data-(?:slot|tour|sidebar|testid|tree-[\w-]+|pane-host|titlebar-cluster)\b",
    "app DOM reach (observer)": r"\.observe\(\s*document\.body\s*,\s*\{[^}]*\b(?:childList|subtree)\b",
    "preview guest reach": r"\b(?:querySelector(?:All)?|closest|getElementsByTagName|createElement)\(\s*[`'\"]webview\b",
}

# The other review cue (``_REVIEW``, warned and never refused): the app's raw
# native bridge. The SDK has no call that reaches an agent other than the one
# of the chat in focus, so the page's agent menu (off by default) sends its
# requests for a held agent through the bridge's ``api``. That is the one use
# allowed here; anything else on the bridge (files, git, installs) is not.
RAW_BRIDGE = r"\b(?:window|globalThis|self)\s*(?:\?\.|\.)\s*hermesDesktop\b"


@pytest.fixture(scope="module")
def source() -> str:
    return BUNDLE.read_text(encoding="utf-8")


def test_is_one_es_module_with_a_default_export(source):
    assert re.search(r"^export\s*\{[^}]*\bas default\b[^}]*\};?\s*$", source, re.M) or re.search(
        r"^export default\b", source, re.M
    )
    # A CommonJS dependency bundled by mistake would bring esbuild's require shim, which throws in the app.
    assert "__require" not in source


def test_imports_only_what_the_loader_provides(source):
    specifiers = set(
        re.findall(r"^import\s+(?:[^'\"]*?\bfrom\s*)?['\"]([^'\"]+)['\"]", source, re.M)
    )
    assert specifiers, "the bundle should import React and the SDK from the app"
    assert (
        specifiers <= ALLOWED_IMPORTS
    ), f"imports the loader refuses: {sorted(specifiers - ALLOWED_IMPORTS)}"


def test_id_is_the_api_mount_name(source):
    """``ctx.rest`` calls ``/api/plugins/<plugin id>``, so the id must be the name the API is mounted under."""
    manifest = json.loads((ARTIFACT / "dashboard" / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["name"] == "hermes_otel"
    assert re.search(r'PLUGIN_ID\s*=\s*"hermes_otel"', source)
    assert re.search(r"\bid:\s*PLUGIN_ID\b", source)


@pytest.mark.parametrize("rule", sorted(FORBIDDEN))
def test_has_nothing_the_catalog_refuses(source, rule):
    hit = re.search(FORBIDDEN[rule], source)
    line = source.count("\n", 0, hit.start()) + 1 if hit else None
    assert (
        hit is None
    ), f"{rule} at desktop/plugin.js:{line}: {source[hit.start() : hit.start() + 80]!r}"


def test_uses_the_native_bridge_only_to_reach_a_held_agent(source):
    uses = [source[m.start() : m.end() + 8] for m in re.finditer(RAW_BRIDGE, source)]
    assert len(uses) == 1, f"the raw native bridge is used {len(uses)} times: {uses}"
    assert re.fullmatch(RAW_BRIDGE + r"\?\.api\b.*", uses[0], re.S), uses[0]
