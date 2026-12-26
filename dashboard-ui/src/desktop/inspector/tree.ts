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
 * The size of the context over a turn, as a staircase. Each model call first
 * sets the context to its input (the prompt, read in while the call waits for
 * its first chunk), then adds its output as it is generated, at an even rate
 * from the first chunk to the end of the call. Between calls the size holds.
 * One line per agent, the turn's own first, because a sub-agent has a context
 * of its own.
 */
export type ContextCall = { spanId: string; name: string; startNs: number; firstNs: number; endNs: number; input: number; output: number };
export type ContextLine = { agent: string; main: boolean; calls: ContextCall[] };

export function contextLines(all: TreeSpan[]): ContextLine[] {
  const byId = new Map(all.map((s) => [s.spanId, s]));
  // The nearest sub-agent a span runs under, or "" for the turn's own agent.
  const agentOf = (s: TreeSpan): string => {
    for (let p = s.parentSpanId ? byId.get(s.parentSpanId) : undefined, i = 0; p && i < 64; p = p.parentSpanId ? byId.get(p.parentSpanId) : undefined, i++) {
      if (kindOf(p.name, p._attrs) === "subagent") return p.spanId;
    }
    return "";
  };
  const lines = new Map<string, ContextLine>();
  for (const s of [...all].sort((a, b) => a.startNs - b.startNs)) {
    if (kindOf(s.name, s._attrs) !== "api") continue;
    const a = s._attrs || {};
    const input = num(a["gen_ai.usage.input_tokens"]) ?? num(a["llm.token_count.prompt"]);
    if (input == null || input <= 0) continue;
    const open = isOpenSpan(s);
    const endNs = open ? s.startNs : s.endNs;
    const ttfcS = num(a["gen_ai.response.time_to_first_chunk"]);
    const waitMs = num(a["hermes.api.ttfc_ms"]) ?? (ttfcS == null ? null : ttfcS * 1000);
    // Without a measured first chunk the output is spread over the whole call.
    const firstNs = Math.min(endNs, s.startNs + Math.max(0, waitMs ?? 0) * 1e6);
    const output = open ? 0 : (num(a["gen_ai.usage.output_tokens"]) ?? num(a["llm.token_count.completion"]) ?? 0);
    const agent = agentOf(s);
    if (!lines.has(agent)) lines.set(agent, { agent, main: agent === "", calls: [] });
    lines.get(agent)!.calls.push({ spanId: s.spanId, name: s.name, startNs: s.startNs, firstNs, endNs, input, output: Math.max(0, output) });
  }
  return [...lines.values()].sort((a, b) => Number(b.main) - Number(a.main));
}

/**
 * The line as [time, tokens] corners, from `fromNs` to its last size at `toNs`.
 * It starts at the size the first call was sent: the context was already that
 * large when the turn began (the conversation so far), not empty.
 */
export function contextCorners(line: ContextLine, fromNs: number, toNs: number): [number, number][] {
  let size = line.calls[0]?.input ?? 0;
  const out: [number, number][] = [[fromNs, size]];
  for (const c of line.calls) {
    out.push([c.startNs, size], [c.startNs, c.input], [c.firstNs, c.input], [c.endNs, c.input + c.output]);
    size = c.input + c.output;
  }
  out.push([Math.max(toNs, out[out.length - 1][0]), size]);
  return out;
}

/** The context's size at one moment, read off the line. */
export function contextAt(line: ContextLine, ns: number): number {
  let size = line.calls[0]?.input ?? 0;
  for (const c of line.calls) {
    if (ns < c.startNs) break;
    if (ns <= c.firstNs || c.endNs <= c.firstNs) size = ns >= c.endNs ? c.input + c.output : c.input;
    else size = c.input + c.output * Math.min(1, (ns - c.firstNs) / (c.endNs - c.firstNs));
  }
  return size;
}

/** The smallest and largest size any line has: the top and the bottom of the drawing. */
export function contextRange(lines: ContextLine[]): { low: number; high: number } | null {
  const sizes = lines.flatMap((l) => l.calls.flatMap((c) => [c.input, c.input + c.output]));
  if (!sizes.length) return null;
  const high = Math.max(...sizes);
  const low = Math.min(...sizes);
  // One size only (a single call that wrote nothing): draw it from zero.
  return { low: low === high ? 0 : low, high };
}
