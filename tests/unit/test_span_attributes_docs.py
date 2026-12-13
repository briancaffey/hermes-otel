"""span-attributes.md must list every attribute the code sets, and nothing it does not (#96)."""

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
CODE = sorted((REPO_ROOT / "hermes_otel" / "hooks").glob("*.py")) + [
    REPO_ROOT / "hermes_otel" / "tracer.py",
    REPO_ROOT / "hermes_otel" / "pipeline.py",
    # The resource attributes a backend routes by (``required_resource_attributes``).
    REPO_ROOT / "hermes_otel" / "backend_specs.py",
    # Per-session roll-ups the root span carries (cost, auxiliary calls).
    REPO_ROOT / "hermes_otel" / "session_state.py",
    # The sweep marker on children ended on the operation's behalf (#477).
    REPO_ROOT / "hermes_otel" / "span_tracker.py",
]
DOC = REPO_ROOT / "website" / "docs" / "reference" / "span-attributes.md"

_NAME = r"(?:gen_ai|llm|hermes|openinference|traceloop|session|user|error|input|output|tool|correlation|http|service|process|wandb|weave|exception|host|os)\.[a-z_][a-z0-9_.]*"
_QUOTED = re.compile(r'"(' + _NAME + r')"')
_TICKED = re.compile(r"`(" + _NAME + r")`")


# Metric-only literals: instrument names created in tracer.py (documented in
# metrics.md), the one metric-only label, and the host-metric names the live
# store mirrors. ``hermes.retry.count`` and ``hermes.cost.usage`` are both an
# instrument and a span attribute, so they stay.
_DUAL_USE = {"hermes.retry.count", "hermes.cost.usage"}


def _metric_names() -> set:
    """Instrument names are metrics, not span attributes: the instrument table
    plus the host-metrics observables created in ``_create_host_metric_instruments``."""
    from hermes_otel.instruments import _INSTRUMENTS, HOST_METRIC_NAMES

    instruments = {spec.name for spec in _INSTRUMENTS.values()}
    instruments.update(HOST_METRIC_NAMES)
    return (instruments - _DUAL_USE) | {
        "gen_ai.token.type",
        "process.cpu.utilization",
        "system.cpu.utilization",
    }


def _code_attributes() -> set:
    names = set()
    for path in CODE:
        names |= set(_QUOTED.findall(path.read_text(encoding="utf-8")))
    return names - _metric_names()


def _span_names() -> set:
    """2.0 span names (``hermes.turn``, ``hermes.skill`` ...) read like attribute
    names; the page names them, they are not attributes."""
    from hermes_otel import span_names as SN

    return {v for k, v in vars(SN).items() if k.isupper() and isinstance(v, str)}


def _doc_attributes() -> set:
    text = DOC.read_text(encoding="utf-8")
    return set(_TICKED.findall(text)) - _span_names()


def test_every_emitted_attribute_is_documented():
    missing = sorted(_code_attributes() - _doc_attributes())
    assert missing == [], f"add to span-attributes.md: {missing}"


def test_every_documented_attribute_is_emitted():
    phantom = sorted(_doc_attributes() - _code_attributes())
    assert phantom == [], f"span-attributes.md lists attributes the code never sets: {phantom}"
