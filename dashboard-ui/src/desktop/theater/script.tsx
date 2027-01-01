// The turn so far as a list a person can read down: one line per act, and the
// agent's own words where it said something. Pressing a line goes to that moment.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { clip } from "../../core/lib";
import { stamp, type Stage, type Step } from "../../core/theater";

import type { Player } from "./player";

/** The newest steps drawn; an hour-long turn has more than anyone scrolls through. */
const SHOWN = 250;
/** Within this many px of the end the list keeps following it. */
const STICK = 60;

const plain = (text: string) => clip(text.replace(/\*\*|`|^#+ |^> /gm, ""), 420) ?? "";

const Line = React.memo(function Line({
  step,
  at,
  current,
  goal,
  onPick,
}: {
  step: Step;
  at: number;
  current: boolean;
  goal: string | null;
  onPick: (t: number) => void;
}) {
  const words = step.kind === "say" || step.kind === "answer";
  return (
    <button
      type="button"
      className={cn("ho-th-step", step.crew && step.kind !== "agent" && "ho-th-step-crew")}
      data-tone={step.tone}
      data-open={step.end == null ? "" : undefined}
      aria-current={current ? "step" : undefined}
      title={goal ? `Subagent: ${goal}` : undefined}
      onClick={() => onPick(words || step.end == null ? step.start : step.end)}
    >
      <span className="ho-th-step-at ho-num">{stamp(at)}</span>
      {words ? (
        <span className="ho-th-step-say">{plain(step.text || "")}</span>
      ) : (
        <span className="ho-th-step-act">
          {step.crewNo != null && step.kind !== "agent" ? <span className="ho-th-crew-no ho-num">{step.crewNo}</span> : null}
          {step.verb} {step.object ? <span className={step.mono ? "ho-th-mono" : undefined}>{step.object}</span> : null}
          {step.outcome ? <span className="ho-th-step-out">{step.outcome}</span> : null}
        </span>
      )}
    </button>
  );
});

export function Script({ stage, player }: { stage: Stage; player: Player }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const stuck = React.useRef(true);
  const count = stage.steps.length;
  React.useEffect(() => {
    const el = ref.current;
    if (el && stuck.current) el.scrollTo?.({ top: el.scrollHeight, behavior: "smooth" });
  }, [count, stage.turnId]);
  // A narrower window wraps the lines again: the end stays in view.
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stuck.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pick = React.useCallback(
    (t: number) => {
      player.pause();
      player.seek(t + 1);
    },
    [player]
  );
  const goals = new Map(stage.crew.map((c) => [c.id, c.goal]));
  const first = Math.max(0, count - SHOWN);
  return (
    <div
      ref={ref}
      className="ho-th-script"
      role="group"
      aria-label="The turn so far"
      onScroll={(e) => {
        const el = e.currentTarget;
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK;
      }}
    >
      {first ? <p className="ho-th-earlier">{first} earlier steps</p> : null}
      {stage.steps.slice(first).map((s, i) => (
        <Line
          key={`${s.id}-${s.kind}`}
          step={s}
          at={s.start - stage.start}
          current={first + i === count - 1}
          goal={s.crew && s.kind !== "agent" ? (goals.get(s.crew) ?? null) : null}
          onPick={pick}
        />
      ))}
    </div>
  );
}
