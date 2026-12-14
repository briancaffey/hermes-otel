"""Read and write as separate things (2.0): the ``mode`` of each destination.

A destination is the local store or one ``backends:`` entry. Its mode says
what the plugin does with it, per signal:

* ``read_write`` (default): the plugin exports the signal there, and the UI,
  the query CLI and the MCP query config may read it back;
* ``write_only``: export only; the readers do not list it;
* ``read_only``: nothing is exported to it; the readers may read it (another
  exporter, such as NeMo Relay, writes the data);
* ``off`` (per signal only): neither.

The top-level ``mode`` is the default for every destination; an entry's own
``mode`` overrides it, and an entry's ``traces`` / ``metrics`` / ``logs`` (or
its ``signals:`` mapping) override that per signal. Pure: no OTel import, so
the exporter, the dashboard process and the CLI share one rule.
"""

from __future__ import annotations

from typing import Any, Dict, Mapping, Optional, Tuple

READ_WRITE = "read_write"
WRITE_ONLY = "write_only"
READ_ONLY = "read_only"
OFF = "off"

#: Modes a destination (top level, an entry, the local store) may take.
MODES: Tuple[str, ...] = (READ_WRITE, WRITE_ONLY, READ_ONLY)
#: Modes one signal of an entry may take.
SIGNAL_MODES: Tuple[str, ...] = MODES + (OFF,)
SIGNALS: Tuple[str, ...] = ("traces", "metrics", "logs")

_ALIASES = {"rw": READ_WRITE, "readwrite": READ_WRITE, "ro": READ_ONLY, "wo": WRITE_ONLY}


def parse_mode(value: Any, *, allow_off: bool = False) -> Optional[str]:
    """``value`` as a mode, or ``None`` when it is not one (bools are not modes)."""
    if value is None or isinstance(value, bool) or not isinstance(value, str):
        return None
    text = value.strip().lower().replace("-", "_")
    text = _ALIASES.get(text, text)
    allowed = SIGNAL_MODES if allow_off else MODES
    return text if text in allowed else None


def writes(mode: Optional[str]) -> bool:
    """Whether ``mode`` exports."""
    return mode in (READ_WRITE, WRITE_ONLY)


def reads(mode: Optional[str]) -> bool:
    """Whether ``mode`` lets the readers read."""
    return mode in (READ_WRITE, READ_ONLY)


def without_write(mode: str) -> str:
    """``mode`` with exporting switched off (a signal set to ``false``)."""
    return {READ_WRITE: READ_ONLY, WRITE_ONLY: OFF}.get(mode, mode)


def signal_mode(base: str, override: Any) -> str:
    """One signal's mode: ``base`` (the entry's mode) adjusted by the entry's
    per-signal value. ``None``, ``true`` or a mapping (``logs: {level: …}``)
    keep ``base``; ``false`` stops the export and keeps reading as it was
    (the 1.x meaning of ``traces: false``: a query-only entry); a mode string
    replaces ``base``."""
    if override is None or override is True or isinstance(override, Mapping):
        return base
    if override is False:
        return without_write(base)
    parsed = parse_mode(override, allow_off=True)
    return parsed if parsed is not None else base


def forces_write(override: Any) -> bool:
    """Whether the entry asked for the signal explicitly (``true`` or a writing
    mode), which exports it even where the type's preset leaves it off."""
    if override is True or isinstance(override, Mapping):
        return True
    return writes(parse_mode(override, allow_off=True))


def entry_modes(
    entry_mode: Any,
    overrides: Mapping[str, Any],
    default_mode: Optional[str],
    support: Optional[Mapping[str, bool]] = None,
) -> Dict[str, str]:
    """Per signal, the mode of one entry.

    ``overrides`` maps a signal to what the entry says about it (``None`` when
    nothing). ``support`` is the type's preset (``signal_support``): an
    inherited writing mode on a signal the type does not take by default
    becomes its read half, unless the entry asked for the signal itself.
    """
    base = parse_mode(entry_mode) or parse_mode(default_mode) or READ_WRITE
    out: Dict[str, str] = {}
    for signal in SIGNALS:
        override = overrides.get(signal)
        mode = signal_mode(base, override)
        if (
            support is not None
            and not support.get(signal, True)
            and writes(mode)
            and not forces_write(override)
        ):
            mode = without_write(mode)
        out[signal] = mode
    return out


def describe(modes: Mapping[str, str]) -> Dict[str, Any]:
    """``{"written": [...], "readable": [...]}`` for a per-signal mode map."""
    return {
        "written": [s for s in SIGNALS if writes(modes.get(s))],
        "readable": [s for s in SIGNALS if reads(modes.get(s))],
    }


def overall(modes: Mapping[str, str], relevant: Optional[Any] = None) -> str:
    """One word for an entry whose signals may differ: the shared mode, else
    ``mixed``. ``relevant`` limits it to some signals (the ones the type takes
    or the entry names), so a Phoenix entry is ``read_write``, not ``mixed``
    because its type takes no metrics."""
    picked = {s: m for s, m in modes.items() if relevant is None or s in relevant}
    distinct = {m for m in picked.values() if m != OFF}
    if not distinct:
        return OFF
    return distinct.pop() if len(distinct) == 1 else "mixed"
