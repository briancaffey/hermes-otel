// The trace inspector: one trace beside the list it was opened from (Live,
// Traces, Sessions, the chat pane). A column of three regions: the header
// with the turn's figures, the waterfall of its spans, and the selected span
// with its summary, attributes, logs and raw record.
//
// The selected span gets the room: the header folds to one line, the
// waterfall is only as tall as its rows (up to a share of the column, or the
// height the reader dragged it to) and can be put away, leaving the span's
// place in the trace as a path with previous/next. In a narrow window the
// column scrolls as one instead of giving the regions their own scroll.
//
// Full screen gives the trace the whole page. Once the inspector is wide
// enough (full screen, or the list put away) the waterfall and the span sit
// side by side, each the full height, with the line between them to drag.
import * as React from "react";
import { cn, useValue } from "@hermes/plugin-sdk";

import { flatten, type TraceRow, type TreeSpan } from "../../core/lib";

import { LOCAL } from "../../core/params";

import { useSourceInfo, useTraceDetail } from "../data";
import { $fullScreen, $layout, setLayout, watch } from "../state";
import { Blank, Busy, Fault, IconButton, Resizer, useAtLeast, useNarrow } from "../ui";
import { InspectorHeader } from "./header";
import { SpanPanel } from "./span-panel";
import { Waterfall } from "./waterfall";

/** Where a span sits: its ancestors from the root down, each a way to select it. */
function SpanPath({ span, all, onSelect }: { span: TreeSpan; all: TreeSpan[]; onSelect: (spanId: string) => void }) {
  const byId = new Map(all.map((s) => [s.spanId, s]));
  const path: TreeSpan[] = [];
  for (let s: TreeSpan | undefined = span; s && path.length < 64; s = s.parentSpanId ? byId.get(s.parentSpanId) : undefined) path.unshift(s);
  return (
    <nav className="ho-insp-path" aria-label="Where this span is in the trace">
      {path.map((s, i) => (
        <React.Fragment key={s.spanId}>
          {i ? <span className="ho-muted">›</span> : null}
          <button
            type="button"
            className={cn("ho-insp-path-step ho-mono", s === span && "ho-insp-path-here")}
            title={s.name}
            onClick={() => onSelect(s.spanId)}
          >
            {s.name}
          </button>
        </React.Fragment>
      ))}
    </nav>
  );
}

/** From this width the waterfall and the span sit side by side instead of stacked. */
const BESIDE_PX = 980;

export function TraceInspector({ traceId, row, source, onClose }: { traceId: string; row: TraceRow | null; source: string; onClose: () => void }) {
  const { detail, loading, error, running, refetch } = useTraceDetail(source, traceId, row);
  const { backends } = useSourceInfo();
  const narrow = useNarrow();
  const { waterfallHeight, waterfallHidden, waterfallWidth } = useValue($layout);
  const full = useValue($fullScreen);
  const wfRef = React.useRef<HTMLElement>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const beside = useAtLeast(rootRef, BESIDE_PX) && !narrow;
  // Full screen ends with the trace it was showing, and on Escape.
  React.useEffect(() => () => $fullScreen.set(false), []);
  React.useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) $fullScreen.set(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  const [selected, setSelected] = React.useState<string | null>(null);
  React.useEffect(() => setSelected(null), [traceId, source]);

  if (!detail) {
    return (
      <div className="ho-insp" ref={rootRef}>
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
  // The spans in the waterfall's order, to step through them while it is put away.
  const order = flatten(detail.roots).map((r) => r.span);
  const at = span ? order.indexOf(span) : -1;
  const step = (by: number) => order[at + by] && setSelected(order[at + by].spanId);
  const tools = narrow ? null : (
    <>
      {waterfallHidden ? (
        <>
          <span className="ho-muted ho-num">
            {at + 1} of {order.length}
          </span>
          <IconButton codicon="arrow-up" label="Previous span" disabled={at <= 0} onClick={() => step(-1)} />
          <IconButton codicon="arrow-down" label="Next span" disabled={at < 0 || at >= order.length - 1} onClick={() => step(1)} />
        </>
      ) : null}
      <IconButton
        codicon={waterfallHidden ? "chevron-down" : "chevron-up"}
        label={waterfallHidden ? "Show the waterfall" : "Hide the waterfall"}
        onClick={() => setLayout({ waterfallHidden: !waterfallHidden })}
      />
    </>
  );
  const folded = waterfallHidden && !narrow;

  return (
    <div className={cn("ho-insp", narrow && "ho-insp-narrow", beside && "ho-insp-beside")} aria-label={`Trace ${detail.title}`} role="region" ref={rootRef}>
      <InspectorHeader
        detail={detail}
        uiLabel={backend ? backend.name : null}
        onClose={onClose}
        onWatch={source === LOCAL ? () => watch(traceId, !detail.partial) : undefined}
      />
      {error ? <Fault error={error} onRetry={() => void refetch()} /> : null}
      {detail.all.length === 0 ? (
        loading ? (
          <Busy label="Loading spans" />
        ) : (
          <Blank title="No spans">The source answered this trace without any spans.</Blank>
        )
      ) : (
        <div className="ho-insp-body">
          {folded ? (
            span ? (
              <SpanPath span={span} all={detail.all} onSelect={setSelected} />
            ) : null
          ) : (
            <>
              <Waterfall
                roots={detail.roots}
                all={detail.all}
                selectedId={span?.spanId ?? null}
                onSelect={setSelected}
                running={running}
                rootRef={wfRef}
                height={narrow || beside ? null : waterfallHeight}
                width={beside ? waterfallWidth : null}
              />
              {narrow ? null : beside ? (
                <Resizer
                  axis="x"
                  label="Resize the waterfall"
                  target={wfRef}
                  onSize={(px) => setLayout({ waterfallWidth: Math.max(280, px) })}
                  onReset={() => setLayout({ waterfallWidth: null })}
                />
              ) : (
                <Resizer
                  axis="y"
                  label="Resize the waterfall"
                  target={wfRef}
                  onSize={(px) => setLayout({ waterfallHeight: Math.max(72, px) })}
                  onReset={() => setLayout({ waterfallHeight: null })}
                />
              )}
            </>
          )}
          {span ? <SpanPanel span={span} detail={detail} source={source} tools={tools} /> : null}
        </div>
      )}
    </div>
  );
}
