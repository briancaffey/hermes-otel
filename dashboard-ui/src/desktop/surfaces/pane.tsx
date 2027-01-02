// The "Telemetry" pane beside a chat: the OpenTelemetry record of the
// conversation in focus, from the local store, refreshed while the agent works.
// Its totals, a bar per turn, and the turns themselves, each opening its trace
// on the page.
//
// The chat is `focusedStoredSessionId`, the id Hermes hands the agent and so
// the `hermes.session_id` on its spans. After a context compression the chat
// carries a new id; turns from before it stay under the earlier one, which the
// pane does not try to resolve.
import * as React from "react";
import { atom, host, SegmentedControl, useQuery, useValue } from "@hermes/plugin-sdk";

import { rowFromLive, type SessionRow, type TraceRow } from "../../core/lib";
import { DEFAULT_FILTERS, LOCAL } from "../../core/params";

import { fault, useLiveStatus, usePollMs, useScope } from "../data";
import { client } from "../host";
import { TurnRow } from "../rows";
import { $prefs, hidesMcp, revealTrace, setPref, type Prefs } from "../state";
import { Blank, Busy, Fault } from "../ui";
import { TurnChart } from "./session/chart";
import { LiveTurn } from "./session/live";
import { PaneHeader, SessionTotals } from "./session/summary";

/** How far back the pane looks for the chat's turns: a week, the store's usual reach. */
const LOOKBACK_HOURS = 168;
/** The newest turns the pane lists. */
const TURNS = 200;
/** Sessions asked of `/local/sessions` to find this one's tool calls; the chat in focus is nearly always among the newest. */
const SESSIONS = 50;

// Stands in for the host atom on a Desktop that does not publish it.
const absent = atom<string | null>(null);

function useFocusedSession(): string | null {
  return useValue<string | null>(host.state?.focusedStoredSessionId ?? absent);
}

/** The chat's turns, newest first. */
function useSessionTurns(session: string | null, enabled: boolean) {
  const scope = useScope();
  return useQuery<TraceRow[]>({
    queryKey: [...scope, "pane-turns", session, LOOKBACK_HOURS, TURNS],
    queryFn: async () => {
      const traces = await client.liveSessionTurns({ ...DEFAULT_FILTERS, lookback: LOOKBACK_HOURS }, session!, TURNS);
      return traces.map(rowFromLive).sort((a, b) => b.startNs - a.startNs);
    },
    enabled: enabled && !!session,
    refetchInterval: usePollMs(),
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous,
  });
}

/** The store's aggregate row for the chat (tool calls, subagent tokens). Refreshed less often: it summarises every session. */
function useSessionRow(session: string | null, enabled: boolean) {
  const scope = useScope();
  const pollMs = usePollMs();
  const q = useQuery<any>({
    queryKey: [...scope, "pane-sessions", LOOKBACK_HOURS, SESSIONS],
    queryFn: () => client.liveSessions(LOOKBACK_HOURS, SESSIONS),
    enabled: enabled && !!session,
    refetchInterval: pollMs && Math.max(pollMs, 10_000),
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous,
  });
  const rows: SessionRow[] = q.data?.sessions || [];
  return rows.find((r) => r.session === session) || null;
}

/**
 * The live view's turn: the one that is running. Once it ends it stays up (a
 * short follow-up trace, such as naming the chat, does not take its place)
 * until the next turn runs. With none watched yet, the newest.
 */
export function pickLiveRow(rows: TraceRow[], watchedId: string | null): TraceRow {
  return rows.find((r) => r.partial) || rows.find((r) => r.traceId === watchedId) || rows[0];
}

export function SessionPane() {
  const session = useFocusedSession();
  const status = useLiveStatus();
  const storeOn = status.data?.live === true;
  const turns = useSessionTurns(session, storeOn);
  const sessionRow = useSessionRow(session, storeOn);
  const mcpPrefs = useValue($prefs);
  const { paneView = "summary" } = mcpPrefs;

  const watched = React.useRef<{ session: string | null; traceId: string | null }>({ session: null, traceId: null });
  const liveRow = (rows: TraceRow[]): TraceRow => {
    if (watched.current.session !== session) watched.current = { session, traceId: null };
    const row = pickLiveRow(rows, watched.current.traceId);
    if (row.partial) watched.current.traceId = row.traceId;
    return row;
  };

  return <div className="ho-pane">{body()}</div>;

  function body(): React.ReactNode {
    if (status.isError) {
      return (
        <Blank title="The OpenTelemetry plugin API is not reachable">
          The Desktop half is loaded but the Python half is not answering. List <span className="ho-mono">hermes_otel</span> under{" "}
          <span className="ho-mono">plugins.enabled</span> in config.yaml, then restart the gateway.
        </Blank>
      );
    }
    if (status.data?.live === false) {
      return (
        <Blank title="The local store is off">
          {status.data.reason || "Set local_store.enabled: true in hermes_otel.yaml (it is on by default), then run a turn."}
        </Blank>
      );
    }
    if (!session) return <Blank title="No turns yet">Send a message: this chat's turns will appear here.</Blank>;
    if (status.isLoading || turns.isLoading) return <Busy />;

    const error = fault(turns.error);
    const all = turns.data || [];
    const rows = all.filter((t) => !hidesMcp(mcpPrefs, t.rootName, t.error));
    const open = (row: TraceRow) => revealTrace(row.traceId, LOCAL);
    return (
      <>
        <PaneHeader session={session} rows={rows} />
        <div className="ho-pane-switch">
          <SegmentedControl
            options={[
              { id: "summary", label: "Summary" },
              { id: "live", label: "Live trace" },
            ]}
            value={paneView}
            onChange={(id: string) => setPref("paneView", id as Prefs["paneView"])}
            sizing="content"
            aria-label="What the pane shows"
          />
        </div>
        {error ? <Fault error={error} onRetry={() => void turns.refetch()} /> : null}
        {rows.length === 0 ? (
          error ? null : (
            <Blank title="No turns yet">Send a message: this chat's turns will appear here.</Blank>
          )
        ) : paneView === "live" ? (
          <LiveTurn key={liveRow(rows).traceId} row={liveRow(rows)} />
        ) : (
          <>
            <SessionTotals rows={rows} session={sessionRow} />
            <TurnChart rows={rows} onOpen={open} />
            <div className="ho-pane-label ho-pane-turns-label">Turns, newest first</div>
            <div className="ho-rows">
              {rows.map((row) => (
                <TurnRow key={row.traceId} row={row} compact onOpen={open} />
              ))}
            </div>
            <div className="ho-pane-foot">
              {all.length >= TURNS ? `The newest ${TURNS} turns of the last 7 days. ` : "The last 7 days. "}
              Turns from before a context compression carry the chat's earlier id and are not listed.
            </div>
          </>
        )}
      </>
    );
  }
}
