// The span summary model (core/span-model.ts): for each kind of span, the
// blocks both UIs draw, in order, with the labels and figures they show.
import { describe, expect, it } from "vitest";

import { outcomeText, spanSummary, turnTokensText, type SummaryBlock, type SummarySpan } from "../src/core/span-model";
import { headerFacts } from "../src/core/lib";

const span = (name: string, attrs: Record<string, any>, over: Partial<SummarySpan> = {}): SummarySpan => ({
  name,
  _attrs: attrs,
  durationMs: 12.5,
  status: null,
  ...over,
});

const shape = (blocks: SummaryBlock[]) =>
  blocks.map((b) => (b.t === "value" || b.t === "error" || b.t === "tools" || b.t === "chips" ? `${b.t}:${b.label}` : b.t));
const facts = (blocks: SummaryBlock[]) => Object.fromEntries(blocks.flatMap((b) => (b.t === "facts" ? b.items.map((f) => [f.label, f.value]) : [])));
const badges = (blocks: SummaryBlock[]) => blocks.flatMap((b) => (b.t === "badges" ? b.items : []));

describe("spanSummary", () => {
  it("reads a tool call: name, outcome, facts, error, command, arguments, result", () => {
    const m = spanSummary(
      span("execute_tool terminal", {
        "tool.name": "terminal",
        "hermes.tool.outcome": "error",
        "hermes.tool.blocked_by": "policy",
        "hermes.tool.decided_by": "user",
        "hermes.tool.target": "/tmp/x",
        "hermes.tool.cpu.utilization.avg": 0.4,
        "error.message": "boom",
        "error.type": "ValueError",
        "exception.stacktrace": "Traceback ...",
        "hermes.tool.command": "ls -la",
        "input.value": '{"cmd":"ls"}',
        "output.value": "files",
        "hermes.preview.output.truncated": "true",
        "hermes.preview.output.original_chars": 12345,
      })
    );
    expect(m.kind).toBe("tool");
    expect(shape(m.blocks)).toEqual([
      "badges",
      "facts",
      "error:error · ValueError",
      "value:command",
      "value:arguments",
      "value:result · preview of 12,345 chars",
    ]);
    expect(badges(m.blocks)).toEqual([
      { text: "terminal", mono: true },
      { text: "error", tone: "bad" },
      { text: "blocked by policy", tone: "bad" },
      { text: "decided by user", note: true },
    ]);
    expect(facts(m.blocks)).toEqual({ target: "/tmp/x", "cpu avg / peak": "0.4 / ?" });
    const err = m.blocks.find((b) => b.t === "error");
    expect(err && err.t === "error" && err.stack).toBe("Traceback ...");
    const args = m.blocks.find((b) => b.t === "value" && b.label === "arguments");
    expect(args && args.t === "value" && args.view.kind).toBe("json");
  });

  it("keeps the badge row of a tool with no labels and leaves out what was not recorded", () => {
    const m = spanSummary(span("execute_tool x", {}));
    expect(m.blocks).toEqual([{ t: "badges", items: [] }]);
  });

  it("reads an LLM call: model, tokens with the breakdown, cost, http tone, messages", () => {
    const m = spanSummary(
      span("hermes.logical_llm_call", {
        "gen_ai.request.model": "gpt-4o",
        "gen_ai.response.model": "gpt-4o-2024",
        "gen_ai.usage.total_tokens": 1500,
        "gen_ai.usage.input_tokens": 1000,
        "gen_ai.usage.output_tokens": 500,
        "gen_ai.usage.cache_read.input_tokens": 200,
        "hermes.cost.usage": 0.0123,
        "llm.response.duration_ms": 900,
        "http.response.status_code": 500,
        "hermes.retry.count": 1,
        "hermes.max_retries": 3,
        "llm.input_messages": JSON.stringify([{ role: "user", content: "hi" }]),
        "llm.output.content": "Done.",
        "gen_ai.system_instructions": "be nice",
      })
    );
    expect(m.kind).toBe("llm");
    expect(shape(m.blocks)).toEqual(["facts", "value:input", "value:response", "value:system instructions"]);
    const f = facts(m.blocks);
    expect(f.model).toBe("gpt-4o");
    expect(f["served by"]).toBe("gpt-4o-2024");
    expect(f.tokens).toBe("1,500 (in 1,000 · out 500 · cache 200)");
    expect(f.retries).toBe("1 of 3");
    expect(f.latency).toBe("900ms");
    const http = m.blocks.flatMap((b) => (b.t === "facts" ? b.items : [])).find((x) => x.label === "http");
    expect(http).toEqual({ label: "http", value: "500", tone: "bad" });
    const input = m.blocks.find((b) => b.t === "value" && b.label === "input");
    expect(input && input.t === "value" && input.view.kind).toBe("messages");
  });

  it("calls an API span's input the prompt and skips system instructions when the input is there", () => {
    const m = spanSummary(span("chat gpt", { "input.value": "prompt text", "output.value": "resp", "gen_ai.system_instructions": "sys" }));
    expect(m.kind).toBe("api");
    expect(shape(m.blocks)).toEqual(["value:prompt", "value:response"]);
  });

  it("reads a turn: status and flags, facts, messages with session links, tool sets, skills", () => {
    const m = spanSummary(
      span("hermes.turn", {
        "hermes.turn.final_status": "failed",
        "hermes.session.kind": "cli",
        "hermes.session.interrupted": true,
        "hermes.session.synthesized": "true",
        "hermes.turn.exit_reason": "max_iterations",
        "hermes.turn.api_call_count": 3,
        "hermes.cost.status": "unknown",
        "input.value": "hi",
        "output.value": "hello",
        "hermes.turn.tools": "read_file,terminal",
        "hermes.turn.tool_commands": "echo a|ls",
        "hermes.turn.skills": "skill-a",
      })
    );
    expect(m.kind).toBe("agent");
    expect(shape(m.blocks)).toEqual(["badges", "facts", "value:user message", "value:final response", "tools:tools · 2", "chips:skills"]);
    expect(badges(m.blocks)).toEqual([
      { text: "failed", tone: "bad" },
      { text: "cli" },
      { text: "interrupted", tone: "bad" },
      { text: "synthesized", hint: "root recreated by the plugin after a restart" },
    ]);
    expect(facts(m.blocks)).toEqual({ exit: "max_iterations", "api calls": "3", cost: "no pricing data" });
    const user = m.blocks.find((b) => b.t === "value" && b.label === "user message");
    expect(user && user.t === "value" && user.links).toBe(true);
    const tools = m.blocks.find((b) => b.t === "tools");
    expect(tools && tools.t === "tools" && tools.tools).toEqual({ tools: ["read_file", "terminal"], outcomes: [], commands: ["echo a", "ls"], targets: [] });
  });

  it("names a tools block without tool names plainly", () => {
    const m = spanSummary(span("hermes.turn", { "hermes.turn.tool_commands": "only cmd" }));
    expect(shape(m.blocks)).toEqual(["badges", "tools:tools"]);
  });

  it("reads a skill load", () => {
    const m = spanSummary(
      span("hermes.skill load", { "hermes.skill.name": "s1", "hermes.skill.result_status": "ok", "hermes.skill.source": "auto", "hermes.skill.path": "/p/s1" })
    );
    expect(m.kind).toBe("skill");
    expect(badges(m.blocks)).toEqual([{ text: "s1", mono: true }, { text: "ok" }, { text: "loaded via auto", note: true }]);
    expect(facts(m.blocks)).toEqual({ path: "/p/s1" });
  });

  it("reads an approval: choice, granted or denied, timed out, wait", () => {
    const granted = spanSummary(
      span("hermes.approval request", {
        "hermes.approval.choice": "once",
        "hermes.approval.granted": "true",
        "hermes.approval.duration_ms": 3000,
        "hermes.approval.command": "git push --force",
      })
    );
    expect(granted.kind).toBe("approval");
    expect(badges(granted.blocks)).toEqual([{ text: "choice: once" }, { text: "granted" }]);
    expect(facts(granted.blocks)).toEqual({ waited: "3.00s" });
    expect(shape(granted.blocks)).toEqual(["badges", "facts", "value:command"]);
    const denied = spanSummary(span("hermes.approval request", { "hermes.approval.granted": false, "hermes.approval.timed_out": "true" }));
    expect(badges(denied.blocks)).toEqual([
      { text: "denied", tone: "bad" },
      { text: "timed out", tone: "bad" },
    ]);
  });

  it("reads a delegation: role, status, sessions, goal and summary", () => {
    const m = spanSummary(
      span("invoke_agent hermes.session", {
        "hermes.span_kind": "subagent",
        "hermes.subagent.role": "planner",
        "hermes.subagent.status": "timeout",
        "hermes.subagent.child_id": "c",
        "hermes.subagent.goal": "plan it",
        "output.value": "summary text",
      })
    );
    expect(m.kind).toBe("subagent");
    expect(badges(m.blocks)).toEqual([{ text: "planner" }, { text: "timeout", tone: "bad" }]);
    expect(facts(m.blocks)).toEqual({ "child session": "c" });
    expect(shape(m.blocks)).toEqual(["badges", "facts", "value:goal", "value:summary"]);
  });

  it("reads a cron run", () => {
    const m = spanSummary(span("hermes.turn", { "hermes.span_kind": "cron", "hermes.cron.job_id": "j1", "input.value": "in", "exception.message": "cronerr" }));
    expect(m.kind).toBe("cron");
    expect(shape(m.blocks)).toEqual(["facts", "error:error", "value:input"]);
  });

  it("gives any other span the generic reading", () => {
    const m = spanSummary(span("weird.span", { "openinference.span.kind": "CHAIN" }, { status: { code: 2 } }));
    expect(m.kind).toBe("other");
    expect(facts(m.blocks)).toEqual({ span: "weird.span", duration: "13ms", status: "error", kind: "CHAIN" });
    expect(spanSummary(span("weird.span", {})).blocks).toHaveLength(1);
  });
});

describe("header texts", () => {
  it("spells a turn's tokens with the breakdown only when it was recorded", () => {
    expect(turnTokensText(headerFacts({}))).toBeNull();
    expect(turnTokensText(headerFacts({ "gen_ai.usage.total_tokens": 42 }))).toBe("42");
    expect(turnTokensText(headerFacts({ "gen_ai.usage.total_tokens": 42, "gen_ai.usage.output_tokens": 2, "gen_ai.usage.cache_read.input_tokens": 9 }))).toBe(
      "42 (in 0 · out 2 · cache read 9)"
    );
  });

  it("joins the final status and the exit reason", () => {
    expect(outcomeText(headerFacts({}))).toBeNull();
    expect(outcomeText(headerFacts({ "hermes.turn.exit_reason": "done" }))).toBe("done");
    expect(outcomeText(headerFacts({ "hermes.turn.final_status": "completed", "hermes.turn.exit_reason": "done" }))).toBe("completed · done");
  });
});
