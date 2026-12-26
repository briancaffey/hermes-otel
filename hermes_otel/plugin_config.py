"""Declarative configuration for hermes-otel.

Loader precedence per field: env var > config.yaml > default.

The config file itself is resolved by :func:`resolve_config_path`:
``HERMES_OTEL_CONFIG`` > ``$HERMES_HOME/hermes_otel.yaml`` >
``$HERMES_HOME/plugins/hermes_otel/config.yaml``. Prefer one of the first
two: the plugin directory is replaced wholesale on reinstall, so a config
kept there does not survive an upgrade.

Two ways to pick backends:
  * **Multi-backend** (preferred): set ``backends:`` in config.yaml. Every entry
    fans out via its own ``BatchSpanProcessor`` so traces land in all
    configured collectors in parallel without blocking the agent thread.
  * **Single-backend (legacy)**: set one backend's ``OTEL_*`` variables (an
    ``OTEL_*_ENDPOINT``, or a vendor's ``OTEL_*`` key such as
    ``OTEL_LANGSMITH_API_KEY``). When ``backends:`` is empty, env-var detection
    is used and at most one backend is selected, the first that resolves in
    ``backend_specs.ENV_PRIORITY`` order (LangSmith first).
"""

from __future__ import annotations

import dataclasses
import hashlib
import json
import os
import re
from dataclasses import dataclass, field, fields, replace
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Dict, Optional, Tuple, Union

from .debug_utils import logger
from .instruments import (
    _INSTRUMENTS,
    DISABLE_ALL,
    REMOVED_INSTRUMENTS,
    instrument_name,
    removed_instrument,
)
from .modes import MODES
from .redaction import is_header_secret_name, is_secret_name, is_secret_value

if TYPE_CHECKING:  # the ``backends:`` list has its own loader (backend_config.py)
    from .backend_config import BackendConfig

Scalar = Union[str, int, float, bool]


def hermes_home() -> Path:
    """The Hermes home this plugin instance belongs to.

    Hermes's scope-aware resolver when Hermes is importable (so each profile
    of a multiplexed gateway gets its own home, #70), else ``$HERMES_HOME``
    or ``~/.hermes``. See :mod:`hermes_otel.hermes_home`.
    """
    from .hermes_home import resolve_hermes_home

    return resolve_hermes_home()


# Environment variable holding an explicit config file path.
CONFIG_PATH_ENV = "HERMES_OTEL_CONFIG"

# The two file locations, derived from the home in force *at call time* so
# each profile of a multiplexed gateway reads its own (#405). ``None`` means
# "derive"; a test (or an embedder) may pin either to a path.
#
# Durable: outside the plugin directory, so it survives
# `hermes plugins install --force` (which replaces the plugin directory
# wholesale, see issue #55).
DURABLE_CONFIG_PATH: Optional[Path] = None
# Legacy: inside the plugin directory. Still read, so existing installs keep
# working, but it is wiped by a reinstall.
DEFAULT_CONFIG_PATH: Optional[Path] = None


def durable_config_path() -> Path:
    """``$HERMES_HOME/hermes_otel.yaml`` for the home in force now."""
    return DURABLE_CONFIG_PATH or hermes_home() / "hermes_otel.yaml"


def legacy_config_path() -> Path:
    """``$HERMES_HOME/plugins/hermes_otel/config.yaml`` for the home in force now."""
    return DEFAULT_CONFIG_PATH or hermes_home() / "plugins" / "hermes_otel" / "config.yaml"


# The (durable, legacy) pairs already warned about: the dashboard resolves the
# path on every poll and must not repeat the warning (#519).
_WARNED_SHADOWED: set = set()


def resolve_config_path_with_reason() -> Tuple[Optional[Path], str]:
    """The config file to read and the rule that picked it.

    Order: ``HERMES_OTEL_CONFIG`` (``env``; even if missing, since an explicit
    path that does not exist is worth surfacing), then the durable location
    (``durable``), then the legacy plugin-directory copy (``legacy``);
    ``(None, "none")`` when there is no file. Both files present is warned
    about once per pair.
    """
    override = os.environ.get(CONFIG_PATH_ENV, "").strip()
    if override:
        return Path(override).expanduser(), "env"

    durable, legacy = durable_config_path(), legacy_config_path()
    if durable.exists():
        if legacy.exists() and (str(durable), str(legacy)) not in _WARNED_SHADOWED:
            _WARNED_SHADOWED.add((str(durable), str(legacy)))
            logger.warning(
                f"[hermes-otel] using {durable}; ignoring the copy in the plugin "
                f"directory ({legacy}). Delete the latter to silence this."
            )
        return durable, "durable"
    if legacy.exists():
        return legacy, "legacy"
    return None, "none"


def resolve_config_path() -> Optional[Path]:
    """Return the config file to read, or ``None`` when there is none
    (see :func:`resolve_config_path_with_reason`)."""
    return resolve_config_path_with_reason()[0]


ENV_PREFIX = "HERMES_OTEL_"
_TRUE_STRINGS = {"1", "true", "yes", "on"}
_FALSE_STRINGS = {"0", "false", "no", "off"}


# Logger prefixes the logs pipeline never forwards: the OTel SDK and the HTTP
# client stack (an export that logs itself would feed the next export), plus
# the third-party loggers Hermes itself pins at WARNING (hermes_logging._NOISY_LOGGERS).
DEFAULT_LOG_EXCLUDE_LOGGERS: Tuple[str, ...] = (
    "opentelemetry",
    "urllib3",
    "httpx",
    "httpcore",
    "requests",
    "openai",
    "asyncio",
    "hpack",
    "grpc",
    "websockets",
    "charset_normalizer",
    "markdown_it",
)

LOG_EVENTS_CONTENT_MODES = ("inherit", "full", "preview", "off")
CONTENT_CAPTURE_MODES = ("off", "preview", "full")
GPU_VENDORS = ("auto", "amd", "nvidia", "off")
VALID_TEMPORALITIES = ("cumulative", "delta")
VALID_HISTOGRAMS = ("explicit", "exponential")
VALID_METRIC_NAME_COMPAT = ("off", "claude_code", "both")
# Which convention carries the complete prompt and response on model-call spans (#697).
CONTENT_CONVENTIONS = ("both", "genai", "openinference")
# How much of each offered tool ``gen_ai.tool.definitions`` carries (#732).
TOOL_DEFINITION_MODES = ("names", "full", "off")
TRACE_SCOPES = ("turn", "session")


def _lower(text: str) -> str:
    return text.strip().lower()


def _upper(text: str) -> str:
    return text.strip().upper()


def _mode_text(text: str) -> str:
    """A mode as written (``ro``, ``false`` …) as its name; ``true`` / ``on``
    become ``inherit`` (the field's ``bool_as`` does the same for a bare bool)."""
    from .modes import inherits, parse_mode

    norm = text.strip().lower().replace("-", "_")
    return "inherit" if inherits(norm) else parse_mode(norm) or norm


def _top_mode_text(text: str) -> str:
    """The top-level ``mode``: as :func:`_mode_text`, with nothing above it to
    inherit, so ``true`` is the default ``read_write``."""
    out = _mode_text(text)
    return "read_write" if out == "inherit" else out


def _field(default: Any, doc: str, group: str, **rule: Any) -> Any:
    """One config knob: its default, its one-line reference text, the
    Settings-tab group it belongs to, and how a yaml or env value is coerced.

    ``rule`` keys: ``bounds=(lo, hi)`` for numbers (checked in
    ``__post_init__``; ``hi=None`` is open), and for :func:`_parse_scalar`
    ``choices`` (the accepted values), ``normalize`` (applied to the parsed
    value first), ``aliases`` (spellings mapped onto a choice) and
    ``bool_as=(when_false, when_true)`` (what a YAML 1.1 bare ``off`` / ``on``,
    read as a bool, stands for). The reference tables, the Settings tab and
    the loader all read this metadata, so a knob cannot be undocumented.
    """
    return field(default=default, metadata=dict(doc=doc, group=group, **rule))


# ``common_attributes`` (#480): what every span, log record and metric point
# is stamped with. The plugin's own vocabularies are off limits so a config
# can never shadow (or be shadowed by) a ``hermes.*`` / ``gen_ai.*`` attribute
# or the service identity; the key cap is Prometheus-friendly (a label name
# is the key with its dots replaced), the value rule is OTel's attribute rule.
COMMON_ATTRIBUTE_RESERVED_PREFIXES: Tuple[str, ...] = ("hermes.", "gen_ai.", "service.")
COMMON_ATTRIBUTE_KEY_MAX_LENGTH = 64


def validate_common_attributes(mapping: Any) -> Optional[Dict[str, Scalar]]:
    """The usable ``common_attributes`` entries, each rejected one warned about.

    Keeps a key that is a non-empty string of at most
    ``COMMON_ATTRIBUTE_KEY_MAX_LENGTH`` characters outside the reserved
    prefixes, with a scalar value (``str`` / ``int`` / ``float`` / ``bool``;
    ``None`` is not an attribute). Lists, mappings and reserved keys are
    dropped with a warning naming the key, so one bad entry never costs the
    others. ``None`` when nothing is left (the field's unset spelling).
    """
    if not isinstance(mapping, dict):
        if mapping is not None:
            logger.warning("[hermes-otel] common_attributes must be a mapping; ignoring")
        return None
    kept: Dict[str, Scalar] = {}
    for raw_key, value in mapping.items():
        key = str(raw_key).strip()
        if not key or len(key) > COMMON_ATTRIBUTE_KEY_MAX_LENGTH:
            logger.warning(
                f"[hermes-otel] common_attributes: key {raw_key!r} must be 1 to "
                f"{COMMON_ATTRIBUTE_KEY_MAX_LENGTH} characters; dropped"
            )
            continue
        if key.startswith(COMMON_ATTRIBUTE_RESERVED_PREFIXES):
            logger.warning(
                f"[hermes-otel] common_attributes: key {key!r} is reserved "
                f"({', '.join(COMMON_ATTRIBUTE_RESERVED_PREFIXES)} belong to the plugin); dropped"
            )
            continue
        if value is None or not isinstance(value, (str, int, float, bool)):
            logger.warning(
                f"[hermes-otel] common_attributes: {key!r} must be a string, number or "
                f"bool, not {type(value).__name__}; dropped"
            )
            continue
        kept[key] = value
    return kept or None


# ``disable_spans`` (#479): the span families a config may switch off. The
# names are 1.x's (``tool``, ``api``, ``llm`` ...), kept so a config needs no
# change; ``span_names.family`` maps each 2.0 span name to one (``chat`` is
# ``api``, ``hermes.logical_llm_call`` is ``llm``, ``execute_tool`` is
# ``tool``). ``auxiliary`` is the auxiliary call's spans (titling,
# compression, MoA), which its hook names explicitly so ``api`` leaves them
# alone. The session and turn spans cannot be disabled: a backend's
# ``traces: false`` is the switch for whole traces.
SPAN_FAMILIES: Tuple[str, ...] = (
    "tool",
    "api",
    "llm",
    "approval",
    "skill",
    "subagent",
    "kanban",
    "auxiliary",
    "human_input",
)


def _names(values: Any) -> Tuple[str, ...]:
    """The non-empty entries of a list field as given (a yaml list, a tuple or
    one comma-separated string), stripped."""
    if isinstance(values, str):
        values = values.split(",")
    return tuple(str(v).strip() for v in (values or ()) if v is not None and str(v).strip())


def validate_disable_metrics(values: Any) -> Tuple[str, ...]:
    """The ``disable_metrics`` entries as OTLP names, deduplicated in order;
    each unknown spelling is dropped with a warning that lists the valid ones.

    A spelling is the hook-side key (``model_usage``), the key with dots
    (``model.usage``), the OTLP name (``hermes.model.usage``) or that name
    without ``hermes.``; ``all`` disables every instrument. An instrument
    removed in 2.0 is ignored with a warning that names its replacement.
    """
    kept: Dict[str, None] = {}
    for raw in _names(values):
        name = instrument_name(raw)
        removed = removed_instrument(raw)
        if removed is not None:
            # Kept, so legacy_metric_names never brings back one the user had off.
            logger.warning(
                f"[hermes-otel] disable_metrics: {raw!r} names {removed}, which 2.0 replaced "
                f"with {REMOVED_INSTRUMENTS[removed]}. {removed} stays off; list "
                f"{REMOVED_INSTRUMENTS[removed]} to turn the replacement off as well"
            )
            kept[removed] = None
            continue
        if name is None:
            valid = ", ".join(sorted(s.name for s in _INSTRUMENTS.values()))
            logger.warning(
                f"[hermes-otel] disable_metrics: {raw!r} is not an instrument; ignored. "
                f"Valid: {DISABLE_ALL}, {valid}"
            )
            continue
        kept[name] = None
    return tuple(kept)


def validate_disable_spans(values: Any) -> Tuple[str, ...]:
    """The ``disable_spans`` families, lower-cased and deduplicated in order;
    an unknown family is dropped with a warning that lists the valid ones, and
    ``all`` is refused (the turn root stays; ``traces: false`` on a backend
    switches whole traces off)."""
    kept: Dict[str, None] = {}
    for raw in _names(values):
        family = raw.lower()
        if family == DISABLE_ALL:
            logger.warning(
                "[hermes-otel] disable_spans: 'all' is not allowed (the turn root always "
                "records); set traces: false on the backend instead. Ignored"
            )
            continue
        if family not in SPAN_FAMILIES:
            logger.warning(
                f"[hermes-otel] disable_spans: {raw!r} is not a span family; ignored. "
                f"Valid: {', '.join(SPAN_FAMILIES)}"
            )
            continue
        kept[family] = None
    return tuple(kept)


# ``max_export_batch_size`` may not exceed ``max_queue_size`` (the SDK raises):
# (batch field, queue field).
_BATCH_PAIRS: Tuple[Tuple[str, str], ...] = (
    ("span_batch_max_export_batch_size", "span_batch_max_queue_size"),
    ("log_batch_max_export_batch_size", "log_batch_max_queue_size"),
)


def _validate_numeric_bounds(cfg: Any) -> None:
    """Warn about and reset every numeric field outside its ``bounds`` (#487).

    Out-of-range values (a ``0`` queue size, a negative timeout, a sample rate
    above 1) used to reach the SDK, which raises inside the pipeline init:
    every backend then logged "traces init failed" and the run exported
    nothing. Runs from ``__post_init__`` so yaml, env and direct construction
    all pass through it. Strings that are not numbers never get here: the
    loader rejected them already. A bool is not a number for this purpose;
    ``None`` stays ``None`` for the Optional fields.
    """
    for f in dataclasses.fields(cfg):
        bounds = f.metadata.get("bounds")
        value = getattr(cfg, f.name)
        if bounds is None or value is None:
            continue
        lo, hi = bounds
        ok = isinstance(value, (int, float)) and not isinstance(value, bool)
        if ok and (value < lo or (hi is not None and value > hi)):
            ok = False
        if ok:
            continue
        want = f"at least {lo}" if hi is None else f"between {lo} and {hi}"
        logger.warning(
            f"[hermes-otel] {f.name}={value!r} must be {want}; using "
            + ("null" if f.default is None else repr(f.default))
        )
        object.__setattr__(cfg, f.name, f.default)
    for batch_name, queue_name in _BATCH_PAIRS:
        batch, queue = getattr(cfg, batch_name), getattr(cfg, queue_name)
        if batch is not None and batch > queue:
            logger.warning(
                f"[hermes-otel] {batch_name}={batch} exceeds {queue_name}={queue}; "
                f"using {queue}"
            )
            object.__setattr__(cfg, batch_name, queue)


@dataclass(frozen=True)
class HermesOtelConfig:
    """Frozen configuration object passed through the plugin.

    Every field is declared with :func:`_field`: default, reference text,
    Settings-tab group and coercion rule in one place. ``FIELD_DOCS``,
    ``NUMERIC_BOUNDS``, ``FIELD_GROUPS`` and ``FIELD_RULES`` below are views
    over that metadata.
    """

    enabled: bool = _field(
        True, "Master switch; `false` registers no hooks and exports nothing", "General"
    )
    mode: str = _field(
        "read_write",
        "`read_write` · `write_only` · `read_only` · `off`: the default mode of every destination (the local store and each backend). `read_only` everywhere exports nothing and registers no hooks; the readers still read. A bare `false` / `off` is `off`, `true` / `on` is `read_write`. See [Read and write modes](/configuration/read-write-modes)",
        "General",
        choices=MODES,
        normalize=_top_mode_text,
        bool_as=("off", "read_write"),
    )
    relay_config: str = _field(
        "",
        "Add NeMo Relay's own OTLP exporters as `read_only` backends: `true` finds Relay's plugins file (`HERMES_NEMO_RELAY_PLUGINS_TOML`, then the user file), or give its path. See [Relay and hermes-otel side by side](/guides/nemo-relay#configuring-backends-relay-and-hermes-otel-side-by-side)",
        "Backends",
        bool_as=("", "true"),
    )
    sample_rate: Optional[float] = _field(
        None,
        "Parent-based trace-ID ratio 0.0–1.0; `null` = AlwaysOn (no sampling)",
        "General",
        bounds=(0.0, 1.0),
    )
    root_span_ttl_ms: int = _field(
        600_000,
        "Orphan-sweep TTL: a turn root with no end hook and no span started or ended for this long is closed",
        "Export and batching",
        bounds=(1, None),
    )
    trace_scope: str = _field(
        "turn",
        "`turn` (default): each turn is its own trace under its own `invoke_agent hermes.session` span. `session`: the session span stays open across the session's turns, so every turn of a session is one trace; it ends on finalize or reset, at process exit, or after `session_idle_timeout_ms` without a turn; see [Span hierarchy](/architecture/span-hierarchy#trace-scope)",
        "Export and batching",
        choices=TRACE_SCOPES,
        normalize=_lower,
    )
    session_idle_timeout_ms: int = _field(
        1_800_000,
        "With `trace_scope: session`: a session span with no turn open for this long is ended (`hermes.session.end_reason=idle_timeout`); the next turn of the session opens a new one",
        "Export and batching",
        bounds=(1, None),
    )
    # A delegation (a sub-agent's session) span outlives its parent's turn: Hermes
    # runs top-level delegations in the background (#392). Hermes sets no
    # child timeout by default, hence a day.
    subagent_span_ttl_ms: int = _field(
        86_400_000,
        "Delegation-span TTL: a sub-agent's session span whose `subagent_stop` never arrives is closed once its child session has been silent this long (it outlives the parent's turn by design)",
        "Export and batching",
        bounds=(1, None),
    )
    flush_interval_ms: int = _field(
        60_000,
        "Metrics export cadence (PeriodicExportingMetricReader)",
        "Export and batching",
        bounds=(1, None),
    )
    preview_max_chars: int = _field(
        1200,
        "Cap on preview strings (tool args/results, user message, assistant response)",
        "Content capture",
        bounds=(1, None),
    )
    capture_previews: bool = _field(
        True,
        "Deprecated spelling of `content_capture: off` (when `false`); kept consistent with `content_capture`",
        "Content capture",
    )
    tool_input_preview_max_chars: Optional[int] = _field(
        None,
        "Per-category cap for tool args previews; `null` = `preview_max_chars`",
        "Content capture",
        bounds=(1, None),
    )
    tool_output_preview_max_chars: Optional[int] = _field(
        None,
        "Per-category cap for tool result previews; `null` = `preview_max_chars`",
        "Content capture",
        bounds=(1, None),
    )
    llm_input_preview_max_chars: Optional[int] = _field(
        None,
        "Per-category cap for LLM input previews; `null` = `preview_max_chars`",
        "Content capture",
        bounds=(1, None),
    )
    llm_output_preview_max_chars: Optional[int] = _field(
        None,
        "Per-category cap for LLM output previews; `null` = `preview_max_chars`",
        "Content capture",
        bounds=(1, None),
    )
    headers: Optional[Dict[str, str]] = _field(
        None,
        "Extra HTTP headers on every OTLP request; per-backend `headers:` are merged onto these",
        "General",
    )
    global_tags: Optional[Dict[str, Scalar]] = _field(
        None,
        "Deprecated: merged into `resource_attributes` at load (which wins on a key conflict)",
        "General",
    )
    resource_attributes: Optional[Dict[str, Scalar]] = _field(
        None,
        "Merged into the Resource on top of the defaults `service.name=hermes-agent`, `service.instance.id` (per-process UUID), `service.version`, `process.pid`, `hermes.profile`",
        "General",
    )
    common_attributes: Optional[Dict[str, Scalar]] = _field(
        None,
        "Stamped on every span, log record and metric point (not the Resource), for backends that do not index resource attributes per signal; scalar values, keys of at most 64 chars outside `hermes.` / `gen_ai.` / `service.`. A plugin attribute of the same name wins; changing a value starts new metric series",
        "General",
    )
    project_name: Optional[str] = _field(
        None,
        "`openinference.project.name` on the Resource (Phoenix project); overrides `OTEL_PROJECT_NAME`",
        "General",
    )
    service_name: Optional[str] = _field(
        None,
        "`service.name` on traces, metrics and logs; `null` = `hermes-agent` (or the profile name with `service_name_from_profile`). `OTEL_SERVICE_NAME` wins over it, `resource_attributes.service.name` over both",
        "General",
    )
    service_name_from_profile: bool = _field(
        False,
        "A named profile exports as `service.name=<profile>` with `service.namespace=hermes-agent`; the default profile stays `hermes-agent`. `resource_attributes.service.name` still wins",
        "General",
    )
    # ── BatchSpanProcessor tunables (non-blocking export) ───────────────
    span_batch_max_queue_size: int = _field(
        2048, "Max buffered spans per backend before drops", "Export and batching", bounds=(1, None)
    )
    span_batch_schedule_delay_ms: int = _field(
        1000, "BatchSpanProcessor worker wake-up cadence", "Export and batching", bounds=(1, None)
    )
    # None = auto: 512, or 64 when content_capture is "full" (large spans
    # would otherwise make a single OTLP POST bigger than most receivers
    # accept). See effective_export_batch_size().
    span_batch_max_export_batch_size: Optional[int] = _field(
        None,
        "Max spans per OTLP POST; `null` = 512, or 64 when `content_capture` is `full`",
        "Export and batching",
        bounds=(1, None),
    )
    span_batch_export_timeout_ms: int = _field(
        30_000, "Per-export HTTP timeout", "Export and batching", bounds=(1, None)
    )
    force_flush_on_session_end: bool = _field(
        True,
        "Flush every backend's span queue at the end of each turn, from a background thread (500 ms per backend, coalesced)",
        "Export and batching",
    )
    # Bounded and coalesced: a healthy backend receives the turn in well
    # under it, a stuck one costs at most this much per turn. 1500 since
    # #233: the flush includes the metric and log providers.
    force_flush_wait_ms: int = _field(
        1500,
        "How long the turn waits for that background flush (spans, then metrics and logs on a second thread) before returning to Hermes; a one-shot run exits right after, so this bounds what it exports; `0` = do not wait",
        "Export and batching",
        bounds=(0, None),
    )
    capture_conversation_history: bool = _field(
        False, "Attach the full message JSON to the `hermes.turn` span", "Content capture"
    )
    conversation_history_max_chars: int = _field(
        20_000, "JSON cap when conversation capture is on", "Content capture", bounds=(1, None)
    )
    # ── Content capture ─────────────────────────────────────────────────
    # ``capture_previews`` / ``capture_full_prompts`` / ``capture_full_responses``
    # are the pre-1.11 spellings; load_config keeps them consistent with
    # ``content_capture`` (see _reconcile_content_capture) and hook code asks
    # ``content_mode()`` / ``captures_full_prompts()`` etc. below.
    content_capture: str = _field(
        "full",
        "`full` (default): complete prompt and response on every `chat` span · `preview`: clipped previews only · `off`: no content, metadata only; see [Conversation capture](/configuration/conversation-capture)",
        "Content capture",
        choices=CONTENT_CAPTURE_MODES,
        normalize=_lower,
        bool_as=("off", "full"),
    )
    content_conventions: str = _field(
        "both",
        "`both` (default) · `genai` · `openinference` — which convention carries the complete prompt and response on `chat` spans in `full` mode: `gen_ai.input.messages` / `gen_ai.output.messages`, `input.value` / `output.value`, or one copy of each; see [Conversation capture](/configuration/conversation-capture#one-convention)",
        "Content capture",
        choices=CONTENT_CONVENTIONS,
        normalize=_lower,
        aliases={
            "gen_ai": "genai",
            "gen-ai": "genai",
            "otel": "genai",
            "open_inference": "openinference",
            "open-inference": "openinference",
            "all": "both",
        },
    )
    tool_definitions: str = _field(
        "names",
        "`names` (default) · `full` · `off` — `gen_ai.tool.definitions` on `chat` spans in `full` mode: the offered tools' type and name (what NeMo Relay sends), the same plus each tool's description and parameter schema (several KB per call), or nothing; see [Conversation capture](/configuration/conversation-capture#tool-definitions)",
        "Content capture",
        choices=TOOL_DEFINITION_MODES,
        normalize=_lower,
        bool_as=("off", "names"),
    )
    capture_full_prompts: bool = _field(
        True,
        "Deprecated: derived from `content_capture`; `false` keeps prompts as previews in `full` mode",
        "Content capture",
    )
    capture_full_responses: bool = _field(
        True,
        "Deprecated: derived from `content_capture`; `false` keeps responses as previews in `full` mode",
        "Content capture",
    )
    capture_sender_id: bool = _field(
        False,
        "Gateway sessions add `hermes.sender.id` and `user.id` (`platform:sender`)",
        "Content capture",
    )
    # ── Tool and error text (#669) ──────────────────────────────────────
    # Independent of ``content_capture``: these are recorded in every mode
    # unless switched off here. See ``omitted_attributes`` below.
    capture_tool_command: bool = _field(
        True,
        "`false` leaves the shell command out: `hermes.tool.command` on tool spans and events, `hermes.turn.tool_commands` on the turn root; see [Privacy mode](/configuration/privacy#tool-commands-targets-and-error-text)",
        "Content capture",
    )
    capture_tool_target: bool = _field(
        True,
        "`false` leaves the file path or URL out: `hermes.tool.target` on tool spans and events, `hermes.turn.tool_targets` on the turn root",
        "Content capture",
    )
    capture_error_message: bool = _field(
        True,
        "`false` leaves error text out: `error.message`, `exception.message` / `exception.stacktrace`, the span status description and the text in the `hermes.api.error` event body; `error.type` and the status code stay",
        "Content capture",
    )
    # ── OTel logs signal ────────────────────────────────────────────────
    # Off by default because attaching to the root logger is invasive:
    # third-party libraries' logs are also exported.
    capture_logs: bool = _field(
        False,
        "Attach an OTel LoggingHandler to Python logging; see [OTel logs](/configuration/logs)",
        "Logs",
    )
    log_level: str = _field(
        "INFO",
        "Handler level: `DEBUG` / `INFO` / `WARNING` / `ERROR` / `CRITICAL`",
        "Logs",
        normalize=_upper,
    )
    log_attach_logger: Optional[str] = _field(
        None, "Logger to attach to; `null` = root, `hermes_otel` = the plugin only", "Logs"
    )
    log_exclude_loggers: Tuple[str, ...] = _field(
        DEFAULT_LOG_EXCLUDE_LOGGERS,
        "Logger-name prefixes never forwarded (loop guard + Hermes' noisy third-party loggers); `logs.exclude_loggers`",
        "Logs",
    )
    log_logger_levels: Optional[Dict[str, str]] = _field(
        None,
        "Per-logger minimum level, e.g. `{gateway.config: WARNING}`; `logs.logger_levels`",
        "Logs",
    )
    log_only_in_turn: bool = _field(
        False, "Drop records the plugin cannot attribute to a session; `logs.only_in_turn`", "Logs"
    )
    log_max_attribute_length: int = _field(
        4096,
        "Longest exported string attribute on a log record (characters); `logs.max_attribute_length`",
        "Logs",
        bounds=(1, None),
    )
    log_batch_schedule_delay_ms: int = _field(
        1000,
        "Log batch processor: export every N ms; `logs.batch.schedule_delay_ms`",
        "Logs",
        bounds=(1, None),
    )
    log_batch_max_queue_size: int = _field(
        2048,
        "Log batch processor: queued records before drops; `logs.batch.max_queue_size`",
        "Logs",
        bounds=(1, None),
    )
    log_batch_max_export_batch_size: int = _field(
        512,
        "Log batch processor: records per export request; `logs.batch.max_export_batch_size`",
        "Logs",
        bounds=(1, None),
    )
    log_batch_export_timeout_ms: int = _field(
        30_000,
        "Log batch processor: per-export timeout; `logs.batch.export_timeout_ms`",
        "Logs",
        bounds=(1, None),
    )
    log_events: bool = _field(
        False,
        "Emit structured `hermes.*` / GenAI events (log records with an event name) from the hooks; `logs.events.enabled`, or `logs.events: true`",
        "Logs",
    )
    log_events_stream_chunks: bool = _field(
        False,
        "Also emit one `llm.chunk` event per streamed chunk Hermes reports (`on_stream_delta`); high volume, off by default; needs `logs.events`; `logs.events.stream_chunks`",
        "Logs",
    )
    log_events_content: str = _field(
        "inherit",
        "Content on events: `inherit` (follow `content_capture`) / `full` / `preview` / `off`; `logs.events.content`",
        "Logs",
        choices=LOG_EVENTS_CONTENT_MODES,
        normalize=_lower,
        bool_as=("off", "full"),
    )
    # ── OTel GenAI semantic-convention metrics ──────────────────────────
    emit_genai_metrics: bool = _field(
        True,
        "Also emit the OTel GenAI spec metrics (`gen_ai.client.*`, `gen_ai.agent.*`)",
        "Spans and metrics",
    )
    # None = the OTel SDK default (OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE
    # when set, else cumulative); backend types with a known preference
    # (SigNoz, Uptrace) default to it (#233).
    metrics_temporality: Optional[str] = _field(
        None,
        "Metric temporality for OTLP export: `cumulative` (Prometheus family) or `delta` (Datadog, New Relic, Logfire); unset = SDK default; a backend entry's own value wins",
        "Spans and metrics",
        choices=VALID_TEMPORALITIES,
        normalize=_lower,
    )
    metrics_histogram: str = _field(
        "explicit",
        "Histogram aggregation: `explicit` (spec bucket boundaries) or `exponential` (base-2, for backends that accept it)",
        "Spans and metrics",
        choices=VALID_HISTOGRAMS,
        normalize=_lower,
    )
    metrics_label_limit: int = _field(
        100,
        "Distinct values a metric label such as `model` may take per process before the rest fold into `other` (0 = no cap)",
        "Spans and metrics",
        bounds=(0, None),
        normalize=lambda n: max(0, n),
    )
    metric_name_compat: str = _field(
        "off",
        "`off` · `claude_code` · `both` — export session count, token usage, cost and active time under Claude Code's metric names, units and labels (`claude_code.*`) instead of (`claude_code`) or beside (`both`) the `hermes.*` twins, so dashboards built for Claude Code read Hermes; see [Claude Code dashboards](/guides/claude-code-dashboards)",
        "Spans and metrics",
        choices=VALID_METRIC_NAME_COMPAT,
        normalize=_lower,
        aliases={"false": "off", "none": "off", "no": "off", "": "off"},
    )
    legacy_metric_names: bool = _field(
        False,
        "Also export the three duration histograms 2.0 replaced, under their 1.x names, units (`ms`) and labels: `hermes.tool.duration`, `hermes.subagent.duration`, `hermes.approval.duration`. For dashboards and alerts built on 1.x while they are moved to the new names; see [Migrating to 2.0](/guides/migrating-to-2#removed-metrics)",
        "Spans and metrics",
    )
    metric_name_compat_session_id: bool = _field(
        False,
        "Also put `session.id` on the `claude_code.*` instruments, as Claude Code does by default (per-session panels need it; one series per session)",
        "Spans and metrics",
    )
    disable_metrics: Tuple[str, ...] = _field(
        (),
        "Instruments never created, recorded or exported: hook keys (`model_usage`), dotted (`model.usage`) or OTLP names (`hermes.model.usage`), or `all`; an unknown name warns at load. See [Disabling metrics and span families](/configuration/yaml#disable)",
        "Spans and metrics",
    )
    disable_spans: Tuple[str, ...] = _field(
        (),
        "Span families never recorded (`tool`, `api`, `llm`, `approval`, `skill`, `subagent`, `kanban`, `auxiliary`, `human_input`); a child of a disabled span parents to the nearest recording ancestor. `all` is refused (use a backend's `traces: false`)",
        "Spans and metrics",
    )
    skill_spans: bool = _field(
        True,
        "Open a `hermes.skill <name>` span on each successful skill load, closed at turn end",
        "Spans and metrics",
    )
    remote_parent: bool = _field(
        True,
        "Parent the turn root under the span named by `HERMES_OTEL_TRACEPARENT` (+ `HERMES_OTEL_TRACESTATE`) when an outer process exported them; `false` ignores the variables. The kanban worker hand-off (`TRACEPARENT`) is separate",
        "Spans and metrics",
    )
    probe_backends: bool = _field(
        True,
        "At init, probe each backend endpoint on a background thread and log reachable, unreachable or misconfigured per backend: an http(s) endpoint gets one empty unauthenticated POST to its OTLP path (404/405 = wrong path), a gRPC target one TCP connect; once, never periodic, exports never wait for it",
        "Spans and metrics",
    )
    discovery_prompt: bool = _field(
        False,
        "Register a system-prompt section advertising `hermes_otel:observability` (changes what the model sees every turn; opt-in)",
        "Spans and metrics",
    )
    # ── Local store ─────────────────────────────────────────────────────
    # A SQLite file ($HERMES_HOME/hermes_otel_local.db) the gateway writes
    # and the dashboard process reads: the readers work with NO backend.
    # The ``local_store:`` yaml block is flattened onto these fields.
    local_store_enabled: bool = _field(
        True,
        "Keep recent spans, metrics and logs in a SQLite file on this machine for Hermes Desktop, the web dashboard and `otel.py`; `false` opens and writes no file. `local_store.enabled`, or `local_store: false`; see [Local store](/configuration/local-store)",
        "Local store",
    )
    local_store_path: str = _field(
        "",
        "The local store file; empty = `$HERMES_HOME/hermes_otel_local.db`; `local_store.path`",
        "Local store",
    )
    local_store_max_rows: int = _field(
        1000,
        "Rows kept per signal (spans, metrics, logs) in the local store; `local_store.max_rows`",
        "Local store",
        bounds=(1, None),
    )
    local_store_retention_hours: float = _field(
        168.0,
        "Rows older than this are dropped from the local store (`0` = only the row cap applies); `local_store.retention_hours`",
        "Local store",
        bounds=(0.0, None),
    )
    local_store_mode: Optional[str] = _field(
        None,
        "`read_write` · `write_only` · `read_only` · `off`: whether the plugin writes the file and whether the readers open it; unset, `true` or `inherit` = the top-level `mode`, `false` = `off`; `local_store.mode`. See [Read and write modes](/configuration/read-write-modes)",
        "Local store",
        choices=MODES + ("inherit",),
        normalize=_mode_text,
        bool_as=("off", "inherit"),
    )
    local_store_log_min_level: str = _field(
        "INFO",
        "Floor for log records kept in the local store (`INFO` default; the OTLP path keeps `logs.level`); `local_store.log_min_level`",
        "Local store",
        normalize=_upper,
    )
    # ── Host metrics (CPU / GPU) ────────────────────────────────────────
    # Needs psutil (ships with hermes-agent); GPU readings additionally need
    # pynvml or amdsmi.
    host_metrics: bool = _field(
        False,
        "Sample CPU/GPU and emit `process.*` / `system.*` / `hw.*` metrics; see [Host & GPU metrics](/configuration/host-metrics)",
        "Host metrics",
    )
    host_metrics_gpu: str = _field(
        "auto",
        "`auto` · `amd` · `nvidia` · `off` — which GPU SDK to probe",
        "Host metrics",
        choices=GPU_VENDORS,
        normalize=_lower,
        bool_as=("off", "auto"),
    )
    host_metrics_interval_ms: int = _field(
        1000, "Host sampling cadence (floor 50 ms)", "Host metrics", bounds=(1, None)
    )
    # ── MCP keepalive noise ─────────────────────────────────────────────
    # MCP Python SDK 2.x (Hermes v0.21.0+) emits a CLIENT span for every
    # JSON-RPC request, the periodic keepalive ``ping`` included; failed
    # pings are always kept.
    suppress_mcp_ping_spans: bool = _field(
        True, "Drop successful MCP keepalive `ping` spans before export", "Spans and metrics"
    )
    # The rest of the connection traffic (the handshake on every reconnect,
    # the tool listing) and failed requests of either kind, when sent outside a
    # turn. Off by default: a failed handshake is how a broken server shows.
    suppress_mcp_traffic_spans: bool = _field(
        False,
        "Drop every MCP connection span sent outside a turn (ping, handshake, tool listing), "
        "failed ones included",
        "Spans and metrics",
    )
    # ── Multi-backend fan-out ───────────────────────────────────────────
    backends: Optional[Tuple[BackendConfig, ...]] = _field(
        None, "Multi-backend fan-out list; see the `backends[]` section", "Backends"
    )

    def __post_init__(self) -> None:
        # ``global_tags`` is the pre-``resource_attributes`` spelling: fold it
        # in once, here, so the resource builder reads one mapping.
        # ``resource_attributes`` wins on a key conflict, as it always has.
        if self.global_tags:
            merged = {**self.global_tags, **(self.resource_attributes or {})}
            object.__setattr__(self, "resource_attributes", merged)
            object.__setattr__(self, "global_tags", None)
        if self.common_attributes is not None:
            object.__setattr__(
                self, "common_attributes", validate_common_attributes(self.common_attributes)
            )
        object.__setattr__(self, "disable_metrics", validate_disable_metrics(self.disable_metrics))
        object.__setattr__(self, "disable_spans", validate_disable_spans(self.disable_spans))
        _validate_numeric_bounds(self)

    # ── What content the hooks record (``content_capture``) ──────────────
    # The hooks ask these instead of reading the three pre-1.11 booleans.
    # ── The local store's mode (2.0) ───────────────────────────────────
    def local_store_effective_mode(self) -> str:
        """``off`` when the store is switched off, else its own ``mode``, else the top-level one."""
        if not self.local_store_enabled:
            return "off"
        own = self.local_store_mode if self.local_store_mode != "inherit" else None
        return own or self.mode or "read_write"

    def local_store_writes(self) -> bool:
        """Whether the plugin writes the local store file."""
        return self.local_store_effective_mode() in ("read_write", "write_only")

    def local_store_reads(self) -> bool:
        """Whether the readers (Dashboard, Desktop, ``otel.py``) open the local store."""
        return self.local_store_effective_mode() in ("read_write", "read_only")

    # The booleans stay as input spellings: in ``full`` mode they can still
    # keep one side as previews (``capture_full_responses: false``).

    def content_mode(self) -> str:
        """``off`` / ``preview`` / ``full``: the mode the hooks apply."""
        if not self.capture_previews:
            return "off"
        if self.capture_full_prompts or self.capture_full_responses:
            return "full"
        return "preview"

    def captures_content(self) -> bool:
        """Whether any prompt, tool or response content is recorded (mode is not ``off``)."""
        return self.content_mode() != "off"

    def emits_genai_content(self) -> bool:
        """Whether model-call spans carry the ``gen_ai.*`` copy of the full content (#697)."""
        return self.content_conventions != "openinference"

    def emits_openinference_content(self) -> bool:
        """Whether model-call spans carry the ``input.value`` / ``output.value`` copy (#697)."""
        return self.content_conventions != "genai"

    def omitted_attributes(self) -> frozenset:
        """Attribute names the pipeline removes from every span and event (#669).

        Empty by default. ``capture_tool_command`` / ``capture_tool_target`` /
        ``capture_error_message`` set to false each add their group, in any
        ``content_capture`` mode.
        """
        from .semconv import ERROR_TEXT_KEYS, TOOL_COMMAND_KEYS, TOOL_TARGET_KEYS

        omitted: set = set()
        if not self.capture_tool_command:
            omitted.update(TOOL_COMMAND_KEYS)
        if not self.capture_tool_target:
            omitted.update(TOOL_TARGET_KEYS)
        if not self.capture_error_message:
            omitted.update(ERROR_TEXT_KEYS)
        return frozenset(omitted)

    def captures_full_prompts(self) -> bool:
        """Whether api spans carry the complete prompt instead of a preview."""
        return self.captures_content() and self.capture_full_prompts

    def captures_full_responses(self) -> bool:
        """Whether api spans carry the complete response instead of a preview."""
        return self.captures_content() and self.capture_full_responses

    def fingerprint(self, **extra: Any) -> str:
        """sha256 (hex) of the normalised, secret-hashed configuration (#484).

        The same resolved configuration always gives the same fingerprint,
        whatever the order of a mapping's keys or whether a list field was
        given as a tuple or a list; any effective change (a knob, a backend
        header, endpoint or project, a backend added or removed) gives a
        different one. Secret values (credential fields, auth headers, bearer
        strings) enter as a stable hash of their own, so a rotated key changes
        the fingerprint without the key itself ever being part of the hashed
        text; ``*_env`` variable names are not secrets and enter as written.
        ``extra`` adds init-time inputs that are not fields (the explicit
        ``endpoint`` of ``HermesOTelPlugin.init``); ``None`` values are
        dropped, so ``fingerprint(endpoint=None) == fingerprint()``. The
        plugin keeps the fingerprint of the configuration its live pipeline
        was built from, and the Settings tab shows the first
        ``SHORT_FINGERPRINT_CHARS`` characters so a user can match the two.
        """
        return hashlib.sha256(fingerprint_source(self, **extra).encode("utf-8")).hexdigest()


# ── Fingerprint (#484) ────────────────────────────────────────────────────
# What ``HermesOTelPlugin.init`` compares to decide whether a re-init may keep
# the live pipeline, and what the Settings tab shows (shortened) so a user can
# tell which configuration is live.
SHORT_FINGERPRINT_CHARS = 12


def _hashed_secret(value: str) -> str:
    """A stable stand-in for a secret value: changes with the value, never reveals it."""
    return "sha256:" + hashlib.sha256(value.encode("utf-8")).hexdigest()[:16]


def _fingerprint_value(value: Any, key: str = "", *, header: bool = False) -> Any:
    """``value`` normalised for the fingerprint: a dataclass becomes a mapping
    of its fields, a tuple a list, a ``BackendConfig.extra`` pair tuple a
    mapping (so query-key order does not count), and a string that is a
    secret by its key (``header`` widens the test to header names) or by its
    shape (bearer / basic) becomes :func:`_hashed_secret`."""
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        out: Dict[str, Any] = {}
        for f in fields(value):
            v = getattr(value, f.name)
            if f.name == "extra" and isinstance(v, tuple):
                v = dict(v)
            out[f.name] = _fingerprint_value(v, f.name)
        return out
    if isinstance(value, dict):
        return {
            str(k): _fingerprint_value(v, str(k), header=(key == "headers"))
            for k, v in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [_fingerprint_value(v, key) for v in value]
    if isinstance(value, str) and value:
        secret_key = (
            is_header_secret_name(key) if header else is_secret_name(key)
        ) and not key.lower().endswith("_env")
        if secret_key or is_secret_value(value):
            return _hashed_secret(value)
    return value


def fingerprint_source(cfg: HermesOtelConfig, **extra: Any) -> str:
    """The canonical text :meth:`HermesOtelConfig.fingerprint` hashes: the
    normalised configuration as compact JSON with sorted keys, plus the
    non-``None`` ``extra`` inputs under ``init``. Exposed so a test can check
    what the fingerprint does and does not contain."""
    doc = _fingerprint_value(cfg)
    inputs = {k: _fingerprint_value(v, k) for k, v in extra.items() if v is not None}
    if inputs:
        doc["init"] = inputs
    return json.dumps(doc, sort_keys=True, separators=(",", ":"), default=str)


# ── Views over the field metadata ───────────────────────────────────────
# What the docs generator (scripts/gen_config_docs.py), the Settings tab
# (settings_report.py) and the loader read. Groups are listed in display
# order; within a group the fields keep their dataclass order.
FIELD_DOCS: Dict[str, str] = {f.name: f.metadata["doc"] for f in fields(HermesOtelConfig)}
NUMERIC_BOUNDS: Dict[str, Tuple[float, Optional[float]]] = {
    f.name: f.metadata["bounds"] for f in fields(HermesOtelConfig) if "bounds" in f.metadata
}
GROUP_ORDER: Tuple[str, ...] = (
    "General",
    "Content capture",
    "Export and batching",
    "Spans and metrics",
    "Logs",
    "Local store",
    "Host metrics",
    "Backends",
)
FIELD_GROUPS: Tuple[Tuple[str, Tuple[str, ...]], ...] = tuple(
    (group, tuple(f.name for f in fields(HermesOtelConfig) if f.metadata["group"] == group))
    for group in GROUP_ORDER
)
_ungrouped = {f.metadata["group"] for f in fields(HermesOtelConfig)} - set(GROUP_ORDER)
if _ungrouped:  # a misspelt group would silently drop its fields from the Settings tab
    raise ValueError(f"HermesOtelConfig groups missing from GROUP_ORDER: {sorted(_ungrouped)}")

_RULE_KEYS = ("choices", "normalize", "aliases", "bool_as")
# Per field, the keyword rule :func:`_parse_scalar` applies to its yaml or env value.
FIELD_RULES: Dict[str, Dict[str, Any]] = {
    f.name: {k: f.metadata[k] for k in _RULE_KEYS if k in f.metadata}
    for f in fields(HermesOtelConfig)
}


# ── Field kinds, derived from the dataclass ─────────────────────────────
# One source of truth for "how do I parse this field": both the yaml loader
# and the HERMES_OTEL_* env loader dispatch on it, and the docs generator
# (scripts/gen_config_docs.py) renders the reference tables from it. A new
# field is therefore yaml-loadable, env-overridable and documented (or the
# tests fail) without touching three hand-maintained lists (#93).
SCALAR_KINDS = ("bool", "int", "float", "str", "list")  # env-overridable kinds


def _field_kind(field: "dataclasses.Field") -> str:
    ann = (
        field.type
        if isinstance(field.type, str)
        else getattr(field.type, "__name__", str(field.type))
    )
    ann = ann.replace("typing.", "")
    if field.name == "backends":
        return "backends"
    if ann.startswith("Optional[Dict") or ann.startswith("Dict"):
        return "map"
    if ann.startswith("Optional[Tuple[str") or ann.startswith("Tuple[str"):
        return "list"
    for kind in ("bool", "int", "float", "str"):
        if ann == kind or ann == f"Optional[{kind}]":
            return kind
    raise TypeError(f"unsupported config field annotation {field.name}: {ann}")


def field_kinds() -> Dict[str, str]:
    return {f.name: _field_kind(f) for f in dataclasses.fields(HermesOtelConfig)}


def _parse_scalar(
    kind: Optional[str],
    value: Any,
    *,
    choices: Optional[Tuple[str, ...]] = None,
    normalize: Optional[Callable[[Any], Any]] = None,
    aliases: Optional[Dict[str, str]] = None,
    bool_as: Optional[Tuple[str, str]] = None,
) -> Any:
    """Parse one scalar (a yaml value or an env string) to ``kind``; ``None`` = invalid.

    The keyword rule is the field's (``FIELD_RULES``): ``normalize`` runs on
    the parsed value, ``aliases`` then map a spelling onto a choice, and a
    value outside ``choices`` is invalid. A bool where a string is expected is
    YAML 1.1 reading a bare ``off`` / ``on``: ``bool_as`` says what it stands
    for; without it the text is ``False`` / ``True``.
    """
    if kind == "bool":
        if isinstance(value, bool):
            return value
        text = str(value).strip().lower()
        return True if text in _TRUE_STRINGS else False if text in _FALSE_STRINGS else None
    if kind in ("int", "float"):
        if isinstance(value, bool):
            return None  # bools are ints in python; reject explicitly
        try:
            number = value if isinstance(value, (int, float)) else float(str(value).strip())
            number = int(number) if kind == "int" else float(number)
        except (ValueError, OverflowError):
            return None
        return normalize(number) if normalize else number
    if kind == "str":
        if isinstance(value, bool) and bool_as:
            text = bool_as[1] if value else bool_as[0]
        else:
            text = str(value)
        if normalize:
            text = normalize(text)
        if aliases:
            text = aliases.get(text, text)
        return text if choices is None or text in choices else None
    if kind == "list":
        # yaml list, or a comma-separated string (the env-var spelling).
        if isinstance(value, (list, tuple)):
            return tuple(str(v).strip() for v in value if v is not None and str(v).strip())
        if isinstance(value, str):
            return tuple(part.strip() for part in value.split(",") if part.strip())
        return None
    return None


# ── YAML loader ────────────────────────────────────────────────────────────


def load_yaml(path: Path) -> Dict[str, Any]:
    """Load config.yaml if present and a YAML library is available
    (:mod:`yaml_compat`: PyYAML, or the ruamel.yaml Hermes itself ships).

    Missing file → empty dict (silent). No YAML library → warn + empty dict.
    Malformed yaml → warn + empty dict (explicit, not silent).
    """
    if not path.exists():
        return {}

    from . import yaml_compat

    if not yaml_compat.available():
        logger.warning(
            f"[hermes-otel] {path} exists but neither PyYAML nor ruamel.yaml is installed in "
            "the Hermes venv; the file is ignored (pip install pyyaml)"
        )
        return {}

    try:
        data = yaml_compat.safe_load(path.read_text(encoding="utf-8"))
    except Exception as e:
        logger.warning(f"[hermes-otel] config.yaml malformed, using defaults: {e}")
        return {}

    if data is None:
        return {}
    if not isinstance(data, dict):
        logger.warning(
            f"[hermes-otel] config.yaml root must be a mapping, got {type(data).__name__}; using defaults"
        )
        return {}
    return data


# ── Loader ─────────────────────────────────────────────────────────────────


ALLOWED_KEYS = {f.name for f in fields(HermesOtelConfig)}
TOP_LEVEL_BLOCKS = ("logs", "local_store")  # yaml keys that are blocks, not fields


# ``${VAR_NAME}`` references inside config.yaml string values (headers, api
# keys, endpoints, …) are replaced with the environment variable's value at
# load time (#92). An unset variable is left as the literal ``${VAR_NAME}`` and
# warned about once, so a typo fails loudly at the backend instead of
# silently sending nothing.
_ENV_REF = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")
_ENV_REF_WARNED: set = set()


def expand_env_refs(value: Any, *, where: str = "config") -> Any:
    """Expand ``${VAR}`` references in a string; non-strings pass through."""
    if not isinstance(value, str) or "${" not in value:
        return value

    def _sub(match: "re.Match[str]") -> str:
        name = match.group(0)[2:-1]
        env_value = os.environ.get(name)
        if env_value is None:
            if name not in _ENV_REF_WARNED:
                _ENV_REF_WARNED.add(name)
                logger.warning(
                    f"[hermes-otel] {where}: environment variable {name!r} referenced as "
                    f"${{{name}}} is not set; leaving the literal value in place"
                )
            return match.group(0)
        return env_value

    return _ENV_REF.sub(_sub, value)


# ── The ``logs:`` block (#266) ──────────────────────────────────────────────
# The flat ``capture_logs`` / ``log_*`` fields are the dataclass's source of
# truth (one field, one env var, one schema row). The block is the preferred
# yaml spelling and is flattened onto them at load time; the flat spellings
# keep working as aliases.
LOGS_BLOCK_KEY = "logs"
_LOGS_BLOCK: Dict[str, Any] = {
    "capture": "capture_logs",
    "level": "log_level",
    "attach_logger": "log_attach_logger",
    "exclude_loggers": "log_exclude_loggers",
    "logger_levels": "log_logger_levels",
    "only_in_turn": "log_only_in_turn",
    "max_attribute_length": "log_max_attribute_length",
    "batch": {
        "schedule_delay_ms": "log_batch_schedule_delay_ms",
        "max_queue_size": "log_batch_max_queue_size",
        "max_export_batch_size": "log_batch_max_export_batch_size",
        "export_timeout_ms": "log_batch_export_timeout_ms",
    },
    "events": {
        "enabled": "log_events",
        "content": "log_events_content",
        "stream_chunks": "log_events_stream_chunks",
    },
}
#: Sub-blocks that also take a bare boolean, read as their ``enabled`` key
#: (``logs.events: true``, #736).
_LOGS_BOOL_BLOCKS: Dict[str, str] = {"events": "enabled"}

# ── The ``local_store:`` block (2.0) ────────────────────────────────────────
# Same shape as ``logs:``: flat ``local_store_*`` fields, one block in yaml.
# ``local_store: false`` (a bare boolean) is ``enabled: false``.
LOCAL_STORE_BLOCK_KEY = "local_store"
_LOCAL_STORE_BLOCK: Dict[str, Any] = {
    "enabled": "local_store_enabled",
    "path": "local_store_path",
    "max_rows": "local_store_max_rows",
    "retention_hours": "local_store_retention_hours",
    "mode": "local_store_mode",
    "log_min_level": "local_store_log_min_level",
}

# block key -> (spec, sub-blocks that take a bare boolean)
_BLOCKS: Dict[str, Tuple[Dict[str, Any], Dict[str, str]]] = {
    LOGS_BLOCK_KEY: (_LOGS_BLOCK, _LOGS_BOOL_BLOCKS),
    LOCAL_STORE_BLOCK_KEY: (_LOCAL_STORE_BLOCK, {}),
}


def _flat_to_block(block_key: str, spec: Dict[str, Any]) -> Dict[str, Tuple[str, ...]]:
    out: Dict[str, Tuple[str, ...]] = {}
    for k, v in spec.items():
        if isinstance(v, dict):
            for kk, vv in v.items():
                out[vv] = (k, kk)
        else:
            out[v] = (k,)
    return out


# flat field -> ("block", "path") for rendering the effective yaml as a block
LOGS_FLAT_TO_BLOCK: Dict[str, Tuple[str, ...]] = _flat_to_block(LOGS_BLOCK_KEY, _LOGS_BLOCK)
LOG_FIELDS: Tuple[str, ...] = tuple(LOGS_FLAT_TO_BLOCK)
LOCAL_STORE_FLAT_TO_BLOCK: Dict[str, Tuple[str, ...]] = _flat_to_block(
    LOCAL_STORE_BLOCK_KEY, _LOCAL_STORE_BLOCK
)
LOCAL_STORE_FIELDS: Tuple[str, ...] = tuple(LOCAL_STORE_FLAT_TO_BLOCK)
#: flat field -> (block key, path inside it), for every block.
FLAT_TO_BLOCK: Dict[str, Tuple[str, Tuple[str, ...]]] = {
    **{f: (LOGS_BLOCK_KEY, path) for f, path in LOGS_FLAT_TO_BLOCK.items()},
    **{f: (LOCAL_STORE_BLOCK_KEY, path) for f, path in LOCAL_STORE_FLAT_TO_BLOCK.items()},
}

# ── Keys 2.0 renamed ──────────────────────────────────────────────────────
# The 1.x spelling keeps its effect: someone who switched local recording off,
# or capped what it keeps, must not have that undone by an upgrade. The 2.0
# spelling wins when both are written, and each old spelling warns once.
#: An old yaml key -> the key that replaced it.
RENAMED_KEYS: Dict[str, str] = {
    "dashboard_live": "local_store.enabled",
    "dashboard_live_max_spans": "local_store.max_rows",
    "dashboard_live_retention_hours": "local_store.retention_hours",
    "log_live_min_level": "local_store.log_min_level",
    "logs.live_min_level": "local_store.log_min_level",
}
#: An old environment variable -> the variable that replaced it.
RENAMED_ENV: Dict[str, str] = {
    "HERMES_OTEL_DASHBOARD_LIVE": "HERMES_OTEL_LOCAL_STORE_ENABLED",
    "HERMES_OTEL_DASHBOARD_LIVE_MAX_SPANS": "HERMES_OTEL_LOCAL_STORE_MAX_ROWS",
    "HERMES_OTEL_DASHBOARD_LIVE_RETENTION_HOURS": "HERMES_OTEL_LOCAL_STORE_RETENTION_HOURS",
    "HERMES_OTEL_LOG_LIVE_MIN_LEVEL": "HERMES_OTEL_LOCAL_STORE_LOG_MIN_LEVEL",
    "HERMES_OTEL_LIVE_DB": "HERMES_OTEL_LOCAL_STORE_PATH",
}
#: The 2.0 variable -> the 1.x variable read when the 2.0 one is unset.
OLD_ENV_FOR: Dict[str, str] = {new: old for old, new in RENAMED_ENV.items()}
_RENAMED_WARNED: set = set()


def env_with_old_name(name: str) -> Tuple[str, str]:
    """``(value, variable)`` for an environment variable 2.0 renamed: the 2.0
    variable when it is set, else its 1.x name. ``("", name)`` when neither is."""
    value = os.environ.get(name, "").strip()
    if value:
        return value, name
    old = OLD_ENV_FOR.get(name)
    if old:
        old_value = os.environ.get(old, "").strip()
        if old_value:
            return old_value, old
    return "", name


def _old_key_values(yaml_data: Any) -> Dict[str, Any]:
    """The 1.x keys ``yaml_data`` writes, as ``{2.0 flat field: value}``. Pure."""
    found: Dict[str, Any] = {}
    if not isinstance(yaml_data, dict):
        return found

    def _take(old: str, value: Any) -> None:
        new = RENAMED_KEYS.get(old)
        if new is None or value is None:
            return
        block_key, _, leaf = new.partition(".")
        target = _BLOCKS[block_key][0].get(leaf)
        if isinstance(target, str):
            found.setdefault(target, value)

    for key, value in yaml_data.items():
        if key in RENAMED_KEYS:
            _take(str(key), value)
    dash = yaml_data.get("dashboard")
    if isinstance(dash, dict):
        for k, value in dash.items():
            _take(f"dashboard_{k}", value)
    logs = yaml_data.get(LOGS_BLOCK_KEY)
    if isinstance(logs, dict):
        _take("logs.live_min_level", logs.get("live_min_level"))
    return found


def renamed_keys_in(yaml_data: Any) -> Dict[str, str]:
    """The 2.0-renamed keys ``yaml_data`` uses (``dashboard_live``, the
    ``dashboard: {live: …}`` spelling, ``logs.live_min_level``), each mapped to
    its replacement. Pure; the settings report lists them."""
    found: Dict[str, str] = {}
    if not isinstance(yaml_data, dict):
        return found
    for key in yaml_data:
        if key in RENAMED_KEYS:
            found[str(key)] = RENAMED_KEYS[key]
    dash = yaml_data.get("dashboard")
    if isinstance(dash, dict):
        for k in dash:
            old = f"dashboard_{k}"
            if old in RENAMED_KEYS:
                found[f"dashboard.{k}"] = RENAMED_KEYS[old]
    logs = yaml_data.get(LOGS_BLOCK_KEY)
    if isinstance(logs, dict) and "live_min_level" in logs:
        found["logs.live_min_level"] = RENAMED_KEYS["logs.live_min_level"]
    return found


def renamed_env_set() -> Dict[str, str]:
    """The 2.0-renamed environment variables that are set, mapped to their replacements."""
    return {old: new for old, new in RENAMED_ENV.items() if os.environ.get(old, "").strip()}


def warn_renamed(yaml_data: Any) -> None:
    """One warning per renamed key or variable in use, naming its replacement.
    The old spelling still takes effect unless the new one is also set."""
    for old, new in {**renamed_keys_in(yaml_data), **renamed_env_set()}.items():
        if old in _RENAMED_WARNED:
            continue
        _RENAMED_WARNED.add(old)
        what = "environment variable" if old.startswith("HERMES_OTEL_") else "config key"
        logger.warning(
            f"[hermes-otel] {what} {old} was renamed in 2.0. It still takes effect, unless "
            f"{new} is set as well; switch to {new} "
            "(see /guides/migrating-to-2#the-local-store)"
        )


def _flatten_block(block_key: str, block: Any, flat: Dict[str, Any]) -> Dict[str, Any]:
    """Turn ``<block>: {...}`` into flat keys; the block wins over a flat alias and says so."""
    spec, bool_blocks = _BLOCKS[block_key]
    out: Dict[str, Any] = {}
    if isinstance(block, bool) and "enabled" in spec:
        block = {"enabled": block}
    if not isinstance(block, dict):
        logger.warning(f"[hermes-otel] config.yaml '{block_key}' must be a mapping; ignoring")
        return out

    def _walk(mapping: Dict[str, Any], node: Dict[str, Any], prefix: str) -> None:
        for k, v in mapping.items():
            target = node.get(k)
            if target is None:
                if f"{prefix}{k}" in RENAMED_KEYS:
                    continue  # warned about by warn_renamed, with its replacement
                logger.warning(f"[hermes-otel] config.yaml {prefix}{k}: unknown key; ignoring")
                continue
            if isinstance(target, dict):
                if isinstance(v, dict):
                    _walk(v, target, f"{prefix}{k}.")
                elif isinstance(v, bool) and k in bool_blocks and node is spec:
                    _walk({bool_blocks[k]: v}, target, f"{prefix}{k}.")
                else:
                    logger.warning(
                        f"[hermes-otel] config.yaml {prefix}{k} must be a mapping; ignoring"
                    )
                continue
            if target in flat and flat[target] != v:
                logger.warning(
                    f"[hermes-otel] config.yaml {target}={flat[target]!r} conflicts with "
                    f"{prefix}{k}={v!r}; the {block_key}: block wins"
                )
            out[target] = v

    _walk(block, spec, f"{block_key}.")
    return out


def _flatten_logs_block(block: Any, flat: Dict[str, Any]) -> Dict[str, Any]:
    """Turn ``logs: {...}`` into flat keys (see :func:`_flatten_block`)."""
    return _flatten_block(LOGS_BLOCK_KEY, block, flat)


def normalize_yaml_data(yaml_data: Dict[str, Any], *, notice: bool = True) -> Dict[str, Any]:
    """Flatten the ``logs:`` and ``local_store:`` blocks onto the flat fields
    (block wins; flat ``log_*`` spellings noticed once) and carry the keys 2.0
    renamed over to their new fields, unless the new spelling is written too
    (``notice`` also warns about those, naming the replacement).

    Shared by :func:`load_config` and the settings report so both see the
    same flat view of the file.
    """
    data = dict(yaml_data or {})
    if notice:
        warn_renamed(data)
    old_values = _old_key_values(data)
    for old in RENAMED_KEYS:
        data.pop(old, None)
    dash = data.get("dashboard")
    if isinstance(dash, dict) and all(f"dashboard_{k}" in RENAMED_KEYS for k in dash):
        data.pop("dashboard")
    flat_log_keys = sorted(k for k in data if k in LOG_FIELDS)
    for block_key in _BLOCKS:
        if block_key in data:
            data.update(_flatten_block(block_key, data.pop(block_key), data))
    for target, value in old_values.items():
        data.setdefault(target, value)
    if flat_log_keys and notice:
        logger.info(
            "[hermes-otel] %s %s the flat spelling; the logs: block is preferred "
            "(see /configuration/logs#configuration)",
            ", ".join(flat_log_keys),
            "uses" if len(flat_log_keys) == 1 else "use",
        )
    return data


def coerce_from_yaml(key: str, value: Any, *, warn: bool = True) -> Any:
    """Coerce one config.yaml value to its field type (None = ignore).

    yaml.safe_load already returns native python types; this only normalises
    the few ambiguous cases (bool-vs-int, numeric strings) and rejects — with
    a warning — values that cannot be the field's type.
    """
    if value is None:
        return None
    kind = field_kinds().get(key)
    if kind == "backends":
        from .backend_config import coerce_backends  # its loader builds on this module

        return coerce_backends(value)
    if kind == "map":
        if isinstance(value, dict):
            return {str(k): expand_env_refs(v, where=key) for k, v in value.items()}
        if warn:
            logger.warning(f"[hermes-otel] config.yaml {key!r} must be a mapping; ignoring")
        return None
    parsed = _parse_scalar(kind, value, **FIELD_RULES.get(key, {}))
    if parsed is None and warn:
        logger.warning(
            f"[hermes-otel] config.yaml {key!r}: cannot use {value!r} as {kind}; "
            "keeping the default"
        )
    return parsed


@dataclass(frozen=True)
class FieldSource:
    """Where one config field's value came from, as the loader decided it.

    ``source`` is ``default``, ``file`` or ``env``. ``file_value`` is the
    coerced file value (``None`` when absent or ``file_invalid``) and
    ``file_raw`` the value as written; ``env_var`` is the override variable
    for scalar fields, ``env_raw`` its text when set. A value that was given
    but not usable is flagged ``*_invalid`` and the field keeps its default.
    ``derived_from`` names the keys a derived field follows (``content_capture``
    and its legacy flags).
    """

    source: str = "default"
    file_raw: Any = None
    file_value: Any = None
    file_invalid: bool = False
    env_var: Optional[str] = None
    env_raw: Optional[str] = None
    env_invalid: bool = False
    derived_from: Optional[Tuple[str, ...]] = None


def resolve_fields(
    yaml_data: Dict[str, Any], *, warn: bool = True
) -> Tuple[HermesOtelConfig, Dict[str, FieldSource]]:
    """Normalised yaml + the environment → the config and, per field, where its
    value came from. The one implementation of the precedence rules: a file
    value that fails coercion is ignored, an env value that fails parsing is
    ignored, and a valid env value wins over the file. ``warn=False`` keeps a
    report (the Settings tab) from logging the loader's warnings again.
    """
    kinds = field_kinds()
    defaults = HermesOtelConfig()
    values: Dict[str, Any] = {}
    sources: Dict[str, Dict[str, Any]] = {}
    for f in fields(HermesOtelConfig):
        key, kind = f.name, kinds[f.name]
        src: Dict[str, Any] = {
            "env_var": ENV_PREFIX + key.upper() if kind in SCALAR_KINDS else None
        }
        sources[key] = src
        raw = yaml_data.get(key)
        if raw is not None:
            src["file_raw"] = raw
            coerced = coerce_from_yaml(key, raw, warn=warn)
            if coerced is None:
                src["file_invalid"] = True
            else:
                values[key] = coerced
                src["file_value"] = coerced
                src["source"] = "file"
        if src["env_var"]:
            # A variable 2.0 renamed is still read under its 1.x name.
            raw_env, src["env_var"] = env_with_old_name(src["env_var"])
            if raw_env:
                src["env_raw"] = raw_env
                parsed = _parse_scalar(kind, raw_env, **FIELD_RULES[key])
                if parsed is None:
                    src["env_invalid"] = True
                    if warn:
                        logger.warning(
                            f"[hermes-otel] {src['env_var']}={raw_env!r} is not a valid {kind}; ignoring it"
                        )
                else:
                    values[key] = parsed
                    src["source"] = "env"

    if warn and values.get("global_tags"):
        logger.warning(
            "[hermes-otel] global_tags is deprecated; it is merged into resource_attributes "
            "(which wins on a key conflict). Move the keys there."
        )

    # content_capture and the legacy booleans are kept consistent; record
    # which key decided the others.
    explicit = set(values)
    _reconcile_content_capture(values, warn=warn)
    if "content_capture" in explicit:
        driver: Tuple[str, ...] = ("content_capture",)
        derived = LEGACY_CONTENT_KEYS
    else:
        driver = tuple(k for k in LEGACY_CONTENT_KEYS if k in explicit)
        derived = tuple(k for k in ("content_capture",) + LEGACY_CONTENT_KEYS if k not in explicit)
    if driver:
        for key in derived:
            if key in values:
                sources[key]["source"] = sources[driver[0]].get("source", "default")
                sources[key]["derived_from"] = driver

    cfg = replace(defaults, **values)
    return cfg, {k: FieldSource(**v) for k, v in sources.items()}


def load_config_with_sources(
    path: Optional[Path] = None, *, warn: bool = True
) -> Tuple[HermesOtelConfig, Dict[str, FieldSource]]:
    """:func:`load_config` plus where each field's value came from."""
    yaml_path = path if path is not None else resolve_config_path()
    yaml_data = load_yaml(yaml_path) if yaml_path is not None else {}
    return resolve_fields(normalize_yaml_data(yaml_data, notice=warn), warn=warn)


def load_config(path: Optional[Path] = None) -> HermesOtelConfig:
    """Build a HermesOtelConfig from yaml + env, per-field precedence.

    Args:
        path: Explicit config.yaml location. When omitted the file is resolved
              by :func:`resolve_config_path`.
    """
    return load_config_with_sources(path)[0]


LEGACY_CONTENT_KEYS = ("capture_previews", "capture_full_prompts", "capture_full_responses")


def normalize_temporality(
    value: Any, where: str = "metrics_temporality", *, warn: bool = True
) -> Optional[str]:
    """``cumulative`` / ``delta`` (case-insensitive) or ``None``; anything else warns and is dropped.

    The top-level field goes through :func:`_parse_scalar` with this same
    rule; this is for a backend entry's own ``metrics_temporality``, whose
    warning names the entry.
    """
    if value is None or not str(value).strip():
        return None
    parsed = _parse_scalar("str", value, **FIELD_RULES["metrics_temporality"])
    if parsed is None and warn:
        logger.warning(
            f"[hermes-otel] {where}={value!r} is not one of {'/'.join(VALID_TEMPORALITIES)}; ignoring"
        )
    return parsed


def _reconcile_content_capture(values: Dict[str, Any], *, warn: bool = True) -> None:
    """Keep ``content_capture`` and the three legacy booleans consistent.

    ``content_capture`` (yaml or env) wins; the legacy keys are then derived
    from it and a conflicting legacy value is warned about and dropped.
    Without ``content_capture``, legacy keys set the mode the way they did
    before 1.11: ``capture_previews: false`` is ``off``, either full flag
    ``true`` is ``full``, a full flag explicitly ``false`` (previews on) is
    ``preview``. Nothing set means the default, ``full``.
    """
    legacy = {k: values[k] for k in LEGACY_CONTENT_KEYS if k in values}
    mode = values.get("content_capture")
    if mode is None and legacy:
        if legacy.get("capture_previews") is False:
            mode = "off"
        elif legacy.get("capture_full_prompts") or legacy.get("capture_full_responses"):
            mode = "full"
        else:
            mode = "preview"
    if mode is not None and legacy and "content_capture" not in values and warn:
        logger.warning(
            "[hermes-otel] %s %s deprecated; use content_capture: %s "
            "(off | preview | full) instead",
            ", ".join(sorted(legacy)),
            "is" if len(legacy) == 1 else "are",
            mode,
        )
    if mode is None:
        return
    derived = {
        "off": (False, False, False),
        "preview": (True, False, False),
        "full": (True, True, True),
    }[mode]
    if "content_capture" in values:
        for key, want in zip(LEGACY_CONTENT_KEYS, derived):
            if key in legacy and legacy[key] != want and warn:
                logger.warning(
                    "[hermes-otel] %s=%r conflicts with content_capture: %s; "
                    "content_capture wins",
                    key,
                    legacy[key],
                    mode,
                )
        (
            values["capture_previews"],
            values["capture_full_prompts"],
            values["capture_full_responses"],
        ) = derived
    else:
        values["content_capture"] = mode
        values.setdefault("capture_previews", derived[0])
        if mode == "full":
            # Either flag on means full mode; an explicit false for the other
            # keeps that side as previews (prompts full, responses preview).
            values.setdefault("capture_full_prompts", derived[1])
            values.setdefault("capture_full_responses", derived[2])
        else:
            values["capture_full_prompts"], values["capture_full_responses"] = derived[1:]


def content_mode(cfg: HermesOtelConfig) -> str:
    """The mode the hooks actually apply (see :meth:`HermesOtelConfig.content_mode`)."""
    return cfg.content_mode()


DEFAULT_EXPORT_BATCH_SIZE = 512
FULL_CAPTURE_EXPORT_BATCH_SIZE = 64


def effective_export_batch_size(cfg: HermesOtelConfig) -> int:
    """Spans per OTLP POST: the configured value, else 512, else 64 in full mode.

    A full-capture span carries the whole prompt, so 512 of them in one POST
    can exceed what receivers accept (the OTel Collector's gRPC receiver
    defaults to 4 MiB). Smaller batches keep every export deliverable.
    """
    if cfg.span_batch_max_export_batch_size:
        return int(cfg.span_batch_max_export_batch_size)
    return (
        FULL_CAPTURE_EXPORT_BATCH_SIZE if content_mode(cfg) == "full" else DEFAULT_EXPORT_BATCH_SIZE
    )
