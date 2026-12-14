// Search-bar parameter mapping and session grouping (#183, #187).
import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS, liveParams, backendParams, isDefaultFilters } from "../src/core/params";
import { groupBySession, sessionOfCard } from "../src/core/lib";

const F = {
  ...DEFAULT_FILTERS,
  status: "error" as const,
  kind: "tool",
  tool: "terminal",
  model: "nano",
  session: "s1",
  minDurationMs: "250",
  text: "hello",
  lookback: 6,
};

describe("liveParams", () => {
  it("maps every field onto /local/traces", () => {
    const p = liveParams(F);
    expect(Object.fromEntries(p)).toEqual({
      lookback_hours: "6",
      limit: "50",
      status: "error",
      kind: "tool",
      tool: "terminal",
      model: "nano",
      session: "s1",
      min_duration_ms: "250",
      text: "hello",
    });
  });
  it("sends only the window by default", () => {
    expect(Object.fromEntries(liveParams(DEFAULT_FILTERS))).toEqual({ lookback_hours: "1", limit: "50" });
    expect(isDefaultFilters(DEFAULT_FILTERS)).toBe(true);
    expect(isDefaultFilters(F)).toBe(false);
  });
});

describe("backendParams", () => {
  it("maps onto /traces/search with the backend and widens roots for kind/tool filters", () => {
    const p = Object.fromEntries(backendParams(F, "phx"));
    expect(p.backend).toBe("phx");
    expect(p.roots_only).toBe("false");
    expect(p.name_prefix).toBe("execute_tool ");
    expect(p.name_regex).toBeUndefined();
    expect(p.free_text).toBe("hello");
    expect(p.tool).toBe("terminal");
    expect(p.model).toBe("nano");
    expect(p.session).toBe("s1");
    expect(p.min_duration_ms).toBe("250");
  });
  it("keeps roots only and no backend for the default source", () => {
    const p = Object.fromEntries(backendParams(DEFAULT_FILTERS, "local"));
    expect(p.backend).toBeUndefined();
    expect(p.roots_only).toBe("true");
    expect(p.name_regex).toBeUndefined();
  });
});

describe("groupBySession", () => {
  const card = (id: string, sid: string | null, start: number, tokens: number, err = false) => ({
    traceID: id,
    rootTraceName: "agent",
    startTimeUnixNano: String(start),
    durationMs: 1000,
    spanCount: 3,
    spanSets: [
      {
        spans: [
          {
            name: "agent",
            attributes: [
              ...(sid ? [{ key: "hermes.session_id", value: { stringValue: sid } }] : []),
              { key: "gen_ai.usage.total_tokens", value: { intValue: String(tokens) } },
              { key: "llm.model_name", value: { stringValue: "m" } },
              ...(err ? [{ key: "status", value: { stringValue: "error" } }] : []),
            ],
          },
        ],
      },
    ],
  });
  it("groups cards by their session id with totals from the root attributes", () => {
    const rows = groupBySession([card("a", "s1", 1e18, 100), card("b", "s1", 2e18, 50, true), card("c", "s2", 3e18, 7), card("d", null, 4e18, 1)]);
    // a card without a session id is its own session, keyed by its trace id (#745)
    expect(rows.map((r) => r.session)).toEqual(["d", "s2", "s1"]);
    expect(rows.map((r) => !!r.fromTrace)).toEqual([true, false, false]);
    const s1 = rows[2];
    expect(s1.turns).toBe(2);
    expect(s1.tokens).toBe(150);
    expect(s1.errors).toBe(1);
    expect(s1.spans).toBe(6);
    expect(s1.traceIds).toEqual(["a", "b"]);
    expect(s1.model).toBe("m");
    expect(s1.cost).toBeNull();
  });
  it("reads Langfuse's session key too", () => {
    expect(sessionOfCard({ spanSets: [{ spans: [{ attributes: [{ key: "langfuse.sessionId", value: { stringValue: "L" } }] }] }] })).toBe("L");
    expect(sessionOfCard({ spanSets: [] })).toBeNull();
  });
});

describe("trace filter chips and paging helpers", () => {
  it("lists the fields that narrow a search, backend-only fields only for a backend", async () => {
    const { activeTraceFilters, clearTraceFilter, clearedFilters } = await import("../src/core/params");
    const f = { ...F, q: "x", rootsOnly: false, minDurationMs: "0" };
    expect(activeTraceFilters(f, false).map((a) => a.key)).toEqual(["status", "kind", "tool", "model", "session", "text"]);
    expect(activeTraceFilters(f, true).map((a) => a.label)).toContain("every matching span");
    expect(activeTraceFilters(DEFAULT_FILTERS, true)).toEqual([]);
    expect(clearTraceFilter(F, "model").model).toBe("");
    expect(clearedFilters({ ...F, rootsOnly: false })).toEqual({ ...DEFAULT_FILTERS, lookback: 6, rootsOnly: false });
  });

  it("keeps a stack of keyset cursors", async () => {
    const { cursorOf, olderCursors, newerCursors } = await import("../src/core/params");
    expect(cursorOf([])).toBeNull();
    expect(olderCursors([], null)).toEqual([]);
    const two = olderCursors(olderCursors([], "9"), "5");
    expect(cursorOf(two)).toBe("5");
    expect(newerCursors(two)).toEqual(["9"]);
  });

  it("finds the lookback that still reaches a session", async () => {
    const { sessionLookback, lookbackCovering } = await import("../src/core/params");
    const now = Date.now();
    expect(sessionLookback((now - 30 * 60_000) * 1e6, now)).toBe(2);
    expect(sessionLookback((now - 90 * 86_400_000) * 1e6, now)).toBe(720);
    expect(lookbackCovering(2)).toBe(6);
    expect(lookbackCovering(5000)).toBe(720);
  });
});
