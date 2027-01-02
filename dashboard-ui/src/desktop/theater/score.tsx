// The score: who did what when, one lane each for the model, the tools, the
// person it waits on and every subagent, under a playhead that moves with the
// theater's clock. Drawn on a canvas each frame, so a running bar grows
// instead of jumping from one refresh to the next. Dragging it goes back in time.
import * as React from "react";

import { stamp, type Bar, type Stage, type Tone } from "../../core/theater";

import type { Player } from "./player";

const LANE = 18;
const LANE_GAP = 7;
const AXIS = 20;
const OVERVIEW = 10;
const GUTTER = 148;
/** The most of a running turn the lanes show at once; the strip below always shows all of it. */
const WINDOW_S = 75;
const MIN_WINDOW_S = 16;
const MAX_LEVELS = 3;
const MAX_LANES = 8;

const TONES: Tone[] = ["model", "tool", "wait", "agent", "bad", "done", "idle"];
type Ink = Record<Tone, string> & { image: string; text: string; dim: string; line: string; page: string };

/** The theme's colours as the browser resolved them: a canvas cannot read a CSS variable. */
function readInk(probe: HTMLElement): Ink {
  const ink: any = {};
  for (const el of Array.from(probe.children) as HTMLElement[]) ink[el.dataset.ink as string] = getComputedStyle(el).color;
  return ink;
}

const STEPS_S = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];

function fitText(c: CanvasRenderingContext2D, text: string, width: number): string {
  if (c.measureText(text).width <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (c.measureText(`${text.slice(0, mid)}…`).width <= width) lo = mid;
    else hi = mid - 1;
  }
  return lo > 1 ? `${text.slice(0, lo)}…` : "";
}

/** A wall screen gets larger lanes and type, like the rest of the stage. */
const scaleFor = (width: number) => Math.max(1, width / 1900);

export function scoreHeight(stage: Stage): number {
  const rows = stage.lanes.slice(0, MAX_LANES).reduce((n, l) => n + Math.min(MAX_LEVELS, l.levels), 0);
  return Math.max(2, rows) * (LANE + LANE_GAP) + AXIS + OVERVIEW + 14;
}

export function Score({
  stage,
  player,
  limit,
}: {
  stage: Stage;
  player: Player;
  /** When the turn ended, also while an earlier moment of it is on stage. */ limit: number | null;
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const probe = React.useRef<HTMLSpanElement>(null);
  const live = React.useRef(stage);
  live.current = stage;
  const until = React.useRef(limit);
  until.current = limit;
  const view = React.useRef({ from: 0, to: 0, turn: "" });
  const [zoom, setZoom] = React.useState(1);
  const height = scoreHeight(stage) * zoom;
  React.useEffect(() => {
    const el = canvas.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setZoom(scaleFor(el.getBoundingClientRect().width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  React.useEffect(() => {
    const el = canvas.current;
    const c = el?.getContext?.("2d");
    if (!el || !c || !probe.current) return;
    let frame = 0;
    let ink = readInk(probe.current);
    let font = getComputedStyle(el).fontFamily;
    let inkAt = 0;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const draw = (at: number) => {
      frame = requestAnimationFrame(draw);
      const box = el.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      if (!box.width) return;
      if (el.width !== Math.round(box.width * ratio) || el.height !== Math.round(box.height * ratio)) {
        el.width = Math.round(box.width * ratio);
        el.height = Math.round(box.height * ratio);
      }
      // The app's theme can change while this is on screen.
      if (at - inkAt > 1000 && probe.current) {
        ink = readInk(probe.current);
        font = getComputedStyle(el).fontFamily;
        inkAt = at;
      }
      const st = live.current;
      const now = Math.min(player.now(), st.end ?? Infinity);
      const k = scaleFor(box.width);
      const W = box.width / k;
      const H = box.height / k;
      c.setTransform(ratio * k, 0, 0, ratio * k, 0, 0);
      c.clearRect(0, 0, W, H);
      if (!st.turnId) return;
      const gutter = W < 720 ? 84 : GUTTER;
      const plot = W - gutter - 16;
      const ran = Math.max(0, (now - st.start) / 1e9);

      // ── the window of time on screen, eased towards where it should be ──
      const whole = st.end != null && player.live;
      const span = whole ? Math.max(1, ran) : Math.min(WINDOW_S, Math.max(MIN_WINDOW_S, ran * 1.12));
      const to = whole ? now : Math.max(st.start + span * 1e9, now + span * 0.06e9);
      const from = whole ? st.start : to - span * 1e9;
      const v = view.current;
      if (v.turn !== st.turnId || still || !v.to) Object.assign(v, { from, to, turn: st.turnId });
      else {
        v.from += (from - v.from) * 0.12;
        v.to += (to - v.to) * 0.12;
      }
      const x = (t: number) => gutter + ((t - v.from) / (v.to - v.from)) * plot;

      // ── time marks ──
      const visible = (v.to - v.from) / 1e9;
      const step = STEPS_S.find((s) => (s / visible) * plot > 74) ?? 7200;
      const laneBottom = H - OVERVIEW - AXIS - 6;
      c.font = `11px ${font}`;
      c.textBaseline = "middle";
      for (let s = Math.max(0, Math.ceil((v.from - st.start) / 1e9 / step) * step); s <= (v.to - st.start) / 1e9; s += step) {
        const px = Math.round(x(st.start + s * 1e9)) + 0.5;
        if (px < gutter) continue;
        c.strokeStyle = ink.line;
        c.beginPath();
        c.moveTo(px, 0);
        c.lineTo(px, laneBottom);
        c.stroke();
        c.fillStyle = ink.dim;
        c.textAlign = "center";
        if (px > gutter + 12 && px < W - 24) c.fillText(stamp(s * 1e9), px, laneBottom + AXIS / 2);
      }

      // ── lanes ──
      let y = 0;
      const bar = (b: Bar, top: number, h: number, label: boolean) => {
        if (b.start > now) return;
        const open = b.end == null || b.end > now;
        const left = Math.max(gutter, x(b.start));
        const right = Math.min(W, x(open ? now : (b.end as number)));
        if (right < gutter || left > W) return;
        const w = Math.max(2, right - left);
        c.globalAlpha = open ? 1 : b.tone === "model" && !b.image ? 0.5 : 0.82;
        c.fillStyle = ink[b.bad ? "bad" : b.image ? "image" : b.tone];
        c.beginPath();
        c.roundRect(left, top, w, h, Math.min(4, w / 2));
        c.fill();
        c.globalAlpha = 1;
        if (!label || !b.label || w < 46) return;
        c.fillStyle = ink.page;
        c.textAlign = "left";
        c.fillText(fitText(c, b.label, w - 14), left + 7, top + h / 2 + 0.5);
      };
      const shown = st.lanes.slice(0, MAX_LANES);
      for (const lane of shown) {
        const levels = Math.min(MAX_LEVELS, lane.levels);
        c.fillStyle = ink.text;
        c.textAlign = "left";
        c.fillText(fitText(c, lane.label, gutter - 18), 0, y + LANE / 2 + 0.5);
        for (const b of lane.bars) if (b.level < levels) bar(b, y + b.level * (LANE + LANE_GAP), LANE, true);
        y += levels * (LANE + LANE_GAP);
      }

      // ── the whole turn, and the part of it above ──
      const top = H - OVERVIEW;
      const last = Math.max(st.start + 1e9, until.current ?? now, now);
      const ox = (t: number) => gutter + ((t - st.start) / (last - st.start)) * plot;
      c.fillStyle = ink.line;
      c.beginPath();
      c.roundRect(gutter, top, plot, OVERVIEW, 5);
      c.fill();
      c.save();
      c.clip();
      for (const lane of st.lanes) {
        for (const b of lane.bars) {
          if (b.tone === "model" && !b.bad) continue;
          c.fillStyle = ink[b.bad ? "bad" : b.tone];
          const l = ox(b.start);
          c.fillRect(l, top, Math.max(1.5, ox(Math.min(now, b.end ?? now)) - l), OVERVIEW);
        }
      }
      c.restore();
      if (!whole && v.from > st.start + 1e8) {
        c.strokeStyle = ink.text;
        c.globalAlpha = 0.5;
        c.beginPath();
        c.roundRect(Math.max(gutter, ox(v.from)), top - 2, Math.min(W - 16, ox(v.to)) - Math.max(gutter, ox(v.from)), OVERVIEW + 4, 6);
        c.stroke();
        c.globalAlpha = 1;
      }

      // ── now ──
      if (!whole) {
        const px = x(now);
        c.strokeStyle = ink.text;
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(px, 0);
        c.lineTo(px, laneBottom + 2);
        c.moveTo(ox(now), top - 3);
        c.lineTo(ox(now), H);
        c.stroke();
        c.lineWidth = 1;
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [player]);

  // The lanes and the strip are two scales of the same time: a press reads whichever it lands on.
  const timeAt = (e: React.PointerEvent | PointerEvent, strip: boolean) => {
    const box = canvas.current!.getBoundingClientRect();
    const z = scaleFor(box.width);
    const gutter = (box.width < 720 ? 84 : GUTTER) * z;
    const k = Math.max(0, Math.min(1, (e.clientX - box.left - gutter) / (box.width - gutter - 16 * z)));
    const st = live.current;
    const v = view.current;
    const last = Math.max(st.start + 1e9, until.current ?? player.now());
    return strip ? st.start + k * (last - st.start) : Math.max(st.start, v.from + k * (v.to - v.from));
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !live.current.turnId) return;
    const box = canvas.current!.getBoundingClientRect();
    const strip = e.clientY > box.bottom - (OVERVIEW + 6) * scaleFor(box.width);
    // Dragging the lanes would move the window under the pointer: only the strip drags.
    player.pause();
    player.seek(timeAt(e, strip));
    if (!strip) return;
    const move = (ev: PointerEvent) => player.seek(timeAt(ev, true));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  return (
    <div className="ho-th-score">
      <span ref={probe} className="ho-th-probe" aria-hidden="true">
        {[...TONES, "image", "text", "dim", "line", "page"].map((t) => (
          <span key={t} data-ink={t} />
        ))}
      </span>
      <canvas
        ref={canvas}
        className="ho-th-canvas"
        style={{ height }}
        role="img"
        aria-label="Timeline of the turn. Press it to go to that moment."
        onPointerDown={onPointerDown}
      />
    </div>
  );
}
