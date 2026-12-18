// What a data source is: the in-process local store or one configured backend,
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
  /** 2.0: whether the readers may read traces from it (its mode reads them); absent = yes */
  traces?: boolean;
  /** 2.0: read_write | write_only | read_only | mixed | off */
  mode?: string;
  /** 2.0: the mode per signal */
  modes?: Partial<Record<"traces" | "metrics" | "logs", string>>;
  /** 2.0: "relay" for an entry added from NeMo Relay's file (relay_config) */
  origin?: string;
  /** contract §1: which search fields the adapter honours */
  filters?: FilterSupport;
};

/** 2.0: the local store's mode and whether the readers may open it. */
export type LocalStoreInfo = { mode: string; readable: boolean; enabled?: boolean };

export type SourceStatus = {
  configured: boolean;
  active: string | null;
  available: BackendInfo[];
  reason?: string;
  queryable_types?: string[];
  query_backend_pin?: string | null;
  filters?: FilterSupport;
  mode?: string;
  local_store?: LocalStoreInfo;
  [k: string]: any;
};

export type Need = "traces" | "metrics" | "logs";

type Usable = { supported: boolean; metrics: boolean; logs: boolean; traces?: boolean };

export function backendUsable(b: Usable, need: Need): boolean {
  if (!b.supported) return false;
  if (need === "metrics") return b.metrics;
  if (need === "logs") return b.logs;
  return b.traces !== false;
}

export function unusableReason(b: Usable & { type: string; modes?: BackendInfo["modes"] }, need: Need): string | null {
  if (!b.supported) return `no dashboard adapter for type ${b.type}`;
  const mode = b.modes?.[need];
  if (mode === "write_only" || mode === "off") return `${need} are ${mode.replace("_", " ")} here`;
  if (need === "traces" && b.traces === false) return "traces are not read from it";
  if (need === "metrics" && !b.metrics) return "does not serve metrics to the tab";
  if (need === "logs" && !b.logs) return "does not serve logs to the tab";
  return null;
}

/** Whether the readers may open the local store (2.0: absent = yes, as in 1.x). */
export function localReadable(status: SourceStatus | null | undefined): boolean {
  return status?.local_store?.readable !== false;
}

/**
 * Only readable destinations are sources (2.0): the backends whose mode lets
 * the readers read `need` and whose adapter serves it. A backend that is only
 * written to is left out entirely; one that is readable but cannot serve this
 * tab is returned in `unusable` with its reason.
 */
export function readableSources(status: SourceStatus | null | undefined, need: Need): { local: boolean; usable: BackendInfo[]; unusable: BackendInfo[] } {
  const all = status?.available || [];
  const readableAtAll = (b: BackendInfo) => !b.modes || Object.values(b.modes).some((m) => m === "read_write" || m === "read_only");
  const listed = all.filter(readableAtAll);
  return {
    local: localReadable(status),
    usable: listed.filter((b) => backendUsable(b, need)),
    unusable: listed.filter((b) => !backendUsable(b, need)),
  };
}

/** A short badge for a source whose mode is not the default read_write; null for read_write. */
export function modeBadge(mode: string | null | undefined): string | null {
  if (!mode || mode === "read_write") return null;
  if (mode === "read_only") return "read only";
  if (mode === "write_only") return "write only";
  return mode;
}

/** The option label for a backend: name, type when it differs, and the mode badge. */
export function sourceLabel(b: BackendInfo): string {
  const base = b.type !== b.name ? `${b.name} (${b.type})` : b.name;
  const badge = modeBadge(b.mode);
  return badge ? `${base} · ${badge}` : base;
}

/** Whether a source can be searched for logs: the local store, or a backend whose adapter serves them. */
export function servesLogs(status: SourceStatus | null | undefined, source: string, isLocal: boolean): boolean {
  if (isLocal) return true;
  const entry = (status?.available || []).find((b) => b.name === source) || null;
  return !!(entry?.logs || (status?.active === source && status?.logs));
}

/** The configured backends that serve logs, by name. */
export function logSources(status: SourceStatus | null | undefined): string[] {
  return (status?.available || []).filter((b) => b.logs).map((b) => b.name);
}

/** The local store filters everything server-side except service, raw and roots-only. */
export const LOCAL_FILTERS: FilterSupport = {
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
