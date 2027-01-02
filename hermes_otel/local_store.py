"""Shared, bounded telemetry store for the zero-config dashboard.

The plugin's hooks run in the **gateway** process; the dashboard is served by a
**separate** ``hermes dashboard`` process. They don't share memory, so the local
store is backed by a small **SQLite** file (WAL mode) that both processes open:
the gateway writes recent spans / metrics / logs, the dashboard reads them.

Design (schema v2, #184):
- One append-only ``events`` table: ``seq`` (autoincrement = the cursor shared
  by every kind), a ``kind`` discriminator (span/metric/log), the full JSON
  ``data`` blob, and **indexed columns extracted at insert time** (trace id,
  session id, name, status, start/end, level, logger, metric name, value) so
  the dashboard can filter, group and bucket in SQL instead of shipping the
  whole buffer to the browser.
- Bounded two ways: each kind is trimmed to its last ``max_rows`` rows, and
  rows older than ``retention_hours`` are dropped (both cheap, periodic).
- WAL + ``busy_timeout`` so concurrent cross-process read/write is safe.
- Thread-local connections: Hermes dispatches hooks across executor threads.
- The cursor-based API (``add_*`` / ``spans(since)`` / ``cursor()``) is
  unchanged from v1; the query API (``query_traces`` and friends) is new.
- Schema versions (``PRAGMA user_version``): v1 (plugin < 1.9) was a JSON
  blob only and is dropped and recreated on first open. v2 (1.9 to 1.18) and
  v3 (1.19, #266: log rows carry the OTel severity spelling, span id and
  attributes inside the JSON) share the table layout, so a v2 file is kept and
  stamped v3 in place: a dashboard running 1.19 can read a file an older
  gateway is still writing. A file stamped with a newer version than this
  module knows is opened read-compatibly and never re-stamped.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence, Set, Tuple, TypeVar

from . import open_spans as _open_spans
from . import semconv as _sc
from . import span_names as SN
from .buckets import bucketize
from .coerce import optional_number
from .debug_utils import logger
from .local_summary import _session_of, summarize_trace, top_level_turns
from .severity import python_level

T = TypeVar("T")

LOCAL_STORE_FILENAME = "hermes_otel_local.db"
# The 1.x file, which 2.0 never opens (:func:`warn_old_store_files`).
OLD_STORE_FILENAME = "hermes_otel_live.db"
SCHEMA_VERSION = 3  # v3 (#266): log rows carry OTel severity spelling, span_id, attributes
# Rows a failed commit may hold back for the next attempt (#291); beyond this
# the oldest are dropped so a backend that stays locked cannot grow memory.
MAX_PENDING_ROWS = 5000
# Host samples (CPU, GPU, power) arrive several times a second when
# ``host_metrics`` is on; they get their own small cap so they can never evict
# the turn's token and cost points from the metric buffer (#291).
HOST_SAMPLE_MAX_ROWS = 200
_HOST_METRIC_SQL = "(name LIKE 'process.cpu.%' OR name LIKE 'system.cpu.%' OR name LIKE 'hw.%')"

# The vocabulary lives in ``semconv`` (#404); these names stay for the readers.
_MODEL_KEYS = _sc.MODEL_KEYS
_KIND_PREFIXES: Dict[str, Tuple[str, ...]] = _sc.KIND_PREFIXES


def _like(text: str) -> str:
    r"""Escape a user string for ``LIKE ... ESCAPE '\'`` (``%`` and ``_`` are literal)."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _json_attr(key: str) -> str:
    """SQL expression for one attribute of the row's JSON blob (dotted keys quoted)."""
    return "json_extract(data, '$.attributes.\"" + key.replace('"', "") + "\"')"


def _restrict_to_owner(path: str) -> None:
    """``chmod 0600`` the file at *path*; never raises.

    The store holds full prompts, responses and tool I/O, so it must not be
    readable by other local accounts the way the process umask (usually
    ``022``) would leave it. Called right after the SQLite file is opened and
    before WAL mode is enabled: SQLite gives the ``-wal`` / ``-shm`` sidecars
    the mode of the main database file, so tightening the database first
    covers all three. On Windows ``chmod`` only touches the read-only bit,
    which ``0o600`` leaves clear.
    """
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def default_db_path_for(home: Path) -> str:
    """The local store file for a given ``HERMES_HOME`` (pure; tests use this)."""
    return str(Path(home) / LOCAL_STORE_FILENAME)


_OLD_STORE_WARNED: Set[str] = set()
_SIDECARS = ("", "-wal", "-shm")


def store_path_in_use(store_path: Optional[str] = None) -> Optional[str]:
    """The absolute path of the store file this configuration writes, or None
    for the default file. The 1.x ``HERMES_OTEL_LIVE_DB`` counts when the 2.0
    variable is unset: 2.0 keeps writing where the user put the file."""
    from .plugin_config import env_with_old_name

    chosen = env_with_old_name("HERMES_OTEL_LOCAL_STORE_PATH")[0] or store_path or ""
    return os.path.abspath(os.path.expanduser(chosen)) if chosen else None


def old_store_files(
    home: Any, store_path: Optional[str] = None, extra: Any = ()
) -> List[Dict[str, Any]]:
    """The 1.x store files still on disk that 2.0 does not use: the default
    ``hermes_otel_live.db`` of ``home``, the file ``HERMES_OTEL_LIVE_DB`` names,
    and any path in ``extra`` (a custom location the user passes). Each is
    ``{"path", "bytes", "modified"}``, the size counting the ``-wal`` and
    ``-shm`` files. The file in use is never listed."""
    in_use = store_path_in_use(store_path)
    candidates = [os.path.expanduser(str(p)) for p in extra if p]
    old_env = os.environ.get("HERMES_OTEL_LIVE_DB", "").strip()
    if old_env:
        candidates.append(os.path.expanduser(old_env))
    if home:
        candidates.append(str(Path(home) / OLD_STORE_FILENAME))
    found: List[Dict[str, Any]] = []
    seen: Set[str] = set()
    for candidate in candidates:
        path = os.path.abspath(candidate)
        if path == in_use or path in seen or not os.path.isfile(path):
            continue
        seen.add(path)
        size = sum(os.path.getsize(path + sfx) for sfx in _SIDECARS if os.path.isfile(path + sfx))
        found.append({"path": path, "bytes": size, "modified": os.path.getmtime(path)})
    return found


def delete_old_store(path: str) -> List[str]:
    """Delete one 1.x store file and its ``-wal`` / ``-shm`` files; the paths removed."""
    removed: List[str] = []
    for sfx in _SIDECARS:
        target = os.path.abspath(os.path.expanduser(path)) + sfx
        if os.path.isfile(target):
            os.remove(target)
            removed.append(target)
    return removed


def warn_old_store_files(home: Any, store_path: Optional[str] = None) -> None:
    """Say, once per file and process, that a 1.x ``hermes_otel_live.db`` is
    still on disk. 2.0 never opens it, so its retention no longer runs and the
    prompts in it stay until the user deletes it. The plugin does not delete
    it: a 1.x process may still be writing to it. Never raises."""
    try:
        for entry in old_store_files(home, store_path):
            path = entry["path"]
            if path in _OLD_STORE_WARNED:
                continue
            _OLD_STORE_WARNED.add(path)
            logger.warning(
                f"[hermes-otel] ⚠ {path} is left over from 1.x. 2.0 does not read or clean it, and "
                "it can hold prompts and responses. Stop Hermes, then delete it with "
                "`otel.py old-store --delete` (see /guides/migrating-to-2#the-old-database)"
            )
    except Exception:  # a notice must never stop the plugin from loading
        pass


def _default_db_path() -> str:
    """``$HERMES_HOME/hermes_otel_local.db`` (override with ``HERMES_OTEL_LOCAL_STORE_PATH``).

    Both the gateway and the dashboard process resolve the same ``HERMES_HOME``,
    so they share the file. It used to live next to this module inside the
    plugin directory, which ``hermes plugins install`` wipes on every upgrade
    and which is read-only for site-packages installs (#100). The test suite
    monkeypatches this function to a temp dir, so tests must not call it to
    check the default: use :func:`default_db_path_for`.
    """
    from .plugin_config import hermes_home

    return default_db_path_for(hermes_home())


def file_stats(path: str) -> Dict[str, Any]:
    """What a settings view shows for a local store file, without opening a
    store: whether it exists, its size in bytes (with the WAL sidecar), and
    its row count per signal read through a read-only connection. Never
    raises; ``error`` says why rows are missing."""
    out: Dict[str, Any] = {"path": path, "exists": os.path.exists(path), "size_bytes": None}
    out.update(spans=None, metrics=None, logs=None)
    if not out["exists"]:
        return out
    try:
        out["size_bytes"] = sum(
            os.path.getsize(p) for p in (path, path + "-wal") if os.path.exists(p)
        )
        uri = Path(path).resolve().as_uri() + "?mode=ro"
        conn = sqlite3.connect(uri, uri=True, timeout=1.0)
        try:
            counts = dict(
                conn.execute("SELECT kind, COUNT(*) FROM events GROUP BY kind").fetchall()
            )
        finally:
            conn.close()
        out.update(
            spans=int(counts.get("span", 0)),
            metrics=int(counts.get("metric", 0)),
            logs=int(counts.get("log", 0)),
        )
    except Exception as exc:
        out["error"] = f"{type(exc).__name__}: {exc}"
    return out


class LocalStore:
    """Bounded, cross-process telemetry store backed by SQLite (WAL)."""

    # How long close() waits for a public flush or the writer to release
    # _flush_lock before declaring the close unproven. Class attribute so
    # tests can shrink it without sleeping for the real budget.
    close_lock_timeout_s = 5.0

    def __init__(
        self,
        db_path: Optional[str] = None,
        max_rows: int = 4000,
        retention_hours: float = 168.0,
        read_only: bool = False,
    ) -> None:
        self.db_path = db_path or _default_db_path()
        # ``local_store.mode: read_only`` (2.0): open an existing file for the
        # readers and write nothing: no file is created, no schema is touched,
        # nothing is trimmed, and every row offered is dropped.
        self.read_only = bool(read_only)
        self.max_rows = max(10, int(max_rows))
        self.retention_ns = int(max(0.0, float(retention_hours)) * 3600 * 1e9)
        self._local = threading.local()
        self._conns: list = []  # (owner thread, connection) still open, for close()
        self._conns_lock = threading.Lock()
        self._writes = 0
        # Writes are buffered and committed in one transaction by a daemon
        # thread every ``flush_interval_s`` or ``batch_rows`` rows (#91), so a
        # hook never pays a disk commit. Readers flush first, so a process
        # reads its own writes; another process sees them within the interval.
        self.flush_interval_s = 0.25
        self.batch_rows = 64
        self._pending: List[tuple] = []
        self._pending_lock = threading.Lock()
        # Re-entrant because close() drains through the same helper as the
        # writer and public readers while holding this lock. The terminal
        # drain never runs concurrently with another terminal drain.
        self._flush_lock = threading.RLock()
        self._wake = threading.Event()
        self._stop = threading.Event()
        self._close_lock = threading.Lock()
        self._closing = False
        self._closed = False
        self._writer: Optional[threading.Thread] = None
        # Why the file could not be opened or initialised, if it could not;
        # ``stats()`` reports it so the dashboard can say "corrupt file" rather
        # than "no telemetry yet" (#291).
        self.open_error: Optional[str] = None
        self.last_write_error: Optional[str] = None
        # Rows refused after the store closed. Counted, not silent: a drop
        # that no one can observe is a data loss nobody can attribute (#671).
        self.dropped_after_close = 0
        self._last_error_log = 0.0
        #: The spans running now (``open_spans.py``), written with each commit.
        self.open_spans = _open_spans.OpenSpans()
        self._init_db()

    # ── connection / schema ───────────────────────────────────────────────
    def close(self) -> bool:
        """Flush pending rows and close every connection when the flush succeeds.

        Returns ``False`` when the terminal flush failed. In that case the
        store remains usable with its pending rows and connections intact so a
        later call can retry instead of silently stranding telemetry (#291).
        """
        with self._close_lock:
            if self._closed:
                return True
            self._closing = True
            self._stop.set()
            self._wake.set()
            writer = self._writer
            # The writer may be inside flush() and holding _flush_lock when
            # close() takes _close_lock. Join it here, outside _flush_lock,
            # so it can finish that turn without waiting on this close.
            if (
                writer is not None
                and writer.is_alive()
                and writer is not threading.current_thread()
            ):
                writer.join(timeout=2.0)
            # A timed-out join leaves the old writer alive. Keep tracking it
            # so a retry cannot start a second writer before the first exits.
            if writer is None or not writer.is_alive():
                self._writer = None

            terminal_drained = True
            if self._flush_lock.acquire(timeout=self.close_lock_timeout_s):
                try:
                    # One unconditional terminal drain. A row admitted before
                    # the first empty check must be written, and this is the
                    # point where a close that starts with an empty queue still
                    # performs its contract flush.
                    self._flush_pending(allow_closed=True)
                    # Drain until a pass sees an empty queue. Admission and
                    # the empty check are both under _pending_lock, so a row
                    # cannot slip into the queue between those two points.
                    # Rows that arrive during a pass get another pass, up to
                    # a bound. A pass that failed to write is not repeated:
                    # it already waited SQLite's busy timeout, its rows stay
                    # pending, and close() reports False so a later call can
                    # retry without stretching this shutdown.
                    attempts = 0
                    while self.last_write_error is None:
                        self._flush_pending(allow_closed=True)
                        with self._pending_lock:
                            if not self._pending:
                                break
                        attempts += 1
                        if attempts >= 3:
                            break
                    self._forget_open()
                finally:
                    self._flush_lock.release()
            else:
                terminal_drained = False

            with self._pending_lock:
                pending = bool(self._pending)
                if pending or not terminal_drained:
                    # ``terminal_drained`` is False when another thread held
                    # _flush_lock past the timeout: it may still own a batch
                    # it removed from _pending, and a failed commit would
                    # requeue that batch. Treat it as an unproven close.
                    self._closing = False
                    self._stop.clear()
                    return False
                # The final empty check and the closed transition happen under
                # the same lock that _insert uses. A producer either wins the
                # lock first and is drained above, or sees _closed below and is
                # counted rather than stranded.
                self._closed = True

            with self._conns_lock:
                conns, self._conns = self._conns, []
            for _owner, c in conns:
                try:
                    c.close()
                except Exception:  # pragma: no cover: never raise on shutdown
                    pass
            self._local.conn = None
            self._closing = False
            return True

    def _forget_open(self) -> None:
        if self.read_only or not self.open_spans.has_rows():
            return
        try:
            c = self._conn(allow_closed=True)
            self.open_spans.forget(c)
            c.commit()
        except Exception as e:  # the heartbeat expires the rows instead
            self._log_error(f"local store: running spans not cleared ({type(e).__name__}: {e})")

    def _conn(self, *, allow_closed: bool = False) -> sqlite3.Connection:
        if (self._closed or self._closing) and not allow_closed:
            raise RuntimeError("LocalStore is closed")
        c = getattr(self._local, "conn", None)
        if c is None:
            if self.read_only and not os.path.exists(self.db_path):
                raise FileNotFoundError(self.db_path)  # never create the file
            c = sqlite3.connect(self.db_path, timeout=5.0, check_same_thread=False)
            try:
                if self.read_only:
                    c.execute("PRAGMA query_only=ON")
                else:
                    _restrict_to_owner(self.db_path)  # before WAL: sidecars inherit this mode
                    c.execute("PRAGMA journal_mode=WAL")
                c.execute("PRAGMA busy_timeout=3000")
                c.execute("PRAGMA synchronous=NORMAL")
            except Exception:
                try:
                    c.close()
                except Exception:  # pragma: no cover
                    pass
                raise
            self._local.conn = c
            me = threading.current_thread()
            with self._conns_lock:
                if (self._closed or self._closing) and not allow_closed:
                    self._local.conn = None
                    try:
                        c.close()
                    except Exception:  # pragma: no cover
                        pass
                    raise RuntimeError("LocalStore is closed")
                # A thread-local connection outlives its thread (sqlite3
                # connections can't be weakref'd, and _conns keeps them
                # alive). Close the ones whose owner thread has exited, or a
                # gateway serving reads/writes from transient worker threads
                # leaks 2 fds (db + wal) per thread until it crosses
                # FD_SETSIZE and select() callers in the process break.
                live = []
                for owner, conn in self._conns:
                    if owner.is_alive() or owner is me:
                        live.append((owner, conn))
                    else:
                        try:
                            conn.close()
                        except Exception:  # pragma: no cover
                            pass
                live.append((me, c))
                self._conns = live
        return c

    # Indexed columns added since v2, in the order they were introduced; an
    # older file gets the missing ones with ALTER TABLE instead of a DROP.
    _COLUMNS: Tuple[Tuple[str, str], ...] = (
        ("trace_id", "TEXT"),
        ("span_id", "TEXT"),
        ("parent_span_id", "TEXT"),
        ("session_id", "TEXT"),
        ("name", "TEXT"),
        ("status", "TEXT"),
        ("start_ns", "integer"),
        ("end_ns", "integer"),
        ("duration_ms", "REAL"),
        ("level", "integer"),
        ("logger", "TEXT"),
        ("value", "REAL"),
    )

    def _init_db(self) -> None:
        if self.read_only:
            if not os.path.exists(self.db_path):
                self.open_error = (
                    f"no local store file at {self.db_path} (local_store.mode is read_only)"
                )
            return
        try:
            c = self._conn()
            version = int(c.execute("PRAGMA user_version").fetchone()[0])
            has_table = bool(
                c.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='events'"
                ).fetchone()
            )
            if has_table:
                existing = {r[1] for r in c.execute("PRAGMA table_info(events)").fetchall()}
                if version < 2 or "trace_id" not in existing:
                    # v1 layout (JSON blob only, plugin < 1.9). The buffer is
                    # recent activity, not a record; start over with the
                    # indexed layout.
                    c.execute("DROP TABLE events")
                    c.execute("DELETE FROM sqlite_sequence WHERE name='events'")
                    has_table = False
                else:
                    # v2 → v3 in place: same layout, newer JSON shape for log
                    # rows; add any column a later version introduced so an
                    # older gateway can keep writing the file we read (#291).
                    for col, typ in self._COLUMNS:
                        if col not in existing:
                            c.execute(f"ALTER TABLE events ADD COLUMN {col} {typ}")
            c.execute(
                "CREATE TABLE IF NOT EXISTS events ("
                "  seq  INTEGER PRIMARY KEY AUTOINCREMENT,"
                "  kind TEXT NOT NULL,"
                "  ts   INTEGER NOT NULL,"
                "  data TEXT NOT NULL,"
                "  trace_id TEXT, span_id TEXT, parent_span_id TEXT, session_id TEXT,"
                "  name TEXT, status TEXT, start_ns INTEGER, end_ns INTEGER,"
                "  duration_ms REAL, level INTEGER, logger TEXT, value REAL)"
            )
            for ix, cols in (
                ("ix_events_kind_seq", "kind, seq"),
                ("ix_events_kind_trace", "kind, trace_id"),
                ("ix_events_kind_session", "kind, session_id"),
                ("ix_events_kind_start", "kind, start_ns"),
                ("ix_events_kind_name_ts", "kind, name, ts"),
                ("ix_events_kind_ts", "kind, ts"),
            ):
                c.execute(f"CREATE INDEX IF NOT EXISTS {ix} ON events({cols})")
            # A table of its own, so a file another version reads or writes
            # keeps the same ``events`` layout and version stamp.
            _open_spans.create_table(c)
            if version < SCHEMA_VERSION:
                # Never re-stamp a file a newer plugin wrote (a downgrade):
                # it stays readable and the newer plugin finds it intact.
                c.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
            # One trim per open, so a store nobody writes 64 rows to at a
            # time (one-shot runs) is still bounded by cap and age (#291).
            self._trim(c, ("span", "metric", "log"))
            c.commit()
        except Exception as e:  # never break the agent; say why instead
            self.open_error = f"{type(e).__name__}: {e}"
            self._log_error(f"local store: cannot open {self.db_path}: {self.open_error}")

    def _log_error(self, msg: str) -> None:
        """One debug-log line per 30 s at most; never raises."""
        now = time.monotonic()
        if now - self._last_error_log < 30.0:
            return
        self._last_error_log = now
        try:
            from .debug_utils import debug_log

            debug_log(msg)
        except Exception:  # pragma: no cover
            pass

    def _trim(self, c: sqlite3.Connection, kinds: Iterable[str]) -> None:
        """Enforce the per-kind row cap, the host-sample cap and the age limit."""
        for kind in kinds:
            if kind == "metric":
                c.execute(
                    "DELETE FROM events WHERE kind = 'metric' AND NOT " + _HOST_METRIC_SQL + " "
                    "AND seq NOT IN (SELECT seq FROM events WHERE kind = 'metric' AND NOT "
                    + _HOST_METRIC_SQL
                    + " ORDER BY seq DESC LIMIT ?)",
                    (self.max_rows,),
                )
                c.execute(
                    "DELETE FROM events WHERE kind = 'metric' AND " + _HOST_METRIC_SQL + " "
                    "AND seq NOT IN (SELECT seq FROM events WHERE kind = 'metric' AND "
                    + _HOST_METRIC_SQL
                    + " ORDER BY seq DESC LIMIT ?)",
                    (HOST_SAMPLE_MAX_ROWS,),
                )
                continue
            c.execute(
                "DELETE FROM events WHERE kind = ? AND seq NOT IN "
                "(SELECT seq FROM events WHERE kind = ? ORDER BY seq DESC LIMIT ?)",
                (kind, kind, self.max_rows),
            )
        if self.retention_ns:
            c.execute("DELETE FROM events WHERE ts < ?", (time.time_ns() - self.retention_ns,))

    # ── writers (hot path: cheap, never raise) ────────────────────────────
    def _insert(
        self, kind: str, data: Dict[str, Any], ts: Optional[int] = None, **cols: Any
    ) -> None:
        """Queue one row; the writer thread commits it with its batch.

        A row queued while a close is in flight is kept, not dropped: the
        terminal flush in ``close()`` drains the buffer, and when that flush
        fails the row stays pending so a retry can still write it (#671).
        After the store is closed there is nowhere to keep the row, so it is
        refused and counted in ``dropped_after_close``.
        """
        if self.read_only:
            return
        # The row is serialised to JSON on the writer thread (_materialize),
        # not here: json.dumps is most of what a row costs, and this runs on
        # the agent's hook path.
        self._queue((kind, ts or time.time_ns(), data, tuple(cols.keys()), tuple(cols.values())))

    def _queue(self, row: Any) -> None:
        if self._closed:
            self.dropped_after_close += 1
            return
        with self._pending_lock:
            if self._closed:
                self.dropped_after_close += 1
                return
            self._pending.append(row)
            n = len(self._pending)
        self._ensure_writer()
        if n >= self.batch_rows:
            self._wake.set()

    def add_span_deferred(self, build: Callable[[], Optional[Dict[str, Any]]]) -> None:
        """Queue a span whose dict is built later, on the writer thread.

        ``build`` returns the span dict (what :meth:`add_span` takes) or
        ``None`` to skip it. The span pipeline passes the redaction and
        conversion of a finished OTel span here, so ``span.end()`` on the
        agent's thread costs one append (measured in
        ``scripts/bench_local_store.py``)."""
        if self.read_only:
            return
        self._queue(build)

    @staticmethod
    def _span_row(span: Dict[str, Any]) -> Tuple[str, int, Dict[str, Any], Tuple[str, ...], tuple]:
        attrs = span.get("attributes") or {}
        start = int(span.get("start_time_unix_nano") or 0) or None
        end = int(span.get("end_time_unix_nano") or 0) or None
        cols = {
            "trace_id": span.get("trace_id"),
            "span_id": span.get("span_id"),
            "parent_span_id": span.get("parent_span_id"),
            "session_id": _session_of(attrs) if isinstance(attrs, dict) else None,
            "name": span.get("name"),
            "status": span.get("status"),
            "start_ns": start,
            "end_ns": end,
            "duration_ms": optional_number(span.get("duration_ms")),
        }
        return ("span", end or start or time.time_ns(), span, tuple(cols), tuple(cols.values()))

    def _materialize(self, row: Any) -> Optional[Tuple[str, int, str, tuple, tuple]]:
        """A queued row as ``(kind, ts, json, names, values)``; ``None`` to skip
        (a deferred span whose builder returned nothing or raised)."""
        try:
            if callable(row):
                span = row()
                if span is None:
                    return None
                row = self._span_row(span)
            kind, ts, data, names, values = row
            if not isinstance(data, str):
                data = json.dumps(data, default=str)
            return (kind, int(ts), data, names, values)
        except Exception:
            return None

    def _ensure_writer(self) -> None:
        if self._closed or self._closing:
            return
        if self._writer is not None and self._writer.is_alive():
            return
        if self._stop.is_set():
            return
        t = threading.Thread(target=self._writer_loop, name="hermes-otel-local-store", daemon=True)
        self._writer = t
        t.start()

    def _writer_loop(self) -> None:
        while not self._stop.is_set():
            self._wake.wait(self.flush_interval_s)
            self._wake.clear()
            self.flush()

    def flush(self) -> int:
        """Commit pending rows unless this store has been closed."""
        return self._flush_pending()

    def _flush_pending(self, *, allow_closed: bool = False) -> int:
        """Commit every pending row in one transaction. Returns rows written.

        Serialised with the writer thread: a caller that flushes before a read
        waits for a batch the writer is committing, then commits the rest, so
        the read that follows sees every row queued before it.
        """
        written = 0
        if (self._closed or self._closing) and not allow_closed:
            # A public flush cannot wait behind close and then requeue its
            # batch into a closed store. Refuse it; the terminal drain owns
            # the queue from this point on.
            return 0
        with self._flush_lock:
            if (self._closed or self._closing) and not allow_closed:
                return 0
            with self._pending_lock:
                queued, self._pending = self._pending, []
            live = self.open_spans.take()
            if not queued and live is None:
                return 0
            rows = [r for r in (self._materialize(q) for q in queued) if r is not None]
            if not rows and live is None:
                return 0
            try:
                c = self._conn(allow_closed=allow_closed)
                kinds = set()
                for kind, ts, data, names, values in rows:
                    cols = ["kind", "ts", "data"] + list(names)
                    c.execute(
                        f"INSERT INTO events({', '.join(cols)}) VALUES({', '.join('?' * len(cols))})",
                        [kind, ts, data] + list(values),
                    )
                    kinds.add(kind)
                    written += 1
                if live is not None:
                    self._write_open(c, live)
                before, self._writes = self._writes, self._writes + written
                # Trim every 64 writes (and once per open, see _init_db): per
                # kind, so a chatty logger cannot evict every span (#100), and
                # by age (#184).
                if before // 64 != self._writes // 64:
                    self._trim(c, kinds)
                c.commit()
                self.last_write_error = None
            except Exception as e:
                # The batch is NOT lost: put it back at the front, bounded, so
                # a lock held by another process or a transient disk error
                # costs a delay rather than a turn (#291). SQLite rolled the
                # partial transaction back when the statement failed.
                try:
                    c.rollback()
                except Exception:  # pragma: no cover
                    pass
                written = 0
                if live is not None:
                    self.open_spans.put_back(live)
                self.last_write_error = f"{type(e).__name__}: {e}"
                with self._pending_lock:
                    self._pending = (rows + self._pending)[-MAX_PENDING_ROWS:]
                    held = len(self._pending)
                self._log_error(
                    f"local store: commit to {self.db_path} failed ({self.last_write_error}); "
                    f"{held} rows held for the next attempt"
                )
                self._wake.set()
        return written

    def _write_open(self, c: sqlite3.Connection, live: _open_spans.Batch) -> None:
        """The running spans' part of a commit, which can never cost it a finished row."""
        c.execute("SAVEPOINT open_spans")
        try:
            self.open_spans.write(c, live)
        except Exception as e:
            c.execute("ROLLBACK TO open_spans")
            self._log_error(f"local store: running spans not written ({type(e).__name__}: {e})")
        finally:
            c.execute("RELEASE open_spans")

    def span_started(self, span_id: str, build: Callable[[], Optional[Dict[str, Any]]]) -> None:
        """Note a span that just started; ``build`` describes it on the writer thread."""
        if self.read_only or self._closed:
            return
        self.open_spans.started(span_id, build)
        self._ensure_writer()

    def span_ended(self, span_id: str) -> None:
        """The span is no longer running. Call it after its finished row is queued,
        so a commit between the two shows it twice rather than not at all."""
        self.open_spans.ended(span_id)

    def add_span(self, span: Dict[str, Any]) -> None:
        if self.read_only:
            return
        self._queue(self._span_row(span))

    def add_metric(self, name: str, value: float, attributes: Dict[str, Any], ts_ns: int) -> None:
        self._insert(
            "metric",
            {
                "name": name,
                "value": value,
                "attributes": dict(attributes or {}),
                "time_unix_nano": ts_ns,
            },
            ts=ts_ns or None,
            name=name,
            value=optional_number(value),
        )

    def add_log(self, record: Dict[str, Any]) -> None:
        self._insert(
            "log",
            record,
            ts=int(record.get("time_unix_nano") or 0) or None,
            trace_id=record.get("trace_id"),
            span_id=record.get("span_id"),
            session_id=record.get("session_id"),
            name=record.get("event_name") or record.get("logger"),
            level=python_level(record.get("level")),
            logger=record.get("logger"),
        )

    # ── readers ───────────────────────────────────────────────────────────
    def _read(self, default: T, fn: Callable[[sqlite3.Connection], T]) -> T:
        """Flush, then run ``fn`` on this thread's connection; ``default`` on failure.

        The one guard every reader goes through (#518): a corrupt or locked
        file answers "no telemetry" to the caller and says why in the debug
        log (rate-limited by :meth:`_log_error`), instead of ten silent copies.
        """
        self.flush()
        try:
            return fn(self._conn())
        except Exception as e:
            self._log_error(
                f"local store: read from {self.db_path} failed ({type(e).__name__}: {e})"
            )
            return default

    # ── cursor readers (dashboard API, unchanged since v1) ────────────────
    @staticmethod
    def _rows_to_dicts(rows: Iterable) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        for seq, data in rows:
            try:
                d = json.loads(data)
            except Exception:
                continue
            d["seq"] = seq
            out.append(d)
        return out

    def _query(self, kind: str, since: int, limit: int) -> List[Dict[str, Any]]:
        rows = self._read(
            [],
            lambda c: c.execute(
                "SELECT seq, data FROM events WHERE kind=? AND seq>? ORDER BY seq DESC LIMIT ?",
                (kind, int(since or 0), int(limit) if limit else 1000000),
            ).fetchall(),
        )
        return self._rows_to_dicts(reversed(rows))  # back to ascending seq

    def spans(self, since: int = 0, limit: int = 0) -> List[Dict[str, Any]]:
        return self._query("span", since, limit)

    def metrics(self, since: int = 0, limit: int = 0) -> List[Dict[str, Any]]:
        return self._query("metric", since, limit)

    def logs(self, since: int = 0, limit: int = 0) -> List[Dict[str, Any]]:
        return self._query("log", since, limit)

    def cursor(self) -> int:
        return self._read(
            0, lambda c: int(c.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()[0])
        )

    def stats(self) -> Dict[str, Any]:
        """Row counts per kind and the cursor; ``open_error`` / ``write_error``
        when the file could not be opened or the last commit failed."""
        counts = self._read(
            {},
            lambda c: dict(c.execute("SELECT kind, COUNT(*) FROM events GROUP BY kind").fetchall()),
        )
        out: Dict[str, Any] = {
            "spans": int(counts.get("span", 0)),
            "metrics": int(counts.get("metric", 0)),
            "logs": int(counts.get("log", 0)),
            "cursor": self.cursor(),
        }
        if self.open_error:
            out["open_error"] = self.open_error
        if self.last_write_error:
            out["write_error"] = self.last_write_error
        if self.dropped_after_close:
            out["dropped_after_close"] = self.dropped_after_close
        with self._pending_lock:
            if self._pending:
                out["pending"] = len(self._pending)
        return out

    def clear(self) -> None:
        with self._pending_lock:
            self._pending.clear()
        try:
            c = self._conn()
            c.execute("DELETE FROM events")
            c.execute("DELETE FROM open_spans")
            c.execute("DELETE FROM sqlite_sequence WHERE name='events'")
            c.commit()
        except Exception:  # pragma: no cover
            pass

    # ── query API (server-side filtering, #184) ───────────────────────────
    def _span_where(
        self,
        start_ns: Optional[int],
        end_ns: Optional[int],
        session: Optional[str],
        status: Optional[str],
        name: Optional[str],
        kind: Optional[str],
        text: Optional[str],
        trace_id: Optional[str] = None,
        min_duration_ms: Optional[float] = None,
        model: Optional[str] = None,
        tool: Optional[str] = None,
    ):
        where = ["kind='span'"]
        args: List[Any] = []
        if min_duration_ms:
            where.append("duration_ms >= ?")
            args.append(float(min_duration_ms))
        if model:
            # A substring of the model *attribute* only, never of the whole
            # blob: a model name quoted in a prompt is not a match (#291).
            parts = [f"{_json_attr(k)} LIKE ? ESCAPE '\\'" for k in _MODEL_KEYS]
            where.append("(" + " OR ".join(parts) + ")")
            args.extend([f"%{_like(model)}%"] * len(_MODEL_KEYS))
        if tool:
            where.append("name = ?")
            args.append(tool if tool.startswith(SN.EXECUTE_TOOL + " ") else SN.execute_tool(tool))
        if start_ns:
            where.append("start_ns >= ?")
            args.append(int(start_ns))
        if end_ns:
            where.append("start_ns <= ?")
            args.append(int(end_ns))
        if session:
            where.append("session_id = ?")
            args.append(session)
        if status == "error":
            where.append("status = 'ERROR'")
        elif status == "ok":
            # A trace is ok when NONE of its spans failed, not when one span
            # happened to succeed (#291).
            where.append(
                "trace_id NOT IN (SELECT trace_id FROM events WHERE kind='span' "
                "AND status = 'ERROR' AND trace_id IS NOT NULL)"
            )
        if name:
            where.append("name LIKE ? ESCAPE '\\'")
            args.append(f"%{_like(name)}%")
        if kind:
            where.append(self._kind_sql(kind, args))
        if text:
            where.append("data LIKE ? ESCAPE '\\'")
            args.append(f"%{_like(text)}%")
        if trace_id:
            where.append("trace_id = ?")
            args.append(trace_id)
        return " AND ".join(where), args

    @staticmethod
    def _kind_sql(kind: str, args: List[Any]) -> str:
        """SQL for one span kind, mirroring :func:`semconv.span_kind` (prefix or
        ``hermes.span_kind`` attribute); ``other`` is none of the known kinds."""
        # COALESCE: a missing attribute is NULL, and NOT (NULL OR …) would be
        # NULL rather than true, hiding every row from ``kind=other``.
        attr = "COALESCE(" + _json_attr(_sc.KIND_OVERRIDE_ATTR) + ", '')"
        oi_attr = "COALESCE(" + _json_attr(_sc.OPENINFERENCE_KIND_ATTR) + ", '')"

        def one(k: str) -> str:
            clauses = []
            for prefix in _KIND_PREFIXES[k]:
                clauses.append("name LIKE ? ESCAPE '\\'")
                args.append(f"{_like(prefix)}%")
            if k in _sc.KIND_OVERRIDES:
                clauses.append(f"{attr} = ?")
                args.append(k)
            for oi, fallback in _sc.OPENINFERENCE_KIND_FALLBACK.items():
                if fallback == k:
                    # Upper-cased as span_kind compares it (#743).
                    clauses.append(f"UPPER({oi_attr}) = ?")
                    args.append(oi)
            return "(" + " OR ".join(clauses) + ")"

        if kind == "other":
            return "NOT (" + " OR ".join(one(k) for k in _KIND_PREFIXES) + ")"
        if kind not in _KIND_PREFIXES:
            args.append(f"{_like(kind)}.%")
            return "name LIKE ? ESCAPE '\\'"
        return one(kind)

    def spans_for_traces(self, trace_ids: Sequence[str]) -> Dict[str, List[Dict[str, Any]]]:
        """All stored spans of the given traces, grouped by trace id."""
        out: Dict[str, List[Dict[str, Any]]] = {t: [] for t in trace_ids}
        if not trace_ids:
            return out

        def fill(c: sqlite3.Connection) -> Dict[str, List[Dict[str, Any]]]:
            for chunk_start in range(0, len(trace_ids), 500):
                chunk = list(trace_ids[chunk_start : chunk_start + 500])
                marks = ", ".join("?" * len(chunk))
                rows = c.execute(
                    f"SELECT seq, data FROM events WHERE kind='span' AND trace_id IN ({marks}) "
                    "ORDER BY seq ASC",
                    chunk,
                ).fetchall()
                for d in self._rows_to_dicts(rows):
                    out.setdefault(d.get("trace_id"), []).append(d)
            return out

        return self._read(out, fill)

    def query_traces(
        self,
        start_ns: Optional[int] = None,
        end_ns: Optional[int] = None,
        session: Optional[str] = None,
        status: Optional[str] = None,
        name: Optional[str] = None,
        kind: Optional[str] = None,
        text: Optional[str] = None,
        trace_id: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
        min_duration_ms: Optional[float] = None,
        model: Optional[str] = None,
        tool: Optional[str] = None,
        before_ns: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Trace-list rows, newest start first, whose spans match every filter.

        Paging is by keyset: ``before_ns`` keeps only traces whose start is
        strictly older than it, and ``next_before_ns`` in the result is the
        start of the oldest row returned (``None`` when empty), so a turn
        landing between two pages never shifts the older page. ``offset``
        still works for callers that use it. ``total`` counts every matching
        trace regardless of the cursor; ``has_more`` says whether rows exist
        past this page.
        """
        where, args = self._span_where(
            start_ns,
            end_ns,
            session,
            status,
            name,
            kind,
            text,
            trace_id,
            min_duration_ms,
            model,
            tool,
        )
        # The cursor and the order use the same key (the earliest matching
        # span's start), so pages are gap-free and duplicate-free.
        grouped = (
            f"SELECT trace_id, MIN(COALESCE(start_ns, ts)) AS first FROM events "
            f"WHERE {where} AND trace_id IS NOT NULL GROUP BY trace_id"
        )
        having = " HAVING first < ?" if before_ns else ""
        cursor_args = [int(before_ns)] if before_ns else []

        def page(c: sqlite3.Connection) -> Tuple[int, int, List[tuple]]:
            total = int(
                c.execute(
                    f"SELECT COUNT(DISTINCT trace_id) FROM events WHERE {where}", args
                ).fetchone()[0]
            )
            remaining = total
            if before_ns:
                remaining = int(
                    c.execute(
                        f"SELECT COUNT(*) FROM ({grouped}{having})", args + cursor_args
                    ).fetchone()[0]
                )
            rows = c.execute(
                f"{grouped}{having} ORDER BY first DESC LIMIT ? OFFSET ?",
                args + cursor_args + [int(limit), int(offset)],
            ).fetchall()
            return total, remaining, rows

        # On a read failure the default yields the empty envelope below.
        total, remaining, rows = self._read((0, 0, []), page)
        ids = [r[0] for r in rows]
        by_trace = self.spans_for_traces(ids)
        traces = [summarize_trace(by_trace[t]) for t in ids if by_trace.get(t)]
        return {
            "traces": traces,
            "total": total,
            "has_more": int(offset) + len(ids) < remaining,
            "next_before_ns": int(rows[-1][1]) if rows else None,
        }

    def trace_ids_with_prefix(self, prefix: str, limit: int = 20) -> List[Dict[str, Any]]:
        """Stored traces whose id starts with ``prefix``, newest first.

        One row per trace: its id, the name of its root span (or of its first
        stored span) and its start. For resolving a shortened id (#721).
        """
        like = _like(prefix) + "%"

        def find(c: sqlite3.Connection) -> List[Dict[str, Any]]:
            rows = c.execute(
                "SELECT trace_id, MIN(COALESCE(start_ns, ts)) AS started, "
                "COALESCE(MAX(CASE WHEN parent_span_id IS NULL THEN name END), MIN(name)) "
                "FROM events WHERE kind='span' AND trace_id LIKE ? ESCAPE '\\' "
                "GROUP BY trace_id ORDER BY started DESC LIMIT ?",
                (like, int(limit)),
            ).fetchall()
            return [{"traceId": r[0], "startNs": r[1], "root": r[2]} for r in rows]

        return self._read([], find)

    def trace(self, trace_id: str) -> Dict[str, Any]:
        spans = self.spans_for_traces([trace_id]).get(trace_id) or []
        if not spans:
            return {"trace": None, "spans": []}
        return {"trace": summarize_trace(spans), "spans": spans}

    def running(self, trace_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """The spans running now in every process that writes this file (``open: true``)."""
        return self._read([], lambda c: _open_spans.read(c, trace_id))

    def trace_since(self, trace_id: str, since: int = 0, limit: int = 600) -> List[Dict[str, Any]]:
        """The trace's spans that finished after cursor ``since``: the newest ``limit``, oldest first."""
        rows = self._read(
            [],
            lambda c: c.execute(
                "SELECT seq, data FROM events WHERE kind='span' AND trace_id=? AND seq>? "
                "ORDER BY seq DESC LIMIT ?",
                (trace_id, int(since), int(limit)),
            ).fetchall(),
        )
        return self._rows_to_dicts(reversed(rows))

    def sessions(
        self,
        start_ns: Optional[int] = None,
        end_ns: Optional[int] = None,
        limit: int = 50,
    ) -> Dict[str, Any]:
        """One row per session id: turns, span/error counts, totals, first/last.

        Every trace in the window that carries a session id is grouped (the
        store is bounded by its row cap, so this is at most ``max_rows``
        spans); ``has_more`` says whether more sessions than ``limit`` exist.
        """
        where, args = self._span_where(start_ns, end_ns, None, None, None, None, None)
        ids = [
            r[0]
            for r in self._read(
                [],
                lambda c: c.execute(
                    f"SELECT trace_id FROM events WHERE {where} AND session_id IS NOT NULL "
                    "AND trace_id IS NOT NULL GROUP BY trace_id "
                    "ORDER BY MAX(COALESCE(end_ns, start_ns, ts)) DESC",
                    args,
                ).fetchall(),
            )
        ]
        by_trace = self.spans_for_traces(ids)
        sessions: Dict[str, Dict[str, Any]] = {}
        for t in ids:
            spans = by_trace.get(t)
            if not spans:
                continue
            s = summarize_trace(spans)
            sid = s.get("session")
            if not sid:
                continue
            row = sessions.setdefault(
                sid,
                {
                    "session": sid,
                    "turns": 0,
                    "spans": 0,
                    "errors": 0,
                    "tokens": 0.0,
                    "cost": 0.0,
                    "toolCalls": 0,
                    "subagentTokens": 0.0,
                    "startNs": s["startNs"],
                    "endNs": s["endNs"],
                    "platform": s.get("platform"),
                    "model": s.get("model"),
                    "traceIds": [],
                },
            )
            # With ``trace_scope: session`` one trace holds every turn.
            row["turns"] += len(top_level_turns(spans)) or 1
            row["spans"] += s["spanCount"]
            row["errors"] += sum(1 for sp in spans if sp.get("status") == "ERROR")
            row["tokens"] += s["tokens"] or 0
            row["cost"] += s["cost"] or 0
            row["subagentTokens"] += (s.get("subagents") or {}).get("tokens") or 0
            row["toolCalls"] += sum(
                1 for sp in spans if str(sp.get("name", "")).startswith(SN.EXECUTE_TOOL + " ")
            )
            row["startNs"] = min(row["startNs"], s["startNs"])
            row["endNs"] = max(row["endNs"], s["endNs"])
            row["traceIds"].append(t)
        ordered = sorted(sessions.values(), key=lambda r: r["endNs"], reverse=True)
        rows = ordered[: int(limit)]
        for r in rows:
            r["tokens"] = r["tokens"] or None
            r["cost"] = r["cost"] or None
            r["subagentTokens"] = r["subagentTokens"] or None
        return {"sessions": rows, "has_more": len(ordered) > len(rows)}

    def metric_names(self) -> List[Dict[str, Any]]:
        rows = self._read(
            [],
            lambda c: c.execute(
                "SELECT name, COUNT(*), MAX(ts) FROM events WHERE kind='metric' GROUP BY name ORDER BY name"
            ).fetchall(),
        )
        return [{"name": n, "count": int(c), "lastTs": int(t or 0)} for n, c, t in rows]

    def metric_buckets(
        self,
        name: str,
        start_ns: int,
        end_ns: int,
        bucket_s: int,
        group_by: Optional[str] = None,
        agg: str = "sum",
    ) -> Dict[str, Any]:
        """Aggregate one instrument into fixed time buckets, optionally per attribute value.

        ``points`` counts every stored row of the instrument in the window,
        valueless rows included (:func:`bucketize`).
        """
        bucket_ns = max(1, int(bucket_s)) * 1_000_000_000
        lo = int(start_ns) - int(start_ns) % bucket_ns
        rows = self._read(
            [],
            lambda c: c.execute(
                "SELECT ts, value, data FROM events WHERE kind='metric' AND name=? AND ts>=? AND ts<=?",
                (name, lo, int(end_ns)),
            ).fetchall(),
        )

        def label_of(data: str) -> str:
            if not group_by:
                return "_"
            try:
                return str(json.loads(data).get("attributes", {}).get(group_by, "—"))
            except Exception:
                return "—"

        points = [(ts, value, label_of(data)) for ts, value, data in rows]
        return {"name": name, **bucketize(points, lo, end_ns, bucket_s, agg)}

    def query_logs(
        self,
        trace_id: Optional[str] = None,
        session: Optional[str] = None,
        level_min: Optional[int] = None,
        logger: Optional[str] = None,
        text: Optional[str] = None,
        start_ns: Optional[int] = None,
        end_ns: Optional[int] = None,
        limit: int = 300,
        before_ns: Optional[int] = None,
        span_id: Optional[str] = None,
        event_name: Optional[str] = None,
        events_only: bool = False,
    ) -> List[Dict[str, Any]]:
        where = ["kind='log'"]
        args: List[Any] = []
        if trace_id:
            where.append("trace_id = ?")
            args.append(trace_id)
        if span_id:
            where.append("span_id = ?")
            args.append(span_id)
        if event_name:
            where.append("json_extract(data, '$.event_name') = ?")
            args.append(event_name)
        elif events_only:
            where.append("json_extract(data, '$.event_name') IS NOT NULL")
        if session:
            where.append("session_id = ?")
            args.append(session)
        if level_min:
            where.append("level >= ?")
            args.append(int(level_min))
        if logger:
            where.append("logger = ?")
            args.append(logger)
        if text:
            where.append("data LIKE ? ESCAPE '\\'")
            args.append(f"%{_like(text)}%")
        if start_ns:
            where.append("ts >= ?")
            args.append(int(start_ns))
        if end_ns:
            where.append("ts <= ?")
            args.append(int(end_ns))
        if before_ns:
            # Keyset paging: the page after the one that ended at ``before_ns``.
            where.append("ts < ?")
            args.append(int(before_ns))
        rows = self._read(
            [],
            lambda c: c.execute(
                f"SELECT seq, data FROM events WHERE {' AND '.join(where)} ORDER BY seq DESC LIMIT ?",
                args + [int(limit)],
            ).fetchall(),
        )
        return self._rows_to_dicts(rows)  # newest first

    def loggers(self) -> List[Dict[str, Any]]:
        rows = self._read(
            [],
            lambda c: c.execute(
                "SELECT logger, COUNT(*) FROM events WHERE kind='log' AND logger IS NOT NULL "
                "GROUP BY logger ORDER BY COUNT(*) DESC"
            ).fetchall(),
        )
        return [{"logger": n, "count": int(c)} for n, c in rows]
