// The Desktop Logs view and the shared log line list, rendered against fixture routes.
import React from "react";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_LOG_FILTERS, LOCAL } from "../../src/core/params";
import { LogLines } from "../../src/desktop/logs/lines";
import { $logFilters, $openSession, $openTrace, $paused, $source, $view, showLogsFor } from "../../src/desktop/state";
import { LogsView } from "../../src/desktop/views/logs";
import { serve } from "../desktop-harness";
import { LIVE_STATUS, NOW_NS, STATUS } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

let page: Mounted | null = null;
afterEach(() => {
  page?.unmount();
  page = null;
  $logFilters.set(DEFAULT_LOG_FILTERS);
  $source.set(LOCAL);
  $view.set("live");
  $openTrace.set(null);
  $openSession.set(null);
  $paused.set(false);
});

const ERROR_LINE = {
  seq: 3,
  time_unix_nano: NOW_NS - 1e9,
  level: "ERROR",
  severity_number: 17,
  logger: "hermes_otel.tracer",
  body: "export failed",
  trace_id: "abcdef1234567890",
  span_id: "span-1",
  session_id: "sess-1",
  attributes: {
    "exception.type": "ValueError",
    "exception.stacktrace": "Traceback (most recent call last)",
    "code.file.path": "/src/hermes_otel/tracer.py",
    "code.line.number": 12,
    "hermes.log.attribution": "context",
    "service.name": "hermes",
  },
};
const EVENT_LINE = { seq: 2, time_unix_nano: NOW_NS - 2e9, level: "INFO", logger: "hermes_otel.events", event_name: "hermes.tool.call", body: "tool call" };
const WARN_LINE = { seq: 1, time_unix_nano: NOW_NS - 3e9, level: "WARNING", logger: "agent", body: "slow response" };

const PAGE = { logs: [ERROR_LINE, EVENT_LINE, WARN_LINE], has_more: true, next_before_ns: String(WARN_LINE.time_unix_nano) };

function routes(over: Record<string, unknown> = {}) {
  return {
    "/status": STATUS,
    "/local/status": LIVE_STATUS,
    "/local/logs/search": PAGE,
    "/local/loggers": { loggers: [{ logger: "agent", count: 4 }] },
    ...over,
  };
}

/** The query of the last /logs/search request. */
function lastSearch(calls: string[]): Record<string, string> {
  const call = [...calls].reverse().find((c) => c.includes("/logs/search"));
  return Object.fromEntries(new URLSearchParams(call?.split("?")[1] || ""));
}

async function type(m: Mounted, input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await m.settle();
}

function button(m: Mounted, name: string | RegExp): HTMLButtonElement {
  const match = (s: string | null) => !!s && (typeof name === "string" ? s === name : name.test(s));
  const b = [...m.el.querySelectorAll("button")].find((x) => match(x.getAttribute("aria-label")) || match(x.textContent));
  if (!b) throw new Error(`no button ${name}`);
  return b as HTMLButtonElement;
}

async function press(m: Mounted, el: HTMLElement) {
  await act(async () => el.click());
  await m.settle();
}

describe("Logs view", () => {
  it("lists one line per record with its level, logger and message, and counts by level", async () => {
    serve(routes());
    page = await mount(<LogsView />);
    const lines = [...page.el.querySelectorAll(".ho-log-main")].map((l) => l.textContent);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("ERROR");
    expect(lines[0]).toContain("hermes_otel.tracer");
    expect(lines[0]).toContain("export failed");
    // An event shows its name where the logger goes.
    expect(lines[1]).toContain("hermes.tool.call");
    expect(lines[1]).not.toContain("hermes_otel.events");
    expect(lines[2]).toContain("WARNI");
    const counts = page.el.querySelector(".ho-log-counts")?.textContent;
    expect(counts).toContain("1 error");
    expect(counts).toContain("1 warn");
    expect(counts).toContain("1 info");
    expect(counts).toContain("1 event");
    expect(page.el.querySelector(".ho-footer")?.textContent).toContain("3 lines · following");
  });

  it("sends the filters with the search and changes the level from the toolbar", async () => {
    const { calls } = serve(routes());
    $logFilters.set({ ...DEFAULT_LOG_FILTERS, lookback: 6, logger: "agent" });
    page = await mount(<LogsView />);
    expect(lastSearch(calls)).toMatchObject({ lookback_hours: "6", limit: "200", logger: "agent" });
    const warn = [...page.el.querySelectorAll("[role=radio]")].find((r) => r.textContent === "WARN") as HTMLElement;
    await press(page, warn);
    expect(lastSearch(calls).min_level).toBe("30");
    expect(calls.some((c) => c.startsWith("/local/loggers?lookback_hours=6"))).toBe(true);
  });

  it("applies the message search once typing pauses", async () => {
    const { calls } = serve(routes());
    page = await mount(<LogsView />);
    await type(page, page.el.querySelector("input[type=search]") as HTMLInputElement, "export");
    expect(lastSearch(calls).text).toBeUndefined();
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    await page.settle();
    expect(lastSearch(calls).text).toBe("export");
    expect($logFilters.get().text).toBe("export");
  });

  it("lands pre-filtered from another surface and shows the filter as a removable chip", async () => {
    const { calls } = serve(routes());
    showLogsFor({ traceId: "abcdef1234567890" });
    page = await mount(<LogsView />);
    expect(lastSearch(calls)).toMatchObject({ trace_id: "abcdef1234567890", lookback_hours: "24" });
    await press(page, button(page, "Remove filter trace abcdef1234567890"));
    expect($logFilters.get().traceId).toBe("");
    expect(lastSearch(calls).trace_id).toBeUndefined();
  });

  it("applies the Filters popover and counts what it sets", async () => {
    const { calls } = serve(routes());
    page = await mount(<LogsView />);
    await type(page, page.el.querySelector("input[aria-label='Session id']") as HTMLInputElement, "sess-9");
    await press(page, button(page, "Apply"));
    expect(lastSearch(calls).session).toBe("sess-9");
    expect(button(page, "Filters, 1 set")).toBeTruthy();
  });

  it("expands a line to its full record and jumps to its trace and session", async () => {
    serve(routes());
    $view.set("logs");
    page = await mount(<LogsView />);
    await press(page, page.el.querySelector(".ho-log-main") as HTMLElement);
    const detail = page.el.querySelector(".ho-log-detail")?.textContent || "";
    expect(detail).toContain(`${ERROR_LINE.time_unix_nano} ns`);
    expect(detail).toContain("hermes_otel/tracer.py:12");
    expect(detail).toContain("ValueError");
    expect(detail).toContain("Traceback (most recent call last)");
    expect(detail).toContain("Resource");
    expect(detail).toContain("service.name");
    expect(button(page, "Copy JSON")).toBeTruthy();
    await press(page, button(page, "Open trace"));
    expect($openTrace.get()?.traceId).toBe("abcdef1234567890");
    expect($view.get()).toBe("traces");
    await press(page, button(page, "Open session"));
    expect($openSession.get()).toBe("sess-1");
  });

  it("opens a trace from the line's short trace id", async () => {
    serve(routes());
    page = await mount(<LogsView />);
    await press(page, button(page, "Open trace abcdef1234567890"));
    expect($openTrace.get()?.traceId).toBe("abcdef1234567890");
  });

  it("centres on a line and goes back to the search it left", async () => {
    const { calls } = serve(routes());
    $logFilters.set({ ...DEFAULT_LOG_FILTERS, logger: "hermes_otel.tracer" });
    page = await mount(<LogsView />);
    await press(page, page.el.querySelector(".ho-log-main") as HTMLElement);
    await press(page, button(page, "Lines around this one"));
    const q = lastSearch(calls);
    const centreS = Math.floor(ERROR_LINE.time_unix_nano / 1e9);
    expect(q).toMatchObject({ start_s: String(centreS - 30), end_s: String(centreS + 31) });
    expect(q.logger).toBeUndefined();
    expect(page.text()).toContain("Lines around");
    const wide = [...page.el.querySelectorAll("[role=radio]")].find((r) => r.textContent === "±5 m") as HTMLElement;
    await press(page, wide);
    expect(lastSearch(calls).start_s).toBe(String(centreS - 300));
    await press(page, button(page, "Back"));
    expect($logFilters.get()).toMatchObject({ logger: "hermes_otel.tracer", centerNs: "" });
  });

  it("narrows to one structured event from a line", async () => {
    const { calls } = serve(routes());
    page = await mount(<LogsView />);
    await press(page, page.el.querySelectorAll(".ho-log-main")[1] as HTMLElement);
    await press(page, button(page, "Only this event"));
    expect(lastSearch(calls).event_name).toBe("hermes.tool.call");
    expect(button(page, "Remove filter event hermes.tool.call")).toBeTruthy();
  });

  it("pages by cursor: older, newer, newest", async () => {
    const { calls } = serve(routes());
    page = await mount(<LogsView />);
    expect(button(page, "Newer").disabled).toBe(true);
    await press(page, button(page, "Older"));
    expect(lastSearch(calls).before_ns).toBe(String(WARN_LINE.time_unix_nano));
    expect(page.el.querySelector(".ho-footer")?.textContent).toContain("page 2 · older page, not following");
    await press(page, button(page, "Newest"));
    expect(lastSearch(calls).before_ns).toBeUndefined();
  });

  it("collapses repeated records", async () => {
    serve(routes({ "/local/logs/search": { logs: [ERROR_LINE, ERROR_LINE, WARN_LINE] } }));
    page = await mount(<LogsView />);
    expect(page.el.querySelectorAll(".ho-log-main")).toHaveLength(2);
  });

  it("says when nothing is logged yet", async () => {
    serve(routes({ "/local/logs/search": { logs: [] } }));
    page = await mount(<LogsView />);
    expect(page.text()).toContain("No log lines");
    expect(page.text()).toContain("logs.capture: true");
  });

  it("reads a failed search as an error with a retry", async () => {
    serve(routes({ "/local/logs/search": new Error('503: {"detail":"store busy","kind":"backend"}') }));
    page = await mount(<LogsView />);
    expect(page.el.querySelector("[role=alert]")?.textContent).toContain("store busy");
    expect(button(page, "Retry")).toBeTruthy();
  });

  it("says why a backend cannot serve logs", async () => {
    serve(routes());
    $source.set("jaeger-local");
    page = await mount(<LogsView />);
    expect(page.text()).toContain("This source does not serve logs");
    expect(page.text()).toContain("does not serve logs to the tab");
  });

  it("searches a backend that serves logs on its own route", async () => {
    const { calls } = serve(
      routes({
        "/status": { ...STATUS, available: [{ name: "loki", type: "loki", supported: true, metrics: false, logs: true }] },
        "/logs/search": { logs: [WARN_LINE] },
        "/loggers": { loggers: [] },
      })
    );
    $source.set("loki");
    page = await mount(<LogsView />);
    expect(lastSearch(calls).backend).toBe("loki");
    expect(page.text()).toContain("slow response");
  });

  it("says so when the local store is off", async () => {
    serve(routes({ "/local/status": { live: false } }));
    page = await mount(<LogsView />);
    expect(page.text()).toContain("The local store is off");
  });
});

describe("LogLines", () => {
  it("drops the logger column when compact, and links a trace only when asked to", async () => {
    page = await mount(<LogLines logs={[ERROR_LINE, WARN_LINE]} compact />);
    expect(page.el.querySelectorAll(".ho-log-main")).toHaveLength(2);
    expect(page.el.querySelector(".ho-log-source")).toBeNull();
    expect(page.el.querySelector(".ho-log-trace")).toBeNull();
    page.unmount();
    const opened: string[] = [];
    page = await mount(<LogLines logs={[ERROR_LINE]} onOpenTrace={(id) => opened.push(id)} />);
    await click(page, "Open trace abcdef1234567890");
    expect(opened).toEqual(["abcdef1234567890"]);
  });
});
