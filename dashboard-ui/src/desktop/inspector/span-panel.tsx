// The selected span, under the waterfall: its name, kind, timing and status,
// then Summary / Attributes / Logs / Raw. The tab chosen stays as the
// selection moves from span to span.
import * as React from "react";
import { CopyButton, SegmentedControl } from "@hermes/plugin-sdk";

import { fmtDurationMs, kindOf, statusCode, type TreeSpan } from "../../core/lib";
import { rawSpanOf, type TraceDetail } from "../../core/trace-detail";

import { Id, KindTag, StateDot } from "../ui";
import { AttributesTab } from "./attributes";
import { LogsTab } from "./logs";
import { SpanSummaryView } from "./summary";
import { LongText } from "./text";

type Tab = "summary" | "attributes" | "logs" | "raw";

const TABS: { id: Tab; label: string }[] = [
  { id: "summary", label: "Summary" },
  { id: "attributes", label: "Attributes" },
  { id: "logs", label: "Logs" },
  { id: "raw", label: "Raw" },
];

/** A span without its children, for when the source's own record is not at hand. */
function treeRecord(s: TreeSpan) {
  return {
    spanId: s.spanId,
    parentSpanId: s.parentSpanId,
    name: s.name,
    startNs: s.startNs,
    endNs: s.endNs,
    durationMs: s.durationMs,
    status: s.status,
    attributes: s._attrs,
  };
}

function RawTab({ span, detail }: { span: TreeSpan; detail: TraceDetail }) {
  const [which, setWhich] = React.useState<"span" | "trace">("span");
  const text = React.useMemo(
    () => JSON.stringify(which === "span" ? rawSpanOf(detail, span.spanId) || treeRecord(span) : detail.raw, null, 2) ?? "",
    [which, span, detail]
  );
  return (
    <div className="ho-insp-raw">
      <div className="ho-insp-logs-bar">
        <SegmentedControl
          options={[
            { id: "span", label: "This span" },
            { id: "trace", label: "Whole trace" },
          ]}
          value={which}
          onChange={(id: "span" | "trace") => setWhich(id)}
          sizing="content"
        />
        <span className="ho-spacer" />
        <CopyButton text={text} appearance="button" buttonSize="xs" showLabel label="Copy JSON" />
      </div>
      <LongText text={text} mono />
    </div>
  );
}

export function SpanPanel({ span, detail, source, tools }: { span: TreeSpan; detail: TraceDetail; source: string; tools?: React.ReactNode }) {
  const [tab, setTab] = React.useState<Tab>("summary");
  const kind = kindOf(span.name, span._attrs);
  const error = statusCode(span.status) === "error";
  const t0 = detail.windowNs[0];
  return (
    <section className="ho-insp-span" aria-label={`Span ${span.name}`}>
      <header className="ho-insp-span-head">
        <StateDot state={error ? "error" : "ok"} label={error ? "error" : "ok"} />
        <span className="ho-insp-span-name ho-mono">{span.name}</span>
        <KindTag kind={kind} />
        <span className="ho-spacer" />
        <span className="ho-muted ho-num">
          {t0 && span.startNs >= t0 ? `+${fmtDurationMs((span.startNs - t0) / 1e6)} · ` : ""}
          {fmtDurationMs(span.durationMs)}
        </span>
        <Id value={span.spanId} chars={8} label="Copy span id" />
        {tools}
      </header>
      <div className="ho-insp-tabs">
        <SegmentedControl options={TABS} value={tab} onChange={(id: Tab) => setTab(id)} sizing="content" />
      </div>
      <div className="ho-insp-span-body">
        {tab === "summary" ? <SpanSummaryView span={span} /> : null}
        {tab === "attributes" ? <AttributesTab attrs={span._attrs} /> : null}
        {tab === "logs" ? <LogsTab source={source} traceId={detail.traceId} spanId={span.spanId} windowNs={detail.windowNs} /> : null}
        {tab === "raw" ? <RawTab span={span} detail={detail} /> : null}
      </div>
    </section>
  );
}
