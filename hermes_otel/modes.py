"""Read and write as separate things (2.0): the ``mode`` of each destination.

A destination is the local store or one ``backends:`` entry. Its mode says
what the plugin does with it, per signal:

* ``read_write`` (default): the plugin exports the signal there, and the UI,
  the query CLI and the MCP query config may read it back;
* ``write_only``: export only; the readers do not list it;
* ``read_only``: nothing is exported to it; the readers may read it (another
  exporter, such as NeMo Relay, writes the data);
* ``off``: neither.

A bare boolean reads the way it looks: ``false`` (and YAML's bare ``off``) is
``off``; ``true`` (bare ``on``) keeps the mode it would inherit.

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

#: Modes a destination (top level, an entry, the local store) or one signal may take.
MODES: Tuple[str, ...] = (READ_WRITE, WRITE_ONLY, READ_ONLY, OFF)
SIGNALS: Tuple[str, ...] = ("traces", "metrics", "logs")

_ALIASES = {
    "rw": READ_WRITE,
    "readwrite": READ_WRITE,
    "ro": READ_ONLY,
    "wo": WRITE_ONLY,
    "false": OFF,
    "no": OFF,
}
_INHERIT_TEXT = ("true", "on", "yes", "inherit")


def parse_mode(value: Any) -> Optional[str]:
    """``value`` as a mode, or ``None`` when it is not one. ``false`` (YAML's
    bare ``off``) is ``off``; ``true`` is not a mode (see :func:`inherits`)."""
    if value is False:
        return OFF
    if not isinstance(value, str):
        return None
    text = value.strip().lower().replace("-", "_")
    text = _ALIASES.get(text, text)
    return text if text in MODES else None


def inherits(value: Any) -> bool:
    """Whether ``value`` says "keep the inherited mode": ``true`` (YAML's bare
    ``on``), or the text ``true`` / ``on`` / ``yes`` / ``inherit``."""
    if value is True:
        return True
    return isinstance(value, str) and value.strip().lower() in _INHERIT_TEXT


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
    keep ``base``; ``false`` is ``off`` (neither exported nor read); a mode
    string replaces ``base``."""
    if override is None or inherits(override) or isinstance(override, Mapping):
        return base
    parsed = parse_mode(override)
    return parsed if parsed is not None else base


def forces_write(override: Any) -> bool:
    """Whether the entry asked for the signal explicitly (``true`` or a writing
    mode), which exports it even where the type's preset leaves it off."""
    if inherits(override) or isinstance(override, Mapping):
        return True
    return writes(parse_mode(override))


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
