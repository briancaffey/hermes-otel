// One turn as a list row: what ran, what it was asked and answered, and what
// it cost. Live, Traces, Sessions and the chat pane all list turns with it.
import * as React from "react";
import { Badge, cn } from "@hermes/plugin-sdk";

import { SPAN_TURN, fmtCostExact, fmtDurationMs, fmtTimeAgo, fmtTokens, type SubagentTotals, type TraceRow } from "../core/lib";

import { KindDot, StateDot } from "./ui";

export function turnState(row: { error: boolean; partial: boolean; lost?: boolean }): "error" | "running" | "ok" {
  return row.error || row.lost ? "error" : row.partial ? "running" : "ok";
}

/** Span names every turn has: as a row's title they say nothing about it. */
const PLAIN_ROOTS = new Set([SPAN_TURN, "invoke_agent hermes.session"]);

/** What a turn is called in a list: what it was asked, else its root span's name. */
export function turnTitle(row: Pick<TraceRow, "rootName" | "inPreview">): string {
  return row.inPreview || (PLAIN_ROOTS.has(row.rootName) ? "Turn with no recorded prompt" : row.rootName);
}

/** "+2 subagents · 1.2k tok": what the turn's delegations added on top of its own figures. */
export function subagentNote(s: SubagentTotals): string {
  const parts = [`+${s.count} subagent${s.count === 1 ? "" : "s"}`];
  const tokens = fmtTokens(s.tokens);
  if (tokens) parts.push(`${tokens} tok`);
  if (s.cost != null) parts.push(fmtCostExact(s.cost));
  return parts.join(" · ");
}

/** The figures of a turn on one line: model, spans, tokens, cost, delegations. */
export function TurnMeta({ row }: { row: TraceRow }) {
  const tokens = fmtTokens(row.tokens);
  return (
    <span className="ho-turn-meta">
      {row.inPreview && !PLAIN_ROOTS.has(row.rootName) ? <span className="ho-mono">{row.rootName}</span> : null}
      {row.model ? <span className="ho-mono">{row.model}</span> : null}
      {row.service && row.service !== "hermes" ? <span>{row.service}</span> : null}
      {row.spanCount != null ? (
        <span>
          {row.spanCount} span{row.spanCount === 1 ? "" : "s"}
        </span>
      ) : null}
      {tokens ? <span>{tokens} tok</span> : null}
      {row.cost != null ? <span>{fmtCostExact(row.cost)}</span> : null}
      {row.subagents ? <span>{subagentNote(row.subagents)}</span> : null}
    </span>
  );
}

export function TurnRow({ row, selected, onOpen, compact }: { row: TraceRow; selected?: boolean; onOpen: (row: TraceRow) => void; compact?: boolean }) {
  const state = turnState(row);
  return (
    <button
      type="button"
      className={cn("ho-row ho-turn", compact && "ho-turn-compact")}
      aria-current={selected ? "true" : undefined}
      onClick={() => onOpen(row)}
    >
      <StateDot state={state} label={state === "ok" ? "finished" : state === "error" ? (row.lost ? "never finished" : "error") : "in progress"} />
      <span className="ho-turn-main">
        <span className="ho-turn-head">
          <KindDot kind={row.rootKind} />
          <span className="ho-turn-name" title={row.inPreview || undefined}>
            {turnTitle(row)}
          </span>
          {row.toolName ? (
            <Badge variant="muted" size="xs">
              {row.toolName}
            </Badge>
          ) : null}
          {row.background ? (
            <Badge variant="muted" size="xs" title="A turn Hermes ran on its own, such as the background memory and skill review">
              background
            </Badge>
          ) : null}
          {row.partial ? (
            <Badge
              variant={row.lost ? "muted" : "default"}
              size="xs"
              title={row.lost ? "No process reports this turn as running any more: the one that ran it went away" : undefined}
            >
              {row.lost ? "never finished" : "in progress"}
            </Badge>
          ) : null}
          <span className="ho-turn-when">
            <span className="ho-num">{fmtDurationMs(row.durationMs)}</span>
            {row.startNs ? <span className="ho-muted">{fmtTimeAgo(row.startNs)}</span> : null}
          </span>
        </span>
        {!compact && row.outPreview ? <span className="ho-turn-preview ho-turn-out">{row.outPreview}</span> : null}
        <TurnMeta row={row} />
      </span>
    </button>
  );
}
