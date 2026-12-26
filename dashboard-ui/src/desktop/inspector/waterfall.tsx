// The trace's spans as a waterfall: a tree on the left (indent guides, fold,
// kind colour, name) and each span's bar on the trace's shared time axis on
// the right. One row per span; arrow keys move the selection, left and right
// fold and unfold, and a filter narrows the rows to matching spans.
import * as React from "react";
import { SearchField, SegmentedControl, cn, useValue } from "@hermes/plugin-sdk";

import { axisTicks } from "../../core/charts";
import { KIND_COLOR, collapseSingleAttempts, flatten, fmtDurationMs, kindOf, type TreeSpan } from "../../core/lib";

import { $prefs } from "../state";
import { IconButton } from "../ui";
import { ContextAxis, ContextLayer } from "./context-chart";
import { barOf, contextLines, isErrorSpan, llmPhases, overrun, phaseTotals, timeScale, visibleRows, type Scale, type WfRow } from "./tree";

function Row({
  row,
  scale,
  selected,
  focusable,
  onSelect,
  onFold,
  folded,
  turnEndPct,
}: {
  row: WfRow;
  scale: Scale;
  selected: boolean;
  focusable: boolean;
  onSelect: () => void;
  onFold: () => void;
  folded: boolean;
  /** Where the turn ended on the scale, when spans ran on after it. */
  turnEndPct: number | null;
}) {
  const { span, depth, hasKids, match } = row;
  const kind = kindOf(span.name, span._attrs);
  const error = isErrorSpan(span);
  const bar = barOf(span, scale);
  const label = bar.open ? "running" : fmtDurationMs(span.durationMs);
  const phases = kind === "llm" || kind === "api" ? llmPhases(span) : null;
  const phaseTitle = phases
    ? [
        phases.waitMs == null ? null : `first chunk after ${fmtDurationMs(phases.waitMs)}`,
        `thinking about ${fmtDurationMs((span.durationMs * phases.think) / 100)} (${phases.reasoningTokens} tokens)`,
        `answer about ${fmtDurationMs((span.durationMs * phases.out) / 100)} (${phases.answerTokens} tokens)`,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;
  return (
    <button
      type="button"
      role="treeitem"
      data-span={span.spanId}
      aria-level={depth + 1}
      aria-selected={selected}
      aria-expanded={hasKids ? !folded : undefined}
      tabIndex={focusable ? 0 : -1}
      className={cn("ho-row ho-wf-row", !match && "ho-wf-context")}
      onClick={(e) => ((e.target as HTMLElement).closest(".ho-wf-twisty") ? onFold() : onSelect())}
    >
      <span className="ho-wf-tree">
        {Array.from({ length: depth }, (_, i) => (
          <span key={i} className="ho-wf-guide" aria-hidden="true" />
        ))}
        <span className="ho-wf-twisty" aria-hidden="true">
          {hasKids ? <span className={cn("ho-twisty", !folded && "ho-twisty-open")} /> : null}
        </span>
        <span className="ho-kind-dot" style={{ background: KIND_COLOR[kind] }} aria-hidden="true" />
        <span className="ho-wf-name ho-mono">{span.name}</span>
        {span.note ? <span className="ho-muted ho-mono ho-wf-note">{span.note}</span> : null}
        {error ? <span className="ho-state-dot ho-state-error" role="img" aria-label="error" /> : null}
      </span>
      <span className="ho-wf-time">
        {turnEndPct != null ? <span className="ho-wf-mark" style={{ left: `${turnEndPct}%` }} aria-hidden="true" /> : null}
        {phases ? (
          <span
            className={cn("ho-wf-bar ho-wf-bar-phased", error && "ho-wf-bar-error")}
            style={{ left: `${bar.left}%`, width: `${bar.width}%`, color: KIND_COLOR[kind] }}
            title={phaseTitle}
          >
            <span className="ho-wf-phase ho-wf-phase-wait" style={{ width: `${phases.wait}%` }} />
            <span className="ho-wf-phase ho-wf-phase-think" style={{ width: `${phases.think}%` }} />
            <span className="ho-wf-phase ho-wf-phase-out" style={{ width: `${phases.out}%` }} />
          </span>
        ) : (
          <span
            className={cn("ho-wf-bar", error && "ho-wf-bar-error", bar.open && "ho-wf-bar-open")}
            style={{ left: `${bar.left}%`, width: `${bar.width}%`, background: KIND_COLOR[kind] }}
          />
        )}
        <span
          className={cn("ho-wf-dur ho-num", bar.left + bar.width > 78 && "ho-wf-dur-over")}
          style={bar.left + bar.width > 78 ? { right: `${100 - bar.left - bar.width}%` } : { left: `${bar.left + bar.width}%`, paddingLeft: 4 }}
        >
          {label}
        </span>
      </span>
    </button>
  );
}

/** How often a live waterfall redraws against the clock. */
const LIVE_TICK_MS = 250;

/** The time now in unix ns, read again every `everyMs` (never again when 0). */
function useNowNs(everyMs: number): number {
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (!everyMs) return;
    const id = setInterval(tick, everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return Date.now() * 1e6;
}

function Axis({ scale, marks }: { scale: Scale; marks: number }) {
  const ticks = axisTicks(scale.totalNs / 1e6, marks);
  return (
    <div className="ho-wf-axis" aria-hidden="true">
      <span className="ho-wf-tree" />
      <span className="ho-wf-time">
        {ticks.map((t, i) => (
          <span
            key={t.pct}
            className={cn("ho-wf-tick", i === 0 && "ho-wf-tick-first", i === ticks.length - 1 && "ho-wf-tick-last")}
            style={{ left: `${t.pct}%` }}
          >
            {t.label}
          </span>
        ))}
      </span>
    </div>
  );
}

export function Waterfall({
  roots,
  all,
  selectedId,
  onSelect,
  running,
  rootRef,
  height,
  width,
  compact,
  live,
}: {
  roots: TreeSpan[];
  all: TreeSpan[];
  selectedId: string | null;
  onSelect: (spanId: string) => void;
  running: boolean;
  /** The section's element, for the divider under it. */
  rootRef?: React.Ref<HTMLElement>;
  /** The most height in px the reader allows it, set by dragging; the rows never get more than they need. */
  height?: number | null;
  /** A width in px, when the waterfall sits beside the span rather than above it. */
  width?: number | null;
  /** No filter bar: the rows and their axes only, for a narrow place. */
  compact?: boolean;
  /** Drawn as the turn runs: the time axis moves with the clock, new rows slide in and the list keeps to its end. */
  live?: boolean;
}) {
  const [folded, setFolded] = React.useState<Set<string>>(() => new Set());
  const [text, setText] = React.useState("");
  const [errorsOnly, setErrorsOnly] = React.useState(false);
  const listRef = React.useRef<HTMLDivElement>(null);
  const flat = React.useMemo(() => flatten(collapseSingleAttempts(roots)), [roots]);
  const rows = React.useMemo(() => visibleRows(flat, folded, { text, errorsOnly }), [flat, folded, text, errorsOnly]);
  // A narrow place has room for fewer marks along the axes.
  const marks = compact ? 3 : 5;
  const moving = !!live && running;
  const nowNs = useNowNs(moving ? LIVE_TICK_MS : 0);
  const scale = timeScale(all, running, nowNs);
  // Spans are stored when they finish, so the work in flight has no span yet:
  // it is the stretch from the last finished span to now.
  const lastEndNs = moving ? Math.max(scale.t0, ...all.map((s) => s.endNs || s.startNs)) : 0;
  const tailLeft = moving ? Math.max(0, Math.min(100, ((lastEndNs - scale.t0) / scale.totalNs) * 100)) : 0;
  // While it runs the list keeps to its newest row, until the reader scrolls away from the end.
  const pinned = React.useRef(true);
  React.useEffect(() => {
    const el = listRef.current;
    if (moving && el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [moving, rows.length]);
  const after = overrun(roots, all, scale);
  const errors = React.useMemo(() => all.filter(isErrorSpan).length, [all]);
  const totals = React.useMemo(() => phaseTotals(all), [all]);
  const { contextChart = "k", contextFit = "rows" } = useValue($prefs);
  const context = React.useMemo(() => (contextChart === "off" ? [] : contextLines(all)), [all, contextChart]);
  // Tab lands on the selected row, or on the first one while the selection is filtered out.
  const focusId = rows.some((r) => r.span.spanId === selectedId) ? selectedId : rows[0]?.span.spanId;

  const fold = (id: string, on?: boolean) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (on ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

  // The row the keyboard moved to takes focus (it is already drawn), so the arrows keep working.
  const move = (id: string) => {
    onSelect(id);
    const rowEls = listRef.current ? Array.from(listRef.current.querySelectorAll<HTMLElement>("[data-span]")) : [];
    rowEls.find((el) => el.dataset.span === id)?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const at = rows.findIndex((r) => r.span.spanId === selectedId);
    const cur = rows[at];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) move(next.span.spanId);
    } else if (e.key === "ArrowRight" && cur?.hasKids) {
      if (folded.has(cur.span.spanId)) fold(cur.span.spanId, false);
      else if (rows[at + 1]) move(rows[at + 1].span.spanId);
    } else if (e.key === "ArrowLeft" && cur) {
      if (cur.hasKids && !folded.has(cur.span.spanId)) fold(cur.span.spanId, true);
      else if (cur.span.parentSpanId && rows.some((r) => r.span.spanId === cur.span.parentSpanId)) move(cur.span.parentSpanId);
    } else if (e.key === "Home" && rows[0]) move(rows[0].span.spanId);
    else if (e.key === "End" && rows.length) move(rows[rows.length - 1].span.spanId);
    else return;
    e.preventDefault();
  };

  return (
    <section
      className={cn("ho-wf", height ? "ho-wf-sized" : null, compact && "ho-wf-compact", moving && "ho-wf-live")}
      aria-label="Spans"
      ref={rootRef}
      style={
        height || width
          ? ({ "--ho-wf-h": height ? `${height}px` : undefined, "--ho-wf-w": width ? `${width}px` : undefined } as React.CSSProperties)
          : undefined
      }
    >
      {compact ? null : (
        <div className="ho-wf-bar-tools">
          <SearchField placeholder="Filter spans" value={text} onChange={setText} onClear={() => setText("")} aria-label="Filter spans" />
          <SegmentedControl
            options={[
              { id: "all", label: `All ${all.length}` },
              { id: "errors", label: `Errors ${errors}` },
            ]}
            value={errorsOnly ? "errors" : "all"}
            onChange={(id: string) => setErrorsOnly(id === "errors")}
            sizing="content"
          />
          <span className="ho-spacer" />
          {totals ? (
            <span
              className="ho-wf-legend ho-muted"
              aria-label="How a model call's bar divides, with the time in each state"
              title={`Over ${totals.calls} model call${totals.calls === 1 ? "" : "s"} that reported reasoning tokens. The wait is measured; thinking and answer are the rest of each call, divided by its tokens.`}
            >
              <span className="ho-wf-key ho-wf-phase-wait" /> wait <b className="ho-num">{fmtDurationMs(totals.waitMs)}</b>
              <span className="ho-wf-key ho-wf-phase-think" /> thinking <b className="ho-num">{fmtDurationMs(totals.thinkMs)}</b>
              <span className="ho-wf-key ho-wf-phase-out" /> answer <b className="ho-num">{fmtDurationMs(totals.outMs)}</b>
            </span>
          ) : null}
          <IconButton codicon="expand-all" label="Expand all" onClick={() => setFolded(new Set())} />
          <IconButton
            codicon="collapse-all"
            label="Collapse all"
            onClick={() => setFolded(new Set(all.filter((s) => s.children.length).map((s) => s.spanId)))}
          />
        </div>
      )}
      {after ? (
        <p className="ho-wf-after">
          <span className="ho-wf-mark-key" aria-hidden="true" />
          The turn ended at {fmtDurationMs(after.turnMs)}.{" "}
          {after.subagent ? "A sub-agent it started in the background" : `${after.spans} span${after.spans === 1 ? "" : "s"}`} ran on for{" "}
          {fmtDurationMs(after.afterMs)} more.
        </p>
      ) : null}
      <Axis scale={scale} marks={marks} />
      <div
        className="ho-wf-rows"
        role="tree"
        aria-label="Span tree"
        ref={listRef}
        onKeyDown={onKeyDown}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        <div className={cn("ho-wf-rows-inner", contextFit === "panel" && "ho-wf-rows-tall")}>
          {context.length ? <ContextLayer lines={context} scale={scale} /> : null}
          {rows.length === 0 ? (
            <p className="ho-wf-empty ho-muted">{errorsOnly && !text ? "No span in this trace failed." : "No span name matches the filter."}</p>
          ) : (
            rows.map((r) => (
              <Row
                key={r.span.spanId}
                row={r}
                scale={scale}
                selected={r.span.spanId === selectedId}
                focusable={r.span.spanId === focusId}
                folded={folded.has(r.span.spanId)}
                turnEndPct={after ? after.atPct : null}
                onSelect={() => onSelect(r.span.spanId)}
                onFold={() => fold(r.span.spanId)}
              />
            ))
          )}
          {moving ? (
            <div
              className="ho-row ho-wf-row ho-wf-tail"
              role="status"
              title="A span is stored when it finishes, so the step that is running now has no row yet. This is the time since the last one finished."
            >
              <span className="ho-wf-tree">
                <span className="ho-wf-twisty" aria-hidden="true" />
                <span className="ho-state-dot ho-state-running" aria-hidden="true" />
                <span className="ho-wf-name">working</span>
              </span>
              <span className="ho-wf-time">
                <span className="ho-wf-bar ho-wf-bar-open ho-wf-bar-tail" style={{ left: `${tailLeft}%`, width: `${100 - tailLeft}%` }} />
                <span className="ho-wf-dur ho-wf-dur-over ho-num" style={{ right: 0 }}>
                  {fmtDurationMs(Math.max(0, (nowNs - lastEndNs) / 1e6))}
                </span>
              </span>
            </div>
          ) : null}
        </div>
      </div>
      {context.length ? <ContextAxis lines={context} scale={scale} unit={contextChart} ticks={axisTicks(scale.totalNs / 1e6, marks)} short={compact} /> : null}
    </section>
  );
}
