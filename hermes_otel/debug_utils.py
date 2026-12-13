"""Shared debug + logging helpers for hermes_otel.

Two flavours of output:

* :func:`debug_log` — opt-in via ``HERMES_OTEL_DEBUG=true``. Writes
  verbose per-span lines to ``$HERMES_HOME/plugins/hermes_otel/debug.log``
  (``~/.hermes`` when ``HERMES_HOME`` is unset) so they never pollute
  Hermes' stdout. The file is opened once, line-buffered, on the first
  line written.

* SDK forwarding — with debug on, everything the OpenTelemetry SDK logs at
  WARNING or above (export failures such as ``Failed to export span batch
  code: 405``, dropped-span warnings) is copied into the same file, so the
  reason an export never arrived is next to the spans that were sent
  (:func:`install_sdk_log_forwarding`).

* The ``hermes_otel`` logger — stock :mod:`logging` for user-visible
  startup / warning / error messages. As a library, we add a
  :class:`~logging.NullHandler` at import time so downstream apps
  don't get "no handler" warnings. :func:`configure_default_handler`
  installs a stderr handler at INFO level when no handler has been
  configured yet — called from ``register()`` so users always see
  "✓ backend connected" without having to wire up logging themselves.
"""

from __future__ import annotations

import logging
import os
import sys
import threading
from typing import Dict, Optional, TextIO, Tuple

_DEBUG_ENABLED = os.getenv("HERMES_OTEL_DEBUG", "").strip().lower() in {
    "1",
    "true",
    "yes",
    "on",
}

# Open debug logs by path: one per Hermes home this process serves (#720).
_debug_files: Dict[str, TextIO] = {}
_debug_lock = threading.Lock()


# Module-level logger shared across the plugin. Named "hermes_otel" (not
# __name__) so consumers that want to silence / reroute plugin logs only
# need to know the one name.
logger = logging.getLogger("hermes_otel")
logger.addHandler(logging.NullHandler())


# ``(process home, path)`` of the first debug log this module opened. A line
# written with no profile scope and no bound tracer (a background thread, a
# flush at exit) resolves to the process's own home; it belongs to the home
# this module was first loaded for, not to a home that loaded no plugin.
_first_debug_path: Optional[Tuple[str, str]] = None


def debug_log_path() -> str:
    """Where :func:`debug_log` writes: ``<hermes home>/plugins/hermes_otel/debug.log``.

    The home is the profile's own under a multiplexed gateway (#70): the home
    of the tracer the running hook is bound to (#720), else the one in force
    for the caller (:mod:`hermes_otel.hermes_home`), else, outside any profile
    scope, the home this module first logged for; ``$HERMES_HOME`` /
    ``~/.hermes`` in a single-profile process.
    """
    from .hermes_home import default_hermes_home, resolve_hermes_home

    home = None
    try:
        from .tracer import bound_tracer

        home = getattr(bound_tracer(), "hermes_home", None)
    except Exception:
        home = None
    if home is None:
        home = resolve_hermes_home()
        process_home = str(default_hermes_home())
        first = _first_debug_path
        if first is not None and first[0] == process_home and str(home) == process_home:
            return first[1]
    return os.path.join(str(home), "plugins", "hermes_otel", "debug.log")


def _process_home() -> str:
    from .hermes_home import default_hermes_home

    return str(default_hermes_home())


def _private_opener(path: str, flags: int) -> int:
    return os.open(path, flags, 0o600)


def debug_log(msg: str) -> None:
    """Write a debug line if debug logging is enabled. Never raises."""
    if not _DEBUG_ENABLED:
        return
    global _first_debug_path
    try:
        path = debug_log_path()
        with _debug_lock:
            f = _debug_files.get(path)
            if f is None:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                # The log carries span content, so it is owner-only: created
                # 0600 and tightened if an older, umask-mode file exists.
                f = open(path, "a", encoding="utf-8", buffering=1, opener=_private_opener)
                _debug_files[path] = f
                if _first_debug_path is None or _first_debug_path[0] != _process_home():
                    _first_debug_path = (_process_home(), path)
                try:
                    os.chmod(path, 0o600)
                except OSError:
                    pass
            f.write(f"{msg}\n")
    except Exception:
        pass


def close_debug_log() -> None:
    """Close every open debug log (tracer shutdown); the next line reopens its file."""
    with _debug_lock:
        files = list(_debug_files.values())
        _debug_files.clear()
    for f in files:
        try:
            f.close()
        except Exception:
            pass


_SDK_HANDLER_MARKER = "_hermes_otel_sdk_forwarder"
_SDK_LOGGER = "opentelemetry"


class _SdkToDebugLog(logging.Handler):
    """Copies OpenTelemetry SDK log records into the debug log."""

    def emit(self, record: logging.LogRecord) -> None:  # noqa: D401
        try:
            debug_log(f"[sdk] {record.name} {record.levelname}: {record.getMessage()}")
        except Exception:
            pass


def install_sdk_log_forwarding() -> bool:
    """Attach the SDK-to-debug-log forwarder (idempotent; no-op unless debug is on).

    The OTLP exporters report failures only through the ``opentelemetry.*``
    loggers, which nothing displays by default; with ``HERMES_OTEL_DEBUG`` on
    they belong in ``debug.log``. Returns True when the handler is attached.
    """
    if not _DEBUG_ENABLED:
        return False
    target = logging.getLogger(_SDK_LOGGER)
    if any(getattr(h, _SDK_HANDLER_MARKER, False) for h in target.handlers):
        return True
    handler = _SdkToDebugLog(level=logging.WARNING)
    setattr(handler, _SDK_HANDLER_MARKER, True)
    target.addHandler(handler)
    # WARNING records must reach the handler: the logger itself may be left
    # at NOTSET (inherits root, usually WARNING) — only lower it if needed.
    if target.level > logging.WARNING:
        target.setLevel(logging.WARNING)
    return True


def remove_sdk_log_forwarding() -> None:
    """Detach the forwarder installed by :func:`install_sdk_log_forwarding`."""
    target = logging.getLogger(_SDK_LOGGER)
    for h in list(target.handlers):
        if getattr(h, _SDK_HANDLER_MARKER, False):
            target.removeHandler(h)


def configure_default_handler() -> None:
    """Install a stderr handler on ``hermes_otel`` if none is configured.

    Idempotent. Skips installation when the consumer has already added
    a non-null handler — that way apps that wire up their own logging
    (Hermes itself, downstream integrations, pytest's caplog) stay in
    control.
    """
    for h in logger.handlers:
        if not isinstance(h, logging.NullHandler):
            return
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(handler)
    if logger.level == logging.NOTSET:
        logger.setLevel(logging.INFO)
