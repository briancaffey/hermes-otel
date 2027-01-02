"""The spans that have started and not ended yet, beside the local store's rows.

A span reaches the ``events`` table when it ends, so the store alone can say
what an agent did and never what it is doing: a tool that has been running for
a minute is invisible until it returns. This keeps one row per running span in
a second table, ``open_spans``, written by the store's own writer thread in the
transaction that commits finished rows, and removed when the span ends. A span
that starts and ends between two commits is never written at all.

Rows carry a heartbeat. A process that dies leaves its rows behind, and a
reader ignores any row whose owner has not been heard from for
``STALE_AFTER_S``, so a crashed turn is never shown as still running.

Nothing here is exported: a backend still receives each span once, when it ends.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
import uuid
from typing import Any, Callable, Dict, List, NamedTuple, Optional, Set

HEARTBEAT_S = 5.0
STALE_AFTER_S = 20.0
#: Rows of an owner silent for this long are deleted by whoever writes next.
_FORGET_AFTER_S = 600.0

_SCHEMA = (
    "CREATE TABLE IF NOT EXISTS open_spans ("
    "  span_id TEXT PRIMARY KEY,"
    "  trace_id TEXT, start_ns INTEGER,"
    "  owner TEXT NOT NULL, seen_ns INTEGER NOT NULL,"
    "  data TEXT NOT NULL)"
)

Build = Callable[[], Optional[Dict[str, Any]]]


class Batch(NamedTuple):
    """What one commit has to change in the table."""

    snapshots: Dict[str, Build]
    closed: Set[str]
    beat: bool


class OpenSpans:
    """The running spans of one process: queued by the hooks, written by the store."""

    def __init__(self) -> None:
        self.owner = f"{os.getpid()}-{uuid.uuid4().hex[:8]}"
        self._lock = threading.Lock()
        self._open: Dict[str, Build] = {}
        # Spans to (re)write at the next commit. A span is written twice: once
        # at the commit after it starts and once at the one after that, because
        # a hook may set attributes right after opening it (a turn's prompt).
        self._due: Dict[str, int] = {}
        self._closed: Set[str] = set()
        self._written: Dict[str, str] = {}
        self._beat_at = 0.0

    # ── the agent's thread ────────────────────────────────────────────────
    def started(self, span_id: str, build: Build) -> None:
        with self._lock:
            self._open[span_id] = build
            self._due[span_id] = 2

    def ended(self, span_id: str) -> None:
        with self._lock:
            self._open.pop(span_id, None)
            self._due.pop(span_id, None)
            if span_id in self._written:
                self._closed.add(span_id)

    # ── the store's writer ────────────────────────────────────────────────
    def take(self) -> Optional[Batch]:
        """What is due now, or None when the table needs no change."""
        now = time.monotonic()
        with self._lock:
            snapshots = {sid: self._open[sid] for sid in self._due if sid in self._open}
            self._due = {sid: n - 1 for sid, n in self._due.items() if n > 1}
            closed, self._closed = self._closed, set()
            beat = bool(self._open) and now - self._beat_at >= HEARTBEAT_S
            if beat:
                self._beat_at = now
        return Batch(snapshots, closed, beat) if (snapshots or closed or beat) else None

    def put_back(self, batch: Batch) -> None:
        """The commit failed: try the same changes again with the next one."""
        with self._lock:
            for sid in batch.snapshots:
                if sid in self._open:
                    self._due[sid] = 2
                    self._written.pop(sid, None)
            # A snapshot that was rolled back may still have an older row.
            self._closed |= batch.closed
            self._beat_at = 0.0

    def write(self, c: sqlite3.Connection, batch: Batch) -> None:
        now = time.time_ns()
        for sid, build in batch.snapshots.items():
            try:
                span = build()
                data = json.dumps(span, default=str) if span is not None else None
            except Exception:  # an attribute changed under us: the next pass has it
                continue
            if span is None or data is None or self._written.get(sid) == data:
                continue
            with self._lock:
                if sid not in self._open:
                    continue  # ended while this batch was being built
                self._written[sid] = data
            c.execute(
                "INSERT OR REPLACE INTO open_spans(span_id, trace_id, start_ns, owner, seen_ns, data) "
                "VALUES(?, ?, ?, ?, ?, ?)",
                (
                    sid,
                    span.get("trace_id"),
                    span.get("start_time_unix_nano"),
                    self.owner,
                    now,
                    data,
                ),
            )
        for sid in batch.closed:
            c.execute("DELETE FROM open_spans WHERE span_id = ?", (sid,))
        with self._lock:
            for sid in batch.closed:
                self._written.pop(sid, None)
        if batch.beat:
            # Only the spans still running get the heartbeat: a row a failed
            # commit left behind is dropped here instead of living on with it.
            with self._lock:
                running = set(self._open)
            mine = c.execute("SELECT span_id FROM open_spans WHERE owner = ?", (self.owner,))
            gone = [(sid,) for (sid,) in mine.fetchall() if sid not in running]
            c.executemany("DELETE FROM open_spans WHERE span_id = ?", gone)
            c.execute("UPDATE open_spans SET seen_ns = ? WHERE owner = ?", (now, self.owner))
            c.execute(
                "DELETE FROM open_spans WHERE seen_ns < ?", (now - int(_FORGET_AFTER_S * 1e9),)
            )

    def has_rows(self) -> bool:
        """Whether this process has a row in the table that it has not deleted."""
        with self._lock:
            return bool(self._written)

    def forget(self, c: sqlite3.Connection) -> None:
        """The store is closing: this process has no running spans any more."""
        c.execute("DELETE FROM open_spans WHERE owner = ?", (self.owner,))


def create_table(c: sqlite3.Connection) -> None:
    c.execute(_SCHEMA)


def read(c: sqlite3.Connection, trace_id: Optional[str] = None) -> List[Dict[str, Any]]:
    """The running spans of every live process, oldest first; one trace's when given.

    Empty for a file an older plugin wrote, which has no such table.
    """
    fresh = time.time_ns() - int(STALE_AFTER_S * 1e9)
    where, args = "seen_ns >= ?", [fresh]  # type: str, List[Any]
    if trace_id:
        where, args = where + " AND trace_id = ?", args + [trace_id]
    try:
        rows = c.execute(
            f"SELECT data FROM open_spans WHERE {where} ORDER BY start_ns ASC", args
        ).fetchall()
    except sqlite3.OperationalError as e:
        if "no such table" in str(e):
            return []
        raise
    out = []
    for (data,) in rows:
        try:
            out.append({**json.loads(data), "open": True})
        except ValueError:  # pragma: no cover: we wrote it
            continue
    return out
