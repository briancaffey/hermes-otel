// Axis maths for the hand-drawn SVG charts and the waterfall's time scale.
// Pure, shared by both UIs.
import { fmtAbsTime, fmtClock, fmtDurationMs } from "./lib";
import type { Buckets } from "./metrics-lib";

/** Nice tick values for a 0..max axis. */
export function yTicks(max: number, n = 3): number[] {
  if (!(max > 0)) return [0];
  const raw = max / n;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || raw;
  const out: number[] = [];
  for (let v = 0; ; v += step) {
    out.push(Number(v.toFixed(10)));
    if (v >= max - 1e-9) break;
  }
  return out;
}

/** Tick marks for the waterfall's shared time scale. */
export function axisTicks(totalMs: number, n = 5): { pct: number; label: string }[] {
  if (!(totalMs > 0)) return [];
  const out: { pct: number; label: string }[] = [];
  for (let i = 0; i <= n; i++) out.push({ pct: (i / n) * 100, label: fmtDurationMs((totalMs * i) / n) });
  return out;
}

// ── line charts over metric buckets ────────────────────────────────────────

/** A chart draws at most this many series; the rest are named as "more". */
export const SERIES_LIMIT = 8;

/** `key` is the series' label in the answer; `label` is how it reads. */
export type ChartSeries = { key: string; label: string; points: (number | null)[] };

/** The series of a bucket answer, in the server's order, at most `limit`. An
 *  ungrouped query's one series ("_") is named for the instrument. */
export function chartSeries(b: Buckets, limit = SERIES_LIMIT): { series: ChartSeries[]; total: number } {
  const all = Object.keys(b.series);
  return { series: all.slice(0, limit).map((key) => ({ key, label: key === "_" ? b.name : key, points: b.series[key] })), total: all.length };
}

/** Three x-axis labels (first, middle, last bucket); a range of hourly or
 *  wider buckets shows the date too. */
export function bucketAxisLabels(b: Buckets): string[] {
  const n = b.buckets.length;
  if (!n) return [];
  const withDate = b.bucketS >= 3600;
  return [0, Math.floor(n / 2), n - 1].map((i) => (withDate ? fmtAbsTime(b.buckets[i]).slice(5, 16) : fmtClock(b.buckets[i])));
}

/** One label per bucket, for the hover readout. */
export function bucketTimes(b: Buckets): string[] {
  return b.buckets.map((t) => fmtAbsTime(t));
}

/** The y axis of a chart: nice ticks from 0 and the value the top edge stands
 *  for. Missing points are ignored, so an all-gap chart still has an axis. */
export function yScale(series: (number | null)[][]): { ticks: number[]; max: number } {
  let raw = 0;
  for (const s of series) for (const v of s) if (v != null && v > raw) raw = v;
  const ticks = yTicks(raw);
  return { ticks, max: Math.max(ticks[ticks.length - 1] || 0, raw) || 1 };
}

/** An axis or readout number when the chart has no formatter: 1.2k, 12k, 0.25, 7. */
export function fmtAxis(v: number): string {
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k`;
  return v.toFixed(v < 10 && v !== Math.round(v) ? 2 : 0);
}

/** An SVG path through a series. A null point lifts the pen: a missing bucket
 *  is a gap in the line, never a drop to zero. */
export function linePath(points: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = "";
  let pen = false;
  points.forEach((v, i) => {
    if (v == null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"} ${x(i).toFixed(2)} ${y(v).toFixed(2)} `;
    pen = true;
  });
  return d.trim();
}

/** Points with no neighbour on either side: no segment shows them, so a chart draws a dot. */
export function isolatedPoints(points: (number | null)[]): number[] {
  const out: number[] = [];
  points.forEach((v, i) => {
    if (v != null && points[i - 1] == null && points[i + 1] == null) out.push(i);
  });
  return out;
}

/** The bucket nearest a position across the plot (0 at the left edge, 1 at the right). */
export function nearestIndex(fraction: number, n: number): number {
  if (n <= 1) return 0;
  return Math.max(0, Math.min(n - 1, Math.round(fraction * (n - 1))));
}

/** Each value as a share of the largest (for bars), 0 when nothing is above 0. */
export function shares(values: number[]): number[] {
  const max = Math.max(0, ...values);
  return values.map((v) => (max > 0 && v > 0 ? v / max : 0));
}

/** Labels for a bar list that stay distinct when the column cuts them: a
 *  vendor prefix (`nvidia/…`, `minimaxai/…`) is dropped when the names after
 *  the last `/` are still unique, so two models of one vendor do not both read
 *  `nvidia/nemotron-3…`. Anything else is kept as is. */
export function distinctLabels(labels: string[]): string[] {
  const tails = labels.map((l) => (l.includes("/") ? l.slice(l.lastIndexOf("/") + 1) : l));
  if (tails.some((t) => !t) || new Set(tails).size !== new Set(labels).size) return labels;
  return tails;
}
