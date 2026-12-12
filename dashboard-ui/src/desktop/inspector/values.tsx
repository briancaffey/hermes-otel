// One attribute value, drawn by what it is (core/values.ts `classify`): a
// conversation, tool calls, a JSON tree, markdown, a command, a list, a
// duration, a session id... A rich value can be read structured, as JSON or raw.
import * as React from "react";
import { CopyButton, SegmentedControl, cn, useValue } from "@hermes/plugin-sdk";

import { fmtDurationMs } from "../../core/lib";
import { VALUE_VIEWS, classify, fmtCount, isCutJson, isJsonValue, isRich, pretty, rawText, type Classified, type ValueView } from "../../core/values";

import { openExternal } from "../host";
import { $valueView, revealSession } from "../state";
import { Chat, ToolCalls } from "./chat";
import { JsonCode, JsonTree, TextBlock } from "./json";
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
      return <TextBlock text={c.value} view={{ t: "markdown" }} />;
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

/** The three readings of a rich value, for the switch on its block. */
const TEXT_VIEWS = VALUE_VIEWS.filter((v) => v.id !== "json");

/**
 * A labelled value of a summary. A rich value (a conversation, tool calls,
 * JSON, markdown) carries a switch between its readings and a copy button:
 *   Structured  broken into fields, each drawn by what it holds
 *   JSON        pretty-printed and coloured (values that are JSON)
 *   Raw         the text as it was recorded
 * The choice is one setting for every value, kept across restarts.
 */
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
  const chosen = useValue($valueView);
  const rich = isRich(c.kind);
  const json = rich && isJsonValue(value);
  // Markdown has no JSON reading: there the JSON choice shows its source.
  const mode: ValueView = !rich ? "structured" : chosen === "json" && !json ? "raw" : chosen;
  const text = mode === "raw" ? rawText(value) : pretty(value);
  const cut = json && isCutJson(value);
  return (
    <div className="ho-v-block">
      <div className="ho-v-head">
        <span className={cn("ho-v-label", tone && `ho-tone-${tone}`)}>{label}</span>
        {rich ? (
          <span className="ho-v-tools">
            <SegmentedControl options={json ? VALUE_VIEWS : TEXT_VIEWS} value={mode} onChange={(id: ValueView) => $valueView.set(id)} sizing="content" />
            <CopyButton text={text} appearance="inline" label={mode === "raw" ? "Copy as recorded" : "Copy"} />
          </span>
        ) : null}
      </div>
      {cut && mode !== "raw" ? (
        <p className="ho-v-note">
          Only the start of this value was recorded, so it stops part-way: the field ending in … is incomplete and later fields are missing.
        </p>
      ) : null}
      {mode === "structured" ? (
        <ValueBody attrKey={attrKey} value={value} view={c} links={links} />
      ) : mode === "json" ? (
        <JsonCode text={text} />
      ) : (
        <LongText text={text} mono />
      )}
    </div>
  );
}
