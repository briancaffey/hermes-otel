// The Desktop Traces view: the search over the local store and a backend,
// rendered against fixture routes.
import React from "react";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_FILTERS } from "../../src/core/params";
import { $openTrace, $prefs, $source, $traceFilters, DEFAULT_PREFS } from "../../src/desktop/state";
import { TracesView } from "../../src/desktop/views/traces";
import { serve } from "../desktop-harness";
import { LIVE_STATUS, STATUS, backendCard, liveTrace } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  $traceFilters.set(DEFAULT_FILTERS);
  $openTrace.set(null);
  $prefs.set(DEFAULT_PREFS);
});

const LIVE_PAGE = {
  traces: [liveTrace(), liveTrace({ traceId: "t2", rootName: "llm.chat", rootKind: "llm", tokens: 7, cost: null, error: true })],
  total: 9,
  has_more: true,
  next_before_ns: 123,
};

const ROUTES = { "/local/status": LIVE_STATUS, "/status": STATUS, "/local/traces": LIVE_PAGE };

/** The last request to a route, as its query parameters. */
function lastQuery(calls: string[], route: string): Record<string, string> {
  const hit = [...calls].reverse().find((c) => c === route || c.startsWith(`${route}?`));
  if (!hit) throw new Error(`no call to ${route}`);
  return Object.fromEntries(new URLSearchParams(hit.split("?")[1] || ""));
}

async function typeInto(m: Mounted, label: string, value: string, enter = true) {
  const input = m.el.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
  if (!input) throw new Error(`no input ${label}`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  if (enter) await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await m.settle();
}

describe("Traces view, local store", () => {
  it("reads the local store when the remembered backend is not on this agent", async () => {
    $source.set("langfuse");
    const refused = (path: string) => (path.includes("langfuse") ? new Error('400: {"detail":"Unknown backend"}') : STATUS);
    const { calls } = serve({ ...ROUTES, "/status": refused });
    view = await mount(<TracesView />);
    for (let i = 0; i < 40 && !view.text().includes("gpt-4o-mini"); i++) {
      await act(async () => void (await new Promise((r) => setTimeout(r, 100))));
      await view.settle();
    }
    expect(view.text()).toContain("gpt-4o-mini");
    expect(calls.some((c) => c.startsWith("/local/traces"))).toBe(true);
    $source.set("local");
  });

  it("lists a page of turns with their figures, the count and the paging state", async () => {
    serve(ROUTES);
    view = await mount(<TracesView />);
    expect(view.text()).toContain("gpt-4o-mini");
    expect(view.text()).toContain("42 tok");
    expect(view.text()).toContain("llm.chat");
    expect(view.text()).toContain("2 of 9 traces in the last 1h");
    expect(view.text()).toContain("more available");
    expect(view.text()).toContain("following");
  });

  it("sends the status and kind it is given, shows each as a chip and removes it", async () => {
    const { calls } = serve(ROUTES);
    view = await mount(<TracesView />);
    await click(view, "Errors");
    expect(lastQuery(calls, "/local/traces").status).toBe("error");
    expect(view.text()).toContain("errors only");
    expect(view.text()).toContain("matching in the last 1h");
    await click(view, "Remove errors only");
    expect(lastQuery(calls, "/local/traces").status).toBeUndefined();
    expect(view.text()).not.toContain("errors only");
  });

  it("searches the text after a pause, and the rare fields from the popover", async () => {
    const { calls } = serve(ROUTES);
    view = await mount(<TracesView />);
    await typeInto(view, "Search text", "deploy", false);
    await act(async () => void (await new Promise((r) => setTimeout(r, 450))));
    await view.settle();
    expect(lastQuery(calls, "/local/traces").text).toBe("deploy");
    await typeInto(view, "Model", "nano");
    await typeInto(view, "Minimum duration (ms)", "250");
    const q = lastQuery(calls, "/local/traces");
    expect(q.model).toBe("nano");
    expect(q.min_duration_ms).toBe("250");
    expect(view.el.querySelector('[aria-label="More filters, 2 set"]')).not.toBeNull();
    await click(view, "Clear filters");
    expect($traceFilters.get()).toEqual(DEFAULT_FILTERS);
  });

  it("pages to older turns with the cursor and back to the newest", async () => {
    const { calls } = serve(ROUTES);
    view = await mount(<TracesView />);
    await click(view, "Older");
    expect(lastQuery(calls, "/local/traces").before_ns).toBe("123");
    expect(view.text()).toContain("older page, not following");
    await click(view, "Newest");
    expect(lastQuery(calls, "/local/traces").before_ns).toBeUndefined();
  });

  it("opens a turn in the inspector, and a trace by its id", async () => {
    serve(ROUTES);
    view = await mount(<TracesView />);
    await click(view, /llm\.chat/);
    expect($openTrace.get()).toMatchObject({ traceId: "t2", source: "local" });
    await typeInto(view, "Trace id", "abc123");
    expect($openTrace.get()).toMatchObject({ traceId: "abc123", row: null });
  });

  it("follows a filter set by another surface", async () => {
    const { calls } = serve(ROUTES);
    $traceFilters.set({ ...DEFAULT_FILTERS, session: "sess-9" });
    view = await mount(<TracesView />);
    expect(lastQuery(calls, "/local/traces").session).toBe("sess-9");
    expect(view.text()).toContain("session sess-9");
  });

  it("hides MCP pings and handshakes unless asked, and says when they are all that matched", async () => {
    const traffic = ["MCP send ping", "MCP send server/discover", "MCP send initialize"].map((rootName, i) =>
      liveTrace({ traceId: `t${i}`, rootName, rootKind: "other" })
    );
    serve({ ...ROUTES, "/local/traces": { traces: traffic, total: 3 } });
    view = await mount(<TracesView />);
    expect(view.text()).toContain("Only MCP connection traffic matched");
    expect(view.text()).toContain("(3 hidden)");
  });

  it("says when there is nothing yet, and reads a failed search as an error", async () => {
    serve({ ...ROUTES, "/local/traces": { traces: [], total: 0 } });
    view = await mount(<TracesView />);
    expect(view.text()).toContain("No traces yet");
    view.unmount();
    serve({ ...ROUTES, "/local/traces": new Error('503: {"detail":"store busy"}') });
    view = await mount(<TracesView />);
    expect(view.el.querySelector("[role=alert]")?.textContent).toContain("store busy");
  });

  it("says so when the local store is off", async () => {
    serve({ ...ROUTES, "/local/status": { live: false, reason: "local_store_enabled is false" } });
    view = await mount(<TracesView />);
    expect(view.text()).toContain("The local store is off");
  });
});

const BACKEND_STATUS = {
  ...STATUS,
  query_lang_label: "TraceQL",
  available: [
    { ...STATUS.available[0], filters: { model: "none", tool: "client", free_text: "server", status_error: "server", raw: "server", service: "server" } },
  ],
};

describe("Traces view, backend", () => {
  it("searches the backend, marks the fields it cannot filter on, and names what it ignored", async () => {
    const { calls } = serve({
      ...ROUTES,
      "/status": BACKEND_STATUS,
      "/traces/search": { traces: [backendCard("b1", "s1"), backendCard("b2", null)], has_more: false, ignored_filters: ["model"] },
    });
    $source.set("jaeger-local");
    view = await mount(<TracesView />);
    const q = lastQuery(calls, "/traces/search");
    expect(q.backend).toBe("jaeger-local");
    expect(q.roots_only).toBe("true");
    expect(view.text()).toContain("2 traces on this page");
    expect(view.text()).toContain("jaeger-local ignored: model");
    expect(view.text()).toContain("TraceQL query");
    expect(view.text()).toContain("ignored");
    expect(view.text()).toContain("after fetch");
    expect((view.el.querySelector('input[aria-label="Model"]') as HTMLInputElement).disabled).toBe(true);
    await typeInto(view, "TraceQL query", '{ .x = "y" }');
    expect(lastQuery(calls, "/traces/search").q).toBe('{ .x = "y" }');
  });

  it("says when no backend is configured, and when the backend cannot serve traces", async () => {
    serve({ ...ROUTES, "/status": { ...STATUS, configured: false, reason: "query_backend is not set", queryable_types: ["jaeger", "tempo"] } });
    $source.set("jaeger-local");
    view = await mount(<TracesView />);
    expect(view.text()).toContain("No trace backend configured");
    expect(view.text()).toContain("query_backend is not set");
    expect(view.text()).toContain("jaeger, tempo");
    view.unmount();
    serve({ ...ROUTES, "/status": { ...STATUS, available: [{ ...STATUS.available[0], supported: false }] } });
    $source.set("jaeger-local");
    view = await mount(<TracesView />);
    expect(view.text()).toContain("jaeger-local cannot serve traces");
    expect(view.text()).toContain("no dashboard adapter for type jaeger");
  });
});
