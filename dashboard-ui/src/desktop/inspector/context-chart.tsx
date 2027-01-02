// The size of the context over a turn, drawn over the waterfall's rows. Rows
// run down in time, so the line runs down with them: each model call is met on
// its own row. Tokens are the horizontal, read off the axis under the rows:
// further right is a larger context. Across a call's row the line steps to the
// call's input and slopes to its input plus output; between calls it drops
// straight down. Where the context was rebuilt smaller (a compaction) the line
// steps back to the left, dashed and named, on the row where that happened.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { fmtDurationMs, fmtInt } from "../../core/lib";

import type { Prefs } from "../state";
import { contextPath, contextRange, type ContextDrop, type ContextLine } from "./tree";

/** A token count in the unit the reader chose: "16.2k" or "16,178". */
export function fmtContext(tokens: number, unit: Prefs["contextChart"]): string {
  if (unit === "tokens" || tokens === 0) return fmtInt(Math.round(tokens));
  if (tokens >= 1e6) return `${(tokens / 1e6).toFixed(2)}M`;
  return `${(tokens / 1000).toFixed(tokens >= 100000 ? 0 : 1)}k`;
}

/** A rebuild in words: "compacted 43.9k → 33.7k". The sizes are left out where no call measured them. */
export function dropLabel(d: ContextDrop, unit: Prefs["contextChart"], short?: boolean): string {
  const word = d.reason === "compaction" ? "compacted" : "context shrank";
  if (short || d.before == null || d.after == null) return word;
  return `${word} ${fmtContext(d.before, unit)} → ${fmtContext(d.after, unit)}`;
}

const dropTitle = (d: ContextDrop, unit: Prefs["contextChart"], atMs: number) =>
  `${dropLabel(d, unit)} at ${fmtDurationMs(atMs)}. ` +
  (d.reason === "shrank"
    ? "The next model call was sent less than the one before it; the trace does not say why."
    : d.summaries
      ? `${d.summaries} summary call${d.summaries === 1 ? "" : "s"} rewrote the conversation.`
      : "The session id changed between two model calls, which a compaction does.");

/**
 * The lines, behind the bars of every row, or (`marks`) the words at each
 * rebuild, over the rows so a duration under them cannot run through them.
 * `rowOf` is a span's row among the rows drawn, `rows` how many there are.
 */
export function ContextLayer({
  lines,
  rowOf,
  rows,
  t0,
  unit,
  short,
  marks,
  ticks = 5,
}: {
  lines: ContextLine[];
  rowOf: (spanId: string) => number | null;
  rows: number;
  /** The start of the trace, to say when a rebuild happened. */
  t0: number;
  unit: Prefs["contextChart"];
  short?: boolean;
  marks?: boolean;
  ticks?: number;
}) {
  const range = contextRange(lines, ticks);
  if (!range || !rows) return null;
  const x = (tokens: number) => ((tokens - range.low) / (range.high - range.low)) * 100;
  const paths = lines.map((l) => ({ line: l, ...contextPath(l, rowOf, rows) }));
  const steps = paths.flatMap((p) => p.steps.map((s) => ({ ...s, key: `${p.line.agent}:${s.drop.at}` })));
  if (marks && !steps.length) return null;
  const d = (pts: [number, number][]) => pts.map(([tokens, y], i) => `${i ? "L" : "M"}${x(tokens).toFixed(3)} ${y.toFixed(3)}`).join(" ");
  return (
    <div
      className={cn("ho-ctx-layer", marks && "ho-ctx-layer-top")}
      style={{ height: `calc(${rows} * var(--ho-wf-row-h))` }}
      aria-hidden={marks ? undefined : true}
    >
      <span />
      <span className="ho-ctx-plot">
        {marks ? (
          steps.map((m) => {
            // The words sit on the middle of the step, like a name on a line; near an edge they keep inside it.
            const mid = (x(m.from) + x(m.to)) / 2;
            return (
              <span
                key={m.key}
                className={cn("ho-ctx-mark", mid < 25 && "ho-ctx-mark-start", mid > 75 && "ho-ctx-mark-end")}
                data-reason={m.drop.reason}
                style={{ left: `${mid < 25 ? 0 : mid > 75 ? 100 : mid}%`, top: `${(m.y / rows) * 100}%` }}
                title={dropTitle(m.drop, unit, (m.drop.atNs - t0) / 1e6)}
              >
                <i />
                {dropLabel(m.drop, unit, short)}
              </span>
            );
          })
        ) : (
          <svg viewBox={`0 0 100 ${rows}`} preserveAspectRatio="none">
            {paths.map((p) => (
              <path key={p.line.agent} className={cn("ho-ctx-line", !p.line.main && "ho-ctx-line-sub")} d={d(p.pts)} vectorEffect="non-scaling-stroke" />
            ))}
            {steps.map((m) =>
              m.from === m.to ? null : (
                <path
                  key={m.key}
                  className="ho-ctx-drop"
                  d={d([
                    [m.from, m.y],
                    [m.to, m.y],
                  ])}
                  vectorEffect="non-scaling-stroke"
                />
              )
            )}
          </svg>
        )}
      </span>
    </div>
  );
}

/** Under the rows: the token axis the line is read against, left the smallest context and right the largest. */
export function ContextAxis({ lines, unit, ticks, short }: { lines: ContextLine[]; unit: Prefs["contextChart"]; ticks: { pct: number }[]; short?: boolean }) {
  const range = contextRange(lines, Math.max(1, ticks.length - 1));
  if (!range) return null;
  const subs = lines.filter((l) => !l.main).length;
  const calls = lines.reduce((n, l) => n + l.calls.length, 0);
  return (
    <div
      className="ho-wf-axis ho-ctx-axis"
      role="group"
      aria-label="Context size"
      title={`The line over the rows is read against this axis: further right is a larger context. It runs down the rows in time; on a model call's row it steps to the call's input and slopes to its input plus output. A step back to the left is a compaction. Helper calls (titles, image descriptions, compaction summaries) are sent their own prompt and are not on the line. ${calls} model call${calls === 1 ? "" : "s"}${subs ? `; ${subs} sub-agent${subs === 1 ? " has its" : "s have their"} own dashed line` : ""}.`}
    >
      <span className="ho-wf-tree ho-ctx-label">
        <i className="ho-ctx-key" /> {short ? "context" : `context, ${unit === "tokens" ? "tokens" : "thousands of tokens"}`}
      </span>
      <span className="ho-wf-time">
        {ticks.map((t, i) => (
          <span
            key={t.pct}
            className={cn("ho-wf-tick", i === 0 && "ho-wf-tick-first", i === ticks.length - 1 && "ho-wf-tick-last")}
            style={{ left: `${t.pct}%` }}
          >
            {fmtContext(range.low + ((range.high - range.low) * t.pct) / 100, unit)}
          </span>
        ))}
      </span>
    </div>
  );
}
