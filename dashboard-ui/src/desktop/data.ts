// Data every surface shares, as query hooks on the app's query client. A view
// that needs something only it shows keeps that hook next to the view; what is
// here is used in more than one place.
//
// Every key starts with `scopeKey()`: the cache is shared with the whole app,
// and the plugin's routes answer for the active connection and profile.
import { atom, host, queryClient, useQuery, useValue } from "@hermes/plugin-sdk";

import { describeError, type ApiError } from "../core/errors";
import type { FilterSupport } from "../core/params";
import { LIVE } from "../core/params";
import { LIVE_FILTERS, backendUsable, type BackendInfo, type Need, type SourceStatus } from "../core/sources";
import { detailFromBackend, detailFromLive, rowForTraceId, type TraceDetail } from "../core/trace-detail";
import type { LiveTrace, TraceRow } from "../core/lib";
import { findRoot } from "../core/lib";

import { PLUGIN_ID, client } from "./host";
import { $paused, $prefs, $source } from "./state";

// Stands in for a host atom an older Desktop does not publish.
const absent = atom<string | null>(null);

/** `['hermes_otel', connection, profile]`: the prefix of every query key. */
export function useScope(): readonly unknown[] {
  const connection = useValue<string | null>(host.state?.connectionId ?? absent);
  const profile = useValue<string | null>(host.state?.profile ?? absent);
  return [PLUGIN_ID, connection ?? "local", profile ?? "default"];
}

/** Refetch everything the plugin shows (the header's refresh button). */
export function refreshAll(): void {
  void queryClient.invalidateQueries({ queryKey: [PLUGIN_ID] });
}

/** The refresh interval of a live view: off while paused. */
export function usePollMs(): number | false {
  const paused = useValue($paused);
  const prefs = useValue($prefs);
  return paused ? false : Math.max(1, prefs.pollSeconds) * 1000;
}

/** The Live view's window: the newest `RECENT_TURNS` turns of the last `RECENT_HOURS` hours. */
export const RECENT_HOURS = 1;
export const RECENT_TURNS = 50;

/** The newest turns of the last hour from the live store, refreshed while not paused. One cache entry for every surface that shows them. */
export function useRecentTurns(enabled: boolean) {
  const scope = useScope();
  return useQuery<TraceRow[]>({
    queryKey: [...scope, "live-recent", RECENT_HOURS, RECENT_TURNS],
    queryFn: () => client.liveRecent(RECENT_HOURS, RECENT_TURNS),
    enabled,
    refetchInterval: usePollMs(),
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous,
  });
}

/** A failed query as one user-facing reading, or null. */
export function fault(error: unknown): ApiError | null {
  return error ? describeError(error) : null;
}

/** `/live/status`: whether the in-process store is on and how much it holds. */
export function useLiveStatus() {
  const scope = useScope();
  return useQuery<any>({ queryKey: [...scope, "live-status"], queryFn: () => client.liveStatus(), refetchInterval: usePollMs(), staleTime: 0, retry: 1 });
}

export type SourceInfo = {
  /** `LIVE` or a backend's name. */
  source: string;
  setSource: (source: string) => void;
  isLive: boolean;
  /** `/status` for the selected source; null until it answers. */
  status: SourceStatus | null;
  /** Every configured backend, usable or not. */
  backends: BackendInfo[];
  /** The selected backend's entry (null for live). */
  backend: BackendInfo | null;
  /** Which search fields the selected source honours. */
  filters: FilterSupport | null;
  error: ApiError | null;
  /** Whether the selected source can serve a signal. */
  serves: (need: Need) => boolean;
};

/** The data source every view reads from, with what the server says it can do. */
export function useSourceInfo(): SourceInfo {
  const scope = useScope();
  const chosen = useValue($source);
  const q = useQuery<SourceStatus>({ queryKey: [...scope, "status", chosen], queryFn: () => client.status(chosen), staleTime: 30_000, retry: 1 });
  const status = q.data ?? null;
  const backends = status?.available || [];
  // A remembered backend that is no longer configured reads as live.
  const known = chosen === LIVE || !status || backends.some((b) => b.name === chosen);
  const source = known ? chosen : LIVE;
  const isLive = source === LIVE;
  const backend = isLive ? null : backends.find((b) => b.name === source) || null;
  return {
    source,
    setSource: (s) => $source.set(s),
    isLive,
    status,
    backends,
    backend,
    filters: isLive ? LIVE_FILTERS : backend?.filters || status?.filters || null,
    error: fault(q.error),
    serves: (need) => isLive || (!!backend && backendUsable(backend, need)),
  };
}

/** One trace ready to draw, from the live store or a backend. Refreshes while the turn is still running. */
export function useTraceDetail(source: string, traceId: string | null, row: TraceRow | null) {
  const scope = useScope();
  const pollMs = usePollMs();
  const isLive = source === LIVE;
  // A turn that has not finished keeps growing: follow it until its root span ends.
  const unfinished = (data: any) => isLive && !!data && (!!data.trace?.partial || !findRoot(data.spans || []));
  const q = useQuery<any>({
    queryKey: [...scope, "trace", source, traceId],
    queryFn: () => (isLive ? client.liveTrace(traceId!) : client.backendTrace(source, traceId!)),
    enabled: !!traceId,
    staleTime: 0,
    retry: 1,
    refetchInterval: (query) => (unfinished(query.state.data) ? pollMs : false),
  });
  let detail: TraceDetail | null = null;
  if (traceId) {
    if (isLive) {
      const trace: LiveTrace | null = q.data?.trace || (row?.raw as LiveTrace) || null;
      if (trace) detail = detailFromLive({ ...trace, traceId: String(trace.traceId ?? traceId) }, q.data ? q.data.spans || [] : null);
    } else {
      detail = detailFromBackend(row || rowForTraceId(traceId), q.data ?? null);
    }
  }
  return { detail, loading: q.isLoading, error: fault(q.error), running: unfinished(q.data), refetch: q.refetch };
}
