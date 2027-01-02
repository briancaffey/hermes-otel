// The Attributes tab: every attribute of the selected span, grouped by prefix
// (hermes, gen_ai, llm, ...) with duplicate conventions folded under the key
// shown (core/lib.ts `groupAttrs`). Long content the Summary already shows in
// full starts folded here.
import * as React from "react";
import { CopyButton, SearchField, Tip } from "@hermes/plugin-sdk";

import { groupAttrs } from "../../core/lib";
import { SUMMARY_CONTENT_KEYS } from "../../core/span-model";
import { fmtCount } from "../../core/values";

import { ValueBody } from "./values";

const asText = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v, null, 2));

function Folded({ attrKey, value }: { attrKey: string; value: unknown }) {
  const [open, setOpen] = React.useState(false);
  return open ? (
    <ValueBody attrKey={attrKey} value={value} links />
  ) : (
    <button type="button" className="ho-link" onClick={() => setOpen(true)}>
      {fmtCount(asText(value).length)} chars
    </button>
  );
}

export function AttributesTab({ attrs }: { attrs: Record<string, any> }) {
  const [query, setQuery] = React.useState("");
  const groups = React.useMemo(() => groupAttrs(attrs || {}), [attrs]);
  const q = query.trim().toLowerCase();
  const shown = q
    ? groups
        .map((g) => ({ ...g, entries: g.entries.filter((e) => e.key.toLowerCase().includes(q) || asText(e.value).toLowerCase().includes(q)) }))
        .filter((g) => g.entries.length)
    : groups;
  if (!groups.length) return <p className="ho-muted">This span has no attributes.</p>;
  return (
    <div className="ho-insp-attrs">
      <SearchField placeholder="Filter attributes" value={query} onChange={setQuery} onClear={() => setQuery("")} aria-label="Filter attributes" />
      {shown.length === 0 ? <p className="ho-muted">No attribute key or value contains “{query}”.</p> : null}
      {shown.map((g) => (
        <section key={g.prefix} className="ho-insp-group">
          <h3 className="ho-section-title">{g.prefix}</h3>
          <dl className="ho-insp-kv">
            {g.entries.map((e) => (
              <React.Fragment key={e.key}>
                <dt className="ho-mono">
                  {e.key}
                  {e.aliases.length ? (
                    <Tip label={`also: ${e.aliases.join(", ")}`}>
                      <span className="ho-insp-alias" tabIndex={0} aria-label={`also recorded as ${e.aliases.join(", ")}`}>
                        +{e.aliases.length}
                      </span>
                    </Tip>
                  ) : null}
                </dt>
                <dd className="ho-insp-value">
                  <div className="ho-insp-value-body">
                    {SUMMARY_CONTENT_KEYS.has(e.key) ? <Folded attrKey={e.key} value={e.value} /> : <ValueBody attrKey={e.key} value={e.value} links />}
                  </div>
                  <CopyButton text={asText(e.value)} appearance="inline" showLabel={false} label={`Copy ${e.key}`} className="ho-insp-copy" />
                </dd>
              </React.Fragment>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
