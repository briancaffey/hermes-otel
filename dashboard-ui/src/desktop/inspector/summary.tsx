// The Summary tab: what a person wants first about the selected span. Which
// facts and values a span of each kind shows is decided by core/span-model.ts
// (the dashboard draws the same model); this file only draws its blocks.
import * as React from "react";
import { Badge, Tip, cn } from "@hermes/plugin-sdk";

import type { TreeSpan } from "../../core/lib";
import { spanSummary, type SummaryBadge, type SummaryBlock } from "../../core/span-model";
import { isBadStatus } from "../../core/values";

import { Facts } from "../ui";
import { Chips, LongText } from "./text";
import { ValueBlock } from "./values";

function Label({ b }: { b: SummaryBadge }) {
  if (b.note) return <span className="ho-muted">{b.text}</span>;
  const badge = (
    <Badge variant={b.tone === "bad" ? "destructive" : "muted"} size="xs">
      {b.mono ? <span className="ho-mono">{b.text}</span> : b.text}
    </Badge>
  );
  return b.hint ? <Tip label={b.hint}>{badge}</Tip> : badge;
}

function ErrorView({ label, attrKey, value, stack }: { label: string; attrKey: string; value: unknown; stack: string | null }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="ho-insp-error">
      <ValueBlock label={label} attrKey={attrKey} value={value} tone="bad" />
      {stack ? (
        <>
          <button type="button" className="ho-link" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide stack trace" : "Stack trace"}
          </button>
          {open ? <LongText text={stack} mono /> : null}
        </>
      ) : null}
    </div>
  );
}

function Tools({ b }: { b: Extract<SummaryBlock, { t: "tools" }> }) {
  const { tools, outcomes, commands, targets } = b.tools;
  return (
    <div className="ho-v-block">
      <div className="ho-v-head">
        <span className="ho-v-label">{b.label}</span>
      </div>
      <dl className="ho-insp-kv">
        {tools.length ? (
          <>
            <dt>used</dt>
            <dd>
              <Chips items={tools} mono />
            </dd>
          </>
        ) : null}
        {outcomes.length ? (
          <>
            <dt>outcomes</dt>
            <dd className="ho-insp-labels">
              {outcomes.map((o) => (
                <Badge key={o} variant={isBadStatus(o) ? "destructive" : "muted"} size="xs">
                  {o}
                </Badge>
              ))}
            </dd>
          </>
        ) : null}
        {commands.map((c, i) => (
          <React.Fragment key={`c${i}`}>
            <dt>command</dt>
            <dd className="ho-mono">{c}</dd>
          </React.Fragment>
        ))}
        {targets.map((t, i) => (
          <React.Fragment key={`t${i}`}>
            <dt>target</dt>
            <dd className="ho-mono ho-muted">{t}</dd>
          </React.Fragment>
        ))}
      </dl>
    </div>
  );
}

function BlockView({ b }: { b: SummaryBlock }) {
  switch (b.t) {
    case "badges":
      return b.items.length ? (
        <div className="ho-insp-labels">
          {b.items.map((x, i) => (
            <Label key={i} b={x} />
          ))}
        </div>
      ) : null;
    case "facts":
      return (
        <Facts
          items={b.items.map((f) => ({
            label: f.label,
            value: <span className={cn(f.mono && "ho-mono", f.tone && `ho-tone-${f.tone}`)}>{f.value}</span>,
          }))}
        />
      );
    case "error":
      return <ErrorView label={b.label} attrKey={b.key} value={b.value} stack={b.stack} />;
    case "value":
      return <ValueBlock label={b.label} attrKey={b.key} value={b.value} view={b.view} links={b.links} />;
    case "tools":
      return <Tools b={b} />;
    case "chips":
      return (
        <div className="ho-v-block">
          <div className="ho-v-head">
            <span className="ho-v-label">{b.label}</span>
          </div>
          <Chips items={b.items} mono={b.mono} />
        </div>
      );
  }
}

export function SpanSummaryView({ span }: { span: TreeSpan }) {
  const model = React.useMemo(() => spanSummary(span), [span]);
  if (!model.blocks.length) return <p className="ho-muted">This span recorded nothing to summarise; its attributes are under Attributes.</p>;
  return (
    <div className="ho-insp-summary">
      {model.blocks.map((b, i) => (
        <BlockView key={i} b={b} />
      ))}
    </div>
  );
}
