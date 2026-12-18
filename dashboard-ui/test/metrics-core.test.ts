// The metric panels' definitions and the chart arithmetic both UIs share (core/metrics-lib.ts, core/charts.ts).
import { describe, expect, it } from "vitest";

import { chartSeries, fmtAxis, isolatedPoints, linePath, nearestIndex, shares, yScale, distinctLabels } from "../src/core/charts";
import {
  OVERVIEW_PANELS,
  PANEL_QUERIES,
  explorerSummary,
  instrumentLabel,
  metricsQueryable,
  overviewHeadlines,
  panelFigure,
  panelRequest,
  visiblePanels,
  type Buckets,
} from "../src/core/metrics-lib";

const b = (series: Record<string, (number | null)[]>, over: Partial<Buckets> = {}): Buckets => ({
  name: "hermes.token.usage",
  agg: "sum",
  bucketS: 60,
  buckets: [1, 2, 3].map((i) => i * 60e9),
  series,
  points: Object.values(series)
    .flat()
    .filter((v) => v != null).length,
  ...over,
});

describe("chart arithmetic", () => {
  it("lifts the pen at a missing bucket", () => {
    expect(
      linePath(
        [1, null, 3, 4],
        (i) => i,
        (v) => v
      )
    ).toBe("M 0.00 1.00 M 2.00 3.00 L 3.00 4.00");
    expect(isolatedPoints([1, null, 3, 4])).toEqual([0]);
  });

  it("scales the y axis to nice ticks, ignoring gaps", () => {
    expect(yScale([[null, 7]])).toEqual({ ticks: [0, 2.5, 5, 7.5], max: 7.5 });
    expect(yScale([[null]])).toEqual({ ticks: [0], max: 1 });
  });

  it("formats axis numbers and finds the nearest bucket", () => {
    expect(fmtAxis(12500)).toBe("13k");
    expect(fmtAxis(1200)).toBe("1.2k");
    expect(fmtAxis(0.25)).toBe("0.25");
    expect(nearestIndex(0.49, 3)).toBe(1);
    expect(nearestIndex(2, 3)).toBe(2);
    expect(shares([0, 5, 10])).toEqual([0, 0.5, 1]);
  });

  it("names an ungrouped series for its instrument and caps the series", () => {
    expect(chartSeries(b({ _: [1, 2, 3] })).series[0]).toMatchObject({ key: "_", label: "hermes.token.usage" });
    const many = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`s${i}`, [i]]));
    expect(chartSeries(b(many))).toMatchObject({ total: 10 });
    expect(chartSeries(b(many)).series).toHaveLength(8);
  });
});

describe("overview panels", () => {
  const names = [
    { name: "gen_ai_execute_tool_duration_seconds_sum" },
    { name: "gen_ai_execute_tool_duration_seconds_count" },
    { name: "hermes_token_usage_total" },
  ];
  const def = (key: string) => PANEL_QUERIES.find((d) => d.key === key)!;

  it("picks the histogram stream and aggregation per source", () => {
    expect(panelRequest(names, def("toolcalls"), false)).toEqual({
      name: "gen_ai_execute_tool_duration_seconds_count",
      agg: "sum",
      groupBy: "gen_ai.tool.name",
    });
    expect(panelRequest(names, def("tools"), false)?.name).toBe("gen_ai_execute_tool_duration_seconds_sum");
    // one histogram instrument (Uptrace): count its observations
    expect(panelRequest([{ name: "gen_ai.execute_tool.duration" }], def("toolcalls"), false)?.agg).toBe("count");
    expect(panelRequest([{ name: "gen_ai.execute_tool.duration" }], def("tools"), true)?.agg).toBe("avg");
    expect(panelRequest(names, def("cost"), false)).toBeNull();
  });

  it("derives the headline figures, leaving the unrecorded ones null", () => {
    const h = overviewHeadlines({ tokens: b({ input: [100, null, 100], cacheRead: [50, null, null] }), cost: null }, true);
    expect(h.find((x) => x.label === "Tokens")?.value).toBe("250");
    expect(h.find((x) => x.label === "Cost")?.value).toBeNull();
    expect(h.find((x) => x.label === "Cache read")?.value).toBe("25%");
  });

  it("gives a panel's figure as a total or a mean, and none without data", () => {
    const cpu = OVERVIEW_PANELS.find((p) => p.id === "cpu")!;
    const tokens = OVERVIEW_PANELS.find((p) => p.id === "tokens-time")!;
    expect(panelFigure(cpu, b({ _: [0.2, null, 0.4] }), true)).toBeCloseTo(0.3);
    expect(panelFigure(tokens, b({ input: [1, 2, null] }), true)).toBe(3);
    expect(panelFigure(tokens, b({}), true)).toBeNull();
  });

  it("knows which source serves metrics", () => {
    const status = {
      active: "lgtm",
      metrics: true,
      available: [
        { name: "lgtm", metrics: false },
        { name: "phx", metrics: false },
      ],
    };
    expect(metricsQueryable(status, "lgtm", false)).toBe(true);
    expect(metricsQueryable(status, "phx", false)).toBe(false);
    expect(metricsQueryable(null, "local", true)).toBe(true);
  });
});

describe("explorer text", () => {
  it("labels an instrument and summarises an answer", () => {
    expect(instrumentLabel({ name: "hermes_token_usage_total", count: 3 })).toBe("hermes_token_usage_total (3) · tokens");
    expect(explorerSummary(b({ input: [1, null, 2] }, { cumulative: true }), "hermes.token.usage")).toBe(
      "2 points · 1 series · sum per 60s · tokens · cumulative counter shown as increases"
    );
  });
});

describe("distinctLabels", () => {
  it("drops the vendor prefix so two models of one vendor read differently", () => {
    expect(distinctLabels(["nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3-ultra-550b-a55b", "minimaxai/minimax-m3.1-flash"])).toEqual([
      "nemotron-3.5-lightning-30b-a3b",
      "nemotron-3-ultra-550b-a55b",
      "minimax-m3.1-flash",
    ]);
  });

  it("keeps the full names when the tails would collide or there is no prefix", () => {
    expect(distinctLabels(["a/gpt-4o", "b/gpt-4o"])).toEqual(["a/gpt-4o", "b/gpt-4o"]);
    expect(distinctLabels(["input", "output"])).toEqual(["input", "output"]);
  });
});

describe("visiblePanels", () => {
  it("gives the place of an empty cost or approvals panel to panels with data", () => {
    const ids = visiblePanels(
      { tokens: b({ input: [1, 2, 3] }), cost: b({}, { points: 0 }), calls: b({ m: [1, 1, 1] }), callduration: b({ m: [2, 3, null] }) },
      {},
      true
    ).map((p) => p.id);
    expect(ids).toContain("call-duration");
    expect(ids).not.toContain("cost-time");
    expect(ids).not.toContain("approvals");
    expect(ids).not.toContain("ttfc");
  });

  it("keeps cost when it has data, and a failed panel to show its error", () => {
    const ids = visiblePanels({ cost: b({ _: [0.1, 0.2, 0] }) }, { approvals: new Error("down") }, true).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(["cost-time", "approvals"]));
  });
});
