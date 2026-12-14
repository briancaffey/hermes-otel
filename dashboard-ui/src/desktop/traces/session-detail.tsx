// One session beside the list: its totals, its id, the ways to look at it
// elsewhere (its traces, its log lines), and its turns in the order they ran.
// Opening a turn shows its trace in place of the turn list.
import * as React from "react";
import { Badge, Button, Codicon, useValue } from "@hermes/plugin-sdk";

import { fmtAbsTime, fmtCostExact, fmtDurationMs, fmtInt, fmtTimeAgo, fmtTokens, type SessionRow } from "../../core/lib";
import { lookbackCovering, sessionLookback } from "../../core/params";

import type { SourceInfo } from "../data";
import { TraceInspector } from "../inspector";
import { TurnRow } from "../rows";
import { $openSession, $openTrace, closeTrace, openTrace, showLogsFor, showSessionTraces } from "../state";
import { Blank, Busy, Facts, Fault, IconButton, Id, Stat } from "../ui";
import { sessionWallMs } from "./session-row";
import { REVEAL_LOOKBACK, TURN_LIMIT, useLiveSessionLookup, useSessionTurns } from "./sessions-data";

function SessionFigures({ row }: { row: SessionRow }) {
  const sub = row.subagentTokens ? fmtTokens(row.subagentTokens) : null;
  return (
    <div className="ho-session-figures">
      <div className="ho-stats">
        <Stat label="Turns" value={fmtInt(row.turns)} />
        <Stat label="Tokens" value={row.tokens != null ? fmtTokens(row.tokens) : null} sub={sub ? `+${sub} sub-agents` : undefined} />
        <Stat label="Cost" value={row.cost != null ? fmtCostExact(row.cost) : null} />
        <Stat label="Errors" value={fmtInt(row.errors)} tone={row.errors ? "bad" : undefined} />
        <Stat label="Wall time" value={fmtDurationMs(sessionWallMs(row))} />
      </div>
      <Facts
        items={[
          { label: "Spans", value: row.spans != null ? fmtInt(row.spans) : null },
          { label: "Tool calls", value: row.toolCalls != null ? fmtInt(row.toolCalls) : null },
          { label: "Model", value: row.model ? <span className="ho-mono">{row.model}</span> : null },
          { label: "Platform", value: row.platform },
          { label: "Started", value: row.startNs ? fmtAbsTime(row.startNs) : null },
          { label: "Last active", value: row.endNs ? `${fmtTimeAgo(row.endNs)} · ${fmtAbsTime(row.endNs)}` : null },
        ]}
      />
    </div>
  );
}

/**
 * `listRow` is the session's row in the list when the list holds it. A
 * session opened from elsewhere is looked up: the local store's own aggregate
 * from a wider window, or a backend's grouping of the turns found for it.
 */
export function SessionDetail({ session, listRow, partial, info }: { session: string; listRow: SessionRow | null; partial: boolean; info: SourceInfo }) {
  const open = useValue($openTrace);
  const lookback = listRow ? sessionLookback(listRow.startNs) : REVEAL_LOOKBACK;
  const turns = useSessionTurns(info.source, info.isLocal, session, lookback);
  const looked = useLiveSessionLookup(session, info.isLocal && !listRow);
  // A backend's grouping of the session's own search covers more than one page of results.
  const row = (!info.isLocal && turns.data?.grouped) || listRow || looked;
  const pageOnly = !info.isLocal && !turns.data?.grouped && partial;
  const rows = turns.data?.rows || [];
  const openTurn = open && rows.some((r) => r.traceId === open.traceId) ? open : null;

  // Reach back far enough to cover the session, whatever window the other view was on.
  const reach = row ? lookbackCovering(sessionLookback(row.startNs)) : REVEAL_LOOKBACK;
  const showTraces = () => showSessionTraces(session, reach);
  const showLogs = () => showLogsFor({ session }, row ? reach : undefined);
  const close = () => {
    closeTrace();
    $openSession.set(null);
  };

  return (
    <div className="ho-session-detail">
      <header className="ho-session-head">
        <Codicon name="comment-discussion" className="ho-muted" />
        <Id value={session} chars={48} label="Copy session id" />
        {row?.platform ? (
          <Badge variant="muted" size="xs">
            {row.platform}
          </Badge>
        ) : null}
        {pageOnly ? (
          <Badge variant="outline" size="xs">
            this page only
          </Badge>
        ) : null}
        <span className="ho-spacer" />
        <Button variant="ghost" size="xs" onClick={showTraces}>
          <Codicon name="list-tree" />
          Show in Traces
        </Button>
        <Button variant="ghost" size="xs" onClick={showLogs}>
          <Codicon name="output" />
          Show logs
        </Button>
        <IconButton codicon="close" label="Close session" onClick={close} />
      </header>
      {openTurn ? (
        <>
          <div className="ho-session-back">
            <button type="button" className="ho-link" onClick={closeTrace}>
              <Codicon name="arrow-left" /> All turns of this session
            </button>
          </div>
          <TraceInspector traceId={openTurn.traceId} row={openTurn.row} source={openTurn.source} onClose={closeTrace} />
        </>
      ) : (
        <>
          {row ? <SessionFigures row={row} /> : null}
          {turns.error ? <Fault error={turns.error} onRetry={() => void turns.refetch()} /> : null}
          {turns.data?.ignored.length ? (
            <div className="ho-list-caption">
              {info.backend?.name || "The backend"} ignored: {turns.data.ignored.join(", ")}. The turns below are the results that carry this session id.
            </div>
          ) : null}
          <div className="ho-list-caption">
            <span>Turns, oldest first</span>
            {rows.length >= TURN_LIMIT ? <span>· showing the first {TURN_LIMIT}</span> : null}
          </div>
          {turns.loading ? (
            <Busy />
          ) : rows.length ? (
            <div className="ho-rows">
              {rows.map((r) => (
                <TurnRow key={r.traceId} row={r} onOpen={(t) => openTrace(t.traceId, t, info.source)} />
              ))}
            </div>
          ) : turns.error ? null : (
            <Blank title="No turns in this window">
              {row ? null : `Session ${session} has no turns in the last ${REVEAL_LOOKBACK / 24} days on this source.`}
            </Blank>
          )}
        </>
      )}
    </div>
  );
}
