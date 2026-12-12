// One attribute value, drawn by what it is (core/values.ts `classify`): a
// conversation, tool calls, a JSON tree, markdown, a command, a list, a
// duration, a session id... A rich value can be switched to its raw text.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { fmtDurationMs } from "../../core/lib";
import { classify, fmtCount, isRich, pretty, type Classified } from "../../core/values";

import { openExternal } from "../host";
import { revealSession } from "../state";
import { Chat, ToolCalls } from "./chat";
import { JsonTree } from "./json";
import { Chips, LongText } from "./text";

const SESSION_KEY = /session|conversation|thread/;

export function ValueBody({ attrKey, value, view, links }: { attrKey: string; value: unknown; view?: Classified; links?: boolean }) {
  const c = view || classify(attrKey, value);
  switch (c.kind) {
    case "empty":
      return <span className="ho-muted">unset</span>;
    case "messages":
      return <Chat messages={c.value} />;
    case "tool_calls":
      return <ToolCalls calls={c.value} />;
    case "json":
      return <JsonTree value={c.value} />;
    case "markdown":
      return <LongText text={c.value} markdown />;
    case "code":
      return <LongText text={c.value} mono />;
    case "command":
      return <pre className="ho-v-pre">$ {c.value}</pre>;
    case "list":
      return <Chips items={c.value} mono={attrKey.includes("command") || attrKey.includes("target")} />;
    case "path":
      return <span className="ho-mono ho-v-break">{c.value}</span>;
    case "url":
      return (
        <button type="button" className="ho-link ho-mono ho-v-break" onClick={() => openExternal(c.value)}>
          {c.value}
        </button>
      );
    case "duration":
      return <span className="ho-num">{fmtDurationMs(c.value)}</span>;
    case "count":
      return <span className="ho-num">{fmtCount(c.value)}</span>;
    case "bool":
      return <span className={cn("ho-v-chip", c.value && "ho-v-yes")}>{c.value ? "yes" : "no"}</span>;
    case "id":
      return links && SESSION_KEY.test(attrKey) ? (
        <button type="button" className="ho-link ho-mono" onClick={() => revealSession(c.value)}>
          {c.value}
        </button>
      ) : (
        <span className="ho-mono ho-v-break">{c.value}</span>
      );
    default:
      return c.text.length > 200 || c.text.includes("\n") ? <LongText text={c.text} /> : <span className="ho-v-break">{c.text}</span>;
  }
}

/** A labelled value of a summary, with the structured / raw switch on rich values. */
export function ValueBlock({
  label,
  attrKey,
  value,
  view,
  links,
  tone,
}: {
  label: React.ReactNode;
  attrKey: string;
  value: unknown;
  view?: Classified;
  links?: boolean;
  tone?: "bad";
}) {
  const c = view || classify(attrKey, value);
  const [raw, setRaw] = React.useState(false);
  const rich = isRich(c.kind);
  return (
    <div className="ho-v-block">
      <div className="ho-v-head">
        <span className={cn("ho-v-label", tone && `ho-tone-${tone}`)}>{label}</span>
        {rich ? (
          <button type="button" className="ho-link ho-v-switch" aria-pressed={raw} onClick={() => setRaw(!raw)}>
            {raw ? "structured" : "raw"}
          </button>
        ) : null}
      </div>
      {rich && raw ? <LongText text={pretty(value)} mono /> : <ValueBody attrKey={attrKey} value={value} view={c} links={links} />}
    </div>
  );
}
