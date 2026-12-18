// Pure helpers for the metrics views: the bucket shape the API answers
// (contract §6), totals per series, the units of the instruments the plugin
// emits, and how a canonical instrument name maps onto a source's catalogue.
// No React and no host import: both UIs (dashboard tab, Desktop plugin) use it.
import { fmtAxis } from "./charts";
import { fmtCost, fmtDurationMs, fmtInt, metricOtlpName } from "./lib";

export type Buckets = {
  name: string;
  agg: string;
  bucketS: number;
  buckets: number[];
  series: Record<string, (number | null)[]>;
  points: number;
  cumulative?: boolean;
  instrument?: string;
  /** Why an empty answer is empty, when the backend can tell (samples of other services only). */
  note?: string;
};

// Units for the instruments the plugin emits, by OTLP name. The local store
// records the same names as the backends since #95; a Prometheus-style name
// (hermes_token_usage, gen_ai_execute_tool_duration_seconds_sum) is normalised in unitOf().
export const UNITS: Record<string, string> = {
  "hermes.token.usage": "tokens",
  "hermes.cost.usage": "USD",
  "hermes.model.usage": "calls",
  "hermes.approval.count": "approvals",
  "hermes.approval.wait.duration": "s",
  "hermes.message.count": "messages",
  "hermes.session.count": "sessions",
  "hermes.session.turns": "turns",
  "hermes.session.duration": "s",
  "hermes.prompt_cache.tokens": "tokens",
  "hermes.prompt_cache.observations": "observations",
  "hermes.api.error.count": "errors",
  "hermes.retry.count": "retries",
  "hermes.subagent.count": "runs",
  "hermes.subagent.run.duration": "s",
  "hermes.skill.inferred": "hits",
  "gen_ai.client.token.usage": "tokens",
  "gen_ai.client.operation.duration": "s",
  "gen_ai.execute_tool.duration": "s",
  "gen_ai.agent.token.usage": "tokens",
  "process.cpu.utilization": "ratio",
  "system.cpu.utilization": "ratio",
  "hw.gpu.utilization": "ratio",
  "hw.gpu.memory.usage": "bytes",
  "hw.power": "W",
};
export const GROUP_KEYS = ["", "model", "provider", "token_type", "gen_ai.tool.name", "choice", "status", "operation", "error_type"];

export function seriesTotal(b: Buckets | null, label?: string): number {
  if (!b) return 0;
  const keys = label ? [label] : Object.keys(b.series);
  let t = 0;
  for (const k of keys) for (const v of b.series[k] || []) if (v != null) t += v;
  return t;
}

export function totalsByLabel(b: Buckets | null): { label: string; value: number }[] {
  if (!b) return [];
  return Object.keys(b.series)
    .map((label) => ({ label, value: seriesTotal(b, label) }))
    .sort((x, y) => y.value - x.value);
}

// Average of the per-bucket averages weighted by count is unavailable from
// buckets alone; for "avg" panels the server already averaged per bucket, so
// the panel shows the mean of buckets that have data.
export function meanByLabel(b: Buckets | null): { label: string; value: number }[] {
  if (!b) return [];
  return Object.keys(b.series)
    .map((label) => {
      const vals = (b.series[label] || []).filter((v): v is number => v != null);
      return { label, value: vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : 0 };
    })
    .sort((x, y) => y.value - x.value);
}

export function rangeLabel(r: { label: string; bucket: number }): string {
  const b = r.bucket >= 3600 ? `${r.bucket / 3600}h` : r.bucket >= 60 ? `${r.bucket / 60}m` : `${r.bucket}s`;
  return `last ${r.label} · ${b} buckets`;
}

/** The name to query for a canonical instrument, from the source's catalogue
 *  (contract §6). A histogram lands on a backend as ``_sum`` / ``_count`` (and
 *  ``_bucket``) streams; ``prefer`` picks the one the panel wants. */
export function resolveInstrument(names: { name: string; otlp_name?: string }[], otlp: string, prefer?: string): string | null {
  const all = new Set(names.map((n) => n.name));
  // SigNoz spells a histogram's parts "<name>.sum" / "<name>.count": both
  // exist together, which tells them from a real ".count" instrument.
  const canonical = (n: string) => {
    const m = /^(.*)\.(sum|count)$/.exec(n);
    if (m && all.has(`${m[1]}.sum`) && all.has(`${m[1]}.count`)) return m[1];
    return metricOtlpName(n);
  };
  const matches = names.filter((n) => n.otlp_name === otlp || n.name === otlp || canonical(n.name) === otlp).map((n) => n.name);
  if (!matches.length) return null;
  if (prefer) {
    // "_count" also matches SigNoz's dotted "gen_ai.execute_tool.duration.count"
    const hit = matches.find((n) => n.endsWith(prefer) || n.endsWith(prefer.replace("_", ".")));
    if (hit) return hit;
  }
  // The bare name first (the local store, Uptrace), then any spelling.
  return matches.find((n) => n === otlp) || matches.find((n) => !/[_.](sum|count|bucket|total)$/.test(n)) || matches[0];
}

/** The unit of an instrument, whichever spelling the source uses. */
export function unitOf(name: string): string {
  return UNITS[name] || UNITS[metricOtlpName(name)] || "";
}

// ── what the source can serve ──────────────────────────────────────────────

/** Whether the selected source answers metric queries. The entry says what the
 *  backend type can do; the active adapter instance says what this entry does
 *  (an LGTM entry serves metrics, a Tempo-only one does not). */
export function metricsQueryable(
  status: { active?: string | null; metrics?: unknown; available?: { name: string; metrics: boolean }[] } | null,
  source: string,
  isLocal: boolean
): boolean {
  if (isLocal) return true;
  const entry = (status?.available || []).find((b) => b.name === source) || null;
  return !!(entry?.metrics || (status?.active === source && status?.metrics));
}

/** The configured backends that do serve metrics, for "pick one of these". */
export function metricSources(status: { available?: { name: string; metrics: boolean }[] } | null): string[] {
  return (status?.available || []).filter((b) => b.metrics).map((b) => b.name);
}

// ── the overview: what each panel queries ──────────────────────────────────

export type PanelKey = "tokens" | "cost" | "calls" | "tools" | "toolcalls" | "approvals" | "cache" | "callduration" | "ttfc" | "cpu" | "gpu";

/** One overview query: the canonical instrument, the attribute it groups by,
 *  the aggregation on the local store and on a backend, and which histogram
 *  stream (``_sum`` / ``_count``) a backend should answer with. */
export type PanelQuery = { key: PanelKey; otlp: string; group: string; agg: { live: string; backend: string }; prefer?: string };

export const PANEL_QUERIES: PanelQuery[] = [
  { key: "tokens", otlp: "hermes.token.usage", group: "token_type", agg: { live: "sum", backend: "sum" } },
  { key: "cost", otlp: "hermes.cost.usage", group: "", agg: { live: "sum", backend: "sum" } },
  { key: "calls", otlp: "hermes.model.usage", group: "model", agg: { live: "count", backend: "sum" } },
  // the duration histogram: its _sum on a backend, the raw points on live
  { key: "tools", otlp: "gen_ai.execute_tool.duration", group: "gen_ai.tool.name", agg: { live: "avg", backend: "sum" }, prefer: "_sum" },
  // the histogram's _count is the number of tool calls on a backend
  { key: "toolcalls", otlp: "gen_ai.execute_tool.duration", group: "gen_ai.tool.name", agg: { live: "count", backend: "sum" }, prefer: "_count" },
  { key: "approvals", otlp: "hermes.approval.count", group: "choice", agg: { live: "count", backend: "sum" } },
  { key: "cache", otlp: "hermes.prompt_cache.tokens", group: "token_type", agg: { live: "sum", backend: "sum" } },
  { key: "callduration", otlp: "gen_ai.client.operation.duration", group: "gen_ai.request.model", agg: { live: "avg", backend: "avg" } },
  { key: "ttfc", otlp: "hermes.api.time_to_first_chunk", group: "model", agg: { live: "avg", backend: "avg" } },
  { key: "cpu", otlp: "process.cpu.utilization", group: "", agg: { live: "avg", backend: "avg" } },
  { key: "gpu", otlp: "hw.gpu.utilization", group: "", agg: { live: "avg", backend: "avg" } },
];

/** The query to send for a panel on this source, or null when the source has
 *  no such instrument. */
export function panelRequest(
  names: { name: string; otlp_name?: string }[],
  def: PanelQuery,
  isLocal: boolean
): { name: string; agg: string; groupBy: string } | null {
  const native = resolveInstrument(names, def.otlp, isLocal ? undefined : def.prefer);
  if (!native) return null;
  // A backend that keeps the histogram as one instrument (Uptrace, SigNoz)
  // has no _count series: count its observations instead.
  const agg = isLocal ? def.agg.live : def.prefer === "_count" && !/[_.]count$/.test(native) ? "count" : def.agg.backend;
  return { name: native, agg, groupBy: def.group };
}

export type PanelData = Partial<Record<PanelKey, Buckets | null>>;

/** Per-label figures for a breakdown: the mean of the buckets for an average,
 *  the total otherwise. */
export function breakdown(b: Buckets | null, mode: "total" | "mean"): { label: string; value: number }[] {
  return mode === "mean" ? meanByLabel(b) : totalsByLabel(b);
}

/** How a series label reads: the "_" of an ungrouped query is "all". */
export function labelName(label: string): string {
  return label === "_" ? "all" : label;
}

// ── the overview: what each panel shows ────────────────────────────────────

export type OverviewPanel = {
  id: string;
  query: PanelKey;
  /** A line over time, or a bar per label. */
  chart: "line" | "bars";
  title: (isLocal: boolean) => string;
  /** A short note beside the title (what is plotted, per what). */
  sub?: (isLocal: boolean, b: Buckets | null, bucketS: number) => string | undefined;
  unit: string;
  fmt?: (n: number) => string;
  /** Totals per label, or the mean of the per-bucket averages. */
  rows: (isLocal: boolean) => "total" | "mean";
  /** 1-based series colour for a bar list. */
  color?: number;
  /** Drawn only when the source records the instrument (host resources). */
  onlyWithData?: boolean;
  /** Left out when it has nothing in the range, so a panel with data takes
   *  its place (cost with no pricing data, approvals nobody was asked for). */
  hideWhenEmpty?: boolean;
};

const per = (bucketS: number) => `per ${bucketS}s`;

export const OVERVIEW_PANELS: OverviewPanel[] = [
  {
    id: "tokens-time",
    query: "tokens",
    chart: "line",
    title: () => "Tokens over time",
    sub: (_l, _b, s) => `by token_type · ${per(s)}`,
    unit: "tokens",
    rows: () => "total",
  },
  {
    id: "cost-time",
    query: "cost",
    chart: "line",
    title: () => "Cost over time",
    sub: (_l, b, s) => (b && b.points ? `USD · ${per(s)}` : "no pricing data for the models used"),
    unit: "USD",
    fmt: fmtCost,
    rows: () => "total",
    hideWhenEmpty: true,
  },
  { id: "tokens-type", query: "tokens", chart: "bars", title: () => "Tokens by type", unit: "tokens", rows: () => "total", color: 1 },
  { id: "calls-model", query: "calls", chart: "bars", title: () => "Calls by model", unit: "calls", rows: () => "total", color: 4 },
  {
    id: "tool-duration",
    query: "tools",
    chart: "bars",
    title: (live) => (live ? "Avg tool duration" : "Tool duration (sum)"),
    sub: () => "s",
    unit: "s",
    fmt: (n: number) => fmtDurationMs(n * 1000),
    rows: (live) => (live ? "mean" : "total"),
    color: 3,
  },
  {
    id: "approvals",
    query: "approvals",
    chart: "bars",
    title: () => "Approvals by choice",
    unit: "approvals",
    rows: () => "total",
    color: 5,
    hideWhenEmpty: true,
  },
  {
    id: "tool-calls",
    query: "toolcalls",
    chart: "bars",
    title: () => "Tool calls by tool",
    unit: "calls",
    rows: () => "total",
    color: 2,
    onlyWithData: true,
    hideWhenEmpty: true,
  },
  {
    id: "call-duration",
    query: "callduration",
    chart: "bars",
    title: () => "Avg model call duration",
    sub: () => "by model",
    unit: "s",
    fmt: (n: number) => fmtDurationMs(n * 1000),
    rows: () => "mean",
    color: 4,
    onlyWithData: true,
    hideWhenEmpty: true,
  },
  {
    id: "ttfc",
    query: "ttfc",
    chart: "bars",
    title: () => "Avg time to first chunk",
    sub: () => "by model",
    unit: "s",
    fmt: (n: number) => fmtDurationMs(n * 1000),
    rows: () => "mean",
    color: 6,
    onlyWithData: true,
    hideWhenEmpty: true,
  },
  {
    id: "cpu",
    query: "cpu",
    chart: "line",
    title: () => "CPU",
    sub: () => "utilisation ratio, avg per bucket",
    unit: "ratio",
    rows: () => "mean",
    onlyWithData: true,
  },
  {
    id: "gpu",
    query: "gpu",
    chart: "line",
    title: () => "GPU",
    sub: () => "utilisation ratio, avg per bucket",
    unit: "ratio",
    rows: () => "mean",
    onlyWithData: true,
  },
];

/** A panel's one figure over the range: the total, or for an average the mean
 *  of the buckets that have data. Null when nothing was recorded. */
export function panelFigure(panel: OverviewPanel, b: Buckets | null, isLocal: boolean): number | null {
  if (!b || !b.points || !Object.keys(b.series).length) return null;
  if (panel.rows(isLocal) === "total") return seriesTotal(b);
  const vals = Object.values(b.series).flatMap((s) => s.filter((v): v is number => v != null));
  return vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : null;
}

/** The overview panels to draw once the data is in: host panels only where
 *  the source records them, and an empty `hideWhenEmpty` panel (cost with no
 *  pricing data, approvals nobody was asked for) left out so the panels that
 *  have data take its place. A panel whose query failed stays, to say so. */
export function visiblePanels(data: PanelData, errors: Partial<Record<PanelKey, unknown>>, isLocal: boolean): OverviewPanel[] {
  return OVERVIEW_PANELS.filter((p) => {
    const b = data[p.query] ?? null;
    if (errors[p.query]) return true;
    if (p.onlyWithData && !b) return false;
    return !(p.hideWhenEmpty && panelFigure(p, b, isLocal) == null);
  });
}

/** How a panel's figures read: its own formatter, else whole numbers for
 *  totals and two decimals for averages (a utilisation ratio). */
export function panelFormat(panel: OverviewPanel, isLocal: boolean): (n: number) => string {
  if (panel.fmt) return panel.fmt;
  return panel.rows(isLocal) === "mean" ? fmtAxis : (n) => fmtInt(Math.round(n));
}

// ── the overview: headline figures ─────────────────────────────────────────

export type Headline = { label: string; value: string | null; sub?: string; unknown: string; accent?: "cost" };

/** The figures above the panels: tokens, cost, model calls, tool calls and the
 *  cache-read share. A figure the source did not record is null, never 0. */
export function overviewHeadlines(panels: PanelData, isLocal: boolean): Headline[] {
  const tokens = panels.tokens || null;
  const cost = panels.cost || null;
  const calls = panels.calls || null;
  const tools = panels.tools || null;
  const toolCallsB = panels.toolcalls || null;
  const toolCalls = isLocal ? (tools ? fmtInt(tools.points) : null) : toolCallsB ? fmtInt(Math.round(seriesTotal(toolCallsB))) : null;
  const totalCost = cost && cost.points ? seriesTotal(cost) : null;
  // Cache-read share: the hermes.token.usage series carries a cacheRead token
  // type next to input; hermes.prompt_cache.tokens (when recorded) is the same fact.
  const tokenRows = totalsByLabel(tokens);
  const cacheRows = totalsByLabel(panels.cache || null);
  const cacheRead = tokenRows.find((r) => /cache/i.test(r.label))?.value ?? cacheRows.find((r) => /read|hit/i.test(r.label))?.value ?? null;
  const cacheAll = tokenRows.find((r) => r.label === "input")?.value ?? cacheRows.reduce((a, r) => a + r.value, 0);
  return [
    { label: "Tokens", value: tokens ? fmtInt(Math.round(seriesTotal(tokens))) : null, unknown: "not recorded" },
    { label: "Cost", value: totalCost != null ? fmtCost(totalCost) : null, unknown: "no pricing data", accent: "cost" },
    { label: "Model calls", value: calls ? fmtInt(Math.round(seriesTotal(calls))) : null, unknown: "not recorded" },
    {
      label: "Tool calls",
      value: toolCalls,
      unknown: "not recorded",
      sub: isLocal ? "duration points, one per call" : "from the duration histogram's count",
    },
    {
      label: "Cache read",
      value: cacheRead != null && cacheAll ? `${Math.round((cacheRead / cacheAll) * 100)}%` : null,
      sub: cacheRead != null ? `${fmtInt(Math.round(cacheRead))} of ${fmtInt(Math.round(cacheAll))} input tokens` : undefined,
      unknown: "no cache data",
    },
  ];
}

// ── the explorer ───────────────────────────────────────────────────────────

/** An instrument as the explorer lists it: name, how many points, unit. */
export function instrumentLabel(n: { name: string; otlp_name?: string; count?: number }): string {
  const u = unitOf(n.otlp_name || n.name);
  return `${n.name}${n.count != null ? ` (${n.count})` : ""}${u ? ` · ${u}` : ""}`;
}

/** What an explorer answer holds, in one line. */
export function explorerSummary(b: Buckets, instrument: string): string {
  const u = unitOf(instrument);
  const parts = [
    `${b.points} point${b.points === 1 ? "" : "s"}`,
    `${Object.keys(b.series).length} series`,
    `${b.agg} per ${b.bucketS}s`,
    u,
    b.cumulative ? "cumulative counter shown as increases" : "",
    b.instrument || "",
  ];
  return parts.filter(Boolean).join(" · ");
}
