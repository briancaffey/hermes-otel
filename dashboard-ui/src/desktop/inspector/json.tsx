// A JSON value as a tree: objects and arrays fold, and a folded node's
// children are not drawn until it is opened, so a large payload costs
// nothing until someone looks inside it.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { LongText } from "./text";

/** Children drawn at once under an open node; the rest wait behind "show more". */
const PAGE = 100;

const isNode = (v: unknown): v is Record<string, unknown> | unknown[] => !!v && typeof v === "object";

function Leaf({ value }: { value: unknown }) {
  if (value === null) return <span className="ho-json-null">null</span>;
  if (typeof value === "string") {
    if (value.length > 120 || value.includes("\n")) return <LongText text={value} mono />;
    return <span className="ho-json-str">{value}</span>;
  }
  return <span className={cn(typeof value === "number" ? "ho-json-num" : "ho-json-lit")}>{String(value)}</span>;
}

function summary(v: Record<string, unknown> | unknown[]): string {
  const n = Array.isArray(v) ? v.length : Object.keys(v).length;
  return Array.isArray(v) ? `[ ${n} item${n === 1 ? "" : "s"} ]` : `{ ${n} key${n === 1 ? "" : "s"} }`;
}

function Entry({ name, value, depth, openDepth }: { name: string; value: unknown; depth: number; openDepth: number }) {
  const [open, setOpen] = React.useState(depth < openDepth);
  if (!isNode(value)) {
    return (
      <div className="ho-json-row" style={{ paddingLeft: depth * 14 }}>
        <span className="ho-json-key">{name}</span>
        <Leaf value={value} />
      </div>
    );
  }
  return (
    <>
      <div className="ho-json-row" style={{ paddingLeft: depth * 14 }}>
        <button type="button" className="ho-json-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className={cn("ho-twisty", open && "ho-twisty-open")} aria-hidden="true" />
          <span className="ho-json-key">{name}</span>
          <span className="ho-json-meta">{summary(value)}</span>
        </button>
      </div>
      {open ? <Children value={value} depth={depth + 1} openDepth={openDepth} /> : null}
    </>
  );
}

function Children({ value, depth, openDepth }: { value: Record<string, unknown> | unknown[]; depth: number; openDepth: number }) {
  const [limit, setLimit] = React.useState(PAGE);
  const entries: [string, unknown][] = Array.isArray(value) ? value.map((v, i) => [String(i), v]) : Object.entries(value);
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

/** A parsed JSON value; the first `openDepth` levels start open. */
export function JsonTree({ value, openDepth = 1 }: { value: unknown; openDepth?: number }) {
  if (!isNode(value)) return <Leaf value={value} />;
  if (!(Array.isArray(value) ? value.length : Object.keys(value).length))
    return <span className="ho-json-null">{Array.isArray(value) ? "empty list" : "empty"}</span>;
  return (
    <div className="ho-json">
      <Children value={value} depth={0} openDepth={openDepth} />
    </div>
  );
}
