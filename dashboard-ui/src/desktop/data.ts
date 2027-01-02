// Data every surface shares, as query hooks on the app's query client. A view
// that needs something only it shows keeps that hook next to the view; what is
// here is used in more than one place.
//
// Every key starts with `scopeKey()`: the cache is shared with the whole app,
// and the plugin's routes answer for the active connection and profile.
import { atom, host, queryClient, useQuery, useValue } from "@hermes/plugin-sdk";

import { describeError, type ApiError } from "../core/errors";
import type { FilterSupport } from "../core/params";
import { LOCAL, normalizeSource } from "../core/params";
import { LOCAL_FILTERS, backendUsable, localReadable, type BackendInfo, type Need, type SourceStatus } from "../core/sources";
import { detailFromBackend, detailFromLive, rowForTraceId, type TraceDetail } from "../core/trace-detail";
import type { LiveTrace, TraceRow } from "../core/lib";
import { findRoot, rowFromLive } from "../core/lib";

import { sidebarKey, type AgentTarget, type Roster, type RosterAgent } from "./agents";
import { PLUGIN_ID, apiOf, client, listAgents } from "./host";
import { $heldAgent, $paused, $prefs, $source, hidesMcp } from "./state";

// Stands in for a host atom an older Desktop does not publish.
const absent = atom<string | null>(null);

/** `['hermes_otel', connection, profile]`: the prefix of every query key. */
export function useScope(): readonly unknown[] {
  const connection = useValue<string | null>(host.state?.connectionId ?? absent);
  const profile = useValue<string | null>(host.state?.profile ?? absent);
  const held = useValue($heldAgent);
  if (held) return [PLUGIN_ID, held.connectionId || "local", held.profile || "default", "held"];
  return [PLUGIN_ID, connection ?? "local", profile ?? "default"];
}

/** The agent of the chat in focus: where the plugin reads from unless the page is held on another. */
export function useFocusedAgent(): AgentTarget {
  const connection = useValue<string | null>(host.state?.connectionId ?? absent);
  const profile = useValue<string | null>(host.state?.profile ?? absent);
  return { connectionId: connection ?? "local", profile: profile ?? "default" };
}

/** Desktop's agents across every connected machine, for the page's agent picker. */
export function useAgents() {
  return useQuery<Roster | null>({ queryKey: [PLUGIN_ID, "agents"], queryFn: listAgents, staleTime: 30_000, retry: 1 });
}

/** Refetch everything the plugin shows (the header's refresh button). */
export function refreshAll(): void {
  void queryClient.invalidateQueries({ queryKey: [PLUGIN_ID] });
}

/** What one agent did over the page's range, for its row in the agent menu. */
export type AgentCount = { turns: number; failed: number; running: boolean; capped: boolean };
const COUNT_LIMIT = 200;

/** `sidebarKey` plus the profile: one key per row of the menu. */
export function agentKey(a: AgentTarget): string {
  return `${sidebarKey(a)}:${a.profile}`;
}

/**
 * Turns and failures of one agent over the last `hours`, read from its own
 * local store while the menu is open. Each row asks for itself, so an agent
 * that is slow or away holds up no other row; one that does not answer in
 * `COUNT_WAIT_MS` (no hermes-otel there, store off, machine away) is an error.
 */
const COUNT_WAIT_MS = 8000;
export function useAgentCount(agent: RosterAgent, hours: number, enabled: boolean) {
  return useQuery<AgentCount>({
    queryKey: [PLUGIN_ID, "agent-count", agentKey(agent), hours],
    queryFn: async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("no answer")), COUNT_WAIT_MS);
      });
      try {
        const r = await Promise.race([apiOf(agent, "/local/traces", { lookback_hours: hours, limit: COUNT_LIMIT }), late]);
        const all: TraceRow[] = (r?.traces || []).map(rowFromLive);
        const rows = all.filter((t) => !hidesMcp({ ...$prefs.get(), showPings: false }, t.rootName, t.error));
        return { turns: rows.length, failed: rows.filter((t) => t.error).length, running: rows.some((t) => t.partial), capped: all.length >= COUNT_LIMIT };
      } finally {
        clearTimeout(timer);
      }
    },
    enabled,
    // An agent without the plugin answers with an error that the app writes to its log: ask again at most once a minute.
    staleTime: 60_000,
    retry: 0,
  });
}

/** The refresh interval of a live view: off while paused. */
export function usePollMs(): number | false {
  const paused = useValue($paused);
  const prefs = useValue($prefs);
  return paused ? false : Math.max(1, prefs.pollSeconds) * 1000;
}

/** The status bar's window: the newest `RECENT_TURNS` turns of the last `RECENT_HOURS` hours. The Live view reads the page's range instead. */
export const RECENT_HOURS = 1;
export const RECENT_TURNS = 50;

/** The newest turns of the last `hours` from the local store, refreshed while not paused. One cache entry per range for every surface that shows them. */
export function useRecentTurns(enabled: boolean, hours: number = RECENT_HOURS) {
  const scope = useScope();
  return useQuery<TraceRow[]>({
    queryKey: [...scope, "live-recent", hours, RECENT_TURNS],
    queryFn: () => client.liveRecent(hours, RECENT_TURNS),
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

/** `/local/status`: whether the in-process store is on and how much it holds. */
export function useLiveStatus() {
  const scope = useScope();
  return useQuery<any>({ queryKey: [...scope, "live-status"], queryFn: () => client.liveStatus(), refetchInterval: usePollMs(), staleTime: 0, retry: 1 });
}

export type SourceInfo = {
  /** `LOCAL` or a backend's name. */
  source: string;
  setSource: (source: string) => void;
  isLocal: boolean;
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
  const chosen = normalizeSource(useValue($source));
  const asked = useQuery<SourceStatus>({ queryKey: [...scope, "status", chosen], queryFn: () => client.status(chosen), staleTime: 30_000, retry: 1 });
  // The backend remembered from one agent may not exist on the agent the page
  // has moved to, which refuses the question itself: ask about the local store.
  const refused = chosen !== LOCAL && asked.isError;
  const local = useQuery<SourceStatus>({
    queryKey: [...scope, "status", LOCAL],
    queryFn: () => client.status(LOCAL),
    staleTime: 30_000,
    retry: 1,
    enabled: refused,
  });
  const q = refused ? local : asked;
  const status = q.data ?? null;
  const backends = status?.available || [];
  // A remembered backend that is no longer configured reads as the local
  // store; an unreadable local store (2.0 modes) reads as the first readable
  // backend.
  const known = chosen === LOCAL || (!status && !refused) || backends.some((b) => b.name === chosen);
  let source = known ? chosen : LOCAL;
  if (source === LOCAL && status && !localReadable(status)) {
    const first = backends.find((b) => backendUsable(b, "traces"));
    if (first) source = first.name;
  }
  const isLocal = source === LOCAL;
  const backend = isLocal ? null : backends.find((b) => b.name === source) || null;
  return {
    source,
    setSource: (s) => $source.set(s),
    isLocal,
    status,
    backends,
    backend,
    filters: isLocal ? LOCAL_FILTERS : backend?.filters || status?.filters || null,
    error: fault(q.error),
    serves: (need) => isLocal || (!!backend && backendUsable(backend, need)),
  };
}

/** One trace ready to draw, from the local store or a backend. Refreshes while the turn is still running. */
export function useTraceDetail(source: string, traceId: string | null, row: TraceRow | null, fastMs?: number) {
  const scope = useScope();
  const pollMs = usePollMs();
  const isLocal = source === LOCAL;
  // A turn that has not finished keeps growing: follow it until its root span ends.
  const unfinished = (data: any) => isLocal && !!data && (!!data.trace?.partial || !findRoot(data.spans || []));
  const q = useQuery<any>({
    queryKey: [...scope, "trace", source, traceId],
    queryFn: () => (isLocal ? client.liveTrace(traceId!) : client.backendTrace(source, traceId!)),
    enabled: !!traceId,
    staleTime: 0,
    retry: 1,
    // A view that draws the turn as it runs asks more often than the lists do.
    refetchInterval: (query) => (unfinished(query.state.data) && pollMs ? Math.min(pollMs, fastMs ?? pollMs) : false),
  });
  let detail: TraceDetail | null = null;
  if (traceId) {
    if (isLocal) {
      const trace: LiveTrace | null = q.data?.trace || (row?.raw as LiveTrace) || null;
      if (trace) detail = detailFromLive({ ...trace, traceId: String(trace.traceId ?? traceId) }, q.data ? q.data.spans || [] : null);
    } else {
      detail = detailFromBackend(row || rowForTraceId(traceId), q.data ?? null);
    }
  }
  return { detail, loading: q.isLoading, error: fault(q.error), running: unfinished(q.data), refetch: q.refetch };
}
