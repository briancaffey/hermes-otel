// The Sessions view's data: the session list from the local store, and one
// session's turns from either source. A backend has no session route, so its
// sessions are grouped from trace search results (core/lib.ts groupBySession).
import { useQuery } from "@hermes/plugin-sdk";

import type { TracePage } from "../../core/api";
import { groupBySession, rowFromLive, type SessionRow, type TraceRow } from "../../core/lib";
import { DEFAULT_FILTERS } from "../../core/params";

import { fault, usePollMs, useScope } from "../data";
import { client } from "../host";

/** The most turns one session lists (the dashboard's cap). */
export const TURN_LIMIT = 200;
/** How far back a session opened from elsewhere is looked for when the list does not hold it. */
export const REVEAL_LOOKBACK = 168;

type LiveSessions = { sessions: SessionRow[]; has_more?: boolean; live?: boolean };

/** `/local/sessions`: one aggregate row per session id, newest activity first. */
export function useLiveSessions(lookback: number, limit: number, enabled: boolean) {
  const scope = useScope();
  return useQuery<LiveSessions>({
    queryKey: [...scope, "live-sessions", lookback, limit],
    queryFn: () => client.liveSessions(lookback, limit),
    enabled,
    refetchInterval: usePollMs(),
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous,
  });
}

/**
 * A live session that is not in the list (opened from a chat or a trace):
 * its aggregate row as the store computes it, from a wider window.
 */
export function useLiveSessionLookup(session: string | null, enabled: boolean) {
  const q = useLiveSessions(REVEAL_LOOKBACK, 500, enabled && !!session);
  return enabled ? (q.data?.sessions || []).find((s) => s.session === session) || null : null;
}

const byStart = (a: TraceRow, b: TraceRow) => a.startNs - b.startNs;

export type SessionTurns = {
  rows: TraceRow[];
  /** A backend's aggregate for the session, grouped from these turns. */
  grouped: SessionRow | null;
  /** Search fields the backend did not honour. */
  ignored: string[];
};

/**
 * One session's turns, oldest first. The local store filters by session; a
 * backend is searched with the session filter, and the answer is narrowed to
 * that session again in case the adapter ignored the field.
 */
export function useSessionTurns(source: string, isLocal: boolean, session: string | null, lookback: number) {
  const scope = useScope();
  const q = useQuery<SessionTurns>({
    queryKey: [...scope, "session-turns", source, session, lookback],
    queryFn: async () => {
      if (isLocal) {
        const traces = await client.liveSessionTurns({ ...DEFAULT_FILTERS, lookback }, session!, TURN_LIMIT);
        return { rows: traces.map(rowFromLive).sort(byStart), grouped: null, ignored: [] };
      }
      const page: TracePage = await client.searchTraces({ ...DEFAULT_FILTERS, lookback, session: session! }, source, TURN_LIMIT);
      const rows = page.rows.filter((r) => r.session === session).sort(byStart);
      const grouped = groupBySession(rows.map((r) => r.raw)).find((s) => s.session === session) || null;
      return { rows, grouped, ignored: page.ignored };
    },
    enabled: !!session,
    refetchInterval: usePollMs(),
    staleTime: 0,
    retry: 1,
  });
  return { data: q.data ?? null, loading: q.isLoading, error: fault(q.error), refetch: q.refetch };
}
