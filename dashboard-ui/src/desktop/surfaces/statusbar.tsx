// The status-bar item: the last hour at a glance (turns, and failures when
// there are any), or "running" while a turn is in flight anywhere. Clicking it
// opens the page; its tooltip spells the figures out. It hides itself when the
// preference is off, the local store is off, or the plugin API does not answer.
import * as React from "react";
import { Tip, useValue } from "@hermes/plugin-sdk";

import { fmtCost, fmtInt, fmtTokens, isMcpKeepalivePing } from "../../core/lib";
import { deriveStats } from "../../core/live-stats";

import { RECENT_TURNS, useLiveStatus, useRecentTurns } from "../data";
import { openPage } from "../host";
import { $prefs } from "../state";
import { StateDot } from "../ui";

export function StatusItem() {
  const { statusItem } = useValue($prefs);
  return statusItem ? <StatusChip /> : null;
}

/** The tooltip: the item's figures in words. */
export function StatusTip({
  stats,
  count,
  capped,
  running,
  spans,
}: {
  stats: ReturnType<typeof deriveStats>;
  count: string;
  capped: boolean;
  running: boolean;
  spans: number | null;
}) {
  const tokens = fmtTokens(stats.tokens);
  return (
    <div className="ho-status-tip">
      <div>
        Last hour: {count} turn{stats.turns === 1 && !capped ? "" : "s"}
        {capped ? ` (figures over the newest ${RECENT_TURNS})` : ""}
      </div>
      <div>
        {fmtInt(stats.errors)} failed · {tokens ? `${tokens} tokens` : "tokens not recorded"} · {stats.cost != null ? fmtCost(stats.cost) : "no pricing data"}
      </div>
      {spans != null ? <div>{fmtInt(spans)} spans buffered</div> : null}
      <div>{running ? "A turn is running. " : ""}Click to open OpenTelemetry.</div>
    </div>
  );
}

function StatusChip() {
  const status = useLiveStatus();
  const storeOn = status.data?.live === true;
  const turns = useRecentTurns(storeOn);
  const { showPings } = useValue($prefs);
  if (!storeOn || status.isError || !turns.data) return null;

  const all = turns.data;
  const rows = showPings ? all : all.filter((t) => !isMcpKeepalivePing(t.rootName, t.error));
  const stats = deriveStats(rows);
  const running = rows.some((r) => r.partial);
  // The query asks for the newest RECENT_TURNS turns: a full page means there may be more.
  const capped = all.length >= RECENT_TURNS;
  const count = `${fmtInt(stats.turns)}${capped ? "+" : ""}`;
  return (
    <Tip label={<StatusTip stats={stats} count={count} capped={capped} running={running} spans={status.data.spans ?? null} />}>
      <button
        type="button"
        className="ho-status"
        aria-label={running ? "OpenTelemetry: a turn is running" : `OpenTelemetry: ${count} turns in the last hour, ${stats.errors} failed`}
        onClick={openPage}
      >
        <StateDot state={running ? "running" : stats.errors ? "error" : "ok"} />
        {running ? (
          <span>running</span>
        ) : (
          <>
            <span className="ho-num">
              {count} turn{stats.turns === 1 && !capped ? "" : "s"}
            </span>
            {stats.errors ? <span className="ho-num ho-status-bad">{fmtInt(stats.errors)} failed</span> : null}
          </>
        )}
      </button>
    </Tip>
  );
}
