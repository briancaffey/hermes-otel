// One page of a trace search from the selected source, with keyset paging.
// Traces and the backend side of Sessions both list through it. The cursor
// stack (core/params.ts) starts over whenever the search or the source
// changes; only the newest page follows new turns.
import * as React from "react";
import { useQuery } from "@hermes/plugin-sdk";

import type { TracePage } from "../../core/api";
import { cursorOf, newerCursors, olderCursors, type TraceFilters } from "../../core/params";

import { fault, usePollMs, useScope } from "../data";
import { client } from "../host";

export const PAGE = 50;
/** A backend is asked again less often than the in-process store (the dashboard's five poll periods). */
const BACKEND_POLL_MS = 15_000;

export function useTraceSearch({
  filters,
  source,
  isLocal,
  enabled,
  limit = PAGE,
}: {
  filters: TraceFilters;
  source: string;
  isLocal: boolean;
  enabled: boolean;
  limit?: number;
}) {
  const scope = useScope();
  const pollMs = usePollMs();
  const [cursors, setCursors] = React.useState<string[]>([]);
  const search = JSON.stringify([source, filters, limit]);
  const [searched, setSearched] = React.useState(search);
  // A new search starts on the newest page (reset during render, before the query reads the cursor).
  if (searched !== search) {
    setSearched(search);
    setCursors([]);
  }
  const before = searched === search ? cursorOf(cursors) : null;
  const follow = !before && pollMs !== false;
  const q = useQuery<TracePage>({
    queryKey: [...scope, "traces", source, filters, limit, before],
    queryFn: () => (isLocal ? client.liveTraces(filters, limit, before) : client.searchTraces(filters, source, limit, before)),
    enabled,
    refetchInterval: follow ? (isLocal ? pollMs : Math.max(pollMs, BACKEND_POLL_MS)) : false,
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous,
  });
  return {
    page: q.data ?? null,
    loading: q.isLoading,
    fetching: q.isFetching,
    error: fault(q.error),
    refetch: q.refetch,
    before,
    following: follow,
    pageNumber: cursors.length + 1,
    older: () => setCursors((c) => olderCursors(c, q.data?.nextBefore ?? null)),
    newer: () => setCursors(newerCursors),
    newest: () => setCursors([]),
  };
}

export type TraceSearch = ReturnType<typeof useTraceSearch>;
