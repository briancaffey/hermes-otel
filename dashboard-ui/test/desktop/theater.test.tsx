// The theater, the strip of running turns on Live, and the ways into both.
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Page } from "../../src/desktop/page";
import { $openTrace, $paused, $view, $watch, leaveTheater, watch } from "../../src/desktop/state";
import { pull } from "../../src/desktop/theater/tape";
import { serve } from "../desktop-harness";
import { LIVE_STATUS, STATUS, liveSpan, liveTrace } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

const S = 1e9;
let page: Mounted | null = null;
let t0 = 0;
beforeEach(() => {
  t0 = Date.now() * 1e6 - 20 * S;
});
afterEach(() => {
  page?.unmount();
  page = null;
  $view.set("live");
  $openTrace.set(null);
  $paused.set(false);
  $watch.set({ traceId: null, pinned: false, replay: false });
  vi.restoreAllMocks();
});

const span = (id: string, name: string, parent: string | null, from: number, to: number | null, attributes: any = {}, trace = "r1") => ({
  trace_id: trace,
  span_id: id,
  parent_span_id: parent,
  name,
  start_time_unix_nano: t0 + from * S,
  attributes,
  ...(to == null ? { open: true } : { end_time_unix_nano: t0 + to * S, duration_ms: (to - from) * 1000, status: "OK", seq: 1 }),
});
const turn = (trace: string, prompt: string, to: number | null, session = "s1") => [
  span(`${trace}-root`, "invoke_agent hermes.session", null, 0, to, { "hermes.session_id": session }, trace),
  span(
    `${trace}-turn`,
    "hermes.turn",
    `${trace}-root`,
    0,
    to,
    { "input.value": prompt, "hermes.session_id": session, ...(to ? { "output.value": "All done here." } : {}) },
    trace
  ),
];
const tool = (to: number | null) =>
  span("x", "execute_tool terminal", "r1-turn", 2, to, {
    "gen_ai.tool.call.arguments": '{"command":"make test"}',
    ...(to ? { "gen_ai.tool.call.result": '{"output":"12 passed","exit_code":0}' } : {}),
  });

const now = (open: any[]) => ({ live: true, open, now_ns: Date.now() * 1e6 });
const reel = (spans: any[], open: any[]) => ({ live: true, spans, open, cursor: spans.length, now_ns: Date.now() * 1e6 });
const base = () => ({
  "/local/status": LIVE_STATUS,
  "/status": STATUS,
  "/local/traces": { traces: [liveTrace()] },
  "/local/traces/t1": { trace: liveTrace(), spans: [liveSpan()] },
});

describe("Running now, on Live", () => {
  it("says what each running turn is doing and opens it in the theater", async () => {
    const open = [...turn("r1", "Run the tests", null), tool(null)];
    serve({ ...base(), "/local/now": now(open), "/local/theater/r1": reel([], open) });
    page = await mount(<Page />);
    const strip = page.el.querySelector(".ho-now")!;
    expect(strip.textContent).toContain("Running make test");
    expect(strip.textContent).toContain("Run the tests");
    await act(async () => (strip.querySelector("button") as HTMLElement).click());
    await page.settle();
    expect($view.get()).toBe("theater");
    expect($watch.get()).toMatchObject({ traceId: "r1", pinned: true });
    expect(page.el.querySelector(".ho-theater")?.getAttribute("data-state")).toBe("tool");
  });

  it("is not there when nothing runs", async () => {
    serve({ ...base(), "/local/now": now([]) });
    page = await mount(<Page />);
    expect(page.el.querySelector(".ho-now")).toBeNull();
  });
});

describe("A turn whose process went away, on Live", () => {
  it("is not called in progress", async () => {
    const at = (ago: number) => ({ startNs: (Date.now() / 1000 - ago - 1) * S, endNs: (Date.now() / 1000 - ago) * S });
    serve({
      ...base(),
      "/local/now": now([]),
      "/local/traces": { traces: [liveTrace({ traceId: "old", partial: true, ...at(300) }), liveTrace({ traceId: "new", partial: true, ...at(2) })] },
    });
    page = await mount(<Page />);
    const rows = [...page.el.querySelectorAll(".ho-turn")].map((r) => r.textContent);
    expect(rows[0]).toContain("never finished");
    expect(rows[1]).toContain("in progress");
  });
});

describe("Theater", () => {
  it("finds the running turn by itself and shows the act, the screen and the figures", async () => {
    const open = [...turn("r1", "Run the tests", null)];
    serve({ ...base(), "/local/now": now(open), "/local/theater/r1": reel([tool(5)], open) });
    $view.set("theater");
    page = await mount(<Page />);
    const text = page.text();
    expect(page.el.querySelector(".ho-th-sentence")?.textContent).toContain("Ran make test");
    expect(text).toContain("exit 0");
    expect(text).toContain("12 passed");
    expect(text).toContain("Live");
    expect(page.el.querySelector(".ho-root")?.hasAttribute("data-full")).toBe(true);
  });

  it("holds the last turn's answer when nothing runs, and plays it again", async () => {
    serve({
      ...base(),
      "/local/now": now([]),
      "/local/traces": { traces: [liveTrace({ traceId: "r1" })] },
      "/local/theater/r1": reel([...turn("r1", "Run the tests", 9), tool(5)], []),
    });
    $view.set("theater");
    page = await mount(<Page />);
    expect(page.el.querySelector(".ho-theater")?.getAttribute("data-state")).toBe("done");
    expect(page.el.querySelector(".ho-th-answer")?.textContent).toBe("All done here.");
    await click(page, "Replay");
    await page.settle();
    expect(page.el.querySelector(".ho-theater")?.getAttribute("data-state")).toBe("thinking");
    expect(page.el.querySelector(".ho-th-opening")?.textContent).toBe("Run the tests");
    await click(page, "Back to now");
    await page.settle();
    expect(page.el.querySelector(".ho-theater")?.getAttribute("data-state")).toBe("done");
  });

  it("goes to a step that is pressed", async () => {
    serve({ ...base(), "/local/now": now([]), "/local/theater/r1": reel([...turn("r1", "Run the tests", 9), tool(5)], []) });
    watch("r1");
    page = await mount(<Page />);
    await click(page, /make test/);
    await page.settle();
    expect(page.el.querySelector(".ho-th-sentence")?.textContent).toContain("Ran make test");
    expect(page.text()).toContain("Back to now");
  });

  it("lists the other running turns and goes to the one that is pressed", async () => {
    const a = turn("r1", "First question", null);
    const b = turn("r2", "Second question", null, "s2");
    serve({ ...base(), "/local/now": now([...a, ...b]), "/local/theater/r1": reel([], a), "/local/theater/r2": reel([], b) });
    watch("r1");
    page = await mount(<Page />);
    expect(page.el.querySelectorAll(".ho-th-channel")).toHaveLength(2);
    await click(page, /Second question/);
    await page.settle();
    expect(page.el.querySelector(".ho-th-opening")?.textContent).toBe("Second question");
  });

  it("goes on to the newest of two quick turns that came and went, and stays there", async () => {
    const later = (trace: string, from: number) => turn(trace, `Quick ${trace}`, from + 0.5).map((s) => ({ ...s, start_time_unix_nano: t0 + from * S }));
    const ns = (from: number) => ({ startNs: t0 + from * S, endNs: t0 + (from + 0.5) * S });
    serve({
      ...base(),
      "/local/now": now([]),
      "/local/traces": { traces: [liveTrace({ traceId: "r3", ...ns(7) }), liveTrace({ traceId: "r2", ...ns(6) }), liveTrace({ traceId: "r1", ...ns(0) })] },
      "/local/theater/r1": reel(turn("r1", "First", 5), []),
      "/local/theater/r2": reel(later("r2", 6), []),
      "/local/theater/r3": reel(later("r3", 7), []),
    });
    $view.set("theater");
    $watch.set({ traceId: "r1", pinned: false, replay: false });
    page = await mount(<Page />);
    for (let i = 0; i < 3; i++) await page.settle();
    expect($watch.get().traceId).toBe("r3");
    expect(page.el.querySelector(".ho-th-title, .ho-th-prompt")?.textContent ?? page.text()).toContain("Quick r3");
  });

  it("says so when nothing ever ran and when the store is off", async () => {
    serve({ ...base(), "/local/now": now([]), "/local/traces": { traces: [] } });
    $view.set("theater");
    page = await mount(<Page />);
    expect(page.text()).toContain("Nothing is running");
    page.unmount();
    serve({ ...base(), "/local/status": { live: false }, "/local/now": { live: false, open: [], now_ns: 1 } });
    page = await mount(<Page />);
    expect(page.text()).toContain("The local store is off");
  });

  it("closes to the view it was opened from", async () => {
    $view.set("traces");
    watch("r1");
    expect($view.get()).toBe("theater");
    leaveTheater();
    expect($view.get()).toBe("traces");
  });
});

describe("the tape", () => {
  it("asks only for what is new and keeps the rest", async () => {
    const asked: string[] = [];
    const answers = [reel([tool(5)], turn("r9", "q", null)), { ...reel(turn("r9", "q", 9), []), cursor: 3 }];
    serve({ "/local/theater/r9": (p: any) => (asked.push(new URLSearchParams(String(p).split("?")[1]).get("since") ?? "0"), answers.shift()) } as any);
    expect((await pull("k1", "r9")).spans).toHaveLength(3);
    const second = await pull("k1", "r9");
    expect(asked).toEqual(["0", "1"]);
    expect(second.spans.map((s) => s.span_id).sort()).toEqual(["r9-root", "r9-turn", "x"]);
    expect(second.running).toBe(false);
  });

  it("marks a turn that vanished without ending, and what ran in it", async () => {
    const answers = [reel([], [...turn("r8", "q", null).slice(1), { ...tool(null), trace_id: "r8" }]), reel([], [])];
    serve({ "/local/theater/r8": () => answers.shift() } as any);
    await pull("k2", "r8");
    expect((await pull("k2", "r8")).spans).toMatchObject([
      { span_id: "r8-turn", lost: true },
      { span_id: "x", lost: true },
    ]);
  });
});
