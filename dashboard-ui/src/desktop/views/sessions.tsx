// Sessions: the turns of the selected source grouped by Hermes session id.
// The live store aggregates whole sessions itself; a backend's sessions are
// grouped from one page of trace search results and say so. Opening a
// session shows its totals and its turns beside the list; `revealSession`
// from another surface lands here with that session open, listed or not.
import * as React from "react";
import { Button, useValue } from "@hermes/plugin-sdk";

import { fmtInt, groupBySession, isMcpKeepalivePing, type SessionRow } from "../../core/lib";
import { DEFAULT_FILTERS, LOOKBACKS, lookbackLabel } from "../../core/params";

import { fault, useLiveStatus, useSourceInfo } from "../data";
import { $openSession, $prefs, closeTrace } from "../state";
import { SearchFooter } from "../traces/footer";
import { sourceNotice } from "../traces/notice";
import { PAGE, useTraceSearch, type TraceSearch } from "../traces/search";
import { SessionDetail } from "../traces/session-detail";
import { SessionListRow } from "../traces/session-row";
import { useLiveSessions } from "../traces/sessions-data";
import { Blank, Busy, Fault, Pick, Split, Toolbar } from "../ui";

const DEFAULT_LOOKBACK = 24;

function openSession(session: string): void {
  closeTrace();
  $openSession.set(session);
}

function SessionRows({ rows, openId, partial }: { rows: SessionRow[]; openId: string | null; partial?: boolean }) {
  return (
    <div className="ho-rows">
      {rows.map((row) => (
        <SessionListRow key={row.session} row={row} partial={partial} selected={openId === row.session} onOpen={openSession} />
      ))}
    </div>
  );
}

/** `/live/sessions`, with more rows on request while the store has more. */
function useLiveList(lookback: number, enabled: boolean) {
  const [limit, setLimit] = React.useState(PAGE);
  const [limitFor, setLimitFor] = React.useState(lookback);
  if (limitFor !== lookback) {
    setLimitFor(lookback);
    setLimit(PAGE);
  }
  const q = useLiveSessions(lookback, limit, enabled);
  return { q, more: () => setLimit((n) => n + PAGE) };
}

function LiveList({ list, lookback, openId }: { list: ReturnType<typeof useLiveList>; lookback: number; openId: string | null }) {
  const { q, more } = list;
  const rows = q.data?.sessions || [];
  const error = fault(q.error);
  if (q.isLoading) return <Busy />;
  return (
    <>
      {error ? <Fault error={error} onRetry={() => void q.refetch()} /> : null}
      {rows.length ? (
        <SessionRows rows={rows} openId={openId} />
      ) : error ? null : (
        <Blank title={`No sessions in the last ${lookbackLabel(lookback)}`}>
          Turns carry <span className="ho-mono">hermes.session_id</span>; sessions group them.
        </Blank>
      )}
      <div className="ho-footer">
        <span>
          {fmtInt(rows.length)} session{rows.length === 1 ? "" : "s"} in the last {lookbackLabel(lookback)}
          {q.data?.has_more ? " · more available" : ""}
        </span>
        <span className="ho-spacer" />
        {q.data?.has_more ? (
          <Button variant="ghost" size="xs" onClick={more}>
            Show more sessions
          </Button>
        ) : null}
      </div>
    </>
  );
}

/** A backend's page of results grouped by the session id each carries; keep-alive pings stay out unless asked for. */
function groupPage(search: TraceSearch, showPings: boolean) {
  const all = search.page?.rows || [];
  const shown = showPings ? all : all.filter((t) => !isMcpKeepalivePing(t.rootName, t.error));
  const rows = groupBySession(shown.map((r) => r.raw));
  return { all, shown, rows, unattributed: shown.length - rows.reduce((n, r) => n + r.turns, 0) };
}

function BackendList({
  search,
  grouped,
  lookback,
  openId,
  backendName,
}: {
  search: TraceSearch;
  grouped: ReturnType<typeof groupPage>;
  lookback: number;
  openId: string | null;
  backendName: string | null;
}) {
  const { all, shown, rows, unattributed } = grouped;
  if (search.loading) return <Busy />;
  return (
    <>
      {search.error ? <Fault error={search.error} onRetry={() => void search.refetch()} /> : null}
      {rows.length ? (
        <>
          <div className="ho-list-caption">
            {fmtInt(rows.length)} session{rows.length === 1 ? "" : "s"} grouped from the {fmtInt(shown.length)} results on this page
            {unattributed ? ` · ${fmtInt(unattributed)} without a session id` : ""}
          </div>
          <SessionRows rows={rows} openId={openId} partial />
        </>
      ) : search.error ? null : shown.length ? (
        <Blank title="No session ids">{`None of the ${shown.length} results carries a session id, so they cannot be grouped. Traces lists them.`}</Blank>
      ) : (
        <Blank title={search.before ? "No older traces" : `No sessions in the last ${lookbackLabel(lookback)}`}>Widen the lookback or run a turn.</Blank>
      )}
      <SearchFooter
        search={search}
        shown={shown}
        hiddenPings={all.length - shown.length}
        filters={{ ...DEFAULT_FILTERS, lookback }}
        isLive={false}
        backendName={backendName}
      />
    </>
  );
}

export function SessionsView() {
  const info = useSourceInfo();
  const live = useLiveStatus();
  const openId = useValue($openSession);
  const { showPings } = useValue($prefs);
  const [lookback, setLookback] = React.useState(DEFAULT_LOOKBACK);
  const notice = sourceNotice(info, live.data);

  const liveList = useLiveList(lookback, !notice && info.isLive);
  const filters = React.useMemo(() => ({ ...DEFAULT_FILTERS, lookback }), [lookback]);
  const search = useTraceSearch({ filters, source: info.source, isLive: false, enabled: !notice && !info.isLive });
  const grouped = groupPage(search, showPings);
  const listed = info.isLive ? liveList.q.data?.sessions || [] : grouped.rows;
  const listRow = (openId && listed.find((r) => r.session === openId)) || null;

  const list = (
    <>
      <Toolbar>
        <Pick
          value={String(lookback)}
          onChange={(v) => setLookback(Number(v))}
          options={LOOKBACKS.map((l) => ({ value: String(l.hours), label: `Last ${l.label}` }))}
          label="Lookback"
          width={96}
        />
        <span className="ho-muted">{info.isLive ? "Whole sessions from the live store" : "Grouped from trace search results"}</span>
      </Toolbar>
      {notice ||
        (info.isLive ? (
          <LiveList list={liveList} lookback={lookback} openId={openId} />
        ) : (
          <BackendList search={search} grouped={grouped} lookback={lookback} openId={openId} backendName={info.backend?.name || null} />
        ))}
    </>
  );

  return (
    <Split
      open={!!openId}
      list={list}
      detail={openId ? <SessionDetail key={`${info.source}:${openId}`} session={openId} listRow={listRow} partial={!info.isLive} info={info} /> : null}
    />
  );
}
