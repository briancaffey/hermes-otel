// The Desktop page and its Live view, rendered against fixture routes.
import React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Page } from "../../src/desktop/page";
import { $openTrace, $paused, $view } from "../../src/desktop/state";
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
});

const ROUTES = {
  "/live/status": LIVE_STATUS,
  "/status": STATUS,
  "/live/traces": { traces: [liveTrace(), liveTrace({ traceId: "t2", rootName: "MCP send ping", rootKind: "other", tokens: null, cost: null })] },
  "/live/traces/t1": { trace: liveTrace(), spans: [liveSpan()] },
};

describe("Desktop page", () => {
  it("frames the views with the store's state and one tab per view", async () => {
    serve(ROUTES);
    page = await mount(<Page />);
    expect(page.text()).toContain("OpenTelemetry");
    expect(page.text()).toContain("3 spans buffered");
    const tabs = [...page.el.querySelectorAll("[role=tab]")].map((t) => t.textContent);
    expect(tabs).toEqual(["Live", "Traces", "Sessions", "Metrics", "Logs", "Setup"]);
  });

  it("pauses live updates from the header", async () => {
    serve(ROUTES);
    page = await mount(<Page />);
    await click(page, "Pause live updates");
    expect($paused.get()).toBe(true);
    expect(page.text()).toContain("paused");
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
    await click(page, /agent/);
    expect($openTrace.get()?.traceId).toBe("t1");
  });

  it("says so when the live store is off", async () => {
    serve({ ...ROUTES, "/live/status": { live: false, reason: "dashboard_live is false" } });
    page = await mount(<Page />);
    expect(page.text()).toContain("The live store is off");
    expect(page.text()).toContain("dashboard_live is false");
  });

  it("reads a failed request as an error with a retry", async () => {
    serve({ ...ROUTES, "/live/traces": new Error('503: {"detail":"store busy","kind":"backend"}') });
    page = await mount(<Page />);
    expect(page.el.querySelector("[role=alert]")?.textContent).toContain("store busy");
  });
});
