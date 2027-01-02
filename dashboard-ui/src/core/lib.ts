// Shared helpers — ported in full from the original dashboard + live-mode adds.
// Trace (backend) data is OTLP/Tempo-shaped; live data is the compact dict the
// in-process store emits. Both flow through the same rendering.

import {
  CARD_SESSION_KEYS,
  COST_KEYS,
  COST_STATUS_KEY,
  KIND_OVERRIDES,
  KIND_OVERRIDE_ATTR,
  KIND_RULES,
  MODEL_KEYS,
  OPENINFERENCE_KIND_ATTR,
  OPENINFERENCE_KIND_FALLBACK,
  TOTAL_TOKEN_KEYS,
  TURN_TOTAL_KEYS as TURN_TOTAL_KEY_LIST,
} from "./semconv.generated";

/** The turn span's name (span_names.TURN). */
export const SPAN_TURN = "hermes.turn";

// ── OTLP attribute decoding (backend traces) ─────────────────────────────
export function decodeAttrValue(v: any): any {
  if (v == null) return null;
  if (typeof v !== "object") return v;
  if ("stringValue" in v) return v.stringValue;
  if ("intValue" in v) return Number(v.intValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("boolValue" in v) return v.boolValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decodeAttrValue);
  if ("kvlistValue" in v) return attrsObject(v.kvlistValue.values);
  return JSON.stringify(v);
}
export function attrsObject(attrs: any[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const a of attrs || []) if (a && a.key) out[a.key] = decodeAttrValue(a.value);
  return out;
}

// ── formatting ───────────────────────────────────────────────────────────
export function fmtDurationMs(ms: number | null | undefined): string {
  if (ms == null) return "—";
  if (ms < 1) return `${(ms * 1000).toFixed(0)}µs`;
  if (ms < 1000) return `${ms.toFixed(ms < 10 ? 1 : 0)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(2)}s`;
  const m = Math.floor(ms / 60000);
  return `${m}m ${Math.round((ms % 60000) / 1000)}s`;
}
const TIME_FMT: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
};
const CLOCK_FMT: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false };
/** Local time as `YYYY-MM-DD HH:MM:SS` (one shape in every locale, #289). */
export function fmtAbsTime(unixNano: number): string {
  if (!unixNano) return "";
  try {
    const d = new Date(unixNano / 1e6);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  } catch {
    return "";
  }
}
/** Local clock time `HH:MM:SS` (chart axes). */
export function fmtClock(unixNano: number): string {
  if (!unixNano) return "";
  try {
    return new Date(unixNano / 1e6).toLocaleTimeString(undefined, CLOCK_FMT);
  } catch {
    return "";
  }
}
/** The browser's timezone name, shown once per page next to absolute times. */
export function localTimezone(): string {
  try {
    return Intl.DateTimeFormat(undefined, TIME_FMT).resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}
export function fmtTimeAgo(unixNano: number): string {
  if (!unixNano) return "";
  const diff = Date.now() - unixNano / 1e6;
  if (diff < 1500) return "just now";
  if (diff < 60000) return `${Math.round(diff / 1000)}s ago`;
  if (diff < 3600000) return `${Math.round(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.round(diff / 3600000)}h ago`;
  return `${Math.round(diff / 86400000)}d ago`;
}
export function fmtTokens(n: any): string | null {
  if (n == null || isNaN(Number(n))) return null;
  const num = Number(n);
  if (num >= 10000) return `${(num / 1000).toFixed(num >= 100000 ? 0 : 1)}k`;
  return num.toLocaleString("en-US");
}
/** A cost for a tile: unknown reads as an em dash, never `$0` (#280). */
export function fmtCost(usd: number | null | undefined): string {
  if (usd == null || isNaN(Number(usd))) return "—";
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}
/** A cost on a card or header: four decimals, unknown as em dash. */
export function fmtCostExact(usd: number | null | undefined): string {
  if (usd == null || isNaN(Number(usd))) return "—";
  return `$${Number(usd).toFixed(4)}`;
}
export function fmtInt(n: number | null | undefined): string {
  return n == null ? "—" : n.toLocaleString("en-US");
}
export function clip(s: any, max: number): string | null {
  if (s == null) return null;
  const str = (typeof s === "string" ? s : String(s)).replace(/\s+/g, " ").trim();
  if (!str) return null;
  return str.length <= max ? str : str.slice(0, max - 1) + "…";
}

// ── span-kind classification (drives icon + accent) ──────────────────────
export type Kind = "agent" | "llm" | "api" | "tool" | "skill" | "approval" | "human_input" | "subagent" | "session" | "cron" | "other";

// The table is generated from hermes_otel/semconv.py (#404); the vitest in
// test/semconv.test.ts replays Python's answers through this function.
export function kindOf(name: string, attrs?: Record<string, any>): Kind {
  const a = attrs || {};
  const override = a[KIND_OVERRIDE_ATTR];
  if (typeof override === "string" && KIND_OVERRIDES.includes(override)) return override as Kind;
  const n = (name || "").toLowerCase();
  for (const rule of KIND_RULES) {
    if (rule.exact.includes(n) || rule.prefixes.some((p) => n.startsWith(p))) return rule.kind as Kind;
  }
  // A name no rule knows (Relay's OpenInference tool spans are the bare tool name, #743).
  const oi = String(a[OPENINFERENCE_KIND_ATTR] ?? "").toUpperCase();
  return (OPENINFERENCE_KIND_FALLBACK[oi] as Kind) || "other";
}

// Kind colours are CSS custom properties defined in dist/style.css (with a
// light-scheme block), so SVG fills, inline styles and the `otel-c-*` text
// classes cannot drift apart and follow the host theme (#289).
export const KIND_COLOR: Record<Kind, string> = {
  agent: "var(--otel-kind-agent)",
  llm: "var(--otel-kind-llm)",
  api: "var(--otel-kind-api)",
  tool: "var(--otel-kind-tool)",
  skill: "var(--otel-kind-skill)",
  approval: "var(--otel-kind-approval)",
  human_input: "var(--otel-kind-approval)", // a wait on the person, like an approval
  subagent: "var(--otel-kind-subagent)",
  session: "var(--otel-kind-agent)",
  cron: "var(--otel-kind-cron)",
  other: "var(--otel-kind-other)",
};

/** A model call that carries an image: apart from the others by hue and by brightness, so also to a colour-blind reader. */
export const IMAGE_COLOR = "var(--otel-image)";

// ── trace-level attribute merge (backend: TraceQL select across spanSet) ──
export function traceAttrs(trace: any): Record<string, any> {
  const out: Record<string, any> = {};
  const spanSets = trace.spanSets || (trace.spanSet ? [trace.spanSet] : []);
  if (!spanSets.length) return out;
  const spans = spanSets[0].spans || [];
  const order: Partial<Record<Kind, number>> = { api: 0, tool: 1, llm: 2 };
  const priority = (s: any) => order[kindOf(s.name || "")] ?? 3;
  for (const sp of spans.slice().sort((a: any, b: any) => priority(a) - priority(b))) {
    for (const a of sp.attributes || []) {
      if (!a.key || out[a.key] != null) continue;
      const d = decodeAttrValue(a.value);
      if (d !== null && d !== undefined && d !== "") out[a.key] = d;
    }
  }
  // Turn totals live on the root: when the matched spans include both the
  // root and an api span (a free-text search on Tempo matches every span
  // whose input or output mentions the text), the api span's per-call usage
  // must not pass for the turn's total.
  const root = spans.find((s: any) => priority(s) === 3);
  if (root && spans.length > 1) {
    for (const a of root.attributes || []) {
      if (!a.key || !TURN_TOTAL_KEYS.has(a.key)) continue;
      const d = decodeAttrValue(a.value);
      if (d !== null && d !== undefined && d !== "") out[a.key] = d;
    }
  }
  return out;
}
const TURN_TOTAL_KEYS = new Set<string>(TURN_TOTAL_KEY_LIST);
// Whole-trace span count. Adapters that know it send ``spanCount``; Tempo
// sends per-service stats. ``spanSets[0].spans`` is the MATCHED spans (one
// per trace in roots-only mode), never the trace size, so it is not a
// fallback (#179): no number beats a wrong one.
export function traceSpanCount(trace: any): number | null {
  if (typeof trace.spanCount === "number" && trace.spanCount > 0) return trace.spanCount;
  if (typeof trace.span_count === "number" && trace.span_count > 0) return trace.span_count;
  if (trace.serviceStats) {
    let total = 0;
    for (const k in trace.serviceStats) total += trace.serviceStats[k].spanCount || 0;
    if (total) return total;
  }
  return null;
}

// ── input/output preview extraction (parses the messages JSON) ───────────
export function extractInputPreview(attrs: Record<string, any>): string | null {
  const raw = attrs["input.value"];
  if (raw == null) return null;
  if (typeof raw === "string") {
    const t = raw.trim();
    if (t[0] === "[" || t[0] === "{") {
      try {
        const parsed = JSON.parse(t);
        if (Array.isArray(parsed)) {
          for (let i = parsed.length - 1; i >= 0; i--) {
            const m = parsed[i];
            if (m && m.role === "user") {
              const c = m.content;
              if (typeof c === "string") return c;
              if (Array.isArray(c)) {
                const parts: string[] = [];
                for (const p of c) {
                  if (typeof p === "string") parts.push(p);
                  else if (p && typeof p.text === "string") parts.push(p.text);
                }
                if (parts.length) return parts.join(" ");
              }
              if (c != null) return JSON.stringify(c);
            }
          }
          for (const m of parsed) if (m && typeof m.content === "string") return m.content;
        }
        return t;
      } catch {
        return raw;
      }
    }
    return raw;
  }
  return String(raw);
}
export function extractOutputPreview(attrs: Record<string, any>): string | null {
  return attrs["llm.output.content"] || attrs["output.value"] || null;
}

// ── span tree (backend OTLP detail) ──────────────────────────────────────
export type TreeSpan = {
  spanId: string;
  parentSpanId: string | null;
  name: string;
  startNs: number;
  endNs: number;
  durationMs: number;
  status: any;
  _attrs: Record<string, any>;
  children: TreeSpan[];
  /** a short note the waterfall shows after the name: the call role of a
   *  collapsed logical call, or "attempt 2 of 3" (#744) */
  note?: string;
  /** the logical call this row stands for, when it was collapsed into its one attempt */
  collapsedFrom?: string;
};

/** A logical model call (span_names.LOGICAL_LLM_CALL). */
export const SPAN_LOGICAL_CALL = "hermes.logical_llm_call";

/** The tree the waterfall draws (#744): a logical model call with a single
 *  attempt is that attempt, one row (the call's role kept on it as a note),
 *  and a logical call with several attempts keeps its row, its attempts
 *  numbered. Spans keep their ids; nothing else changes. */
export function collapseSingleAttempts(roots: TreeSpan[]): TreeSpan[] {
  const walk = (n: TreeSpan): TreeSpan => {
    const kids = n.children.map(walk);
    if (n.name === SPAN_LOGICAL_CALL) {
      const attempts = kids.filter((k) => kindOf(k.name, k._attrs) === "api");
      const role = n._attrs["hermes.call_role"];
      if (kids.length === 1 && attempts.length === 1) {
        const only = attempts[0];
        const attrs = role != null && only._attrs["hermes.call_role"] == null ? { ...only._attrs, "hermes.call_role": role } : only._attrs;
        return { ...only, parentSpanId: n.parentSpanId, _attrs: attrs, note: role != null ? String(role) : only.note, collapsedFrom: n.spanId };
      }
      if (attempts.length > 1) {
        const numbered = kids.map((k) => {
          const i = attempts.indexOf(k);
          return i < 0 ? k : { ...k, note: `attempt ${i + 1} of ${attempts.length}` };
        });
        return { ...n, children: numbered, note: `${attempts.length} attempts${role != null ? ` · ${role}` : ""}` };
      }
    }
    return { ...n, children: betweenAttempts(kids) };
  };
  return roots.map(walk);
}

const isHelperCall = (s: TreeSpan) => String(s._attrs["hermes.call_role"] ?? "").startsWith("auxiliary");

/** A helper call made between two attempts of a retried model call is shown
 *  inside that call, in time order with its attempts. Hermes records it beside
 *  the call (the summary a compaction writes after a context-overflow error is
 *  the usual one), which lists the retry above the work it waited for. */
function betweenAttempts(kids: TreeSpan[]): TreeSpan[] {
  const retried = kids.filter((k) => k.name === SPAN_LOGICAL_CALL && k.children.filter((c) => kindOf(c.name, c._attrs) === "api").length > 1);
  if (!retried.length) return kids;
  const home = new Map<TreeSpan, TreeSpan[]>();
  const rest: TreeSpan[] = [];
  for (const k of kids) {
    const into = isHelperCall(k)
      ? retried.find((r) => {
          const attempts = r.children.filter((c) => kindOf(c.name, c._attrs) === "api");
          return attempts.some((a, i) => i + 1 < attempts.length && k.startNs >= a.endNs && k.endNs > 0 && k.endNs <= attempts[i + 1].startNs);
        })
      : undefined;
    if (into) home.set(into, [...(home.get(into) ?? []), k]);
    else rest.push(k);
  }
  return rest.map((k) => {
    const more = home.get(k);
    return more ? { ...k, children: [...k.children, ...more].sort((a, b) => a.startNs - b.startNs) } : k;
  });
}

export function buildSpanTree(batches: any[]): { roots: TreeSpan[]; all: TreeSpan[] } {
  if (!batches || !batches.length) return { roots: [], all: [] };
  const all: TreeSpan[] = [];
  for (const b of batches) {
    const scopeSpans = b.scopeSpans || b.scope_spans || b.instrumentationLibrarySpans || [];
    for (const ss of scopeSpans) {
      for (const span of ss.spans || []) {
        const startNs = Number(span.startTimeUnixNano || span.start_time_unix_nano || 0);
        const endNs = Number(span.endTimeUnixNano || span.end_time_unix_nano || 0);
        all.push({
          spanId: span.spanId || span.span_id,
          parentSpanId: span.parentSpanId || span.parent_span_id || null,
          name: span.name,
          startNs,
          endNs,
          durationMs: endNs && startNs ? (endNs - startNs) / 1e6 : 0,
          status: span.status || null,
          _attrs: attrsObject(span.attributes),
          children: [],
        });
      }
    }
  }
  return linkTree(all);
}
/** Parent/child links from a flat list; orphans become roots, siblings sort by start. */
export function linkTree(all: TreeSpan[]): { roots: TreeSpan[]; all: TreeSpan[] } {
  const byId: Record<string, TreeSpan> = {};
  all.forEach((s) => (byId[s.spanId] = s));
  const roots: TreeSpan[] = [];
  all.forEach((s) => {
    if (s.parentSpanId && byId[s.parentSpanId]) byId[s.parentSpanId].children.push(s);
    else roots.push(s);
  });
  const sortRec = (list: TreeSpan[]) => {
    list.sort((a, b) => a.startNs - b.startNs);
    list.forEach((n) => sortRec(n.children));
  };
  sortRec(roots);
  return { roots, all };
}
export function flatten(roots: TreeSpan[]): { span: TreeSpan; depth: number }[] {
  const out: { span: TreeSpan; depth: number }[] = [];
  const walk = (n: TreeSpan, depth: number) => {
    out.push({ span: n, depth });
    n.children.forEach((c) => walk(c, depth + 1));
  };
  roots.forEach((r) => walk(r, 0));
  return out;
}
export function statusCode(status: any): "ok" | "error" | null {
  if (!status) return null;
  const code = status.code ?? status.statusCode;
  if (code === 2 || code === "STATUS_CODE_ERROR" || status === "ERROR") return "error";
  if (code === 1 || code === "STATUS_CODE_OK" || status === "OK") return "ok";
  return null;
}

// ── local-store span helpers (compact dict shape) ─────────────────────────
export type LiveSpan = {
  trace_id: string;
  span_id: string;
  parent_span_id: string | null;
  name: string;
  start_time_unix_nano: number;
  end_time_unix_nano: number;
  duration_ms: number | null;
  status: string;
  attributes: Record<string, any>;
  seq: number;
};
// First non-empty value of the keys, in order (``semconv.first`` in Python).
export function firstAttr(a: Record<string, any>, keys: readonly string[]): any {
  for (const k of keys) {
    const v = a[k];
    if (v !== null && v !== undefined && v !== "") return v;
  }
  return null;
}

export function attrNum(a: Record<string, any>, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = a[k];
    if (typeof v === "number") return v;
    if (typeof v === "string" && v.trim() && !isNaN(Number(v))) return Number(v);
  }
  return null;
}
export const liveTokens = (s: LiveSpan) => attrNum(s.attributes, "gen_ai.usage.total_tokens", "llm.token_count.total");
export const liveCost = (s: LiveSpan) => attrNum(s.attributes, "hermes.cost.usage");
// The requested model is the one shown everywhere (cards, header, metrics);
// the response model appears next to it in the header when it differs (#185).
export const liveModel = (s: LiveSpan) =>
  s.attributes["gen_ai.request.model"] || s.attributes["llm.model_name"] || s.attributes["gen_ai.response.model"] || null;
export const sessionOf = (s: LiveSpan) => s.attributes["hermes.session_id"] || s.attributes["session_id"] || s.attributes["session.id"] || null;

/** The root of a flat span list: the first span whose parent is absent, else null (a trace still in flight). */
export function findRoot<T extends { span_id?: string; spanId?: string; parent_span_id?: string | null; parentSpanId?: string | null }>(spans: T[]): T | null {
  const ids = new Set(spans.map((s) => s.span_id ?? s.spanId));
  return spans.find((s) => !(s.parent_span_id ?? s.parentSpanId) || !ids.has((s.parent_span_id ?? s.parentSpanId) as string)) || null;
}

// ── assemble TRACES from flat live spans (so the local store powers a real ──
// trace browser + waterfall, no external backend needed) ──────────────────
// One trace-list row. Built in the browser from buffered spans
// (groupLiveTraces, which fills root/spans) or returned by the local store's
// /local/traces query (#184), where the spans come later from /local/traces/{id}.
export type LiveTrace = {
  traceId: string;
  root?: LiveSpan;
  rootName: string;
  rootKind: Kind;
  service: string;
  startNs: number;
  endNs: number;
  durationMs: number;
  spanCount: number;
  model: string | null;
  tokens: number | null;
  cost: number | null;
  error: boolean;
  session: string | null;
  spans?: LiveSpan[];
  turn?: number | null;
  platform?: string | null;
  /** contract §4/§8: the root span has not finished yet */
  partial?: boolean;
  /** a turn Hermes ran on its own, such as the background memory and skill review */
  fork?: boolean;
  /** the turn's top-level delegations (#447); set only when the root carries the turn's own totals */
  subagents?: SubagentTotals | null;
  /** the start of the root span's input and output, when content capture recorded them */
  input?: string | null;
  output?: string | null;
};

/** What a turn's top-level delegations cost (#447): the parent's root keeps only its own calls. */
export type SubagentTotals = { count: number; tokens: number | null; calls: number | null; cost: number | null };

/** One row shape for the trace list, whatever the source (#281). */
export type TraceRow = {
  traceId: string;
  rootName: string;
  rootKind: Kind;
  service: string | null;
  startNs: number;
  endNs: number;
  durationMs: number;
  spanCount: number | null;
  model: string | null;
  tokens: number | null;
  cost: number | null;
  error: boolean;
  session: string | null;
  partial: boolean;
  /** a turn Hermes ran on its own (live rows only) */
  background?: boolean;
  /** its root never came and nothing reports it as running: its process went away (Live only) */
  lost?: boolean;
  toolName: string | null;
  inPreview: string | null;
  outPreview: string | null;
  /** the source's own record, for the detail view */
  raw: any;
  /** live rows only: the delegations next to the turn's own figures (#447) */
  subagents: SubagentTotals | null;
};

export function rowFromLive(t: LiveTrace): TraceRow {
  return {
    traceId: String(t.traceId),
    rootName: t.rootName,
    rootKind: t.rootKind || kindOf(t.rootName),
    service: t.service || null,
    startNs: t.startNs,
    endNs: t.endNs || t.startNs,
    durationMs: t.durationMs,
    spanCount: t.spanCount ?? null,
    model: t.model,
    tokens: t.tokens,
    cost: t.cost,
    error: !!t.error,
    session: t.session,
    partial: !!t.partial,
    background: !!t.fork,
    toolName: null,
    inPreview: clip(t.input != null ? extractInputPreview({ "input.value": t.input }) : null, 140),
    outPreview: clip(t.output, 140),
    raw: t,
    subagents: t.subagents || null,
  };
}

export function rowFromBackend(t: any): TraceRow {
  const attrs = traceAttrs(t);
  const startNs = t.startTimeUnixNano ? Number(t.startTimeUnixNano) : 0;
  const durationMs = Number(t.durationMs || 0);
  const name = t.rootTraceName || "";
  return {
    traceId: String(t.traceID || t.traceId || ""),
    rootName: name || "—",
    rootKind: kindOf(name, attrs),
    service: t.rootServiceName || null,
    startNs,
    endNs: startNs + durationMs * 1e6,
    durationMs,
    spanCount: traceSpanCount(t),
    model: firstAttr(attrs, MODEL_KEYS),
    tokens: attrNum(attrs, ...TOTAL_TOKEN_KEYS),
    cost: attrNum(attrs, ...COST_KEYS),
    error: attrs["status"] === "error" || !!attrs["error.type"],
    session: sessionOfCard(t),
    partial: false,
    toolName: attrs["tool.name"] ? String(attrs["tool.name"]) : null,
    inPreview: clip(extractInputPreview(attrs), 140),
    outPreview: clip(extractOutputPreview(attrs), 140),
    raw: t,
    // A backend card is the root alone; the split needs the spans (trace detail).
    subagents: null,
  };
}

// ── sessions: group trace rows by session id (#187) ──────────────────────
export type SessionRow = {
  session: string;
  turns: number;
  spans: number | null;
  errors: number;
  tokens: number | null;
  cost: number | null;
  toolCalls: number | null;
  startNs: number;
  endNs: number;
  model: string | null;
  platform: string | null;
  traceIds: string[];
  /** live sessions: tokens of the turns' top-level delegations, on top of `tokens` (#447) */
  subagentTokens?: number | null;
  /** no span carried a session id: the row is one trace, keyed by its trace id (#745) */
  fromTrace?: boolean;
};

// Session id of a BACKEND card (adapters put it on the card attributes).
export function sessionOfCard(trace: any): string | null {
  const a = traceAttrs(trace);
  const sid = firstAttr(a, CARD_SESSION_KEYS);
  return sid == null ? null : String(sid);
}

// Group backend search results client-side. Tokens/cost come from each card's
// root attributes (already the turn's totals), so nothing is counted twice.
// A card with no session id (NeMo Relay's spans carry none, #745) is a session
// of its own, keyed by its trace id and marked `fromTrace` so the view can say
// so. A card's turns are the session span's hermes.session.turn_count (with
// trace_scope: session one trace holds every turn), else one.
// Mirrors sessions_from_rows in hermes_otel/query_sources.py.
export function groupBySession(traces: any[]): SessionRow[] {
  const by: Record<string, SessionRow> = {};
  for (const t of traces) {
    const tid = String(t.traceID || t.traceId || "");
    const sid = sessionOfCard(t) || tid;
    if (!sid) continue;
    const a = traceAttrs(t);
    const start = Number(t.startTimeUnixNano || 0);
    const end = start + Number(t.durationMs || 0) * 1e6;
    const tok = attrNum(a, "gen_ai.usage.total_tokens", "llm.token_count.total");
    const cost = attrNum(a, "hermes.cost.usage");
    const spanCount = traceSpanCount(t);
    const row = (by[sid] ||= {
      session: sid,
      turns: 0,
      spans: 0,
      errors: 0,
      tokens: null,
      cost: null,
      toolCalls: null,
      startNs: start,
      endNs: end,
      model: a["llm.model_name"] || a["gen_ai.request.model"] || null,
      platform: a["hermes.platform"] || null,
      traceIds: [],
      fromTrace: sid === tid && !sessionOfCard(t),
    });
    row.turns += attrNum(a, "hermes.session.turn_count") || 1;
    row.spans = spanCount == null || row.spans == null ? null : row.spans + spanCount;
    if (a["status"] === "error" || a["error.type"]) row.errors += 1;
    if (tok != null) row.tokens = (row.tokens || 0) + tok;
    if (cost != null) row.cost = (row.cost || 0) + cost;
    row.startNs = Math.min(row.startNs, start);
    row.endNs = Math.max(row.endNs, end);
    row.traceIds.push(t.traceID || t.traceId);
  }
  return Object.values(by).sort((x, y) => y.endNs - x.endNs);
}

// Token and cost totals for ONE trace. The root (the session span since 2.0)
// and its turn carry the totals and every model call (``chat <model>``, or a
// span another instrumentation names its own way, kind "api") carries its own,
// so summing all spans counted each call more than once (#178). Use the root's
// figure, else the turn's; when neither has one (NeMo Relay writes 0 on its
// session span and sums nothing, #742; a trace in flight) sum the model calls.
// The same rule serves the header (#283): `sumApiSpans` is the one fallback.
// Mirrors trace_totals in hermes_otel/local_summary.py.
export type NamedAttrs = { name: string; attributes: Record<string, any> };
export function sumApiSpans(spans: NamedAttrs[], ...keys: string[]): number | null {
  let sum = 0;
  let seen = false;
  for (const s of spans) {
    if (kindOf(s.name || "", s.attributes) !== "api") continue;
    // Auxiliary attempts (#389) are reported on the root as
    // hermes.turn.auxiliary.*, never inside the turn's totals.
    if ((s.attributes || {})["hermes.query_source"] === "auxiliary") continue;
    const v = attrNum(s.attributes || {}, ...keys);
    if (v != null) {
      sum += v;
      seen = true;
    }
  }
  return seen ? sum : null;
}
/** A roll-up a span carries, or null: zero is no roll-up (Relay's session span, #742). */
export function rollup(v: number | null): number | null {
  return v ? v : null;
}
/** The turn a 2.0 root's card reads: its first hermes.turn child. */
function cardTurn(spans: LiveSpan[], root: LiveSpan | null): LiveSpan | null {
  if (!root || root.name === SPAN_TURN) return null;
  const turns = spans.filter((s) => s.name === SPAN_TURN && s.parent_span_id === root.span_id);
  turns.sort((x, y) => (x.start_time_unix_nano || 0) - (y.start_time_unix_nano || 0));
  return turns[0] || null;
}
export function traceTotals(spans: LiveSpan[]): { tokens: number | null; cost: number | null } {
  const root = findRoot(spans);
  const holders = [root, cardTurn(spans, root)].filter((h): h is LiveSpan => h != null);
  const named = spans.map((s) => ({ name: s.name, attributes: s.attributes }));
  const pick = (keys: string[], get: (s: LiveSpan) => number | null): number | null => {
    for (const h of holders) {
      const v = rollup(get(h));
      if (v != null) return v;
    }
    const summed = sumApiSpans(named, ...keys);
    if (summed != null) return summed;
    // A real zero (a turn that made no call) stays zero.
    for (const h of holders) {
      const v = get(h);
      if (v != null) return v;
    }
    return null;
  };
  // A root that reports a cost status without an amount (unknown, included or
  // partial pricing) means "no total": never fall back to a subtotal (#252).
  const noCostTotal = holders.some((h) => h.attributes[COST_STATUS_KEY] != null && liveCost(h) == null);
  return { tokens: pick([...TOTAL_TOKEN_KEYS], liveTokens), cost: noCostTotal ? null : pick([...COST_KEYS], liveCost) };
}

export function groupLiveTraces(spans: LiveSpan[]): LiveTrace[] {
  const byTrace: Record<string, LiveSpan[]> = {};
  for (const s of spans) (byTrace[s.trace_id] ||= []).push(s);
  const out: LiveTrace[] = [];
  for (const tid in byTrace) {
    const ss = byTrace[tid];
    const found = findRoot(ss);
    const root = found || ss[0];
    const startNs = Math.min(...ss.map((s) => s.start_time_unix_nano || 0));
    const endNs = Math.max(...ss.map((s) => s.end_time_unix_nano || s.start_time_unix_nano || 0));
    const totals = traceTotals(ss);
    let model: string | null = null;
    let error = false;
    for (const s of ss) {
      if (!model) model = liveModel(s);
      if (s.status === "ERROR") error = true;
    }
    out.push({
      traceId: tid,
      root,
      rootName: root.name,
      rootKind: kindOf(root.name, root.attributes),
      service: root.attributes["service.name"] || "hermes",
      startNs,
      endNs,
      durationMs: (endNs - startNs) / 1e6,
      spanCount: ss.length,
      model,
      tokens: totals.tokens,
      cost: totals.cost,
      error,
      session: sessionOf(root),
      spans: ss,
      partial: !found,
    });
  }
  return out.sort((a, b) => b.startNs - a.startNs);
}

// MCP connection traffic (issue #62). The MCP SDK records a one-span trace for
// every request Hermes sends a server outside a turn: the keep-alive `ping`
// (dropped before export by default, suppress_mcp_ping_spans), the handshake
// (`initialize`, or `server/discover` on the newer protocol, repeated on every
// reconnect) and the `tools/list` that follows it or stands in for a ping.
// None of them is a turn, so the turn lists hide them unless asked. They are
// matched as root spans only, so the same request inside a turn is untouched,
// and a failed one is never hidden.
export const MCP_TRAFFIC_NAMES = ["MCP send ping", "MCP send initialize", "MCP send server/discover", "MCP send tools/list"];
export function isMcpTraffic(rootName: string | null | undefined, error: boolean): boolean {
  return !error && !!rootName && MCP_TRAFFIC_NAMES.includes(rootName);
}

// Live spans → the same TreeSpan shape the backend waterfall renders.
export function liveTreeFromSpans(spans: LiveSpan[]): { roots: TreeSpan[]; all: TreeSpan[] } {
  const all: TreeSpan[] = spans.map((s) => ({
    spanId: s.span_id,
    parentSpanId: s.parent_span_id || null,
    name: s.name,
    startNs: s.start_time_unix_nano || 0,
    endNs: s.end_time_unix_nano || s.start_time_unix_nano || 0,
    durationMs: s.duration_ms || 0,
    status: s.status === "ERROR" ? { code: 2 } : null,
    _attrs: s.attributes || {},
    children: [],
  }));
  return linkTree(all);
}

// ── trace detail helpers (#185) ──────────────────────────────────────────

// The duplicate conventions the plugin emits for one fact. The first key
// present is shown; the others are folded under it in "all attributes".
const DUPLICATE_GROUPS: string[][] = [
  ["gen_ai.request.model", "llm.model_name"],
  ["gen_ai.usage.input_tokens", "llm.token_count.prompt"],
  ["gen_ai.usage.output_tokens", "llm.token_count.completion"],
  ["gen_ai.usage.total_tokens", "llm.token_count.total"],
  ["gen_ai.usage.reasoning.output_tokens", "llm.token_count.completion_details.reasoning"],
  ["gen_ai.usage.cache_read.input_tokens", "gen_ai.usage.cache_read_input_tokens", "llm.token_count.prompt_details.cache_read"],
  ["gen_ai.provider.name", "gen_ai.system", "llm.provider"],
  ["hermes.session_id", "session.id", "session_id", "gen_ai.conversation.id", "wandb.thread_id"],
  ["openinference.span.kind", "traceloop.span.kind"],
];

export type AttrGroup = { prefix: string; entries: { key: string; value: any; aliases: string[] }[] };

// Attributes grouped by prefix (gen_ai, llm, hermes, tool, …), duplicate
// conventions folded, long content keys left to the summary.
export function groupAttrs(attrs: Record<string, any>): AttrGroup[] {
  const folded = new Set<string>();
  const alias: Record<string, string[]> = {};
  for (const grp of DUPLICATE_GROUPS) {
    const present = grp.filter((k) => attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== "");
    if (present.length > 1) {
      alias[present[0]] = present.slice(1);
      present.slice(1).forEach((k) => folded.add(k));
    }
  }
  const groups: Record<string, AttrGroup> = {};
  for (const key of Object.keys(attrs).sort()) {
    if (folded.has(key)) continue;
    const prefix = key.includes(".") ? key.split(".")[0] : "other";
    (groups[prefix] ||= { prefix, entries: [] }).entries.push({ key, value: attrs[key], aliases: alias[key] || [] });
  }
  const order = ["hermes", "gen_ai", "llm", "tool", "input", "output", "session", "openinference"];
  return Object.values(groups).sort((a, b) => {
    const ia = order.indexOf(a.prefix);
    const ib = order.indexOf(b.prefix);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.prefix.localeCompare(b.prefix);
  });
}

export type HeaderFacts = {
  requestModel: string | null;
  responseModel: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  cacheReadTokens: number | null;
  totalTokens: number | null;
  cost: number | null;
  /** true when the root says a cost status without an amount (#252): show "no pricing data", not a subtotal */
  costUnknown: boolean;
  tools: string[];
  exitReason: string | null;
  finalStatus: string | null;
  session: string | null;
  turn: number | null;
  platform: string | null;
  /** images a model looked at for this turn; null when there were none */
  images: number | null;
};

// Facts for the trace header, read from the ROOT span's attributes (the
// turn's totals live there), with the model calls (kind "api") as the
// fallback for tokens and cost when the root has no roll-up: none, or NeMo
// Relay's 0 (#283, #742).
export function headerFacts(root: Record<string, any>, spans: NamedAttrs[] = []): HeaderFacts {
  const a = root || {};
  const num = (...keys: string[]) => attrNum(a, ...keys);
  let totalTokens = rollup(num("gen_ai.usage.total_tokens", "llm.token_count.total"));
  let inputTokens = rollup(num("gen_ai.usage.input_tokens", "llm.token_count.prompt"));
  let outputTokens = rollup(num("gen_ai.usage.output_tokens", "llm.token_count.completion"));
  if (totalTokens == null) {
    const t = sumApiSpans(spans, "gen_ai.usage.total_tokens", "llm.token_count.total");
    if (t != null) {
      totalTokens = t;
      inputTokens = inputTokens ?? sumApiSpans(spans, "gen_ai.usage.input_tokens", "llm.token_count.prompt");
      outputTokens = outputTokens ?? sumApiSpans(spans, "gen_ai.usage.output_tokens", "llm.token_count.completion");
    } else {
      totalTokens = num("gen_ai.usage.total_tokens", "llm.token_count.total");
    }
  }
  const costUnknown = a["hermes.cost.status"] != null && num("hermes.cost.usage") == null;
  const cost = costUnknown ? null : (num("hermes.cost.usage") ?? sumApiSpans(spans, "hermes.cost.usage"));
  const toolsRaw = a["hermes.turn.tools"];
  let tools: string[] = [];
  if (Array.isArray(toolsRaw)) tools = toolsRaw.map(String);
  else if (typeof toolsRaw === "string" && toolsRaw.trim()) {
    try {
      const parsed = JSON.parse(toolsRaw);
      tools = Array.isArray(parsed)
        ? parsed.map(String)
        : toolsRaw
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
    } catch {
      tools = toolsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  // The session root names no model (2.0 and NeMo Relay): the first model call does (#742).
  const firstCall =
    a["gen_ai.request.model"] || a["llm.model_name"]
      ? null
      : spans.find((s) => kindOf(s.name || "", s.attributes) === "api" && firstAttr(s.attributes || {}, MODEL_KEYS));
  const requestModel = a["gen_ai.request.model"] || a["llm.model_name"] || (firstCall ? String(firstAttr(firstCall.attributes, MODEL_KEYS)) : null);
  const responseModel = a["gen_ai.response.model"] || null;
  return {
    requestModel,
    responseModel: responseModel && responseModel !== requestModel ? responseModel : null,
    inputTokens,
    outputTokens,
    reasoningTokens: num("gen_ai.usage.reasoning.output_tokens", "llm.token_count.completion_details.reasoning"),
    cacheReadTokens: num("gen_ai.usage.cache_read.input_tokens", "gen_ai.usage.cache_read_input_tokens", "llm.token_count.prompt_details.cache_read"),
    totalTokens,
    cost,
    costUnknown,
    tools,
    exitReason: a["hermes.turn.exit_reason"] || null,
    finalStatus: a["hermes.turn.final_status"] || null,
    session: a["hermes.session_id"] || a["session.id"] || a["session_id"] || null,
    turn: num("hermes.turn.number"),
    platform: a["hermes.platform"] || null,
    images: num("hermes.turn.image_count"),
  };
}

// ── cost and tokens per agent (#447) ─────────────────────────────────────
// The parent's root keeps only the parent's own calls; each delegation span
// carries its child's WHOLE subtree (hermes.subagent.usage.* / cost.*). The
// run is the root plus the top-level delegations, never the root plus every
// span (#178). A delegation is nested when its parent session is another
// delegation's child session. Mirrors local_summary.top_level_subagents.
export function topLevelSubagents(spans: NamedAttrs[]): NamedAttrs[] {
  const subs = spans.filter((s) => kindOf(s.name || "", s.attributes) === "subagent");
  const children = new Set(
    subs
      .map((s) => s.attributes?.["hermes.subagent.child_session_id"])
      .filter((v) => v != null && v !== "")
      .map(String)
  );
  return subs.filter((s) => !children.has(String(s.attributes?.["hermes.subagent.parent_session_id"] ?? "")));
}

export type AgentRow = {
  /** "main" for the turn's own loop, else the delegation's role */
  label: string;
  main: boolean;
  model: string | null;
  tokens: number | null;
  calls: number | null;
  cost: number | null;
  error: boolean;
};
export type AgentBreakdown = { rows: AgentRow[]; total: { tokens: number | null; calls: number | null; cost: number | null } };

// hooks/subagent.py _SUBAGENT_ERROR_STATUSES: the child statuses the plugin marks ERROR (#392)
const SUBAGENT_ERROR_STATUSES = new Set(["error", "errored", "failed", "failure", "cancelled", "canceled", "timeout", "timed_out", "stalled"]);

const sumKnown = (vals: (number | null)[]): number | null => {
  const known = vals.filter((v): v is number => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

/** One row for the turn's own calls and one per top-level delegation, or null
 *  when the turn delegated nothing. The cost total is an amount only when every
 *  row has one (the turn root's pricing rule), never a partial sum. */
export function agentBreakdown(rootAttrs: Record<string, any>, spans: NamedAttrs[]): AgentBreakdown | null {
  const top = topLevelSubagents(spans);
  if (!top.length) return null;
  const f = headerFacts(rootAttrs, spans);
  const main: AgentRow = {
    label: "main",
    main: true,
    model: f.requestModel,
    tokens: f.totalTokens,
    calls: attrNum(rootAttrs || {}, "hermes.turn.api_call_count"),
    cost: f.cost,
    error: false,
  };
  const subs: AgentRow[] = top.map((s) => {
    const a = s.attributes || {};
    const role = a["hermes.subagent.role"] || a["gen_ai.agent.name"] || "";
    return {
      label: role ? String(role) : "subagent",
      main: false,
      model: a["gen_ai.request.model"] || null,
      tokens: attrNum(a, "hermes.subagent.usage.total_tokens"),
      calls: attrNum(a, "hermes.subagent.api_call_count"),
      cost: attrNum(a, "hermes.subagent.cost.usage"),
      error: SUBAGENT_ERROR_STATUSES.has(String(a["hermes.subagent.status"] || "").toLowerCase()),
    };
  });
  const rows = [main, ...subs];
  return {
    rows,
    total: {
      tokens: sumKnown(rows.map((r) => r.tokens)),
      calls: sumKnown(rows.map((r) => r.calls)),
      cost: rows.every((r) => r.cost != null) ? sumKnown(rows.map((r) => r.cost)) : null,
    },
  };
}

// Name segments that hold an underscore of their own; every other underscore
// in a Prometheus-style name was a dot.
const UNDERSCORE_SEGMENTS = ["gen_ai", "prompt_cache", "execute_tool", "time_to_first_chunk"];

/** A Prometheus-style metric name (gen_ai_execute_tool_duration_seconds_sum)
 *  as the OTLP name the plugin emits (gen_ai.execute_tool.duration). OTLP
 *  names pass through (a dotted ``.count`` can be a real instrument,
 *  ``hermes.session.count``; SigNoz's histogram parts are told apart by the
 *  catalogue, see resolveInstrument). The server sends ``otlp_name`` for its
 *  own catalogue; this is the fallback. */
export function metricOtlpName(n: string): string {
  if (n.includes(".")) return n;
  const base = n.replace(/_(sum|count|bucket|total)$/, "").replace(/_(milliseconds|seconds|bytes|ratio|percent|watts)$/, "");
  const toks = base.split("_");
  const out: string[] = [];
  for (let i = 0; i < toks.length;) {
    const seg = UNDERSCORE_SEGMENTS.find((s) => toks.slice(i, i + s.split("_").length).join("_") === s);
    out.push(seg || toks[i]);
    i += seg ? seg.split("_").length : 1;
  }
  return out.join(".");
}
