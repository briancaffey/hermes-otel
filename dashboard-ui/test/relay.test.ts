// Reading NeMo Relay's spans and logs, and the 2.0 tree (milestone B, #742-#747):
// the kinds of its OpenInference names, the inspector panes, the waterfall's
// single-attempt collapse and the log rows with no body.
import { describe, expect, it } from "vitest";

import { collapseSingleAttempts, flatten, kindOf, type TreeSpan } from "../src/core/lib";
import { emptyBodySummary } from "../src/core/logs-lib";
import { looksLikeScopeValue, spanSummary, type SummaryBlock } from "../src/core/span-model";

const node = (spanId: string, name: string, attrs: Record<string, any> = {}, children: TreeSpan[] = []): TreeSpan => ({
  spanId,
  parentSpanId: null,
  name,
  startNs: 0,
  endNs: 1,
  durationMs: 1,
  status: null,
  _attrs: attrs,
  children: children.map((c) => ({ ...c, parentSpanId: spanId })),
});

const labels = (blocks: SummaryBlock[]) => blocks.flatMap((b) => (b.t === "value" ? [b.label] : []));
const facts = (blocks: SummaryBlock[]) => Object.fromEntries(blocks.flatMap((b) => (b.t === "facts" ? b.items.map((f) => [f.label, f.value]) : [])));

describe("Relay's OpenInference names (#743)", () => {
  it("classifies the session, model-call and tool spans", () => {
    expect(kindOf("hermes.session", { "openinference.span.kind": "AGENT" })).toBe("session");
    expect(kindOf("openai.chat_completions", { "openinference.span.kind": "LLM" })).toBe("api");
    expect(kindOf("read_file", { "openinference.span.kind": "TOOL" })).toBe("tool");
    expect(kindOf("anthropic.messages", { "openinference.span.kind": "llm" })).toBe("api");
    expect(kindOf("read_file", {})).toBe("other");
  });

  it("fills the model call's panes from llm.input_messages and output", () => {
    const m = spanSummary({
      name: "openai.chat_completions",
      _attrs: { "openinference.span.kind": "LLM", "llm.input_messages": "[]", "output.value": "ok", "llm.model_name": "m" },
      durationMs: 1,
      status: null,
    });
    expect(m.kind).toBe("api");
    expect(labels(m.blocks)).toEqual(["prompt", "response"]);
  });

  it("does not show Relay's scope JSON as the user message", () => {
    const m = spanSummary({
      name: "hermes.turn",
      _attrs: { "input.value": '{"cwd": "/w"}', "output.value": '{"outcome": "success"}', "hermes.execution_surface": "cli" },
      durationMs: 1,
      status: null,
    });
    expect(labels(m.blocks)).toEqual(["scope input", "scope output"]);
    expect(facts(m.blocks).surface).toBe("cli");
    expect(looksLikeScopeValue("plain")).toBe(false);
  });

  it("shows a logical call's role (#744)", () => {
    const m = spanSummary({ name: "hermes.logical_llm_call", _attrs: { "hermes.call_role": "auxiliary:title_generation" }, durationMs: 1, status: null });
    expect(facts(m.blocks).role).toBe("auxiliary:title_generation");
  });
});

describe("collapseSingleAttempts (#744)", () => {
  it("shows a logical call with one attempt as that attempt", () => {
    const tree = [node("t", "hermes.turn", {}, [node("l", "hermes.logical_llm_call", { "hermes.call_role": "primary" }, [node("c", "chat m")])])];
    const rows = flatten(collapseSingleAttempts(tree));
    expect(rows.map((r) => [r.span.name, r.depth, r.span.note ?? null])).toEqual([
      ["hermes.turn", 0, null],
      ["chat m", 1, "primary"],
    ]);
    expect(rows[1].span.collapsedFrom).toBe("l");
    expect(rows[1].span._attrs["hermes.call_role"]).toBe("primary");
    expect(rows[1].span.parentSpanId).toBe("t");
    // the input tree is left as it was
    expect(tree[0].children[0].name).toBe("hermes.logical_llm_call");
  });

  it("keeps a logical call with retries and numbers its attempts", () => {
    const tree = [node("l", "hermes.logical_llm_call", { "hermes.call_role": "primary" }, [node("a", "chat m"), node("b", "chat m")])];
    const rows = flatten(collapseSingleAttempts(tree));
    expect(rows.map((r) => [r.span.name, r.span.note])).toEqual([
      ["hermes.logical_llm_call", "2 attempts · primary"],
      ["chat m", "attempt 1 of 2"],
      ["chat m", "attempt 2 of 2"],
    ]);
  });

  it("shows a helper call made between two attempts inside the retried call", () => {
    const at = (n: TreeSpan, startNs: number, endNs: number): TreeSpan => ({ ...n, startNs, endNs });
    const aux = { "hermes.call_role": "auxiliary:compression" };
    const tree = [
      node("t", "hermes.turn", {}, [
        at(node("l", "hermes.logical_llm_call", { "hermes.call_role": "primary" }, [at(node("a", "chat m"), 10, 11), at(node("b", "chat m"), 40, 50)]), 10, 50),
        at(node("x", "hermes.logical_llm_call", aux, [at(node("s", "chat m"), 12, 39)]), 12, 39),
        // a helper that overlaps an attempt ran beside the call, and stays beside it
        at(node("y", "hermes.logical_llm_call", { "hermes.call_role": "auxiliary:title_generation" }, [at(node("u", "chat m"), 45, 60)]), 45, 60),
      ]),
    ];
    const rows = flatten(collapseSingleAttempts(tree));
    expect(rows.map((r) => [r.span.spanId, r.depth, r.span.note ?? null])).toEqual([
      ["t", 0, null],
      ["l", 1, "2 attempts · primary"],
      ["a", 2, "attempt 1 of 2"],
      ["s", 2, "auxiliary:compression"],
      ["b", 2, "attempt 2 of 2"],
      ["u", 1, "auxiliary:title_generation"],
    ]);
  });

  it("collapses Relay's OpenInference call too", () => {
    const tree = [node("l", "hermes.logical_llm_call", {}, [node("c", "openai.chat_completions", { "openinference.span.kind": "LLM" })])];
    expect(flatten(collapseSingleAttempts(tree)).map((r) => r.span.name)).toEqual(["openai.chat_completions"]);
  });
});

describe("emptyBodySummary (#747)", () => {
  it("summarises Relay's mark fields when the body is empty", () => {
    const text = emptyBodySummary({
      body: "",
      event_name: "llm.chunk",
      attributes: { nemo_relay_mark_name: "llm.chunk", body_index: 3, body_delta: "Hel", "service.name": "x" },
    });
    expect(text).toBe("delta=Hel index=3");
  });
  it("falls back to any scalar attribute, and says nothing for a row with a body", () => {
    expect(emptyBodySummary({ attributes: { "skill.name": "x", nested: { a: 1 } } })).toBe("skill.name=x");
    expect(emptyBodySummary({ body: "hi", attributes: { a: 1 } })).toBe("");
    expect(emptyBodySummary({ attributes: {} })).toBe("");
  });
});
