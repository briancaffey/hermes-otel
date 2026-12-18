// Session rows from backend cards (#745, trace_scope: session). A card is the
// trace's root alone; with trace_scope: session one trace holds every turn of
// a session and the session span says how many in hermes.session.turn_count.
// Mirrors TestBackendSessionRows in tests/unit/test_trace_scope.py.
import { describe, expect, it } from "vitest";

import { groupBySession } from "../src/core/lib";

const card = (traceId: string, attrs: Record<string, string | number>) => ({
  traceID: traceId,
  rootTraceName: "invoke_agent hermes.session",
  startTimeUnixNano: "1000",
  durationMs: 1,
  spanSets: [
    {
      spans: [
        {
          name: "invoke_agent hermes.session",
          attributes: Object.entries(attrs).map(([key, v]) => ({
            key,
            value: typeof v === "number" ? { intValue: String(v) } : { stringValue: v },
          })),
        },
      ],
    },
  ],
});

describe("groupBySession", () => {
  it("counts one turn per trace with the default scope", () => {
    const rows = groupBySession([card("a", { "hermes.session_id": "s1" }), card("b", { "hermes.session_id": "s1" })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].turns).toBe(2);
  });

  it("counts the session span's turns with trace_scope: session", () => {
    const rows = groupBySession([card("a", { "hermes.session_id": "s1", "hermes.session.turn_count": 3 })]);
    expect(rows[0].turns).toBe(3);
    expect(rows[0].traceIds).toEqual(["a"]);
  });

  it("keeps a card with no session id as a session of its own", () => {
    const rows = groupBySession([card("r1", {})]);
    expect(rows[0].fromTrace).toBe(true);
    expect(rows[0].turns).toBe(1);
  });
});
