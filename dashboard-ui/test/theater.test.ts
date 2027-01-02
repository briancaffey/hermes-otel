// What is on stage at a moment of a turn (core/theater.ts).
import { describe, expect, it } from "vitest";

import { asOf, beats, channelsOf, clock, momentOf, nextWatch, stageAt, stamp, type StageSpan, unmarked } from "../src/core/theater";

const S = 1e9;
const T0 = 1_000 * S;
let n = 0;
type Opts = { parent?: string | null; at: [number, number | null]; a?: Record<string, any>; status?: string; trace?: string };
function span(id: string, name: string, { parent = "turn", at, a = {}, status = "OK", trace = "t1" }: Opts): StageSpan {
  const end = at[1] == null ? null : T0 + at[1] * S;
  return {
    trace_id: trace,
    span_id: id,
    parent_span_id: parent,
    name,
    start_time_unix_nano: T0 + at[0] * S,
    end_time_unix_nano: end,
    duration_ms: null,
    status: end ? status : "UNSET",
    attributes: a,
    seq: ++n,
    ...(end ? {} : { open: true }),
  };
}
const say = (text: string, ...tools: string[]) =>
  JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: text }, ...tools.map((name) => ({ type: "tool_call", name }))] }]);
const args = (v: any) => ({ "gen_ai.tool.call.arguments": JSON.stringify(v) });
const result = (v: any) => ({ "gen_ai.tool.call.result": JSON.stringify(v) });
const root = (end: number | null, a = {}) => [
  span("root", "invoke_agent hermes.session", { parent: null, at: [0, end], a: { "hermes.session_id": "s1" } }),
  span("turn", "hermes.turn", {
    parent: "root",
    at: [0, end],
    a: { "input.value": "Fix the test", "hermes.turn.number": 2, ...(end ? { "output.value": "Fixed." } : {}), ...a },
  }),
];

// 0-2 thinks, 2-3 runs the test (fails), 3-5 thinks and says why, 5-6 edits, 6-8 answers
const TURN: StageSpan[] = [
  ...root(8),
  span("c1", "chat m", { at: [0, 2], a: { "gen_ai.usage.total_tokens": 100, "gen_ai.usage.input_tokens": 90, "hermes.cost.usage": 0.01 } }),
  span("x1", "execute_tool terminal", { at: [2, 3], a: { ...args({ command: "pytest" }), ...result({ output: "1 failed", exit_code: 1 }) }, status: "ERROR" }),
  span("c2", "chat m", {
    at: [3, 5],
    a: { "gen_ai.output.messages": say("The median is wrong.", "patch"), "gen_ai.usage.total_tokens": 200, "gen_ai.usage.input_tokens": 150 },
  }),
  span("x2", "execute_tool patch", { at: [5, 6], a: { ...args({ path: "a.py", old_string: "1", new_string: "2" }), ...result({ success: true }) } }),
  span("c3", "chat m", { at: [6, 8], a: { "gen_ai.output.messages": say("Fixed.") } }),
];
const at = (t: number, spans = TURN) => stageAt(spans, T0 + t * S);

describe("stageAt", () => {
  it("opens on the prompt while the model first thinks", () => {
    const st = at(1);
    expect(st).toMatchObject({ state: "thinking", tone: "model", prompt: "Fix the test", turnNumber: 2, act: null, focus: null, end: null, session: "s1" });
    expect(st.figures).toMatchObject({ tokens: null, calls: 1, tools: 0 });
  });

  it("shows a running tool without knowing how it ends", () => {
    const st = at(2.5);
    expect(st.state).toBe("tool");
    expect(st.headline).toMatchObject({ verb: "Running", object: "pytest", since: T0 + 2 * S });
    expect(st.act).toMatchObject({ outcome: null, bad: false, end: null });
    expect(st.focus?.screen).toMatchObject({ t: "terminal", output: null });
    expect(st.figures.errors).toBe(0);
  });

  it("keeps the last result on screen while the model thinks about it", () => {
    const st = at(4);
    expect(st.state).toBe("thinking");
    expect(st.act).toMatchObject({ verb: "Ran", object: "pytest", outcome: "exit 1", bad: true });
    expect(st.focus?.screen).toMatchObject({ t: "terminal", output: "1 failed", exit: 1 });
    expect(st.voice).toBeNull();
    expect(at(5.5).voice).toBe("The median is wrong.");
  });

  it("ends on the answer, with the turn's figures and where the time went", () => {
    const st = at(99);
    expect(st).toMatchObject({ state: "done", tone: "done", end: T0 + 8 * S });
    expect(st.focus).toMatchObject({ kind: "answer", text: "Fixed." });
    expect(st.steps.map((s) => s.kind)).toEqual(["tool", "say", "tool", "answer"]);
    expect(st.figures).toMatchObject({ tokens: 300, calls: 3, tools: 2, errors: 1, context: 150, cost: 0.01 });
    expect(st.split).toEqual({ model: 6000, tool: 2000, wait: 0, agent: 0, other: 0 });
  });

  it("is the same live as replayed", () => {
    const live = [...root(null), ...TURN.slice(2, 3), span("x1", "execute_tool terminal", { at: [2, null], a: args({ command: "pytest" }) })];
    const strip = (st: any) => JSON.stringify({ ...st, turnId: 0 });
    expect(strip(at(2.5, live))).toBe(strip(at(2.5)));
  });

  it("waits for a person on an approval, over the tool it is about", () => {
    const ask = { "hermes.approval.command": "rm -rf build", "hermes.approval.description": "recursive delete" };
    const spans = [
      ...root(null),
      span("x", "execute_tool terminal", { at: [1, null], a: args({ command: "rm -rf build" }) }),
      span("ap", "hermes.approval rm", { parent: "x", at: [1, null], a: ask }),
    ];
    expect(at(9, spans)).toMatchObject({
      state: "waiting",
      tone: "wait",
      headline: { verb: "Waiting for approval of", object: "rm -rf build" },
      focus: { screen: { t: "ask" } },
    });
    expect(at(9, spans)).toMatchObject({ also: [], steps: [{ verb: "Wants to run" }, { verb: "Waiting for approval of" }] });
    expect(at(9, spans).split).toMatchObject({ wait: 8000, tool: 0, other: 1000 });
  });

  it("goes on to the command once its approval is given", () => {
    const spans = [
      ...root(null),
      span("x", "execute_tool terminal", { at: [1, 5.1], a: { ...args({ command: "rm -rf build" }), ...result({ output: "", exit_code: 0 }) } }),
      span("ap", "hermes.approval rm", { parent: "x", at: [1.1, 5], a: { "hermes.approval.command": "rm -rf build", "hermes.approval.granted": true } }),
    ];
    expect(at(6, spans).act).toMatchObject({ verb: "Ran", object: "rm -rf build", outcome: "exit 0" });
  });

  it("gives each subagent a number, a lane and its own steps", () => {
    const goal = (g: string, extra = {}) => ({ "hermes.span_kind": "subagent", "hermes.subagent.goal": g, ...extra });
    const spans = [
      ...root(null),
      span("d", "execute_tool delegate_task", { at: [1, null], a: args({ tasks: [{ goal: "Look" }, { goal: "Count" }] }) }),
      span("s1", "invoke_agent hermes.session", { at: [1, null], a: goal("Look") }),
      span("s2", "invoke_agent hermes.session", { at: [1, 4], a: goal("Count", { "hermes.subagent.status": "completed", "hermes.subagent.summary": "8" }) }),
      span("s1t", "hermes.turn", { parent: "s1", at: [1, null] }),
      span("s1x", "execute_tool read_file", { parent: "s1t", at: [2, null], a: args({ path: "a.py" }) }),
      span("s2t", "hermes.turn", { parent: "s2", at: [1, 4] }),
    ];
    const both = at(3, spans);
    expect(both).toMatchObject({ state: "delegating", turnId: "turn", headline: { verb: "2 subagents are working" } });
    expect(both.crew.map((c) => [c.no, c.goal, c.state, c.doing])).toEqual([
      [1, "Look", "running", "Reading a.py"],
      [2, "Count", "running", null],
    ]);
    expect(both.lanes.map((l) => l.label)).toEqual(["Model", "1  Look", "2  Count"]);
    const one = at(5, spans);
    expect(one.headline).toMatchObject({ verb: "A subagent is working", object: "Look" });
    const called = at(1.5, [...root(null), spans.find((x) => x.span_id === "d")!]);
    expect(called.headline).toMatchObject({ verb: "Working with", object: "2 subagents" });
    expect(unmarked("# Found\n- **11 lines** in `a_b.py`, 2 * 3 * 4")).toBe("Found\n11 lines in a_b.py, 2 * 3 * 4");
    expect(one.crew[1]).toMatchObject({ state: "done", summary: "8" });
    expect(one.steps.find((s) => s.id === "s1x")).toMatchObject({ crew: "s1", crewNo: 1 });
  });

  it("puts tools that overlap on levels of their own and names them both", () => {
    const spans = [
      ...root(null),
      span("a", "execute_tool read_file", { at: [1, null], a: args({ path: "a.py" }) }),
      span("b", "execute_tool read_file", { at: [1.5, null], a: args({ path: "b.py" }) }),
    ];
    const st = at(2, spans);
    expect(st.lanes[1]).toMatchObject({ levels: 2, bars: [{ level: 0 }, { level: 1 }] });
    expect(st.act?.object).toBe("b.py");
    expect(st.also).toEqual(["Reading a.py"]);
  });

  it("says that a request failed and that Hermes waits to send it again", () => {
    const spans = [...root(null), span("c", "chat m", { at: [0, 1], status: "ERROR", a: { "error.message": "HTTP 429" } })];
    expect(at(2, spans)).toMatchObject({
      state: "thinking",
      headline: { verb: "Waiting to try again" },
      act: { verb: "The model call failed", outcome: "HTTP 429" },
    });
    const failed = [...root(3, { "hermes.turn.final_status": "failed", "hermes.turn.exit_reason": "unknown", "output.value": "" }), ...spans.slice(2)];
    expect(at(9, failed)).toMatchObject({ state: "failed", tone: "bad", focus: { kind: "error" }, headline: { object: null } });
  });

  it("tells an interrupted turn and one whose process went away from a finished one", () => {
    expect(at(9, root(3, { "hermes.session.interrupted": true })).state).toBe("stopped");
    const [r, t] = root(3);
    const ran = { ...span("x", "execute_tool terminal", { at: [1, 3], a: args({ command: "sleep 50" }), status: "UNSET" }), lost: true };
    expect(at(9, [r, { ...t, lost: true }, ran]).act).toMatchObject({ verb: "Was running", object: "sleep 50", outcome: null, bad: false });
    expect(at(9, [r, { ...t, lost: true }])).toMatchObject({ state: "stopped", headline: { verb: "Stopped reporting" } });
    // Read later, only the spans that had finished are left, and no turn.
    expect(at(9, [TURN[2]])).toMatchObject({ state: "stopped", headline: { verb: "Stopped reporting" } });
  });

  it("shows the newest turn of a trace that spans the session", () => {
    const two = [
      ...TURN.map((s) => (s.span_id === "root" ? { ...s, open: true, end_time_unix_nano: null } : s)),
      span("turn2", "hermes.turn", { parent: "root", at: [20, null], a: { "input.value": "And now?" } }),
    ];
    expect(at(10, two)).toMatchObject({ prompt: "Fix the test", state: "done" });
    expect(at(21, two)).toMatchObject({ prompt: "And now?", state: "thinking", steps: [] });
  });

  it("leaves background model calls out of the story but in the bill", () => {
    const spans = [
      ...root(null),
      span("aux", "chat small", {
        at: [1, 2],
        a: { "hermes.query_source": "auxiliary", "gen_ai.output.messages": say("A title"), "gen_ai.usage.total_tokens": 5 },
      }),
    ];
    expect(at(3, spans)).toMatchObject({ steps: [], voice: null, figures: { tokens: 5 } });
  });

  it("has nothing on stage without spans or before the first", () => {
    expect(stageAt([], 5)).toMatchObject({ state: "idle", turnId: null });
    expect(at(-1)).toMatchObject({ state: "idle" });
  });
});

describe("the clock", () => {
  it("takes back what a span learned at its end", () => {
    const [turn] = asOf(TURN, T0 + S).filter((s) => s.span_id === "turn");
    expect(turn).toMatchObject({ open: true, end_time_unix_nano: null });
    expect(Object.keys(turn.attributes)).not.toContain("output.value");
    expect(momentOf(TURN, T0 + 2.5 * S)).toBe(5);
  });

  it("writes running times and stamps", () => {
    expect([0, 7.38, 42.9, 187, 3729].map((s) => clock(s * S))).toEqual(["0.0s", "7.3s", "42s", "3:07", "1:02:09"]);
    expect(stamp(67 * S)).toBe("1:07");
    expect(beats(at(99)).map((b) => (b - T0) / S)).toEqual([0, 2, 5, 8]);
  });
});

describe("which turn is on stage", () => {
  const ch = (traceId: string, session: string, start: number) => ({
    traceId,
    session,
    start: T0 + start * S,
    prompt: null,
    doing: "",
    tone: "model" as const,
    model: null,
    agent: null,
  });
  const now = T0 + 100 * S;
  const shown = (endedAt: number | null) => ({ traceId: "a", session: "s1", endedAt: endedAt == null ? null : T0 + endedAt * S });

  it("finds the running turns and what each is doing", () => {
    const other = span("lone", "MCP send ping", { parent: null, at: [0, null], trace: "ping" });
    const [c, ...rest] = channelsOf([...root(null), other], T0 + S);
    expect(rest).toEqual([]);
    expect(c).toMatchObject({ traceId: "t1", session: "s1", prompt: "Fix the test", doing: "Thinking" });
  });

  it("stays with a running turn, lets an ending stand, then follows", () => {
    expect(nextWatch(null, [ch("b", "s2", 1)], now, false)).toBe("b");
    expect(nextWatch(shown(null), [ch("b", "s2", 50), ch("a", "s1", 1)], now, false)).toBe("a");
    expect(nextWatch(shown(98), [ch("b", "s2", 50)], now, false)).toBe("a");
    expect(nextWatch(shown(80), [ch("b", "s2", 50)], now, false)).toBe("b");
    expect(nextWatch(shown(80), [], now, false)).toBe("a");
  });

  it("shows a turn that came and went while another ended", () => {
    const quick = ch("b", "s1", 81);
    expect(nextWatch(shown(99), [], now, false, [quick])).toBe("a");
    expect(nextWatch(shown(80), [], now, false, [quick, ch("old", "s1", 2)])).toBe("b");
    expect(nextWatch(shown(80), [], now, true, [ch("c", "s2", 90), quick])).toBe("b");
    expect(nextWatch(shown(97), [ch("b", "s1", 98)], now, false)).toBe("b"); // the same chat goes on: a shorter pause
    expect(nextWatch(shown(97), [ch("b", "s2", 98)], now, false)).toBe("a");
  });

  it("always settles on one turn, however the turns lie", () => {
    let seed = 7;
    const rnd = (k: number) => (seed = (seed * 48271) % 2147483647) % k;
    for (let i = 0; i < 3000; i++) {
      const turns = Array.from({ length: 2 + rnd(5) }, (_, k) => {
        const start = 40 + rnd(400) / 10;
        return { c: ch(`t${k}`, `s${rnd(2)}`, start), end: rnd(4) ? start + rnd(60) / 10 : null };
      });
      const running = turns
        .filter((t) => t.end == null)
        .map((t) => t.c)
        .sort((a, b) => b.start - a.start);
      const pinned = !rnd(3);
      let at = turns[0];
      let moves = 0;
      for (;;) {
        const next = nextWatch(
          { traceId: at.c.traceId, session: at.c.session, endedAt: at.end == null ? null : T0 + at.end * S },
          running,
          now,
          pinned,
          turns.filter((t) => t.end != null).map((t) => t.c)
        );
        if (next === at.c.traceId) break;
        at = turns.find((t) => t.c.traceId === next)!;
        if (++moves > turns.length) throw new Error(`no rest: ${JSON.stringify(turns)}`);
      }
    }
  });

  it("keeps to the chat someone chose", () => {
    expect(nextWatch(shown(80), [ch("b", "s2", 85)], now, true)).toBe("a");
    expect(nextWatch(shown(80), [ch("b", "s2", 85), ch("c", "s1", 90)], now, true)).toBe("c");
  });
});

describe("an image sent with the message", () => {
  const look = (at: [number, number | null], a = {}, status = "OK") => [
    ...root(6),
    span("v", "chat vl", {
      at,
      status,
      a: { "hermes.query_source": "auxiliary", "hermes.auxiliary.task": "vision", "hermes.request.image_count": 1, "hermes.span.before_turn": true, ...a },
    }),
    span("c", "chat m", { at: [3, 6], a: { "gen_ai.output.messages": say("Thursday.") } }),
  ];

  it("is the turn's first step, with what was seen on the screen", () => {
    expect(at(1, look([0, null]).slice(0, 3)).act).toMatchObject({ verb: "Looking at", object: "an image sent with the message" });
    const seen = at(4, look([0, 3], { "gen_ai.output.messages": say("A bar chart.") }));
    expect(seen.steps[0]).toMatchObject({ verb: "Looked at", screen: { t: "prose", text: "A bar chart." } });
  });

  it("is marked among the bars of the model", () => {
    const bars = at(5, look([0, 3]))
      .lanes.flatMap((l) => l.bars)
      .filter((b) => b.tone === "model");
    expect(bars.filter((b) => b.image).map((b) => b.id)).toEqual(["v"]);
    expect(bars.length).toBeGreaterThan(1);
  });

  it("says so when the image could not be looked at", () => {
    const st = at(4, look([0, 3], { "error.message": "503" }, "ERROR"));
    expect(st.steps.filter((s) => s.start === T0)).toMatchObject([{ kind: "error", verb: "Could not look at the image" }]);
  });
});
