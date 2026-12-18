// The plugin's charts, drawn as inline SVG (the app ships no chart library):
// a line chart with several series and a hover readout, a sparkline, and a
// horizontal bar list. They take plain numbers, so any surface can use them;
// the arithmetic (scales, ticks, gaps, nearest bucket) is core/charts.ts,
// shared with the dashboard tab. A missing point is a gap, never a zero.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { distinctLabels, fmtAxis, isolatedPoints, linePath, nearestIndex, shares, yScale } from "../core/charts";
import { fmtInt } from "../core/lib";

/** The colour of the i-th series (0-based), from the plugin's series palette. */
export function seriesColor(i: number): string {
  return `var(--ho-series-${(i % 8) + 1})`;
}

// Before the first measurement (and where there is no layout, as under test)
// the chart draws at this width and the viewBox scales it to the container.
const FALLBACK_WIDTH = 480;

/** The content width of an element, kept current by a ResizeObserver. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setWidth(Math.round(entries[0]?.contentRect.width || 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// ── line chart ─────────────────────────────────────────────────────────────

export type LineSeries = { label: string; points: (number | null)[]; color?: string };

const AXIS_H = 16;
const TOP = 6;

/**
 * Several series over the same buckets. Hovering (or the arrow keys once the
 * chart has focus) shows a crosshair and the values at that bucket in a small
 * box that follows the pointer. The legend beside it carries the figures as text.
 */
export function LineChart({
  series,
  times,
  axis,
  fmt,
  height = 140,
  label,
}: {
  series: LineSeries[];
  /** One label per bucket, for the readout. */
  times?: string[];
  /** A few x-axis labels, spread evenly from the first bucket to the last. */
  axis?: string[];
  fmt?: (n: number) => string;
  height?: number;
  /** What is plotted, for a screen reader. */
  label: string;
}) {
  const [ref, measured] = useWidth();
  const [hover, setHover] = React.useState<number | null>(null);
  const width = measured || FALLBACK_WIDTH;
  const n = Math.max(1, ...series.map((s) => s.points.length));
  const { ticks, max } = yScale(series.map((s) => s.points));
  const fmtY = fmt || fmtAxis;
  const tickText = ticks.map(fmtY);
  // The y labels sit left of the plot; their column is as wide as the longest.
  const left = Math.max(...tickText.map((t) => t.length)) * 6 + 8;
  const plotW = Math.max(1, width - left - 4);
  const plotH = Math.max(1, height - AXIS_H - TOP);
  const x = (i: number) => left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  const y = (v: number) => TOP + plotH - (v / max) * plotH;
  const colors = series.map((s, i) => s.color || seriesColor(i));

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width) return;
    const scale = width / r.width;
    setHover(nearestIndex(((e.clientX - r.left) * scale - left) / plotW, n));
  };
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 1 : -1;
      setHover((h) => Math.max(0, Math.min(n - 1, h == null ? (step > 0 ? 0 : n - 1) : h + step)));
    } else if (e.key === "Escape") setHover(null);
  };

  return (
    <div
      ref={ref}
      className="ho-chart"
      style={{ height }}
      tabIndex={0}
      onPointerMove={onMove}
      onPointerLeave={() => setHover(null)}
      onKeyDown={onKey}
      onBlur={() => setHover(null)}
    >
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label={label}>
        {ticks.map((t, i) => (
          <g key={t}>
            <line className="ho-chart-grid" x1={left} x2={left + plotW} y1={y(t)} y2={y(t)} />
            <text className="ho-chart-tick" x={left - 6} y={y(t)} dy="0.32em" textAnchor="end">
              {tickText[i]}
            </text>
          </g>
        ))}
        {(axis || []).map((a, i, all) => (
          <text
            key={i}
            className="ho-chart-tick"
            x={all.length > 1 ? left + (i / (all.length - 1)) * plotW : left}
            y={height - 3}
            textAnchor={i === 0 ? "start" : i === all.length - 1 ? "end" : "middle"}
          >
            {a}
          </text>
        ))}
        {series.map((s, si) => (
          <path key={s.label} className="ho-chart-line" d={linePath(s.points, x, y)} stroke={colors[si]} />
        ))}
        {series.map((s, si) =>
          isolatedPoints(s.points).map((i) => <circle key={`${s.label}-${i}`} cx={x(i)} cy={y(s.points[i] as number)} r={2} fill={colors[si]} />)
        )}
        {hover != null ? (
          <g>
            <line className="ho-chart-cross" x1={x(hover)} x2={x(hover)} y1={TOP} y2={TOP + plotH} />
            {series.map((s, si) =>
              s.points[hover] != null ? <circle key={s.label} cx={x(hover)} cy={y(s.points[hover] as number)} r={2.5} fill={colors[si]} /> : null
            )}
          </g>
        ) : null}
      </svg>
      {hover != null ? (
        <div className={cn("ho-chart-readout", hover > (n - 1) / 2 && "ho-chart-readout-left")} style={{ left: `${(x(hover) / width) * 100}%` }}>
          <div className="ho-chart-readout-time">{times?.[hover] || `bucket ${hover + 1}`}</div>
          {series.map((s, si) => (
            <div key={s.label} className="ho-chart-readout-row">
              <span className="ho-swatch" style={{ background: colors[si] }} />
              <span className="ho-chart-readout-label">{s.label}</span>
              <span className="ho-num">{s.points[hover] == null ? "no data" : fmtY(s.points[hover] as number)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Series names with a figure each (a total or a mean), the text alternative of a chart. */
export function Legend({ items }: { items: { label: string; color: string; value?: string }[] }) {
  return (
    <ul className="ho-legend">
      {items.map((it) => (
        <li key={it.label}>
          <span className="ho-swatch" style={{ background: it.color }} />
          <span className="ho-legend-label">{it.label}</span>
          {it.value ? <span className="ho-num ho-legend-value">{it.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}

// ── sparkline ──────────────────────────────────────────────────────────────

/** A small bar strip for one short series; a null is an empty slot. Pure CSS scaling: no text inside. */
export function Sparkline({ values, label, height = 28, color }: { values: (number | null)[]; label: string; height?: number; color?: string }) {
  const n = Math.max(1, values.length);
  const share = shares(values.map((v) => v ?? 0));
  return (
    <svg className="ho-spark" viewBox={`0 0 ${n} ${height}`} preserveAspectRatio="none" width="100%" height={height} role="img" aria-label={label}>
      {values.map((v, i) =>
        v == null ? null : (
          <rect
            key={i}
            x={i + 0.1}
            width={0.8}
            y={height - Math.max(1, share[i] * height)}
            height={Math.max(1, share[i] * height)}
            fill={color || seriesColor(0)}
          />
        )
      )}
    </svg>
  );
}

// ── bar list ───────────────────────────────────────────────────────────────

/** A figure per label as horizontal bars, largest first. The figures are text; the bars only echo them. */
export function BarList({
  rows,
  fmt,
  color,
  limit = 10,
  label,
}: {
  rows: { label: string; value: number }[];
  fmt?: (n: number) => string;
  color?: string;
  limit?: number;
  label: string;
}) {
  const show = fmt || ((n: number) => fmtInt(Math.round(n)));
  const top = rows.slice(0, limit);
  const share = shares(top.map((r) => r.value));
  const names = distinctLabels(top.map((r) => r.label));
  return (
    <div className="ho-barlist">
      <ul aria-label={label}>
        {top.map((r, i) => (
          <li key={r.label} className="ho-barlist-row">
            <span className="ho-barlist-label ho-mono" title={r.label}>
              {names[i]}
            </span>
            <span className="ho-barlist-track" aria-hidden="true">
              <span className="ho-barlist-bar" style={{ width: `${share[i] * 100}%`, background: color || seriesColor(0) }} />
            </span>
            <span className="ho-barlist-value ho-num">{show(r.value)}</span>
          </li>
        ))}
      </ul>
      {rows.length > top.length ? <div className="ho-chart-note">+{rows.length - top.length} more series</div> : null}
    </div>
  );
}
