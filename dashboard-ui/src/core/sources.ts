// What a data source is: the in-process live store or one configured backend,
// what each can serve, and which search fields it honours (contract §1).
// Pure, shared by both UIs; each UI keeps its own state hook on top.
import type { FilterSupport } from "./params";

export type BackendInfo = {
  name: string;
  type: string;
  endpoint?: string;
  supported: boolean;
  metrics: boolean;
  logs: boolean;
  /** contract §1: which search fields the adapter honours */
  filters?: FilterSupport;
};

export type SourceStatus = {
  configured: boolean;
  active: string | null;
  available: BackendInfo[];
  reason?: string;
  queryable_types?: string[];
  query_backend_pin?: string | null;
  filters?: FilterSupport;
  [k: string]: any;
};

export type Need = "traces" | "metrics" | "logs";

export function backendUsable(b: { supported: boolean; metrics: boolean; logs: boolean }, need: Need): boolean {
  if (!b.supported) return false;
  if (need === "metrics") return b.metrics;
  if (need === "logs") return b.logs;
  return true;
}

export function unusableReason(b: { supported: boolean; metrics: boolean; logs: boolean; type: string }, need: Need): string | null {
  if (!b.supported) return `no dashboard adapter for type ${b.type}`;
  if (need === "metrics" && !b.metrics) return "does not serve metrics to the tab";
  if (need === "logs" && !b.logs) return "does not serve logs to the tab";
  return null;
}

/** Whether a source can be searched for logs: the live store, or a backend whose adapter serves them. */
export function servesLogs(status: SourceStatus | null | undefined, source: string, isLive: boolean): boolean {
  if (isLive) return true;
  const entry = (status?.available || []).find((b) => b.name === source) || null;
  return !!(entry?.logs || (status?.active === source && status?.logs));
}

/** The configured backends that serve logs, by name. */
export function logSources(status: SourceStatus | null | undefined): string[] {
  return (status?.available || []).filter((b) => b.logs).map((b) => b.name);
}

/** The live store filters everything server-side except service, raw and roots-only. */
export const LIVE_FILTERS: FilterSupport = {
  service: "none",
  name: "server",
  model: "server",
  session: "server",
  tool: "server",
  min_duration: "server",
  status_error: "server",
  status_ok: "server",
  free_text: "server",
  trace_id: "server",
  raw: "none",
  roots_only: "none",
  lookback: "server",
};
