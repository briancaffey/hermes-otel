"""A fake of the core config lookup behind an endpoint (the endpoint-key path).

``_endpoint_api_key`` reads Hermes's own config: the provider entry behind a base
URL, matched by origin, and the secret its ``key_env`` names, through Hermes's
``get_secret``. Tests have no Hermes install, so this installs the three modules
that lookup imports and mirrors the core's origin semantics — default ports, and
http vs https as different origins.
"""

from __future__ import annotations

import sys
import types
from typing import Any, Optional, Tuple
from urllib.parse import urlsplit


def base_url_origin(base_url: str) -> Tuple[str, str, int]:
    """The core's ``(scheme, hostname, effective_port)``; ``("", "", 0)`` on no host/bad port."""
    parsed = urlsplit((base_url or "").strip())
    host = (parsed.hostname or "").lower()
    if not host:
        return ("", "", 0)
    scheme = (parsed.scheme or "").lower()
    try:
        port = parsed.port
    except ValueError:
        return ("", "", 0)
    default = {"https": 443, "http": 80}.get(scheme, 0)
    return (scheme, host, default if port is None else port)


def install_config(
    monkeypatch, providers: Any, env: Optional[dict] = None, secrets: Optional[dict] = None
) -> None:
    """Install fakes of the three core modules the lookup imports.

    ``providers`` is the ``providers:`` block ``hermes_cli.config.load_config_readonly``
    answers with. ``secrets`` is what ``agent.secret_scope.get_secret`` holds: the
    serving profile's credentials. ``env`` goes into the process environment only,
    which the lookup must never read; with ``secrets`` left out the fake
    ``get_secret`` answers from ``env``, as core does in a single-profile process.
    """
    utils_mod = types.ModuleType("utils")
    utils_mod.base_url_origin = base_url_origin  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "utils", utils_mod)

    held = dict(env or {}) if secrets is None else dict(secrets)
    secret_scope = types.ModuleType("agent.secret_scope")
    secret_scope.get_secret = lambda name, default=None: held.get(name, default)  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "agent.secret_scope", secret_scope)
    pkg = sys.modules.get("agent")
    if pkg is None:
        pkg = types.ModuleType("agent")
        monkeypatch.setitem(sys.modules, "agent", pkg)
    monkeypatch.setattr(pkg, "secret_scope", secret_scope, raising=False)

    config_mod = types.ModuleType("hermes_cli.config")
    config_mod.load_config_readonly = lambda: {"providers": providers}  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "hermes_cli.config", config_mod)
    cli = sys.modules.get("hermes_cli")
    if cli is None:
        cli = types.ModuleType("hermes_cli")
        monkeypatch.setitem(sys.modules, "hermes_cli", cli)
    monkeypatch.setattr(cli, "config", config_mod, raising=False)

    for name, value in (env or {}).items():
        monkeypatch.setenv(name, value)
