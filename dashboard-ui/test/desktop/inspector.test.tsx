// The trace inspector, rendered against fixture routes: the header's figures,
// the waterfall (rows, filter, folding, keys), the selected span's tabs, and
// a backend trace's link, notices and logs.
import React from "react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TraceInspector } from "../../src/desktop/inspector";
import { $fullScreen, $layout, $logFilters, $openSession, $prefs, $view, DEFAULT_LAYOUT, DEFAULT_PREFS } from "../../src/desktop/state";
import { serve } from "../desktop-harness";
import { NOW_NS, STATUS, liveSpan, liveTrace } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  $view.set("live");
  $openSession.set(null);
  $layout.set(DEFAULT_LAYOUT);
});

const T0 = NOW_NS - 5e9;
const span = (id: string, parent: string | null, name: string, startMs: number, endMs: number, attributes: Record<string, any>, status = "OK") =>
  liveSpan({
    span_id: id,
    parent_span_id: parent,
    name,
    start_time_unix_nano: T0 + startMs * 1e6,
    end_time_unix_nano: T0 + endMs * 1e6,
    duration_ms: endMs - startMs,
    status,
    attributes,
  });

const SPANS = [
  span("root", null, "hermes.turn", 0, 4000, {
    "hermes.session_id": "sess-1",
    "gen_ai.request.model": "gpt-4o-mini",
    "gen_ai.usage.total_tokens": 1500,
    "gen_ai.usage.input_tokens": 1200,
    "gen_ai.usage.output_tokens": 300,
    "hermes.cost.usage": 0.0123,
    "hermes.turn.tools": "terminal",
    "hermes.turn.final_status": "completed",
    "hermes.turn.exit_reason": "done",
    "hermes.turn.number": 3,
    "hermes.platform": "cli",
    "input.value": "list the files",
    "output.value": "Here they are.",
  }),
  span("llm", "root", "chat gpt-4o-mini", 100, 1500, {
    "gen_ai.request.model": "gpt-4o-mini",
    "gen_ai.usage.total_tokens": 900,
    "llm.input_messages": JSON.stringify([
      { role: "user", content: "list the files" },
      { role: "assistant", content: "", tool_calls: [{ id: "c1", function: { name: "terminal", arguments: '{"cmd":"ls"}' } }] },
    ]),
  }),
  span(
    "tool",
    "root",
    "execute_tool terminal",
    1600,
    2600,
    { "tool.name": "terminal", "hermes.tool.outcome": "error", "error.message": "permission denied", "input.value": '{"cmd":"ls /root"}' },
    "ERROR"
  ),
  span("grand", "tool", "subprocess", 1700, 2500, { "openinference.span.kind": "CHAIN" }),
];

const LIVE_ROUTES = {
  "/status": STATUS,
  "/local/traces/t1": { trace: liveTrace({ rootName: "hermes.turn", error: true, durationMs: 4000, spanCount: 4 }), spans: SPANS },
  "/local/logs/search": {
    logs: [
      { seq: 1, time_unix_nano: T0 + 1.7e9, level: "ERROR", logger: "tools", body: "terminal failed", trace_id: "t1", span_id: "tool" },
      { seq: 2, time_unix_nano: T0 + 0.2e9, level: "INFO", logger: "agent", body: "calling the model", trace_id: "t1", span_id: "llm" },
    ],
  },
};

async function open(routes: Record<string, unknown> = LIVE_ROUTES, props: Partial<React.ComponentProps<typeof TraceInspector>> = {}) {
  const calls = serve(routes).calls;
  view = await mount(<TraceInspector traceId="t1" row={null} source="local" onClose={() => undefined} {...props} />);
  return calls;
}

const rows = () => [...view!.el.querySelectorAll("[role=treeitem]")].map((r) => r.querySelector(".ho-wf-name")?.textContent);
const selectedRow = () => view!.el.querySelector("[role=treeitem][aria-selected=true] .ho-wf-name")?.textContent;
const panelName = () => view!.el.querySelector(".ho-insp-span-name")?.textContent;

async function type(label: string, value: string) {
  const input = view!.el.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function key(k: string) {
  const target = view!.el.querySelector("[role=treeitem][aria-selected=true]")!;
  await act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
}

describe("TraceInspector header", () => {
  it("folds the turn's figures to one line until they are asked for", async () => {
    await open();
    const head = view!.el.querySelector(".ho-insp-head")!;
    expect(head.querySelector(".ho-insp-brief")?.textContent).toBe("gpt-4o-mini · 1,500 (in 1,200 · out 300) · completed · done");
    expect(head.querySelector(".ho-facts")).toBeNull();
    await click(view!, "Turn details");
    expect(head.querySelector(".ho-facts")?.textContent).toContain("$0.0123");
    expect(head.querySelector(".ho-insp-brief")).toBeNull();
    expect($layout.get().turnFacts).toBe(true);
  });

  it("shows the trace, how it went and the turn's figures", async () => {
    await open();
    await click(view!, "Turn details");
    const text = view!.el.querySelector(".ho-insp-head")!.textContent || "";
    expect(view!.el.querySelector(".ho-insp-title")?.textContent).toBe("hermes.turn");
    expect(text).toContain("error");
    expect(text).toContain("4.00s");
    expect(text).toContain("gpt-4o-mini");
    expect(text).toContain("1,500 (in 1,200 · out 300)");
    expect(text).toContain("$0.0123");
    expect(text).toContain("completed · done");
    expect(text).toContain("terminal");
    expect(text).not.toContain("by agent");
  });

  it("links the session to the Sessions view and the logs to the Logs view", async () => {
    await open();
    await click(view!, "Turn details");
    await click(view!, "sess-1");
    expect($view.get()).toBe("sessions");
    expect($openSession.get()).toBe("sess-1");
    await click(view!, "Show this trace's logs");
    expect($view.get()).toBe("logs");
    expect($logFilters.get().traceId).toBe("t1");
  });

  it("says when the cost was not priced rather than showing a figure", async () => {
    const root = { ...SPANS[0], attributes: { ...SPANS[0].attributes, "hermes.cost.usage": undefined, "hermes.cost.status": "unknown" } };
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: [root] } });
    expect(view!.text()).toContain("no pricing data");
  });

  it("closes", async () => {
    const onClose = vi.fn();
    await open(LIVE_ROUTES, { onClose });
    await click(view!, "Close");
    expect(onClose).toHaveBeenCalled();
  });

  it("draws the agent breakdown when the turn delegated", async () => {
    const sub = span("sub", "root", "invoke_agent hermes.session", 200, 900, {
      "hermes.span_kind": "subagent",
      "hermes.subagent.role": "planner",
      "hermes.subagent.usage.total_tokens": 400,
      "hermes.subagent.cost.usage": 0.01,
    });
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: [...SPANS, sub] } });
    await click(view!, "Turn details");
    const table = view!.el.querySelector("table[aria-label='Cost and tokens by agent']");
    expect(table?.textContent).toContain("planner");
    expect(table?.textContent).toContain("whole run");
    expect(view!.text()).toContain("tokens (main)");
  });
});

describe("TraceInspector waterfall", () => {
  it("draws one row per span in tree order with the root selected", async () => {
    await open();
    expect(rows()).toEqual(["hermes.turn", "chat gpt-4o-mini", "execute_tool terminal", "subprocess"]);
    expect(selectedRow()).toBe("hermes.turn");
    expect(panelName()).toBe("hermes.turn");
    expect(view!.el.querySelectorAll(".ho-wf-bar-error")).toHaveLength(1);
    expect(view!.el.querySelector(".ho-wf-axis")?.textContent).toContain("4.00s");
  });

  it("filters by name and to errors, keeping ancestors for context", async () => {
    await open();
    await type("Filter spans", "subproc");
    expect(rows()).toEqual(["hermes.turn", "execute_tool terminal", "subprocess"]);
    expect(view!.el.querySelectorAll(".ho-wf-context")).toHaveLength(2);
    await type("Filter spans", "");
    await click(view!, "Errors 1");
    expect(rows()).toEqual(["hermes.turn", "execute_tool terminal"]);
  });

  it("folds a subtree from the keyboard and moves the selection with the arrows", async () => {
    await open();
    await key("ArrowDown");
    expect(selectedRow()).toBe("chat gpt-4o-mini");
    await key("ArrowDown");
    expect(selectedRow()).toBe("execute_tool terminal");
    expect(panelName()).toBe("execute_tool terminal");
    await key("ArrowLeft");
    expect(rows()).toEqual(["hermes.turn", "chat gpt-4o-mini", "execute_tool terminal"]);
    await key("ArrowRight");
    expect(rows()).toContain("subprocess");
    await click(view!, "Collapse all");
    expect(rows()).toEqual(["hermes.turn"]);
    await click(view!, "Expand all");
    expect(rows()).toHaveLength(4);
  });
});

describe("TraceInspector model call phases", () => {
  const call = (attributes: Record<string, any>) => [
    // The root repeats its call's totals, as a real turn does; it must not be counted as a call.
    span("root", null, "hermes.turn", 0, 4000, {
      "gen_ai.usage.output_tokens": attributes["gen_ai.usage.output_tokens"],
      "gen_ai.usage.reasoning.output_tokens": attributes["gen_ai.usage.reasoning.output_tokens"],
    }),
    span("chat", "root", "chat qwen4", 0, 4000, { "gen_ai.operation.name": "chat", ...attributes }),
  ];
  const widths = (cls: string) => view!.el.querySelector<HTMLElement>(`[data-span=chat] .${cls}`)?.style.width;

  it("divides a call into the wait for the first chunk, thinking and the answer", async () => {
    const spans = call({ "gen_ai.usage.output_tokens": 200, "gen_ai.usage.reasoning.output_tokens": 150, "hermes.api.ttfc_ms": 1000 });
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans } });
    // 1 s of 4 s waiting; the other 75% split 150 : 50 by tokens.
    expect([widths("ho-wf-phase-wait"), widths("ho-wf-phase-think"), widths("ho-wf-phase-out")]).toEqual(["25%", "56.25%", "18.75%"]);
    expect(view!.el.querySelector("[data-span=chat] .ho-wf-bar")?.getAttribute("title")).toBe(
      "first chunk after 1.00s · thinking about 2.25s (150 tokens) · answer about 750ms (50 tokens)"
    );
    expect(view!.el.querySelector(".ho-wf-legend")?.textContent).toContain("thinking");
    // The legend adds the time in each state over the calls that are divided.
    expect(view!.el.querySelector(".ho-wf-legend")?.textContent?.replace(/\s+/g, " ").trim()).toBe("wait 1.00s thinking 2.25s answer 750ms");
  });

  it("splits by tokens alone when no time to first chunk was recorded", async () => {
    const spans = call({ "llm.token_count.completion": 100, "llm.token_count.completion_details.reasoning": 40 });
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans } });
    expect([widths("ho-wf-phase-wait"), widths("ho-wf-phase-think"), widths("ho-wf-phase-out")]).toEqual(["0%", "40%", "60%"]);
  });

  it("leaves the bar whole, with no legend, when the call reports no reasoning tokens", async () => {
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: call({ "gen_ai.usage.output_tokens": 200, "hermes.api.ttfc_ms": 1000 }) } });
    expect(view!.el.querySelector(".ho-wf-phase")).toBeNull();
    expect(view!.el.querySelector(".ho-wf-legend")).toBeNull();
    expect(view!.el.querySelector("[data-span=chat] .ho-wf-bar")).not.toBeNull();
  });
});

describe("TraceInspector background work", () => {
  it("marks where the turn ended when a background sub-agent ran on after it", async () => {
    const sub = span("sub", "root", "invoke_agent hermes.session", 3000, 9000, { "hermes.span_kind": "subagent", "hermes.subagent.role": "leaf" });
    const child = span("subroot", "sub", "hermes.turn", 3200, 8800, {});
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: [...SPANS, sub, child] } });
    expect(view!.el.querySelector(".ho-wf-after")?.textContent).toBe(
      "The turn ended at 4.00s. A sub-agent it started in the background ran on for 5.00s more."
    );
    const marks = [...view!.el.querySelectorAll<HTMLElement>(".ho-wf-mark")];
    expect(marks.length).toBe(view!.el.querySelectorAll("[role=treeitem]").length);
    expect(parseFloat(marks[0].style.left)).toBeCloseTo((4000 / 9000) * 100, 1);
  });

  it("says nothing when every span ended within the turn", async () => {
    await open();
    expect(view!.el.querySelector(".ho-wf-after")).toBeNull();
    expect(view!.el.querySelector(".ho-wf-mark")).toBeNull();
  });
});

describe("TraceInspector layout", () => {
  it("puts the waterfall away, leaving the span's path and a way to step through the spans", async () => {
    await open();
    await click(view!, "Hide the waterfall");
    expect(view!.el.querySelector(".ho-wf")).toBeNull();
    expect($layout.get().waterfallHidden).toBe(true);
    const path = () => [...view!.el.querySelectorAll(".ho-insp-path-step")].map((b) => b.textContent);
    expect(path()).toEqual(["hermes.turn"]);
    await click(view!, "Next span");
    expect(path()).toEqual(["hermes.turn", "chat gpt-4o-mini"]);
    expect(view!.el.querySelector(".ho-insp-span-name")?.textContent).toBe("chat gpt-4o-mini");
    await click(view!, "hermes.turn");
    expect(path()).toEqual(["hermes.turn"]);
    await click(view!, "Show the waterfall");
    expect(view!.el.querySelector(".ho-wf")).not.toBeNull();
  });

  it("resizes the waterfall from the divider's keys and resets it", async () => {
    await open();
    const bar = view!.el.querySelector("[role=separator][aria-label='Resize the waterfall']")!;
    await act(async () => void bar.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    expect($layout.get().waterfallHeight).toBeGreaterThanOrEqual(72);
    expect(view!.el.querySelector(".ho-wf")?.classList.contains("ho-wf-sized")).toBe(true);
    await act(async () => void bar.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect($layout.get().waterfallHeight).toBeNull();
  });

  it("goes full screen from the header, and leaves on Escape or when the trace closes", async () => {
    await open();
    await click(view!, "Full screen");
    expect($fullScreen.get()).toBe(true);
    // Full screen has no list to hide.
    expect(view!.el.querySelector("[aria-label='Hide the list']")).toBeNull();
    await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect($fullScreen.get()).toBe(false);
    await click(view!, "Full screen");
    view!.unmount();
    view = null;
    expect($fullScreen.get()).toBe(false);
  });

  it("hides and shows the list it was opened from", async () => {
    await open();
    await click(view!, "Hide the list");
    expect($layout.get().listHidden).toBe(true);
    await click(view!, "Show the list");
    expect($layout.get().listHidden).toBe(false);
  });
});

describe("TraceInspector span tabs", () => {
  it("summarises the selected span with the shared model", async () => {
    await open();
    expect(view!.text()).toContain("user message");
    expect(view!.text()).toContain("list the files");
    await click(view!, /execute_tool terminal/);
    expect(view!.text()).toContain("permission denied");
    expect(view!.text()).toContain("arguments");
    await click(view!, /chat gpt-4o-mini/);
    expect(view!.el.querySelectorAll(".ho-msg")).toHaveLength(2);
    expect(view!.el.querySelector(".ho-msg[data-role=assistant] .ho-v-call")?.textContent).toContain("terminal");
  });

  it("lists every attribute grouped by prefix, with a filter", async () => {
    await open();
    await click(view!, "Attributes");
    const groups = [...view!.el.querySelectorAll(".ho-insp-group h3")].map((h) => h.textContent);
    expect(groups.slice(0, 2)).toEqual(["hermes", "gen_ai"]);
    expect(view!.text()).toContain("hermes.turn.number");
    await type("Filter attributes", "platform");
    expect(view!.text()).toContain("hermes.platform");
    expect(view!.text()).not.toContain("hermes.turn.number");
  });

  it("shows the trace's log lines narrowed to the selected span", async () => {
    const calls = await open();
    await click(view!, /execute_tool terminal/);
    await click(view!, "Logs");
    expect(calls.some((c) => c.startsWith("/local/logs/search") && c.includes("trace_id=t1"))).toBe(true);
    expect(view!.text()).toContain("terminal failed");
    expect(view!.text()).not.toContain("calling the model");
    expect(view!.text()).toContain("1 line of 2 in this trace");
    await click(view!, "Whole trace");
    expect(view!.text()).toContain("calling the model");
  });

  it("shows the span as the source recorded it", async () => {
    await open();
    await click(view!, "Raw");
    expect(view!.el.querySelector(".ho-insp-raw pre")?.textContent).toContain('"span_id": "root"');
  });
});

describe("TraceInspector on a backend", () => {
  const otlp = (spanId: string, parent: string | null, name: string, startMs: number, endMs: number) => ({
    spanId,
    parentSpanId: parent,
    name,
    startTimeUnixNano: String(T0 + startMs * 1e6),
    endTimeUnixNano: String(T0 + endMs * 1e6),
    attributes: [{ key: "gen_ai.request.model", value: { stringValue: "m-1" } }],
  });
  const ROUTES = {
    "/status": STATUS,
    "/traces/t1": {
      batches: [{ scopeSpans: [{ spans: [otlp("a", null, "hermes.turn", 0, 1000), otlp("b", "a", "chat gpt-4o-mini", 10, 900)] }] }],
      ui_url: "http://jaeger.local/trace/t1",
      truncated: true,
      span_count: 40,
    },
  };

  it("offers the backend's own page and says the trace was cut short", async () => {
    await open(ROUTES, { source: "jaeger-local" });
    expect(rows()).toEqual(["hermes.turn", "chat gpt-4o-mini"]);
    expect(view!.el.querySelector("[aria-label='Open in jaeger-local']")).not.toBeNull();
    expect(view!.text()).toContain("only the first spans of 40");
  });

  it("explains that the backend serves no logs", async () => {
    await open(ROUTES, { source: "jaeger-local" });
    await click(view!, "Logs");
    expect(view!.text()).toContain("No logs from this backend");
  });

  it("reads a failed request as an error", async () => {
    await open({ ...ROUTES, "/traces/t1": new Error('502: {"detail":"jaeger unreachable","kind":"backend"}') }, { source: "jaeger-local" });
    expect(view!.el.querySelector("[role=alert]")?.textContent).toContain("jaeger unreachable");
  });
});

describe("TraceInspector context line", () => {
  // A 10 s turn: a call that waits 1 s and then writes 1,000 tokens in 1 s, a
  // tool, a sub-agent with a call of its own, and a last call with no first-chunk time.
  const turn = [
    span("root", null, "hermes.turn", 0, 10000, { "gen_ai.usage.input_tokens": 52000, "gen_ai.usage.output_tokens": 3000 }),
    span("c1", "root", "chat qwen4", 0, 2000, { "gen_ai.usage.input_tokens": 12000, "gen_ai.usage.output_tokens": 1000, "hermes.api.ttfc_ms": 1000 }),
    span("t1", "root", "execute_tool terminal", 2000, 4000, {}),
    span("sub", "root", "delegate_task", 4000, 8000, { "hermes.span_kind": "subagent" }),
    span("c3", "sub", "chat qwen4", 5000, 7000, { "gen_ai.usage.input_tokens": 4000, "gen_ai.usage.output_tokens": 500 }),
    span("c4", "root", "chat qwen4", 8000, 10000, { "llm.token_count.prompt": 16000, "llm.token_count.completion": 2000 }),
  ];
  const routes = { ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: turn } };
  const ticks = () => [...view!.el.querySelectorAll(".ho-ctx-axis .ho-wf-tick")].map((n) => n.textContent);

  const corners = (path: Element) =>
    (path.getAttribute("d") || "")
      .split(/[ML]/)
      .filter(Boolean)
      .map((c) => c.trim().split(" ").map(Number));

  it("runs down the rows with tokens across: a step to each call's input, a slope over its row", async () => {
    await open(routes);
    const paths = [...view!.el.querySelectorAll(".ho-wf-rows .ho-ctx-layer path")];
    // The turn's own agent, then the sub-agent's dashed line.
    expect(paths.map((p) => p.getAttribute("class"))).toEqual(["ho-ctx-line", "ho-ctx-line ho-ctx-line-sub"]);
    // Six rows: the turn, its first call, the tool, the sub-agent, the sub-agent's call, the last call.
    expect(view!.el.querySelector(".ho-ctx-layer svg")?.getAttribute("viewBox")).toBe("0 0 100 6");
    // The axis runs 0 to 25,000, so a token count is 1/250 of the way across.
    // 12,000 from the top down to the first call's row, 13,000 across it; straight down past the
    // tool and the sub-agent; 16,000 then 18,000 across the last call's row, and down to the end.
    expect(corners(paths[0])).toEqual([
      [48, 0],
      [48, 1.25],
      [52, 1.75],
      [52, 5.25],
      [64, 5.25],
      [72, 5.75],
      [72, 6],
    ]);
    // The sub-agent's line is only on its own call's row.
    expect(corners(paths[1])).toEqual([
      [16, 4.25],
      [16, 4.25],
      [18, 4.75],
    ]);
  });

  it("has a token axis under the rows, smallest at the left", async () => {
    await open(routes);
    expect(ticks()).toEqual(["0", "5.0k", "10.0k", "15.0k", "20.0k", "25.0k"]);
    expect(view!.el.querySelector(".ho-ctx-label")?.textContent?.trim()).toBe("context, thousands of tokens");
    $prefs.set({ ...$prefs.get(), contextChart: "tokens" });
    await act(async () => {});
    expect(ticks()).toEqual(["0", "5,000", "10,000", "15,000", "20,000", "25,000"]);
    $prefs.set({ ...$prefs.get(), contextChart: "off" });
    await act(async () => {});
    expect(view!.el.querySelector(".ho-ctx-layer")).toBeNull();
    expect(view!.el.querySelector(".ho-ctx-axis")).toBeNull();
    $prefs.set(DEFAULT_PREFS);
  });

  // A 20 s turn that compacts: a title written beside the first call, a summary
  // attempt that fails, the summary that is written, the call sent the rebuilt
  // context under a new session id, a delegated task (a turn inside the turn) and a last call.
  const aux = (task: string) => ({ "hermes.query_source": "auxiliary", "hermes.auxiliary.task": task, "hermes.call_role": `auxiliary:${task}` });
  const compacting = [
    span("root", null, "hermes.turn", 0, 20000, {}),
    span("c1", "root", "chat qwen4", 0, 2000, { "gen_ai.usage.input_tokens": 30000, "gen_ai.usage.output_tokens": 1000, "session.id": "s1" }),
    span("title", "root", "chat qwen4", 0, 1000, { "gen_ai.usage.input_tokens": 200, "gen_ai.usage.output_tokens": 10, ...aux("title_generation") }),
    span("sum0", "root", "chat flash", 3000, 3100, { ...aux("compression") }, "ERROR"),
    span("sum1", "root", "chat qwen4", 4000, 8000, { "gen_ai.usage.input_tokens": 9000, "gen_ai.usage.output_tokens": 4000, ...aux("compression") }),
    span("c2", "root", "chat qwen4", 10000, 12000, { "gen_ai.usage.input_tokens": 20000, "gen_ai.usage.output_tokens": 500, "session.id": "s2" }),
    span("task", "root", "invoke_agent hermes.session", 12000, 16000, {}),
    span("task-turn", "task", "hermes.turn", 12000, 16000, {}),
    span("c3", "task-turn", "chat qwen4", 13000, 15000, { "gen_ai.usage.input_tokens": 5000, "gen_ai.usage.output_tokens": 100, "session.id": "s9" }),
    span("c4", "root", "chat qwen4", 16000, 20000, { "gen_ai.usage.input_tokens": 20600, "gen_ai.usage.output_tokens": 400, "session.id": "s2" }),
  ];
  it("keeps helper calls and a delegated task off the turn's line, and steps back left where the context was compacted", async () => {
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: compacting } });
    const paths = [...view!.el.querySelectorAll(".ho-wf-rows .ho-ctx-layer path")];
    expect(paths.map((p) => p.getAttribute("class"))).toEqual(["ho-ctx-line", "ho-ctx-line ho-ctx-line-sub", "ho-ctx-drop"]);
    // Ten rows. The axis runs 0 to 50,000 (the title's 200 is not on it), so a token count is 1/500 of the way across.
    const main = corners(paths[0]);
    expect(main).toEqual([
      [60, 0],
      [60, 1.25],
      [62, 1.75],
      // Straight down to the row of the summary that was written, and back left there to what the next call is sent.
      [62, 4.5],
      [40, 4.5],
      [40, 5.25],
      [41, 5.75],
      [41, 9.25],
      [41.2, 9.25],
      [42, 9.75],
      [42, 10],
    ]);
    // The line only ever runs down the rows: it never goes back to an earlier one.
    expect(main.every(([, cy], i) => i === 0 || cy >= main[i - 1][1])).toBe(true);
    // The delegated task has a line of its own, on its own call's row.
    expect(corners(paths[1])).toEqual([
      [10, 8.25],
      [10, 8.25],
      [10.2, 8.75],
    ]);
    // The step back is dashed and named.
    expect(corners(paths[2])).toEqual([
      [62, 4.5],
      [40, 4.5],
    ]);
    const marks = [...view!.el.querySelectorAll(".ho-ctx-mark")];
    expect(marks.map((m) => m.textContent)).toEqual(["compacted 31.0k → 20.0k"]);
    expect(marks.map((m) => m.getAttribute("title"))).toEqual(["compacted 31.0k → 20.0k at 8.00s. 1 summary call rewrote the conversation."]);
    expect(ticks()).toEqual(["0", "10.0k", "20.0k", "30.0k", "40.0k", "50.0k"]);
  });

  it("marks a context that shrank with no compaction on record, and one a session change gives away", async () => {
    const calls = (second: Record<string, any>) => [
      span("root", null, "hermes.turn", 0, 10000, {}),
      span("c1", "root", "chat qwen4", 0, 2000, { "gen_ai.usage.input_tokens": 30000, "gen_ai.usage.output_tokens": 1000, "session.id": "s1" }),
      span("c2", "root", "chat qwen4", 6000, 10000, { "gen_ai.usage.output_tokens": 500, ...second }),
    ];
    const marks = () => [...view!.el.querySelectorAll(".ho-ctx-mark")].map((m) => [m.getAttribute("data-reason"), m.textContent]);
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: calls({ "gen_ai.usage.input_tokens": 12000, "session.id": "s1" }) } });
    expect(marks()).toEqual([["shrank", "context shrank 31.0k → 12.0k"]]);
    view!.unmount();
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: calls({ "gen_ai.usage.input_tokens": 12000, "session.id": "s2" }) } });
    expect(marks()).toEqual([["compaction", "compacted 31.0k → 12.0k"]]);
    view!.unmount();
    // The last call's reasoning is not sent back, so the next input is under input + output: not a rebuild.
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: calls({ "gen_ai.usage.input_tokens": 30400, "session.id": "s1" }) } });
    expect(marks()).toEqual([]);
  });

  it("is left out when no model call reports its input", async () => {
    await open({ ...LIVE_ROUTES, "/local/traces/t1": { trace: liveTrace(), spans: [span("root", null, "hermes.turn", 0, 1000, {})] } });
    expect(view!.el.querySelector(".ho-ctx-layer")).toBeNull();
    expect(view!.el.querySelector(".ho-ctx-axis")).toBeNull();
  });
});
