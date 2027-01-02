// What the agent is looking at or has made, each thing drawn as what it is: a
// terminal, a file, a diff, a checklist, a page of results, its crew.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { hostOf, shortPath, type Screen } from "../../core/activity";
import { clock, type CrewMember, type Stage } from "../../core/theater";

import { Markdown } from "../inspector/markdown";

import { useTick, type Player } from "./player";

/** More lines than this are never drawn: nobody reads them from across a room. */
const MAX_LINES = 400;

/** A scrolling region that stays at its end, where a command says what happened. */
function Tail({ children, className, stamp }: { children: React.ReactNode; className: string; stamp: unknown }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [stamp]);
  return (
    <div ref={ref} className={className} tabIndex={0} role="region" aria-label="Command output">
      {children}
    </div>
  );
}

function Terminal({ command, output, exit }: { command: string; output: string | null; exit: number | null }) {
  const all = output ? output.split("\n") : [];
  const lines = all.slice(-MAX_LINES);
  return (
    <Tail className="ho-th-body ho-th-term" stamp={output}>
      {command ? <div className="ho-th-cmd">{command}</div> : null}
      {lines.length ? <pre className={cn("ho-th-out", exit ? "ho-th-out-bad" : undefined)}>{lines.join("\n")}</pre> : null}
      {output === null ? <div className="ho-th-wait" aria-label="running" /> : output === "" ? <div className="ho-th-quiet">No output</div> : null}
    </Tail>
  );
}

function Crew({ crew, player }: { crew: CrewMember[]; player: Player }) {
  const running = crew.some((c) => c.state === "running");
  useTick(200, running);
  const now = player.now();
  return (
    <div className="ho-th-body ho-th-crew">
      {crew.map((c) => (
        <article key={c.id} className="ho-th-member" data-state={c.state}>
          <h3 className="ho-th-member-goal">
            <span className="ho-th-crew-no ho-num">{c.no}</span>
            {c.goal}
          </h3>
          <p className="ho-th-member-doing">
            {c.state === "running" ? c.doing || "Thinking" : c.summary || (c.state === "failed" ? "Did not finish" : "Finished")}
          </p>
          <p className="ho-th-member-meta ho-num">
            {clock((c.end ?? now) - c.start)}
            {c.steps ? ` · ${c.steps} step${c.steps === 1 ? "" : "s"}` : ""}
          </p>
        </article>
      ))}
    </div>
  );
}

const CHECK_WORD = { completed: "done", in_progress: "in progress", cancelled: "dropped", pending: "to do" } as const;

export function ScreenView({ screen, stage, player }: { screen: Screen; stage: Stage; player: Player }) {
  switch (screen.t) {
    case "terminal":
      return <Terminal {...screen} />;
    case "code":
      return (
        <div className="ho-th-body ho-th-code" tabIndex={0} role="region" aria-label={screen.path || "File"}>
          {screen.lines.slice(0, MAX_LINES).map((l, i) => (
            <div key={i} className="ho-th-line">
              <span className="ho-th-n">{l.n}</span>
              <span className="ho-th-src">{l.text || " "}</span>
            </div>
          ))}
        </div>
      );
    case "diff":
      return (
        <div className="ho-th-body ho-th-code" tabIndex={0} role="region" aria-label={`Changes to ${screen.path || "a file"}`}>
          {screen.lines.slice(0, MAX_LINES).map((l, i) =>
            l.sign === "@" ? (
              i === 0 ? null : (
                <div key={i} className="ho-th-hunk" />
              )
            ) : (
              <div key={i} className="ho-th-line" data-sign={l.sign.trim() || undefined}>
                <span className="ho-th-n">{l.sign === "-" ? "−" : l.sign}</span>
                <span className="ho-th-src">{l.text.slice(1) || " "}</span>
              </div>
            )
          )}
        </div>
      );
    case "list":
      return (
        <ol className="ho-th-body ho-th-list">
          {screen.items.slice(0, 60).map((i, n) => (
            <li key={n}>
              <span className="ho-th-item">{i.title}</span>
              {i.url ? <span className="ho-th-from">{hostOf(i.url)}</span> : null}
              {i.detail ? <span className={i.url ? "ho-th-detail" : "ho-th-from"}>{i.detail}</span> : null}
            </li>
          ))}
        </ol>
      );
    case "checks":
      return (
        <ul className="ho-th-body ho-th-checks">
          {screen.items.map((i, n) => (
            <li key={n} data-state={i.state}>
              <span className="ho-th-box" role="img" aria-label={CHECK_WORD[i.state] ?? i.state} />
              {i.text}
            </li>
          ))}
        </ul>
      );
    case "agents":
      return (
        <Crew
          crew={
            stage.crew.length
              ? stage.crew
              : screen.items.map((i, n) => ({
                  id: String(n),
                  no: n + 1,
                  goal: i.goal,
                  state: i.status ? "done" : "running",
                  start: stage.start,
                  end: stage.start,
                  doing: null,
                  steps: 0,
                  summary: i.summary,
                }))
          }
          player={player}
        />
      );
    case "ask":
      return (
        <div className="ho-th-body ho-th-ask">
          {/* The sentence above already says a short question. */}
          {stage.act?.object === screen.question ? null : <p>{screen.question}</p>}
          {screen.command ? <pre className="ho-th-cmd">{screen.command}</pre> : null}
          {screen.choices.length ? (
            <ul>
              {screen.choices.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          ) : null}
        </div>
      );
    default:
      return (
        <div className="ho-th-body ho-th-prose" tabIndex={0} role="region" aria-label="Text">
          <Markdown text={screen.text.slice(0, 12_000)} />
        </div>
      );
  }
}

/** The file a screen shows, for the line above it. */
export const screenPath = (s: Screen | null): string | null => (s && (s.t === "code" || s.t === "diff") && s.path ? shortPath(s.path) : null);
