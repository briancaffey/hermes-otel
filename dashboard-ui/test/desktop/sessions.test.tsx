// The Desktop Sessions view: sessions from the local store and grouped from a
// backend's results, and one session's detail, rendered against fixture routes.
import React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_FILTERS, DEFAULT_LOG_FILTERS } from "../../src/core/params";
import { $logFilters, $openSession, $openTrace, $source, $traceFilters, $view, revealSession } from "../../src/desktop/state";
import { SessionsView } from "../../src/desktop/views/sessions";
import { serve } from "../desktop-harness";
import { LIVE_STATUS, NOW_NS, STATUS, backendCard, liveTrace } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  $openSession.set(null);
  $openTrace.set(null);
  $traceFilters.set(DEFAULT_FILTERS);
  $logFilters.set(DEFAULT_LOG_FILTERS);
  $view.set("live");
});

function session(over: Record<string, any> = {}) {
  return {
    session: "sess-1",
    turns: 2,
    spans: 5,
    errors: 1,
    tokens: 1500,
    cost: 0.0042,
    toolCalls: 3,
    subagentTokens: 300,
    startNs: NOW_NS - 600e9,
    endNs: NOW_NS - 60e9,
    platform: "cli",
    model: "gpt-4o-mini",
    traceIds: ["t1", "t2"],
    ...over,
  };
}

const TURNS = {
  traces: [
    liveTrace({ traceId: "t2", rootName: "second turn", startNs: NOW_NS - 120e9 }),
    liveTrace({ traceId: "t1", rootName: "first turn", startNs: NOW_NS - 600e9 }),
  ],
};

const ROUTES = {
  "/local/status": LIVE_STATUS,
  "/status": STATUS,
  "/local/sessions": (path: string) =>
    path.includes("lookback_hours=168")
      ? { sessions: [session({ session: "sess-old", turns: 7, platform: "telegram" })] }
      : { sessions: [session()], has_more: true },
  "/local/traces": TURNS,
};

function lastCall(calls: string[], route: string): Record<string, string> {
  const hit = [...calls].reverse().find((c) => c.startsWith(`${route}?`));
  if (!hit) throw new Error(`no call to ${route}`);
  return Object.fromEntries(new URLSearchParams(hit.split("?")[1]));
}

describe("Sessions view, local store", () => {
  it("lists sessions with the store's figures and asks for more", async () => {
    const { calls } = serve(ROUTES);
    view = await mount(<SessionsView />);
    const text = view.text();
    for (const s of ["sess-1", "cli", "gpt-4o-mini", "2 turns", "5 spans", "3 tool calls", "+300 sub-agents", "$0.0042", "1 error", "more available"])
      expect(text).toContain(s);
    expect(lastCall(calls, "/local/sessions")).toMatchObject({ lookback_hours: "24", limit: "50" });
    await click(view, "Show more sessions");
    expect(lastCall(calls, "/local/sessions").limit).toBe("100");
  });

  it("opens a session beside the list with its totals and its turns, oldest first", async () => {
    const { calls } = serve(ROUTES);
    view = await mount(<SessionsView />);
    await click(view, /sess-1/);
    expect($openSession.get()).toBe("sess-1");
    const text = view.text();
    expect(text).toContain("Turns, oldest first");
    expect(text.indexOf("first turn")).toBeLessThan(text.indexOf("second turn"));
    expect(text).toContain("Tool calls");
    expect(lastCall(calls, "/local/traces").session).toBe("sess-1");
  });

  it("sends the session to Traces and to Logs", async () => {
    serve(ROUTES);
    $openSession.set("sess-1");
    view = await mount(<SessionsView />);
    await click(view, "Show in Traces");
    expect($view.get()).toBe("traces");
    expect($traceFilters.get().session).toBe("sess-1");
    expect($traceFilters.get().lookback).toBeGreaterThanOrEqual(1);
    await click(view, "Show logs");
    expect($view.get()).toBe("logs");
    expect($logFilters.get().session).toBe("sess-1");
  });

  it("opens a turn in place of the turn list, with a way back", async () => {
    serve(ROUTES);
    $openSession.set("sess-1");
    view = await mount(<SessionsView />);
    await click(view, /first turn/);
    expect($openTrace.get()?.traceId).toBe("t1");
    expect(view.text()).not.toContain("Turns, oldest first");
    await click(view, "All turns of this session");
    expect($openTrace.get()).toBeNull();
    expect(view.text()).toContain("Turns, oldest first");
  });

  it("lands on a revealed session that the list does not hold", async () => {
    const { calls } = serve(ROUTES);
    revealSession("sess-old");
    view = await mount(<SessionsView />);
    expect($view.get()).toBe("sessions");
    expect(view.text()).toContain("sess-old");
    expect(view.text()).toContain("telegram");
    expect(lastCall(calls, "/local/traces")).toMatchObject({ session: "sess-old", lookback_hours: "168" });
  });

  it("says when there are no sessions", async () => {
    serve({ ...ROUTES, "/local/sessions": { sessions: [] } });
    view = await mount(<SessionsView />);
    expect(view.text()).toContain("No sessions in the last 24h");
  });
});

describe("Sessions view, backend", () => {
  it("groups the page of results by session id and says it covers this page only", async () => {
    const { calls } = serve({
      ...ROUTES,
      "/traces/search": (path: string) =>
        path.includes("session=s1")
          ? { traces: [backendCard("b1", "s1"), backendCard("b2", "s1", { startNs: NOW_NS - 30e9 })] }
          : { traces: [backendCard("b1", "s1"), backendCard("b3", null)], has_more: true, next_before_ns: 77 },
    });
    $source.set("jaeger-local");
    view = await mount(<SessionsView />);
    expect(view.text()).toContain("2 sessions grouped from the 2 results on this page · 1 without a session id, each shown as its own session");
    expect(view.text()).toContain("this page only");
    expect(view.text()).toContain("100 tok");
    await click(view, /^s1/);
    // The session's own search finds both of its turns, beyond the list's page.
    expect(lastCall(calls, "/traces/search")).toMatchObject({ session: "s1", backend: "jaeger-local" });
    expect(view.text()).toContain("Turns2Tokens200");
  });
});
