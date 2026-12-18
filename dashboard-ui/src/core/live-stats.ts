// The Live view's figures, from the rows /local/traces answers: KPI totals and
// the activity sparkline's buckets. Pure, shared by both UIs.
import type { Kind, TraceRow } from "./lib";

/** The activity sparkline: BUCKETS buckets of BUCKET_S seconds each. */
export const BUCKETS = 50;
export const BUCKET_S = 2;

export function deriveStats(rows: TraceRow[]) {
  let cost: number | null = null;
  let tokens: number | null = null;
  let errors = 0;
  let spans = 0;
  let spansKnown = true;
  const byKind: Partial<Record<Kind, number>> = {};
  for (const t of rows) {
    if (t.cost != null) cost = (cost || 0) + t.cost;
    if (t.tokens != null) tokens = (tokens || 0) + t.tokens;
    // A delegating turn's own figures exclude its children (#447): add them back.
    if (t.subagents?.cost != null) cost = (cost || 0) + t.subagents.cost;
    if (t.subagents?.tokens != null) tokens = (tokens || 0) + t.subagents.tokens;
    if (t.error) errors++;
    if (t.spanCount == null) spansKnown = false;
    else spans += t.spanCount;
    byKind[t.rootKind] = (byKind[t.rootKind] || 0) + 1;
  }
  return { cost, tokens, errors, turns: rows.length, spans: spansKnown ? spans : null, byKind };
}

/** Spans per 2 s over the last 100 s, from the rows' end times and span counts. */
export function activityBuckets(rows: TraceRow[], now = Date.now()): number[] {
  const buckets = new Array(BUCKETS).fill(0);
  for (const t of rows) {
    const endMs = (t.endNs || t.startNs) / 1e6;
    const idx = BUCKETS - 1 - Math.floor((now - endMs) / (BUCKET_S * 1000));
    if (idx >= 0 && idx < BUCKETS) buckets[idx] += t.spanCount || 1;
  }
  return buckets;
}
