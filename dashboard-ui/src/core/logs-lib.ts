// Pure helpers for the Logs tab (#268), shared by the dashboard and Desktop:
// severity naming and summary, time buckets for the sparkline, attribute
// grouping for the expanded row, the context window, row keys and paging notes.
/** One log record, as /local/logs and a backend's /logs/search answer it (contract §7). */
export type LogRec = {
  seq?: number;
  id?: string;
  time_unix_nano?: number;
  level?: string;
  severity_number?: number | null;
  logger?: string;
  body?: string;
  trace_id?: string | null;
  span_id?: string | null;
  session_id?: string | null;
  event_name?: string | null;
  attributes?: Record<string, unknown> | null;
};

/** Fields an event record holds instead of a body: NeMo Relay's marks keep
 *  their payload under `body.*` (OpenObserve: `body_*`), hermes-otel's events
 *  under their own keys (#747). */
const EVENT_FIELD_PREFIXES = ["body.", "body_"];
const SKIP_SUMMARY_KEYS = new Set(["event.name", "event_name", "nemo_relay.mark.name", "nemo_relay_mark_name"]);

/** The text a row shows where its body would be when the body is empty: a
 *  short `key=value` summary of the record's event fields (the `body.*`
 *  fields first, else any scalar attribute), so an event row is never blank.
 *  "" when the row has a body, or nothing to summarise. */
export function emptyBodySummary(r: LogRec, max = 120): string {
  if (r.body) return "";
  const attrs = r.attributes || {};
  const scalar = (v: unknown) => v != null && v !== "" && typeof v !== "object";
  const keys = Object.keys(attrs).filter((k) => scalar(attrs[k]) && !SKIP_SUMMARY_KEYS.has(k));
  const fields = keys.filter((k) => EVENT_FIELD_PREFIXES.some((p) => k.startsWith(p)));
  const chosen = (fields.length ? fields : keys).sort();
  const parts = chosen.map((k) => {
    const short = EVENT_FIELD_PREFIXES.reduce((name, p) => (name.startsWith(p) ? name.slice(p.length) : name), k);
    return `${short}=${String(attrs[k])}`;
  });
  const text = parts.join(" ");
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

export type Severity = "ERROR" | "WARN" | "INFO" | "DEBUG" | "OTHER";

const SEVERITY_OF: Record<string, Severity> = {
  FATAL: "ERROR",
  CRITICAL: "ERROR",
  ERROR: "ERROR",
  WARN: "WARN",
  WARNING: "WARN",
  INFO: "INFO",
  DEBUG: "DEBUG",
  TRACE: "DEBUG",
};

export function severityOf(level: string | null | undefined): Severity {
  return SEVERITY_OF[String(level || "").toUpperCase()] || "OTHER";
}

/** The level as the record spells it, upper-cased; "" when the record has none. */
export function levelName(level: string | null | undefined): string {
  return String(level || "").toUpperCase();
}

/** A stable key for a row within a page: its id or sequence, else time, logger and position. */
export function logKey(l: LogRec, index: number): string {
  return String(l.id ?? l.seq ?? `${l.time_unix_nano || 0}:${l.logger || ""}:${index}`);
}

/** The time range a page covers. Pages are newest first, so the oldest row is the last. */
export function logsSpan(rows: LogRec[]): { oldestNs: number; newestNs: number } | null {
  if (!rows.length) return null;
  return { oldestNs: rows[rows.length - 1].time_unix_nano || 0, newestNs: rows[0].time_unix_nano || 0 };
}

/** "page 3 · older page, not following": where the reader is in the keyset paging. */
export function logPageNote(page: number, paused: boolean): string {
  const parts = page > 1 ? [`page ${page}`] : [];
  parts.push(page > 1 ? "older page, not following" : paused ? "paused" : "following");
  return parts.join(" · ");
}

/** Counts per severity band plus the number of structured events, for the rows shown. */
export function severityCounts(rows: LogRec[]): { total: number; events: number; bySeverity: Record<Severity, number> } {
  const bySeverity: Record<Severity, number> = { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0, OTHER: 0 };
  let events = 0;
  for (const r of rows) {
    bySeverity[severityOf(r.level)] += 1;
    if (r.event_name) events += 1;
  }
  return { total: rows.length, events, bySeverity };
}

export type Bucket = { startNs: number; total: number; errors: number; warns: number };

/** `n` equal-width time buckets over [startNs, endNs] (or the rows' own span when
 *  not given), newest last, counting rows and the error/warn share of each. */
export function timeBuckets(rows: LogRec[], n: number, startNs?: number, endNs?: number): Bucket[] {
  const times = rows.map((r) => Number(r.time_unix_nano || 0)).filter((t) => t > 0);
  if (!n || n < 1) return [];
  const lo = startNs ?? (times.length ? Math.min(...times) : 0);
  const hi = endNs ?? (times.length ? Math.max(...times) : 0);
  if (!(hi > lo)) {
    const one: Bucket = { startNs: lo, total: 0, errors: 0, warns: 0 };
    for (const r of rows) {
      one.total += 1;
      const s = severityOf(r.level);
      if (s === "ERROR") one.errors += 1;
      else if (s === "WARN") one.warns += 1;
    }
    return [one];
  }
  const width = (hi - lo) / n;
  const out: Bucket[] = Array.from({ length: n }, (_, i) => ({ startNs: Math.round(lo + i * width), total: 0, errors: 0, warns: 0 }));
  for (const r of rows) {
    const t = Number(r.time_unix_nano || 0);
    if (!t) continue;
    let i = Math.floor((t - lo) / width);
    if (i >= n) i = n - 1;
    if (i < 0) i = 0;
    out[i].total += 1;
    const s = severityOf(r.level);
    if (s === "ERROR") out[i].errors += 1;
    else if (s === "WARN") out[i].warns += 1;
  }
  return out;
}

export type AttrGroup = { label: string; entries: [string, any][] };

const GROUP_ORDER = ["event", "hermes", "gen_ai", "exception", "code", "resource", "other"] as const;
const GROUP_LABEL: Record<(typeof GROUP_ORDER)[number], string> = {
  event: "Event",
  hermes: "Hermes",
  gen_ai: "GenAI",
  exception: "Exception",
  code: "Code location",
  resource: "Resource",
  other: "Other",
};

/** Semantic-convention prefixes of resource attributes, which backends flatten into a record's attributes. */
const RESOURCE_KEY = /^(service|host|process|os|telemetry|deployment|container|k8s|cloud)\./;

/** The expanded row's attribute table: grouped by prefix, stable order, the
 *  exception stack trace kept out (it gets its own block). With `resource`,
 *  resource attributes (service.*, host.*, ...) get their own group instead of "Other". */
export function groupLogAttributes(
  attrs: Record<string, any> | null | undefined,
  opts: { resource?: boolean } = {}
): { groups: AttrGroup[]; stacktrace: string | null } {
  const buckets: Record<string, [string, any][]> = { event: [], hermes: [], gen_ai: [], exception: [], code: [], resource: [], other: [] };
  let stacktrace: string | null = null;
  for (const [k, v] of Object.entries(attrs || {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (k === "exception.stacktrace") {
      stacktrace = String(v);
      continue;
    }
    if (k.startsWith("hermes.")) buckets.hermes.push([k, v]);
    else if (k.startsWith("gen_ai.")) buckets.gen_ai.push([k, v]);
    else if (k.startsWith("exception.")) buckets.exception.push([k, v]);
    else if (k.startsWith("code.")) buckets.code.push([k, v]);
    else if (k === "event.name" || k === "event_name") buckets.event.push([k, v]);
    else if (opts.resource && RESOURCE_KEY.test(k)) buckets.resource.push([k, v]);
    else buckets.other.push([k, v]);
  }
  return {
    groups: GROUP_ORDER.filter((g) => buckets[g].length).map((g) => ({ label: GROUP_LABEL[g], entries: buckets[g] })),
    stacktrace,
  };
}

// Attribute keys whose values are content (prompts, tool I/O): the expanded
// row shows them as a block rather than inline (#285).
const RICH_KEY =
  /^(gen_ai\.(input|output)\.messages|gen_ai\.(prompt|completion)|gen_ai\.tool\.call\.(arguments|result)|input\.value|output\.value|hermes\.tool\.(command|output)|exception\.message)$/;

/** Whether an attribute value is content to show as a block: a known content key, or a long string. */
export function isRichLogValue(key: string, value: unknown): boolean {
  return RICH_KEY.test(key) || (typeof value === "string" && value.length > 200);
}

/** `code.file.path:code.line.number` (and the function) when the record carries them. */
export function codeLocation(attrs: Record<string, any> | null | undefined): string | null {
  const a = attrs || {};
  const file = a["code.file.path"] || a["code.filepath"];
  if (!file) return null;
  const line = a["code.line.number"] ?? a["code.lineno"];
  const fn = a["code.function.name"] || a["code.function"];
  return `${String(file).split("/").slice(-2).join("/")}${line != null ? `:${line}` : ""}${fn ? ` (${fn})` : ""}`;
}

/** The ±`windowS` seconds window around a record, as whole-second unix bounds for the API. */
export function contextWindow(timeUnixNano: number, windowS: number): { startS: number; endS: number } {
  const centerS = Math.floor(Number(timeUnixNano || 0) / 1e9);
  return { startS: Math.max(0, centerS - windowS), endS: centerS + windowS + 1 };
}

/** How the record was attributed to its turn, as a short hint for the row. */
export function attributionHint(attrs: Record<string, any> | null | undefined): { text: string; title: string } | null {
  const tier = (attrs || {})["hermes.log.attribution"];
  if (!tier) return null;
  const titles: Record<string, string> = {
    context: "a span was current on the logging thread",
    session_tag: "Hermes's own session tag on the record",
    single_session: "the one session with a turn in flight",
  };
  return { text: String(tier).replace("_", " "), title: titles[String(tier)] || String(tier) };
}

/** Backends that bound time coarser than a nanosecond can hand back a row the
 *  cursor was taken from; drop exact repeats within a page defensively. A row
 *  with its own id is never merged with another. */
export function dedupe(rows: LogRec[]): LogRec[] {
  const seen = new Set<string>();
  const out: LogRec[] = [];
  for (const r of rows) {
    const k = r.id != null ? `id:${r.id}` : r.seq != null ? `seq:${r.seq}` : `${r.time_unix_nano || 0}|${r.logger || ""}|${r.body || ""}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}
