// Axis maths for the hand-drawn SVG charts and the waterfall's time scale.
// Pure, shared by both UIs.
import { fmtDurationMs } from "./lib";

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
