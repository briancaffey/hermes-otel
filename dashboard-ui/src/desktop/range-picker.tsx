// The page's time range: one button at the right end of the view tabs that
// every view reads. Its menu offers the usual windows grouped by unit, a
// "last N minutes / hours / days" entry for anything else, the wider and
// narrower steps beside the button, and the moment the window starts at.
import * as React from "react";
import { Button, Codicon, Input, Popover, PopoverContent, PopoverTrigger, SegmentedControl, cn, useValue } from "@hermes/plugin-sdk";

import { MAX_RANGE_HOURS, MIN_RANGE_HOURS, RANGE_GROUPS, RANGE_STEPS, lookbackLabel } from "../core/params";

import { $range, setRange } from "./state";

type Unit = "m" | "h" | "d";
const UNITS: { id: Unit; label: string; hours: number }[] = [
  { id: "m", label: "minutes", hours: 1 / 60 },
  { id: "h", label: "hours", hours: 1 },
  { id: "d", label: "days", hours: 24 },
];

/** The amount and unit a range reads best in: 0.5 h is 30 minutes, 48 h is 2 days. */
function split(hours: number): { amount: string; unit: Unit } {
  if (hours < 1) return { amount: String(Math.round(hours * 60)), unit: "m" };
  if (hours >= 24 && hours % 24 === 0) return { amount: String(hours / 24), unit: "d" };
  return { amount: String(hours), unit: "h" };
}

/** "today 14:05", "yesterday 09:30", or "Dec 18, 18:50" for the moment a window of `hours` starts. */
export function windowStart(hours: number, now = Date.now()): string {
  const start = new Date(now - hours * 3600000);
  const time = start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(start).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return `today ${time}`;
  if (days === 1) return `yesterday ${time}`;
  return `${start.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

/** The next wider (+1) or narrower (-1) usual window from `hours`, or null at either end. */
export function stepRange(hours: number, direction: 1 | -1): number | null {
  if (direction > 0) return RANGE_STEPS.find((h) => h > hours) ?? null;
  return [...RANGE_STEPS].reverse().find((h) => h < hours) ?? null;
}

export function RangePicker() {
  const hours = useValue($range);
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState(() => split(hours));
  // The entry starts from the range in force each time the menu opens.
  React.useEffect(() => {
    if (open) setDraft(split(hours));
  }, [open, hours]);

  const choose = (h: number) => {
    setRange(h);
    setOpen(false);
  };
  const amount = Number(draft.amount);
  const custom = amount > 0 ? amount * UNITS.find((u) => u.id === draft.unit)!.hours : NaN;
  const valid = Number.isFinite(custom) && custom >= MIN_RANGE_HOURS && custom <= MAX_RANGE_HOURS;
  const wider = stepRange(hours, 1);
  const narrower = stepRange(hours, -1);

  return (
    <span className="ho-range">
      <button
        type="button"
        className="ho-range-step"
        disabled={narrower == null}
        title="Narrower range"
        aria-label="Narrower range"
        onClick={() => narrower != null && setRange(narrower)}
      >
        <Codicon name="zoom-in" />
      </button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="ho-range-button"
            aria-label={`Time range: last ${lookbackLabel(hours)}. Change it`}
            title={`Since ${windowStart(hours)}`}
          >
            <Codicon name="history" />
            <span>Last {lookbackLabel(hours)}</span>
            <Codicon name="chevron-down" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" variant="menu" className="ho-range-menu">
          {RANGE_GROUPS.map((group) => (
            <div key={group.label} className="ho-range-group" role="group" aria-label={group.label}>
              <span className="ho-range-group-name">{group.label}</span>
              {group.hours.map((h) => (
                <button
                  key={h}
                  type="button"
                  className={cn("ho-range-chip", h === hours && "ho-range-chip-on")}
                  aria-pressed={h === hours}
                  onClick={() => choose(h)}
                >
                  {lookbackLabel(h)}
                </button>
              ))}
            </div>
          ))}
          <form
            className="ho-range-custom"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) choose(custom);
            }}
          >
            <span className="ho-range-group-name">Last</span>
            <Input
              size="xs"
              type="number"
              min={1}
              step="any"
              inputMode="decimal"
              value={draft.amount}
              aria-label="Amount"
              containerClassName="ho-range-amount"
              className="ho-range-amount"
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, amount: e.target.value })}
            />
            <SegmentedControl
              options={UNITS.map((u) => ({ id: u.id, label: u.label }))}
              value={draft.unit}
              onChange={(unit: Unit) => setDraft({ ...draft, unit })}
              sizing="content"
              aria-label="Unit"
            />
            <Button type="submit" variant="default" size="xs" disabled={!valid}>
              Apply
            </Button>
          </form>
          <div className="ho-range-foot">
            {valid || !draft.amount ? `Showing since ${windowStart(hours)}` : `Between 1 minute and ${MAX_RANGE_HOURS / 24} days`}
          </div>
        </PopoverContent>
      </Popover>
      <button
        type="button"
        className="ho-range-step"
        disabled={wider == null}
        title="Wider range"
        aria-label="Wider range"
        onClick={() => wider != null && setRange(wider)}
      >
        <Codicon name="zoom-out" />
      </button>
    </span>
  );
}
