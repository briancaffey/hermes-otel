// The log helpers both UIs share: row keys and labels, paging notes, filter
// transitions and chips, and whether a source serves logs.
import { describe, expect, it } from "vitest";

import { groupLogAttributes, isRichLogValue, levelName, logKey, logPageNote, logsSpan } from "../src/core/logs-lib";
import {
  DEFAULT_LOG_FILTERS,
  activeLogFilters,
  clearLogFilter,
  logFiltersAround,
  logFiltersForEvent,
  logFiltersForSession,
  withoutLogContext,
} from "../src/core/params";
import { logSources, servesLogs } from "../src/core/sources";

describe("log rows", () => {
  it("names the level, keys a row and spans a newest-first page", () => {
    expect(levelName("warning")).toBe("WARNING");
    expect(levelName(null)).toBe("");
    expect(logKey({ id: "a", seq: 1 }, 5)).toBe("a");
    expect(logKey({ seq: 7 }, 5)).toBe("7");
    expect(logKey({ time_unix_nano: 9, logger: "x" }, 2)).toBe("9:x:2");
    expect(logsSpan([])).toBeNull();
    expect(logsSpan([{ time_unix_nano: 30 }, { time_unix_nano: 10 }])).toEqual({ oldestNs: 10, newestNs: 30 });
  });

  it("says where the reader is in the paging", () => {
    expect(logPageNote(1, false)).toBe("following");
    expect(logPageNote(1, true)).toBe("paused");
    expect(logPageNote(3, false)).toBe("page 3 · older page, not following");
  });

  it("marks content attributes and long strings as blocks", () => {
    expect(isRichLogValue("gen_ai.input.messages", "[]")).toBe(true);
    expect(isRichLogValue("http.url", "x".repeat(201))).toBe(true);
    expect(isRichLogValue("http.url", "short")).toBe(false);
  });

  it("puts resource attributes in their own group only when asked", () => {
    const attrs = { "service.name": "hermes", "http.method": "GET" };
    expect(groupLogAttributes(attrs).groups.map((g) => g.label)).toEqual(["Other"]);
    expect(groupLogAttributes(attrs, { resource: true }).groups).toEqual([
      { label: "Resource", entries: [["service.name", "hermes"]] },
      { label: "Other", entries: [["http.method", "GET"]] },
    ]);
  });
});

describe("log filter transitions", () => {
  const f = { ...DEFAULT_LOG_FILTERS, logger: "agent", text: "boom", lookback: 6 };

  it("narrows to a session, an event or the lines around one", () => {
    expect(logFiltersForSession("s1", 6)).toEqual({ ...DEFAULT_LOG_FILTERS, session: "s1", lookback: 6 });
    expect(logFiltersForEvent(f, "hermes.tool.call")).toEqual({ ...f, eventName: "hermes.tool.call", eventsOnly: true });
    expect(logFiltersAround(1_700_000_000_000_000_000, 6)).toEqual({ ...DEFAULT_LOG_FILTERS, centerNs: "1700000000000000000", lookback: 6 });
    expect(withoutLogContext({ ...f, centerNs: "5" })).toEqual(f);
  });

  it("lists the filters that narrow the lines and removes one at a time", () => {
    const set = { ...f, minLevel: "30", session: "s1", eventsOnly: true, centerNs: "1700000000000000000" };
    const chips = activeLogFilters(set);
    expect(chips.map((c) => c.key)).toEqual(["minLevel", "logger", "session", "text", "events", "context"]);
    expect(chips[0].label).toBe("WARN+ (sev 13)");
    expect(chips[5].label).toMatch(/^±30 s around \d{4}-/);
    expect(activeLogFilters(DEFAULT_LOG_FILTERS)).toEqual([]);
    expect(clearLogFilter(set, "minLevel").minLevel).toBe("0");
    expect(clearLogFilter(set, "events")).toMatchObject({ eventsOnly: false, eventName: "" });
    expect(clearLogFilter(set, "context").centerNs).toBe("");
    expect(clearLogFilter(set, "session").session).toBe("");
  });
});

describe("log sources", () => {
  const status = {
    configured: true,
    active: "tempo",
    logs: true,
    available: [
      { name: "loki", type: "loki", supported: true, metrics: false, logs: true },
      { name: "jaeger", type: "jaeger", supported: true, metrics: false, logs: false },
      { name: "tempo", type: "tempo", supported: true, metrics: false, logs: false },
    ],
  };

  it("serves logs from the local store, a logs backend, or the active backend that says it does", () => {
    expect(servesLogs(null, "local", true)).toBe(true);
    expect(servesLogs(status, "loki", false)).toBe(true);
    expect(servesLogs(status, "jaeger", false)).toBe(false);
    expect(servesLogs(status, "tempo", false)).toBe(true);
    expect(logSources(status)).toEqual(["loki"]);
  });
});
