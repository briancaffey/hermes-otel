"""One normalised shape for a telemetry export, the same for both sides and every source.

An :class:`Export` is what one side (``hermes-otel`` or ``relay``) sent during a
parity run: its spans, its log records and its metric names with label keys,
plus ``meta`` (which config variants were on, how the export was produced).

Three loaders build one:

- :func:`load_fixture`: a committed recording (``parity/fixtures/<date>/``).
- :func:`load_live`: a live experiment directory as ``parity/export.py`` (and the
  2026-12-13 ``experiments/nemo-relay/export_data.py``) writes it.
- :func:`from_sdk_spans`: finished spans from an OTel SDK in-memory exporter, so
  unit tests can score spans the plugin produced without a model or a backend.

Sources and their quirks:

- OpenObserve rows (``*.oo_traces.json``) are the primary span view for both
  sides: OTel span kind, status and parent are exact there, and Relay sends its
  GenAI projection there. OpenObserve replaces the dots of attribute keys with
  underscores; the loader puts dots back from a vocabulary (hermes-otel's
  attribute registry, the Phoenix view of the same export and the Relay keys
  listed below). A key it does not know keeps a best-effort spelling, so checks
  compare keys with :func:`canon` (dots and underscores equal) and never rely on
  the restored spelling.
- Phoenix rows (``*.phoenix.json``) are the OpenInference view
  (:attr:`Export.oi_spans`). For hermes-otel they are the same spans; for Relay
  they are its separate OpenInference projection (other names, other ids).
- Relay's ``full`` OpenObserve projection is kept separately as
  :attr:`Export.full_spans` and :attr:`Export.full_logs` (#754), and included in
  the secret probes without changing the primary GenAI comparison.
- Log records may be a sample (the fixture keeps three per kind); then
  :attr:`Export.log_counts` holds the full count per kind and ``meta`` says
  ``logs_sampled``.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple, Union

OURS = "hermes-otel"
RELAY = "relay"
#: The OpenObserve stream / file-name prefix of each side.
ARMS = {OURS: "hermesotel", RELAY: "nemorelay"}

_OTLP_KINDS = {
    "0": "UNSPECIFIED",
    "1": "INTERNAL",
    "2": "SERVER",
    "3": "CLIENT",
    "4": "PRODUCER",
    "5": "CONSUMER",
}
#: OpenObserve span columns that are not span attributes.
OO_SPAN_COLUMNS = frozenset(
    {
        "_timestamp",
        "_o2_ingest_ts",
        "_scenario",
        "duration",
        "end_time",
        "start_time",
        "events",
        "flags",
        "links",
        "span_id",
        "trace_id",
        "span_kind",
        "span_status",
        "status_code",
        "status_message",
        "operation_name",
        "reference_parent_span_id",
        "reference_parent_trace_id",
        "reference_ref_type",
    }
)
#: OpenObserve log columns that are not record attributes.
OO_LOG_COLUMNS = frozenset(
    {
        "_timestamp",
        "_o2_ingest_ts",
        "body",
        "severity",
        "severity_number",
        "span_id",
        "trace_id",
        "dropped_attributes_count",
        "instrumentation_library_name",
        "instrumentation_library_version",
        "event_name",
        "flags",
    }
)
#: Resource keys OpenObserve writes on log rows without a ``service_`` prefix.
OO_LOG_RESOURCE = (
    "service_",
    "telemetry_sdk_",
    "host_",
    "os_",
    "process_",
    "openinference_project_name",
    "hermes_profile",
)
#: OpenObserve metric columns that are not labels.
OO_METRIC_COLUMNS = frozenset(
    {
        "_timestamp",
        "_o2_ingest_ts",
        "value",
        "__hash__",
        "__name__",
        "__type__",
        "exemplars",
        "le",
        "flag",
        "is_monotonic",
        "aggregation_temporality",
        "start_time",
        "unit",
        "count",
        "sum",
        "min",
        "max",
        "description",
        "metric_type",
    }
)
_METRIC_SUFFIX = re.compile(r"_(bucket|count|sum|min|max)$")

#: Dotted keys Relay sends that hermes-otel's registry does not list.
RELAY_KEYS = (
    "gen_ai.request.max_tokens",
    "gen_ai.response.time_to_first_chunk",
    "gen_ai.response.id",
    "gen_ai.tool.definitions",
    "gen_ai.tool.call.arguments",
    "gen_ai.tool.call.result",
    "gen_ai.tool.call.id",
    "gen_ai.tool.name",
    "gen_ai.agent.name",
    "gen_ai.usage.cost",
    "gen_ai.usage.cost_status",
    "gen_ai.usage.cache_read_input_tokens",
    "error.type",
    "hermes.call_role",
    "hermes.execution_surface",
    "hermes.provider",
    "hermes.relay.runtime_instance",
    "hermes.relay.schema_version",
    "nemo_relay.mark.name",
    "nemo_relay.mark.uuid",
    "nemo_relay.mark.parent_uuid",
    "nemo_relay.session.instance_id",
    "nemo_relay.atof.version",
    "telemetry.sdk.name",
    "telemetry.sdk.language",
    "telemetry.sdk.version",
    "service.name",
    "service.version",
    "service.instance.id",
    "host.arch",
    "os.type",
    "process.pid",
    "openinference.project.name",
    "hermes.profile",
)
#: Multi-word segments kept whole when a key is not in the vocabulary.
_COMPOUND = (
    "gen_ai",
    "nemo_relay",
    "call_role",
    "execution_surface",
    "runtime_instance",
    "schema_version",
    "time_to_first_chunk",
    "max_tokens",
    "input_tokens",
    "output_tokens",
    "total_tokens",
    "finish_reasons",
    "finish_reason",
    "cost_status",
    "query_source",
    "mime_type",
    "session_id",
    "instance_id",
)


def canon(key: str) -> str:
    """The comparison form of an attribute or metric name: dots and underscores are equal."""
    return key.replace(".", "_")


def _vocabulary(extra: Iterable[str] = ()) -> Dict[str, str]:
    names: List[str] = list(RELAY_KEYS)
    try:  # the plugin's own registry; parity also runs without the package importable
        from hermes_otel.semconv import ATTRIBUTE_NAMES

        names.extend(ATTRIBUTE_NAMES)
    except Exception:  # pragma: no cover - only without the package on the path
        pass
    names.extend(extra)
    vocab: Dict[str, str] = {}
    for name in names:
        vocab.setdefault(canon(name), name)
    return vocab


def undot(key: str, vocab: Mapping[str, str]) -> str:
    """Restore the dots OpenObserve replaced; best effort for keys outside ``vocab``."""
    if key in vocab:
        return vocab[key]
    out = key
    holes = {}
    for i, word in enumerate(sorted(_COMPOUND, key=len, reverse=True)):
        if word in out:
            token = f"\x00{i}\x00"
            holes[token] = word
            out = out.replace(word, token)
    out = out.replace("_", ".")
    for token, word in holes.items():
        out = out.replace(token, word)
    return out


def flatten(obj: Any, prefix: str = "") -> Dict[str, Any]:
    """Nested attribute dicts (Phoenix) to dotted keys; lists stay values."""
    out: Dict[str, Any] = {}
    if isinstance(obj, dict) and obj:
        for k, v in obj.items():
            out.update(flatten(v, f"{prefix}{k}."))
    elif prefix:
        out[prefix[:-1]] = obj
    return out


# ── the shape ───────────────────────────────────────────────────────────


@dataclass
class Span:
    span_id: str
    trace_id: str
    name: str
    parent_id: Optional[str] = None
    #: OTel span kind name (INTERNAL, CLIENT, ...); None in a view that has none (Phoenix).
    kind: Optional[str] = None
    #: UNSET, OK or ERROR.
    status: str = "UNSET"
    attributes: Dict[str, Any] = field(default_factory=dict)
    resource: Dict[str, Any] = field(default_factory=dict)
    scenario: Optional[str] = None
    #: Start and end (unix ns), 0 when the source did not say.
    start_ns: int = 0
    end_ns: int = 0

    def attr(self, key: str, default: Any = None) -> Any:
        """The attribute under ``key`` in either spelling (dots or underscores)."""
        if key in self.attributes:
            return self.attributes[key]
        want = canon(key)
        for k, v in self.attributes.items():
            if canon(k) == want:
                return v
        return default

    def has(self, key: str) -> bool:
        return self.attr(key) not in (None, "")

    @property
    def oi_kind(self) -> Optional[str]:
        value = self.attr("openinference.span.kind")
        return str(value).upper() if value else None


@dataclass
class LogRecord:
    #: The event name (hermes-otel ``event_name``) or Relay mark name; None for a plain log line.
    name: Optional[str] = None
    logger: Optional[str] = None
    trace_id: Optional[str] = None
    span_id: Optional[str] = None
    severity: Optional[str] = None
    body: Any = None
    attributes: Dict[str, Any] = field(default_factory=dict)
    #: Unix ns, 0 when the source did not say.
    time_ns: int = 0

    def attr(self, key: str, default: Any = None) -> Any:
        want = canon(key)
        for k, v in self.attributes.items():
            if canon(k) == want:
                return v
        return default

    @property
    def kind(self) -> str:
        """The bucket the fixture's ``log_counts`` use: event or mark name, else the logger."""
        return self.name or self.logger or "?"


@dataclass
class Metric:
    name: str
    #: Label keys seen on its points; None when the source does not say (fixture).
    label_keys: Optional[frozenset] = None
    points: Optional[int] = None


@dataclass
class Export:
    side: str
    source: str
    spans: List[Span] = field(default_factory=list)
    #: The OpenInference view (Phoenix), when the source has one.
    oi_spans: List[Span] = field(default_factory=list)
    logs: List[LogRecord] = field(default_factory=list)
    #: Relay's separate `full` projection (#754), when the source has one.
    full_spans: List[Span] = field(default_factory=list)
    full_logs: List[LogRecord] = field(default_factory=list)
    #: Records per kind (event / mark name, else logger), complete even when ``logs`` is a sample.
    log_counts: Dict[str, int] = field(default_factory=dict)
    #: Keyed by :func:`canon` of the base metric name.
    metrics: Dict[str, Metric] = field(default_factory=dict)
    meta: Dict[str, Any] = field(default_factory=dict)

    def scenarios(self) -> List[str]:
        return sorted({s.scenario for s in self.spans if s.scenario})

    def without(self, scenarios: Iterable[str]) -> "Export":
        """A copy without the spans of ``scenarios`` (known-broken ones)."""
        drop = set(scenarios)
        if not drop:
            return self
        return replace(
            self,
            spans=[s for s in self.spans if s.scenario not in drop],
            oi_spans=[s for s in self.oi_spans if s.scenario not in drop],
            full_spans=[s for s in self.full_spans if s.scenario not in drop],
        )

    def text(self) -> str:
        """Everything the export carries as one string (for secret probes)."""
        parts = [json.dumps(s.attributes, default=str, ensure_ascii=False) for s in self.spans]
        parts += [json.dumps(s.attributes, default=str, ensure_ascii=False) for s in self.oi_spans]
        parts += [
            json.dumps(s.attributes, default=str, ensure_ascii=False) for s in self.full_spans
        ]
        parts += [
            json.dumps([r.body, r.attributes], default=str, ensure_ascii=False) for r in self.logs
        ]
        parts += [
            json.dumps([r.body, r.attributes], default=str, ensure_ascii=False)
            for r in self.full_logs
        ]
        return "\n".join(parts)


# ── row converters ──────────────────────────────────────────────────────


def _kind_name(raw: Any) -> Optional[str]:
    if raw is None or raw == "":
        return None
    text = str(raw).upper()
    if text in _OTLP_KINDS:
        return _OTLP_KINDS[text]
    text = text.replace("SPAN_KIND_", "").replace("SPANKIND.", "")
    return text or None


def _status_name(raw: Any) -> str:
    text = str(raw or "UNSET").upper().replace("STATUS_CODE_", "")
    return text if text in ("OK", "ERROR") else "UNSET"


#: Span attributes that say the sender reported token usage. A span whose
#: Phoenix row has none of them had no usage when it was sent.
SENT_USAGE_PREFIXES = ("gen_ai.usage.", "llm.token_count.")


def _sent_usage(attrs: Mapping[str, Any]) -> bool:
    return any(str(k).startswith(SENT_USAGE_PREFIXES) for k in attrs)


def span_from_oo(
    row: Mapping[str, Any],
    vocab: Mapping[str, str],
    exact: Optional[Mapping[str, Dict[str, Any]]] = None,
    scenario: Optional[str] = None,
    reference: Optional[Mapping[str, Dict[str, Any]]] = None,
) -> Span:
    """One OpenObserve span row. ``exact`` maps span id to raw dotted attributes when known.

    ``reference`` maps span id to the same span's attributes in Phoenix, for
    either side. OpenObserve fills in ``gen_ai_usage_*_tokens`` on a span sent
    with no usage at all (its own estimate: 5585 input tokens on a provider
    attempt Hermes never reported, 2026-12-13); when Phoenix shows that span
    with neither ``gen_ai.usage.*`` nor ``llm.token_count.*``, those token
    columns are OpenObserve's and are dropped. The ``cost`` / ``cost_status``
    columns OpenObserve adds to every chat span, on both sides, are kept.
    """
    attrs: Dict[str, Any] = {}
    resource: Dict[str, Any] = {}
    for key, value in row.items():
        if key in OO_SPAN_COLUMNS or value is None or value == "":
            continue
        if key.startswith("service_"):
            rkey = "service.name" if key == "service_name" else undot(key[len("service_") :], vocab)
            resource[rkey] = value
        else:
            attrs[undot(key, vocab)] = value
    sent = (reference or {}).get(str(row.get("span_id")))
    if sent is not None and not _sent_usage(sent):
        attrs = {
            k: v
            for k, v in attrs.items()
            if not (k.startswith("gen_ai.usage.") and k.endswith("_tokens"))
        }
    raw = (exact or {}).get(str(row.get("span_id")))
    if raw:
        # Same span in a view with real dotted keys: take its spelling, keep OpenObserve's values.
        by_canon = {canon(k): k for k in raw}
        attrs = {by_canon.get(canon(k), k): v for k, v in attrs.items()}
    return Span(
        span_id=str(row.get("span_id")),
        trace_id=str(row.get("trace_id")),
        name=str(row.get("operation_name")),
        parent_id=row.get("reference_parent_span_id") or None,
        kind=_kind_name(row.get("span_kind")),
        status=_status_name(row.get("span_status")),
        attributes=attrs,
        resource=resource,
        scenario=scenario if scenario is not None else row.get("_scenario"),
        start_ns=_int(row.get("start_time")),
        end_ns=_int(row.get("end_time")),
    )


def _int(value: Any) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def _iso_ns(value: Any) -> int:
    """An ISO-8601 time (Phoenix's ``startTime``) as unix ns; 0 when absent."""
    if not value:
        return 0
    from datetime import datetime

    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return 0
    return int(dt.timestamp() * 1_000_000) * 1000


def span_from_phoenix(row: Mapping[str, Any], scenario: Optional[str] = None) -> Span:
    attrs = flatten(row.get("attributes") or {})
    if "openinference.span.kind" not in attrs and row.get("spanKind"):
        attrs["openinference.span.kind"] = str(row["spanKind"]).upper()
    return Span(
        span_id=str(row.get("spanId")),
        trace_id=str((row.get("trace") or {}).get("traceId")),
        name=str(row.get("name")),
        parent_id=row.get("parentId") or None,
        kind=None,
        status=_status_name(row.get("statusCode")),
        attributes=attrs,
        scenario=scenario if scenario is not None else row.get("_scenario"),
        start_ns=_iso_ns(row.get("startTime")),
        end_ns=_iso_ns(row.get("endTime")),
    )


def log_from_oo(row: Mapping[str, Any], vocab: Mapping[str, str]) -> LogRecord:
    attrs = {}
    for key, value in row.items():
        if key in OO_LOG_COLUMNS or value is None or value == "":
            continue
        if key.startswith(OO_LOG_RESOURCE):
            continue
        attrs[undot(key, vocab)] = value
    return LogRecord(
        name=row.get("event_name") or row.get("nemo_relay_mark_name") or None,
        logger=row.get("instrumentation_library_name") or None,
        trace_id=row.get("trace_id") or None,
        span_id=row.get("span_id") or None,
        severity=row.get("severity") or None,
        body=row.get("body"),
        attributes=attrs,
        time_ns=_int(row.get("_timestamp")) * 1000,
    )


def metric_base(name: str) -> str:
    return _METRIC_SUFFIX.sub("", canon(name))


def metrics_from_names(names: Iterable[str]) -> Dict[str, Metric]:
    out: Dict[str, Metric] = {}
    for name in names:
        base = metric_base(name)
        out.setdefault(base, Metric(name=base))
    return out


def metrics_from_oo(streams: Mapping[str, Sequence[Mapping[str, Any]]]) -> Dict[str, Metric]:
    out: Dict[str, Metric] = {}
    for stream, rows in streams.items():
        base = metric_base(stream)
        labels = set(out[base].label_keys or ()) if base in out else set()
        for row in list(rows)[:500]:
            labels.update(
                k
                for k in row
                if k not in OO_METRIC_COLUMNS
                and not k.startswith(OO_LOG_RESOURCE)
                and not k.startswith("telemetry_")
            )
        points = (out[base].points or 0) if base in out else 0
        out[base] = Metric(name=base, label_keys=frozenset(labels), points=points + len(rows))
    return out


def _count_kinds(logs: Iterable[LogRecord]) -> Dict[str, int]:
    counts: Dict[str, int] = {}
    for record in logs:
        counts[record.kind] = counts.get(record.kind, 0) + 1
    return counts


def _exact_index(phoenix_rows: Sequence[Mapping[str, Any]]) -> Dict[str, Dict[str, Any]]:
    return {str(r.get("spanId")): flatten(r.get("attributes") or {}) for r in phoenix_rows}


def _phoenix_vocab(*row_sets: Sequence[Mapping[str, Any]]) -> List[str]:
    keys = set()
    for rows in row_sets:
        for r in rows:
            keys.update(flatten(r.get("attributes") or {}))
    return sorted(keys)


def _read(path: Path, default: Any) -> Any:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


# ── loaders ─────────────────────────────────────────────────────────────


def load_fixture(directory: Union[str, Path]) -> Tuple[Export, Export]:
    """A committed recording: ``<arm>.oo_traces.json``, ``<arm>.phoenix.json``,
    ``<arm>.logs.sample.json``, ``summary.json`` and ``meta.json``. Returns ``(ours, relay)``."""
    d = Path(directory)
    if not d.is_dir():
        raise FileNotFoundError(f"no fixture directory at {d}")
    summary = _read(d / "summary.json", {})
    meta = dict(_read(d / "meta.json", {}))
    meta.setdefault("logs_sampled", True)
    meta["path"] = str(d)
    phoenix = {side: _read(d / f"{arm}.phoenix.json", []) for side, arm in ARMS.items()}
    vocab = _vocabulary(_phoenix_vocab(*phoenix.values()))
    out = []
    for side, arm in ARMS.items():
        oo_rows = _read(d / f"{arm}.oo_traces.json", [])
        exact = _exact_index(phoenix[side]) if side == OURS else {}
        reference = _exact_index(phoenix[side])
        logs = [log_from_oo(r, vocab) for r in _read(d / f"{arm}.logs.sample.json", [])]
        log_info = summary.get(f"{arm}.logs") or {}
        out.append(
            Export(
                side=side,
                source="fixture",
                spans=[span_from_oo(r, vocab, exact, reference=reference) for r in oo_rows],
                oi_spans=[span_from_phoenix(r) for r in phoenix[side]],
                logs=logs,
                log_counts=dict(log_info.get("kinds") or _count_kinds(logs)),
                metrics=metrics_from_names(summary.get(f"{arm}.metric_streams") or []),
                meta=dict(meta, log_records=log_info.get("records", len(logs))),
            )
        )
    return out[0], out[1]


def scenario_markers(manifest: Mapping[str, Any]) -> List[Tuple[str, str]]:
    """``(marker, scenario)`` pairs from a run manifest, longest marker first."""
    pairs = {}
    for turn in manifest.get("turns") or []:
        mark = str(turn.get("marker") or "").strip(" []")
        if mark:
            pairs[mark] = turn.get("scenario")
    return sorted(pairs.items(), key=lambda p: len(p[0]), reverse=True)


def _tag_by_marker(
    rows: Sequence[Mapping[str, Any]],
    trace_of: Callable[[Mapping[str, Any]], Any],
    markers: Sequence[Tuple[str, str]],
) -> Dict[Any, Optional[str]]:
    by_trace: Dict[Any, List[Mapping[str, Any]]] = {}
    for row in rows:
        by_trace.setdefault(trace_of(row), []).append(row)
    tags: Dict[Any, Optional[str]] = {}
    for trace, members in by_trace.items():
        blob = json.dumps(members, default=str, ensure_ascii=False)
        tags[trace] = next((scen for mark, scen in markers if mark in blob), None)
    return tags


def load_live(directory: Union[str, Path]) -> Tuple[Export, Export]:
    """A live experiment directory: ``data/`` as ``export.py`` writes it, ``manifest.json``
    and ``parity_meta.json``. Traces are tagged with their scenario by the marker in the
    prompt; traces with no marker are kept with ``scenario=None`` (orphans count)."""
    d = Path(directory)
    data = d / "data"
    if not data.is_dir():
        raise FileNotFoundError(f"no export at {data}; run parity/export.py first")
    manifest = _read(d / "manifest.json", {"turns": []})
    markers = scenario_markers(manifest)
    meta = dict(_read(d / "parity_meta.json", {}))
    meta.update(_read(data / "parity_meta.json", {}))
    meta.setdefault("logs_sampled", False)
    meta.setdefault("unmatched_traces_dropped", False)
    meta["path"] = str(d)
    meta["token"] = manifest.get("token")
    phoenix = {side: _read(data / f"phoenix_{arm}.json", []) for side, arm in ARMS.items()}
    full_rows = _read(data / "oo_traces_nemorelay_full.json", [])
    full_log_rows = _read(data / "oo_logs_nemorelay_full.json", [])
    full_keys = sorted({key for row in [*full_rows, *full_log_rows] for key in row})
    vocab = _vocabulary([*_phoenix_vocab(*phoenix.values()), *full_keys])
    out = []
    for side, arm in ARMS.items():
        oo_rows = _read(data / f"oo_traces_{arm}.json", [])
        tags = _tag_by_marker(oo_rows, lambda r: r.get("trace_id"), markers)
        px_tags = _tag_by_marker(
            phoenix[side], lambda r: (r.get("trace") or {}).get("traceId"), markers
        )
        exact = _exact_index(phoenix[side]) if side == OURS else {}
        reference = _exact_index(phoenix[side])
        logs = [log_from_oo(r, vocab) for r in _read(data / f"oo_logs_{arm}.json", [])]
        full_spans: List[Span] = []
        full_logs: List[LogRecord] = []
        if side == RELAY:
            full_tags = _tag_by_marker(full_rows, lambda r: r.get("trace_id"), markers)
            full_spans = [
                span_from_oo(
                    r,
                    vocab,
                    scenario=full_tags.get(r.get("trace_id")) or "",
                )
                for r in full_rows
            ]
            full_logs = [log_from_oo(r, vocab) for r in full_log_rows]
        out.append(
            Export(
                side=side,
                source="live",
                spans=[
                    span_from_oo(
                        r,
                        vocab,
                        exact,
                        scenario=tags.get(r.get("trace_id")) or "",
                        reference=reference,
                    )
                    for r in oo_rows
                ],
                oi_spans=[
                    span_from_phoenix(
                        r, scenario=px_tags.get((r.get("trace") or {}).get("traceId")) or ""
                    )
                    for r in phoenix[side]
                ],
                logs=logs,
                full_spans=full_spans,
                full_logs=full_logs,
                log_counts=_count_kinds(logs),
                metrics=metrics_from_oo(_read(data / f"oo_metrics_{arm}.json", {})),
                meta=dict(meta, log_records=len(logs)),
            )
        )
    for exp in out:  # "" (no marker) is stored as None
        for s in exp.spans + exp.oi_spans + exp.full_spans:
            s.scenario = s.scenario or None
    return out[0], out[1]


def _hex(value: int, width: int) -> str:
    return format(value, f"0{width}x")


def from_sdk_spans(
    spans: Iterable[Any],
    *,
    side: str = OURS,
    scenario: Union[None, str, Callable[[Span], Optional[str]]] = None,
    logs: Optional[Iterable[LogRecord]] = None,
    metrics_data: Any = None,
    meta: Optional[Mapping[str, Any]] = None,
) -> Export:
    """Finished OTel SDK spans (``InMemorySpanExporter.get_finished_spans()``) as an Export.

    ``scenario`` tags every span (a string) or each span (a callable on the
    converted :class:`Span`). ``metrics_data`` is what
    ``InMemoryMetricReader.get_metrics_data()`` returns.
    """
    converted: List[Span] = []
    for sdk in spans:
        ctx = sdk.get_span_context() if hasattr(sdk, "get_span_context") else sdk.context
        parent = sdk.parent
        res = getattr(sdk, "resource", None)
        span = Span(
            span_id=_hex(ctx.span_id, 16),
            trace_id=_hex(ctx.trace_id, 32),
            name=sdk.name,
            parent_id=_hex(parent.span_id, 16) if parent is not None else None,
            kind=sdk.kind.name,
            status=sdk.status.status_code.name,
            attributes=dict(sdk.attributes or {}),
            resource=dict(res.attributes) if res is not None else {},
            start_ns=int(sdk.start_time or 0),
            end_ns=int(sdk.end_time or 0),
        )
        span.scenario = scenario(span) if callable(scenario) else scenario
        converted.append(span)
    metrics: Dict[str, Metric] = {}
    if metrics_data is not None:
        for rm in metrics_data.resource_metrics:
            for sm in rm.scope_metrics:
                for m in sm.metrics:
                    keys = set()
                    points = list(getattr(m.data, "data_points", []) or [])
                    for p in points:
                        keys.update((p.attributes or {}).keys())
                    base = metric_base(m.name)
                    prev = metrics.get(base)
                    if prev is not None:
                        keys |= set(prev.label_keys or ())
                    metrics[base] = Metric(
                        name=m.name, label_keys=frozenset(keys), points=len(points)
                    )
    records = list(logs or [])
    return Export(
        side=side,
        source="memory",
        spans=converted,
        logs=records,
        log_counts=_count_kinds(records),
        metrics=metrics,
        meta=dict(meta or {}),
    )
