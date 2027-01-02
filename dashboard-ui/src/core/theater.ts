// The theater's model: what is on stage at one moment of a turn.
//
// `stageAt(spans, now)` is a pure function of the spans and a clock. A live
// turn is drawn with the server's clock and a replay with any earlier moment,
// so both are one code path: at time t a span that had not ended yet is
// running, and nothing it only learned at its end (a result, a token count)
// is shown. That also makes every state of the theater a plain test.
import { approvalActivity, humanInputActivity, imageCall, saidBy, toolActivity, toolOf, type Activity, type Screen } from "./activity";
import { attrNum, clip, firstAttr, kindOf, liveModel, SPAN_TURN, type Kind, type LiveSpan } from "./lib";
import { COST_KEYS, TOTAL_TOKEN_KEYS } from "./semconv.generated";

/** A stored span, or one still running (`open`), which has no end yet. */
export type StageSpan = Omit<LiveSpan, "end_time_unix_nano" | "duration_ms" | "status" | "seq"> & {
  end_time_unix_nano?: number | null;
  duration_ms?: number | null;
  status?: string;
  seq?: number;
  open?: boolean;
  /** It was running and its process went silent: it ended, nobody knows how. */
  lost?: boolean;
};

/** What lights the stage. */
export type Tone = "model" | "tool" | "wait" | "agent" | "bad" | "done" | "idle";
export type StageState = "idle" | "thinking" | "tool" | "waiting" | "delegating" | "done" | "failed" | "stopped";

export type Step = {
  id: string;
  kind: "say" | "tool" | "ask" | "agent" | "answer" | "error";
  /** Unix ns. */
  start: number;
  end: number | null;
  tone: Tone;
  bad: boolean;
  /** The crew member who did it: null is the agent itself. */
  crew: string | null;
  /** That crew member's number, in the order they were sent out. */
  crewNo: number | null;
  /** The sentence: a verb and what it is done to. */
  verb: string;
  object: string | null;
  mono: boolean;
  outcome: string | null;
  /** Prose the model wrote (`say` and `answer`). */
  text: string | null;
  screen: Screen | null;
};

/** Markdown as one short run of plain words, for places too small to lay it out. */
export const unmarked = (text: string | null): string | null =>
  text === null
    ? null
    : text
        .replace(/^\s*```.*$/gm, "")
        .replace(/^\s*(#{1,6}|[-*+]|>)\s+/gm, "")
        .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "$2")
        .replace(/`([^`\n]+)`/g, "$1")
        .trim();

export type Bar = {
  id: string;
  start: number;
  end: number | null;
  tone: Tone;
  bad: boolean;
  label: string | null;
  level: number;
  /** a model call that carries an image */ image?: boolean;
};
export type Lane = { id: string; label: string; tone: Tone; bars: Bar[]; levels: number };
export type CrewMember = {
  id: string;
  no: number;
  goal: string;
  state: "running" | "done" | "failed";
  start: number;
  end: number | null;
  doing: string | null;
  steps: number;
  summary: string | null;
};
/** Milliseconds of the turn by what it was spent on; they add up to its length so far. */
export type Split = { model: number; tool: number; wait: number; agent: number; other: number };

export type Stage = {
  state: StageState;
  tone: Tone;
  /** The turn's span, null before the first one. */
  turnId: string | null;
  traceId: string | null;
  session: string | null;
  prompt: string | null;
  model: string | null;
  turnNumber: number | null;
  platform: string | null;
  /** Hermes ran it on its own (cron, the background review), nobody asked. */
  trigger: string | null;
  start: number;
  end: number | null;
  /** The sentence in the middle, and since when it is true. */
  headline: { verb: string; object: string | null; mono: boolean; since: number };
  /** The act on stage: what is running, else the last thing that was done. Null until the first one. */
  act: Step | null;
  /** The last thing the agent said about its work before it was done. */
  voice: string | null;
  /** Everything else running at this moment besides the headline. */
  also: string[];
  /** The step whose content is on screen: the one running, else the last that had any. */
  focus: Step | null;
  steps: Step[];
  lanes: Lane[];
  crew: CrewMember[];
  figures: { tokens: number | null; cost: number | null; calls: number; tools: number; errors: number; context: number | null };
  split: Split;
};

const NS_MS = 1e6;
/** Attributes a span has from its start; the rest is known only when it ends. */
const LEARNED_AT_END =
  /^(output\.|gen_ai\.output|gen_ai\.usage|gen_ai\.response|llm\.token_count|llm\.response|gen_ai\.tool\.call\.result|hermes\.tool\.(outcome|result)|hermes\.cost|hermes\.turn\.(final_status|exit_reason|tool|api_call|skills)|hermes\.session\.(completed|interrupted|failed)|hermes\.subagent\.(status|summary|usage|duration|api_call|cost)|hermes\.approval\.(choice|granted|timed_out|decision|decided_by|duration|wait)|hermes\.human_input\.(outcome|wait_s)|error\.)/;

/** The spans as they stood at `t`: not started yet is absent, not ended yet is running and knows no result. */
export function asOf(spans: StageSpan[], t: number): StageSpan[] {
  const out: StageSpan[] = [];
  for (const s of spans) {
    if (s.start_time_unix_nano > t) continue;
    const ended = !s.open && s.end_time_unix_nano != null && s.end_time_unix_nano <= t;
    if (ended || s.open) out.push(s);
    else {
      const attributes = Object.fromEntries(Object.entries(s.attributes).filter(([k]) => !LEARNED_AT_END.test(k)));
      out.push({ ...s, attributes, end_time_unix_nano: null, duration_ms: null, status: "UNSET", open: true });
    }
  }
  return out;
}

/** How many starts and ends lie before `t`: the stage changes only when this does. */
export function momentOf(spans: StageSpan[], t: number): number {
  let n = 0;
  for (const s of spans) {
    if (s.start_time_unix_nano <= t) n++;
    if (!s.open && s.end_time_unix_nano != null && s.end_time_unix_nano <= t) n++;
  }
  return n;
}

const isTurn = (s: StageSpan) => s.name === SPAN_TURN || kindOf(s.name, s.attributes) === "cron";
const str = (v: any): string | null => (typeof v === "string" && v.trim() ? v : null);

/** Lays bars that overlap on levels of their own; returns how many levels that took. */
function stack(bars: Bar[], now: number): number {
  const ends: number[] = [];
  for (const b of bars) {
    let level = ends.findIndex((e) => e <= b.start);
    if (level < 0) level = ends.length;
    ends[level] = b.end ?? Math.max(now, b.start + 1);
    b.level = level;
  }
  return Math.max(1, ends.length);
}

/** Time by activity: at each moment the turn is doing the most specific thing that runs. */
function splitOf(bars: { start: number; end: number | null; tone: Tone }[], start: number, end: number): Split {
  const rank: Tone[] = ["wait", "agent", "tool", "model"];
  const edges: { at: number; tone: Tone; d: 1 | -1 }[] = [];
  for (const b of bars) {
    const a = Math.max(start, b.start);
    const z = Math.min(end, b.end ?? end);
    if (z <= a) continue;
    edges.push({ at: a, tone: b.tone, d: 1 }, { at: z, tone: b.tone, d: -1 });
  }
  edges.sort((x, y) => x.at - y.at);
  const on: Partial<Record<Tone, number>> = {};
  const sum: Split = { model: 0, tool: 0, wait: 0, agent: 0, other: 0 };
  let at = start;
  const add = (until: number) => {
    const top = rank.find((r) => (on[r] || 0) > 0);
    sum[(top as keyof Split) ?? "other"] += (until - at) / NS_MS;
    at = until;
  };
  for (const e of edges) {
    add(e.at);
    on[e.tone] = (on[e.tone] || 0) + e.d;
  }
  add(Math.max(at, end));
  return sum;
}

const sentence = (a: Activity, running: boolean) => ({ verb: running ? a.doing : a.did, object: a.object, mono: a.mono, outcome: running ? null : a.outcome });

const EMPTY: Stage = {
  state: "idle",
  tone: "idle",
  turnId: null,
  traceId: null,
  session: null,
  prompt: null,
  model: null,
  turnNumber: null,
  platform: null,
  trigger: null,
  start: 0,
  end: null,
  headline: { verb: "Nothing is running", object: null, mono: false, since: 0 },
  act: null,
  voice: null,
  also: [],
  focus: null,
  steps: [],
  lanes: [],
  crew: [],
  figures: { tokens: null, cost: null, calls: 0, tools: 0, errors: 0, context: null },
  split: { model: 0, tool: 0, wait: 0, agent: 0, other: 0 },
};

export function stageAt(all: StageSpan[], now: number): Stage {
  const spans = asOf(all, now).sort((a, b) => a.start_time_unix_nano - b.start_time_unix_nano);
  if (!spans.length) return EMPTY;
  const byId = new Map(spans.map((s) => [s.span_id, s]));
  const kinds = new Map<string, Kind>(spans.map((s) => [s.span_id, kindOf(s.name, s.attributes)]));
  const kind = (s: StageSpan) => kinds.get(s.span_id) as Kind;

  /** The subagent a span belongs to, or null for the agent itself. */
  const crewCache = new Map<string, string | null>();
  const crewOf = (s: StageSpan): string | null => {
    const known = crewCache.get(s.span_id);
    if (known !== undefined) return known;
    crewCache.set(s.span_id, null); // a cycle ends here
    const parent = s.parent_span_id ? byId.get(s.parent_span_id) : undefined;
    // A subagent of a subagent is shown with the one that was first sent out.
    const above = parent ? crewOf(parent) : null;
    const crew = above ?? (kind(s) === "subagent" ? s.span_id : null);
    crewCache.set(s.span_id, crew);
    return crew;
  };

  // A session-wide trace holds many turns: the last one that started is on stage.
  const turns = spans.filter((s) => isTurn(s) && crewOf(s) === null);
  const turn = turns[turns.length - 1] ?? spans.find((s) => !s.parent_span_id || !byId.has(s.parent_span_id)) ?? spans[0];
  // Spans whose turn never arrived: the process went away in the middle of it.
  const lost = !!turn.lost || (!turns.length && !!turn.parent_span_id);
  const a = turn.attributes;
  const root = (turn.parent_span_id && byId.get(turn.parent_span_id)) || turn;
  const start = turn.start_time_unix_nano;
  const end = turn.open ? null : lost && !turn.lost ? Math.max(...spans.map((s) => s.end_time_unix_nano ?? 0)) : (turn.end_time_unix_nano ?? null);
  const mine = spans.filter((s) => s !== turn && s !== root && s.start_time_unix_nano >= start && !(isTurn(s) && crewOf(s) === null));

  const steps: Step[] = [];
  const model: Lane = { id: "model", label: "Model", tone: "model", bars: [], levels: 1 };
  const tools: Lane = { id: "tools", label: "Tools", tone: "tool", bars: [], levels: 1 };
  const you: Lane = { id: "you", label: "Person", tone: "wait", bars: [], levels: 1 };
  const crewLanes = new Map<string, Lane>();
  const crew = new Map<string, CrewMember>();
  const figures = { tokens: null as number | null, cost: null as number | null, calls: 0, tools: 0, errors: 0, context: null as number | null };
  const own: { start: number; end: number | null; tone: Tone }[] = [];
  let thinking: StageSpan | null = null;
  let retrying: StageSpan | null = null;

  for (const s of mine) {
    const k = kind(s);
    const member = crewOf(s);
    const from = s.start_time_unix_nano;
    const to = s.open ? null : (s.end_time_unix_nano ?? null);
    const running = to == null;
    const bad = s.status === "ERROR";
    const span = s as LiveSpan;
    const put = (lane: Lane, tone: Tone, label: string | null, isBad = bad, image = false) => {
      const home = member ? (crewLanes.get(member) ?? lane) : lane;
      home.bars.push({ id: s.span_id, start: from, end: to, tone, bad: isBad, label, level: 0, ...(image ? { image } : null) });
      if (!member) own.push({ start: from, end: to, tone });
    };
    const step = (kindOfStep: Step["kind"], tone: Tone, patch: Partial<Step>) =>
      steps.push({
        id: s.span_id,
        kind: kindOfStep,
        start: from,
        end: to,
        tone,
        bad,
        crew: member,
        crewNo: member ? (crew.get(member)?.no ?? null) : null,
        verb: "",
        object: null,
        mono: false,
        outcome: null,
        text: null,
        screen: null,
        ...patch,
      });

    if (k === "subagent" && member === s.span_id) {
      const goal = clip(str(s.attributes["hermes.subagent.goal"]) ?? str(s.attributes["input.value"]), 400) ?? "a task";
      const status = str(s.attributes["hermes.subagent.status"]);
      const failed = !running && (bad || !!s.lost || (!!status && !/complet|ok|success/i.test(status)));
      const no = crew.size + 1;
      crewLanes.set(s.span_id, { id: s.span_id, label: `${no}  ${goal}`, tone: "agent", bars: [], levels: 1 });
      crew.set(s.span_id, {
        id: s.span_id,
        no,
        goal,
        state: running ? "running" : failed ? "failed" : "done",
        start: from,
        end: to,
        doing: null,
        steps: 0,
        summary: unmarked(str(s.attributes["hermes.subagent.summary"]) ?? str(s.attributes["output.value"])),
      });
      own.push({ start: from, end: to, tone: "agent" });
      step("agent", failed ? "bad" : "agent", {
        bad: failed,
        verb: `Subagent ${no}:`,
        object: goal,
        outcome: running ? null : failed ? "did not finish" : "finished",
        text: running ? null : unmarked(str(s.attributes["hermes.subagent.summary"])),
      });
    } else if (k === "api" || (k === "llm" && !mine.some((c) => c.parent_span_id === s.span_id))) {
      const aux = s.attributes["hermes.query_source"] === "auxiliary" || s.attributes["hermes.call_role"] === "auxiliary";
      const image = imageCall(s.attributes);
      put(model, "model", image ? (image.helper ? "looks at an image" : "image") : null, bad, !!image);
      figures.calls++;
      const tokens = attrNum(s.attributes, ...TOTAL_TOKEN_KEYS);
      if (tokens != null) figures.tokens = (figures.tokens ?? 0) + tokens;
      const cost = attrNum(s.attributes, ...COST_KEYS);
      if (cost != null) figures.cost = (figures.cost ?? 0) + cost;
      // A tool that opens an image has a step of its own; this look comes before any tool.
      const look = !member && image?.helper && image.before;
      if (look && !bad)
        step("tool", "model", {
          verb: running ? "Looking at" : "Looked at",
          object: image.object,
          screen: saidBy(span).text ? { t: "prose", text: saidBy(span).text as string } : null,
        });
      if (bad) {
        figures.errors++;
        step("error", "bad", {
          verb: look ? "Could not look at the image" : "The model call failed",
          object: null,
          outcome: clip(str(firstAttr(s.attributes, ["error.message", "exception.message"])), 220),
          text: str(s.attributes["error.message"]),
        });
      }
      if (member || aux) continue;
      const context = attrNum(s.attributes, "gen_ai.usage.input_tokens", "llm.token_count.prompt");
      if (context != null) figures.context = context;
      retrying = bad ? s : null;
      if (running) thinking = s;
      else if (!bad) {
        const said = saidBy(span);
        if (said.text) {
          const last = said.calls.length === 0 && s.attributes["llm.response.finish_reason"] !== "tool_calls";
          step(last ? "answer" : "say", last ? "done" : "model", { verb: last ? "Answered" : "Said", text: said.text, start: to as number });
        }
      }
    } else if (k === "tool") {
      const act = toolActivity(span);
      const delegating = toolOf(span) === "delegate_task";
      const asking = toolOf(span) === "clarify";
      const isBad = act.bad;
      figures.tools++;
      if (isBad) figures.errors++;
      // The subagents have lanes of their own; the call that sent them out is not drawn twice.
      if (delegating && !member) own.push({ start: from, end: to, tone: "agent" });
      else put(tools, asking ? "wait" : "tool", act.object ?? act.did, isBad);
      step(asking ? "ask" : "tool", isBad ? "bad" : delegating ? "agent" : asking ? "wait" : "tool", {
        ...sentence(act, running),
        // Its process went away: how it ended is not known.
        ...(s.lost && !running ? { verb: `Was ${act.doing.toLowerCase()}`, outcome: null } : {}),
        bad: isBad,
        screen: act.screen,
      });
    } else if (k === "approval" || k === "human_input") {
      const act = k === "approval" ? approvalActivity(span) : humanInputActivity(span);
      const parent = s.parent_span_id ? byId.get(s.parent_span_id) : undefined;
      put(you, "wait", act.object, act.bad);
      // `clarify` is a tool span and a wait inside it: one step, told by the tool.
      if (k === "human_input" && ((parent && kind(parent) === "tool" && toolOf(parent as LiveSpan) === "clarify") || /clarify/.test(s.name))) continue;
      step("ask", act.bad ? "bad" : "wait", { ...sentence(act, running), bad: act.bad, screen: act.screen });
    }
  }

  // ── the crew: each subagent's latest step, in its own lane ──────────────
  for (const s of steps) {
    const c = s.crew && s.kind !== "agent" ? crew.get(s.crew) : undefined;
    if (!c) continue;
    c.steps++;
    c.doing = [s.verb, s.object].filter(Boolean).join(" ");
  }
  const lanes = [model, ...(tools.bars.length ? [tools] : []), ...(you.bars.length ? [you] : []), ...crewLanes.values()];
  for (const l of lanes) l.levels = stack(l.bars, now);

  // ── the turn's own ending ───────────────────────────────────────────────
  steps.sort((x, y) => x.start - y.start || (x.kind === "say" ? -1 : 1));
  const exit = str(a["hermes.turn.exit_reason"]);
  const interrupted = end != null && (a["hermes.session.interrupted"] === true || /interrupt/.test(String(a["hermes.turn.final_status"] ?? "")));
  const failed =
    end != null &&
    !interrupted &&
    (turn.status === "ERROR" || a["hermes.session.failed"] === true || /fail|error|timed_out|incomplete/.test(String(a["hermes.turn.final_status"] ?? "")));
  const output = str(a["output.value"]);
  if (end != null && output && !steps.some((s) => s.kind === "answer")) {
    steps.push({
      id: turn.span_id,
      kind: "answer",
      start: end,
      end,
      tone: "done",
      bad: false,
      crew: null,
      crewNo: null,
      verb: "Answered",
      object: null,
      mono: false,
      outcome: null,
      text: saidBy(turn as LiveSpan).text ?? output,
      screen: null,
    });
  }

  // ── what is happening at this moment ────────────────────────────────────
  const running = steps.filter((s) => s.end == null);
  const waiting = running.filter((s) => s.kind === "ask").pop();
  // The command a person is asked about has not run yet, though its span is open.
  const held = waiting && running.find((s) => s.kind === "tool" && s.mono && s.object === waiting.object && s.crew === waiting.crew);
  if (held) Object.assign(held, { verb: "Wants to run", tone: "wait" });
  const agents = running.filter((s) => s.kind === "agent");
  const tool = running.filter((s) => s.kind === "tool" && s.crew === null && s.tone !== "agent").pop();
  const delegation = running.find((s) => s.kind === "tool" && s.crew === null && s.tone === "agent");
  const answer = steps.filter((s) => s.kind === "answer" && s.crew === null).pop() ?? null;

  let state: StageState;
  let tone: Tone;
  let headline: Stage["headline"];
  const say = (verb: string, object: string | null, since: number, mono = false) => ({ verb, object, mono, since });
  if (end != null) {
    state = interrupted || lost ? "stopped" : failed ? "failed" : "done";
    tone = interrupted || lost ? "wait" : failed ? "bad" : "done";
    headline = lost
      ? say("Stopped reporting", null, end)
      : interrupted
        ? say("Stopped", null, end)
        : failed
          ? say("Did not finish", null, end)
          : say("Finished", null, end);
  } else if (waiting) {
    state = "waiting";
    tone = "wait";
    headline =
      waiting.crew === null || waiting.verb ? say(waiting.verb, waiting.object, waiting.start, waiting.mono) : say("Waiting for a person", null, waiting.start);
  } else if (delegation || agents.length) {
    state = "delegating";
    tone = "agent";
    const n = agents.length;
    // Called but not yet at work: say what was asked for, the count is not known to be one.
    if (!n && delegation) headline = say(delegation.verb, delegation.object, delegation.start);
    else headline = say(n > 1 ? `${n} subagents are working` : "A subagent is working", n === 1 ? agents[0].object : null, (delegation ?? agents[0]).start);
  } else if (tool) {
    state = "tool";
    tone = "tool";
    headline = say(tool.verb, tool.object, tool.start, tool.mono);
  } else {
    state = "thinking";
    tone = "model";
    const since = (thinking as StageSpan | null)?.start_time_unix_nano ?? Math.max(start, ...own.map((b) => b.end ?? 0));
    // Between a failed request and the next one nothing runs; Hermes waits before it asks again.
    headline = say(retrying && !thinking?.open ? "Waiting to try again" : "Thinking", null, since);
  }
  const main = waiting ?? tool ?? null;
  const acts = steps.filter((s) => s.crew === null && (s.kind === "tool" || s.kind === "ask" || s.kind === "error"));
  // The last to end, not to start: a command ends after the approval it waited for.
  const lately = acts.reduce<Step | null>((a, b) => (a && (a.end ?? Infinity) > (b.end ?? Infinity) ? a : b), null);
  const act = main ?? delegation ?? lately;
  const voice = steps.filter((s) => s.kind === "say" && s.crew === null).pop()?.text ?? null;
  const also = running
    .filter((s) => s !== main && s !== held && s.kind === "tool" && s.tone !== "agent" && s.crew === null)
    .map((s) => [s.verb, s.object].filter(Boolean).join(" "));

  // The screen holds the last thing worth reading: a tool may take five
  // milliseconds and the thinking about it five seconds.
  const readable = (s: Step) => s.crew === null && (s.screen != null || s.kind === "error");
  const failure = failed ? (steps.filter((s) => s.kind === "error").pop() ?? null) : null;
  const focus =
    end != null
      ? (failure ?? answer ?? steps.filter(readable).pop() ?? null)
      : (waiting ?? (delegation && agents.length ? delegation : null) ?? (tool?.screen ? tool : null) ?? steps.filter(readable).pop() ?? null);

  return {
    state,
    tone,
    turnId: turn.span_id,
    traceId: turn.trace_id,
    session: str(firstAttr(a, ["hermes.session_id", "session.id"])) ?? str(firstAttr(root.attributes, ["hermes.session_id", "session.id"])),
    prompt: str(a["input.value"]) ?? str(root.attributes["input.value"]),
    model: liveModel(turn as LiveSpan) ?? (spans.map((s) => liveModel(s as LiveSpan)).find(Boolean) || null),
    turnNumber: attrNum(a, "hermes.turn.number"),
    platform: str(a["hermes.platform"]) ?? str(root.attributes["hermes.platform"]),
    trigger: str(a["hermes.turn.trigger"]),
    start,
    end,
    headline:
      failed && exit && exit !== "unknown" && !failure && headline.object == null ? { ...headline, object: clip(exit.replace(/_/g, " "), 120) } : headline,
    act,
    voice,
    also,
    focus,
    steps,
    lanes,
    crew: [...crew.values()],
    figures,
    split: splitOf(own, start, end ?? Math.max(now, start)),
  };
}

// ── which turn to watch ──────────────────────────────────────────────────

/** One turn that is running now, as the strip of running turns shows it. */
export type Channel = {
  traceId: string;
  session: string | null;
  prompt: string | null;
  start: number;
  doing: string;
  tone: Tone;
  model: string | null;
  agent: string | null;
};

/** The running turns, newest first, from the store's running spans (`/local/now`). */
export function channelsOf(open: StageSpan[], now: number): Channel[] {
  const byTrace = new Map<string, StageSpan[]>();
  for (const s of open) byTrace.set(s.trace_id, [...(byTrace.get(s.trace_id) ?? []), s]);
  const out: Channel[] = [];
  for (const [traceId, spans] of byTrace) {
    // A lone MCP request, an open session between two turns and a review Hermes
    // runs on its own have no turn: nothing to watch.
    if (!spans.some(isTurn)) continue;
    const st = stageAt(spans, now);
    out.push({
      traceId,
      session: st.session,
      prompt: st.prompt,
      start: st.start,
      doing: [st.headline.verb, st.headline.object].filter(Boolean).join(" "),
      tone: st.tone,
      model: st.model,
      agent: str(spans.map((s) => s.attributes["hermes.profile"]).find(Boolean)),
    });
  }
  return out.sort((a, b) => b.start - a.start);
}

/**
 * The turn to show next. A turn someone chose stays until they choose another
 * or its session starts a new one. Otherwise the theater follows: it stays
 * with what it shows while that runs, gives its ending `holdNs` on stage (less
 * when the same chat goes on), and then goes to the newest turn that is
 * running. `seen` has the turns that ran lately: one that began and ended
 * while another was on stage is shown after it instead of never.
 */
export function nextWatch(
  current: { traceId: string; session: string | null; endedAt: number | null } | null,
  channels: Channel[],
  now: number,
  pinned: boolean,
  seen: Pick<Channel, "traceId" | "session" | "start">[] = [],
  holdNs = 6e9
): string | null {
  if (!current) return channels[0]?.traceId ?? null;
  if (channels.some((c) => c.traceId === current.traceId)) return current.traceId;
  const ended = current.endedAt ?? 0;
  // Only ever forward in time: two turns under a second would otherwise each come after the other.
  const began = seen.find((c) => c.traceId === current.traceId)?.start ?? ended;
  const after = seen.filter((c) => c.traceId !== current.traceId && c.start > began && c.start > ended - 1e9).sort((a, b) => b.start - a.start);
  const same = (c: Pick<Channel, "session">) => c.session != null && c.session === current.session;
  const next = pinned ? (channels.find((c) => same(c) && c.start > ended - 1e9) ?? after.find(same)) : (channels[0] ?? after[0]);
  if (!next) return current.traceId;
  if (pinned) return next.traceId;
  return current.endedAt != null && now - current.endedAt < (same(next) ? holdNs / 3 : holdNs) ? current.traceId : next.traceId;
}

// ── time on screen ───────────────────────────────────────────────────────

/** A running clock: `7.3s`, `42s`, `3:07`, `1:02:09`. Tenths only while they say something. */
export function clock(ns: number): string {
  const t = Math.max(0, ns / 1e9);
  if (t < 10) return `${(Math.floor(t * 10) / 10).toFixed(1)}s`;
  if (t < 60) return `${Math.floor(t)}s`;
  const p = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return t < 3600 ? `${Math.floor(t / 60)}:${p(t % 60)}` : `${Math.floor(t / 3600)}:${p((t / 60) % 60)}:${p(t % 60)}`;
}

/** A point in the turn, for a step's time: `0:07`. */
export function stamp(ns: number): string {
  const t = Math.max(0, Math.floor(ns / 1e9));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** The moments a replay can jump between: each step's start, and the turn's end. */
export function beats(stage: Stage): number[] {
  const at = stage.steps.map((s) => s.start);
  if (stage.end != null) at.push(stage.end);
  return [...new Set([stage.start, ...at])].sort((a, b) => a - b);
}
