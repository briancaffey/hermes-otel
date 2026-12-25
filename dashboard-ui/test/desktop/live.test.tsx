// The Desktop page and its Live view, rendered against fixture routes.
import React, { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Page } from "../../src/desktop/page";
import { $agent, $fullScreen, $openTrace, $paused, $prefs, $view, DEFAULT_PREFS, openTrace } from "../../src/desktop/state";
import { serve } from "../desktop-harness";
import { LIVE_STATUS, STATUS, liveSpan, liveTrace } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

let page: Mounted | null = null;
afterEach(() => {
  page?.unmount();
  page = null;
  $view.set("live");
  $openTrace.set(null);
  $paused.set(false);
  $fullScreen.set(false);
});

const ROUTES = {
  "/local/status": LIVE_STATUS,
  "/status": STATUS,
  "/local/traces": { traces: [liveTrace(), liveTrace({ traceId: "t2", rootName: "MCP send ping", rootKind: "other", tokens: null, cost: null })] },
  "/local/traces/t1": { trace: liveTrace(), spans: [liveSpan()] },
};

describe("Desktop page", () => {
  it("frames the views with the store's state and one tab per view", async () => {
    serve(ROUTES);
    page = await mount(<Page />);
    expect(page.text()).toContain("OpenTelemetry");
    expect(page.text()).toContain("3 spans buffered");
    const tabs = [...page.el.querySelectorAll("[role=tab]")].map((t) => t.textContent);
    expect(tabs).toEqual(["Live", "Traces", "Sessions", "Metrics", "Logs", "Setup", "About"]);
  });

  it("pauses live updates from the header", async () => {
    serve(ROUTES);
    page = await mount(<Page />);
    await click(page, "Pause live updates");
    expect($paused.get()).toBe(true);
    expect(page.text()).toContain("paused");
  });
});

describe("Desktop page full screen", () => {
  it("steps the header and tabs aside for the open trace and brings them back", async () => {
    serve(ROUTES);
    $view.set("traces");
    page = await mount(<Page />);
    const root = () => page!.el.querySelector(".ho-root")!;
    // Full screen with no trace open changes nothing.
    await act(async () => void $fullScreen.set(true));
    expect(root().hasAttribute("data-full")).toBe(false);
    await act(async () => void $fullScreen.set(false));
    await act(async () => void openTrace("t1", null, "local"));
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    await click(page, "Full screen");
    expect(root().hasAttribute("data-full")).toBe(true);
    await click(page, "Leave full screen (Esc)");
    expect(root().hasAttribute("data-full")).toBe(false);
    expect(page.text()).toContain("OpenTelemetry");
  });
});

describe("Live view", () => {
  it("lists the newest turns with their figures and hides keep-alive pings", async () => {
    serve(ROUTES);
    page = await mount(<Page />);
    expect(page.text()).toContain("gpt-4o-mini");
    expect(page.text()).toContain("42 tok");
    expect(page.text()).not.toContain("MCP send ping");
    expect(page.text()).toContain("(1 hidden)");
  });

  it("opens a turn in the inspector", async () => {
    serve(ROUTES);
    page = await mount(<Page />);
    await click(page, /^agent/);
    expect($openTrace.get()?.traceId).toBe("t1");
  });

  it("drops the last agent's turns at once when the page moves to another agent", async () => {
    serve(ROUTES);
    page = await mount(<Page />);
    expect(page.el.querySelectorAll(".ho-row").length).toBeGreaterThan(0);
    // The other agent's store never answers: nothing of the first may stay on screen meanwhile.
    (globalThis as any).hermesDesktop = { api: () => new Promise(() => undefined) };
    $prefs.set({ ...DEFAULT_PREFS, agentPicker: true });
    await act(async () => $agent.set({ connectionId: "c1", profile: "director" }));
    await page.settle();
    expect(page.el.querySelectorAll(".ho-row").length).toBe(0);
    await act(async () => $agent.set(null));
    $prefs.set(DEFAULT_PREFS);
    delete (globalThis as any).hermesDesktop;
  });

  it("says so when the local store is off", async () => {
    serve({ ...ROUTES, "/local/status": { live: false, reason: "local_store_enabled is false" } });
    page = await mount(<Page />);
    expect(page.text()).toContain("The local store is off");
    expect(page.text()).toContain("local_store_enabled is false");
  });

  it("reads a failed request as an error with a retry", async () => {
    serve({ ...ROUTES, "/local/traces": new Error('503: {"detail":"store busy","kind":"backend"}') });
    page = await mount(<Page />);
    expect(page.el.querySelector("[role=alert]")?.textContent).toContain("store busy");
  });
});
