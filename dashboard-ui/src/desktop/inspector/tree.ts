// The waterfall's arithmetic: which rows show (folded subtrees, the filter)
// and where each span's bar sits on the trace's shared time scale.
import { statusCode, type TreeSpan } from "../../core/lib";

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

/** A span's bar as percentages of the scale; an open span runs to the scale's end. */
export function barOf(s: TreeSpan, scale: Scale): { left: number; width: number; open: boolean } {
  const open = isOpenSpan(s);
  const left = Math.max(0, Math.min(100, ((s.startNs - scale.t0) / scale.totalNs) * 100));
  const width = open ? 100 - left : Math.min(100 - left, Math.max(0.4, ((s.endNs - s.startNs) / scale.totalNs) * 100));
  return { left, width, open };
}
