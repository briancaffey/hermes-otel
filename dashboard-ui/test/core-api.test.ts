// The shared client (src/core/api.ts) and the trace-detail model
// (src/core/trace-detail.ts): the two modules both UIs go through for every
// request and every opened trace. The transport is a recording stub, so the
// tests pin the routes and parameters each call sends.
import { describe, expect, it } from "vitest";
import { createClient, queryString, traceLogParams, ApiParams } from "../src/core/api";
import { DEFAULT_FILTERS, DEFAULT_LOG_FILTERS } from "../src/core/params";
import { detailFromBackend, detailFromLive, rowForTraceId } from "../src/core/trace-detail";
import type { LiveSpan, LiveTrace } from "../src/core/lib";

function recorder(answer: any = {}) {
  const calls: { path: string; q: string }[] = [];
  const api = async (path: string, params?: ApiParams) => {
    calls.push({ path, q: queryString(params) });
    return typeof answer === "function" ? answer(path) : answer;
  };
  return { calls, client: createClient(api) };
}

describe("queryString", () => {
  it("drops empty and null values and keeps false and 0", () => {
    expect(queryString({ a: 1, b: "", c: null, d: undefined, e: false, f: 0 })).toBe("?a=1&e=false&f=0");
  });
  it("passes URLSearchParams through and answers '' for nothing", () => {
    expect(queryString(new URLSearchParams({ x: "1 2" }))).toBe("?x=1+2");
    expect(queryString()).toBe("");
    expect(queryString({})).toBe("");
  });
});

describe("createClient: routes", () => {
  it("reads the local store under /local and a backend without the prefix, with backend=", async () => {
    const { calls, client } = recorder({ logs: [], names: [], loggers: [] });
    await client.logs("local", DEFAULT_LOG_FILTERS, 100);
    await client.logs("signoz", DEFAULT_LOG_FILTERS, 100);
    await client.metricNames("local", 1);
    await client.metricNames("signoz", 24);
    await client.loggers("signoz", 24);
    expect(calls.map((c) => c.path)).toEqual(["/local/logs/search", "/logs/search", "/local/metrics/names", "/metrics/names", "/loggers"]);
    expect(calls[0].q).not.toContain("backend=");
    expect(calls[1].q).toContain("backend=signoz");
    expect(calls[3].q).toBe("?lookback_hours=24&backend=signoz");
  });

  it("asks /status for the selected backend and nothing for live", async () => {
    const { calls, client } = recorder();
    await client.status("local");
    await client.status("phoenix");
    expect(calls).toEqual([
      { path: "/status", q: "" },
      { path: "/status", q: "?backend=phoenix" },
    ]);
  });

  it("escapes a trace id in the path", async () => {
    const { calls, client } = recorder();
    await client.liveTrace("a/b");
    await client.backendTrace("jaeger", "a/b");
    expect(calls[0].path).toBe("/local/traces/a%2Fb");
    expect(calls[1]).toEqual({ path: "/traces/a%2Fb", q: "?backend=jaeger" });
  });

  it("sends group_by only when a metric query groups", async () => {
    const { calls, client } = recorder({});
    await client.metricQuery("local", { name: "hermes.token.usage", agg: "sum", lookbackHours: 1, bucketS: 15 });
    await client.metricQuery("local", { name: "hermes.token.usage", agg: "sum", groupBy: "model", lookbackHours: 1, bucketS: 15 });
    expect(calls[0].q).toBe("?name=hermes.token.usage&agg=sum&lookback_hours=1&bucket_s=15");
    expect(calls[1].q).toContain("group_by=model");
  });

  it("masks credentials unless asked to reveal them", async () => {
    const { calls, client } = recorder();
    await client.settings();
    await client.settings(true);
    expect(calls.map((c) => c.q)).toEqual(["?reveal=false", "?reveal=true"]);
  });
});

describe("createClient: page shapes", () => {
  const liveRow = (id: string, startNs: number) => ({ traceId: id, rootName: "agent", startNs, endNs: startNs + 1, durationMs: 1, spanCount: 3 });

  it("takes the local store's cursor, else the last row's start when the page is full", async () => {
    const full = recorder({ traces: [liveRow("a", 30), liveRow("b", 20)], total: 9, has_more: true });
    const page = await full.client.liveTraces(DEFAULT_FILTERS, 2);
    expect(page.rows.map((r) => r.traceId)).toEqual(["a", "b"]);
    expect(page).toMatchObject({ total: 9, hasMore: true, nextBefore: "20", ignored: [] });

    const cursor = recorder({ traces: [liveRow("a", 30)], next_before_ns: 12345 });
    expect((await cursor.client.liveTraces(DEFAULT_FILTERS, 2)).nextBefore).toBe("12345");

    const short = recorder({ traces: [liveRow("a", 30)] });
    expect((await short.client.liveTraces(DEFAULT_FILTERS, 2)).nextBefore).toBeNull();
  });

  it("reports the filters a backend adapter ignored", async () => {
    const { client } = recorder({ traces: [], has_more: false, ignored_filters: ["tool"] });
    const page = await client.searchTraces(DEFAULT_FILTERS, "tempo", 50);
    expect(page).toEqual({ rows: [], total: null, hasMore: false, nextBefore: null, ignored: ["tool"] });
  });

  it("drops exact repeats in a page of logs", async () => {
    const row = { time_unix_nano: 5, logger: "x", body: "same" };
    const { client } = recorder({ logs: [row, { ...row }], has_more: true, next_before_ns: 5 });
    const page = await client.logs("local", DEFAULT_LOG_FILTERS, 100);
    expect(page.logs).toHaveLength(1);
    expect(page).toMatchObject({ hasMore: true, nextBefore: "5" });
  });
});

describe("traceLogParams", () => {
  it("searches the trace's own window with five minutes of margin", () => {
    const p = traceLogParams("local", "abc", [1_000_000_000_000, 1_060_000_000_000]);
    expect(p.get("trace_id")).toBe("abc");
    expect(p.get("start_s")).toBe("700");
    expect(p.get("end_s")).toBe("1360");
    expect(p.get("lookback_hours")).toBeNull();
    expect(p.get("backend")).toBeNull();
  });
  it("falls back to 30 days when the window is unknown", () => {
    const p = traceLogParams("signoz", "abc", null);
    expect(p.get("lookback_hours")).toBe("720");
    expect(p.get("backend")).toBe("signoz");
  });
});

describe("trace detail model", () => {
  const T = "daaf7828a1b2c3d4e5f60718293a4b5c";
  const span = (name: string, id: string, parent: string | null, start: number, end: number, attrs: Record<string, any> = {}): LiveSpan => ({
    trace_id: T,
    span_id: id,
    parent_span_id: parent,
    name,
    start_time_unix_nano: start,
    end_time_unix_nano: end,
    duration_ms: (end - start) / 1e6,
    status: "OK",
    attributes: attrs,
    seq: 0,
  });
  const trace: LiveTrace = {
    traceId: T,
    rootName: "agent",
    rootKind: "agent",
    service: "hermes",
    startNs: 100,
    endNs: 900,
    durationMs: 0.0008,
    spanCount: 2,
    model: null,
    tokens: null,
    cost: null,
    error: false,
    session: null,
  };

  it("builds the tree, the root attributes and the log window from live spans", () => {
    const d = detailFromLive(trace, [span("agent", "r", null, 100, 900, { "hermes.session_id": "s1" }), span("tool.read_file", "t", "r", 200, 300)]);
    expect(d.roots).toHaveLength(1);
    expect(d.roots[0].children.map((c) => c.name)).toEqual(["tool.read_file"]);
    expect(d.rootAttrs["hermes.session_id"]).toBe("s1");
    expect(d.windowNs).toEqual([100, 900]);
    expect(d.partial).toBe(false);
    expect(d.named.map((n) => n.name)).toEqual(["agent", "tool.read_file"]);
  });

  it("is partial when the store says so, and falls back to the row while loading", () => {
    // A span whose parent has not arrived yet stands in as the root (lib.findRoot).
    const orphan = [span("tool.read_file", "t", "r", 200, 300)];
    expect(detailFromLive(trace, orphan)).toMatchObject({ partial: false, title: "agent" });
    expect(detailFromLive({ ...trace, partial: true }, orphan).partial).toBe(true);
    const loading = detailFromLive(trace, null);
    expect(loading).toMatchObject({ partial: false, spanCount: null, windowNs: [100, 900], roots: [] });
  });

  it("shows the row until a backend trace loads, then the root span", () => {
    const row = { ...rowForTraceId("abc"), rootName: "agent", durationMs: 7, startNs: 5, endNs: 9 };
    expect(detailFromBackend(row, null)).toMatchObject({ title: "agent", durationMs: 7, windowNs: [5, 9], truncated: false, uiUrl: null });
    const detail = {
      batches: [
        {
          scope_spans: [
            {
              spans: [{ span_id: "a", name: "cron", start_time_unix_nano: "1000000", end_time_unix_nano: "3000000", status: { code: 2 } }],
            },
          ],
        },
      ],
      truncated: true,
      span_count: 40,
      ui_url: "http://jaeger/trace/abc",
    };
    const d = detailFromBackend(row, detail);
    expect(d).toMatchObject({ title: "cron", durationMs: 2, error: true, truncated: true, spanCount: 40, uiUrl: "http://jaeger/trace/abc" });
    expect(d.windowNs).toEqual([1000000, 3000000]);
  });

  it("opens a trace by id alone with a placeholder row", () => {
    expect(rowForTraceId("abc")).toMatchObject({ traceId: "abc", rootName: "(by id)", raw: { traceID: "abc" } });
  });
});
