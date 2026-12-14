"""Which :class:`~hermes_otel.local_store.LocalStore` a process uses (#518).

The gateway has one store (``get_local_store``, the writer the tracer and the
hooks share); a dashboard serving several profiles from one process opens
one reader per profile's file (``get_local_store_for_home``). Both processes
point at the same SQLite file for a given home, so they share data without
sharing memory. ``hermes_otel.testing.reset_state`` forgets the singleton.
"""

from __future__ import annotations

import os
import threading
from typing import Any, Dict, Optional, Tuple

from . import local_store as _ls
from .local_store import LocalStore

# Per-process singleton; both processes point at the same SQLite file (default
# path), so they share data without sharing memory.
_LOCAL_STORE: Optional[LocalStore] = None
_LOCAL_LOCK = threading.Lock()
# Read-side stores by file, for a dashboard that serves several profiles from
# one process (#70): each profile has its own ``hermes_otel_local.db``.
_STORES_BY_PATH: Dict[str, LocalStore] = {}
# Readers kept at most, beyond the one being asked for: a dashboard that has
# served many profiles does not hold a connection per profile forever (#290).
MAX_READERS = 16
# Why the last attempt to open a home's reader raised, by file, so the
# dashboard can tell a store that failed to open from a missing module (#616).
_CREATE_ERRORS: Dict[str, str] = {}
# Files in ``_STORES_BY_PATH`` that a tracer of this process writes to; the
# reader eviction never closes these.
_WRITER_PATHS: set = set()


def get_local_store_for_home(create: bool = True) -> Optional[LocalStore]:
    """The local store of the Hermes home in force for the caller.

    In the dashboard, Hermes resolves the home per request (``?profile=``), so
    the Local store source must open that profile's file rather than the one the
    process opened first. The process singleton is reused when it already
    points at the same file; other files get one reader each, kept for the
    life of the process. ``None`` when the store cannot be created
    (:func:`create_error_for_home` says why).
    """
    path = _home_db_path()
    current = _LOCAL_STORE
    if current is not None and str(getattr(current, "db_path", "")) == path:
        return current
    with _LOCAL_LOCK:
        _evict_stale_readers(keep=path)
        store = _STORES_BY_PATH.get(path)
        if store is None and create:
            try:
                store = LocalStore(db_path=path, **_configured_limits())
            except Exception as exc:
                _CREATE_ERRORS[path] = f"{type(exc).__name__}: {exc}"
                return None
            _CREATE_ERRORS.pop(path, None)
            _STORES_BY_PATH[path] = store
            _evict_stale_readers(keep=path)
    return store


def _home_db_path() -> str:
    """The local store file of the Hermes home in force for the caller:
    ``HERMES_OTEL_LOCAL_STORE_PATH``, else the config file's
    ``local_store.path``, else ``$HERMES_HOME/hermes_otel_local.db``."""
    return configured_path(None)


def configured_path(path: Optional[str]) -> str:
    """``path`` when given, else where this home's config puts the file."""
    chosen = (path or "").strip() or os.environ.get("HERMES_OTEL_LOCAL_STORE_PATH", "").strip()
    if not chosen:
        try:
            from .plugin_config import load_config_with_sources

            chosen = (load_config_with_sources(warn=False)[0].local_store_path or "").strip()
        except Exception:  # pragma: no cover: the default keeps the reader working
            chosen = ""
    # The default is looked up on the module so the test suite's redirect of
    # the default path (``conftest``) reaches this reader too.
    return os.path.expanduser(chosen) if chosen else _ls._default_db_path()


def create_error_for_home() -> Optional[Tuple[str, str]]:
    """``(path, error)`` when creating the caller's home store last raised, else None."""
    path = _home_db_path()
    error = _CREATE_ERRORS.get(path)
    return (path, error) if error else None


def _evict_stale_readers(keep: str) -> None:
    """Drop readers whose file no longer exists, then the oldest beyond
    ``MAX_READERS``; ``keep`` is never dropped. Caller holds ``_LOCAL_LOCK``."""
    for p in list(_STORES_BY_PATH):
        if p != keep and p not in _WRITER_PATHS and not os.path.exists(p):
            store = _STORES_BY_PATH[p]
            if _close_reader(store):
                _STORES_BY_PATH.pop(p, None)
    while len(_STORES_BY_PATH) > MAX_READERS:
        oldest = next((p for p in _STORES_BY_PATH if p != keep and p not in _WRITER_PATHS), None)
        if oldest is None:
            break
        store = _STORES_BY_PATH[oldest]
        if _close_reader(store):
            _STORES_BY_PATH.pop(oldest, None)
        else:
            break


def _close_reader(store: Any) -> bool:
    close = getattr(store, "close", None)
    if not callable(close):
        return True
    try:
        return close() is not False
    except Exception:  # pragma: no cover
        return False


def release_local_store(store: Any) -> bool:
    """Forget and close ``store`` so a later plugin load creates a fresh one."""
    global _LOCAL_STORE
    with _LOCAL_LOCK:
        matches = _LOCAL_STORE is store or any(
            reader is store for reader in _STORES_BY_PATH.values()
        )
        if not matches:
            return _close_reader(store)
        if not _close_reader(store):
            return False
        if _LOCAL_STORE is store:
            _LOCAL_STORE = None
        for path, reader in list(_STORES_BY_PATH.items()):
            if reader is store:
                _STORES_BY_PATH.pop(path, None)
                _CREATE_ERRORS.pop(path, None)
                _WRITER_PATHS.discard(path)
    return True


def _configured_limits() -> Dict[str, Any]:
    """The row cap and retention of this home's config, so a reader that trims
    on open never trims harder than the gateway that writes the file, and
    whether the reader must write nothing (``local_store.mode: read_only``)."""
    try:
        from .plugin_config import load_config_with_sources

        cfg = load_config_with_sources(warn=False)[0]
        return {
            "max_rows": int(cfg.local_store_max_rows),
            "retention_hours": float(cfg.local_store_retention_hours),
            # local_store.mode: read_only: the reader writes nothing (2.0)
            "read_only": cfg.local_store_effective_mode() == "read_only",
        }
    except Exception:  # pragma: no cover: defaults keep the reader working
        return {}


def get_writer_for_home(
    max_rows: int = 4000, retention_hours: float = 168.0, path: Optional[str] = None
) -> Optional[LocalStore]:
    """The store a tracer of the Hermes home in force writes to (``build_pipeline``).

    The first home takes the process singleton. A process that holds a tracer
    for another home too (a multiplexed gateway that loaded this package once,
    through its entry point: #720) gets that home's own file, so one profile's
    spans never land in another profile's store. ``None`` only when the SQLite
    backend cannot be opened.
    """
    path = configured_path(path)
    first = get_local_store(
        create=True, db_path=path, max_rows=max_rows, retention_hours=retention_hours
    )
    if first is None:
        return None
    if str(getattr(first, "db_path", "")) == path:
        return first
    with _LOCAL_LOCK:
        store = _STORES_BY_PATH.get(path)
        if store is None:
            try:
                store = LocalStore(db_path=path, max_rows=max_rows, retention_hours=retention_hours)
            except Exception as exc:
                _CREATE_ERRORS[path] = f"{type(exc).__name__}: {exc}"
                return None
            _CREATE_ERRORS.pop(path, None)
            _STORES_BY_PATH[path] = store
        _WRITER_PATHS.add(path)
    return store


def get_local_store(
    create: bool = False,
    db_path: Optional[str] = None,
    max_rows: int = 4000,
    retention_hours: float = 168.0,
    **_ignored: Any,
) -> Optional[LocalStore]:
    """Return the process-wide :class:`LocalStore`.

    ``create=True`` lazily builds it (``build_pipeline``, when ``local_store_enabled`` is on).
    The dashboard API calls with ``create=True`` too (read side) so the file is
    opened even if the dashboard process started first. ``None`` only when the
    SQLite backend can't be opened at all.
    """
    global _LOCAL_STORE
    if _LOCAL_STORE is None and create:
        with _LOCAL_LOCK:
            if _LOCAL_STORE is None:
                try:
                    _LOCAL_STORE = LocalStore(
                        db_path=configured_path(db_path),
                        max_rows=max_rows,
                        retention_hours=retention_hours,
                    )
                except Exception:  # pragma: no cover
                    return None
    return _LOCAL_STORE
