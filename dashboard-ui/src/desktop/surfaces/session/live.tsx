// The chat pane's live view: the chat's newest turn drawn as a waterfall while
// it runs. Spans land as they finish, the time axis moves with the clock, and
// the stretch since the last finished span stands for the step in flight.
import * as React from "react";

import { fmtDurationMs, fmtInt, type TraceRow } from "../../../core/lib";
import { LOCAL } from "../../../core/params";

import { useTraceDetail } from "../../data";
import { Waterfall } from "../../inspector/waterfall";
import { turnState } from "../../rows";
import { revealTrace, watch } from "../../state";
import { openPage } from "../../host";
import { Blank, Busy, Fault, IconButton, StateDot } from "../../ui";

/** How often a running turn's spans are asked for. */
const LIVE_POLL_MS = 1000;

/** The turn's age in ms, counted against the clock while it runs. */
function useElapsedMs(startNs: number, running: boolean): number {
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (!running) return;
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [running]);
  return Math.max(0, Date.now() - startNs / 1e6);
}

export function LiveTurn({ row }: { row: TraceRow }) {
  const q = useTraceDetail(LOCAL, row.traceId, row, LIVE_POLL_MS);
  const { detail, loading, error, refetch } = q;
  // Until the spans have loaded, the list's word on whether the turn is running stands.
  const running = loading ? row.partial : q.running;
  const elapsedMs = useElapsedMs(row.startNs, running);
  const open = () => revealTrace(row.traceId, LOCAL);
  const stage = () => {
    watch(row.traceId, !running);
    openPage();
  };
  const state = running ? "running" : turnState(row);
  const spans = detail?.all.length ?? 0;
  return (
    <section className="ho-pane-live" aria-label="The newest turn, live">
      <div className="ho-pane-live-head">
        <StateDot state={state} label={running ? "in progress" : state === "error" ? "failed" : "finished"} />
        <span className="ho-pane-live-title">{running ? "Turn in progress" : state === "error" ? "Last turn, failed" : "Last turn"}</span>
        <span className="ho-num ho-muted">{fmtDurationMs(running ? elapsedMs : row.durationMs)}</span>
        <span className="ho-num ho-muted">
          {fmtInt(spans)} span{spans === 1 ? "" : "s"}
        </span>
        <span className="ho-spacer" />
        <IconButton codicon="play-circle" label={running ? "Watch this turn in the theater" : "Replay this turn in the theater"} onClick={stage} />
        <IconButton codicon="link-external" label="Open this turn on the OpenTelemetry page" onClick={open} />
      </div>
      {error ? <Fault error={error} onRetry={() => void refetch()} /> : null}
      {!detail || detail.all.length === 0 ? (
        loading ? (
          <Busy label="Loading spans" />
        ) : error ? null : (
          <Blank title="No spans yet">The turn's first span has not finished.</Blank>
        )
      ) : (
        <Waterfall roots={detail.roots} all={detail.all} selectedId={null} onSelect={open} running={running} compact live />
      )}
      <p className="ho-pane-foot">
        {running ? "A span appears when it finishes; the pulsing bar is the step still running. " : "A new turn shows here once its first span finishes. "}
        Select a span to open the turn on the OpenTelemetry page.
      </p>
    </section>
  );
}
