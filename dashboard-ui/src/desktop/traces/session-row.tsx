// One session as a list row: its id, where it ran, when it was last active,
// and its totals on one line. The figures are the ones the source reported;
// a figure it did not report is left out, never shown as zero.
import * as React from "react";
import { Badge, Tip } from "@hermes/plugin-sdk";

import { fmtAbsTime, fmtCostExact, fmtDurationMs, fmtInt, fmtTimeAgo, fmtTokens, type SessionRow } from "../../core/lib";

import { StateDot } from "../ui";

function plural(n: number, word: string): string {
  return `${fmtInt(n)} ${word}${n === 1 ? "" : "s"}`;
}

/** Wall time from the first turn's start to the last turn's end. */
export function sessionWallMs(row: SessionRow): number {
  return (row.endNs - row.startNs) / 1e6;
}

export function SessionMeta({ row }: { row: SessionRow }) {
  const tokens = fmtTokens(row.tokens);
  const sub = row.subagentTokens ? fmtTokens(row.subagentTokens) : null;
  return (
    <span className="ho-turn-meta">
      {row.model ? <span className="ho-mono">{row.model}</span> : null}
      <span>{plural(row.turns, "turn")}</span>
      {row.spans != null ? <span>{plural(row.spans, "span")}</span> : null}
      {row.toolCalls != null ? <span>{plural(row.toolCalls, "tool call")}</span> : null}
      {tokens ? <span>{tokens} tok</span> : null}
      {sub ? <span>+{sub} sub-agents</span> : null}
      {row.cost != null ? <span>{fmtCostExact(row.cost)}</span> : null}
      <span>{fmtDurationMs(sessionWallMs(row))} wall</span>
      {row.errors ? <span className="ho-tone-bad">{plural(row.errors, "error")}</span> : null}
    </span>
  );
}

export function SessionListRow({
  row,
  selected,
  partial,
  onOpen,
}: {
  row: SessionRow;
  selected: boolean;
  partial?: boolean;
  onOpen: (session: string) => void;
}) {
  return (
    <button type="button" className="ho-row ho-turn ho-session-row" aria-current={selected ? "true" : undefined} onClick={() => onOpen(row.session)}>
      <StateDot state={row.errors ? "error" : "ok"} label={row.errors ? "has errors" : "no errors"} />
      <span className="ho-turn-main">
        <span className="ho-turn-head">
          <span className="ho-mono ho-session-id">{row.session}</span>
          {row.platform ? (
            <Badge variant="muted" size="xs">
              {row.platform}
            </Badge>
          ) : null}
          {partial ? (
            <Tip label="Grouped from the traces on this page of results, not the whole session">
              <span>
                <Badge variant="outline" size="xs">
                  this page only
                </Badge>
              </span>
            </Tip>
          ) : null}
          <span className="ho-turn-when">
            <Tip label={`${fmtAbsTime(row.startNs)} → ${fmtAbsTime(row.endNs)}`}>
              <span className="ho-muted">{fmtTimeAgo(row.endNs)}</span>
            </Tip>
          </span>
        </span>
        <SessionMeta row={row} />
      </span>
    </button>
  );
}
