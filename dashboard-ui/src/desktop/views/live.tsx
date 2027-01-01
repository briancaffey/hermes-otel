// Live: what the agent is doing now. The last hour of turns from the store
// inside the Hermes process (no backend needed), headline figures over that
// window, an activity strip, and the newest turns; opening one shows its
// trace beside the list.
import * as React from "react";
import { Switch, useValue } from "@hermes/plugin-sdk";

import { clip, fmtCost, fmtInt, type Kind } from "../../core/lib";
import { clock, type Channel } from "../../core/theater";
import { BUCKETS, BUCKET_S, activityBuckets, deriveStats } from "../../core/live-stats";
import { LOCAL, lookbackLabel } from "../../core/params";

import { RECENT_TURNS, fault, useLiveStatus, useRecentTurns } from "../data";
import { TraceInspector } from "../inspector";
import { TurnRow } from "../rows";
import { $openTrace, $prefs, $range, $paused, closeTrace, hidesMcp, openTrace, setPref, watch } from "../state";
import { useChannels } from "../theater/tape";
import { Bars, Blank, Busy, Fault, KindDot, Split, Stat } from "../ui";

/** A process reports its running spans every few seconds; after this long without one it is gone. */
const LOST_AFTER_NS = 25e9;

/** What the agents are doing at this moment, one line each, each a way into the theater. */
function RunningNow({ channels, nowNs, compact }: { channels: Channel[]; nowNs: number; compact: boolean }) {
  return (
    <section className="ho-now" aria-label="Running now">
      {channels.map((c) => (
        <button key={c.traceId} type="button" className="ho-now-row" data-tone={c.tone} onClick={() => watch(c.traceId)}>
          <span className="ho-now-time ho-num">{clock(nowNs - c.start)}</span>
          <span className="ho-now-main">
            <span className="ho-now-doing">{clip(c.doing, 160)}</span>
            <span className="ho-now-prompt">{clip(c.prompt, 200) || "No recorded prompt"}</span>
          </span>
          {compact ? null : <span className="ho-now-watch">Watch</span>}
        </button>
      ))}
    </section>
  );
}

export function LiveView() {
  const status = useLiveStatus();
  const storeOff = status.data?.live === false;
  const hours = useValue($range);
  const turns = useRecentTurns(!storeOff, hours);
  const open = useValue($openTrace);
  const mcpPrefs = useValue($prefs);
  const { showPings } = mcpPrefs;
  const paused = useValue($paused);
  const now = useChannels(1000, !storeOff && !paused);
  const channels = now.data?.channels ?? [];

  if (storeOff) {
    return (
      <Blank title="The local store is off">
        {status.data?.reason || "Set local_store.enabled: true in hermes_otel.yaml (it is on by default), then run a turn."}
        {status.data?.path ? <div className="ho-mono">{status.data.path}</div> : null}
      </Blank>
    );
  }

  const all = turns.data || [];
  const rows = all.filter((t) => !hidesMcp(mcpPrefs, t.rootName, t.error));
  // A running turn is in the strip above with what it is doing; the list has those that ended.
  // One that is in neither, and has been silent for a while, lost its process.
  const nowNs = now.data?.nowNs;
  const ended = rows
    .filter((t) => !channels.some((c) => c.traceId === t.traceId))
    .map((t) => (t.partial && nowNs && nowNs - t.endNs > LOST_AFTER_NS ? { ...t, lost: true } : t));
  const hiddenPings = all.length - rows.length;
  const stats = deriveStats(rows);
  const kinds = (Object.keys(stats.byKind) as Kind[]).sort((a, b) => (stats.byKind[b] || 0) - (stats.byKind[a] || 0)).slice(0, 7);
  const error = fault(turns.error) || fault(status.error);

  const list = (
    <>
      {open ? null : (
        <div className="ho-live-top">
          <div className="ho-stats">
            <Stat label="Cost" value={stats.cost != null ? fmtCost(stats.cost) : null} sub={stats.cost == null ? "no pricing data" : undefined} />
            <Stat label="Tokens" value={stats.tokens != null ? fmtInt(stats.tokens) : null} sub={stats.tokens == null ? "not recorded" : undefined} />
            <Stat label="Turns" value={fmtInt(stats.turns)} />
            <Stat label="Spans" value={stats.spans != null ? fmtInt(stats.spans) : null} />
            <Stat label="Errors" value={fmtInt(stats.errors)} tone={stats.errors ? "bad" : undefined} />
          </div>
          <div className="ho-live-activity">
            <Bars values={activityBuckets(rows)} label={`spans finished per ${BUCKET_S} seconds over the last ${BUCKETS * BUCKET_S} seconds`} />
            <div className="ho-live-kinds">
              {kinds.map((k) => (
                <span key={k} className="ho-kind-tag">
                  <KindDot kind={k} />
                  {k.replace("_", " ")} <span className="ho-num">{stats.byKind[k]}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
      {channels.length ? <RunningNow channels={channels} nowNs={now.data?.nowNs ?? 0} compact={!!open} /> : null}
      {error ? <Fault error={error} onRetry={() => void turns.refetch()} /> : null}
      {status.data?.write_error ? (
        <Fault error={{ status: null, kind: "config", text: "The local store could not be written", detail: String(status.data.write_error), hint: null }} />
      ) : null}
      <div className="ho-list-caption">
        <span>
          Last {lookbackLabel(hours)}, newest {RECENT_TURNS} turns
        </span>
        <span className="ho-spacer" />
        <label className="ho-inline-toggle">
          <Switch size="xs" checked={showPings} onCheckedChange={(on: boolean) => setPref("showPings", on)} aria-label="Show MCP connection traffic" />
          MCP traffic{hiddenPings ? ` (${hiddenPings} hidden)` : ""}
        </label>
      </div>
      {turns.isLoading ? (
        <Busy />
      ) : ended.length === 0 && channels.length ? null : ended.length === 0 ? (
        <Blank title="Waiting for activity">
          Send a message in any chat. Each turn appears here as it runs; open one to see every span, its timing and its attributes.
        </Blank>
      ) : (
        <div className="ho-rows">
          {ended.map((row) => (
            <TurnRow key={row.traceId} row={row} compact={!!open} selected={open?.traceId === row.traceId} onOpen={(r) => openTrace(r.traceId, r, LOCAL)} />
          ))}
        </div>
      )}
    </>
  );

  return (
    <Split open={!!open} list={list} detail={open ? <TraceInspector traceId={open.traceId} row={open.row} source={LOCAL} onClose={closeTrace} /> : null} />
  );
}
