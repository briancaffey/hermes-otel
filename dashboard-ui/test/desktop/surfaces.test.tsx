// The chat pane and the status-bar item, rendered against fixture routes.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { host } from "@hermes/plugin-sdk";

import { SessionPane } from "../../src/desktop/surfaces/pane";
import { StatusItem, StatusTip } from "../../src/desktop/surfaces/statusbar";
import { rowFromLive } from "../../src/core/lib";
import { deriveStats } from "../../src/core/live-stats";
import { $logFilters, $openSession, $openTrace, $prefs, $view, DEFAULT_PREFS } from "../../src/desktop/state";
import { serve } from "../desktop-harness";
import { LIVE_STATUS, NOW_NS, liveTrace } from "./fixtures";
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
