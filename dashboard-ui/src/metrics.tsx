// Metrics tab (#181, #284): curated panels plus an explorer over every
// instrument the source holds, all served by the bucket query endpoints (live
// store or a backend that serves metrics). Nothing is aggregated in the
// browser. The explorer runs on Query only; the panels refresh on a slow
// poll; range and explorer state live in the URL.
import { React, useState, useEffect, useCallback, client, Input, Select, SelectOption, Button } from "./sdk";
import { fmtInt } from "./core/lib";
import { Stat, LineChart, MiniLabel, ErrorBanner, Empty, Series } from "./atoms";
import { usePolling } from "./poll";
import { useSource } from "./source";
import { SourceSelect } from "./sourceselect";
import { readNav, writeNav } from "./nav";
import { RANGES, AGGS, explorerFromNav, navFromExplorer, ExplorerState } from "./core/params";
import { useActive } from "./index";
import {
  Buckets,
  GROUP_KEYS,
  OVERVIEW_PANELS,
  PANEL_QUERIES,
  PanelData,
  breakdown,
  explorerSummary,
  instrumentLabel,
  labelName,
  metricSources,
  metricsQueryable,
  overviewHeadlines,
  panelRequest,
  seriesTotal,
  totalsByLabel,
  meanByLabel,
  rangeLabel,
  resolveInstrument,
} from "./core/metrics-lib";
import { bucketAxisLabels, bucketTimes, chartSeries } from "./core/charts";
export { seriesTotal, totalsByLabel, meanByLabel, rangeLabel, resolveInstrument };
export type { Buckets };

const POLL_MS = 30000;

const PALETTE = [
  "var(--otel-chart-1)",
  "var(--otel-chart-2)",
  "var(--otel-chart-3)",
  "var(--otel-chart-4)",
  "var(--otel-chart-5)",
  "var(--otel-chart-6)",
  "var(--otel-chart-7)",
  "var(--otel-chart-8)",
];

function BarList({ rows, fmt, color }: { rows: { label: string; value: number }[]; fmt?: (n: number) => string; color?: string }) {
  if (!rows.length) return <div className="py-3 text-xs text-muted-foreground">No data in this range.</div>;
  const max = Math.max(1e-9, ...rows.map((r) => r.value));
  const top = rows.slice(0, 10);
  return (
    <div className="space-y-1.5">
      {top.map((r) => (
        <div key={r.label} className="flex items-center gap-2" title={`${labelName(r.label)}: ${fmt ? fmt(r.value) : fmtInt(Math.round(r.value))}`}>
          <span className="otel-w-28 shrink-0 truncate font-mono text-[11px] text-muted-foreground">{labelName(r.label)}</span>
          <div className="relative h-4 flex-1 bg-muted/30" role="img" aria-label={`${r.label}: ${fmt ? fmt(r.value) : fmtInt(Math.round(r.value))}`}>
            <div className="absolute inset-y-0 left-0" style={{ width: `${(r.value / max) * 100}%`, background: color || "var(--otel-chart-2)" }} />
          </div>
          <span className="otel-w-16 shrink-0 text-right tabular-nums text-xs">{fmt ? fmt(r.value) : fmtInt(Math.round(r.value))}</span>
        </div>
      ))}
      {rows.length > top.length ? <div className="text-[10px] text-muted-foreground">+{rows.length - top.length} more series</div> : null}
    </div>
  );
}

function Panel({ title, sub, children }: { title: string; sub?: string; children: any }) {
  return (
    <div className="otel-card-bg border border-border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <MiniLabel>{title}</MiniLabel>
        {sub ? <span className="text-[10px] text-muted-foreground">{sub}</span> : null}
      </div>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function Chart({ b, fmt, error }: { b: Buckets | null; fmt?: (n: number) => string; error?: unknown }) {
  if (error) return <ErrorBanner error={error} />;
  if (!b || !Object.keys(b.series).length) return <div className="py-3 text-xs text-muted-foreground">{b?.note || "No data in this range."}</div>;
  const { series: shown, total } = chartSeries(b);
  const series: Series[] = shown.map((s, i) => ({ ...s, color: PALETTE[i % PALETTE.length] }));
  return (
    <div>
      <LineChart series={series} labels={bucketAxisLabels(b)} fmt={fmt} bucketLabels={bucketTimes(b)} />
      {total > series.length ? (
        <div className="text-[10px] text-muted-foreground">
          showing {series.length} of {total} series
        </div>
      ) : null}
    </div>
  );
}

export function MetricsPage() {
  const { source, setSource, status, isLocal } = useSource();
  const active = useActive();
  const [ex, setEx] = useState<ExplorerState>(() => explorerFromNav(readNav()));
  const range = ex.range;
  const [names, setNames] = useState<{ name: string; otlp_name?: string; count?: number; instrument?: string }[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [panels, setPanels] = useState<PanelData>({});
  const [panelErrors, setPanelErrors] = useState<Record<string, unknown>>({});
  const [loaded, setLoaded] = useState(false);
  // explorer draft (applied on Query)
  const [customGroup, setCustomGroup] = useState("");
  const [explore, setExplore] = useState<Buckets | null>(null);
  const [exploreError, setExploreError] = useState<unknown>(null);
  const [exploring, setExploring] = useState(false);

  const canQuery = metricsQueryable(status, source, isLocal);

  useEffect(() => {
    if (active) writeNav(navFromExplorer(ex));
  }, [ex, active]);

  const query = useCallback(
    async (name: string, group: string, aggregate: string): Promise<Buckets> => {
      return client.metricQuery(source, { name, agg: aggregate, groupBy: group, lookbackHours: range.hours, bucketS: range.bucket });
    },
    [range, source]
  );

  const load = useCallback(async () => {
    if (!canQuery) return;
    try {
      const list = await client.metricNames(source, range.hours);
      setNames(list);
      setError(null);
      const out: PanelData = {};
      const errs: Record<string, unknown> = {};
      await Promise.all(
        PANEL_QUERIES.map(async (def) => {
          const req = panelRequest(list, def, isLocal);
          if (!req) {
            out[def.key] = null;
            return;
          }
          try {
            out[def.key] = await query(req.name, req.groupBy, req.agg);
          } catch (e) {
            out[def.key] = null;
            errs[def.key] = e;
          }
        })
      );
      setPanels(out);
      setPanelErrors(errs);
    } catch (e: unknown) {
      setError(e);
    } finally {
      setLoaded(true);
    }
  }, [canQuery, isLocal, query, range.hours, source]);

  useEffect(() => {
    setLoaded(false);
    load();
  }, [load]);
  usePolling(load, POLL_MS, active && canQuery);

  const runExplore = useCallback(async () => {
    if (!ex.instrument) return;
    setExploring(true);
    setExploreError(null);
    try {
      setExplore(await query(ex.instrument, ex.groupBy, ex.agg));
    } catch (e) {
      setExploreError(e);
      setExplore(null);
    } finally {
      setExploring(false);
    }
  }, [ex.agg, ex.groupBy, ex.instrument, query]);
  // A pasted link with an instrument runs once; afterwards only the button does.
  const ranOnce = useState({ done: false })[0];
  useEffect(() => {
    if (ex.instrument && !ranOnce.done && names.length) {
      ranOnce.done = true;
      runExplore();
    }
  }, [ex.instrument, names.length, runExplore, ranOnce]);

  const headlines = overviewHeadlines(panels, isLocal);
  const availableSources = metricSources(status);

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <SourceSelect source={source} onChange={setSource} status={status} need="metrics" />
        <Select
          value={String(range.hours)}
          onValueChange={(v: string) => setEx((s) => ({ ...s, range: RANGES.find((r) => String(r.hours) === v) || RANGES[1] }))}
          className="otel-w-56 h-8"
          aria-label="range"
        >
          {RANGES.map((r) => (
            <SelectOption key={r.label} value={String(r.hours)}>
              {rangeLabel(r)}
            </SelectOption>
          ))}
        </Select>
      </div>
      <span className="text-xs text-muted-foreground">
        {names.length} instrument{names.length === 1 ? "" : "s"}
        {isLocal ? " in the store" : " in this range"}
      </span>
    </div>
  );

  if (!canQuery)
    return (
      <div className="space-y-3">
        {header}
        <Empty title="This source does not serve metrics">
          Pick the Local store source
          {availableSources.length ? ` or one of: ${availableSources.join(", ")}` : ", or configure a backend whose adapter serves metrics"}.
        </Empty>
      </div>
    );

  return (
    <div className="space-y-3">
      {header}
      {error ? <ErrorBanner error={error} prefix="Metrics" /> : null}
      {loaded && names.length === 0 && !error ? (
        <Empty title="No metrics in this range">Run a Hermes turn, or widen the range. Token usage, cost, tool durations and approvals appear here.</Empty>
      ) : (
        <>
          <div className="otel-kpi-grid">
            {headlines.map((h) => (
              <Stat key={h.label} label={h.label} value={h.value} unknownText={h.unknown} sub={h.sub} accent={h.accent} />
            ))}
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            {OVERVIEW_PANELS.map((p) => {
              const b = panels[p.query] || null;
              if (p.onlyWithData && !b) return null;
              return (
                <Panel key={p.id} title={p.title(isLocal)} sub={p.sub?.(isLocal, b, range.bucket)}>
                  {p.chart === "line" ? (
                    <Chart b={b} fmt={p.fmt} error={panelErrors[p.query]} />
                  ) : (
                    <BarList rows={breakdown(b, p.rows(isLocal))} fmt={p.fmt} color={`var(--otel-chart-${p.color || 2})`} />
                  )}
                </Panel>
              );
            })}
          </div>

          <Panel title="Explore any instrument" sub="server-side buckets; group by an attribute">
            <form
              className="otel-search-grid"
              onSubmit={(e: any) => {
                e.preventDefault();
                setEx((s) => ({ ...s, groupBy: customGroup.trim() || s.groupBy }));
                runExplore();
              }}
            >
              <Select value={ex.instrument} onValueChange={(v: string) => setEx((s) => ({ ...s, instrument: v }))} className="h-8" aria-label="instrument">
                <SelectOption value="">pick an instrument…</SelectOption>
                {names.map((n) => (
                  <SelectOption key={n.name} value={n.name}>
                    {instrumentLabel(n)}
                  </SelectOption>
                ))}
              </Select>
              <Select
                value={GROUP_KEYS.includes(ex.groupBy) ? ex.groupBy : ""}
                onValueChange={(v: string) => setEx((s) => ({ ...s, groupBy: v }))}
                className="h-8"
                aria-label="group by"
              >
                {GROUP_KEYS.map((k) => (
                  <SelectOption key={k} value={k}>
                    {k ? `group by ${k}` : "no grouping"}
                  </SelectOption>
                ))}
              </Select>
              <Input
                className="h-8"
                placeholder="or any attribute"
                value={customGroup}
                onChange={(e: any) => setCustomGroup(e.target.value)}
                aria-label="custom group by"
              />
              <Select value={ex.agg} onValueChange={(v: string) => setEx((s) => ({ ...s, agg: v }))} className="h-8" aria-label="aggregation">
                {AGGS.map((a) => (
                  <SelectOption key={a} value={a}>
                    {a}
                  </SelectOption>
                ))}
              </Select>
              <Button type="submit" size="sm" disabled={!ex.instrument || exploring}>
                {exploring ? "Querying…" : "Query"}
              </Button>
            </form>
            {ex.instrument ? (
              <div className="mt-3 space-y-3">
                <Chart b={explore} error={exploreError} />
                <div className="text-[11px] text-muted-foreground">{explore ? explorerSummary(explore, ex.instrument) : exploreError ? "" : "press Query"}</div>
                <BarList rows={breakdown(explore, ex.agg === "avg" ? "mean" : "total")} />
              </div>
            ) : null}
          </Panel>
        </>
      )}
    </div>
  );
}
