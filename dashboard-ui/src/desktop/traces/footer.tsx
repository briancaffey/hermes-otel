// The line under a trace list: how many traces the page holds and of what,
// whether it follows new turns, what the backend ignored, the keep-alive ping
// switch, and the keyset pager.
import * as React from "react";
import { Button, Switch, useValue } from "@hermes/plugin-sdk";

import { fmtClock, fmtInt, type TraceRow } from "../../core/lib";
import { DEFAULT_FILTERS, isDefaultFilters, lookbackLabel, type TraceFilters } from "../../core/params";

import { $prefs, setPref } from "../state";
import type { TraceSearch } from "./search";

function plural(n: number, word: string): string {
  return `${fmtInt(n)} ${word}${n === 1 ? "" : "s"}`;
}

/** "12 of 40 traces matching in the last 1h": the local store counts the whole match, a backend only its page. */
function countText(shown: TraceRow[], total: number | null, filters: TraceFilters, isLocal: boolean): string {
  if (!isLocal) return `${plural(shown.length, "trace")} on this page`;
  const matching = isDefaultFilters({ ...filters, lookback: DEFAULT_FILTERS.lookback }) ? "" : " matching";
  const of = total != null ? `${fmtInt(shown.length)} of ${plural(total, "trace")}` : plural(shown.length, "trace");
  return `${of}${matching} in the last ${lookbackLabel(filters.lookback)}`;
}

function followText(search: TraceSearch, isLocal: boolean): string {
  if (search.before) return isLocal ? "older page, not following" : "older page";
  if (!search.following) return "paused";
  return isLocal ? "following" : "refreshing";
}

export function SearchFooter({
  search,
  shown,
  hiddenPings,
  filters,
  isLocal,
  backendName,
}: {
  search: TraceSearch;
  shown: TraceRow[];
  hiddenPings: number;
  filters: TraceFilters;
  isLocal: boolean;
  backendName: string | null;
}) {
  const { showPings } = useValue($prefs);
  const page = search.page;
  const newestRow = shown[0];
  const oldestRow = shown[shown.length - 1];
  return (
    <div className="ho-footer ho-pager">
      <span className="ho-pager-count">
        {page ? countText(shown, page.total, filters, isLocal) : null}
        {page?.hasMore ? " · more available" : ""}
        {page ? ` · ${followText(search, isLocal)}` : ""}
      </span>
      {page?.ignored.length ? (
        <span className="ho-pager-ignored">
          {backendName || "The backend"} ignored: {page.ignored.join(", ")}
        </span>
      ) : null}
      {newestRow?.startNs && oldestRow?.startNs ? (
        <span className="ho-num">
          {fmtClock(oldestRow.startNs)} → {fmtClock(newestRow.startNs)}
        </span>
      ) : null}
      <span className="ho-spacer" />
      <label className="ho-inline-toggle">
        <Switch size="xs" checked={showPings} onCheckedChange={(on: boolean) => setPref("showPings", on)} aria-label="Show MCP connection traffic" />
        MCP traffic{hiddenPings ? ` (${hiddenPings} hidden)` : ""}
      </label>
      <span className="ho-pager-buttons">
        {search.before ? (
          <Button variant="ghost" size="xs" onClick={search.newest}>
            Newest
          </Button>
        ) : null}
        <Button variant="ghost" size="xs" onClick={search.newer} disabled={!search.before}>
          Newer
        </Button>
        <span className="ho-num ho-muted" aria-label={`page ${search.pageNumber}`}>
          {search.pageNumber}
        </span>
        <Button variant="ghost" size="xs" onClick={search.older} disabled={!page?.hasMore || !page.nextBefore}>
          Older
        </Button>
      </span>
    </div>
  );
}
