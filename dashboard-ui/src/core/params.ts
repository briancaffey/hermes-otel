// Pure helpers for the search bars (#183, #281, #284): the filter shapes, how
// they map onto the local store's /local/* queries and a backend adapter's
// /traces/search, and how they round-trip through the URL (nav.ts).
// No SDK import, so the vitest suite can load it.
import { fmtAbsTime } from "./lib";
import { KIND_RULES } from "./semconv.generated";
import { contextWindow } from "./logs-lib";
import type { NavState } from "./nav-state";

export const LOCAL = "local";
/** The 1.x name of the local store source; a remembered or linked "live" means LOCAL. */
export const LEGACY_LOCAL = "live";

/** A source value as 2.0 names it ("live" from 1.x storage or links becomes LOCAL). */
export function normalizeSource(source: string | null | undefined): string {
  return !source || source === LEGACY_LOCAL ? LOCAL : source;
}

/** Append `backend=<name>` for a backend source (nothing for the local store). */
export function withBackend(params: URLSearchParams, source: string): URLSearchParams {
  if (source && source !== LOCAL) params.set("backend", source);
  return params;
}

export type TraceFilters = {
  lookback: number;
  status: "" | "ok" | "error";
  kind: string;
  tool: string;
  model: string;
  session: string;
  minDurationMs: string;
  text: string;
  traceId: string;
  // backend-only, advanced
  q: string;
  service: string;
  rootsOnly: boolean;
};

export const DEFAULT_FILTERS: TraceFilters = {
  lookback: 1,
  status: "",
  kind: "",
  tool: "",
  model: "",
  session: "",
  minDurationMs: "",
  text: "",
  traceId: "",
  q: "",
  service: "",
  rootsOnly: true,
};

export function isDefaultFilters(f: TraceFilters): boolean {
  return Object.keys(DEFAULT_FILTERS).every((k) => (DEFAULT_FILTERS as any)[k] === (f as any)[k]);
}

/** Every field cleared; the lookback and roots-only stay as they were (both bars' Clear). */
export function clearedFilters(f: TraceFilters): TraceFilters {
  return { ...DEFAULT_FILTERS, lookback: f.lookback, rootsOnly: f.rootsOnly };
}

/** The backend-only fields: the local store has no raw query, service or roots-only switch. */
export const BACKEND_ONLY_FILTERS: (keyof TraceFilters)[] = ["q", "service", "rootsOnly"];

/**
 * The fields that narrow a search, one entry each with a short label, for
 * chips and a count. The lookback is left out (it always applies), and so are
 * the backend-only fields when `backend` is false.
 */
export function activeTraceFilters(f: TraceFilters, backend: boolean): { key: keyof TraceFilters; label: string }[] {
  const out: { key: keyof TraceFilters; label: string }[] = [];
  const add = (key: keyof TraceFilters, label: string) => {
    if (backend || !BACKEND_ONLY_FILTERS.includes(key)) out.push({ key, label });
  };
  if (f.status) add("status", f.status === "error" ? "errors only" : "ok only");
  if (f.kind) add("kind", `kind ${f.kind}`);
  if (f.tool.trim()) add("tool", `tool ${f.tool.trim()}`);
  if (f.model.trim()) add("model", `model ${f.model.trim()}`);
  if (f.session.trim()) add("session", `session ${f.session.trim()}`);
  // A minimum of 0 sends nothing (liveParams / backendParams), so it is not a filter.
  if (Number(f.minDurationMs) > 0) add("minDurationMs", `≥ ${Math.floor(Number(f.minDurationMs))} ms`);
  if (f.text.trim()) add("text", `"${f.text.trim()}"`);
  if (f.traceId.trim()) add("traceId", `trace ${f.traceId.trim()}`);
  if (f.q.trim()) add("q", `query ${f.q.trim()}`);
  if (f.service.trim()) add("service", `service ${f.service.trim()}`);
  if (f.rootsOnly !== DEFAULT_FILTERS.rootsOnly) add("rootsOnly", "every matching span");
  return out;
}

/** The filters with one field back at its default. */
export function clearTraceFilter(f: TraceFilters, key: keyof TraceFilters): TraceFilters {
  return { ...f, [key]: DEFAULT_FILTERS[key] };
}

/** One lookback list for every tab (hours). */
export const LOOKBACKS: { label: string; hours: number }[] = [
  { label: "15m", hours: 0.25 },
  { label: "1h", hours: 1 },
  { label: "6h", hours: 6 },
  { label: "24h", hours: 24 },
  { label: "3d", hours: 72 },
  { label: "7d", hours: 168 },
  { label: "30d", hours: 720 },
];

/** "30d" for 720, "6h" for 6, "15m" for 0.25 (#281). */
export function lookbackLabel(hours: number): string {
  const l = LOOKBACKS.find((x) => x.hours === hours);
  if (l) return l.label;
  const round = (n: number) => String(Math.round(n * 100) / 100);
  if (hours < 1) return `${round(hours * 60)}m`;
  if (hours >= 24 && hours % 24 === 0) return `${hours / 24}d`;
  return `${round(hours)}h`;
}

export const KINDS = ["agent", "cron", "subagent", "tool", "llm", "api", "approval", "human_input", "skill", "session", "other"];
// A kind is a span-name prefix. The API takes `name_prefix` (contract §2);
// the local store takes `kind` directly. The prefixes are the generated span
// rules' (2.0 names, #728). A cron turn and a sub-agent's session span share
// their names with other turns / sessions (only `hermes.span_kind` tells them
// apart), so a backend filters them by the turn / session name.
// hermes-otel's own name is the first prefix, else the first exact name (the
// exact names after it are other instrumentations' spellings, NeMo Relay's
// OpenInference `hermes.session` and `openai.chat_completions`, #743).
const firstName = (kind: string) => {
  const rule = KIND_RULES.find((r) => r.kind === kind);
  return rule ? [...rule.prefixes, ...rule.exact][0] : undefined;
};
export const KIND_PREFIX: Record<string, string> = Object.fromEntries(
  KINDS.map((k) => [k, firstName(k === "cron" ? "agent" : k === "subagent" ? "session" : k)]).filter((e): e is [string, string] => !!e[1])
);
// ...and the same span's `hermes.span_kind`, which a backend that can filter
// on an attribute adds to the name prefix (the API's `span_kind`).
export const KIND_SPAN_KIND: Record<string, string> = { cron: "cron", subagent: "subagent" };

/** Query for /local/traces; `beforeNs` is the keyset cursor past the first page. */
export function liveParams(f: TraceFilters, limit = 50, beforeNs?: string | null): URLSearchParams {
  const p = new URLSearchParams({ lookback_hours: String(f.lookback), limit: String(limit) });
  if (f.status) p.set("status", f.status);
  if (f.kind) p.set("kind", f.kind);
  if (f.tool.trim()) p.set("tool", f.tool.trim());
  if (f.model.trim()) p.set("model", f.model.trim());
  if (f.session.trim()) p.set("session", f.session.trim());
  if (Number(f.minDurationMs) > 0) p.set("min_duration_ms", String(Math.floor(Number(f.minDurationMs))));
  if (f.text.trim()) p.set("text", f.text.trim());
  if (f.traceId.trim()) p.set("trace_id", f.traceId.trim());
  if (beforeNs && /^\d+$/.test(beforeNs)) p.set("before_ns", beforeNs);
  return p;
}

export function backendParams(f: TraceFilters, source: string, limit = 50, beforeNs?: string | null): URLSearchParams {
  const p = withBackend(new URLSearchParams({ lookback_hours: String(f.lookback), limit: String(limit) }), source);
  // A kind or tool filter matches non-root spans; widen to "any span" then.
  const rootsOnly = f.rootsOnly && !f.kind && !f.tool.trim();
  p.set("roots_only", String(rootsOnly));
  if (f.status) p.set("status", f.status);
  if (f.kind && KIND_PREFIX[f.kind]) p.set("name_prefix", KIND_PREFIX[f.kind]);
  if (f.kind && KIND_SPAN_KIND[f.kind]) p.set("span_kind", KIND_SPAN_KIND[f.kind]);
  if (f.tool.trim()) p.set("tool", f.tool.trim());
  if (f.model.trim()) p.set("model", f.model.trim());
  if (f.session.trim()) p.set("session", f.session.trim());
  if (Number(f.minDurationMs) > 0) p.set("min_duration_ms", String(Math.floor(Number(f.minDurationMs))));
  if (f.text.trim()) p.set("free_text", f.text.trim());
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.service.trim()) p.set("service", f.service.trim());
  if (beforeNs && /^\d+$/.test(beforeNs)) p.set("before_ns", beforeNs);
  return p;
}

/** The URL's view of the trace filters (missing keys fall back to the defaults). */
export function traceFiltersFromNav(nav: NavState): TraceFilters {
  const lookback = Number(nav.lookback);
  const status = nav.status === "ok" || nav.status === "error" ? nav.status : "";
  return {
    lookback: lookback > 0 ? lookback : nav.session || nav.trace ? 168 : DEFAULT_FILTERS.lookback,
    status,
    kind: nav.kind && KINDS.includes(nav.kind) ? nav.kind : "",
    tool: nav.tool || "",
    model: nav.model || "",
    session: nav.session || "",
    minDurationMs: nav.mindur && /^\d+$/.test(nav.mindur) ? nav.mindur : "",
    text: nav.text || "",
    traceId: "",
    q: nav.q || "",
    service: nav.service || "",
    rootsOnly: nav.roots !== "0",
  };
}

/** The trace filters as URL keys; an empty string clears a key (see navSearch). */
export function navFromTraceFilters(f: TraceFilters): NavState {
  return {
    status: f.status,
    kind: f.kind,
    tool: f.tool.trim(),
    model: f.model.trim(),
    session: f.session.trim(),
    mindur: Number(f.minDurationMs) > 0 ? String(Math.floor(Number(f.minDurationMs))) : "",
    text: f.text.trim(),
    q: f.q.trim(),
    service: f.service.trim(),
    roots: f.rootsOnly ? "" : "0",
    lookback: f.lookback !== DEFAULT_FILTERS.lookback ? String(f.lookback) : "",
  };
}

/** Which search fields the selected source honours (contract §1). */
export type FilterSupport = Record<string, "server" | "client" | "none">;
export const FILTER_FIELD_OF: Record<keyof TraceFilters, string> = {
  lookback: "lookback",
  status: "status_error",
  kind: "name",
  tool: "tool",
  model: "model",
  session: "session",
  minDurationMs: "min_duration",
  text: "free_text",
  traceId: "trace_id",
  q: "raw",
  service: "service",
  rootsOnly: "roots_only",
};
export function fieldSupport(support: FilterSupport | null | undefined, field: keyof TraceFilters): "server" | "client" | "none" | "unknown" {
  if (!support) return "unknown";
  const key = FILTER_FIELD_OF[field];
  const v = support[key];
  if (field === "status" && v === undefined) return support["status_ok"] ?? "unknown";
  return v ?? "unknown";
}

// ── logs tab (#186) ──────────────────────────────────────────────────────
export type LogFilters = {
  minLevel: string;
  logger: string;
  session: string;
  traceId: string;
  text: string;
  lookback: number;
  eventsOnly: boolean;
  /** one structured event name; implies eventsOnly */
  eventName: string;
  /** context window: unix ns of the line to centre on, "" = none */
  centerNs: string;
  /** half-width of the context window in seconds */
  windowS: number;
};
export const DEFAULT_LOG_FILTERS: LogFilters = {
  minLevel: "0",
  logger: "",
  session: "",
  traceId: "",
  text: "",
  lookback: 1,
  eventsOnly: false,
  eventName: "",
  centerNs: "",
  windowS: 30,
};
export const LOG_PAGE_SIZES = [100, 200, 500, 1000];
export const DEFAULT_LOG_PAGE = 200;
/** The API's `min_level` is on the Python scale; the rows show OTel names. */
export const LOG_LEVELS: { value: string; label: string; otel: number }[] = [
  { value: "0", label: "All levels", otel: 0 },
  { value: "10", label: "DEBUG+ (sev 5)", otel: 5 },
  { value: "20", label: "INFO+ (sev 9)", otel: 9 },
  { value: "30", label: "WARN+ (sev 13)", otel: 13 },
  { value: "40", label: "ERROR+ (sev 17)", otel: 17 },
];

/** The lines of one session (a line's "session" link): every other filter cleared, the lookback kept. */
export function logFiltersForSession(session: string, lookback: number): LogFilters {
  return { ...DEFAULT_LOG_FILTERS, session, lookback };
}

/** The context window around one line: every line within `windowS` seconds of it, whatever its filters. */
export function logFiltersAround(timeUnixNano: number | null | undefined, lookback: number, windowS = DEFAULT_LOG_FILTERS.windowS): LogFilters {
  return { ...DEFAULT_LOG_FILTERS, centerNs: String(timeUnixNano || ""), windowS, lookback };
}

/** Narrow the filters to one structured event (a line's event chip). */
export function logFiltersForEvent(f: LogFilters, eventName: string): LogFilters {
  return { ...f, eventName, eventsOnly: true };
}

/** Leave the context window, keeping the other filters. */
export function withoutLogContext(f: LogFilters): LogFilters {
  return { ...f, centerNs: "" };
}

export type LogFilterKey = "minLevel" | "logger" | "session" | "traceId" | "text" | "events" | "context";

/** The filters that narrow the lines (the lookback aside), one entry each, for chips and a count. */
export function activeLogFilters(f: LogFilters): { key: LogFilterKey; label: string }[] {
  const out: { key: LogFilterKey; label: string }[] = [];
  if (Number(f.minLevel) > 0) out.push({ key: "minLevel", label: LOG_LEVELS.find((l) => l.value === f.minLevel)?.label || `level ${f.minLevel}+` });
  if (f.logger.trim()) out.push({ key: "logger", label: `logger ${f.logger.trim()}` });
  if (f.session.trim()) out.push({ key: "session", label: `session ${f.session.trim()}` });
  if (f.traceId.trim()) out.push({ key: "traceId", label: `trace ${f.traceId.trim()}` });
  if (f.text.trim()) out.push({ key: "text", label: `"${f.text.trim()}"` });
  if (f.eventName.trim()) out.push({ key: "events", label: `event ${f.eventName.trim()}` });
  else if (f.eventsOnly) out.push({ key: "events", label: "events only" });
  if (f.centerNs) out.push({ key: "context", label: `±${f.windowS} s around ${fmtAbsTime(Number(f.centerNs))}` });
  return out;
}

/** The filters with one of `activeLogFilters` removed. */
export function clearLogFilter(f: LogFilters, key: LogFilterKey): LogFilters {
  switch (key) {
    case "minLevel":
      return { ...f, minLevel: DEFAULT_LOG_FILTERS.minLevel };
    case "events":
      return { ...f, eventsOnly: false, eventName: "" };
    case "context":
      return withoutLogContext(f);
    default:
      return { ...f, [key]: "" };
  }
}

/** Query for /logs/search: the filters, the page size and, past the first
 *  page, the keyset cursor (only rows strictly older than `beforeNs`). */
export function logParams(f: LogFilters, source: string, limit: number, beforeNs?: string | null): URLSearchParams {
  const p = withBackend(new URLSearchParams({ lookback_hours: String(f.lookback), limit: String(limit) }), source);
  if (Number(f.minLevel) > 0) p.set("min_level", f.minLevel);
  if (f.logger.trim()) p.set("logger", f.logger.trim());
  if (f.session.trim()) p.set("session", f.session.trim());
  if (f.traceId.trim()) p.set("trace_id", f.traceId.trim());
  if (f.text.trim()) p.set("text", f.text.trim());
  if (f.eventName.trim()) p.set("event_name", f.eventName.trim());
  else if (f.eventsOnly) p.set("events_only", "1");
  if (f.centerNs && /^\d+$/.test(f.centerNs)) {
    const { startS, endS } = contextWindow(Number(f.centerNs), f.windowS);
    p.set("start_s", String(startS));
    p.set("end_s", String(endS));
  }
  if (beforeNs && /^\d+$/.test(beforeNs)) p.set("before_ns", beforeNs);
  return p;
}

/** The URL's view of the filters (missing keys fall back to the defaults). */
export function logFiltersFromNav(nav: {
  level?: string;
  logger?: string;
  session?: string;
  trace?: string;
  text?: string;
  lookback?: string;
  events?: string;
  event?: string;
  center?: string;
  win?: string;
}): LogFilters {
  const lookback = Number(nav.lookback);
  return {
    minLevel: nav.level && /^\d+$/.test(nav.level) ? nav.level : DEFAULT_LOG_FILTERS.minLevel,
    logger: nav.logger || "",
    session: nav.session || "",
    traceId: nav.trace || "",
    text: nav.text || "",
    lookback: lookback > 0 ? lookback : DEFAULT_LOG_FILTERS.lookback,
    eventsOnly: nav.events === "1",
    eventName: nav.event || "",
    centerNs: nav.center && /^\d+$/.test(nav.center) ? nav.center : "",
    windowS: nav.win && /^\d+$/.test(nav.win) && Number(nav.win) > 0 ? Number(nav.win) : DEFAULT_LOG_FILTERS.windowS,
  };
}

/** The filters as URL keys; an empty string clears a key (see navSearch). */
export function navFromLogFilters(f: LogFilters): {
  level: string;
  logger: string;
  session: string;
  trace: string;
  text: string;
  lookback: string;
  events: string;
  event: string;
  center: string;
  win: string;
} {
  return {
    level: Number(f.minLevel) > 0 ? f.minLevel : "",
    logger: f.logger.trim(),
    session: f.session.trim(),
    trace: f.traceId.trim(),
    text: f.text.trim(),
    lookback: f.lookback !== DEFAULT_LOG_FILTERS.lookback ? String(f.lookback) : "",
    events: f.eventsOnly ? "1" : "",
    event: f.eventName.trim(),
    center: f.centerNs || "",
    win: f.centerNs && f.windowS !== DEFAULT_LOG_FILTERS.windowS ? String(f.windowS) : "",
  };
}

export function logPageSizeFromNav(size?: string): number {
  const n = Number(size);
  return LOG_PAGE_SIZES.includes(n) ? n : DEFAULT_LOG_PAGE;
}

/** The cursor stack in the URL: `before=<ns>,<ns>,…` newest page first. */
export function cursorsFromNav(before?: string): string[] {
  if (!before) return [];
  return before.split(",").filter((c) => /^\d+$/.test(c));
}
export function navFromCursors(cursors: string[]): string {
  return cursors.join(",");
}

// Keyset paging keeps a stack of `before` cursors: empty on the newest page,
// one more for each step to an older page.
/** The cursor of the page showing, or null on the newest page. */
export function cursorOf(cursors: string[]): string | null {
  return cursors.length ? cursors[cursors.length - 1] : null;
}
/** One page older; unchanged when the page said there is nothing past it. */
export function olderCursors(cursors: string[], next: string | null): string[] {
  return next ? [...cursors, next] : cursors;
}
/** One page newer. */
export function newerCursors(cursors: string[]): string[] {
  return cursors.slice(0, -1);
}

/** The shortest lookback choice that covers `hours` (the longest when none does). */
export function lookbackCovering(hours: number): number {
  return (LOOKBACKS.find((l) => l.hours >= hours) || LOOKBACKS[LOOKBACKS.length - 1]).hours;
}

/** The lookback (hours) that still reaches a session that started at `startNs`, within the longest choice. */
export function sessionLookback(startNs: number, now = Date.now()): number {
  return Math.min(720, Math.max(1, Math.ceil((now - startNs / 1e6) / 3600000) + 1));
}

// ── metrics tab (#284) ───────────────────────────────────────────────────
export const RANGES: { label: string; hours: number; bucket: number }[] = [
  { label: "15m", hours: 0.25, bucket: 15 },
  { label: "1h", hours: 1, bucket: 60 },
  { label: "6h", hours: 6, bucket: 300 },
  { label: "24h", hours: 24, bucket: 900 },
  { label: "3d", hours: 72, bucket: 3600 },
  { label: "7d", hours: 168, bucket: 3600 * 3 },
  { label: "30d", hours: 720, bucket: 3600 * 12 },
];
export const AGGS = ["sum", "count", "avg", "max", "last"];
/** The usual windows the Desktop page offers, grouped by unit (hours each). */
export const RANGE_GROUPS: { label: string; hours: number[] }[] = [
  { label: "Minutes", hours: [5 / 60, 0.25, 0.5] },
  { label: "Hours", hours: [1, 3, 6, 12, 24] },
  { label: "Days", hours: [48, 72, 168, 336, 720, 2160] },
];
export const RANGE_STEPS: number[] = RANGE_GROUPS.flatMap((g) => g.hours);
/** What a range may be: the API takes up to a year, and under a minute shows nothing useful. */
export const MIN_RANGE_HOURS = 1 / 60;
export const MAX_RANGE_HOURS = 8760;

// Bucket sizes a chart reads well in, in seconds.
const BUCKET_STEPS = [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];
/** The metrics range for any number of hours: the listed one, else a bucket size that keeps a chart near 100 points. */
export function rangeFor(hours: number): (typeof RANGES)[number] {
  const listed = RANGES.find((r) => r.hours === hours);
  if (listed) return listed;
  const want = (hours * 3600) / 100;
  return { label: lookbackLabel(hours), hours, bucket: BUCKET_STEPS.find((b) => b >= want) ?? 86400 };
}

export type ExplorerState = { range: (typeof RANGES)[number]; instrument: string; groupBy: string; agg: string };
export function explorerFromNav(nav: NavState): ExplorerState {
  const range = RANGES.find((r) => String(r.hours) === nav.range) || RANGES[1];
  return { range, instrument: nav.inst || "", groupBy: nav.group || "", agg: nav.agg && AGGS.includes(nav.agg) ? nav.agg : "sum" };
}
export function navFromExplorer(s: ExplorerState): NavState {
  return {
    range: s.range.hours !== RANGES[1].hours ? String(s.range.hours) : "",
    inst: s.instrument,
    group: s.groupBy,
    agg: s.agg !== "sum" ? s.agg : "",
  };
}
