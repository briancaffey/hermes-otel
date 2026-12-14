// The Metrics view's dashboard: the headline figures over the range, then one
// flat panel per curated instrument (tokens, cost, calls, tool durations,
// approvals, host utilisation). Which instrument, aggregation, grouping, title
// and unit each panel shows is core/metrics-lib.ts, shared with the dashboard tab.
import * as React from "react";

import { bucketAxisLabels, bucketTimes, chartSeries } from "../../core/charts";
import {
  OVERVIEW_PANELS,
  breakdown,
  labelName,
  overviewHeadlines,
  panelFigure,
  panelFormat,
  visiblePanels,
  type Buckets,
  type OverviewPanel,
} from "../../core/metrics-lib";

import { BarList, Legend, LineChart, seriesColor } from "../charts";
import { fault } from "../data";
import { Busy, Fault, Stat } from "../ui";

import type { Overview } from "./queries";

/** Tokens, cost, model calls, tool calls, cache-read share. */
export function Headlines({ overview, isLocal }: { overview: Overview | undefined; isLocal: boolean }) {
  const figures = overviewHeadlines(overview?.data || {}, isLocal);
  return (
    <div className="ho-stats ho-metric-headlines">
      {figures.map((h) => (
        <Stat key={h.label} label={h.label} value={overview ? h.value : null} sub={h.value != null ? h.sub : overview ? h.unknown : undefined} />
      ))}
    </div>
  );
}

/** The curated panels in a grid; host utilisation panels appear only where the source records them. */
export function PanelGrid({ overview, loading, isLocal, bucketS }: { overview: Overview | undefined; loading: boolean; isLocal: boolean; bucketS: number }) {
  return (
    <div className="ho-metric-grid">
      {(overview ? visiblePanels(overview.data, overview.errors, isLocal) : OVERVIEW_PANELS.filter((p) => !p.onlyWithData)).map((panel) => {
        const b = overview?.data[panel.query] ?? null;
        const error = overview?.errors[panel.query];
        return <MetricPanel key={panel.id} panel={panel} b={b} error={error} loading={loading && !overview} isLocal={isLocal} bucketS={bucketS} />;
      })}
    </div>
  );
}

function MetricPanel({
  panel,
  b,
  error,
  loading,
  isLocal,
  bucketS,
}: {
  panel: OverviewPanel;
  b: Buckets | null;
  error: unknown;
  loading: boolean;
  isLocal: boolean;
  bucketS: number;
}) {
  const title = panel.title(isLocal);
  const fmt = panelFormat(panel, isLocal);
  const figure = panelFigure(panel, b, isLocal);
  const problem = fault(error);
  return (
    <section className="ho-metric-panel" aria-label={title}>
      <header className="ho-metric-head">
        <h3 className="ho-metric-title">{title}</h3>
        {panel.sub?.(isLocal, b, bucketS) ? <span className="ho-metric-sub">{panel.sub(isLocal, b, bucketS)}</span> : null}
      </header>
      <div className="ho-metric-figure">
        <span className="ho-num">{figure != null ? fmt(figure) : "—"}</span>
        {/* a formatter already names its unit ($, ms) */}
        {figure != null && !panel.fmt ? <span className="ho-metric-unit">{panel.unit}</span> : null}
        {figure != null && panel.rows(isLocal) === "mean" ? <span className="ho-metric-unit">average</span> : null}
      </div>
      {problem ? (
        <Fault error={problem} compact />
      ) : loading ? (
        <Busy />
      ) : figure == null ? (
        <div className="ho-chart-note">{b?.note || "Nothing recorded in this range."}</div>
      ) : panel.chart === "line" ? (
        <SeriesChart b={b!} title={title} fmt={fmt} mode={panel.rows(isLocal)} />
      ) : (
        <BarList
          rows={breakdown(b, panel.rows(isLocal)).map((r) => ({ ...r, label: labelName(r.label) }))}
          fmt={fmt}
          color={seriesColor((panel.color || 1) - 1)}
          label={`${title}, in ${panel.unit}`}
        />
      )}
    </section>
  );
}

/** A bucket answer as a line chart with its legend; used by the panels and the explorer. */
export function SeriesChart({ b, title, fmt, mode, unit }: { b: Buckets; title: string; fmt: (n: number) => string; mode: "total" | "mean"; unit?: string }) {
  const { series, total } = chartSeries(b);
  const figures = new Map(breakdown(b, mode).map((r) => [r.label, r.value]));
  const shown = series.map((s, i) => ({ ...s, color: seriesColor(i) }));
  const names = shown.map((s) => s.label).join(", ");
  return (
    <>
      <LineChart
        series={shown}
        times={bucketTimes(b)}
        axis={bucketAxisLabels(b)}
        fmt={fmt}
        label={`${title}: ${names}, ${b.agg} per ${b.bucketS} seconds${unit ? `, in ${unit}` : ""}`}
      />
      <Legend
        items={shown.map((s) => {
          const v = figures.get(s.key);
          return { label: s.label, color: s.color, value: v != null ? `${fmt(v)}${mode === "mean" ? " avg" : ""}` : undefined };
        })}
      />
      {total > shown.length ? (
        <div className="ho-chart-note">
          Showing {shown.length} of {total} series.
        </div>
      ) : null}
    </>
  );
}
