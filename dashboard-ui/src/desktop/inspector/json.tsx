// A structured value: objects and lists as fields that fold, and each string
// drawn by what it holds (core/values.ts `textView`): markdown as markdown, a
// diff with its added and removed lines, numbered file content with a
// gutter, JSON carried inside a string opened into fields of its own. A
// folded node's children are not drawn until it is opened, so a large
// payload costs nothing until someone looks inside it.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { jsonTokens, nodePreview, textView, type DiffLine, type TextView } from "../../core/values";

import { openExternal } from "../host";
import { LongText } from "./text";

/** Children drawn at once under an open node; the rest wait behind "show more". */
const PAGE = 100;
/** A nested node this small (as JSON text) starts open: folding it would hide more than it saves. */
const SMALL_NODE_CHARS = 400;
/** Lines of a diff or of file content drawn before "show all". */
const LINES = 60;

type Node = Record<string, unknown> | unknown[];
const isNode = (v: unknown): v is Node => !!v && typeof v === "object";

function Lines<T>({ lines, row, className }: { lines: T[]; row: (l: T, i: number) => React.ReactNode; className: string }) {
  const [all, setAll] = React.useState(false);
  const shown = all ? lines : lines.slice(0, LINES);
  return (
    <div className="ho-v-long">
      <div className={cn("ho-v-pre ho-v-lines", className)}>{shown.map(row)}</div>
      {lines.length > LINES ? (
        <button type="button" className="ho-link ho-v-more" onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show all ${lines.length} lines`}
        </button>
      ) : null}
    </div>
  );
}

const DIFF_CLASS: Record<DiffLine["sign"], string> = { "+": "ho-diff-add", "-": "ho-diff-del", "@": "ho-diff-hunk", h: "ho-diff-file", " ": "" };

/** One string of a structured value as a block, drawn by what it holds. */
export function TextBlock({ text, view }: { text: string; view?: TextView }) {
  const v = view || textView(text);
  switch (v.t) {
    case "json":
      return <JsonTree value={v.value} />;
    case "diff":
      return (
        <Lines
          lines={v.lines}
          className="ho-diff"
          row={(l, i) => (
            <div key={i} className={cn("ho-v-line", DIFF_CLASS[l.sign])}>
              {l.text || " "}
            </div>
          )}
        />
      );
    case "numbered":
      return (
        <Lines
          lines={v.lines}
          className="ho-numbered"
          row={(l, i) => (
            <div key={i} className="ho-v-line">
              <span className="ho-v-lineno" aria-hidden="true">
                {l.n}
              </span>
              <span>{l.text || " "}</span>
            </div>
          )}
        />
      );
    case "markdown":
      return (
        <div className="ho-v-md">
          <LongText text={text} markdown />
        </div>
      );
    case "url":
      return (
        <button type="button" className="ho-link ho-mono ho-v-break" onClick={() => openExternal(text.trim())}>
          {text.trim()}
        </button>
      );
    default:
      return <LongText text={text} mono />;
  }
}

/** What kind of block a string is, said beside its key. */
const BLOCK_TAG: Partial<Record<TextView["t"], string>> = { json: "JSON in text", diff: "diff", numbered: "file lines", markdown: "markdown" };

function Scalar({ value }: { value: unknown }) {
  if (value === null) return <span className="ho-json-null">null</span>;
  if (typeof value === "string") return value === "" ? <span className="ho-json-null">empty</span> : <span className="ho-json-str">{value}</span>;
  return <span className={cn(typeof value === "number" ? "ho-json-num" : "ho-json-lit")}>{String(value)}</span>;
}

function Entry({ name, value, depth, openDepth }: { name: string; value: unknown; depth: number; openDepth: number }) {
  // A string is read once: what it holds decides whether it sits beside its key or under it.
  const view = React.useMemo(() => (typeof value === "string" ? textView(value) : null), [value]);
  const node: Node | null = isNode(value) ? value : view?.t === "json" ? view.value : null;
  const small = React.useMemo(() => !!node && depth > 0 && JSON.stringify(node).length <= SMALL_NODE_CHARS, [node, depth]);
  const [open, setOpen] = React.useState(depth < openDepth || small);
  const pad = { paddingLeft: depth * 14 };

  if (node) {
    const empty = !(Array.isArray(node) ? node.length : Object.keys(node).length);
    if (empty) {
      return (
        <div className="ho-json-row" style={pad}>
          <span className="ho-json-key">{name}</span>
          <span className="ho-json-null">{Array.isArray(node) ? "empty list" : "empty"}</span>
        </div>
      );
    }
    return (
      <>
        <div className="ho-json-row" style={pad}>
          <button type="button" className="ho-json-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className={cn("ho-twisty", open && "ho-twisty-open")} aria-hidden="true" />
            <span className="ho-json-key">{name}</span>
            <span className="ho-json-meta">{nodePreview(node)}</span>
            {view?.t === "json" ? <span className="ho-json-tag">{BLOCK_TAG.json}</span> : null}
          </button>
        </div>
        {open ? <Children value={node} depth={depth + 1} openDepth={openDepth} /> : null}
      </>
    );
  }

  const block = view && (view.t !== "text" || view.block) && view.t !== "url";
  if (typeof value === "string" && view && block) {
    return (
      <div className="ho-json-field" style={pad}>
        <div className="ho-json-row">
          <span className="ho-json-key">{name}</span>
          {BLOCK_TAG[view.t] ? <span className="ho-json-tag">{BLOCK_TAG[view.t]}</span> : null}
        </div>
        <TextBlock text={value} view={view} />
      </div>
    );
  }
  return (
    <div className="ho-json-row" style={pad}>
      <span className="ho-json-key">{name}</span>
      {typeof value === "string" && view?.t === "url" ? <TextBlock text={value} view={view} /> : <Scalar value={value} />}
    </div>
  );
}

function Children({ value, depth, openDepth }: { value: Node; depth: number; openDepth: number }) {
  const [limit, setLimit] = React.useState(PAGE);
  // A list counts from 1, the way a person reads "the second result".
  const entries: [string, unknown][] = Array.isArray(value) ? value.map((v, i) => [String(i + 1), v]) : Object.entries(value);
  return (
    <>
      {entries.slice(0, limit).map(([k, v]) => (
        <Entry key={k} name={k} value={v} depth={depth} openDepth={openDepth} />
      ))}
      {entries.length > limit ? (
        <div className="ho-json-row" style={{ paddingLeft: depth * 14 }}>
          <button type="button" className="ho-link" onClick={() => setLimit(limit + PAGE * 5)}>
            Show {Math.min(entries.length - limit, PAGE * 5)} more of {entries.length - limit}
          </button>
        </div>
      ) : null}
    </>
  );
}

/** A parsed JSON value as fields; the first `openDepth` levels start open, and so does any small node. */
export function JsonTree({ value, openDepth = 2 }: { value: unknown; openDepth?: number }) {
  if (!isNode(value)) return typeof value === "string" ? <TextBlock text={value} /> : <Scalar value={value} />;
  if (!(Array.isArray(value) ? value.length : Object.keys(value).length))
    return <span className="ho-json-null">{Array.isArray(value) ? "empty list" : "empty"}</span>;
  return (
    <div className="ho-json">
      <Children value={value} depth={0} openDepth={openDepth} />
    </div>
  );
}

/** Characters of pretty-printed JSON coloured at once; past this the rest is plain until asked for. */
const CODE_CHARS = 20_000;

const TOKEN_CLASS = { key: "ho-json-key-c", str: "ho-json-str", num: "ho-json-num", lit: "ho-json-lit", null: "ho-json-null", punct: "ho-json-punct" } as const;

/** Pretty-printed JSON with its keys, strings and numbers coloured. */
export function JsonCode({ text }: { text: string }) {
  const [all, setAll] = React.useState(false);
  const long = text.length > CODE_CHARS;
  const shown = long && !all ? text.slice(0, CODE_CHARS) : text;
  const tokens = React.useMemo(() => jsonTokens(shown), [shown]);
  return (
    <div className="ho-v-long">
      <pre className="ho-v-pre ho-json-code">
        {tokens.map((t, i) => (
          <span key={i} className={TOKEN_CLASS[t.t]}>
            {t.v}
          </span>
        ))}
      </pre>
      {long ? (
        <button type="button" className="ho-link ho-v-more" onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show all (${text.length.toLocaleString("en-US")} chars)`}
        </button>
      ) : null}
    </div>
  );
}
