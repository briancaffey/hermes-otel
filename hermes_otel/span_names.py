"""Every span name the plugin exports, and the helpers that build them (2.0, #728).

One module defines the tree, so a query, a dashboard or a test that needs a
span name reads it from here rather than spelling it again. The names follow
NVIDIA NeMo Relay's GenAI projection of a Hermes turn, which hermes-otel
exports a superset of::

    invoke_agent hermes.session          SESSION: the session scope (one per turn)
    └─ hermes.turn                       TURN: one user turn (cron turns too)
       ├─ hermes.logical_llm_call        LOGICAL_LLM_CALL: one model step, retries included
       │  └─ chat <model>                chat(model): one provider request
       ├─ execute_tool <tool>            execute_tool(tool)
       │                                 approval(pattern): hermes.approval <pattern>
       ├─ hermes.skill <name>            skill(name)
       └─ invoke_agent hermes.session    a delegated sub-agent's session (child of the turn)
          └─ hermes.turn                 ...

``human_input.<kind>`` and the ``kanban.*`` transition spans have no Relay
counterpart and keep their 1.x names; they are defined here too.

``family`` maps a name to its ``disable_spans`` family (#479): the families a
config may switch off keep their 1.x names (``api``, ``llm``, ``tool`` ...),
so a config file needs no change. The session and turn spans have none: they
always record.
"""

from __future__ import annotations

from typing import Any, Optional

#: The session scope (OTel GenAI ``invoke_agent {gen_ai.agent.name}``, as Relay names it).
SESSION = "invoke_agent hermes.session"
#: One turn of the session (1.x: ``agent`` / ``cron``).
TURN = "hermes.turn"
#: One model step: the provider request and its retries / fallbacks (1.x: ``llm.<model>``).
LOGICAL_LLM_CALL = "hermes.logical_llm_call"

CHAT = "chat"
EXECUTE_TOOL = "execute_tool"
SKILL = "hermes.skill"
APPROVAL = "hermes.approval"
HUMAN_INPUT = "human_input"

KANBAN_CLAIM = "kanban.claim"
KANBAN_SPAWN = "kanban.spawn"
KANBAN_WORKER_EXIT = "kanban.worker_exit"
KANBAN_COMPLETE = "kanban.complete"
KANBAN_BLOCK = "kanban.block"
KANBAN_STALE_CLAIM = "kanban.stale_claim"

#: The span-kind token the session span is started with (OpenInference
#: ``AGENT``, Traceloop ``agent``), and the dashboard's kind id for a turn: the
#: one word the 1.x root's name and these share.
AGENT_KIND = "agent"


def _join(prefix: str, part: Any) -> str:
    text = str(part or "").strip()
    return f"{prefix} {text}" if text else prefix


def chat(model: Any) -> str:
    """``chat <model>``: one provider request (1.x ``api.<model>``); ``chat`` with no model."""
    return _join(CHAT, model)


def execute_tool(tool: Any) -> str:
    """``execute_tool <tool>`` (1.x ``tool.<name>``)."""
    return _join(EXECUTE_TOOL, tool)


def skill(name: Any) -> str:
    """``hermes.skill <name>`` (1.x ``skill.<name>``)."""
    return _join(SKILL, name)


def approval(pattern: Any) -> str:
    """``hermes.approval <pattern>`` (1.x ``approval.<pattern>``); bare with no pattern."""
    return _join(APPROVAL, pattern)


def human_input(kind: Any) -> str:
    """``human_input.<kind>`` (unchanged from 1.x)."""
    return f"{HUMAN_INPUT}.{kind}"


#: ``disable_spans`` family per name prefix, longest first where they nest.
_FAMILIES = (
    (CHAT + " ", "api"),
    (EXECUTE_TOOL + " ", "tool"),
    (SKILL + " ", "skill"),
    (APPROVAL, "approval"),
    (HUMAN_INPUT + ".", "human_input"),
    ("kanban.", "kanban"),
)


def family(name: str) -> Optional[str]:
    """The ``disable_spans`` family of a span name, or None (the session, the turn).

    The callers that open a span of another family say so explicitly: the
    auxiliary call's spans are ``auxiliary``, a sub-agent's session span is
    ``subagent``.
    """
    if name == CHAT:
        return "api"
    if name == LOGICAL_LLM_CALL:
        return "llm"
    for prefix, fam in _FAMILIES:
        if name.startswith(prefix):
            return fam
    return None
