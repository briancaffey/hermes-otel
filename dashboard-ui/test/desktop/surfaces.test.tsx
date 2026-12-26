// The chat pane and the status-bar item, rendered against fixture routes.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { host } from "@hermes/plugin-sdk";

import { pickLiveRow, SessionPane } from "../../src/desktop/surfaces/pane";
import { StatusItem, StatusTip } from "../../src/desktop/surfaces/statusbar";
import { rowFromLive } from "../../src/core/lib";
import { deriveStats } from "../../src/core/live-stats";
import { $logFilters, $openSession, $openTrace, $prefs, $view, DEFAULT_PREFS } from "../../src/desktop/state";
import { serve } from "../desktop-harness";
import { LIVE_STATUS, NOW_NS, liveSpan, liveTrace } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  host.state.focusedStoredSessionId.set(null);
  $prefs.set(DEFAULT_PREFS);
  $openTrace.set(null);
  $openSession.set(null);
  $view.set("live");
  vi.restoreAllMocks();
});

const TURNS = [
  liveTrace({ traceId: "t3", startNs: NOW_NS - 3e9, durationMs: 4000, tokens: 100, cost: 0.002, partial: true, turn: 3 }),
  liveTrace({ traceId: "t2", startNs: NOW_NS - 20e9, durationMs: 2000, tokens: 50, cost: null, error: true, turn: 2 }),
  liveTrace({ traceId: "t1", startNs: NOW_NS - 60e9, durationMs: 1000, tokens: 42, cost: 0.0012, turn: 1 }),
];

const ROUTES = {
  "/local/status": LIVE_STATUS,
  "/local/traces": { traces: TURNS },
  "/local/sessions": {
    live: true,
    sessions: [{ session: "sess-1", turns: 3, toolCalls: 7, subagentTokens: 30, errors: 1, startNs: 0, endNs: 0, traceIds: [] }],
  },
};

describe("chat pane", () => {
  it("invites a first message when no chat is in focus", async () => {
    serve(ROUTES);
    m = await mount(<SessionPane />);
    expect(m.el.querySelector(".ho-pane")).not.toBeNull();
    expect(m.text()).toContain("Send a message: this chat's turns will appear here");
  });

  it("asks the local store for the focused chat's turns and shows its totals", async () => {
    host.state.focusedStoredSessionId.set("sess-1");
    const { calls } = serve(ROUTES);
    m = await mount(<SessionPane />);
    const turnsCall = calls.find((c) => c.startsWith("/local/traces?"))!;
    expect(turnsCall).toContain("session=sess-1");
    expect(turnsCall).toContain("lookback_hours=168");
    const figures = m.el.querySelector(".ho-pane-figures")!.textContent;
    expect(figures).toContain("Turns3");
    expect(figures).toContain("192"); // 100 + 50 + 42 tokens
    expect(figures).toContain("incl. 30 subagent");
    expect(figures).toContain("Tool calls7");
    expect(figures).toContain("Errors1turn failed");
    expect(figures).toContain("7.00s"); // total time
    expect(figures).toContain("2.33s per turn");
  });

  it("shows a cost only when it was priced, never a zero", async () => {
    host.state.focusedStoredSessionId.set("sess-1");
    serve({ ...ROUTES, "/local/traces": { traces: [liveTrace({ cost: null })] } });
    m = await mount(<SessionPane />);
    const figures = m.el.querySelector(".ho-pane-figures")!.textContent;
    expect(figures).toContain("Cost—no pricing data");
    expect(figures).not.toContain("$0");
  });

  it("lists the turns newest first and says when one is running", async () => {
    host.state.focusedStoredSessionId.set("sess-1");
    serve(ROUTES);
    m = await mount(<SessionPane />);
    const rows = [...m.el.querySelectorAll(".ho-rows .ho-turn")];
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("in progress");
    expect(m.el.querySelector(".ho-pane-head")!.textContent).toContain("a turn is in progress");
  });

  describe("live trace", () => {
    // The running turn t3, 3 s old: two spans have finished, its root has not.
    const at = (ms: number) => NOW_NS - 3e9 + ms * 1e6;
    const spans = [
      liveSpan({ span_id: "c1", parent_span_id: "root", name: "chat qwen4", start_time_unix_nano: at(0), end_time_unix_nano: at(1000), duration_ms: 1000 }),
      liveSpan({
        span_id: "x1",
        parent_span_id: "root",
        name: "execute_tool terminal",
        start_time_unix_nano: at(1000),
        end_time_unix_nano: at(1500),
        duration_ms: 500,
      }),
    ];
    const LIVE = { ...ROUTES, "/local/traces/t3": { trace: TURNS[0], spans } };

    it("draws the running turn's finished spans and a bar for the step in flight", async () => {
      host.state.focusedStoredSessionId.set("sess-1");
      const { calls } = serve(LIVE);
      $prefs.set({ ...DEFAULT_PREFS, paneView: "live" });
      m = await mount(<SessionPane />);
      expect(calls.some((c) => c.startsWith("/local/traces/t3"))).toBe(true);
      expect(m.el.querySelector(".ho-pane-live-head")!.textContent).toContain("Turn in progress");
      expect(m.el.querySelector(".ho-pane-live-head")!.textContent).toContain("2 spans");
      expect(m.el.querySelector(".ho-wf")!.className).toContain("ho-wf-live");
      expect([...m.el.querySelectorAll(".ho-wf-rows [data-span]")].map((r) => r.getAttribute("data-span"))).toEqual(["c1", "x1"]);
      // No filter bar in the pane; the tail stands for the step that has no span yet.
      expect(m.el.querySelector(".ho-wf-bar-tools")).toBeNull();
      expect(m.el.querySelector(".ho-wf-tail")!.textContent).toContain("working");
      expect(m.el.querySelector(".ho-pane-figures")).toBeNull();
    });

    it("opens the turn on the page from a span", async () => {
      host.state.focusedStoredSessionId.set("sess-1");
      serve(LIVE);
      $prefs.set({ ...DEFAULT_PREFS, paneView: "live" });
      m = await mount(<SessionPane />);
      (m.el.querySelector('.ho-wf-rows [data-span="x1"]') as HTMLButtonElement).click();
      expect($openTrace.get()).toMatchObject({ traceId: "t3", source: "local" });
    });

    it("shows the newest finished turn, still, when none is running", async () => {
      host.state.focusedStoredSessionId.set("sess-1");
      const done = liveTrace({ traceId: "t2", startNs: NOW_NS - 20e9, durationMs: 2000, turn: 2 });
      const root = liveSpan({
        span_id: "root",
        parent_span_id: null,
        name: "hermes.turn",
        start_time_unix_nano: NOW_NS - 20e9,
        end_time_unix_nano: NOW_NS - 18e9,
        duration_ms: 2000,
      });
      serve({ ...ROUTES, "/local/traces": { traces: [done] }, "/local/traces/t2": { trace: done, spans: [root] } });
      $prefs.set({ ...DEFAULT_PREFS, paneView: "live" });
      m = await mount(<SessionPane />);
      expect(m.el.querySelector(".ho-pane-live-head")!.textContent).toContain("Last turn");
      expect(m.el.querySelector(".ho-wf")!.className).not.toContain("ho-wf-live");
      expect(m.el.querySelector(".ho-wf-tail")).toBeNull();
    });

    it("keeps the turn it was drawing once it ends, though a newer trace has arrived", () => {
      const row = (traceId: string, startNs: number, partial = false) => rowFromLive(liveTrace({ traceId, startNs, partial }));
      const [naming, ended, older] = [row("t4", NOW_NS + 2e9), row("t3", NOW_NS - 3e9), row("t2", NOW_NS - 20e9)];
      // The running turn first; then the one that was watched; with none watched, the newest.
      expect(pickLiveRow([naming, row("t3", NOW_NS - 3e9, true), older], null).traceId).toBe("t3");
      expect(pickLiveRow([naming, ended, older], "t3").traceId).toBe("t3");
      expect(pickLiveRow([naming, ended, older], null).traceId).toBe("t4");
      expect(pickLiveRow([row("t5", NOW_NS + 9e9, true), naming, ended], "t3").traceId).toBe("t5");
    });

    it("switches between the summary and the live trace", async () => {
      host.state.focusedStoredSessionId.set("sess-1");
      serve(LIVE);
      m = await mount(<SessionPane />);
      expect(m.el.querySelector(".ho-pane-live")).toBeNull();
      await click(m, "Live trace");
      expect($prefs.get().paneView).toBe("live");
      expect(m.el.querySelector(".ho-pane-live")).not.toBeNull();
    });
  });

  it("opens a turn's trace on the page", async () => {
    host.state.focusedStoredSessionId.set("sess-1");
    serve(ROUTES);
    const navigate = vi.spyOn(host, "navigate");
    m = await mount(<SessionPane />);
    const first = m.el.querySelector(".ho-rows .ho-turn") as HTMLButtonElement;
    first.click();
    expect($openTrace.get()).toMatchObject({ traceId: "t3", source: "local" });
    expect(navigate).toHaveBeenCalledWith("/otel");
  });

  it("draws one bar per turn, oldest first, and marks the failed one", async () => {
    host.state.focusedStoredSessionId.set("sess-1");
    serve(ROUTES);
    m = await mount(<SessionPane />);
    const bars = [...m.el.querySelectorAll(".ho-pane-bar")];
    expect(bars.map((b) => b.getAttribute("aria-label"))).toEqual([
      expect.stringContaining("turn 1"),
      expect.stringContaining("turn 2"),
      expect.stringContaining("turn 3"),
    ]);
    expect(bars[1].className).toContain("ho-pane-bar-error");
    expect(bars[2].className).toContain("ho-pane-bar-running");
    expect(bars[0].getAttribute("aria-label")).toContain("1.00s");
    await click(m, "Tokens");
    expect(m.el.querySelectorAll(".ho-pane-bar")[0].getAttribute("aria-label")).toContain("42 tok");
  });

  it("opens the session and its logs on the page", async () => {
    host.state.focusedStoredSessionId.set("sess-1");
    serve(ROUTES);
    m = await mount(<SessionPane />);
    await click(m, "Open this session on the OpenTelemetry page");
    expect($view.get()).toBe("sessions");
    expect($openSession.get()).toBe("sess-1");
    await click(m, "Open this session's logs");
    expect($view.get()).toBe("logs");
    expect($logFilters.get().session).toBe("sess-1");
  });

  it("says when the chat has no turns yet", async () => {
    host.state.focusedStoredSessionId.set("sess-new");
    serve({ ...ROUTES, "/local/traces": { traces: [] } });
    m = await mount(<SessionPane />);
    expect(m.text()).toContain("sess-new");
    expect(m.text()).toContain("Send a message: this chat's turns will appear here");
  });

  it("says how to turn the local store on", async () => {
    host.state.focusedStoredSessionId.set("sess-1");
    serve({ ...ROUTES, "/local/status": { live: false, reason: "local_store_enabled is false" } });
    m = await mount(<SessionPane />);
    expect(m.text()).toContain("The local store is off");
    expect(m.text()).toContain("local_store_enabled is false");
  });

  it("says how to enable the Python half when the plugin API does not answer", async () => {
    host.state.focusedStoredSessionId.set("sess-1");
    serve({ ...ROUTES, "/local/status": new Error('404: {"detail":"Not Found"}') });
    m = await mount(<SessionPane />);
    expect(m.text()).toContain("not reachable");
    expect(m.text()).toContain("plugins.enabled");
  });

  it("reads a failed turns request as an error with a retry", async () => {
    host.state.focusedStoredSessionId.set("sess-1");
    serve({ ...ROUTES, "/local/traces": new Error('503: {"detail":"store busy","kind":"backend"}') });
    m = await mount(<SessionPane />);
    expect(m.el.querySelector("[role=alert]")?.textContent).toContain("store busy");
  });
});

describe("status-bar item", () => {
  const RECENT = { "/local/status": LIVE_STATUS, "/local/traces": { traces: TURNS.map((t) => ({ ...t, partial: false })) } };

  it("shows the last hour's turns and failures and spells them out", async () => {
    const { calls } = serve(RECENT);
    m = await mount(<StatusItem />);
    expect(calls).toContain("/local/traces?lookback_hours=1&limit=50");
    const button = m.el.querySelector("button.ho-status")!;
    expect(m.el.children).toHaveLength(1);
    expect(button.textContent).toContain("3 turns");
    expect(button.querySelector(".ho-status-bad")?.textContent).toBe("1 failed");
  });

  it("spells the figures out in its tooltip", async () => {
    serve(RECENT);
    m = await mount(<StatusTip stats={deriveStats(TURNS.map((t) => rowFromLive(t as any)))} count="3" capped={false} running={false} spans={3} />);
    expect(m.text()).toContain("Last hour: 3 turns");
    expect(m.text()).toContain("1 failed · 192 tokens · $0.0032");
    expect(m.text()).toContain("3 spans in the local store");
  });

  it("says running while a turn is in flight", async () => {
    serve({ ...RECENT, "/local/traces": { traces: TURNS } });
    m = await mount(<StatusItem />);
    expect(m.el.querySelector("button.ho-status")!.textContent).toBe("running");
  });

  it("opens the page", async () => {
    serve(RECENT);
    const navigate = vi.spyOn(host, "navigate");
    m = await mount(<StatusItem />);
    await click(m, "OpenTelemetry:");
    expect(navigate).toHaveBeenCalledWith("/otel");
  });

  it("hides when the preference is off", async () => {
    serve(RECENT);
    $prefs.set({ ...DEFAULT_PREFS, statusItem: false });
    m = await mount(<StatusItem />);
    expect(m.el.innerHTML).toBe("");
  });

  it("hides when the local store is off or the plugin API does not answer", async () => {
    serve({ ...RECENT, "/local/status": { live: false } });
    m = await mount(<StatusItem />);
    expect(m.el.innerHTML).toBe("");
    m.unmount();
    serve({ ...RECENT, "/local/status": new Error('404: {"detail":"Not Found"}') });
    m = await mount(<StatusItem />);
    expect(m.el.innerHTML).toBe("");
  });
});
