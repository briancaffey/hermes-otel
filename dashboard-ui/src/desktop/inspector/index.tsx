// The trace inspector: one trace beside the list it was opened from (Live,
// Traces, Sessions, the chat pane). A column of three regions: the header
// with the turn's figures, the waterfall of its spans, and the selected span
// with its summary, attributes, logs and raw record. In a narrow window the
// column scrolls as one instead of giving the waterfall and the span their
// own scroll.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import type { TraceRow } from "../../core/lib";

import { useSourceInfo, useTraceDetail } from "../data";
import { Blank, Busy, Fault, IconButton, useNarrow } from "../ui";
import { InspectorHeader } from "./header";
import { SpanPanel } from "./span-panel";
import { Waterfall } from "./waterfall";

export function TraceInspector({ traceId, row, source, onClose }: { traceId: string; row: TraceRow | null; source: string; onClose: () => void }) {
  const { detail, loading, error, running, refetch } = useTraceDetail(source, traceId, row);
  const { backends } = useSourceInfo();
  const narrow = useNarrow();
  const [selected, setSelected] = React.useState<string | null>(null);
  React.useEffect(() => setSelected(null), [traceId, source]);

  if (!detail) {
    return (
      <div className="ho-insp">
        <div className="ho-insp-title-row ho-insp-bare">
          <span className="ho-spacer" />
          <IconButton codicon="close" label="Close" onClick={onClose} />
        </div>
        {error ? (
          <Fault error={error} onRetry={() => void refetch()} />
        ) : loading ? (
          <Busy />
        ) : (
          <Blank title="Trace not found">The source has no trace with this id.</Blank>
        )}
      </div>
    );
  }

  // With nothing chosen (or a span that went away) the root span is shown.
  const span = (selected && detail.all.find((s) => s.spanId === selected)) || detail.roots[0] || null;
  const backend = backends.find((b) => b.name === source);

  return (
    <div className={cn("ho-insp", narrow && "ho-insp-narrow")} aria-label={`Trace ${detail.title}`} role="region">
      <InspectorHeader detail={detail} uiLabel={backend ? backend.name : null} onClose={onClose} />
      {error ? <Fault error={error} onRetry={() => void refetch()} /> : null}
      {detail.all.length === 0 ? (
        loading ? (
          <Busy label="Loading spans" />
        ) : (
          <Blank title="No spans">The source answered this trace without any spans.</Blank>
        )
      ) : (
        <div className="ho-insp-body">
          <Waterfall roots={detail.roots} all={detail.all} selectedId={span?.spanId ?? null} onSelect={setSelected} running={running} />
          {span ? <SpanPanel span={span} detail={detail} source={source} /> : null}
        </div>
      )}
    </div>
  );
}
