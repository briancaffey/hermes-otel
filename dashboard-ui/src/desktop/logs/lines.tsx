// Log records as a dense, terminal-like list: one line per record (time,
// level, logger, message), expanding inline to the full record. The Logs view
// lists its page with it, and the trace inspector lists the lines recorded
// during a trace with it (`compact`: no logger column).
//
// The props are the inspector's contract. What only the Logs view adds (wrap,
// time format, filtering from a line, the context window) arrives through
// `LogLinesContext` (options.ts).
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { fmtAbsTime, fmtClock, fmtTimeAgo } from "../../core/lib";
import { emptyBodySummary, levelName, logKey, severityOf, type LogRec } from "../../core/logs-lib";

import { useNarrow } from "../ui";
import { LineDetail } from "./detail";
import { LogLinesContext, type TimeFormat } from "./options";

const TIME: Record<TimeFormat, (ns: number) => string> = { clock: fmtClock, date: fmtAbsTime, ago: fmtTimeAgo };

/** The level as a short coloured label; the colour is here and nowhere else on the line. */
export function LevelMark({ level }: { level: string | null | undefined }) {
  const name = levelName(level);
  return <span className={cn("ho-log-level", `ho-lv-${severityOf(level).toLowerCase()}`)}>{name ? name.slice(0, 5) : "—"}</span>;
}

function LogLine({
  line,
  open,
  onToggle,
  onOpenTrace,
  showLogger,
  current,
}: {
  line: LogRec;
  open: boolean;
  onToggle: () => void;
  onOpenTrace?: (traceId: string) => void;
  showLogger: boolean;
  current: boolean;
}) {
  const options = React.useContext(LogLinesContext);
  const ns = line.time_unix_nano || 0;
  const traceId = line.trace_id ? String(line.trace_id) : "";
  return (
    <div className={cn("ho-log", open && "ho-log-open")}>
      <div className="ho-log-line">
        <button type="button" className="ho-log-main" aria-expanded={open} aria-current={current ? "true" : undefined} onClick={onToggle}>
          <span className="ho-log-time">{ns ? TIME[options.times](ns) : "—"}</span>
          <LevelMark level={line.level} />
          {showLogger ? (
            line.event_name ? (
              <span className="ho-log-source ho-log-event">{line.event_name}</span>
            ) : (
              <span className="ho-log-source">{line.logger || ""}</span>
            )
          ) : null}
          <span className={cn("ho-log-msg", options.wrap && "ho-log-wrap")}>
            {!showLogger && line.event_name ? <span className="ho-log-event">{line.event_name} </span> : null}
            {line.body || <span className="ho-muted">{emptyBodySummary(line)}</span>}
          </span>
        </button>
        {traceId && onOpenTrace ? (
          <button type="button" className="ho-log-trace" aria-label={`Open trace ${traceId}`} onClick={() => onOpenTrace(traceId)}>
            {traceId.slice(0, 8)}
          </button>
        ) : null}
      </div>
      {open ? <LineDetail line={line} onOpenTrace={onOpenTrace} /> : null}
    </div>
  );
}

export function LogLines({ logs, onOpenTrace, compact }: { logs: LogRec[]; onOpenTrace?: (traceId: string) => void; compact?: boolean }) {
  const options = React.useContext(LogLinesContext);
  const narrow = useNarrow();
  const [open, setOpen] = React.useState<string | null>(null);
  const showLogger = !compact && !narrow;
  return (
    <div className={cn("ho-log-lines", compact && "ho-log-lines-compact")} role="list">
      {logs.map((line, i) => {
        const key = logKey(line, i);
        return (
          <div key={key} role="listitem" data-key={key}>
            <LogLine
              line={line}
              open={open === key}
              onToggle={() => setOpen(open === key ? null : key)}
              onOpenTrace={onOpenTrace}
              showLogger={showLogger}
              current={!!options.centerNs && String(line.time_unix_nano || "") === options.centerNs}
            />
          </div>
        );
      })}
    </div>
  );
}
