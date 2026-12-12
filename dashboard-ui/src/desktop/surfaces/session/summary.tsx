// The top of the chat pane: which session it is reading (with a way to the
// page and to its logs) and the conversation's totals so far.
import * as React from "react";

import { fmtCost, fmtDurationMs, fmtInt, fmtTokens, type SessionRow, type TraceRow } from "../../../core/lib";
import { deriveStats } from "../../../core/live-stats";

import { turnState } from "../../rows";
import { revealLogs, revealSession } from "../../state";
import { IconButton, Id, StateDot } from "../../ui";

/** In progress when any turn is running, otherwise failed or idle by the newest turn. */
function sessionState(rows: TraceRow[]): { state: "running" | "error" | "idle"; label: string } {
  if (rows.some((r) => r.partial)) return { state: "running", label: "a turn is in progress" };
  const newest = rows.reduce<TraceRow | null>((n, r) => (!n || r.startNs > n.startNs ? r : n), null);
  if (newest && turnState(newest) === "error") return { state: "error", label: "the last turn failed" };
  return { state: "idle", label: "idle" };
}

export function PaneHeader({ session, rows }: { session: string; rows: TraceRow[] }) {
  const { state, label } = sessionState(rows);
  return (
    <header className="ho-pane-head">
      <StateDot state={state} label={label} />
      <Id value={session} chars={14} label="Copy session id" />
      <span className="ho-pane-head-state">{state === "idle" ? null : label}</span>
      <span className="ho-spacer" />
      <IconButton codicon="link-external" label="Open this session on the OpenTelemetry page" onClick={() => revealSession(session)} />
      <IconButton codicon="output" label="Open this session's logs" onClick={() => revealLogs(session)} />
    </header>
  );
}

function Figure({ label, value, sub, bad }: { label: string; value: React.ReactNode; sub?: React.ReactNode; bad?: boolean }) {
  return (
    <div className="ho-pane-figure">
      <dt>{label}</dt>
      <dd className={bad ? "ho-tone-bad" : undefined}>{value ?? "—"}</dd>
      {sub ? <dd className="ho-pane-figure-sub">{sub}</dd> : null}
    </div>
  );
}

/**
 * The conversation's totals over the turns the pane holds. Turns, tokens,
 * cost and errors are the Live view's figures (deriveStats); tool calls and
 * subagent tokens come from the store's session row, when it answered one.
 */
export function SessionTotals({ rows, session }: { rows: TraceRow[]; session: SessionRow | null }) {
  const stats = deriveStats(rows);
  const durations = rows.map((r) => r.durationMs);
  const total = durations.reduce((sum, d) => sum + d, 0);
  const subTokens = session?.subagentTokens ? fmtTokens(session.subagentTokens) : null;
  return (
    <dl className="ho-pane-figures">
      <Figure label="Turns" value={fmtInt(stats.turns)} />
      <Figure
        label="Tokens"
        value={stats.tokens != null ? fmtInt(stats.tokens) : null}
        sub={subTokens ? `incl. ${subTokens} subagent` : stats.tokens == null ? "not recorded" : null}
      />
      <Figure label="Cost" value={stats.cost != null ? fmtCost(stats.cost) : null} sub={stats.cost == null ? "no pricing data" : null} />
      <Figure label="Tool calls" value={session?.toolCalls != null ? fmtInt(session.toolCalls) : null} />
      <Figure label="Errors" value={fmtInt(stats.errors)} sub={stats.errors ? `turn${stats.errors === 1 ? "" : "s"} failed` : null} bad={stats.errors > 0} />
      <Figure label="Time" value={fmtDurationMs(total)} sub={`${fmtDurationMs(total / rows.length)} per turn`} />
    </dl>
  );
}
