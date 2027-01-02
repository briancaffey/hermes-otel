"""The parity checks: one function per check id, registered by id.

Every check takes ``(ours, relay)`` (two :class:`parity.model.Export`) and returns
an :class:`Outcome`: ``pass``, ``fail`` or ``skipped``, a one-line reason and the
observed numbers. A check that cannot be evaluated from the export it was given
says ``skipped`` and why; it never passes for lack of data.

Most checks read the export. A few are about the repository rather than a run
(``source="repo"``): whether a config key is accepted, whether a document or
a committed report exists. They probe the working tree the harness runs from.

The check ids are the ones named in the "Parity checks for this issue" list of
issues #727 to #740; ``ISSUE`` on each registration points back to it. Checks
marked ``[session]`` or ``[opt-in]`` need a config variant and are skipped unless
the export's ``meta["variants"]`` says that variant was on.

Span roles. Both span trees are read through :func:`role`, which knows the
2.0 / Relay names and the 1.x hermes-otel names:

========  ===============================  =================================
role      2.0 and Relay                    hermes-otel 1.x
========  ===============================  =================================
session   ``invoke_agent hermes.session``  (none)
turn      ``hermes.turn``                  ``agent``, ``cron``
logical   ``hermes.logical_llm_call``      ``llm.<model>``
provider  ``chat <model>``                 ``api.<model>``
tool      ``execute_tool <tool>``          ``tool.<name>``
extra     ``hermes.skill``/``hermes.approval``  ``skill.*``, ``approval.*``, ``subagent.*``
========  ===============================  =================================
"""

from __future__ import annotations

import contextlib
import json
import logging
import os
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field, fields
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, Iterator, List, NamedTuple, Optional, Set, Tuple

from parity.model import Export, Span, canon
from parity.probes import API_KEY_PROBE, PASSWORD_PROBE

REPO = Path(__file__).resolve().parents[1]
FIXTURES = REPO / "parity" / "fixtures"
REPORTS = REPO / "parity" / "reports"

PASS, FAIL, SKIPPED = "pass", "fail", "skipped"

#: The made-up credentials the ``secret-in-prompt`` scenario sends.
SECRET_SCENARIO = "secret-in-prompt"
#: The tool ``parity/mcp_server.py`` serves; Hermes names it ``mcp__parity__<tool>``.
MCP_TOOL = "parity_receipt"
TTFC_METRIC = "gen_ai_client_operation_time_to_first_chunk"
SESSION_SPAN = "invoke_agent hermes.session"

_NAME_RULES = (
    (re.compile(r"^chat .+$"), "chat <model>"),
    (re.compile(r"^execute_tool .+$"), "execute_tool <tool>"),
    (re.compile(r"^(llm|api)\..+$"), r"\1.<model>"),
    (re.compile(r"^tool\..+$"), "tool.<tool>"),
    (re.compile(r"^skill\..+$"), "skill.<skill>"),
    (re.compile(r"^approval\..+$"), "approval.<pattern>"),
    (re.compile(r"^subagent\..+$"), "subagent.<role>"),
    (re.compile(r"^hermes\.skill .+$"), "hermes.skill <skill>"),
    (re.compile(r"^hermes\.approval .+$"), "hermes.approval <pattern>"),
)
CORE_ROLES = ("session", "turn", "logical", "provider", "tool")
#: Relay's OpenInference projection (issue #729), used when the export has no OpenInference view.
DEFAULT_OI_KINDS = {
    "session": "AGENT",
    "turn": "CHAIN",
    "logical": "CHAIN",
    "provider": "LLM",
    "tool": "TOOL",
}
#: Relay-internal attribute key prefixes, ignored when comparing key sets.
RELAY_INTERNAL = ("hermes_relay_", "nemo_relay_")


# ── results and the registry ────────────────────────────────────────────


class Outcome(NamedTuple):
    status: str
    reason: str
    observed: Dict[str, Any]


def passed(reason: str, **observed: Any) -> Outcome:
    return Outcome(PASS, reason, observed)


def failed(reason: str, **observed: Any) -> Outcome:
    return Outcome(FAIL, reason, observed)


def skipped(reason: str, **observed: Any) -> Outcome:
    return Outcome(SKIPPED, reason, observed)


@dataclass(frozen=True)
class Check:
    id: str
    issue: int
    title: str
    func: Callable[[Export, Export], Outcome]
    #: "export" (reads the two exports) or "repo" (probes the working tree).
    source: str = "export"


@dataclass
class Result:
    id: str
    issue: int
    status: str
    reason: str
    observed: Dict[str, Any] = field(default_factory=dict)
    source: str = "export"

    def to_dict(self) -> Dict[str, Any]:
        return {f.name: getattr(self, f.name) for f in fields(self)}


REGISTRY: Dict[str, Check] = {}


def check(check_id: str, issue: int, title: str, source: str = "export"):
    def register(func: Callable[[Export, Export], Outcome]):
        if check_id in REGISTRY:
            raise ValueError(f"check {check_id} registered twice")
        REGISTRY[check_id] = Check(check_id, issue, title, func, source)
        return func

    return register


def run_check(check_id: str, ours: Export, relay: Export) -> Result:
    chk = REGISTRY[check_id]
    out = chk.func(ours, relay)
    return Result(chk.id, chk.issue, out.status, out.reason, out.observed, chk.source)


def run_all(
    ours: Export,
    relay: Export,
    ids: Optional[Iterable[str]] = None,
    exclude_scenarios: Iterable[str] = (),
) -> List[Result]:
    """Every check (or ``ids``) on the two exports, minus the spans of ``exclude_scenarios``."""
    drop = list(exclude_scenarios)
    ours, relay = ours.without(drop), relay.without(drop)
    return [run_check(cid, ours, relay) for cid in (ids or REGISTRY)]


# ── span helpers ────────────────────────────────────────────────────────


def norm(name: str) -> str:
    """A span name with its model / tool / skill part replaced by a placeholder."""
    for pattern, repl in _NAME_RULES:
        if pattern.match(name):
            return pattern.sub(repl, name)
    return name


def role(span: Span) -> str:
    n = span.name
    if n == SESSION_SPAN:
        return "session"
    if n in ("hermes.turn", "agent", "cron"):
        return "turn"
    if n == "hermes.logical_llm_call" or n.startswith("llm."):
        return "logical"
    if n.startswith(("chat ", "api.")):
        return "provider"
    if n.startswith(("execute_tool ", "tool.")):
        return "tool"
    if n.startswith(("skill.", "approval.", "subagent.", "hermes.skill ", "hermes.approval ")):
        return "extra"
    return "other"


def oi_role(span: Span) -> str:
    """Role in an OpenInference view (Relay's Phoenix names differ from its GenAI ones)."""
    r = role(span)
    if r != "other":
        return r
    by_name = {"hermes.session": "session", "hermes.turn": "turn"}
    if span.name in by_name:
        return by_name[span.name]
    return {"LLM": "provider", "TOOL": "tool"}.get(span.oi_kind or "", "other")


def tool_name(span: Span) -> str:
    for prefix in ("execute_tool ", "tool."):
        if span.name.startswith(prefix):
            return span.name[len(prefix) :]
    return span.name


class Tree:
    """Parent/child index over one export's spans."""

    def __init__(self, spans: List[Span]):
        self.spans = spans
        self.by_id = {s.span_id: s for s in spans}
        self.children: Dict[str, List[Span]] = defaultdict(list)
        for s in spans:
            if s.parent_id:
                self.children[s.parent_id].append(s)

    def parent(self, span: Span) -> Optional[Span]:
        return self.by_id.get(span.parent_id) if span.parent_id else None

    def parent_label(self, span: Span) -> str:
        if not span.parent_id:
            return "<root>"
        p = self.parent(span)
        return norm(p.name) if p is not None else "<outside>"

    def ancestors(self, span: Span) -> Iterator[Span]:
        seen = {span.span_id}
        p = self.parent(span)
        while p is not None and p.span_id not in seen:
            yield p
            seen.add(p.span_id)
            p = self.parent(p)

    def depth(self, span: Span) -> int:
        return 1 + sum(1 for _ in self.ancestors(span))

    def descendants(self, span: Span) -> Iterator[Span]:
        stack = list(self.children.get(span.span_id, ()))
        seen: Set[str] = set()
        while stack:
            s = stack.pop()
            if s.span_id in seen:
                continue
            seen.add(s.span_id)
            yield s
            stack.extend(self.children.get(s.span_id, ()))


def by_scenario(spans: Iterable[Span]) -> Dict[str, List[Span]]:
    out: Dict[str, List[Span]] = defaultdict(list)
    for s in spans:
        if s.scenario:
            out[s.scenario].append(s)
    return out


def variants(exp: Export) -> Dict[str, Any]:
    return dict(exp.meta.get("variants") or {})


def _num(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _count(spans: Iterable[Span], pred: Callable[[Span], bool]) -> int:
    return sum(1 for s in spans if pred(s))


def _of_role(spans: Iterable[Span], *roles: str) -> List[Span]:
    return [s for s in spans if role(s) in roles]


def _no_spans(exp: Export) -> Optional[Outcome]:
    if not exp.spans:
        return skipped(f"the {exp.side} export has no spans")
    return None


# ── tree (#728) ─────────────────────────────────────────────────────────


def edges(exp: Export) -> Set[tuple]:
    tree = Tree(exp.spans)
    return {(norm(s.name), tree.parent_label(s)) for s in exp.spans}


@check("tree.names_match", 728, "Every (span, parent) name edge Relay exports also appears in ours")
def tree_names_match(ours: Export, relay: Export) -> Outcome:
    for exp in (relay, ours):
        if (no := _no_spans(exp)) is not None:
            return no
    # A Relay trace with no turn span is a session Hermes rotated mid-turn
    # (compaction with in_place false): Relay opens a new trace for the child
    # session and hangs its calls off that root. hermes-otel keeps them in
    # the turn they belong to, so those edges are not a shape to copy.
    with_turn = {s.trace_id for s in relay.spans if role(s) == "turn"}
    turnless = [s for s in relay.spans if s.trace_id not in with_turn]
    kept = Export(
        side=relay.side,
        source=relay.source,
        spans=[s for s in relay.spans if s.trace_id in with_turn],
    )
    wanted = {e for e in edges(kept) if e[1] != "<outside>"}
    have = edges(ours)
    missing = sorted(wanted - have)
    obs = dict(
        relay_edges=len(wanted),
        present=len(wanted) - len(missing),
        missing=[f"{c} <- {p}" for c, p in missing],
        relay_turnless_traces=len({s.trace_id for s in turnless}),
    )
    if missing:
        return failed(f"{len(wanted) - len(missing)} of {len(wanted)} Relay edges present", **obs)
    return passed(f"all {len(wanted)} Relay edges present", **obs)


def _eligible(ours: Export, relay: Export) -> Dict[str, tuple]:
    """Scenarios in both exports where ours has no hermes-otel-only spans."""
    o, r = by_scenario(ours.spans), by_scenario(relay.spans)
    return {
        sid: (o[sid], r[sid])
        for sid in sorted(set(o) & set(r))
        if not any(role(s) == "extra" for s in o[sid])
    }


def _inside_child_turn(tree: Tree, span: Span) -> bool:
    """True for a span below a delegated sub-agent's turn (two turns above it).

    Relay records a sub-agent as a child session and turn and nothing under
    that turn (#734); hermes-otel keeps the child's model calls and tools
    there. Those extra levels are the superset, not a different shape, so the
    depth comparison leaves them out.
    """
    return sum(1 for p in tree.ancestors(span) if role(p) == "turn") >= 2


@check(
    "tree.depth_match", 728, "Tree depth equals Relay's in scenarios without hermes-otel-only spans"
)
def tree_depth_match(ours: Export, relay: Export) -> Outcome:
    eligible = _eligible(ours, relay)
    if not eligible:
        return skipped("no scenario in both exports without hermes-otel-only spans")
    ot, rt = Tree(ours.spans), Tree(relay.spans)

    def deepest(tree: Tree, spans: List[Span]) -> int:
        return max(tree.depth(s) for s in spans if not _inside_child_turn(tree, s))

    depths = {sid: (deepest(ot, o), deepest(rt, r)) for sid, (o, r) in eligible.items()}
    bad = {sid: list(d) for sid, d in depths.items() if d[0] != d[1]}
    obs = dict(scenarios=len(depths), equal=len(depths) - len(bad), ours_vs_relay=bad)
    if bad:
        sample = next(iter(bad.values()))
        return failed(
            f"depth differs in {len(bad)} of {len(depths)} scenarios (e.g. {sample[0]} vs {sample[1]})",
            **obs,
        )
    return passed(f"depth equal in all {len(depths)} scenarios", **obs)


@check(
    "tree.span_count_per_turn",
    728,
    "Spans per turn at least Relay's, scenarios without hermes-otel-only spans",
)
def tree_span_count_per_turn(ours: Export, relay: Export) -> Outcome:
    eligible = _eligible(ours, relay)
    if not eligible:
        return skipped("no scenario in both exports without hermes-otel-only spans")
    rows, short, no_turn = {}, {}, []
    for sid, (o, r) in eligible.items():
        ot, rt = len(_of_role(o, "turn")), len(_of_role(r, "turn"))
        if not ot or not rt:
            no_turn.append(sid)
            continue
        per = (round(len(o) / ot, 2), round(len(r) / rt, 2))
        rows[sid] = list(per)
        if per[0] < per[1]:
            short[sid] = list(per)
    obs = dict(scenarios=len(rows), short=short, no_turn_span=no_turn)
    if not rows:
        return skipped("no eligible scenario has a turn span on both sides", **obs)
    if short:
        sid, per = next(iter(short.items()))
        return failed(
            f"fewer spans per turn in {len(short)} of {len(rows)} scenarios ({sid}: {per[0]} vs {per[1]})",
            **obs,
        )
    return passed(f"spans per turn >= Relay's in all {len(rows)} scenarios", **obs)


@check(
    "tree.tools_under_turn", 728, "Tool spans are children of a span named hermes.turn, as in Relay"
)
def tree_tools_under_turn(ours: Export, relay: Export) -> Outcome:
    tools = _of_role(ours.spans, "tool")
    if not tools:
        return skipped("no tool spans in our export")
    tree = Tree(ours.spans)
    parents = Counter(tree.parent_label(s) for s in tools)
    good = parents.get("hermes.turn", 0)
    obs = dict(tool_spans=len(tools), under_hermes_turn=good, parents=dict(parents))
    if good == len(tools):
        return passed(f"all {len(tools)} tool spans under hermes.turn", **obs)
    return failed(f"{good} of {len(tools)} tool spans under hermes.turn", **obs)


# ── kinds and status (#729) ─────────────────────────────────────────────


@check("kind.client_on_provider_calls", 729, "Provider-call spans are CLIENT; no other span is")
def kind_client_on_provider_calls(ours: Export, relay: Export) -> Outcome:
    calls = _of_role(ours.spans, "provider")
    if not calls:
        return skipped("no provider-call spans in our export")
    if all(s.kind is None for s in ours.spans):
        return skipped("this export does not record the OTel span kind")
    client = _count(calls, lambda s: s.kind == "CLIENT")
    other_client = _count(ours.spans, lambda s: role(s) != "provider" and s.kind == "CLIENT")
    relay_calls = _of_role(relay.spans, "provider")
    obs = dict(
        provider_spans=len(calls),
        client=client,
        other_spans_client=other_client,
        relay_provider_spans=len(relay_calls),
        relay_client=_count(relay_calls, lambda s: s.kind == "CLIENT"),
    )
    if client == len(calls) and not other_client:
        return passed(f"{client} of {len(calls)} provider-call spans CLIENT", **obs)
    extra = f", {other_client} other spans CLIENT" if other_client else ""
    return failed(f"{client} of {len(calls)} provider-call spans CLIENT{extra}", **obs)


@check(
    "kind.openinference_kinds_match",
    729,
    "openinference.span.kind per role matches Relay's projection",
)
def kind_openinference_kinds_match(ours: Export, relay: Export) -> Outcome:
    if (no := _no_spans(ours)) is not None:
        return no
    expected: Dict[str, Set[str]] = defaultdict(set)
    for s in relay.oi_spans:
        r = oi_role(s)
        if r in CORE_ROLES and s.oi_kind:
            expected[r].add(s.oi_kind)
    basis = "Relay's OpenInference export"
    if not expected:
        expected = defaultdict(set, {k: {v} for k, v in DEFAULT_OI_KINDS.items()})
        basis = "the documented projection (no Relay OpenInference view in this export)"
    ours_kinds: Dict[str, Counter] = defaultdict(Counter)
    for s in ours.spans:
        r = role(s)
        if r in CORE_ROLES:
            ours_kinds[r][s.oi_kind or "none"] += 1
    missing = sorted(r for r in expected if r not in ours_kinds)
    wrong = {r: dict(c) for r, c in ours_kinds.items() if r in expected and set(c) - expected[r]}
    obs = dict(
        basis=basis,
        expected={r: sorted(k) for r, k in sorted(expected.items())},
        ours={r: dict(c) for r, c in sorted(ours_kinds.items())},
        roles_missing=missing,
        roles_wrong=sorted(wrong),
    )
    if missing or wrong:
        parts = []
        if wrong:
            parts.append(f"wrong kind on {', '.join(sorted(wrong))}")
        if missing:
            parts.append(f"no {', '.join(missing)} span")
        return failed("; ".join(parts), **obs)
    return passed(f"kinds match on {len(expected)} roles", **obs)


@check("status.never_unset", 729, "Every span of ours has status OK or ERROR")
def status_never_unset(ours: Export, relay: Export) -> Outcome:
    if (no := _no_spans(ours)) is not None:
        return no
    unset = _count(ours.spans, lambda s: s.status == "UNSET")
    obs = dict(
        spans=len(ours.spans),
        unset=unset,
        relay_spans=len(relay.spans),
        relay_unset=_count(relay.spans, lambda s: s.status == "UNSET"),
    )
    if unset:
        return failed(f"{unset} of {len(ours.spans)} spans UNSET", **obs)
    return passed(f"0 of {len(ours.spans)} spans UNSET", **obs)


# ── tools (#730) ────────────────────────────────────────────────────────


@check("tool.name_match", 730, "Relay's execute_tool <tool> spans appear by the same name in ours")
def tool_name_match(ours: Export, relay: Export) -> Outcome:
    r_by = {
        sid: {s.name for s in spans if s.name.startswith("execute_tool ")}
        for sid, spans in by_scenario(relay.spans).items()
    }
    o_by = {sid: {s.name for s in spans} for sid, spans in by_scenario(ours.spans).items()}
    wanted = {(sid, n) for sid, names in r_by.items() if sid in o_by for n in names}
    if not wanted:
        return skipped("no Relay execute_tool span in a scenario both exports recorded")
    missing = sorted(f"{sid}: {n}" for sid, n in wanted if n not in o_by[sid])
    obs = dict(
        relay_tool_names=len(wanted), present=len(wanted) - len(missing), missing=missing[:20]
    )
    if missing:
        return failed(
            f"{len(wanted) - len(missing)} of {len(wanted)} Relay tool span names present", **obs
        )
    return passed(f"all {len(wanted)} Relay tool span names present", **obs)


@check("tool.parent_is_turn", 730, "Every tool span's parent is the turn span")
def tool_parent_is_turn(ours: Export, relay: Export) -> Outcome:
    tools = _of_role(ours.spans, "tool")
    if not tools:
        return skipped("no tool spans in our export")
    tree = Tree(ours.spans)
    roles = Counter(role(p) if (p := tree.parent(s)) is not None else "none" for s in tools)
    good = roles.get("turn", 0)
    obs = dict(tool_spans=len(tools), parent_is_turn=good, parent_roles=dict(roles))
    if good == len(tools):
        return passed(f"{good} of {len(tools)} tool spans have the turn as parent", **obs)
    return failed(f"{good} of {len(tools)} tool spans have the turn as parent", **obs)


@check("tool.error_marked", 730, "A failing tool call's span has status ERROR")
def tool_error_marked(ours: Export, relay: Export) -> Outcome:
    o = by_scenario(ours.spans).get("tool-error")
    if not o:
        return skipped("scenario tool-error not in our export")
    tools = _of_role(o, "tool")
    errors = _count(tools, lambda s: s.status == "ERROR")
    r_tools = _of_role(by_scenario(relay.spans).get("tool-error", []), "tool")
    obs = dict(
        tool_spans=len(tools),
        error=errors,
        relay_tool_spans=len(r_tools),
        relay_error=_count(r_tools, lambda s: s.status == "ERROR"),
    )
    if errors:
        return passed(f"{errors} of {len(tools)} tool spans ERROR in tool-error", **obs)
    return failed(f"0 of {len(tools)} tool spans ERROR in tool-error", **obs)


@check("tool.parallel_siblings", 730, "Parallel tool calls are siblings under the turn")
def tool_parallel_siblings(ours: Export, relay: Export) -> Outcome:
    o = by_scenario(ours.spans).get("parallel-tools")
    if not o:
        return skipped("scenario parallel-tools not in our export")
    tools = _of_role(o, "tool")
    if len(tools) < 2:
        return skipped(f"the model issued {len(tools)} tool call(s) in parallel-tools")
    tree = Tree(ours.spans)
    per_trace: Dict[str, Set[str]] = defaultdict(set)
    for s in tools:
        per_trace[s.trace_id].add(s.parent_id or "")
    parent_roles = Counter(role(p) if (p := tree.parent(s)) is not None else "none" for s in tools)
    one_parent = all(len(p) == 1 for p in per_trace.values())
    obs = dict(
        tool_spans=len(tools), one_parent_per_trace=one_parent, parent_roles=dict(parent_roles)
    )
    if one_parent and set(parent_roles) == {"turn"}:
        return passed(f"{len(tools)} tool spans share the turn as parent", **obs)
    why = "share one parent" if one_parent else "are split across parents"
    return failed(f"{len(tools)} tool spans {why}, parent roles {dict(parent_roles)}", **obs)


# ── identifying attributes (#731) ───────────────────────────────────────


def _values(spans: Iterable[Span], key: str) -> Set[str]:
    return {str(s.attr(key)) for s in spans if s.has(key)}


@check(
    "attrs.call_role_values",
    731,
    "hermes.call_role on every logical call, with every value Relay used",
)
def attrs_call_role_values(ours: Export, relay: Export) -> Outcome:
    r_vals = _values(relay.spans, "hermes.call_role")
    if not r_vals:
        return skipped("Relay sent no hermes.call_role")
    o_vals = _values(ours.spans, "hermes.call_role")
    logical = _of_role(ours.spans, "logical")
    without = _count(logical, lambda s: not s.has("hermes.call_role"))
    missing = sorted(r_vals - o_vals)
    obs = dict(
        relay_values=sorted(r_vals),
        ours_values=sorted(o_vals),
        missing=missing,
        logical_spans=len(logical),
        logical_without=without,
    )
    if missing or without or not logical:
        return failed(
            f"{len(r_vals) - len(missing)} of {len(r_vals)} Relay values seen; "
            f"{len(logical) - without} of {len(logical)} logical calls carry one",
            **obs,
        )
    return passed(f"all {len(r_vals)} Relay values seen; every logical call carries one", **obs)


@check(
    "attrs.execution_surface_values",
    731,
    "hermes.execution_surface values per scenario include Relay's",
)
def attrs_execution_surface_values(ours: Export, relay: Export) -> Outcome:
    r_by = {
        sid: _values(sp, "hermes.execution_surface") for sid, sp in by_scenario(relay.spans).items()
    }
    o_by = {
        sid: _values(sp, "hermes.execution_surface") for sid, sp in by_scenario(ours.spans).items()
    }
    pairs = {sid: v for sid, v in r_by.items() if v and sid in o_by}
    if not pairs:
        return skipped("Relay sent no hermes.execution_surface in a scenario both exports recorded")
    short = {sid: sorted(v - o_by[sid]) for sid, v in pairs.items() if v - o_by[sid]}
    obs = dict(
        scenarios=len(pairs),
        relay_values=sorted(set().union(*pairs.values())),
        ours_values=sorted(set().union(*o_by.values())),
        missing=short,
    )
    if short:
        return failed(f"Relay's surfaces missing in {len(short)} of {len(pairs)} scenarios", **obs)
    return passed(f"Relay's surfaces present in all {len(pairs)} scenarios", **obs)


@check("attrs.provider_present", 731, "Every provider-call span carries hermes.provider")
def attrs_provider_present(ours: Export, relay: Export) -> Outcome:
    calls = _of_role(ours.spans, "provider")
    if not calls:
        return skipped("no provider-call spans in our export")
    have = _count(calls, lambda s: s.has("hermes.provider"))
    obs = dict(
        provider_spans=len(calls),
        with_hermes_provider=have,
        values=sorted(_values(calls, "hermes.provider")),
        gen_ai_provider_name=sorted(_values(calls, "gen_ai.provider.name")),
        relay_gen_ai_provider_name=sorted(
            _values(_of_role(relay.spans, "provider"), "gen_ai.provider.name")
        ),
    )
    if have == len(calls):
        return passed(f"{have} of {len(calls)} provider-call spans carry hermes.provider", **obs)
    return failed(f"{have} of {len(calls)} provider-call spans carry hermes.provider", **obs)


#: Relay's ``gen_ai.agent.name`` on every session span: the span's name, not the agent's.
RELAY_AGENT_NAME = "hermes.session"


@check(
    "attrs.session_agent_name",
    728,
    "Top-level session spans name the agent in gen_ai.agent.name (Relay's hermes.session differs on purpose)",
)
def attrs_session_agent_name(ours: Export, relay: Export) -> Outcome:
    """Relay sets ``gen_ai.agent.name=hermes.session``, the span name. Ours keeps
    the agent's real name (the host's ``agent_name``, else the named profile,
    else ``hermes-agent``) on purpose: it is what the GenAI convention means
    and what Weave and the dashboards group by. The check passes on a real
    name and fails on a missing one or on Relay's value."""
    tops = [s for s in ours.spans if role(s) == "session" and not s.parent_id]
    if not tops:
        return skipped("no top-level session spans in our export")
    names = Counter(str(s.attr("gen_ai.agent.name") or "") for s in tops)
    relay_names = sorted(
        {
            str(s.attr("gen_ai.agent.name"))
            for s in relay.spans
            if role(s) == "session" and s.attr("gen_ai.agent.name")
        }
    )
    obs = dict(ours=dict(names), relay=relay_names, sessions=len(tops))
    bad = names.get("", 0) + names.get(RELAY_AGENT_NAME, 0)
    if bad:
        return failed(f"{bad} of {len(tops)} session spans without a real agent name", **obs)
    return passed(
        f"{len(tops)} session spans name the agent ({', '.join(sorted(names))}); Relay sets "
        f"{RELAY_AGENT_NAME!r}, which ours does not copy on purpose",
        **obs,
    )


# ── provider-call attributes (#732) ─────────────────────────────────────


@check(
    "attrs.chat_keys_superset",
    732,
    "Our provider-call spans carry every attribute key of Relay's chat spans",
)
def attrs_chat_keys_superset(ours: Export, relay: Export) -> Outcome:
    r_calls = _of_role(relay.spans, "provider")
    if not r_calls:
        return skipped("no Relay chat spans")
    calls = _of_role(ours.spans, "provider")
    if not calls:
        return failed("no provider-call spans in our export", relay_keys=0)
    r_keys = {canon(k): k for s in r_calls for k in s.attributes}
    r_keys = {c: k for c, k in r_keys.items() if not c.startswith(RELAY_INTERNAL)}
    o_keys = {canon(k) for s in calls for k in s.attributes}
    absent = sorted(r_keys[c] for c in set(r_keys) - o_keys)
    missing = [k for k in absent if canon(k) not in _HOOK_GAP_KEYS]
    gaps = {k: HOOK_GAPS[_HOOK_GAP_KEYS[canon(k)]] for k in absent if k not in missing}
    obs = dict(relay_keys=len(r_keys), ours_keys=len(o_keys), missing=missing, hook_gaps=gaps)
    if missing:
        return failed(
            f"{len(missing)} of {len(r_keys)} Relay chat keys missing: {', '.join(missing)}", **obs
        )
    if gaps:
        return passed(
            f"all {len(r_keys)} Relay chat keys present but {', '.join(gaps)}, "
            "which Hermes's hooks do not report",
            **obs,
        )
    return passed(f"all {len(r_keys)} Relay chat keys present", **obs)


#: Relay ``chat`` keys hermes-otel cannot send because no Hermes hook carries the
#: value (Relay reads the provider response itself, in its request middleware).
#: Each is reported by ``attrs.chat_keys_superset``, never silently dropped.
HOOK_GAPS: Dict[str, str] = {
    "gen_ai.response.id": (
        "post_api_request and post_auxiliary_call carry no provider response id "
        "(hermes-agent 1.0); Relay sets it on non-streamed calls from the raw response"
    ),
}
_HOOK_GAP_KEYS = {canon(k): k for k in HOOK_GAPS}


def _key_coverage(ours: Export, relay: Export, key: str, what: str) -> Outcome:
    r_by = by_scenario(_of_role(relay.spans, "provider"))
    o_by = by_scenario(_of_role(ours.spans, "provider"))
    rows = {}
    for sid, r in r_by.items():
        rn = _count(r, lambda s: s.has(key))
        if rn and sid in o_by:
            rows[sid] = [_count(o_by[sid], lambda s: s.has(key)), rn]
    if not rows:
        return skipped(f"Relay sent no {key} in a scenario both exports recorded")
    short = {sid: v for sid, v in rows.items() if v[0] < v[1]}
    ours_total = sum(v[0] for v in rows.values())
    relay_total = sum(v[1] for v in rows.values())
    obs = dict(key=key, ours=ours_total, relay=relay_total, scenarios=len(rows), short=short)
    if short:
        return failed(f"{what} on {ours_total} provider calls against Relay's {relay_total}", **obs)
    return passed(f"{what} on {ours_total} provider calls (Relay {relay_total})", **obs)


@check(
    "attrs.tool_definitions",
    732,
    "gen_ai.tool.definitions on provider calls (content_capture: full)",
)
def attrs_tool_definitions(ours: Export, relay: Export) -> Outcome:
    capture = variants(ours).get("content_capture")
    if capture is not None and capture != "full":
        return skipped(f"content_capture was {capture!r}; tool definitions need 'full'")
    return _key_coverage(ours, relay, "gen_ai.tool.definitions", "tool definitions")


@check("attrs.max_tokens", 732, "gen_ai.request.max_tokens wherever Relay has it")
def attrs_max_tokens(ours: Export, relay: Export) -> Outcome:
    return _key_coverage(ours, relay, "gen_ai.request.max_tokens", "max_tokens")


@check("attrs.ttfc_on_span", 732, "gen_ai.response.time_to_first_chunk on the provider-call span")
def attrs_ttfc_on_span(ours: Export, relay: Export) -> Outcome:
    return _key_coverage(ours, relay, "gen_ai.response.time_to_first_chunk", "time to first chunk")


# ── auxiliary calls (#733) ──────────────────────────────────────────────


@check("aux.no_orphan_traces", 733, "No trace of ours is rooted at a model call")
def aux_no_orphan_traces(ours: Export, relay: Export) -> Outcome:
    if ours.meta.get("unmatched_traces_dropped"):
        return skipped(
            "this export kept only traces matched to a scenario; orphan traces were dropped"
        )
    if (no := _no_spans(ours)) is not None:
        return no
    traces: Dict[str, List[Span]] = defaultdict(list)
    for s in ours.spans:
        traces[s.trace_id].append(s)
    orphans = []
    for tid, spans in traces.items():
        roots = [s for s in spans if not s.parent_id]
        if roots and all(role(s) in ("logical", "provider") for s in roots):
            orphans.append({"trace": tid[:12], "root": roots[0].name, "spans": len(spans)})
    obs = dict(traces=len(traces), orphan_traces=len(orphans), orphans=orphans[:10])
    if orphans:
        return failed(f"{len(orphans)} of {len(traces)} traces rooted at a model call", **obs)
    return passed(f"0 of {len(traces)} traces rooted at a model call", **obs)


def _aux_task(span: Span) -> Optional[str]:
    task = span.attr("hermes.auxiliary.task")
    if task:
        return str(task)
    cr = str(span.attr("hermes.call_role") or "")
    return cr.split(":", 1)[1] if cr.startswith("auxiliary:") else None


@check("aux.call_role_set", 733, "Auxiliary calls carry hermes.call_role = auxiliary:<task>")
def aux_call_role_set(ours: Export, relay: Export) -> Outcome:
    tree = Tree(ours.spans)
    aux = [s for s in _of_role(ours.spans, "provider", "logical") if _aux_task(s)]
    # One unit per call: a provider span whose logical parent is also listed is counted once.
    ids = {s.span_id for s in aux}
    units = [s for s in aux if not (s.parent_id in ids and role(s) == "provider")]
    if not units:
        return skipped("no auxiliary model calls in our export")
    good = 0
    for s in units:
        want = f"auxiliary:{_aux_task(s)}"
        chain = [s] + [p for p in tree.ancestors(s) if role(p) == "logical"][:1]
        if any(str(x.attr("hermes.call_role") or "") == want for x in chain):
            good += 1
    obs = dict(
        aux_calls=len(units),
        with_call_role=good,
        tasks=dict(Counter(_aux_task(s) for s in units)),
        relay_aux_calls=_count(
            relay.spans, lambda s: str(s.attr("hermes.call_role") or "").startswith("auxiliary:")
        ),
    )
    if good == len(units):
        return passed(f"{good} of {len(units)} auxiliary calls carry their call role", **obs)
    return failed(f"{good} of {len(units)} auxiliary calls carry their call role", **obs)


# ── tokens per scenario (#754) ──────────────────────────────────────────


@check(
    "tokens.per_scenario_ge_relay",
    754,
    "In every scenario both sides recorded, our provider-call tokens are at least Relay's",
)
def tokens_per_scenario_ge_relay(ours: Export, relay: Export) -> Outcome:
    o_by, r_by = by_scenario(ours.spans), by_scenario(relay.spans)
    both = sorted(set(o_by) & set(r_by))
    if not both:
        return skipped("no scenario on both sides")
    per = {sid: [_tokens(o_by[sid]), _tokens(r_by[sid])] for sid in both}
    short = {sid: v for sid, v in per.items() if v[0] < v[1]}
    equal = sorted(sid for sid, v in per.items() if v[0] == v[1])
    obs = dict(
        scenarios=len(both),
        equal=len(equal),
        more=len(both) - len(equal) - len(short),
        short=short,
        ours_vs_relay=per,
    )
    if short:
        return failed(f"fewer tokens than Relay in {len(short)} of {len(both)} scenarios", **obs)
    return passed(f"tokens >= Relay's in all {len(both)} scenarios ({len(equal)} equal)", **obs)


# ── coverage of the scenarios the first run did not reach (#754) ───────

APPROVAL_SCENARIOS = ("approval-deny", "approval-once")
COMPACTION_SCENARIO = "compaction"


def _both_sides(ours: Export, relay: Export, scenario: str) -> tuple:
    return by_scenario(ours.spans).get(scenario, []), by_scenario(relay.spans).get(scenario, [])


@check(
    "coverage.approval_compared",
    754,
    "Both approval scenarios reached an approval prompt and both sides recorded the turn",
)
def coverage_approval_compared(ours: Export, relay: Export) -> Outcome:
    per: Dict[str, Any] = {}
    for sid in APPROVAL_SCENARIOS:
        o, r = _both_sides(ours, relay, sid)
        if not o and not r:
            per[sid] = None
            continue
        approvals = [s for s in o if s.name.startswith(("hermes.approval", "approval."))]
        per[sid] = dict(
            ours_spans=len(o),
            relay_spans=len(r),
            approval_spans=len(approvals),
            choices=sorted({str(s.attr("hermes.approval.choice") or "") for s in approvals}),
            relay_tools=sorted({norm(s.name) for s in r if role(s) == "tool"}),
        )
    if all(v is None for v in per.values()):
        return skipped("no approval scenario in this export (not run, or known broken)")
    bad = [
        sid
        for sid, v in per.items()
        if v is None or not v["ours_spans"] or not v["relay_spans"] or not v["approval_spans"]
    ]
    if bad:
        return failed(f"not compared: {', '.join(bad)}", per_scenario=per)
    return passed(f"{len(per)} approval scenarios compared", per_scenario=per)


@check(
    "coverage.compaction_compared",
    754,
    "The compaction scenario compacted and both sides recorded its compression call",
)
def coverage_compaction_compared(ours: Export, relay: Export) -> Outcome:
    o, r = _both_sides(ours, relay, COMPACTION_SCENARIO)
    if not o and not r:
        return skipped("no compaction scenario in this export (not run, or known broken)")
    compress = [
        s
        for s in _of_role(o, "logical")
        if (_aux_task(s) or "").startswith(("compression", "compress"))
    ]
    relay_compress = [
        s for s in r if str(s.attr("hermes.call_role") or "").startswith("auxiliary:compress")
    ]
    obs = dict(
        ours_spans=len(o),
        relay_spans=len(r),
        ours_compression_calls=len(compress),
        relay_compression_calls=len(relay_compress),
        ours_traces=len({s.trace_id for s in o}),
        relay_traces=len({s.trace_id for s in r}),
    )
    if not o or not r:
        return failed("only one side recorded the compaction turn", **obs)
    if not compress:
        return failed("no compression call in our export of the scenario", **obs)
    return passed(f"{len(compress)} compression calls (Relay {len(relay_compress)})", **obs)


@check(
    "coverage.mcp_compared",
    754,
    "An MCP tool call is recorded by both sides",
)
def coverage_mcp_compared(ours: Export, relay: Export) -> Outcome:
    o, r = _both_sides(ours, relay, "mcp-tool")
    if not o and not r:
        return skipped("no MCP scenario in this export (not run, or known broken)")

    def receipt_calls(spans: Iterable[Span]) -> List[Span]:
        return [
            s
            for s in spans
            if role(s) == "tool" and tool_name(s).startswith("mcp_") and MCP_TOOL in tool_name(s)
        ]

    mcp, relay_mcp = receipt_calls(o), receipt_calls(r)
    obs = dict(ours_spans=len(o), relay_spans=len(r), ours=len(mcp), relay=len(relay_mcp))
    if not o or not r:
        return failed("only one side recorded the MCP scenario", **obs)
    if not mcp or not relay_mcp:
        return failed(f"the MCP {MCP_TOOL} tool span is missing on one side", **obs)
    return passed(f"{len(mcp)} MCP tool spans (Relay {len(relay_mcp)})", **obs)


# ── sub-agents (#734) ───────────────────────────────────────────────────


def _child_roots(tree: Tree, spans: Iterable[Span]) -> List[Span]:
    """A delegated sub-agent's top span: a non-root session span, or 1.x ``subagent.<role>``."""
    return [
        s
        for s in spans
        if (s.name == SESSION_SPAN and s.parent_id) or s.name.startswith("subagent.")
    ]


def _subagent_scenarios(ours: Export, relay: Export) -> Dict[str, tuple]:
    o, r = by_scenario(ours.spans), by_scenario(relay.spans)
    out = {}
    for sid in sorted(set(o) & set(r)):
        delegated = any(
            tool_name(s) == "delegate_task" for s in o[sid] + r[sid] if role(s) == "tool"
        )
        if delegated or any(s.name == SESSION_SPAN and s.parent_id for s in r[sid]):
            out[sid] = (o[sid], r[sid])
    return out


@check(
    "subagent.child_session_span",
    734,
    "A sub-agent is a child invoke_agent hermes.session (surface subagent) in the parent's trace",
)
def subagent_child_session_span(ours: Export, relay: Export) -> Outcome:
    scen = _subagent_scenarios(ours, relay)
    if not scen:
        return skipped("no sub-agent scenario in both exports")
    tree = Tree(ours.spans)
    rows, short = {}, {}
    for sid, (o, r) in scen.items():
        rc = _count(r, lambda s: s.name == SESSION_SPAN and bool(s.parent_id))
        oc = _count(
            o,
            lambda s: s.name == SESSION_SPAN
            and bool(s.parent_id)
            and str(s.attr("hermes.execution_surface")) == "subagent"
            and any(role(p) == "turn" for p in tree.ancestors(s)),
        )
        rows[sid] = [oc, rc]
        if oc < rc or not oc:
            short[sid] = [oc, rc]
    obs = dict(scenarios=len(rows), ours_vs_relay=rows)
    total = [sum(v[0] for v in rows.values()), sum(v[1] for v in rows.values())]
    if short:
        return failed(f"{total[0]} child session spans against Relay's {total[1]}", **obs)
    return passed(f"{total[0]} child session spans (Relay {total[1]})", **obs)


@check("subagent.model_calls_complete", 734, "Every sub-agent's model calls are recorded under it")
def subagent_model_calls_complete(ours: Export, relay: Export) -> Outcome:
    scen = _subagent_scenarios(ours, relay)
    if not scen:
        return skipped("no sub-agent scenario in both exports")
    ot, rt = Tree(ours.spans), Tree(relay.spans)
    children = without = o_calls = r_calls = 0
    rows = {}
    for sid, (o, r) in scen.items():
        oc = _child_roots(ot, o)
        counts = [_count(ot.descendants(c), lambda s: role(s) == "provider") for c in oc]
        rcalls = sum(
            _count(rt.descendants(c), lambda s: role(s) == "provider") for c in _child_roots(rt, r)
        )
        children += len(oc)
        without += sum(1 for n in counts if not n)
        o_calls += sum(counts)
        r_calls += rcalls
        rows[sid] = {"children": len(oc), "calls": sum(counts), "relay_calls": rcalls}
    obs = dict(
        children=children,
        children_without_calls=without,
        calls_under_children=o_calls,
        relay_calls_under_children=r_calls,
        per_scenario=rows,
    )
    if not children:
        return failed("no sub-agent span in our export", **obs)
    if without:
        return failed(f"{without} of {children} sub-agents have no model call under them", **obs)
    return passed(f"{o_calls} model calls under {children} sub-agents (Relay {r_calls})", **obs)


def _tokens(spans: Iterable[Span]) -> int:
    return int(
        sum(
            _num(s.attr("gen_ai.usage.input_tokens")) + _num(s.attr("gen_ai.usage.output_tokens"))
            for s in spans
            if role(s) == "provider"
        )
    )


@check(
    "subagent.tokens_ge_relay", 734, "Tokens recorded in sub-agent scenarios are at least Relay's"
)
def subagent_tokens_ge_relay(ours: Export, relay: Export) -> Outcome:
    scen = _subagent_scenarios(ours, relay)
    if not scen:
        return skipped("no sub-agent scenario in both exports")
    rows = {sid: [_tokens(o), _tokens(r)] for sid, (o, r) in scen.items()}
    short = {sid: v for sid, v in rows.items() if v[0] < v[1]}
    obs = dict(ours_vs_relay=rows)
    tot = [sum(v[0] for v in rows.values()), sum(v[1] for v in rows.values())]
    if short:
        return failed(f"{tot[0]} tokens against Relay's {tot[1]}", **obs)
    return passed(f"{tot[0]} tokens (Relay {tot[1]})", **obs)


# ── trace scope (#735) ──────────────────────────────────────────────────


def _turn_traces(spans: Iterable[Span]) -> tuple:
    turns = [s for s in spans if role(s) == "turn"]
    return len(turns), len({s.trace_id for s in turns})


@check(
    "scope.gateway_two_turns_one_trace[session]",
    735,
    "trace_scope: session puts a two-turn gateway session in one trace",
)
def scope_gateway_two_turns_one_trace(ours: Export, relay: Export) -> Outcome:
    scope = variants(ours).get("trace_scope")
    if scope != "session":
        return skipped(
            f"needs the trace_scope: session variant (this export: {scope or 'unknown'})"
        )
    o = by_scenario(ours.spans).get("gateway-two-turns")
    if not o:
        return skipped("scenario gateway-two-turns not in our export")
    turns, traces = _turn_traces(o)
    obs = dict(
        turns=turns,
        traces=traces,
        relay=list(_turn_traces(by_scenario(relay.spans).get("gateway-two-turns", []))),
    )
    if turns >= 2 and traces == 1:
        return passed(f"{turns} turns in 1 trace", **obs)
    return failed(f"{turns} turns in {traces} traces", **obs)


@check(
    "scope.turn_default_unchanged",
    735,
    "With the default trace_scope each gateway turn is its own trace",
)
def scope_turn_default_unchanged(ours: Export, relay: Export) -> Outcome:
    scope = variants(ours).get("trace_scope")
    if scope not in (None, "turn"):
        return skipped(f"export ran with trace_scope {scope!r}, not the default")
    o = by_scenario(ours.spans).get("gateway-two-turns")
    if not o:
        return skipped("scenario gateway-two-turns not in our export")
    turns, traces = _turn_traces(o)
    obs = dict(turns=turns, traces=traces)
    if turns >= 2 and traces == turns:
        return passed(f"{turns} turns in {traces} traces", **obs)
    return failed(f"{turns} turns in {traces} traces", **obs)


# ── logs (#736) ─────────────────────────────────────────────────────────


@check(
    "logs.chunk_records[opt-in]",
    736,
    "logs.events.stream_chunks emits trace-correlated llm.chunk records",
)
def logs_chunk_records(ours: Export, relay: Export) -> Outcome:
    if not variants(ours).get("logs.events.stream_chunks"):
        return skipped("needs the logs.events.stream_chunks variant, which was off")
    n = ours.log_counts.get("llm.chunk", 0)
    recs = [r for r in ours.logs if r.name == "llm.chunk"]
    corr = sum(1 for r in recs if r.trace_id)
    obs = dict(
        records=n,
        sampled=len(recs),
        correlated=corr,
        relay_records=relay.log_counts.get("llm.chunk", 0),
    )
    if n and corr == len(recs):
        return passed(f"{n} llm.chunk records, all with a trace id", **obs)
    return failed(f"{n} llm.chunk records, {corr} of {len(recs)} with a trace id", **obs)


#: Relay marks for occurrences Hermes fires no plugin hook for, so no plugin can
#: send them; listed in ``observed`` instead of counted missing.
MARKS_WITHOUT_A_HOOK = {
    "compaction.attempt": "Relay's mark for a compaction it skipped; Hermes fires "
    "post_compaction only for a committed one (Relay's `compaction` mark)",
}


@check(
    "logs.mark_names_match",
    736,
    "Relay's log marks (other than llm.chunk) appear as our event names",
)
def logs_mark_names_match(ours: Export, relay: Export) -> Outcome:
    loggers = {r.logger for r in relay.logs if r.logger}
    marks = {k for k in relay.log_counts if k != "llm.chunk" and k not in loggers}
    marks |= {r.name for r in relay.logs if r.name and r.name != "llm.chunk"}
    no_hook = sorted(marks & set(MARKS_WITHOUT_A_HOOK))
    marks -= set(no_hook)
    if not marks:
        return skipped(
            "Relay sent no marks besides llm.chunk"
            + (f" and {', '.join(no_hook)} (no Hermes hook)" if no_hook else ""),
            no_hermes_hook=no_hook,
        )
    names = {r.name for r in ours.logs if r.name} | set(ours.log_counts)
    missing = sorted(marks - names)
    obs = dict(
        relay_marks=sorted(marks),
        missing=missing,
        no_hermes_hook=no_hook,
        ours_event_names=sorted({r.name for r in ours.logs if r.name}),
        events_enabled=variants(ours).get("logs.events.enabled"),
    )
    if missing:
        return failed(f"{len(marks) - len(missing)} of {len(marks)} Relay marks present", **obs)
    return passed(f"all {len(marks)} Relay marks present", **obs)


@contextlib.contextmanager
def _clean_env(**set_vars: str):
    """No HERMES_OTEL_* / OTEL_SERVICE_NAME from the caller's shell, plus ``set_vars``."""
    saved = dict(os.environ)
    try:
        for key in list(os.environ):
            if key.startswith("HERMES_OTEL_") or key in (
                "OTEL_SERVICE_NAME",
                "OTEL_RESOURCE_ATTRIBUTES",
            ):
                del os.environ[key]
        os.environ.update(set_vars)
        yield
    finally:
        os.environ.clear()
        os.environ.update(saved)


class _Capture(logging.Handler):
    def __init__(self) -> None:
        super().__init__(logging.WARNING)
        self.messages: List[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.messages.append(record.getMessage())


@contextlib.contextmanager
def _captured_warnings():
    log = logging.getLogger("hermes_otel")
    handler = _Capture()
    old = log.propagate
    log.addHandler(handler)
    log.propagate = False
    try:
        yield handler.messages
    finally:
        log.removeHandler(handler)
        log.propagate = old


def probe_config(data: Dict[str, Any], **env: str):
    """The plugin's config for ``data`` (a parsed hermes_otel.yaml), and its warnings."""
    from hermes_otel.plugin_config import normalize_yaml_data, resolve_fields

    with _clean_env(**env), _captured_warnings() as warnings:
        cfg = resolve_fields(normalize_yaml_data(data, notice=False), warn=True)[0]
    return cfg, warnings


@check(
    "logs.events_bool_accepted",
    736,
    "logs.events: true is accepted as {enabled: true}",
    source="repo",
)
def logs_events_bool_accepted(ours: Export, relay: Export) -> Outcome:
    as_bool, warnings = probe_config({"logs": {"events": True}})
    as_map, _ = probe_config({"logs": {"events": {"enabled": True}}})
    obs = dict(
        bool_form=bool(as_bool.log_events),
        mapping_form=bool(as_map.log_events),
        warnings=[w[:160] for w in warnings],
    )
    if as_bool.log_events and as_map.log_events:
        return passed("logs.events: true turns events on", **obs)
    return failed(f"logs.events: true gives log_events={as_bool.log_events}", **obs)


@check(
    "logs.trace_correlated", 736, "Our session-attributed log records and events carry a trace id"
)
def logs_trace_correlated(ours: Export, relay: Export) -> Outcome:
    scoped = [
        r for r in ours.logs if r.name or r.attr("hermes.session_id") or r.attr("hermes.session.id")
    ]
    if not scoped:
        return skipped("no session-attributed log records or events in our export")
    corr = sum(1 for r in scoped if r.trace_id)
    sampled = bool(ours.meta.get("logs_sampled"))
    obs = dict(
        records=len(scoped),
        with_trace_id=corr,
        sampled=sampled,
        relay_records=len(relay.logs),
        relay_with_trace_id=sum(1 for r in relay.logs if r.trace_id),
    )
    of = " (a sample)" if sampled else ""
    if corr == len(scoped):
        return passed(f"{corr} of {len(scoped)} session records{of} have a trace id", **obs)
    return failed(f"{corr} of {len(scoped)} session records{of} have a trace id", **obs)


# ── metrics (#737) ──────────────────────────────────────────────────────


@check("metrics.relay_set_is_subset", 737, "Every metric Relay exports is also one of ours")
def metrics_relay_set_is_subset(ours: Export, relay: Export) -> Outcome:
    if not relay.metrics:
        return skipped("no Relay metrics in this export")
    missing = sorted(set(relay.metrics) - set(ours.metrics))
    obs = dict(relay=sorted(relay.metrics), ours_count=len(ours.metrics), missing=missing)
    if missing:
        return failed(
            f"{len(missing)} of {len(relay.metrics)} Relay metrics missing: {', '.join(missing)}",
            **obs,
        )
    return passed(f"all {len(relay.metrics)} Relay metrics present", **obs)


@check("metrics.ttfc_labels_match", 737, "Our time-to-first-chunk metric has Relay's label keys")
def metrics_ttfc_labels_match(ours: Export, relay: Export) -> Outcome:
    r = relay.metrics.get(TTFC_METRIC)
    if r is None:
        return skipped(f"Relay sent no {TTFC_METRIC}")
    if r.label_keys is None:
        return skipped("this export does not record metric labels")
    o = ours.metrics.get(TTFC_METRIC)
    if o is None:
        return failed(f"we send no {TTFC_METRIC}", relay_labels=sorted(r.label_keys))
    if o.label_keys is None:
        return skipped("this export does not record our metric labels")
    rl, ol = {canon(k) for k in r.label_keys}, {canon(k) for k in o.label_keys}
    missing = sorted(rl - ol)
    obs = dict(relay_labels=sorted(rl), ours_labels=sorted(ol), missing=missing)
    if missing:
        return failed(f"{len(missing)} of {len(rl)} Relay labels missing", **obs)
    return passed(f"all {len(rl)} Relay labels present", **obs)


# ── redaction (#738) ────────────────────────────────────────────────────


def _probe(ours: Export, relay: Export, secret: str, what: str) -> Outcome:
    o_text, r_text = ours.text(), relay.text()
    if SECRET_SCENARIO not in ours.scenarios() and secret not in r_text:
        return skipped(f"scenario {SECRET_SCENARIO} not in this export")
    n, rn = o_text.count(secret), r_text.count(secret)
    obs = dict(ours=n, relay=rn, logs_sampled=bool(ours.meta.get("logs_sampled")))
    if n:
        return failed(f"the test {what} appears {n} time(s) in our export", **obs)
    return passed(f"the test {what} appears 0 times in our export (Relay: {rn})", **obs)


@check("redaction.api_key_absent", 738, "The made-up API key in a prompt is redacted everywhere")
def redaction_api_key_absent(ours: Export, relay: Export) -> Outcome:
    return _probe(ours, relay, API_KEY_PROBE, "API key")


@check("redaction.password_absent", 738, "A password=... value in a prompt is redacted everywhere")
def redaction_password_absent(ours: Export, relay: Export) -> Outcome:
    return _probe(ours, relay, PASSWORD_PROBE, "password")


# ── resource (#739) ─────────────────────────────────────────────────────


@check(
    "resource.service_name_configurable",
    739,
    "service_name / HERMES_OTEL_SERVICE_NAME set service.name",
)
def resource_service_name_configurable(ours: Export, relay: Export) -> Outcome:
    configured = variants(ours).get("service_name")
    if configured and ours.spans:
        seen = sorted({str(s.resource.get("service.name")) for s in ours.spans})
        obs = dict(evidence="export", configured=configured, seen=seen)
        if seen == [configured]:
            return passed(f"service.name is the configured {configured!r}", **obs)
        return failed(f"configured {configured!r}, exported {', '.join(seen)}", **obs)
    from hermes_otel.pipeline import build_resource

    cfg, warnings = probe_config({"service_name": "parity-probe-yaml"})
    with _clean_env():
        from_yaml = build_resource(cfg, "default").attributes.get("service.name")
    cfg_env, _ = probe_config({}, HERMES_OTEL_SERVICE_NAME="parity-probe-variable")
    with _clean_env(HERMES_OTEL_SERVICE_NAME="parity-probe-variable"):
        from_env = build_resource(cfg_env, "default").attributes.get("service.name")
    obs = dict(evidence="repo", yaml=from_yaml, env=from_env)
    if from_yaml == "parity-probe-yaml" and from_env == "parity-probe-variable":
        return passed("service_name and HERMES_OTEL_SERVICE_NAME both set service.name", **obs)
    return failed(
        f"service_name gives {from_yaml!r}, HERMES_OTEL_SERVICE_NAME gives {from_env!r}", **obs
    )


# ── file sink (#740) ────────────────────────────────────────────────────

_FILE_EXPORTER = re.compile(r"file[ _-]?exporter|fileexporter|file_sink", re.I)


@check(
    "sink.documented_or_built",
    740,
    "A JSONL event file: built (file_sink) or the Collector's file exporter documented",
    source="repo",
)
def sink_documented_or_built(ours: Export, relay: Export) -> Outcome:
    from hermes_otel.plugin_config import HermesOtelConfig

    built = any(f.name == "file_sink" for f in fields(HermesOtelConfig))
    guide = REPO / "website" / "docs" / "guides" / "nemo-relay.md"
    documented = bool(guide.exists() and _FILE_EXPORTER.search(guide.read_text(encoding="utf-8")))
    obs = dict(
        built=built, documented_in=guide.relative_to(REPO).as_posix() if documented else None
    )
    if built or documented:
        return passed(
            "file_sink built" if built else "the Collector's file exporter is documented", **obs
        )
    return failed(
        "no file_sink setting and no file-exporter guidance in guides/nemo-relay.md", **obs
    )


# ── the harness itself (#727) ───────────────────────────────────────────


@check(
    "harness.baseline_recorded",
    727,
    "A baseline report covering every check is committed",
    source="repo",
)
def harness_baseline_recorded(ours: Export, relay: Export) -> Outcome:
    found = []
    for path in sorted(REPORTS.glob("*baseline*.json")):
        try:
            ids = {c["id"] for c in json.loads(path.read_text(encoding="utf-8")).get("checks", [])}
        except (OSError, ValueError, KeyError, TypeError):
            continue
        if set(REGISTRY) <= ids:
            found.append(path.name)
    obs = dict(reports=found)
    if found:
        return passed(f"{found[0]} covers all {len(REGISTRY)} checks", **obs)
    return failed("no report named *baseline* in parity/reports covers every check", **obs)


@check(
    "harness.fixture_mode", 727, "A committed fixture loads with both sides' spans", source="repo"
)
def harness_fixture_mode(ours: Export, relay: Export) -> Outcome:
    from parity.model import load_fixture

    loaded = {}
    for d in sorted(p for p in FIXTURES.glob("*") if (p / "meta.json").exists()):
        try:
            o, r = load_fixture(d)
        except (OSError, ValueError) as exc:
            loaded[d.name] = f"error: {exc}"[:120]
            continue
        loaded[d.name] = [len(o.spans), len(r.spans)]
    ok = [k for k, v in loaded.items() if isinstance(v, list) and v[0] and v[1]]
    obs = dict(fixtures=loaded)
    if ok:
        return passed(
            f"fixture {ok[-1]} loads ({loaded[ok[-1]][0]} and {loaded[ok[-1]][1]} spans)", **obs
        )
    return failed("no committed fixture under parity/fixtures loads", **obs)


# The checks on what the UIs and tools show (#742 to #749) register themselves here.
from parity import ui_checks as _ui_checks  # noqa: E402,F401  (registers into REGISTRY)

# ── headline numbers for a report (not a check) ─────────────────────────


def measures(ours: Export, relay: Export) -> Dict[str, Any]:
    """The measured numbers a report records next to its checks: per side the
    spans, traces, deepest tree, span names, OpenInference kinds, provider calls,
    tool spans, tokens, log records, metric families and how often the two
    made-up secrets appear; and per scenario the spans, depth and tokens of each
    side. Log counts are complete even when the export keeps a sample."""

    def side(exp: Export) -> Dict[str, Any]:
        tree = Tree(exp.spans)
        text = exp.text()
        return {
            "spans": len(exp.spans),
            "traces": len({s.trace_id for s in exp.spans}),
            "max_depth": max((tree.depth(s) for s in exp.spans), default=0),
            "span_names": len({norm(s.name) for s in exp.spans}),
            "oi_kinds": sorted({k for s in (exp.oi_spans or exp.spans) if (k := s.oi_kind)}),
            "provider_calls": len(_of_role(exp.spans, "provider")),
            "tool_spans": len(_of_role(exp.spans, "tool")),
            "tokens": _tokens(exp.spans),
            "log_records": sum(exp.log_counts.values()) or len(exp.logs),
            "log_kinds": len(exp.log_counts),
            "metric_families": len(exp.metrics),
            "secrets_found": text.count(API_KEY_PROBE) + text.count(PASSWORD_PROBE),
            "full_spans": len(exp.full_spans),
            "full_log_records": len(exp.full_logs),
        }

    def per_scenario(exp: Export) -> Dict[str, Dict[str, int]]:
        tree = Tree(exp.spans)
        return {
            sid: {
                "spans": len(spans),
                "depth": max(tree.depth(s) for s in spans),
                "tokens": _tokens(spans),
            }
            for sid, spans in by_scenario(exp.spans).items()
        }

    o, r = per_scenario(ours), per_scenario(relay)
    return {
        "hermes-otel": side(ours),
        "relay": side(relay),
        "per_scenario": {
            sid: {"hermes-otel": o.get(sid), "relay": r.get(sid)} for sid in sorted(set(o) | set(r))
        },
    }


# ── the documentation (#750, #751, #752) ────────────────────────────────


#: A 1.x span family as the 2.0 sweep wrote it in prose (#752): the wildcard
#: and placeholder spellings only. Attribute namespaces (``llm.model_name``,
#: ``tool.name``) did not change in 2.0, and ``llm.*`` is the OpenInference
#: attribute prefix in 2.0 as it was in 1.x, so neither is matched.
V1_SPAN_TOKEN = re.compile(
    r"`(?:llm\.(?:<[^`>]+>|\{[^`}]+\})"
    r"|(?:api|tool|skill|approval|subagent)\.(?:<[^`>]+>|\{[^`}]+\}|\*))`"
)
#: A line within this many lines above says the text describes 1.x: a dated
#: measurement kept as recorded, a name map, a "coming from 1.x" note.
V1_CONTEXT_LINES = 12
V1_CONTEXT = re.compile(
    r"\b1\.x\b|hermes-otel 1\.|version 1\.|\b1\.3\d\b|before 2\.0|pre-2\.0|in 1\.|as then",
    re.I,
)
MIGRATION_GUIDE = "website/docs/guides/migrating-to-2.md"
PARITY_GUIDE = "website/docs/guides/nemo-relay.md"
PARITY_FIXTURE = "parity/fixtures/2026-12-14-2.0"
#: Every 1.x span name and its 2.0 counterpart (#751): the migration guide has
#: to show each pair on one line.
V1_TO_2 = (
    ("`agent`", "`hermes.turn`"),
    ("`cron`", "`hermes.turn`"),
    ("`llm.<model>`", "`hermes.logical_llm_call`"),
    ("`api.<model>`", "`chat <model>`"),
    ("`tool.<name>`", "`execute_tool <name>`"),
    ("`skill.<name>`", "`hermes.skill <name>`"),
    ("`approval.<pattern>`", "`hermes.approval <pattern>`"),
    ("`subagent.<role>`", "`invoke_agent hermes.session`"),
    ("`human_input.<kind>`", "`human_input.<kind>`"),
    ("`kanban.*`", "`kanban.*`"),
)


def docs_files(repo: Path) -> List[Path]:
    """Every document the 1.x sweep covers (#752), the migration guide aside:
    the site's pages, the READMEs, the compose READMEs, the plugin's own skill
    and the manifest and example config."""
    roots = [
        repo / "website" / "docs",
        repo / "docker-compose",
        repo / "hermes_otel" / "skills",
    ]
    files = [p for root in roots if root.exists() for p in root.rglob("*.md")]
    files += [
        repo / name
        for name in ("README.md", "after-install.md", "plugin.yaml", "config.yaml.example")
    ]
    keep = [p for p in files if p.exists() and p.relative_to(repo).as_posix() != MIGRATION_GUIDE]
    return sorted(keep)


def v1_doc_hits(repo: Path) -> List[Tuple[str, int, str]]:
    """``(file, line, token)`` for every 1.x span family named as if it were
    current: matched outside a passage that says it describes 1.x (#752)."""
    hits: List[Tuple[str, int, str]] = []
    for path in docs_files(repo):
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        for i, line in enumerate(lines):
            for match in V1_SPAN_TOKEN.finditer(line):
                window = "\n".join(lines[max(0, i - V1_CONTEXT_LINES) : i + 1])
                if not V1_CONTEXT.search(window):
                    hits.append((path.relative_to(repo).as_posix(), i + 1, match.group(0)))
    return hits


@check(
    "docs.no_v1_names_outside_migration",
    752,
    "No doc names a 1.x span family as current; the migration guide and 1.x passages may",
    source="repo",
)
def docs_no_v1_names_outside_migration(ours: Export, relay: Export) -> Outcome:
    scanned = len(docs_files(REPO))
    hits = v1_doc_hits(REPO)
    obs = dict(
        scanned=scanned,
        hits=len(hits),
        files=sorted({f for f, _n, _t in hits}),
        examples=[f"{f}:{n} {t}" for f, n, t in hits[:10]],
    )
    if not scanned:
        return failed("no documents found under the repository root", **obs)
    if hits:
        return failed(
            f"{len(hits)} 1.x span name(s) in {len(obs['files'])} doc(s) outside a 1.x passage",
            **obs,
        )
    return passed(f"no 1.x span family named as current in {scanned} documents", **obs)


@check(
    "docs.migration_names_complete",
    751,
    "The migration guide maps every 1.x span name to its 2.0 counterpart on one line",
    source="repo",
)
def docs_migration_names_complete(ours: Export, relay: Export) -> Outcome:
    guide = REPO / MIGRATION_GUIDE
    if not guide.exists():
        return failed(f"{MIGRATION_GUIDE} is missing", pairs=len(V1_TO_2))
    lines = guide.read_text(encoding="utf-8", errors="replace").splitlines()
    missing = [
        f"{old} -> {new}"
        for old, new in V1_TO_2
        if not any(old in line and new in line for line in lines)
    ]
    obs = dict(pairs=len(V1_TO_2), mapped=len(V1_TO_2) - len(missing), missing=missing)
    if missing:
        return failed(f"{len(missing)} 1.x span name(s) not mapped in {MIGRATION_GUIDE}", **obs)
    return passed(f"all {len(V1_TO_2)} 1.x span names mapped to their 2.0 counterparts", **obs)


def parity_guide_drift(repo: Path) -> Tuple[str, List[str]]:
    """``(report file, drifted block names)`` for the parity guide under
    ``repo``; the report is "" when no full-run report is committed there."""
    from parity import docs_tables

    page = repo / PARITY_GUIDE
    reports = repo / "parity" / "reports"
    fixture = repo / PARITY_FIXTURE
    if not page.exists():
        return "", ["(the parity guide is missing)"]
    try:
        final = docs_tables.final_report(reports)
    except SystemExit:
        return "", ["(no <date>-<sha>.json report in parity/reports)"]
    current = page.read_text(encoding="utf-8")
    drifted: List[str] = []
    for name, body in docs_tables.blocks(reports, fixture).items():
        try:
            if docs_tables.splice(current, name, body) != current:
                drifted.append(name)
        except SystemExit:
            drifted.append(f"{name} (markers missing)")
    return final.name, drifted


@check(
    "docs.parity_page_matches_report",
    750,
    "Every generated block of guides/nemo-relay.md matches the newest committed report",
    source="repo",
)
def docs_parity_page_matches_report(ours: Export, relay: Export) -> Outcome:
    report, drifted = parity_guide_drift(REPO)
    obs = dict(report=report or None, drifted=drifted)
    if drifted:
        return failed(
            f"{len(drifted)} block(s) of {PARITY_GUIDE} drifted from {report or 'the report'}; "
            "run `make parity-docs`",
            **obs,
        )
    return passed(f"{PARITY_GUIDE} matches {report} block for block", **obs)


def website_build(repo: Path) -> Outcome:
    """Run the docs site's production build when its dependencies are
    installed, else report skipped with the reason (#752)."""
    import shutil
    import subprocess

    site = repo / "website"
    if not (site / "package.json").exists():
        return failed("website/package.json is missing")
    if not (site / "node_modules").exists():
        return skipped(
            "website/node_modules is not installed; run `cd website && npm ci` to score it",
            site="website",
        )
    npm = shutil.which("npm")
    if npm is None:
        return skipped("npm is not on PATH", site="website")
    try:
        proc = subprocess.run(
            [npm, "run", "build"],
            cwd=str(site),
            capture_output=True,
            text=True,
            timeout=600,
            shell=os.name == "nt",
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return failed(f"`npm run build` could not run: {exc}", site="website")
    tail = "\n".join((proc.stdout + proc.stderr).strip().splitlines()[-5:])
    obs = dict(site="website", exit_code=proc.returncode, tail=tail[:500])
    if proc.returncode != 0:
        return failed(f"`cd website && npm run build` exited {proc.returncode}", **obs)
    return passed("the docs site builds (exit 0)", **obs)


@check(
    "docs.site_builds",
    752,
    "The Docusaurus site builds with no broken links",
    source="repo",
)
def docs_site_builds(ours: Export, relay: Export) -> Outcome:
    return website_build(REPO)
