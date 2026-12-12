// Text values in the inspector: long text clamped to a preview with a way to
// see all of it, and short lists drawn as chips. The clamp lengths are the
// dashboard's (core/values.ts), so both UIs cut a value at the same place.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { CLAMP_CHARS, HUGE_CHARS, fmtCount } from "../../core/values";

import { Markdown } from "./markdown";

/** Text shown up to CLAMP_CHARS until asked for all of it; markdown, monospace or prose. */
export function LongText({ text, mono, markdown }: { text: string; mono?: boolean; markdown?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const long = text.length > CLAMP_CHARS;
  const shown = long && !open ? text.slice(0, CLAMP_CHARS) : text;
  return (
    <div className="ho-v-long">
      {markdown ? <Markdown text={shown} /> : <pre className={cn("ho-v-pre", !mono && "ho-v-prose")}>{shown}</pre>}
      {long ? (
        <button type="button" className="ho-link ho-v-more" onClick={() => setOpen(!open)}>
          {open ? "Show less" : `Show all (${fmtCount(text.length)} chars${text.length > HUGE_CHARS ? ", large" : ""})`}
        </button>
      ) : null}
    </div>
  );
}

/** Strings as small chips (a turn's tools, a list attribute). */
export function Chips({ items, mono }: { items: string[]; mono?: boolean }) {
  return (
    <span className="ho-v-chips">
      {items.map((s, i) => (
        <span key={i} className={cn("ho-v-chip", mono && "ho-mono")}>
          {s}
        </span>
      ))}
    </span>
  );
}
