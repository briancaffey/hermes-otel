// Theater: one running turn, told so that a room can follow it. The act on
// stage is a sentence and the thing itself (the terminal, the diff, the plan);
// beside it the turn so far, below it the score. It follows the agent from
// turn to turn by itself, and any turn can be played again from the start.
//
//   tape.ts     the spans, read as they come
//   player.ts   the clock: live, or any earlier moment
//   score.tsx   the timeline
//   screen.tsx  what the agent is looking at
//   script.tsx  the steps so far
//
// What is on stage at a moment is core/theater.ts `stageAt`; nothing here
// decides what a span means.
import * as React from "react";
import { Codicon, cn, useValue } from "@hermes/plugin-sdk";

import { clip, fmtCost, fmtTokens } from "../../core/lib";
import { clock, momentOf, nextWatch, beats, stageAt, type Channel, type Stage, type StageSpan } from "../../core/theater";

import { fault, useLiveStatus, useRecentTurns } from "../data";
import { $prefs, $watch, hidesMcp, leaveTheater, watch } from "../state";
import { Blank, Busy, Fault, IconButton } from "../ui";
import { Markdown } from "../inspector/markdown";

import { RATES, usePlayer, useTick, type Player } from "./player";
import { Score } from "./score";
import { ScreenView, screenPath } from "./screen";
import { Script } from "./script";
import { useChannels, useReel, type Reel } from "./tape";

/** How often the stage is looked at again; it is only rebuilt when a span started or ended since. */
const LOOK_MS = 100;
/** The pointer and the controls step aside after this long without a movement, in full screen. */
const QUIET_MS = 3000;
const NO_SPANS: StageSpan[] = [];

/** The stage at the player's moment, rebuilt when something started or ended, and once a second while it runs. */
function useStage(spans: StageSpan[], player: Player): Stage {
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  const seen = React.useRef("");
  const keyAt = (t: number) => `${momentOf(spans, t)}:${Math.floor(t / 1e9)}`;
  React.useEffect(() => {
    const id = setInterval(() => {
      if (keyAt(player.now()) !== seen.current) redraw();
    }, LOOK_MS);
    return () => clearInterval(id);
  });
  const now = player.now();
  const key = keyAt(now);
  seen.current = key;
  // `now` only matters where it moves the key.
  return React.useMemo(() => stageAt(spans, now), [spans, key]);
}

/** Time since a moment, redrawn by itself so the rest of the stage is not. */
function Since({ from, to, player }: { from: number; to?: number | null; player: Player }) {
  useTick(100, to == null);
  return <span className="ho-num">{clock((to ?? player.now()) - from)}</span>;
}

const STATUS: Record<Stage["state"], string> = {
  idle: "",
  thinking: "Thinking",
  tool: "Working",
  waiting: "Waiting for a person",
  delegating: "Delegating",
  done: "Finished in",
  failed: "Did not finish, after",
  stopped: "Stopped after",
};

/** What the agent is doing, as one sentence, its words about it, and the thing itself. */
function Act({ stage, player }: { stage: Stage; player: Player }) {
  const { act, focus, state } = stage;
  const over = stage.end != null;
  const answer = over && focus?.kind === "answer" ? focus.text : null;
  const opening = !over && !act && !stage.voice;
  const lost = state === "stopped" && stage.headline.verb === "Stopped reporting";
  const verb = state === "delegating" ? stage.headline.verb : act?.verb;
  const path = screenPath(focus?.screen ?? null);
  // The content may belong to an earlier act than the sentence: then it says whose it is.
  const caption =
    focus && act && focus.id !== act.id && !over
      ? [focus.verb, focus.object].filter(Boolean).join(" ")
      : path && !(act?.object || "").endsWith(path)
        ? path
        : null;
  return (
    <section className="ho-th-act" aria-live="off">
      <p className="ho-th-status">
        <span className="ho-th-status-word">{state === "thinking" ? stage.headline.verb : lost ? "Stopped reporting after" : STATUS[state]}</span>{" "}
        <Since from={over ? stage.start : stage.headline.since} to={stage.end} player={player} />
        {stage.also.length ? <span className="ho-th-also">also {stage.also.join(", ")}</span> : null}
      </p>
      {opening ? (
        <h2 key="opening" className="ho-th-opening">
          {clip(stage.prompt, 420) || "A turn has started"}
        </h2>
      ) : answer ? null : (
        <h2 key={act?.id ?? "act"} className="ho-th-sentence" data-bad={act?.bad ? "" : undefined}>
          {over && state !== "done" && stage.headline.object ? (
            stage.headline.object
          ) : (
            <>
              {verb} {act?.object && state !== "delegating" ? <span className={act.mono ? "ho-th-mono" : undefined}>{clip(act.object, 180)}</span> : null}
              {act?.outcome ? (
                <span className="ho-th-outcome" data-long={act.outcome.length > 36 ? "" : undefined}>
                  {act.outcome}
                </span>
              ) : null}
            </>
          )}
        </h2>
      )}
      {lost ? <p className="ho-th-voice">The process that ran this turn went away before the turn ended. This is what it had recorded.</p> : null}
      {stage.voice && !over ? (
        <div key={stage.voice} className="ho-th-voice">
          <Markdown text={clip(stage.voice.split(/\n{2,}/)[0], 420) || ""} />
        </div>
      ) : null}
      {answer ? (
        <div key="answer" className="ho-th-answer" tabIndex={0} role="region" aria-label="The answer">
          <Markdown text={answer.slice(0, 20_000)} />
        </div>
      ) : focus?.screen ? (
        <div key={`${focus.id}-${focus.screen.t}`} className="ho-th-screen" data-kind={focus.screen.t}>
          {caption ? <p className="ho-th-caption">{caption}</p> : null}
          <ScreenView screen={focus.screen} stage={stage} player={player} />
        </div>
      ) : focus?.kind === "error" && focus.text ? (
        <div key={focus.id} className="ho-th-screen">
          <pre className="ho-th-body ho-th-out ho-th-out-bad">{focus.text}</pre>
        </div>
      ) : (
        <div className="ho-th-empty" />
      )}
    </section>
  );
}

const PART = [
  ["model", "model"],
  ["tool", "tools"],
  ["agent", "subagents"],
  ["wait", "waiting"],
  ["other", "other"],
] as const;

function Figures({ stage, player }: { stage: Stage; player: Player }) {
  const f = stage.figures;
  const total = Object.values(stage.split).reduce((a, b) => a + b, 0) || 1;
  const parts = PART.map(([key, label]) => ({ key, label, pct: (stage.split[key] / total) * 100 })).filter((p) => p.pct >= 1);
  const item = (label: string, value: React.ReactNode, tone?: string) => (
    <div className="ho-th-fig" data-tone={tone}>
      <dd className="ho-num">{value}</dd>
      <dt>{label}</dt>
    </div>
  );
  return (
    <dl className="ho-th-figs">
      {item("elapsed", <Since from={stage.start} to={stage.end} player={player} />)}
      {item("model calls", f.calls)}
      {item("tool calls", f.tools)}
      {f.errors ? item(f.errors === 1 ? "error" : "errors", f.errors, "bad") : null}
      {f.tokens != null ? item("tokens", fmtTokens(f.tokens)) : null}
      {f.context != null ? item("in context", fmtTokens(f.context)) : null}
      {f.cost != null ? item("cost", fmtCost(f.cost)) : null}
      <div className="ho-th-split" role="img" aria-label={`Time: ${parts.map((p) => `${p.label} ${Math.round(p.pct)}%`).join(", ")}`}>
        <span className="ho-th-split-bar">
          {parts.map((p) => (
            <span key={p.key} data-tone={p.key} style={{ width: `${p.pct}%` }} />
          ))}
        </span>
        <span className="ho-th-split-key">
          {parts.map((p) => (
            <span key={p.key} data-tone={p.key}>
              {p.label} {Math.round(p.pct)}%
            </span>
          ))}
        </span>
      </div>
    </dl>
  );
}

function Transport({ stage, player }: { stage: Stage; player: Player }) {
  const over = stage.end != null;
  if (player.live && !over)
    return (
      <p className="ho-th-live">
        <span className="ho-th-live-dot" aria-hidden="true" />
        Live
      </p>
    );
  if (player.live)
    return (
      <button type="button" className="ho-th-btn" onClick={() => player.play(stage.start)}>
        <Codicon name="debug-restart" /> Replay
      </button>
    );
  return (
    <div className="ho-th-transport" role="group" aria-label="Replay">
      <button type="button" className="ho-th-btn" onClick={() => (player.playing ? player.pause() : player.play(over ? stage.start : undefined))}>
        <Codicon name={player.playing && !over ? "debug-pause" : "play"} /> {player.playing && !over ? "Pause" : "Play"}
      </button>
      <span className="ho-th-rates" role="group" aria-label="Speed">
        {RATES.map((r) => (
          <button key={r} type="button" className="ho-th-rate ho-num" aria-pressed={player.rate === r} onClick={() => player.setRate(r)}>
            {r}×
          </button>
        ))}
      </span>
      <button type="button" className="ho-th-btn" onClick={player.goLive}>
        <Codicon name="debug-continue" /> Back to now
      </button>
    </div>
  );
}

/** The other turns running now, each with what it is doing. */
function Channels({ channels, current, nowNs }: { channels: Channel[]; current: string | null; nowNs: number }) {
  if (channels.length < 2) return null;
  return (
    <nav className="ho-th-channels" aria-label="Turns running now">
      {channels.slice(0, 8).map((c) => (
        <button
          key={c.traceId}
          type="button"
          className="ho-th-channel"
          data-tone={c.tone}
          aria-pressed={c.traceId === current}
          onClick={() => watch(c.traceId)}
        >
          <span className="ho-th-channel-prompt">{clip(c.prompt, 90) || "A turn"}</span>
          <span className="ho-th-channel-doing">
            <span className="ho-num">{clock(nowNs - c.start)}</span> {clip(c.doing, 80)}
          </span>
        </button>
      ))}
    </nav>
  );
}

/** Full screen for the theater's own element; where the browser refuses, it stays over the window. */
function useFullScreen(ref: React.RefObject<HTMLElement | null>): [boolean, () => void] {
  const [full, setFull] = React.useState(false);
  React.useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement && document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, [ref]);
  const toggle = React.useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void ref.current?.requestFullscreen?.().catch(() => {});
  }, [ref]);
  return [full, toggle];
}

/** True once the pointer has not moved for a while. */
function useQuiet(on: boolean): boolean {
  const [quiet, setQuiet] = React.useState(false);
  React.useEffect(() => {
    if (!on) return setQuiet(false);
    let id: ReturnType<typeof setTimeout>;
    const wake = () => {
      setQuiet(false);
      clearTimeout(id);
      id = setTimeout(() => setQuiet(true), QUIET_MS);
    };
    wake();
    const events = ["pointermove", "pointerdown", "keydown"];
    for (const e of events) window.addEventListener(e, wake);
    return () => {
      clearTimeout(id);
      for (const e of events) window.removeEventListener(e, wake);
    };
  }, [on]);
  return quiet;
}

export function Theater() {
  const root = React.useRef<HTMLDivElement>(null);
  const status = useLiveStatus();
  const off = status.data?.live === false;
  const target = useValue($watch);
  const now = useChannels(1000, !off);
  const prefs = useValue($prefs);
  // Nothing running: the last turn is on stage until the next one begins.
  const [ended, setEnded] = React.useState(false);
  const recent = useRecentTurns(!off && (!target.traceId || ended), 24 * 7);
  const turns = React.useMemo(
    () => (recent.data || []).filter((t) => !t.background && !hidesMcp(prefs, t.rootName, t.error) && t.rootKind !== "other"),
    [recent.data, prefs]
  );
  const last = turns[0]?.traceId ?? null;
  const channels = now.data?.channels ?? [];
  const traceId = target.traceId ?? channels[0]?.traceId ?? (now.data ? last : null);

  const reel = useReel(traceId);
  // The turn before stays on stage until the first spans of the next are here.
  const held = React.useRef<Reel | null>(null);
  if (reel.data?.spans.length) held.current = reel.data;
  const spans = (traceId && held.current?.spans) || NO_SPANS;
  const bounds = React.useMemo(() => {
    const st = stageAt(spans, Infinity);
    return { start: st.start, end: reel.data?.running ? null : st.end };
  }, [spans, reel.data?.running]);
  const player = usePlayer(reel.data?.skewNs ?? 0, bounds.start, bounds.end);
  const stage = useStage(spans, player);
  const [full, toggleFull] = useFullScreen(root);
  const quiet = useQuiet(full);

  // ── from one turn to the next ──
  const session = stage.session;
  React.useEffect(() => {
    setEnded(bounds.end != null);
    if (!player.live || !now.data) return;
    // Right after a change the spans here are still the turn before's, and its
    // end says nothing about the new one.
    const arrived = spans[0]?.trace_id === traceId;
    const next = nextWatch(
      traceId ? { traceId, session: arrived ? session : null, endedAt: arrived ? bounds.end : null } : null,
      now.data.channels.filter((c) => c.traceId === traceId || c.start < player.now()),
      now.data.nowNs,
      target.pinned,
      (arrived ? turns : []).map((t) => ({ traceId: t.traceId, session: t.session, start: t.startNs }))
    );
    if (next && next !== target.traceId) $watch.set({ traceId: next, pinned: target.pinned, replay: false });
  }, [now.data, turns, spans, traceId, session, bounds.end, player, player.live, target]); // a turn goes on stage once the clock has reached it
  React.useEffect(() => {
    if (target.replay && bounds.end != null && spans.length) {
      $watch.set({ ...target, replay: false });
      player.play(bounds.start);
    }
  }, [target, bounds, spans, player]);
  const shown = React.useRef(traceId);
  React.useEffect(() => {
    if (shown.current !== traceId && !target.replay) player.goLive();
    shown.current = traceId;
  }, [traceId, target.replay, player]);

  // ── keys ──
  const keys = React.useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const on = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || (on && /^(INPUT|TEXTAREA|SELECT)$/.test(on.tagName))) return;
    const jump = (d: 1 | -1) => {
      const at = player.now();
      const all = beats(stageAt(spans, bounds.end ?? at));
      const to = d > 0 ? all.find((b) => b > at + 1e6) : [...all].reverse().find((b) => b < at - 4e8);
      player.pause();
      player.seek((to ?? (d > 0 ? (bounds.end ?? at) : bounds.start)) + 1);
    };
    const toggle = () => {
      if (player.playing || (player.live && stage.end == null)) player.pause();
      else player.play(stage.end != null ? stage.start : undefined);
    };
    if (e.key === "Escape") {
      if (!full) leaveTheater();
    } else if (e.key === "f") toggleFull();
    else if (e.key === "l") player.goLive();
    else if (e.key === "ArrowLeft") jump(-1);
    else if (e.key === "ArrowRight") jump(1);
    else if (e.key === " " && on?.tagName !== "BUTTON") toggle();
    else return;
    e.preventDefault();
  };
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const error = fault(reel.error) || fault(now.error);
  const who = [
    stage.trigger === "user" || !stage.trigger ? null : stage.trigger.replace(/_/g, " "),
    stage.model,
    stage.turnNumber != null ? `turn ${stage.turnNumber}` : null,
  ].filter(Boolean);
  const opening = stage.end == null && !stage.act && !stage.voice;

  return (
    <div
      ref={root}
      className="ho-theater"
      data-tone={stage.tone}
      data-state={stage.state}
      data-quiet={quiet ? "" : undefined}
      data-full={full ? "" : undefined}
    >
      <div className="ho-th-light" aria-hidden="true" />
      <header className="ho-th-top">
        <p className="ho-th-prompt" title={stage.prompt || undefined} data-hidden={opening || !stage.turnId ? "" : undefined}>
          {clip(stage.prompt, 260)}
        </p>
        <p className="ho-th-who">{who.join("  ·  ")}</p>
        <div className="ho-th-actions">
          {target.pinned ? (
            <button
              type="button"
              className="ho-th-btn"
              title="Go to whichever turn runs next, in any chat"
              onClick={() => $watch.set({ ...target, pinned: false })}
            >
              <Codicon name="pinned" /> This chat only
            </button>
          ) : null}
          <IconButton
            codicon={full ? "screen-normal" : "screen-full"}
            label={full ? "Leave full screen (F)" : "Full screen (F)"}
            active={full}
            onClick={toggleFull}
          />
          <IconButton codicon="close" label="Leave the theater (Esc)" onClick={leaveTheater} />
        </div>
      </header>
      {off ? (
        <Blank title="The local store is off">
          The theater reads the turns as the local store records them. Set local_store.enabled: true in hermes_otel.yaml, then run a turn.
        </Blank>
      ) : error && !spans.length ? (
        <Fault error={error} onRetry={() => void reel.refetch()} />
      ) : !stage.turnId ? (
        traceId || !now.data || recent.isLoading ? (
          <Busy />
        ) : (
          <div className="ho-th-vacant">
            <h2 className="ho-th-opening">Nothing is running</h2>
            <p>Send a message in any chat, from any platform. The turn comes on stage as soon as it starts.</p>
          </div>
        )
      ) : (
        <>
          <Channels channels={channels} current={traceId} nowNs={now.data?.nowNs ?? 0} />
          <div className="ho-th-main" key={stage.turnId}>
            <Act stage={stage} player={player} />
            <Script stage={stage} player={player} />
          </div>
          <footer className={cn("ho-th-foot", !player.live && "ho-th-foot-replay")}>
            <div className="ho-th-row">
              <Figures stage={stage} player={player} />
              <Transport stage={stage} player={player} />
            </div>
            <Score stage={stage} player={player} limit={bounds.end} />
          </footer>
        </>
      )}
    </div>
  );
}
