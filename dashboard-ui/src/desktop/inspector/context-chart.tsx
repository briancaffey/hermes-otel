// The size of the context over a turn, drawn over the waterfall's rows as a
// light staircase: the context the turn began with at the top left, its
// largest at the bottom, time left to right on the waterfall's own axis. A model call steps
// the line to its input, slopes it as the output is generated, and the line
// holds while tools run. Where the context was rebuilt smaller (a compaction)
// the line steps back toward the top at that moment, on a marked riser, and
// goes on from there. The axis under the rows reads the line off in tokens,
// opposite the time axis above them.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { fmtDurationMs, fmtInt } from "../../core/lib";

import type { Prefs } from "../state";
import { contextAt, contextCorners, contextRange, dropSpot, type ContextDrop, type ContextLine, type Scale } from "./tree";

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
      ? `${d.summaries} summary call${d.summaries === 1 ? "" : "s"} rewrote the conversation; the line steps when the last one finished.`
      : "The session id changed between two model calls, which a compaction does; the line steps at the next call.");

/**
 * The lines, behind the bars of every row, or (`marks`) the words at each
 * rebuild, over the rows so a duration under them cannot run through them.
 * Neither takes clicks.
 */
export function ContextLayer({
  lines,
  scale,
  unit,
  short,
  marks,
}: {
  lines: ContextLine[];
  scale: Scale;
  unit: Prefs["contextChart"];
  short?: boolean;
  marks?: boolean;
}) {
  const range = contextRange(lines);
  if (!range) return null;
  const endNs = scale.t0 + scale.totalNs;
  const x = (ns: number) => Math.max(0, Math.min(100, ((ns - scale.t0) / scale.totalNs) * 100));
  // The line stops a little short of the bottom so its last step is not cut by the edge.
  const y = (tokens: number) => ((tokens - range.low) / (range.high - range.low)) * 94 + 3;
  const d = (l: ContextLine) =>
    contextCorners(l, l.main ? scale.t0 : (l.calls[0]?.startNs ?? scale.t0), l.main ? endNs : (l.calls[l.calls.length - 1]?.endNs ?? endNs))
      .map(([ns, tokens], i) => `${i ? "L" : "M"}${x(ns).toFixed(3)} ${y(tokens).toFixed(3)}`)
      .join(" ");
  const drops = lines.flatMap((l) =>
    l.drops.map((drop) => {
      const spot = dropSpot(l, drop);
      const size = (v: number | null) => y(v ?? l.calls[0]?.input ?? range.low);
      return { drop, key: `${l.agent}:${drop.at}`, left: x(spot.ns), from: size(spot.from), to: size(spot.to) };
    })
  );
  if (marks && !drops.length) return null;
  return (
    <div className={cn("ho-ctx-layer", marks && "ho-ctx-layer-top")} aria-hidden="true">
      <span />
      <span className="ho-ctx-plot">
        {marks ? (
          <>
            {drops.map((m) => (
              <span
                key={m.key}
                className={cn("ho-ctx-mark", m.left > 62 && "ho-ctx-mark-left")}
                data-reason={m.drop.reason}
                style={{ left: `${m.left}%`, top: `${Math.min(m.from, m.to)}%` }}
              >
                <i />
                {dropLabel(m.drop, unit, short)}
              </span>
            ))}
          </>
        ) : (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            {lines.map((l) => (
              <path key={l.agent} className={cn("ho-ctx-line", !l.main && "ho-ctx-line-sub")} d={d(l)} vectorEffect="non-scaling-stroke" />
            ))}
            {drops.map((m) =>
              m.from === m.to ? null : (
                <path
                  key={m.key}
                  className="ho-ctx-drop"
                  d={`M${m.left.toFixed(3)} ${m.from.toFixed(3)} L${m.left.toFixed(3)} ${m.to.toFixed(3)}`}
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

/** Under the rows: the context's size at each mark of the time axis above them. */
export function ContextAxis({
  lines,
  scale,
  unit,
  ticks,
  short,
}: {
  lines: ContextLine[];
  scale: Scale;
  unit: Prefs["contextChart"];
  ticks: { pct: number }[];
  /** A narrow place: the label without its unit spelled out. */
  short?: boolean;
}) {
  const main = lines.find((l) => l.main) ?? lines[0];
  if (!main || !contextRange(lines)) return null;
  const subs = lines.filter((l) => l !== main).length;
  const calls = lines.reduce((n, l) => n + l.calls.length, 0);
  const pct = (ns: number) => Math.max(0, Math.min(100, ((ns - scale.t0) / scale.totalNs) * 100));
  const drops = lines.flatMap((l) => l.drops.map((drop) => ({ drop, key: `${l.agent}:${drop.at}`, ns: dropSpot(l, drop).ns })));
  return (
    <div
      className="ho-wf-axis ho-ctx-axis"
      role="group"
      aria-label="Context size over the turn"
      title={`The context's size at each mark: the input of the latest model call plus what it had generated by then. Helper calls (titles, image descriptions, compaction summaries) are sent their own prompt and are not on the line. ${calls} model call${calls === 1 ? "" : "s"}${subs ? `; ${subs} sub-agent${subs === 1 ? " has its" : "s have their"} own dashed line` : ""}.`}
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
            {fmtContext(contextAt(main, scale.t0 + (scale.totalNs * t.pct) / 100), unit)}
          </span>
        ))}
        {drops.map((m) => (
          <span
            key={m.key}
            className="ho-ctx-tick"
            data-reason={m.drop.reason}
            style={{ left: `${pct(m.ns)}%` }}
            role="img"
            aria-label={dropTitle(m.drop, unit, (m.ns - scale.t0) / 1e6)}
            title={dropTitle(m.drop, unit, (m.ns - scale.t0) / 1e6)}
          />
        ))}
      </span>
    </div>
  );
}
