// The spans of one turn as the theater reads them: what has finished is asked
// for once and kept, what is running is asked for again each time. A turn
// watched for an hour therefore costs the same per second as one just opened.
import { useQuery } from "@hermes/plugin-sdk";

import { SPAN_TURN } from "../../core/lib";
import { channelsOf, type Channel, type StageSpan } from "../../core/theater";

import { useScope } from "../data";
import { client } from "../host";

/** How often the running turn and the list of running turns are asked for. */
const POLL_MS = 700;
const IDLE_MS = 2500;
const PAGE = 600;
const KEEP = 12;

type Tape = { cursor: number; done: Map<string, StageSpan>; open: StageSpan[] };
/** What the theater draws: the spans, and the server's clock less this machine's (ns). */
export type Reel = { traceId: string; spans: StageSpan[]; running: boolean; skewNs: number };

const tapes = new Map<string, Tape>();

/** What was running when the turn's process went away: the turn is now neither running nor finished. */
function lostSpans(before: StageSpan[], open: StageSpan[], done: Map<string, StageSpan>, nowNs: number): StageSpan[] {
  const gone = before.filter((s) => !done.has(s.span_id) && !open.some((o) => o.span_id === s.span_id));
  if (!gone.some((s) => s.name === SPAN_TURN)) return [];
  return gone.map((s) => ({ ...s, open: false, lost: true, end_time_unix_nano: nowNs, status: "UNSET" }));
}

export async function pull(key: string, traceId: string): Promise<Reel> {
  const tape: Tape = tapes.get(key) ?? { cursor: 0, done: new Map(), open: [] };
  tapes.delete(key);
  tapes.set(key, tape); // the last one used is the last one dropped
  while (tapes.size > KEEP) tapes.delete(tapes.keys().next().value as string);
  let r = await client.theater(traceId, tape.cursor);
  for (;;) {
    for (const s of r.spans) tape.done.set(s.span_id, s);
    const more = r.cursor > tape.cursor && r.spans.length >= PAGE;
    tape.cursor = Math.max(tape.cursor, r.cursor);
    if (!more) break;
    r = await client.theater(traceId, tape.cursor);
  }
  const open = r.open.filter((s) => !tape.done.has(s.span_id));
  for (const s of lostSpans(tape.open, open, tape.done, r.now_ns)) tape.done.set(s.span_id, s);
  tape.open = open;
  return { traceId, spans: [...tape.done.values(), ...open], running: open.length > 0, skewNs: r.now_ns - Date.now() * 1e6 };
}

/** One turn's spans, kept up to date while it runs. */
export function useReel(traceId: string | null) {
  const scope = useScope();
  const key = [...scope, traceId].join("\u0000");
  return useQuery<Reel>({
    queryKey: [...scope, "theater", traceId],
    queryFn: () => pull(key, traceId as string),
    enabled: !!traceId,
    refetchInterval: (q: { state: { data: Reel | undefined } }) => (q.state.data && !q.state.data.running ? IDLE_MS : POLL_MS),
    staleTime: 0,
    retry: 1,
  });
}

/** The turns running now, in every process that writes this agent's store. */
export function useChannels(everyMs = 1000, enabled = true) {
  const scope = useScope();
  return useQuery<{ live: boolean; channels: Channel[]; nowNs: number }>({
    queryKey: [...scope, "theater-now"],
    queryFn: async () => {
      const r = await client.localNow();
      return { live: r.live, channels: channelsOf(r.open, r.now_ns), nowNs: r.now_ns };
    },
    enabled,
    refetchInterval: everyMs,
    staleTime: 0,
    retry: 1,
  });
}
