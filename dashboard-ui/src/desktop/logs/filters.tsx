// The Logs view's controls: the level choice, the "Filters" popover for the
// fields that are set less often, the chips that show (and remove) what is
// narrowing the lines, and the counts by level of the page shown.
import * as React from "react";
import { Badge, Button, Input, Popover, PopoverContent, PopoverTrigger, SegmentedControl, Switch, cn } from "@hermes/plugin-sdk";

import { fmtInt } from "../../core/lib";
import { severityCounts, timeBuckets, type LogRec } from "../../core/logs-lib";
import { LOG_LEVELS, activeLogFilters, clearLogFilter, type LogFilterKey, type LogFilters } from "../../core/params";

import { Pick } from "../ui";
import type { TimeFormat } from "./options";

/** Short names for the level choice: "All", then the lowest level each step keeps. */
const LEVEL_OPTIONS = LOG_LEVELS.map((l) => ({ id: l.value, label: l.value === "0" ? "All" : l.label.split("+")[0] }));

export function LevelControl({ value, onChange }: { value: string; onChange: (minLevel: string) => void }) {
  return <SegmentedControl options={LEVEL_OPTIONS} value={value} onChange={onChange} sizing="content" aria-label="Minimum level" />;
}

/** The keys the popover edits; the level and the text have their own controls. */
const POPOVER_KEYS: LogFilterKey[] = ["logger", "session", "traceId", "events"];
const ANY = "__any";

const TIME_OPTIONS: { id: TimeFormat; label: string }[] = [
  { id: "clock", label: "Clock" },
  { id: "date", label: "Date" },
  { id: "ago", label: "Ago" },
];

export function FiltersPopover({
  filters,
  loggers,
  onApply,
  times,
  onTimes,
}: {
  filters: LogFilters;
  loggers: { logger: string; count: number }[];
  onApply: (filters: LogFilters) => void;
  times: TimeFormat;
  onTimes: (times: TimeFormat) => void;
}) {
  const [draft, setDraft] = React.useState(filters);
  // The popover edits a copy; a filter set elsewhere (a chip, a line's link) replaces it.
  React.useEffect(() => setDraft(filters), [filters]);
  const set = <K extends keyof LogFilters>(key: K, value: LogFilters[K]) => setDraft({ ...draft, [key]: value });
  const count = activeLogFilters(filters).filter((f) => POPOVER_KEYS.includes(f.key)).length;
  const loggerOptions = [
    { value: ANY, label: "Any logger" },
    ...(draft.logger && !loggers.some((l) => l.logger === draft.logger) ? [{ value: draft.logger, label: draft.logger }] : []),
    ...loggers.map((l) => ({ value: l.logger, label: `${l.logger} (${fmtInt(l.count)})` })),
  ];
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onApply(draft);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="xs" aria-label={count ? `Filters, ${count} set` : "Filters"}>
          Filters
          {count ? (
            <Badge variant="default" size="xs">
              {count}
            </Badge>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="ho-log-popover">
        <form className="ho-log-form" onSubmit={submit}>
          <label className="ho-log-field">
            <span>Logger</span>
            <Pick value={draft.logger || ANY} onChange={(v) => set("logger", v === ANY ? "" : v)} options={loggerOptions} label="Logger" />
          </label>
          <label className="ho-log-field">
            <span>Session</span>
            <Input
              size="xs"
              className="ho-mono"
              value={draft.session}
              placeholder="session id"
              aria-label="Session id"
              onChange={(e: any) => set("session", e.target.value)}
            />
          </label>
          <label className="ho-log-field">
            <span>Trace</span>
            <Input
              size="xs"
              className="ho-mono"
              value={draft.traceId}
              placeholder="trace id"
              aria-label="Trace id"
              onChange={(e: any) => set("traceId", e.target.value)}
            />
          </label>
          <label className="ho-log-field ho-log-field-inline">
            <Switch
              size="xs"
              checked={draft.eventsOnly || !!draft.eventName}
              aria-label="Structured events only"
              onCheckedChange={(on: boolean) => setDraft({ ...draft, eventsOnly: on, eventName: on ? draft.eventName : "" })}
            />
            <span>Structured events only (hermes.* and GenAI events)</span>
          </label>
          <label className="ho-log-field">
            <span>Event name</span>
            <Input
              size="xs"
              className="ho-mono"
              value={draft.eventName}
              placeholder="hermes.tool.call"
              aria-label="Event name"
              onChange={(e: any) => set("eventName", e.target.value)}
            />
          </label>
          <div className="ho-log-form-actions">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setDraft({ ...draft, logger: "", session: "", traceId: "", eventsOnly: false, eventName: "" })}
            >
              Clear
            </Button>
            <Button type="submit" variant="default" size="xs">
              Apply
            </Button>
          </div>
          <div className="ho-log-field ho-log-field-inline">
            <span>Times</span>
            <SegmentedControl options={TIME_OPTIONS} value={times} onChange={onTimes} sizing="content" aria-label="Time format" />
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** What narrows the lines, as chips that each remove their filter. Level and text have their own controls. */
export function FilterChips({ filters, onChange, onLeaveContext }: { filters: LogFilters; onChange: (f: LogFilters) => void; onLeaveContext: () => void }) {
  const chips = activeLogFilters(filters).filter((f) => f.key !== "minLevel" && f.key !== "text");
  if (!chips.length) return null;
  return (
    <div className="ho-log-chips">
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          className="ho-log-chip"
          aria-label={`Remove filter ${c.label}`}
          onClick={() => (c.key === "context" ? onLeaveContext() : onChange(clearLogFilter(filters, c.key)))}
        >
          <span className="ho-log-chip-text">{c.label}</span>
          <span aria-hidden="true">×</span>
        </button>
      ))}
    </div>
  );
}

const WINDOWS = [
  { id: "10", label: "±10 s" },
  { id: "30", label: "±30 s" },
  { id: "60", label: "±1 m" },
  { id: "300", label: "±5 m" },
];

/** The width of the context window, shown while the view is centred on a line. */
export function WindowControl({ seconds, onChange }: { seconds: number; onChange: (seconds: number) => void }) {
  const options = WINDOWS.some((w) => Number(w.id) === seconds) ? WINDOWS : [...WINDOWS, { id: String(seconds), label: `±${seconds} s` }];
  return (
    <SegmentedControl options={options} value={String(seconds)} onChange={(id: string) => onChange(Number(id))} sizing="content" aria-label="Context window" />
  );
}

/** Counts by level for the page shown, and a strip of lines over time (errors and warnings marked). */
export function LevelCounts({ rows }: { rows: LogRec[] }) {
  const c = severityCounts(rows);
  const buckets = timeBuckets(rows, 32);
  const max = Math.max(1, ...buckets.map((b) => b.total));
  const levels: { key: keyof typeof c.bySeverity; label: string }[] = [
    { key: "ERROR", label: "error" },
    { key: "WARN", label: "warn" },
    { key: "INFO", label: "info" },
    { key: "DEBUG", label: "debug" },
    { key: "OTHER", label: "other" },
  ];
  return (
    <div className="ho-log-counts">
      {levels
        .filter((l) => c.bySeverity[l.key] || l.key === "ERROR" || l.key === "WARN")
        .map((l) => (
          <span key={l.key} className="ho-log-count">
            <span className={cn("ho-log-count-dot", `ho-lv-${l.key.toLowerCase()}`)} aria-hidden="true" />
            <span className="ho-num">{fmtInt(c.bySeverity[l.key])}</span> {l.label}
          </span>
        ))}
      {c.events ? (
        <span className="ho-log-count">
          <span className="ho-num">{fmtInt(c.events)}</span> event{c.events === 1 ? "" : "s"}
        </span>
      ) : null}
      {buckets.length > 1 ? (
        <span className="ho-log-strip" role="img" aria-label="Lines over the page's time span, oldest left; errors and warnings marked">
          {buckets.map((b, i) => (
            <span
              key={i}
              className={cn("ho-log-strip-bar", b.errors ? "ho-lv-error" : b.warns ? "ho-lv-warn" : null)}
              style={{ height: `${b.total ? Math.max(12, (b.total / max) * 100) : 0}%` }}
            />
          ))}
        </span>
      ) : null}
    </div>
  );
}
