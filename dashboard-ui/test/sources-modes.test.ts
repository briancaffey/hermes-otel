// 2.0 read and write modes in the source pickers: only readable destinations
// are sources, a badge marks one that is not read_write, and the 1.x "live"
// source value still means the local store.
import { describe, expect, it } from "vitest";

import { LOCAL, normalizeSource } from "../src/core/params";
import {
  backendUsable,
  localReadable,
  modeBadge,
  readableSources,
  sourceLabel,
  unusableReason,
  type BackendInfo,
  type SourceStatus,
} from "../src/core/sources";

const b = (over: Partial<BackendInfo>): BackendInfo => ({ name: "x", type: "x", supported: true, metrics: false, logs: false, ...over });

describe("readable sources", () => {
  const status: SourceStatus = {
    configured: true,
    active: "phx",
    available: [
      b({ name: "phx", type: "phoenix", traces: true, mode: "read_only", modes: { traces: "read_only", metrics: "read_only", logs: "read_only" } }),
      b({ name: "out", type: "jaeger", traces: false, mode: "write_only", modes: { traces: "write_only", metrics: "write_only", logs: "write_only" } }),
      b({
        name: "oo",
        type: "openobserve",
        traces: true,
        metrics: true,
        logs: false,
        mode: "mixed",
        modes: { traces: "read_write", metrics: "read_write", logs: "off" },
      }),
    ],
    local_store: { mode: "read_write", readable: true },
  };

  it("leaves a write-only backend out entirely", () => {
    const { usable, unusable } = readableSources(status, "traces");
    expect(usable.map((x) => x.name)).toEqual(["phx", "oo"]);
    expect(unusable).toEqual([]);
  });

  it("lists a readable backend that cannot serve the tab with its reason", () => {
    const { usable, unusable } = readableSources(status, "logs");
    expect(usable).toEqual([]);
    expect(unusable.map((x) => x.name)).toEqual(["phx", "oo"]);
    expect(unusableReason(unusable[1], "logs")).toBe("logs are off here");
  });

  it("a backend whose traces are not read is not usable for traces", () => {
    expect(backendUsable(b({ traces: false }), "traces")).toBe(false);
    expect(backendUsable(b({}), "traces")).toBe(true); // 1.x payloads carry no flag
  });

  it("the local store is a source unless /status says it is not readable", () => {
    expect(localReadable(status)).toBe(true);
    expect(localReadable(null)).toBe(true);
    expect(localReadable({ ...status, local_store: { mode: "write_only", readable: false } })).toBe(false);
  });

  it("badges only modes other than read_write", () => {
    expect(modeBadge("read_write")).toBeNull();
    expect(modeBadge(undefined)).toBeNull();
    expect(modeBadge("read_only")).toBe("read only");
    expect(modeBadge("mixed")).toBe("mixed");
    expect(sourceLabel(status.available[0])).toBe("phx (phoenix) · read only");
    expect(sourceLabel(b({ name: "j", type: "j", mode: "read_write" }))).toBe("j");
  });
});

describe("source value", () => {
  it("reads the 1.x live value as the local store", () => {
    expect(LOCAL).toBe("local");
    expect(normalizeSource("live")).toBe(LOCAL);
    expect(normalizeSource("")).toBe(LOCAL);
    expect(normalizeSource(null)).toBe(LOCAL);
    expect(normalizeSource("phx")).toBe("phx");
  });
});
