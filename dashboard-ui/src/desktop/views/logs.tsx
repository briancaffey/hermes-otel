// Logs: the agent's log lines and the plugin's structured events, searched on
// the server, from the local store or a backend that serves logs.
//
// Paging is by cursor, not offset: a page is "the N newest lines older than
// `before`", where `before` is the oldest line of the page above. New lines
// never shift an older page. The newest page keeps refreshing (unless the
// page header pauses it); an older page is a fixed window. The filters live
// in `$logFilters`, so other surfaces can open this view narrowed to a trace
// or a session (`showLogsFor`).
import * as React from "react";
import { Button, SearchField, useQuery, useValue } from "@hermes/plugin-sdk";

import type { LogPage } from "../../core/api";
import { fmtAbsTime, fmtInt } from "../../core/lib";
import { logPageNote, logsSpan, type LogRec } from "../../core/logs-lib";
import {
  DEFAULT_LOG_PAGE,
  LOG_PAGE_SIZES,
  LOOKBACKS,
  logFiltersAround,
  logFiltersForEvent,
  logFiltersForSession,
  withoutLogContext,
  type LogFilters,
} from "../../core/params";
import { logSources, servesLogs, unusableReason } from "../../core/sources";

import { fault, useLiveStatus, usePollMs, useScope, useSourceInfo } from "../data";
import { client } from "../host";
import { FilterChips, FiltersPopover, LevelControl, LevelCounts, WindowControl } from "../logs/filters";
import { LogLines } from "../logs/lines";
import { LogLinesContext, type LogLinesOptions, type TimeFormat } from "../logs/options";
import { useReadingPlace } from "../logs/scroll";
import { $logFilters, $paused, revealTrace } from "../state";
import { Blank, Busy, Fault, IconButton, Pick, Spacer, Toolbar } from "../ui";

const TEXT_DEBOUNCE_MS = 350;

function useLogPage(source: string, filters: LogFilters, pageSize: number, before: string | null, enabled: boolean, follow: boolean) {
  const scope = useScope();
  const pollMs = usePollMs();
  return useQuery<LogPage>({
    queryKey: [...scope, "logs", source, filters, pageSize, before],
    queryFn: () => client.logs(source, filters, pageSize, before),
    enabled,
    refetchInterval: follow ? pollMs : false,
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous,
  });
}

/** The loggers seen over the lookback, with their line counts, for the logger choice. */
function useLoggers(source: string, lookback: number, enabled: boolean) {
  const scope = useScope();
  return useQuery<{ logger: string; count: number }[]>({
    queryKey: [...scope, "loggers", source, lookback],
    queryFn: () => client.loggers(source, lookback),
    enabled,
    staleTime: 30_000,
    retry: 1,
  });
}

/** The cursor stack: [] is the newest page, each entry the `before` of one page deeper. A new search starts over. */
function useCursors(searchKey: string) {
  const [state, setState] = React.useState<{ key: string; cursors: string[] }>({ key: searchKey, cursors: [] });
  const cursors = state.key === searchKey ? state.cursors : [];
  const set = (next: string[]) => setState({ key: searchKey, cursors: next });
  return {
    cursors,
    older: (before: string) => set([...cursors, before]),
    newer: () => set(cursors.slice(0, -1)),
    newest: () => set([]),
  };
}

/** The free-text filter, applied once typing pauses. */
function useTextDraft(applied: string, apply: (text: string) => void) {
  const [draft, setDraft] = React.useState(applied);
  const latest = React.useRef(apply);
  latest.current = apply;
  React.useEffect(() => setDraft(applied), [applied]);
  React.useEffect(() => {
    if (draft === applied) return;
    const t = setTimeout(() => latest.current(draft), TEXT_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [draft, applied]);
  return [draft, setDraft] as const;
}

export function LogsView() {
  const info = useSourceInfo();
  const filters = useValue($logFilters);
  const paused = useValue($paused);
  const liveStatus = useLiveStatus();
  const [pageSize, setPageSize] = React.useState(DEFAULT_LOG_PAGE);
  const [wrap, setWrap] = React.useState(false);
  const [tail, setTail] = React.useState(false);
  const [times, setTimes] = React.useState<TimeFormat>("clock");
  // Where "back" from the context window returns to: the search the reader left.
  const [returnTo, setReturnTo] = React.useState<LogFilters | null>(null);

  const apply = (f: LogFilters) => $logFilters.set(f);
  const [text, setText] = useTextDraft(filters.text, (t) => apply({ ...$logFilters.get(), text: t }));

  const canQuery = servesLogs(info.status, info.source, info.isLocal);
  const storeOff = info.isLocal && liveStatus.data?.live === false;
  const paging = useCursors(JSON.stringify([info.source, filters, pageSize]));
  const before = paging.cursors.length ? paging.cursors[paging.cursors.length - 1] : null;
  const onNewestPage = paging.cursors.length === 0;
  const page = useLogPage(info.source, filters, pageSize, before, canQuery && !storeOff, onNewestPage);
  const loggers = useLoggers(info.source, filters.lookback, canQuery && !storeOff);

  const logs = page.data?.logs || [];
  const ordered = React.useMemo(() => (tail ? [...logs].reverse() : logs), [logs, tail]);
  const scroller = React.useRef<HTMLDivElement | null>(null);
  const place = useReadingPlace(scroller, ordered, tail && onNewestPage);

  const enterContext = (line: LogRec) => {
    if (!filters.centerNs) setReturnTo(filters);
    apply(logFiltersAround(line.time_unix_nano, filters.lookback));
  };
  const leaveContext = () => {
    apply(returnTo || withoutLogContext(filters));
    setReturnTo(null);
  };
  const options: LogLinesOptions = {
    wrap,
    times,
    centerNs: filters.centerNs,
    onSessionLines: (session) => apply(logFiltersForSession(session, filters.lookback)),
    onContext: enterContext,
    onEvent: (name) => apply(logFiltersForEvent(filters, name)),
  };

  if (!info.isLocal && !info.status) return info.error ? <Fault error={info.error} /> : <Busy />;
  if (!canQuery) {
    const others = logSources(info.status);
    return (
      <Blank title="This source does not serve logs">
        {info.backend ? `${info.backend.name}: ${unusableReason(info.backend, "logs") || "its adapter does not serve logs"}. ` : ""}
        Pick the local store{others.length ? ` or one of: ${others.join(", ")}` : ", or configure a backend whose adapter serves logs"}.
      </Blank>
    );
  }
  if (storeOff) {
    return (
      <Blank title="The local store is off">
        {liveStatus.data?.reason ? `${liveStatus.data.reason}. ` : ""}Set local_store.enabled: true and logs.capture: true (or logs.events.enabled: true) in
        hermes_otel.yaml, then run a turn.
      </Blank>
    );
  }

  const error = fault(page.error);
  const span = logsSpan(logs);
  const nextBefore = page.data?.nextBefore || null;
  const hasOlder = !!page.data?.hasMore && !!nextBefore;

  let body: React.ReactNode;
  if (page.isLoading) body = <Busy />;
  else if (!logs.length && error) body = null;
  else if (!logs.length) {
    body = !onNewestPage ? (
      <Blank
        title="No older lines"
        action={
          <Button variant="outline" size="xs" onClick={paging.newer}>
            Back to the newer page
          </Button>
        }
      />
    ) : (
      <Blank title="No log lines">
        {info.isLocal
          ? "Set logs.capture: true or logs.events.enabled: true in the plugin config and run a turn. Lines written while a turn runs carry its trace and session; open a line for its attributes."
          : "Nothing matched in this window."}
      </Blank>
    );
  } else {
    body = (
      <div className="ho-log-scroll" ref={scroller} onScroll={place.onScroll}>
        <LogLinesContext.Provider value={options}>
          <LogLines logs={ordered} onOpenTrace={(id) => revealTrace(id, info.source)} />
        </LogLinesContext.Provider>
      </div>
    );
  }

  return (
    <div className="ho-logs">
      <Toolbar>
        <SearchField placeholder="Search messages" value={text} onChange={setText} onClear={() => setText("")} aria-label="Search log messages" />
        <LevelControl value={filters.minLevel} onChange={(minLevel) => apply({ ...filters, minLevel })} />
        <Pick
          value={String(filters.lookback)}
          onChange={(v) => apply({ ...filters, lookback: Number(v) })}
          options={LOOKBACKS.map((l) => ({ value: String(l.hours), label: l.label }))}
          label="Lookback"
          width={72}
        />
        <FiltersPopover filters={filters} loggers={loggers.data || []} onApply={apply} times={times} onTimes={setTimes} />
        <Spacer />
        <IconButton codicon="word-wrap" label={wrap ? "Do not wrap long lines" : "Wrap long lines"} active={wrap} onClick={() => setWrap(!wrap)} />
        <IconButton
          codicon="arrow-down"
          label={tail ? "Newest first" : "Follow: oldest first, newest at the bottom"}
          active={tail}
          onClick={() => setTail(!tail)}
        />
      </Toolbar>
      <FilterChips filters={filters} onChange={apply} onLeaveContext={leaveContext} />
      {logs.length || filters.centerNs ? (
        <div className="ho-log-summary">
          <LevelCounts rows={logs} />
          {filters.centerNs ? (
            <span className="ho-log-context">
              <span>Lines around {fmtAbsTime(Number(filters.centerNs))}</span>
              <WindowControl seconds={filters.windowS} onChange={(windowS) => apply({ ...filters, windowS })} />
              <Button variant="ghost" size="xs" onClick={leaveContext}>
                Back
              </Button>
            </span>
          ) : null}
        </div>
      ) : null}
      {error ? <Fault error={error} onRetry={() => void page.refetch()} /> : null}
      {body}
      {tail && onNewestPage && !place.atEnd && logs.length ? (
        <div className="ho-log-jump">
          <Button variant="secondary" size="xs" onClick={place.jumpToEnd}>
            Jump to newest
          </Button>
        </div>
      ) : null}
      <footer className="ho-footer">
        <span>
          {fmtInt(logs.length)} line{logs.length === 1 ? "" : "s"} · {logPageNote(paging.cursors.length + 1, paused)}
        </span>
        {span ? (
          <span className="ho-log-range">
            {fmtAbsTime(span.oldestNs)} → {fmtAbsTime(span.newestNs)}
          </span>
        ) : null}
        <Spacer />
        <Button variant="ghost" size="xs" disabled={onNewestPage} onClick={paging.newest}>
          Newest
        </Button>
        <Button variant="ghost" size="xs" disabled={onNewestPage} onClick={paging.newer}>
          Newer
        </Button>
        <Button variant="ghost" size="xs" disabled={!hasOlder} onClick={() => nextBefore && paging.older(nextBefore)}>
          Older
        </Button>
        <Pick
          value={String(pageSize)}
          onChange={(v) => setPageSize(Number(v))}
          options={LOG_PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} / page` }))}
          label="Page size"
          width={96}
        />
      </footer>
    </div>
  );
}
