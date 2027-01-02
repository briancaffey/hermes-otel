// The button the agent puts in a chat message: `::otel{...}` attributes are
// model output, so each is checked, and a click opens the page as asked.
import React, { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_FILTERS, DEFAULT_LOG_FILTERS } from "../../src/core/params";
import plugin from "../../src/desktop/plugin";
import { $fullScreen, $logFilters, $openSession, $openTrace, $prefs, $range, $traceFilters, $view, DEFAULT_PREFS, setRange } from "../../src/desktop/state";
import { ChatLinkButton, describeLink, parseLink, parseRange } from "../../src/desktop/surfaces/chat-link";
import { paneRegistered } from "../../src/desktop/surfaces/pane-presence";
import { serve } from "../desktop-harness";
import { mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  $prefs.set(DEFAULT_PREFS);
  $traceFilters.set(DEFAULT_FILTERS);
  $logFilters.set(DEFAULT_LOG_FILTERS);
  $openTrace.set(null);
  $openSession.set(null);
  $fullScreen.set(false);
  $view.set("live");
  setRange(1);
});

async function press(attrs: Record<string, string>) {
  serve({});
  view = await mount(<ChatLinkButton attrs={attrs} source="::otel{…}" />);
  await act(async () => view!.el.querySelector<HTMLButtonElement>(".ho-chat-link")!.click());
}

describe("chat link", () => {
  it("reads a range and refuses what is not one", () => {
    expect(parseRange("15m")).toBe(0.25);
    expect(parseRange("7d")).toBe(168);
    expect(parseRange("6")).toBe(6);
    expect(parseRange("900d")).toBeNull();
    expect(parseRange("soon")).toBeNull();
  });

  it("drops attributes that do not pass", () => {
    const link = parseLink({ view: "admin", status: "weird", trace: "not-a-trace", range: "x", level: "error" });
    expect(link).toMatchObject({ view: "traces", status: "", trace: "", hours: null, level: "40" });
    expect(describeLink(parseLink({ view: "traces", status: "error", tool: "terminal", range: "24h" }))).toBe("Traces · errors · tool terminal · last 24h");
  });

  it("opens the trace list with the filters and the range", async () => {
    await press({ view: "traces", status: "error", tool: "terminal", range: "24h", label: "Failed terminal calls" });
    expect(view!.text()).toContain("Failed terminal calls");
    expect($view.get()).toBe("traces");
    expect($range.get()).toBe(24);
    expect($traceFilters.get()).toMatchObject({ status: "error", tool: "terminal", lookback: 24 });
  });

  it("opens one trace full screen, a session, and the logs at a level", async () => {
    await press({ trace: "ab".repeat(16), full: "true" });
    expect($openTrace.get()?.traceId).toBe("ab".repeat(16));
    expect($fullScreen.get()).toBe(true);
    view!.unmount();
    await press({ session: "s-1" });
    expect($view.get()).toBe("sessions");
    expect($openSession.get()).toBe("s-1");
    view!.unmount();
    await press({ view: "logs", level: "warn", text: "timeout", range: "3d" });
    expect($view.get()).toBe("logs");
    expect($logFilters.get()).toMatchObject({ minLevel: "30", text: "timeout", lookback: 72 });
  });

  it("leaves the agent's text when chat buttons are off", async () => {
    serve({});
    $prefs.set({ ...DEFAULT_PREFS, chatLinks: false });
    view = await mount(<ChatLinkButton attrs={{ view: "traces" }} source={'::otel{view="traces"}'} />);
    expect(view.el.querySelector("button")).toBeNull();
    expect(view.text()).toContain('::otel{view="traces"}');
  });

  it("registers the directive, and the pane follows its setting", () => {
    const made: any[] = [];
    const ctx: any = {
      registerMany: (items: any[]) => made.push(...items),
      register: (item: any) => (made.push(item), () => made.splice(made.indexOf(item), 1)),
      onDispose: () => {},
      storage: { get: () => undefined, set: () => {} },
    };
    serve({});
    plugin.register(ctx);
    expect(made.find((m) => m.area === "transcript.directives")?.data.name).toBe("otel");
    expect(paneRegistered()).toBe(true);
    $prefs.set({ ...$prefs.get(), chatPane: false });
    expect(paneRegistered()).toBe(false);
    $prefs.set({ ...$prefs.get(), chatPane: true });
    expect(paneRegistered()).toBe(true);
  });
});
