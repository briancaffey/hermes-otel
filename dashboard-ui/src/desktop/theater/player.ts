// The theater's clock. Live, it runs a little behind the server's: spans reach
// the browser in batches, and with the delay every one of them is already here
// when its moment comes, so a tool that took five milliseconds is seen to
// start and end rather than to appear. In a replay it runs from any moment, at
// any speed, or stands still.
import * as React from "react";

/** How far behind the server the live clock runs (ns). */
export const LIVE_DELAY_NS = 1.3e9;
export const RATES = [1, 2, 4, 8] as const;

export type Player = {
  live: boolean;
  playing: boolean;
  rate: number;
  /** The moment on stage, in unix ns. */
  now: () => number;
  goLive: () => void;
  seek: (t: number) => void;
  play: (from?: number) => void;
  pause: () => void;
  setRate: (rate: number) => void;
};

type Tape = { live: boolean; playing: boolean; rate: number; at: number; mark: number };

/** `limit` is the last moment there is anything to show (the turn's end), or null while it runs. */
export function usePlayer(skewNs: number, start: number, limit: number | null): Player {
  const ref = React.useRef<Tape>({ live: true, playing: false, rate: 1, at: 0, mark: 0 });
  const bounds = React.useRef({ skewNs, start, limit });
  bounds.current = { skewNs, start, limit };
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  return React.useMemo(() => {
    const t = ref.current;
    const liveNow = () => Date.now() * 1e6 + bounds.current.skewNs - LIVE_DELAY_NS;
    const end = () => bounds.current.limit ?? liveNow();
    const now = () => {
      if (t.live) return liveNow();
      const at = t.playing ? t.at + (performance.now() - t.mark) * 1e6 * t.rate : t.at;
      return Math.min(at, end());
    };
    const set = (patch: Partial<Tape>) => {
      const at = now();
      Object.assign(t, { at, mark: performance.now() }, patch);
      redraw();
    };
    return {
      get live() {
        return t.live;
      },
      get playing() {
        return t.playing;
      },
      get rate() {
        return t.rate;
      },
      now,
      goLive: () => set({ live: true, playing: false, rate: 1 }),
      seek: (at: number) => set({ live: false, at: Math.max(bounds.current.start, Math.min(at, end())) }),
      play: (from?: number) => set({ live: false, playing: true, ...(from == null ? {} : { at: from }) }),
      pause: () => set({ live: false, playing: false }),
      setRate: (rate: number) => set({ rate }),
    };
  }, []);
}

/** Draws again every `ms` while `on`. */
export function useTick(ms: number, on = true): void {
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (!on) return;
    const id = setInterval(tick, ms);
    return () => clearInterval(id);
  }, [ms, on]);
}
