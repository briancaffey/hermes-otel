// The Desktop Metrics view and the plugin's charts, rendered against fixture routes.
import React, { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { BarList, LineChart } from "../../src/desktop/charts";
import { $explorer, $paused, $source, setRange } from "../../src/desktop/state";
import { MetricsView } from "../../src/desktop/views/metrics";
import { LOCAL, RANGES } from "../../src/core/params";
import { serve } from "../desktop-harness";
import { LIVE_STATUS, NOW_NS, STATUS } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  setRange(1);
  view?.unmount();
  view = null;
  $source.set(LOCAL);
  $paused.set(false);
  $explorer.set({ range: RANGES[1], instrument: "", groupBy: "", agg: "sum" });
});

const NAMES = [
  { name: "hermes.token.usage", count: 4 },
  { name: "hermes.cost.usage", count: 2 },
  { name: "hermes.model.usage", count: 3 },
  { name: "gen_ai.execute_tool.duration", count: 2 },
];

function buckets(name: string, series: Record<string, (number | null)[]>, agg = "sum") {
  const n = Object.values(series)[0]?.length || 0;
  const points = Object.values(series).reduce((a, s) => a + s.filter((v) => v != null).length, 0);
  return { name, agg, bucketS: 60, buckets: Array.from({ length: n }, (_, i) => NOW_NS - (n - 1 - i) * 60e9), series, points };
}

/** /local/metrics/query answers by instrument name. */
function query(path: string) {
  const p = new URLSearchParams(path.split("?")[1]);
  const name = p.get("name") || "";
  if (name === "hermes.token.usage") return buckets(name, { input: [10, null, 32], output: [5, null, 7] });
  if (name === "hermes.cost.usage") return new Error('503: {"detail":"cost store busy"}');
  if (name === "hermes.model.usage") return buckets(name, { "gpt-4o-mini": [1, 2, null] }, "count");
  if (name === "gen_ai.execute_tool.duration") return buckets(name, { terminal: [0.1, 0.3, null] }, p.get("agg") || "avg");
  return buckets(name, {});
}

const ROUTES = {
  "/local/status": LIVE_STATUS,
  "/status": STATUS,
  "/local/metrics/names": { names: NAMES },
  "/local/metrics/query": query,
};

async function choose(m: Mounted, option: string) {
  const select = [...m.el.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === option));
  if (!select) throw new Error(`no select with ${option}`);
  await act(async () => {
    select.value = option;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await m.settle();
}

describe("Metrics view: dashboard", () => {
  it("shows the headline figures and the panels with their totals", async () => {
    serve(ROUTES);
    view = await mount(<MetricsView />);
    const text = view.text();
    // 10 + 32 + 5 + 7 tokens; the missing bucket adds nothing
    expect(text).toContain("Tokens54");
    expect(text).toContain("Model calls3");
    expect(text).toContain("Tool calls2");
    expect(text).toContain("Tokens over time");
    expect(text).toContain("Calls by model");
    expect(text).toContain("Avg tool duration");
    expect(text).toContain("4 instruments in the store");
    // host panels appear only where the source records them
    expect(text).not.toContain("CPU");
  });

  it("keeps a failing panel's error to that panel", async () => {
    serve(ROUTES);
    view = await mount(<MetricsView />);
    const cost = view.el.querySelector('[aria-label="Cost over time"]');
    expect(cost?.querySelector("[role=alert]")?.textContent).toContain("cost store busy");
    expect(view.el.querySelector('[aria-label="Tokens over time"] svg[role=img]')).not.toBeNull();
    // the headline does not invent a cost
    expect(view.text()).toContain("Cost—no pricing data");
  });

  it("queries the chosen range", async () => {
    const { calls } = serve(ROUTES);
    view = await mount(<MetricsView />);
    // The range is the page's: chosen once at the end of the view tabs, read by every view.
    await act(async () => setRange(6));
    await view.settle();
    expect(calls.some((c) => c.startsWith("/local/metrics/names?lookback_hours=6"))).toBe(true);
    expect(calls.some((c) => c.includes("lookback_hours=6") && c.includes("bucket_s=300") && c.startsWith("/local/metrics/query"))).toBe(true);
  });

  it("says what to do when nothing was recorded", async () => {
    serve({ ...ROUTES, "/local/metrics/names": { names: [] } });
    view = await mount(<MetricsView />);
    expect(view.text()).toContain("No metrics recorded in this range");
  });

  it("says why a backend cannot be used", async () => {
    serve(ROUTES);
    $source.set("jaeger-local");
    view = await mount(<MetricsView />);
    expect(view.text()).toContain("This backend does not serve metrics");
    expect(view.text()).toContain("jaeger-local does not serve metrics");
  });

  it("reads a failed catalogue as an error with a retry", async () => {
    serve({ ...ROUTES, "/local/metrics/names": new Error('500: {"detail":"store locked"}') });
    view = await mount(<MetricsView />);
    expect(view.el.querySelector("[role=alert]")?.textContent).toContain("store locked");
  });
});

describe("Metrics view: explorer", () => {
  it("queries the picked instrument, aggregation and grouping", async () => {
    const { calls } = serve(ROUTES);
    view = await mount(<MetricsView />);
    await click(view, "Explorer");
    expect(view.text()).toContain("Pick an instrument");
    await choose(view, "hermes.token.usage");
    expect($explorer.get().instrument).toBe("hermes.token.usage");
    expect(view.text()).toContain("4 points · 2 series · sum per 60s · tokens");
    expect(view.text()).toContain("Totals by label");
    await click(view, "avg");
    await choose(view, "model");
    const last = calls.filter((c) => c.startsWith("/local/metrics/query")).pop() || "";
    expect(last).toContain("name=hermes.token.usage");
    expect(last).toContain("agg=avg");
    expect(last).toContain("group_by=model");
  });

  it("shows the OTLP name of a Prometheus-style instrument", async () => {
    serve({ ...ROUTES, "/local/metrics/names": { names: [{ name: "hermes_token_usage_total", count: 1 }] } });
    $explorer.set({ ...$explorer.get(), instrument: "hermes_token_usage_total" });
    view = await mount(<MetricsView />);
    expect(view.text()).toContain("hermes.token.usage");
    expect(view.text()).toContain("· tokens");
  });

  it("says why an empty answer is empty when the backend can tell", async () => {
    const note = "No samples for service 'relay' in this range. x holds samples only from: hermes-agent.";
    serve({
      ...ROUTES,
      "/local/metrics/names": { names: [{ name: "x", count: 1 }] },
      "/local/metrics/query": { ...buckets("x", {}), note },
    });
    $explorer.set({ ...$explorer.get(), instrument: "x" });
    view = await mount(<MetricsView />);
    expect(view.text()).toContain(note);
    expect(view.text()).not.toContain("Nothing recorded for x");
  });
});

describe("charts", () => {
  it("draws a missing bucket as a gap and reads it as no data", async () => {
    view = await mount(<LineChart label="tokens over time" series={[{ label: "input", points: [1, null, 3, 4] }]} times={["a", "b", "c", "d"]} />);
    const svg = view.el.querySelector("svg[role=img]");
    expect(svg?.getAttribute("aria-label")).toBe("tokens over time");
    const d = view.el.querySelector("path")?.getAttribute("d") || "";
    expect(d.match(/M/g)?.length).toBe(2);
    // the lone first point gets a dot
    expect(view.el.querySelectorAll("circle").length).toBe(1);
    const chart = view.el.querySelector(".ho-chart") as HTMLElement;
    await act(async () => chart.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    await act(async () => chart.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(view.el.querySelector(".ho-chart-readout")?.textContent).toBe("binputno data");
  });

  it("lists bars largest first with their figures as text", async () => {
    view = await mount(
      <BarList
        label="calls"
        limit={2}
        rows={[
          { label: "a", value: 9 },
          { label: "b", value: 3 },
          { label: "c", value: 1 },
        ]}
      />
    );
    expect(view.text()).toContain("a9");
    expect(view.text()).toContain("+1 more series");
  });
});
