// Which traces the turn lists leave out as MCP connection traffic.
import { describe, expect, it } from "vitest";

import { DEFAULT_PREFS, hidesMcp } from "../../src/desktop/state";

describe("hidesMcp", () => {
  it("hides the traffic, failed or not, by default", () => {
    expect(hidesMcp(DEFAULT_PREFS, "MCP send server/discover", true)).toBe(true);
    expect(hidesMcp(DEFAULT_PREFS, "MCP send initialize", false)).toBe(true);
    expect(hidesMcp(DEFAULT_PREFS, "invoke_agent hermes.session", true)).toBe(false);
  });

  it("keeps a failed one in the lists when asked to", () => {
    const prefs = { ...DEFAULT_PREFS, hideFailedMcp: false };
    expect(hidesMcp(prefs, "MCP send server/discover", true)).toBe(false);
    expect(hidesMcp(prefs, "MCP send server/discover", false)).toBe(true);
  });

  it("hides nothing while the traffic is shown", () => {
    expect(hidesMcp({ ...DEFAULT_PREFS, showPings: true }, "MCP send ping", false)).toBe(false);
  });

  it("treats preferences saved before the setting existed as hiding failures", () => {
    expect(hidesMcp({ showPings: false }, "MCP send tools/list", true)).toBe(true);
  });
});
