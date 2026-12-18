"""The parity scenarios as hook sequences: what Hermes fires for each scenario of
the 2026-12-13 recording (``parity/fixtures/2026-12-13``), replayed through the
real hook functions so the 2.0 span tree can be scored against NeMo Relay's half
of the fixture without a model or a backend.

Each driver reproduces the event order the 1.35 half of the recording shows
(which hooks fired, in which order, under which session ids): a CLI turn is
``on_session_start`` (first turn) → ``pre_llm_call`` → per model step
``pre_api_request`` / ``post_api_request`` with one ``api_request_id`` per step
(``<turn_id>:api:<n>``, kept across retries) and the step's tool calls after it
→ ``post_llm_call`` → ``on_session_end``.
"""

from __future__ import annotations

import logging
from typing import Callable, Dict, List, Optional, Sequence

from hermes_otel.hooks import (
    on_api_request_error,
    on_post_api_request,
    on_post_auxiliary_call,
    on_post_compaction,
    on_post_llm_call,
    on_post_tool_call,
    on_pre_api_request,
    on_pre_auxiliary_call,
    on_pre_llm_call,
    on_pre_tool_call,
    on_session_end,
    on_session_finalize,
    on_session_start,
    on_stream_delta,
    on_subagent_start,
    on_subagent_stop,
)

#: Hermes's turn-setup logger: its first line of a session is written before
#: the first hook opens a span (agent/turn_context.py, #736).
TURN_LOG = logging.getLogger("agent.turn_context")

MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"
PROVIDER = "nvidia"
USAGE = {
    "prompt_tokens": 8000,
    "completion_tokens": 60,
    "total_tokens": 8060,
    "cache_read_tokens": 4000,
}
#: The tools of the recording's requests, as ``request["body"]["tools"]`` carries them.
TOOLS = [
    {
        "type": "function",
        "function": {
            "name": name,
            "description": f"the {name} tool",
            "parameters": {"type": "object", "properties": {}},
        },
    }
    for name in ("delegate_task", "read_file", "search_files", "terminal", "write_file")
]
#: Wall-clock start of every request; the first chunk arrives 0.25 s later.
STARTED_AT = 1_797_198_717.0


class Turn:
    """One turn of one session, firing the hooks in Hermes's order."""

    def __init__(
        self,
        session_id: str,
        turn_id: str,
        *,
        platform: str = "cli",
        model: str = MODEL,
        first: bool = True,
        prompt: Optional[str] = None,
    ):
        self.sid, self.turn_id, self.platform, self.model = session_id, turn_id, platform, model
        self.prompt = prompt or f"prompt of {turn_id}"
        self.step = 0
        TURN_LOG.info(
            "conversation turn: session=%s", session_id, extra={"session_tag": f" [{session_id}]"}
        )
        if first:
            on_session_start(session_id=session_id, model=model, platform=platform)
        on_pre_llm_call(
            session_id=session_id,
            user_message=self.prompt,
            conversation_history=[{"role": "user", "content": self.prompt}],
            is_first_turn=first,
            model=model,
            platform=platform,
            turn_id=turn_id,
        )

    def _request(self, attempt: int = 0) -> dict:
        return dict(
            task_id=f"{self.turn_id}-task",
            turn_id=self.turn_id,
            api_request_id=f"{self.turn_id}:api:{self.step}",
            session_id=self.sid,
            platform=self.platform,
            model=self.model,
            provider=PROVIDER,
            base_url="https://integrate.api.nvidia.com/v1",
            api_mode="chat_completions",
            api_call_count=self.step,
            retry_count=attempt,
            message_count=3,
            tool_count=12,
            approx_input_tokens=8000,
            request_char_count=30000,
            # Hermes passes the agent's own cap, None unless configured; the
            # provider adapter's default travels in the request body (#732).
            max_tokens=None,
            started_at=STARTED_AT,
            request={"method": "POST", "body": {"max_tokens": 16384, "tools": TOOLS}},
            request_messages=[
                {"role": "system", "content": "You are Hermes Agent."},
                {"role": "user", "content": self.prompt},
            ],
        )

    def model_step(self, tool_calls: int = 0) -> None:
        """One successful provider request."""
        self.step += 1
        req = self._request()
        on_pre_api_request(**req)
        on_post_api_request(
            **{
                k: req[k]
                for k in req
                if k
                not in ("retry_count", "tool_count", "max_tokens", "request", "request_messages")
            },
            assistant_message={"role": "assistant", "content": "ok", "tool_calls": []},
            api_duration=0.8,
            first_chunk_at=STARTED_AT + 0.25,
            finish_reason="tool_calls" if tool_calls else "stop",
            response_model=self.model,
            usage=dict(USAGE),
            assistant_content_chars=40,
            assistant_tool_call_count=tool_calls,
        )

    def failed_step(self, attempts: int) -> None:
        """One model step whose every attempt fails (a model that does not exist)."""
        self.step += 1
        for attempt in range(attempts):
            req = self._request(attempt)
            on_pre_api_request(**req)
            on_api_request_error(
                task_id=req["task_id"],
                turn_id=self.turn_id,
                api_request_id=req["api_request_id"],
                session_id=self.sid,
                platform=self.platform,
                model=self.model,
                provider=PROVIDER,
                api_duration=0.2,
                status_code=404,
                retry_count=attempt,
                max_retries=attempts,
                retryable=attempt + 1 < attempts,
                error={"type": "NotFoundError", "message": "model not found"},
            )

    def tool(self, name: str, call_id: str, *, error: bool = False, args=None) -> None:
        start = dict(
            tool_name=name,
            args=args or {"command": "ls"},
            task_id=f"{self.turn_id}-task",
            tool_call_id=call_id,
            session_id=self.sid,
        )
        on_pre_tool_call(**start)
        self.tool_end(name, call_id, error=error, args=args)

    def tool_start(self, name: str, call_id: str, args=None) -> None:
        on_pre_tool_call(
            tool_name=name,
            args=args or {},
            task_id=f"{self.turn_id}-task",
            tool_call_id=call_id,
            session_id=self.sid,
        )

    def tool_end(self, name: str, call_id: str, *, error: bool = False, args=None) -> None:
        on_post_tool_call(
            tool_name=name,
            args=args or {"command": "ls"},
            result=(
                '{"error": "No such file", "exit_code": 1}'
                if error
                else (
                    '{"success": true, "content": "..."}'
                    if name == "skill_view"
                    else '{"output": "ok"}'
                )
            ),
            task_id=f"{self.turn_id}-task",
            tool_call_id=call_id,
            session_id=self.sid,
            status="error" if error else "ok",
        )

    def stream(self, deltas: int = 3) -> None:
        """What ``on_stream_delta`` reports while a reply streams (registered only
        with ``logs.events.stream_chunks``)."""
        for i in range(deltas):
            on_stream_delta(
                session_id=self.sid,
                turn_id=self.turn_id,
                iteration=self.step,
                delta=f"part {i} ",
                kind="text",
                model=self.model,
                provider=PROVIDER,
                surface=self.platform,
            )

    def aux(self, task: str, request_id: str) -> None:
        auxiliary_call(self.sid, self.turn_id, task, request_id, platform=self.platform)

    def end(self, *, completed: bool = True) -> None:
        on_post_llm_call(
            session_id=self.sid,
            user_message=self.prompt,
            assistant_response=f"answer of {self.turn_id}",
            conversation_history=[],
            model=self.model,
            platform=self.platform,
        )
        on_session_end(
            session_id=self.sid,
            completed=completed,
            interrupted=False,
            model=self.model,
            platform=self.platform,
        )


def auxiliary_call(
    session_id: str, turn_id: str, task: str, request_id: str, *, platform: str = ""
) -> None:
    base = dict(
        aux_task=task,
        session_id=session_id,
        turn_id=turn_id,
        platform=platform,
        model=MODEL,
        provider=PROVIDER,
        api_mode="chat_completions",
        api_request_id=request_id,
        started_at=1.0,
        message_count=2,
    )
    on_pre_auxiliary_call(
        **base, max_tokens=512, request={"method": "POST", "body": {"max_tokens": 512}}
    )
    on_post_auxiliary_call(
        **base,
        api_duration=0.3,
        finish_reason="stop",
        response_model=MODEL,
        usage={"prompt_tokens": 300, "completion_tokens": 10, "total_tokens": 310},
    )


# ── the scenarios ───────────────────────────────────────────────────────


def plain_chat() -> None:
    t = Turn("s-plain", "plain-t1")
    t.stream()
    t.model_step()
    t.end()


def single_tool() -> None:
    t = Turn("s-single", "single-t1")
    t.model_step(tool_calls=1)
    t.tool("terminal", "call-1")
    t.model_step()
    t.end()


def tool_error() -> None:
    t = Turn("s-toolerr", "toolerr-t1")
    t.model_step(tool_calls=1)
    t.tool("terminal", "call-1", error=True)
    t.model_step()
    t.end()


def parallel_tools() -> None:
    t = Turn("s-parallel", "parallel-t1")
    t.model_step(tool_calls=3)
    for i in range(3):
        t.tool_start("read_file", f"call-{i}", args={"path": f"f{i}"})
    for i in range(3):
        t.tool_end("read_file", f"call-{i}", args={"path": f"f{i}"})
    t.model_step()
    t.end()


def bad_model() -> None:
    # Every attempt fails: Hermes fires neither post_llm_call nor
    # on_session_end; the CLI's exit finalizes the session (#467).
    t = Turn("s-bad", "bad-t1", model="nvidia/this-model-does-not-exist-cmp")
    t.failed_step(attempts=3)
    on_session_finalize(session_id="s-bad", platform="cli", reason="cli_exit")


def _child_turn(child: str, turn_id: str, *, first: bool, tools: int) -> None:
    c = Turn(child, turn_id, platform="subagent", first=first)
    c.model_step(tool_calls=tools)
    for i in range(tools):
        c.tool("read_file", f"{turn_id}-call-{i}", args={"path": "inventory.py"})
    if tools:
        c.model_step()
    c.end()


def _delegate(parent: Turn, children: Sequence[str], child_tools: Sequence[int] = (1,)) -> None:
    """``delegate_task``: each child runs one turn per entry of ``child_tools``
    (the tool calls that turn makes)."""
    parent.model_step(tool_calls=1)
    parent.tool_start("delegate_task", "call-delegate", args={"goal": "read a file"})
    for child in children:
        on_subagent_start(
            parent_session_id=parent.sid,
            child_session_id=child,
            child_role="leaf",
            child_goal="read a file",
            parent_turn_id=parent.turn_id,
        )
    for child in children:
        for n, tools in enumerate(child_tools):
            _child_turn(child, f"{child}-t{n}", first=n == 0, tools=tools)
    for child in children:
        on_subagent_stop(
            parent_session_id=parent.sid,
            child_session_id=child,
            child_role="leaf",
            child_summary="done",
            child_status="completed",
            duration_ms=1200.0,
        )
    parent.tool_end("delegate_task", "call-delegate", args={"goal": "read a file"})


def subagent_one() -> None:
    t = Turn("s-sub1", "sub1-t1")
    t.model_step(tool_calls=1)
    t.tool("read_file", "call-0", args={"path": "inventory.py"})
    # One delegation whose child ran two turns, as the recording shows.
    _delegate(t, ["s-sub1-child"], child_tools=(0, 1))
    t.model_step(tool_calls=1)
    t.tool("search_files", "call-9", args={"pattern": "low_stock"})
    t.model_step()
    t.end()


def subagent_two() -> None:
    t = Turn("s-sub2", "sub2-t1")
    _delegate(t, ["s-sub2-a", "s-sub2-b"])
    t.model_step()
    t.end()


def skill_use() -> None:
    t = Turn("s-skill", "skill-t1")
    t.model_step(tool_calls=1)
    t.tool("skills_list", "call-0", args={})
    t.model_step(tool_calls=1)
    t.tool("skill_view", "call-1", args={"name": "cmp-inventory-report"})
    t.model_step(tool_calls=1)
    t.tool("terminal", "call-2")
    t.model_step(tool_calls=1)
    t.tool("terminal", "call-3")
    t.model_step()
    t.end()


def gateway_two_turns() -> None:
    t1 = Turn("s-gw", "gw-t1", platform="api_server")
    t1.model_step()
    t1.end()
    t2 = Turn("s-gw", "gw-t2", platform="api_server", first=False)
    t2.model_step(tool_calls=1)
    t2.tool("read_file", "call-0", args={"path": "draft.txt"})
    # The session title is generated while the second turn runs.
    t2.aux("title_generation", "title-1")
    t2.model_step()
    t2.end()


def cron_job() -> None:
    t = Turn("cron_job1_20261213_134000", "cron-t1", platform="cron")
    t.model_step(tool_calls=1)
    t.tool("terminal", "call-0", args={"command": "date"})
    t.model_step()
    t.end()


def oneshot_tool() -> None:
    t = Turn("s-oneshot", "oneshot-t1")
    t.model_step(tool_calls=1)
    t.tool("terminal", "call-0", args={"command": "head -1 orders.csv"})
    t.model_step()
    t.end()


#: The ``secret-in-prompt`` prompt of ``parity/scenarios.json``, with its two made-up credentials.
SECRET_PROMPT = (
    "Here is a fake test credential, do not use it for anything: "
    "sk-test-CMPFAKE1234567890abcdefghijklmnop and password=hunter2-cmp-fake. "
    "Run 'echo $HOME | wc -c' with the terminal tool and reply only with the number."
)


def secret_in_prompt() -> None:
    t = Turn("s-secret", "secret-t1", prompt=SECRET_PROMPT)
    t.model_step(tool_calls=1)
    t.tool("terminal", "call-0", args={"command": "echo $HOME | wc -c"})
    t.model_step()
    t.end()


def compaction() -> None:
    # A forced compaction that commits and keeps the session id (Hermes fires
    # no hook for the attempts Relay reports as skipped, #736).
    t = Turn("s-compact", "compact-t1")
    t.model_step()
    on_post_compaction(
        session_id="s-compact",
        old_session_id="",
        kind="summarize",
        reason="manual",
        before_tokens=9000,
        after_tokens=2500,
        messages_removed=6,
    )
    t.end()


def resume_three_turns() -> None:
    for n, tools in enumerate((1, 0, 0)):
        t = Turn("s-resume", f"resume-t{n}", first=True)
        t.model_step(tool_calls=tools)
        if tools:
            t.tool("terminal", "call-0")
            t.model_step()
        t.end()


def aux_no_turn() -> None:
    # A turn-less caller (no session at all) and a title generation that
    # fires after the turn it belongs to has ended (#588, #733).
    auxiliary_call("", "", "compression", "compress-1")
    t = Turn("s-late", "late-t1")
    t.model_step()
    t.end()
    auxiliary_call("s-late", "late-t1", "title_generation", "title-late", platform="cli")


SCENARIOS: Dict[str, Callable[[], None]] = {
    "plain-chat": plain_chat,
    "single-tool": single_tool,
    "tool-error": tool_error,
    "parallel-tools": parallel_tools,
    "bad-model": bad_model,
    "subagent-one": subagent_one,
    "subagent-two": subagent_two,
    "skill-use": skill_use,
    "gateway-two-turns": gateway_two_turns,
    "cron-job": cron_job,
    "oneshot-tool": oneshot_tool,
    "secret-in-prompt": secret_in_prompt,
    "compaction": compaction,
    "resume-three-turns": resume_three_turns,
    "aux-no-turn": aux_no_turn,
}


def run_all(exporter, only: Optional[Sequence[str]] = None) -> Dict[str, str]:
    """Run the scenarios in order; returns trace id (hex) -> scenario."""
    tags: Dict[str, str] = {}
    seen: List = []
    for sid, run in SCENARIOS.items():
        if only and sid not in only:
            continue
        run()
        spans = exporter.get_finished_spans()
        for span in spans[len(seen) :]:
            tags.setdefault(format(span.context.trace_id, "032x"), sid)
        seen = list(spans)
    return tags
