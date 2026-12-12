// The chat pane's per-turn chart: one bar per turn of the conversation, oldest
// on the left, by duration or by tokens. A failed turn is drawn in the bad
// colour and a running one in the accent; pointing at a bar (or focusing it)
// names its turn underneath, and clicking it opens the turn's trace.
import * as React from "react";
import { SegmentedControl, cn } from "@hermes/plugin-sdk";

import { fmtClock, fmtDurationMs, fmtTokens, type TraceRow } from "../../../core/lib";
import { deriveStats } from "../../../core/live-stats";

import { turnState } from "../../rows";

export type ChartMetric = "duration" | "tokens";
const METRICS = [
  { id: "duration", label: "Duration" },
  { id: "tokens", label: "Tokens" },
];

/** At most this many bars: the newest turns, so a long conversation still fits a 340px column. */
const MAX_BARS = 60;

function valueOf(row: TraceRow, metric: ChartMetric): number | null {
  // deriveStats adds a delegating turn's subagent tokens to its own (#447).
  return metric === "duration" ? row.durationMs : deriveStats([row]).tokens;
}

function fmtValue(value: number | null, metric: ChartMetric): string {
  if (value == null) return metric === "tokens" ? "tokens not recorded" : "—";
  return metric === "duration" ? fmtDurationMs(value) : `${fmtTokens(value)} tok`;
}

/** "turn 4 · agent · 14:02:11 · 3.20s": what a bar stands for, in words. */
function describe(row: TraceRow, metric: ChartMetric): string {
  const turn = row.raw?.turn;
  const state = turnState(row);
  return [
    turn != null ? `turn ${turn}` : null,
    row.rootName,
    fmtClock(row.startNs),
    fmtValue(valueOf(row, metric), metric),
    state === "error" ? "failed" : state === "running" ? "in progress" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function TurnChart({ rows, onOpen }: { rows: TraceRow[]; onOpen: (row: TraceRow) => void }) {
  const [metric, setMetric] = React.useState<ChartMetric>("duration");
  const [pointed, setPointed] = React.useState<string | null>(null);
  const shown = rows
    .slice()
    .sort((a, b) => a.startNs - b.startNs)
    .slice(-MAX_BARS);
  const values = shown.map((r) => valueOf(r, metric));
  const max = Math.max(0, ...values.map((v) => v ?? 0));
  const hovered = shown.find((r) => r.traceId === pointed) || null;
  const count = shown.length < rows.length ? `Newest ${shown.length} of ${rows.length} turns` : `${shown.length} turn${shown.length === 1 ? "" : "s"}`;
  const caption = hovered ? describe(hovered, metric) : max ? `${count}, highest ${fmtValue(max, metric)}` : `${count}, ${fmtValue(null, metric)}`;

  return (
    <div className="ho-pane-chart">
      <div className="ho-pane-chart-head">
        <span className="ho-pane-label">Per turn</span>
        <SegmentedControl options={METRICS} value={metric} onChange={(id: string) => setMetric(id as ChartMetric)} sizing="content" />
      </div>
      <div className="ho-pane-bars" onMouseLeave={() => setPointed(null)}>
        {shown.map((row, i) => {
          const v = values[i];
          const state = turnState(row);
          return (
            <button
              key={row.traceId}
              type="button"
              className={cn("ho-pane-bar", `ho-pane-bar-${state}`, v == null && "ho-pane-bar-none")}
              aria-label={`Open ${describe(row, metric)}`}
              onMouseEnter={() => setPointed(row.traceId)}
              onFocus={() => setPointed(row.traceId)}
              onBlur={() => setPointed(null)}
              onClick={() => onOpen(row)}
            >
              <span className="ho-pane-bar-fill" style={{ height: v == null || !max ? undefined : `${Math.max(4, (v / max) * 100)}%` }} />
            </button>
          );
        })}
      </div>
      <div className="ho-pane-chart-caption" aria-live="polite">
        {caption}
      </div>
    </div>
  );
}
