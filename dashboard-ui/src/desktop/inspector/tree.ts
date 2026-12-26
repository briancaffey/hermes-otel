// The waterfall's arithmetic: which rows show (folded subtrees, the filter)
// and where each span's bar sits on the trace's shared time scale.
import { kindOf, statusCode, type TreeSpan } from "../../core/lib";

export type WfRow = { span: TreeSpan; depth: number; hasKids: boolean; match: boolean };
export type WfFilter = { text: string; errorsOnly: boolean };

export const isErrorSpan = (s: TreeSpan) => statusCode(s.status) === "error";

/** A span whose end was not recorded (still running when the source answered). */
export const isOpenSpan = (s: TreeSpan) => !s.endNs || s.endNs < s.startNs;

const filtering = (f: WfFilter) => !!f.text.trim() || f.errorsOnly;

/**
 * The rows to draw, in tree order. Without a filter, a folded span hides its
 * subtree. With one, the matching spans show with their ancestors (for
 * context, marked `match: false`) and folding is set aside.
 */
export function visibleRows(flat: { span: TreeSpan; depth: number }[], folded: ReadonlySet<string>, filter: WfFilter): WfRow[] {
  const row = (n: { span: TreeSpan; depth: number }, match: boolean): WfRow => ({ ...n, hasKids: n.span.children.length > 0, match });
  if (!filtering(filter)) {
    const out: WfRow[] = [];
    let hideBelow = Infinity;
    for (const n of flat) {
      if (n.depth > hideBelow) continue;
      hideBelow = folded.has(n.span.spanId) ? n.depth : Infinity;
      out.push(row(n, true));
    }
    return out;
  }
  const text = filter.text.trim().toLowerCase();
  const matches = (s: TreeSpan) => (!text || s.name.toLowerCase().includes(text)) && (!filter.errorsOnly || isErrorSpan(s));
  const keep = new Map<string, boolean>();
  const stack: { span: TreeSpan; depth: number }[] = [];
  for (const n of flat) {
    while (stack.length && stack[stack.length - 1].depth >= n.depth) stack.pop();
    stack.push(n);
    if (matches(n.span)) {
      for (const a of stack) if (!keep.get(a.span.spanId)) keep.set(a.span.spanId, a === n);
      keep.set(n.span.spanId, true);
    }
  }
  return flat.filter((n) => keep.has(n.span.spanId)).map((n) => row(n, !!keep.get(n.span.spanId)));
}

export type Scale = { t0: number; totalNs: number };

/** The trace's time scale: first start to last end, or to now while the trace is still running. */
export function timeScale(all: TreeSpan[], running: boolean, nowNs: number): Scale {
  if (!all.length) return { t0: 0, totalNs: 1 };
  const t0 = Math.min(...all.map((s) => s.startNs));
  let end = Math.max(...all.map((s) => s.endNs || s.startNs));
  if (running || all.some(isOpenSpan)) end = Math.max(end, nowNs);
  return { t0, totalNs: end - t0 || 1 };
}

/**
 * Work that went on after the turn ended: a sub-agent dispatched in the
 * background outlives the root span, so the trace runs longer than the turn.
 * `atPct` is where the turn ended on the scale; null when nothing ran on
 * (or the trace has no single finished root to measure from).
 */
export type Overrun = { atPct: number; turnMs: number; afterMs: number; spans: number; subagent: boolean };

export function overrun(roots: TreeSpan[], all: TreeSpan[], scale: Scale): Overrun | null {
  const root = roots.length === 1 ? roots[0] : null;
  if (!root || isOpenSpan(root)) return null;
  const late = all.filter((s) => s !== root && (s.endNs || s.startNs) > root.endNs);
  const lastNs = Math.max(root.endNs, ...late.map((s) => s.endNs || s.startNs));
  const afterMs = (lastNs - root.endNs) / 1e6;
  // Under 50 ms is clock skew between threads, not work.
  if (afterMs < 50) return null;
  return {
    atPct: Math.max(0, Math.min(100, ((root.endNs - scale.t0) / scale.totalNs) * 100)),
    turnMs: (root.endNs - root.startNs) / 1e6,
    afterMs,
    spans: late.length,
    subagent: late.some((s) => kindOf(s.name, s._attrs) === "subagent"),
  };
}

/** A span's bar as percentages of the scale; an open span runs to the scale's end. */
export function barOf(s: TreeSpan, scale: Scale): { left: number; width: number; open: boolean } {
  const open = isOpenSpan(s);
  const left = Math.max(0, Math.min(100, ((s.startNs - scale.t0) / scale.totalNs) * 100));
  const width = open ? 100 - left : Math.min(100 - left, Math.max(0.4, ((s.endNs - s.startNs) / scale.totalNs) * 100));
  return { left, width, open };
}

/**
 * How a model call's time divides, as shares of its bar (they sum to 100).
 *
 * `wait` is measured: the time to the first streamed chunk. `think` and `out`
 * are an estimate: the rest of the call split by reasoning tokens against the
 * other output tokens, as if tokens arrived at an even rate. Null when the
 * call reports no reasoning tokens (or has not ended), so its bar stays whole.
 */
export type LlmPhases = { wait: number; think: number; out: number; waitMs: number | null; reasoningTokens: number; answerTokens: number };

const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function llmPhases(s: TreeSpan): LlmPhases | null {
  const a = s._attrs || {};
  const output = num(a["gen_ai.usage.output_tokens"]) ?? num(a["llm.token_count.completion"]);
  const reasoning = num(a["gen_ai.usage.reasoning.output_tokens"]) ?? num(a["llm.token_count.completion_details.reasoning"]);
  if (!output || !reasoning || reasoning <= 0 || !(s.durationMs > 0) || isOpenSpan(s)) return null;
  const ttfcS = num(a["gen_ai.response.time_to_first_chunk"]);
  const waitMs = num(a["hermes.api.ttfc_ms"]) ?? (ttfcS == null ? null : ttfcS * 1000);
  const wait = waitMs == null ? 0 : Math.max(0, Math.min(1, waitMs / s.durationMs));
  const think = (1 - wait) * Math.min(1, reasoning / output);
  return {
    wait: wait * 100,
    think: think * 100,
    out: (1 - wait - think) * 100,
    waitMs,
    reasoningTokens: reasoning,
    answerTokens: Math.max(0, output - reasoning),
  };
}

/** Time spent in each state over the model calls whose bars are divided, in ms. */
export type PhaseTotals = { waitMs: number; thinkMs: number; outMs: number; calls: number };

export function phaseTotals(all: TreeSpan[]): PhaseTotals | null {
  const t: PhaseTotals = { waitMs: 0, thinkMs: 0, outMs: 0, calls: 0 };
  for (const s of all) {
    // A turn's root carries the totals of its calls: only the calls themselves count.
    if (kindOf(s.name, s._attrs) !== "api") continue;
    const p = llmPhases(s);
    if (!p) continue;
    t.waitMs += (s.durationMs * p.wait) / 100;
    t.thinkMs += (s.durationMs * p.think) / 100;
    t.outMs += (s.durationMs * p.out) / 100;
    t.calls += 1;
  }
  return t.calls ? t : null;
}

/**
 * The size of the context over a turn. Each model call first sets the context
 * to its input (the prompt it was sent), then adds its output. Between calls
 * the size holds.
 *
 * One line per agent, the turn's own first, because a sub-agent has a context
 * of its own. A helper call (a title, an image description, the summary a
 * compaction writes) is on no line: it is sent a prompt of its own, not the
 * agent's context.
 *
 * Where the context was rebuilt smaller, the step is kept as a `ContextDrop`
 * so it can be marked.
 */
export type ContextCall = { spanId: string; name: string; startNs: number; firstNs: number; endNs: number; input: number; output: number; session: string };
/**
 * The context rebuilt between two calls. `compaction` when the trace shows
 * one (its summary call, or the session id it retired); `shrank` when the
 * next call was simply sent less than the one before it and nothing says why.
 * `at` is the index of the call that follows (the number of calls when none
 * does); `before` and `after` are null where no call measured them.
 * `summarySpan` is the last summary call, when there was one.
 */
export type ContextDrop = {
  at: number;
  atNs: number;
  before: number | null;
  after: number | null;
  reason: "compaction" | "shrank";
  summaries: number;
  summarySpan: string | null;
};
export type ContextLine = { agent: string; main: boolean; calls: ContextCall[]; drops: ContextDrop[] };
type Summary = { endNs: number; spanId: string };

const isAuxiliary = (a: Record<string, any>) =>
  a["hermes.query_source"] === "auxiliary" || a["hermes.auxiliary.task"] != null || String(a["hermes.call_role"] ?? "").startsWith("auxiliary");

function dropsOf(calls: ContextCall[], summaries: Summary[]): ContextDrop[] {
  const out: ContextDrop[] = [];
  let si = 0;
  for (let i = 0; i <= calls.length; i++) {
    const prev = calls[i - 1];
    const next = calls[i];
    // The summaries that finished before the next call was sent.
    let last: Summary | null = null;
    let count = 0;
    for (; si < summaries.length && (!next || summaries[si].endNs <= next.startNs); si++, count++) last = summaries[si];
    const before = prev ? prev.input + prev.output : null;
    const after = next ? next.input : null;
    const drop = { at: i, before, after, summaries: count, summarySpan: last ? last.spanId : null };
    if (last) out.push({ ...drop, atNs: prev ? Math.max(last.endNs, prev.endNs) : last.endNs, reason: "compaction" });
    else if (prev && next && prev.session && next.session && prev.session !== next.session) out.push({ ...drop, atNs: next.startNs, reason: "compaction" });
    // Less than the last call was *sent*: its output alone leaving (reasoning is not sent back) is not a rebuild.
    else if (prev && next && next.input < prev.input) out.push({ ...drop, atNs: next.startNs, reason: "shrank" });
  }
  return out;
}

export function contextLines(all: TreeSpan[]): ContextLine[] {
  const byId = new Map(all.map((s) => [s.spanId, s]));
  const up = (s: TreeSpan) => (s.parentSpanId ? byId.get(s.parentSpanId) : undefined);
  const agentKind = (s: TreeSpan) => kindOf(s.name, s._attrs) === "agent";
  // The sub-agent a span runs under, or "" for the turn's own agent: the
  // nearest sub-agent span above it, or the nearest turn that is itself
  // inside another turn (a delegated task runs a whole turn of its own).
  const agentOf = (s: TreeSpan): string => {
    for (let p = up(s), i = 0; p && i < 64; p = up(p), i++) {
      if (kindOf(p.name, p._attrs) === "subagent") return p.spanId;
      if (!agentKind(p)) continue;
      for (let q = up(p), j = 0; q && j < 64; q = up(q), j++) if (agentKind(q)) return p.spanId;
    }
    return "";
  };
  const lines = new Map<string, ContextLine>();
  const summaries = new Map<string, Summary[]>();
  for (const s of [...all].sort((a, b) => a.startNs - b.startNs)) {
    if (kindOf(s.name, s._attrs) !== "api") continue;
    const a = s._attrs || {};
    const open = isOpenSpan(s);
    if (isAuxiliary(a)) {
      // A summary that was written is a compaction of its agent's context.
      if (a["hermes.auxiliary.task"] === "compression" && !open && !isErrorSpan(s)) {
        const agent = agentOf(s);
        summaries.set(agent, [...(summaries.get(agent) ?? []), { endNs: s.endNs, spanId: s.spanId }]);
      }
      continue;
    }
    const input = num(a["gen_ai.usage.input_tokens"]) ?? num(a["llm.token_count.prompt"]);
    if (input == null || input <= 0) continue;
    const endNs = open ? s.startNs : s.endNs;
    const ttfcS = num(a["gen_ai.response.time_to_first_chunk"]);
    const waitMs = num(a["hermes.api.ttfc_ms"]) ?? (ttfcS == null ? null : ttfcS * 1000);
    // Without a measured first chunk the output is spread over the whole call.
    const firstNs = Math.min(endNs, s.startNs + Math.max(0, waitMs ?? 0) * 1e6);
    const output = open ? 0 : (num(a["gen_ai.usage.output_tokens"]) ?? num(a["llm.token_count.completion"]) ?? 0);
    const agent = agentOf(s);
    if (!lines.has(agent)) lines.set(agent, { agent, main: agent === "", calls: [], drops: [] });
    const session = String(a["session.id"] ?? a["gen_ai.conversation.id"] ?? "");
    lines.get(agent)!.calls.push({ spanId: s.spanId, name: s.name, startNs: s.startNs, firstNs, endNs, input, output: Math.max(0, output), session });
  }
  for (const l of lines.values())
    l.drops = dropsOf(
      l.calls,
      (summaries.get(l.agent) ?? []).sort((a, b) => a.endNs - b.endNs)
    );
  return [...lines.values()].sort((a, b) => Number(b.main) - Number(a.main));
}

/**
 * The line over the waterfall's rows. Rows run down in time and each model
 * call has a row, so the line runs down too: it is `[tokens, y]` corners, `y`
 * in rows from the top of the first. Across a call's row it steps to the
 * call's input and slopes to its input plus output; between calls it drops
 * straight down. Tokens are the horizontal: growth goes right, a rebuild goes
 * back left on the row where it happened (the summary's row when it has one,
 * else the row of the call that was sent less). `y` never decreases.
 *
 * `rowOf` gives a span's row, or null while it is folded away or filtered
 * out; a call with no row of its own is drawn where the line already is.
 */
export type ContextStep = { drop: ContextDrop; y: number; from: number; to: number };
export type ContextPath = { pts: [number, number][]; steps: ContextStep[] };

export function contextPath(line: ContextLine, rowOf: (spanId: string) => number | null, rows: number): ContextPath {
  const pts: [number, number][] = [];
  const steps: ContextStep[] = [];
  if (!line.calls.length) return { pts, steps };
  let size = line.calls[0].input;
  let y = 0;
  const to = (tokens: number, at: number) => {
    y = Math.max(y, at);
    pts.push([tokens, y]);
  };
  const summaryY = (d: ContextDrop | undefined) => {
    const r = d && d.summarySpan ? rowOf(d.summarySpan) : null;
    return r == null ? null : r + 0.5;
  };
  line.calls.forEach((c, i) => {
    const r = rowOf(c.spanId);
    const top = r == null ? y : r + 0.25;
    const drop = line.drops.find((d) => d.at === i);
    // The turn's own line comes down from the top; a sub-agent's starts at its first call.
    if (i === 0) to(size, line.main ? 0 : top);
    const sy = summaryY(drop);
    let marked = false;
    if (drop && sy != null && sy >= y && sy <= top) {
      to(size, sy);
      if (i > 0) to(c.input, sy);
      steps.push({ drop, y: sy, from: size, to: c.input });
      size = c.input;
      marked = true;
    }
    to(size, top);
    if (c.input !== size) to(c.input, top);
    if (drop && !marked && i > 0) steps.push({ drop, y, from: size, to: c.input });
    to(c.input + c.output, r == null ? y : r + 0.75);
    size = c.input + c.output;
  });
  // A summary written after the last call: what it left is not measured, so it is marked and no more.
  const last = line.drops.find((d) => d.at === line.calls.length);
  const ly = summaryY(last);
  if (last && ly != null && ly >= y) {
    to(size, ly);
    steps.push({ drop: last, y: ly, from: size, to: size });
  }
  if (line.main) to(size, rows);
  return { pts, steps };
}

/**
 * The token axis: the smallest and largest size any line has, widened to round
 * numbers so that `marks` equal parts of it read cleanly.
 */
export function contextRange(lines: ContextLine[], marks = 5): { low: number; high: number } | null {
  const sizes = lines.flatMap((l) => l.calls.flatMap((c) => [c.input, c.input + c.output]));
  if (!sizes.length) return null;
  const max = Math.max(...sizes);
  const min = Math.min(...sizes);
  if (min === max) return { low: 0, high: max };
  for (let mag = 10 ** Math.floor(Math.log10((max - min) / marks)); ; mag *= 10) {
    for (const m of [1, 2, 2.5, 5]) {
      const step = m * mag;
      const low = Math.floor(min / step) * step;
      if (low + step * marks >= max) return { low, high: low + step * marks };
    }
  }
}
