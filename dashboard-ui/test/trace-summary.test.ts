// A trace's state, its pasteable summary and the raw record of one span
// (core/trace-detail.ts), read by the Desktop inspector.
import { describe, expect, it } from "vitest";

import { detailFromBackend, detailFromLive, rawSpanOf, rowForTraceId, traceState, traceSummaryText } from "../src/core/trace-detail";
import type { LiveSpan, LiveTrace } from "../src/core/lib";

const root: LiveSpan = {
  trace_id: "t1",
  span_id: "r",
  parent_span_id: null,
  name: "agent",
  start_time_unix_nano: 1e18,
  end_time_unix_nano: 1e18 + 2e9,
  duration_ms: 2000,
  status: "OK",
  attributes: { "gen_ai.request.model": "m", "gen_ai.usage.total_tokens": 42, "hermes.session_id": "s1", "hermes.cost.status": "unknown" },
  seq: 1,
};
const trace = { traceId: "t1", rootName: "agent", startNs: 1e18, endNs: 1e18 + 2e9, durationMs: 2000, error: false } as LiveTrace;

describe("trace summary", () => {
  it("states a trace as running, failed or ok", () => {
    expect(traceState({ partial: true, error: true })).toBe("running");
    expect(traceState({ partial: false, error: true })).toBe("error");
    expect(traceState({ partial: false, error: false })).toBe("ok");
  });

  it("writes what was recorded and leaves out what was not", () => {
    const text = traceSummaryText(detailFromLive(trace, [root]));
    expect(text.split("\n")).toEqual(["agent · ok · 2.00s", "trace t1", "model: m", "tokens: 42", "cost: no pricing data", "session: s1", "spans: 1"]);
  });

  it("finds a span's own record in live spans and in OTLP batches", () => {
    expect(rawSpanOf(detailFromLive(trace, [root]), "r")).toBe(root);
    const otlp = { spanId: "b", name: "api.chat", startTimeUnixNano: "1", endTimeUnixNano: "2" };
    const d = detailFromBackend(rowForTraceId("t1"), { batches: [{ scopeSpans: [{ spans: [otlp] }] }] });
    expect(rawSpanOf(d, "b")).toBe(otlp);
    expect(rawSpanOf(d, "missing")).toBeNull();
  });
});
