// One trace, ready to draw, whichever source answered it. The local store
// answers `{trace, spans}` with flat spans; a backend adapter answers OTLP
// batches. Both become the same model: the header's inputs, the span tree and
// the window its log lines are searched in. Pure, shared by both UIs.
import {
  buildSpanTree,
  findRoot,
  fmtCostExact,
  fmtDurationMs,
  headerFacts,
  liveTreeFromSpans,
  LiveSpan,
  LiveTrace,
  NamedAttrs,
  statusCode,
  traceAttrs,
  TraceRow,
  TreeSpan,
} from "./lib";
import { outcomeText, turnTokensText } from "./span-model";

export type TraceDetail = {
  traceId: string;
  /** The root span's name (the row's while the detail is loading). */
  title: string;
  service: string | null;
  durationMs: number;
  /** The root span's attributes: the turn totals live here (lib.headerFacts). */
  rootAttrs: Record<string, any>;
  /** Every span as name + attributes, for the header's fallbacks and the agent breakdown. */
  named: NamedAttrs[];
  roots: TreeSpan[];
  all: TreeSpan[];
  error: boolean;
  /** The root span has not finished: name, kind and totals are provisional. */
  partial: boolean;
  /** The backend returned only the first spans of the trace. */
  truncated: boolean;
  spanCount: number | null;
  /** A link to the same trace in the backend's own UI, when the adapter knows one. */
  uiUrl: string | null;
  /** [first span start, last span end] in unix ns, for the trace's log search. */
  windowNs: [number, number];
  /** What the source answered, for the Raw view. */
  raw: any;
};

/** A live trace from `/local/traces/<id>` (`spans` null while it loads). */
export function detailFromLive(trace: LiveTrace, spans: LiveSpan[] | null): TraceDetail {
  const list = spans || [];
  const { roots, all } = liveTreeFromSpans(list);
  const root = findRoot(list) || list[0];
  const startNs = list.length ? Math.min(...list.map((s) => s.start_time_unix_nano || 0)) : trace.startNs;
  const endNs = list.length ? Math.max(...list.map((s) => s.end_time_unix_nano || s.start_time_unix_nano || 0)) : trace.endNs;
  return {
    traceId: String(trace.traceId),
    title: trace.rootName,
    service: trace.service ?? null,
    durationMs: trace.durationMs,
    rootAttrs: root?.attributes || {},
    named: list.map((s) => ({ name: s.name, attributes: s.attributes || {} })),
    roots,
    all,
    error: !!trace.error,
    partial: !!trace.partial || (list.length > 0 && !findRoot(list)),
    truncated: false,
    spanCount: list.length || null,
    uiUrl: null,
    windowNs: [startNs, endNs],
    raw: list,
  };
}

/** A backend trace from `/traces/<id>` (`detail` null while it loads): the row fills in until then. */
export function detailFromBackend(row: TraceRow, detail: any | null): TraceDetail {
  const tree = detail ? buildSpanTree(detail.batches || (detail.trace && detail.trace.batches)) : { roots: [], all: [] };
  const rootSpan = tree.roots[0] || null;
  return {
    traceId: row.traceId,
    title: rootSpan?.name || row.rootName || "—",
    service: row.service,
    durationMs: rootSpan ? rootSpan.durationMs : row.durationMs,
    rootAttrs: rootSpan ? rootSpan._attrs : traceAttrs(row.raw),
    named: tree.all.map((s) => ({ name: s.name, attributes: s._attrs })),
    roots: tree.roots,
    all: tree.all,
    error: tree.all.some((s) => statusCode(s.status) === "error") || row.error,
    partial: false,
    truncated: !!detail?.truncated,
    spanCount: detail?.span_count ?? row.spanCount,
    uiUrl: detail?.ui_url || null,
    windowNs: [
      tree.all.length ? Math.min(...tree.all.map((s) => s.startNs)) : row.startNs,
      tree.all.length ? Math.max(...tree.all.map((s) => s.endNs)) : row.endNs,
    ],
    raw: detail,
  };
}

/** A placeholder row for a trace opened by id alone (a link, a log line): no backend can search by id portably. */
export function rowForTraceId(traceId: string): TraceRow {
  return {
    traceId,
    rootName: "(by id)",
    rootKind: "other",
    service: null,
    startNs: 0,
    endNs: 0,
    durationMs: 0,
    spanCount: null,
    model: null,
    tokens: null,
    cost: null,
    error: false,
    session: null,
    partial: false,
    toolName: null,
    inPreview: null,
    outPreview: null,
    raw: { traceID: traceId },
    subagents: null,
  };
}

/** Where a trace stands: still running, failed somewhere, or finished cleanly. */
export function traceState(d: Pick<TraceDetail, "error" | "partial">): "running" | "error" | "ok" {
  return d.partial ? "running" : d.error ? "error" : "ok";
}

const STATE_TEXT = { running: "in progress", error: "error", ok: "ok" } as const;

/** A plain-text summary of a trace to paste elsewhere: what ran, how it went, what it used. */
export function traceSummaryText(d: TraceDetail): string {
  const f = headerFacts(d.rootAttrs, d.named);
  const lines = [`${d.title} · ${STATE_TEXT[traceState(d)]} · ${fmtDurationMs(d.durationMs)}`, `trace ${d.traceId}`];
  const add = (label: string, value: string | number | null | undefined) => {
    if (value != null && value !== "") lines.push(`${label}: ${value}`);
  };
  add("model", f.requestModel && f.responseModel ? `${f.requestModel} (served: ${f.responseModel})` : f.requestModel);
  add("tokens", turnTokensText(f));
  add("cost", f.cost != null ? fmtCostExact(f.cost) : f.costUnknown ? "no pricing data" : null);
  add("tools", f.tools.join(", "));
  add("outcome", outcomeText(f));
  add("session", f.session);
  add("turn", f.turn);
  add("platform", f.platform);
  add("spans", d.spanCount);
  if (d.uiUrl) lines.push(d.uiUrl);
  return lines.join("\n");
}

/** One span as the source answered it (a live span, or the OTLP span inside the batches), or null. */
export function rawSpanOf(d: Pick<TraceDetail, "raw">, spanId: string): any | null {
  const raw = d.raw;
  if (Array.isArray(raw)) return raw.find((s) => s && s.span_id === spanId) ?? null;
  const batches = raw?.batches || raw?.trace?.batches || [];
  for (const b of batches) {
    for (const ss of b.scopeSpans || b.scope_spans || b.instrumentationLibrarySpans || []) {
      const hit = (ss.spans || []).find((s: any) => (s.spanId || s.span_id) === spanId);
      if (hit) return hit;
    }
  }
  return null;
}
