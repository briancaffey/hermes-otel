"""The metric instruments: one table drives instrument creation and
``HermesOTelPlugin.record_metric`` (#95), plus the Views, temporality and
aggregation helpers the metric exporters need (#233).

Split out of ``tracer.py`` in #405.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Dict, FrozenSet, Iterable, List, Optional, Tuple

try:
    import opentelemetry.sdk.metrics  # noqa: F401

    _OTEL_AVAILABLE = True
except ImportError:  # pragma: no cover — plugin is unusable without OTel
    _OTEL_AVAILABLE = False


# One table drives both instrument creation and ``record_metric``: the
# hook-side key, the OTLP name every backend and the local store see, the
# instrument kind, the unit, the description, how the value is applied, and
# whether the instrument is part of the OTel GenAI conventions (gated by
# ``emit_genai_metrics``). The routing decisions that read these fields are
# the spec's own methods (#507): ``enabled`` (the compat-family gate, which
# decides whether the instrument is created at all), ``recorded`` (``enabled``
# plus the GenAI gate), ``exported`` (the exclusive compat mode) and ``apply``
# (the value mode). ``value`` modes: ``one`` adds 1 per call, ``int`` adds
# ``int(value)``, ``float`` adds ``value``, ``record`` records a histogram
# point (as an int when the unit is ``{token}``).


@dataclass(frozen=True)
class InstrumentSpec:
    name: str
    kind: str  # counter | histogram
    unit: str
    description: str
    value: str  # one | int | float | record
    genai: bool = False
    # Explicit histogram bucket boundaries (#233). The SDK default is a
    # millisecond-scale list, wrong for every seconds and token histogram.
    boundaries: Optional[Tuple[float, ...]] = None
    # The labels this instrument may carry; anything else is dropped by a
    # View so a stray attribute can never fan a series out. ``profile`` and
    # the ``common_attributes`` keys are always allowed (added by record_metric).
    labels: Tuple[str, ...] = ()
    # Metric-name compatibility family this instrument belongs to (#485):
    # ``claude_code`` instruments are created and recorded only when
    # ``metric_name_compat`` selects that family; ``compat_of`` names the
    # hook-side key of the ``hermes.*`` instrument they mirror, which the
    # exclusive mode stops exporting.
    compat: str = ""
    compat_of: str = ""
    # A 1.x instrument that 2.0 replaced (name, unit and labels as 1.x had
    # them). It exists only with ``legacy_metric_names: true``, is exported
    # beside its replacement, and never reaches the local store.
    legacy: bool = False

    def enabled(self, config: Any) -> bool:
        """Whether this instrument exists at all under ``config``.

        A compat instrument needs its family switched on (``metric_name_compat``
        is the family's name or ``both``); an instrument named in
        ``disable_metrics`` (#479) never exists; every other instrument always
        does. ``create_instruments`` creates exactly the enabled ones.
        """
        if self.name in disabled_names(config.disable_metrics):
            return False
        if self.legacy and not getattr(config, "legacy_metric_names", False):
            return False
        return not self.compat or config.metric_name_compat in (self.compat, "both")

    def recorded(self, config: Any) -> bool:
        """Whether a point for this instrument is recorded at all under ``config``:
        it is ``enabled`` and, for a GenAI-convention instrument,
        ``emit_genai_metrics`` is on."""
        if self.genai and not config.emit_genai_metrics:
            return False
        return self.enabled(config)

    def exported(self, key: str, config: Any) -> bool:
        """Whether the point reaches the OTLP instrument (the local store is
        not an export). ``key`` is this spec's hook-side key.

        The exclusive compat mode (``metric_name_compat`` set to a family's
        name rather than ``both``) exports each twin instead of the
        ``hermes.*`` instrument it names in ``compat_of``.
        """
        return key not in _replaced_keys(config.metric_name_compat)

    def apply(self, instrument: Any, value: float, attrs: Dict[str, Any]) -> None:
        """Record ``value`` on ``instrument`` the way ``self.value`` says."""
        if self.value == "record":
            instrument.record(int(value) if self.unit == "{token}" else value, attrs)
        elif self.value == "one":
            instrument.add(1, attrs)
        elif self.value == "int":
            instrument.add(int(value), attrs)
        else:
            instrument.add(value, attrs)


@lru_cache(maxsize=None)
def _replaced_keys(compat_mode: str) -> FrozenSet[str]:
    """The hook-side keys whose compat twin in the family ``compat_mode``
    replaces them in the export; empty for ``off`` and ``both``."""
    return frozenset(s.compat_of for s in _INSTRUMENTS.values() if s.compat == compat_mode)


# Bucket boundaries. The seconds/token lists are the ones the OTel GenAI
# conventions specify; the human-timescale list is the spec's
# ``gen_ai.invoke_workflow.duration`` list reused for sessions and approvals.
_B_OP_SECONDS = (
    0.01,
    0.02,
    0.04,
    0.08,
    0.16,
    0.32,
    0.64,
    1.28,
    2.56,
    5.12,
    10.24,
    20.48,
    40.96,
    81.92,
)
_B_TOKENS = (
    1,
    4,
    16,
    64,
    256,
    1024,
    4096,
    16384,
    65536,
    262144,
    1048576,
    4194304,
    16777216,
    67108864,
)
_B_HUMAN_SECONDS = (1, 5, 10, 30, 60, 120, 300, 600, 1800, 3600, 7200)
# The 1.x millisecond buckets, for the ``legacy_metric_names`` instruments.
_B_TOOL_MS = (1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000, 60000)
_B_WAIT_MS = (100, 500, 1000, 5000, 10000, 30000, 60000, 300000, 600000)
_B_RUN_MS = (1000, 5000, 10000, 30000, 60000, 120000, 300000, 600000, 1800000)
_B_SMALL_COUNTS = (1, 2, 4, 8, 16, 32, 64, 128)
_MODEL_LABELS = ("model", "provider")
_GENAI_LABELS = (
    "gen_ai.operation.name",
    "gen_ai.provider.name",
    "gen_ai.request.model",
    "gen_ai.response.model",
)


_INSTRUMENTS: Dict[str, InstrumentSpec] = {
    "span_swept": InstrumentSpec(
        "hermes.span.swept.count",
        "counter",
        "{span}",
        "Child spans the plugin ended on the operation's behalf (#477)",
        "one",
        labels=("span_kind", "reason"),
    ),
    "session_count": InstrumentSpec(
        "hermes.session.count",
        "counter",
        "{session}",
        "Sessions created",
        "one",
        labels=("platform",),
    ),
    "session_turns": InstrumentSpec(
        "hermes.session.turns",
        "histogram",
        "{turn}",
        "Turns per session, recorded when the session is finalized",
        "record",
        boundaries=_B_SMALL_COUNTS,
        labels=("platform", "reason"),
    ),
    "session_duration": InstrumentSpec(
        "hermes.session.duration",
        "histogram",
        "s",
        "Session length from first turn to finalize",
        "record",
        boundaries=_B_HUMAN_SECONDS,
        labels=("platform", "reason"),
    ),
    "active_time": InstrumentSpec(
        "hermes.active_time.total",
        "counter",
        "s",
        "Seconds the agent loop spent working on turns (type=cli); Hermes has no signal for a person's typing time, so type=user is never recorded",
        "float",
        labels=("type", "platform"),
    ),
    "token_usage": InstrumentSpec(
        "hermes.token.usage",
        "counter",
        "{token}",
        "Tokens consumed by type",
        "int",
        labels=_MODEL_LABELS + ("token_type", "query_source"),
    ),
    "prompt_cache_tokens": InstrumentSpec(
        "hermes.prompt_cache.tokens",
        "counter",
        "{token}",
        "Prompt tokens by cache result",
        "int",
        labels=_MODEL_LABELS + ("api_mode", "cache_result"),
    ),
    "prompt_cache_observations": InstrumentSpec(
        "hermes.prompt_cache.observations",
        "counter",
        "{request}",
        "Requests with provider-reported prompt-cache usage",
        "one",
        labels=_MODEL_LABELS + ("api_mode", "cache_result"),
    ),
    "cost_usage": InstrumentSpec(
        "hermes.cost.usage",
        "counter",
        "USD",
        "USD cost per API call, as priced by Hermes (actual or estimated)",
        "float",
        labels=_MODEL_LABELS + ("cost_status", "query_source"),
    ),
    "message_count": InstrumentSpec(
        "hermes.message.count",
        "counter",
        "{message}",
        "Completed assistant messages",
        "one",
        labels=_MODEL_LABELS,
    ),
    "model_usage": InstrumentSpec(
        "hermes.model.usage",
        "counter",
        "{message}",
        "Messages per model and provider",
        "one",
        labels=_MODEL_LABELS + ("query_source",),
    ),
    "auxiliary_count": InstrumentSpec(
        "hermes.auxiliary.count",
        "counter",
        "{request}",
        "Auxiliary LLM provider attempts (titling, compression, MoA, vision, ...) by task",
        "one",
        labels=_MODEL_LABELS + ("aux_task", "status"),
    ),
    "skill_inferred": InstrumentSpec(
        "hermes.skill.inferred",
        "counter",
        "{hit}",
        "Skill-name inference hits on tool spans",
        "one",
        labels=("skill_name", "source"),
    ),
    "subagent_count": InstrumentSpec(
        "hermes.subagent.count",
        "counter",
        "{run}",
        "Delegated sub-agent runs by role and status",
        "one",
        labels=("role", "status", "child_status"),
    ),
    "api_error_count": InstrumentSpec(
        "hermes.api.error.count",
        "counter",
        "{request}",
        "Failed provider API requests by error type / status class",
        "one",
        labels=("error_type", "status_class", "retryable") + _MODEL_LABELS,
    ),
    "retry_count": InstrumentSpec(
        "hermes.retry.count",
        "counter",
        "{attempt}",
        "Provider API retry attempts",
        "int",
        labels=_MODEL_LABELS,
    ),
    "kanban_task_count": InstrumentSpec(
        "hermes.kanban.task.count",
        "counter",
        "{transition}",
        "Kanban board transitions (claimed, spawned, completed, blocked, worker_exited, stale_claim) by board",
        "one",
        labels=("outcome", "board"),
    ),
    "api_time_to_first_chunk": InstrumentSpec(
        "hermes.api.time_to_first_chunk",
        "histogram",
        "s",
        "Streaming API calls: seconds from the call's start (retries included) to the first response chunk, as Hermes measured them",
        "record",
        boundaries=_B_OP_SECONDS,
        labels=_MODEL_LABELS,
    ),
    "command_count": InstrumentSpec(
        "hermes.command.count",
        "counter",
        "{command}",
        "Slash commands run, by Hermes's canonical command name and surface (cli, gateway); never the arguments",
        "one",
        labels=("command", "surface"),
    ),
    "commit_count": InstrumentSpec(
        "hermes.commit.count",
        "counter",
        "{commit}",
        "Successful `git commit` commands run through the terminal tool, by platform and model; never the message or the repository (#478)",
        "one",
        labels=("platform", "model"),
    ),
    "human_input_count": InstrumentSpec(
        "hermes.human_input.count",
        "counter",
        "{request}",
        "Waits on a person (approval, clarify, a password prompt) by Hermes's kind and how they ended",
        "one",
        labels=("kind", "outcome"),
    ),
    "skill_lifecycle_count": InstrumentSpec(
        "hermes.skill.lifecycle.count",
        "counter",
        "{event}",
        "Skill lifecycle facts (created, patched, used, ...) by action and provenance; never the skill name",
        "one",
        labels=("action", "provenance"),
    ),
    "transcription_count": InstrumentSpec(
        "hermes.transcription.count",
        "counter",
        "{request}",
        "Voice transcriptions attempted, by provider, model and source",
        "one",
        labels=("provider", "model", "source"),
    ),
    "kanban_dispatch_count": InstrumentSpec(
        "hermes.kanban.dispatch.count",
        "counter",
        "{tick}",
        "Kanban dispatcher passes by board and outcome (ok, idle, skipped_locked); dry runs are not counted",
        "one",
        labels=("outcome", "board"),
    ),
    "kanban_dispatch_result": InstrumentSpec(
        "hermes.kanban.dispatch.result",
        "counter",
        "{task}",
        "What a dispatcher pass did, by kind (spawned, reclaimed, crashed, auto_blocked, ...): counts only, never task ids",
        "int",
        labels=("kind", "board"),
    ),
    "kanban_task_updated": InstrumentSpec(
        "hermes.kanban.task.updated",
        "counter",
        "{field}",
        "Kanban task-row edits outside claim/complete/block, one point per changed field name (never the value)",
        "one",
        labels=("field", "board"),
    ),
    "approval_count": InstrumentSpec(
        "hermes.approval.count",
        "counter",
        "{prompt}",
        "Human-in-the-loop approval prompts by choice / pattern",
        "one",
        labels=("choice",),
    ),
    "tool_duration_s": InstrumentSpec(
        "gen_ai.execute_tool.duration",
        "histogram",
        "s",
        "Duration of a single tool execution (OTel GenAI convention)",
        "record",
        boundaries=_B_OP_SECONDS,
        labels=("gen_ai.tool.name", "error.type"),
    ),
    "approval_wait_s": InstrumentSpec(
        "hermes.approval.wait.duration",
        "histogram",
        "s",
        "Human / guardian decision wait time on approval prompts",
        "record",
        boundaries=_B_HUMAN_SECONDS,
        labels=("choice",),
    ),
    "subagent_run_s": InstrumentSpec(
        "hermes.subagent.run.duration",
        "histogram",
        "s",
        "Delegated sub-agent wall-clock duration",
        "record",
        boundaries=_B_HUMAN_SECONDS,
        labels=("role",),
    ),
    # The three histograms 2.0 replaced, as 1.x exported them. Off unless
    # ``legacy_metric_names`` is on, so panels and alerts built on the old
    # names keep their data while they are moved to the new ones.
    "tool_duration": InstrumentSpec(
        "hermes.tool.duration",
        "histogram",
        "ms",
        "1.x name of gen_ai.execute_tool.duration; only with legacy_metric_names",
        "record",
        boundaries=_B_TOOL_MS,
        labels=("tool_name", "gen_ai.tool.name"),
        legacy=True,
    ),
    "approval_duration": InstrumentSpec(
        "hermes.approval.duration",
        "histogram",
        "ms",
        "1.x name of hermes.approval.wait.duration; only with legacy_metric_names",
        "record",
        boundaries=_B_WAIT_MS,
        labels=("choice",),
        legacy=True,
    ),
    "subagent_duration": InstrumentSpec(
        "hermes.subagent.duration",
        "histogram",
        "ms",
        "1.x name of hermes.subagent.run.duration; only with legacy_metric_names",
        "record",
        boundaries=_B_RUN_MS,
        labels=("role",),
        legacy=True,
    ),
    # OTel GenAI semantic-convention instruments, emitted alongside the
    # hermes.* ones so generic GenAI dashboards work without per-user config.
    # Units follow the spec: {token} for tokens, s for durations.
    "gen_ai.client.token.usage": InstrumentSpec(
        "gen_ai.client.token.usage",
        "histogram",
        "{token}",
        "Number of tokens used per client (LLM) operation, by type",
        "record",
        genai=True,
        boundaries=_B_TOKENS,
        labels=("gen_ai.token.type",) + _GENAI_LABELS,
    ),
    "gen_ai.client.operation.duration": InstrumentSpec(
        "gen_ai.client.operation.duration",
        "histogram",
        "s",
        "Duration of client (LLM) operations",
        "record",
        genai=True,
        boundaries=_B_OP_SECONDS,
        labels=_GENAI_LABELS + ("error.type",),
    ),
    "gen_ai.client.operation.time_to_first_chunk": InstrumentSpec(
        "gen_ai.client.operation.time_to_first_chunk",
        "histogram",
        "s",
        "Streamed client (LLM) operations: seconds from the call's start to the first response chunk (the one metric NeMo Relay exports)",
        "record",
        genai=True,
        boundaries=_B_OP_SECONDS,
        labels=_GENAI_LABELS,
    ),
    "gen_ai.agent.token.usage": InstrumentSpec(
        "gen_ai.agent.token.usage",
        "histogram",
        "{token}",
        "Tokens used per agent invocation (session/turn rollup), by type",
        "record",
        genai=True,
        boundaries=_B_TOKENS,
        labels=("gen_ai.token.type",) + _GENAI_LABELS,
    ),
    # Claude Code metric-name compatibility (#485): the instruments Claude
    # Code's own telemetry exports (code.claude.com/docs/en/monitoring-usage),
    # with Claude Code's units and label names, so a Grafana / Datadog
    # dashboard built for Claude Code reads Hermes as one more agent. Created
    # only when ``metric_name_compat`` is ``claude_code`` or ``both``; never
    # written to the local store (the plugin's dashboard keeps reading the
    # ``hermes.*`` twins). Units are Claude Code's literal ones (``tokens``,
    # ``USD``, ``s``) because Prometheus-family stores put them in the series
    # name: ``claude_code_token_usage_tokens_total``,
    # ``claude_code_cost_usage_USD_total``, ``claude_code_active_time_seconds_total``.
    # ``query_source`` is shared with Hermes as is (``main`` / ``subagent`` /
    # ``auxiliary`` in both). ``type`` on token.usage is ``input`` (the
    # uncached prompt) / ``output`` / ``cacheRead`` / ``cacheCreation``, never
    # ``reasoning``, so summing every type gives the request's whole count.
    "claude_code.session.count": InstrumentSpec(
        "claude_code.session.count",
        "counter",
        "{session}",
        "Sessions created, as Claude Code's telemetry names it (start_type: fresh, resume)",
        "one",
        labels=("start_type",),
        compat="claude_code",
        compat_of="session_count",
    ),
    "claude_code.token.usage": InstrumentSpec(
        "claude_code.token.usage",
        "counter",
        "tokens",
        "Tokens consumed by type (input, output, cacheRead, cacheCreation), model and query_source, as Claude Code's telemetry names it",
        "int",
        labels=("type", "model", "query_source"),
        compat="claude_code",
        compat_of="token_usage",
    ),
    "claude_code.cost.usage": InstrumentSpec(
        "claude_code.cost.usage",
        "counter",
        "USD",
        "USD cost per API call by model and query_source, as Claude Code's telemetry names it",
        "float",
        labels=("model", "query_source"),
        compat="claude_code",
        compat_of="cost_usage",
    ),
    "claude_code.active_time.total": InstrumentSpec(
        "claude_code.active_time.total",
        "counter",
        "s",
        "Seconds of agent activity by type (cli), as Claude Code's telemetry names it",
        "float",
        labels=("type",),
        compat="claude_code",
        compat_of="active_time",
    ),
}

# Claude Code's standard per-session attribute (``session_id`` once a
# Prometheus store has escaped it). Only the compat instruments may carry it,
# and only with ``metric_name_compat_session_id: true``; every other
# instrument keeps the plugin's rule that a metric never carries an id.
COMPAT_SESSION_LABEL = "session.id"

# Claude Code's standard ``type`` values for ``claude_code.token.usage`` and
# the canonical usage field each one is computed from. ``input`` is the
# uncached part of the prompt (Claude Code reports the API's ``input_tokens``,
# which excludes cache reads and writes), so it is derived in
# ``claude_code_token_types``.
CLAUDE_CODE_TOKEN_TYPES = ("input", "output", "cacheRead", "cacheCreation")


# ``disable_metrics`` (#479). A spelling is the hook-side key (``model_usage``),
# the key with dots (``model.usage``), the OTLP name (``hermes.model.usage``)
# or the OTLP name without its ``hermes.`` prefix; the config stores the OTLP
# name, the one a backend and the metrics reference show. ``all`` is every
# instrument.
DISABLE_ALL = "all"

# Instruments 2.0 replaced, by OTLP name, with the one that replaces each. They
# are exported only with ``legacy_metric_names: true``. A ``disable_metrics``
# entry naming one keeps it off either way, with a notice naming the replacement.
REMOVED_INSTRUMENTS: Dict[str, str] = {
    "hermes.tool.duration": "gen_ai.execute_tool.duration",
    "hermes.subagent.duration": "hermes.subagent.run.duration",
    "hermes.approval.duration": "hermes.approval.wait.duration",
}


def removed_instrument(spelling: str) -> Optional[str]:
    """The OTLP name of a removed instrument that ``spelling`` means (its hook
    key, dotted key, OTLP name or name without ``hermes.``), else ``None``."""
    text = str(spelling).strip().lower()
    for name in REMOVED_INSTRUMENTS:
        short = name[len("hermes.") :]
        if text in (name, short, short.replace(".", "_")):
            return name
    return None


@lru_cache(maxsize=None)
def _spellings() -> Dict[str, str]:
    """Every accepted spelling, lower-cased, to the OTLP name it means."""
    table: Dict[str, str] = {}
    for key, spec in _INSTRUMENTS.items():
        spellings = {key, spec.name}
        if "." not in key:
            spellings.add(key.replace("_", "."))
        if spec.name.startswith("hermes."):
            spellings.add(spec.name[len("hermes.") :])
        for spelling in spellings:
            table[spelling.lower()] = spec.name
    return table


def instrument_name(spelling: str) -> Optional[str]:
    """The OTLP name a ``disable_metrics`` entry means, or ``None`` for an
    unknown spelling (``all`` is returned as is)."""
    text = str(spelling).strip().lower()
    return DISABLE_ALL if text == DISABLE_ALL else _spellings().get(text)


def metric_spellings() -> Dict[str, Tuple[str, ...]]:
    """Per OTLP name, the other ``disable_metrics`` spellings that mean it, in
    instrument order (the config reference lists these)."""
    out: Dict[str, List[str]] = {spec.name: [] for spec in _INSTRUMENTS.values()}
    for spelling, name in _spellings().items():
        if spelling != name:
            out[name].append(spelling)
    return {name: tuple(sorted(spellings)) for name, spellings in out.items()}


@lru_cache(maxsize=None)
def disabled_names(disable_metrics: Tuple[str, ...]) -> FrozenSet[str]:
    """The OTLP names a normalised ``disable_metrics`` tuple switches off:
    every instrument when it holds ``all``."""
    if DISABLE_ALL in disable_metrics:
        return frozenset(s.name for s in _INSTRUMENTS.values())
    return frozenset(disable_metrics)


def claude_code_token_types(totals: Dict[str, int]) -> Dict[str, int]:
    """Claude Code's four token ``type`` values from Hermes's canonical
    totals (``normalize_usage``): the uncached prompt as ``input``, the
    completion as ``output``, cache reads and writes as themselves. The
    ``reasoning`` subset of the output is left out so the four sum to the
    request's whole token count, as they do in Claude Code."""
    prompt = int(totals.get("prompt_tokens", 0) or 0)
    cache_read = int(totals.get("cache_read_tokens", 0) or 0)
    cache_write = int(totals.get("cache_write_tokens", 0) or 0)
    return {
        "input": max(prompt - cache_read - cache_write, 0),
        "output": int(totals.get("completion_tokens", 0) or 0),
        "cacheRead": cache_read,
        "cacheCreation": cache_write,
    }


def metric_views(
    histogram: str = "explicit", common: Iterable[str] = (), disabled: Iterable[str] = ()
) -> List[Any]:
    """One ``View`` per instrument: the label allow-list and, for histograms
    with ``histogram="explicit"``, the bucket boundaries (#233).

    With ``exponential`` the boundaries are left to the readers' preferred
    aggregation (a View's aggregation would override every reader's).
    ``common`` are the ``common_attributes`` keys (#480): ``record_metric``
    puts them on every point, so every allow-list admits them. ``disabled``
    is the config's ``disable_metrics`` (#479): a disabled instrument gets a
    ``DropAggregation`` View instead, so nothing recorded under its name is
    ever exported, whoever records it.
    """
    if not _OTEL_AVAILABLE:
        return []
    from opentelemetry.sdk.metrics.view import (
        DropAggregation,
        ExplicitBucketHistogramAggregation,
        View,
    )

    always = {"profile", *common}
    dropped = disabled_names(tuple(disabled))
    views: List[Any] = []
    for spec in _INSTRUMENTS.values():
        if spec.name in dropped:
            views.append(View(instrument_name=spec.name, aggregation=DropAggregation()))
            continue
        kwargs: Dict[str, Any] = {
            "instrument_name": spec.name,
            "attribute_keys": set(spec.labels) | always,
        }
        if spec.compat:
            # Claude Code puts ``session.id`` on every metric by default; the
            # compat instruments carry it when the user opts in
            # (``metric_name_compat_session_id``), so the View lets it through.
            kwargs["attribute_keys"] |= {COMPAT_SESSION_LABEL}
        if spec.kind == "histogram" and spec.boundaries and histogram != "exponential":
            kwargs["aggregation"] = ExplicitBucketHistogramAggregation(
                boundaries=list(spec.boundaries)
            )
        views.append(View(**kwargs))
    return views


def metric_temporality_map(temporality: Optional[str]) -> Optional[Dict[Any, Any]]:
    """``preferred_temporality`` for an ``OTLPMetricExporter`` (#233).

    ``delta`` follows the OTLP exporter spec's ``delta`` preference: delta for
    counters, histograms and observable counters, cumulative for up-down
    counters and gauges. ``cumulative`` is cumulative for everything. ``None``
    leaves the SDK default (``OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE``
    or cumulative).
    """
    if not temporality or not _OTEL_AVAILABLE:
        return None
    from opentelemetry.sdk.metrics import (
        Counter,
        Histogram,
        ObservableCounter,
        ObservableGauge,
        ObservableUpDownCounter,
        UpDownCounter,
    )
    from opentelemetry.sdk.metrics.export import AggregationTemporality

    delta = AggregationTemporality.DELTA
    cumulative = AggregationTemporality.CUMULATIVE
    if temporality == "delta":
        return {
            Counter: delta,
            Histogram: delta,
            ObservableCounter: delta,
            UpDownCounter: cumulative,
            ObservableUpDownCounter: cumulative,
            ObservableGauge: cumulative,
        }
    return {
        Counter: cumulative,
        Histogram: cumulative,
        ObservableCounter: cumulative,
        UpDownCounter: cumulative,
        ObservableUpDownCounter: cumulative,
        ObservableGauge: cumulative,
    }


def metric_preferred_aggregation(histogram: str) -> Optional[Dict[Any, Any]]:
    """``preferred_aggregation`` for an exporter: exponential histograms on request."""
    if histogram != "exponential" or not _OTEL_AVAILABLE:
        return None
    from opentelemetry.sdk.metrics import Histogram
    from opentelemetry.sdk.metrics.view import ExponentialBucketHistogramAggregation

    return {Histogram: ExponentialBucketHistogramAggregation()}


# Labels whose value space is open (any model slug, tool or skill name, free
# text reason). record_metric folds values past ``metrics_label_limit`` into
# ``other`` because the Python SDK has no cardinality limit of its own.
_CAPPED_LABELS = frozenset(
    {
        "model",
        "gen_ai.request.model",
        "gen_ai.response.model",
        "tool_name",
        "gen_ai.tool.name",
        "skill_name",
        "reason",
        "role",
        "child_status",
        "error_type",
    }
)


# The observable instruments ``host_bridge.HostMetrics._create_instruments``
# registers (semantic-convention names); the docs tests read this instead of
# the source.
HOST_METRIC_NAMES = (
    "process.cpu.utilization",
    "system.cpu.utilization",
    "hw.gpu.utilization",
    "hw.gpu.memory.usage",
    "hw.power",
)
