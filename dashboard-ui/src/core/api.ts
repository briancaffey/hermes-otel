// The plugin's HTTP API (hermes_otel/dashboard/plugin_api.py and local_api.py),
// as one client both UIs call. Each host supplies its own transport: the
// dashboard tab wraps the host's fetchJSON (sdk.ts), the Desktop plugin wraps
// `ctx.rest` (desktop/host.ts). Every route and every request shape is named
// here once, so a route that changes is changed in one place.
//
// The local store answers under /local/*, a backend adapter under the same
// paths without the prefix and with `backend=<name>` (contract §1).
import { rowFromBackend, rowFromLive, TraceRow } from "./lib";
import { dedupe, LogRec } from "./logs-lib";
import type { Buckets } from "./metrics-lib";
import { backendParams, LOCAL, liveParams, LogFilters, logParams, TraceFilters, withBackend } from "./params";
import type { SourceStatus } from "./sources";
import type { SettingsReport } from "./settings-lib";
import type { AboutReport } from "./about";
import type { StageSpan } from "./theater";

export type ApiParams = URLSearchParams | Record<string, string | number | boolean | null | undefined>;
/** A host's transport: GET a plugin route, answer the parsed JSON, throw on a failure. */
export type ApiFn = (path: string, params?: ApiParams) => Promise<any>;

/** `?a=1&b=2` for a route, or "" (empty and null values are left out). */
export function queryString(params?: ApiParams): string {
  let q = "";
  if (params instanceof URLSearchParams) q = params.toString();
  else if (params) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v != null && v !== "") sp.set(k, String(v));
    q = sp.toString();
  }
  return q ? `?${q}` : "";
}

/** One page of traces, whichever source answered (contract §3). */
export type TracePage = { rows: TraceRow[]; total: number | null; hasMore: boolean; nextBefore: string | null; ignored: string[] };
export const EMPTY_PAGE: TracePage = { rows: [], total: null, hasMore: false, nextBefore: null, ignored: [] };

/** One page of log records (contract §7). */
export type LogPage = { logs: LogRec[]; hasMore: boolean; nextBefore: string | null };

export type MetricName = { name: string; otlp_name?: string; count?: number };

const base = (source: string) => (source === LOCAL ? "/local" : "");
const cursor = (v: unknown): string | null => (v != null ? String(v) : null);

/** The window a trace's log lines are searched in: the trace's own span of
 *  time with five minutes of margin, or the last 30 days when it is unknown. */
export function traceLogParams(source: string, traceId: string, windowNs?: [number, number] | null, limit = 500): URLSearchParams {
  const p = withBackend(new URLSearchParams({ trace_id: traceId, limit: String(limit) }), source);
  const [startNs, endNs] = windowNs || [0, 0];
  if (startNs > 0 && endNs > 0) {
    p.set("start_s", String(Math.max(0, Math.floor(startNs / 1e9) - 300)));
    p.set("end_s", String(Math.ceil(endNs / 1e9) + 300));
  } else {
    p.set("lookback_hours", "720");
  }
  return p;
}

export function createClient(api: ApiFn) {
  return {
    /** What is configured, and what the selected backend can serve. */
    status: (source: string): Promise<SourceStatus> => api("/status", withBackend(new URLSearchParams(), source)),
    /** The effective configuration report (credentials masked unless `reveal`). */
    settings: (reveal = false): Promise<SettingsReport> => api("/settings", { reveal: reveal ? "true" : "false" }),
    about: (): Promise<AboutReport> => api("/about"),

    // ── local store ────────────────────────────────────────────────────────
    /** Whether the in-process store is on, and how much it holds. */
    liveStatus: (): Promise<any> => api("/local/status"),
    /** The newest turns of the last `lookbackHours`, unfiltered (the Live view). */
    async liveRecent(lookbackHours: number, limit: number): Promise<TraceRow[]> {
      const r = await api("/local/traces", { lookback_hours: lookbackHours, limit });
      return (r.traces || []).map(rowFromLive);
    },
    /** One page of the local store's traces for a search. */
    async liveTraces(filters: TraceFilters, limit: number, before?: string | null): Promise<TracePage> {
      const r = await api("/local/traces", liveParams(filters, limit, before));
      const rows: TraceRow[] = (r.traces || []).map(rowFromLive);
      return {
        rows,
        total: typeof r.total === "number" ? r.total : null,
        hasMore: !!r.has_more,
        nextBefore: r.next_before_ns != null ? String(r.next_before_ns) : rows.length === limit ? String(rows[rows.length - 1].startNs) : null,
        ignored: [],
      };
    },
    /** The raw live rows of one session, oldest window first as the store answers them. */
    async liveSessionTurns(filters: TraceFilters, session: string, limit = 200): Promise<any[]> {
      const r = await api("/local/traces", liveParams({ ...filters, session }, limit));
      return r.traces || [];
    },
    /** One live trace: `{trace, spans}`. */
    liveTrace: (traceId: string): Promise<any> => api(`/local/traces/${encodeURIComponent(traceId)}`),
    /** Every span running at this moment: `{live, open, now_ns}` (the theater's list of running turns). */
    localNow: (): Promise<{ live: boolean; open: StageSpan[]; now_ns: number }> => api("/local/now"),
    /** One trace as it runs: what finished after `since`, what is running, and the cursor for the next call. */
    theater: (traceId: string, since: number): Promise<{ live: boolean; spans: StageSpan[]; open: StageSpan[]; cursor: number; now_ns: number }> =>
      api(`/local/theater/${encodeURIComponent(traceId)}`, { since }),
    /** Session aggregates from the local store: `{sessions, has_more}`. */
    liveSessions: (lookbackHours: number, limit: number): Promise<any> => api("/local/sessions", { lookback_hours: lookbackHours, limit }),

    // ── backend adapters ──────────────────────────────────────────────────
    /** One page of a backend's traces for a search. */
    async searchTraces(filters: TraceFilters, source: string, limit: number, before?: string | null): Promise<TracePage> {
      const r = await api("/traces/search", backendParams(filters, source, limit, before));
      return {
        rows: (r.traces || []).map(rowFromBackend),
        total: null,
        hasMore: !!r.has_more,
        nextBefore: cursor(r.next_before_ns),
        ignored: r.ignored_filters || [],
      };
    },
    /** One backend trace in OTLP batches, with `ui_url`, `truncated`, `span_count`. */
    backendTrace: (source: string, traceId: string): Promise<any> => api(`/traces/${encodeURIComponent(traceId)}`, withBackend(new URLSearchParams(), source)),

    // ── logs ──────────────────────────────────────────────────────────────
    async logs(source: string, filters: LogFilters, limit: number, before?: string | null): Promise<LogPage> {
      const r = await api(`${base(source)}/logs/search`, logParams(filters, source, limit, before));
      return { logs: dedupe(r.logs || []), hasMore: !!r.has_more, nextBefore: cursor(r.next_before_ns) };
    },
    /** The log lines recorded during one trace. */
    async traceLogs(source: string, traceId: string, windowNs?: [number, number] | null): Promise<LogRec[]> {
      const r = await api(`${base(source)}/logs/search`, traceLogParams(source, traceId, windowNs));
      return r.logs || [];
    },
    async loggers(source: string, lookbackHours: number): Promise<any[]> {
      const r = await api(`${base(source)}/loggers`, withBackend(new URLSearchParams({ lookback_hours: String(lookbackHours) }), source));
      return r.loggers || [];
    },

    // ── metrics ───────────────────────────────────────────────────────────
    async metricNames(source: string, lookbackHours: number): Promise<MetricName[]> {
      const r = await api(`${base(source)}/metrics/names`, withBackend(new URLSearchParams({ lookback_hours: String(lookbackHours) }), source));
      return r.names || [];
    },
    metricQuery(source: string, q: { name: string; agg: string; groupBy?: string; lookbackHours: number; bucketS: number }): Promise<Buckets> {
      const p = withBackend(new URLSearchParams({ name: q.name, agg: q.agg, lookback_hours: String(q.lookbackHours), bucket_s: String(q.bucketS) }), source);
      if (q.groupBy) p.set("group_by", q.groupBy);
      return api(`${base(source)}/metrics/query`, p);
    },
  };
}

export type Client = ReturnType<typeof createClient>;
