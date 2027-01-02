// The plugin's own building blocks, on top of the app's UI kit: the pieces
// more than one view draws (a stat, a kind dot, the master-detail split, the
// source picker, an error). Styling is in styles/base.css under `ho-` classes.
import * as React from "react";
import {
  Button,
  Codicon,
  CopyButton,
  EmptyState,
  Loader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tip,
  atom,
  cn,
  host,
  useValue,
} from "@hermes/plugin-sdk";

import type { ApiError } from "../core/errors";
import { KIND_COLOR, type Kind } from "../core/lib";
import { LOCAL } from "../core/params";
import { readableSources, sourceLabel, unusableReason, type Need } from "../core/sources";

import { useSourceInfo } from "./data";
import { $fullScreen, $layout, setLayout } from "./state";

// ── layout ─────────────────────────────────────────────────────────────────

/** A row of controls above a list or a chart. */
export function Toolbar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("ho-toolbar", className)}>{children}</div>;
}

/** Pushes what follows to the right edge of a Toolbar. */
export function Spacer() {
  return <span className="ho-spacer" />;
}

/** A titled block of a view. */
export function Section({
  title,
  hint,
  actions,
  children,
  className,
}: {
  title?: React.ReactNode;
  hint?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("ho-section", className)}>
      {title || actions ? (
        <header className="ho-section-head">
          {title ? <h2 className="ho-section-title">{title}</h2> : null}
          {hint ? <span className="ho-section-hint">{hint}</span> : null}
          {actions ? <span className="ho-section-actions">{actions}</span> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

// Stands in for the viewport atom on a Desktop that does not publish it.
const wide = atom(false);

/** Whether the window is too narrow for a list and a detail side by side. */
export function useNarrow(): boolean {
  return !!useValue<boolean>(host.state?.viewport?.narrow ?? wide);
}

/** True while the element is at least `min` px wide (false until it is measured). */
export function useAtLeast(ref: React.RefObject<HTMLElement | null>, min: number): boolean {
  const [wide, setWide] = React.useState(false);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setWide(el.getBoundingClientRect().width >= min);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [ref, min]);
  return wide;
}

/**
 * The line between two regions, dragged to resize the one before it. `target`
 * is that region: its size at the start of a drag plus the distance moved is
 * handed to `onSize`. The arrow keys move it too, and a double click (or
 * Enter) puts the default size back.
 */
export function Resizer({
  axis,
  label,
  target,
  onSize,
  onReset,
}: {
  axis: "x" | "y";
  label: string;
  target: React.RefObject<HTMLElement | null>;
  onSize: (px: number) => void;
  onReset: () => void;
}) {
  const [dragging, setDragging] = React.useState(false);
  const size = () => {
    const r = target.current?.getBoundingClientRect();
    return r ? (axis === "x" ? r.width : r.height) : 0;
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = axis === "x" ? e.clientX : e.clientY;
    const from = size();
    const move = (ev: PointerEvent) => onSize(Math.round(from + (axis === "x" ? ev.clientX : ev.clientY) - start));
    const stop = () => {
      setDragging(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    setDragging(true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const [less, more] = axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    if (e.key === less || e.key === more) onSize(Math.round(size() + (e.key === more ? 24 : -24)));
    else if (e.key === "Enter") onReset();
    else return;
    e.preventDefault();
  };
  return (
    <div
      className={cn("ho-resizer", `ho-resizer-${axis}`, dragging && "ho-resizer-on")}
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      title={`${label}: drag, or double-click to reset`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}

/**
 * Master and detail: the list on the left, the detail on the right once
 * something is open, with a line between them that drags to resize the list.
 * The list can be put away (`$layout.listHidden`) to give the detail the whole
 * width, and steps aside while the detail is full screen. In a narrow window the detail takes the list's place.
 */
export function Split({ list, detail, open }: { list: React.ReactNode; detail: React.ReactNode; open: boolean }) {
  const narrow = useNarrow();
  const { listWidth, listHidden } = useValue($layout);
  const full = useValue($fullScreen);
  const listRef = React.useRef<HTMLDivElement>(null);
  const beside = open && !narrow;
  const showList = !open || (!narrow && !listHidden && !full);
  return (
    <div className={cn("ho-split", open && "ho-split-open", narrow && "ho-split-narrow")}>
      {showList ? (
        <div className="ho-split-list" ref={listRef} style={beside && listWidth ? ({ "--ho-list-w": `${listWidth}px` } as React.CSSProperties) : undefined}>
          {list}
        </div>
      ) : null}
      {beside && showList ? (
        <Resizer
          axis="x"
          label="Resize the list"
          target={listRef}
          onSize={(px) => setLayout({ listWidth: Math.max(220, px) })}
          onReset={() => setLayout({ listWidth: null })}
        />
      ) : null}
      {open ? <div className="ho-split-detail">{detail}</div> : null}
    </div>
  );
}

// ── states ─────────────────────────────────────────────────────────────────

/** The centred loader of a body that has nothing to show yet. */
export function Busy({ label }: { label?: string }) {
  return (
    <div className="ho-center">
      <Loader type="lemniscate-bloom" label={label || "Loading"} />
    </div>
  );
}

/** An empty body: what is missing and what to do about it. */
export function Blank({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="ho-center">
      <EmptyState title={title} description={children} action={action} />
    </div>
  );
}

/** A failed request, read the same way everywhere (core/errors.ts). */
export function Fault({ error, onRetry, compact }: { error: ApiError; onRetry?: () => void; compact?: boolean }) {
  return (
    <div role="alert" className={cn("ho-fault", compact && "ho-fault-compact")}>
      <Codicon name="error" className="ho-fault-icon" />
      <div className="ho-fault-body">
        <div className="ho-fault-text">
          {error.text}
          {error.status ? <span className="ho-fault-status">{error.status}</span> : null}
        </div>
        {error.detail && error.detail !== error.text ? <div className="ho-fault-detail">{error.detail}</div> : null}
        {error.hint ? <div className="ho-fault-hint">{error.hint}</div> : null}
      </div>
      {onRetry ? (
        <Button variant="outline" size="xs" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}

// ── small pieces ───────────────────────────────────────────────────────────

/** One headline figure. `value` null draws a dash, never a zero that was not measured. */
export function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "bad" | "warn" }) {
  return (
    <div className="ho-stat">
      <div className="ho-stat-label">{label}</div>
      <div className={cn("ho-stat-value", tone && `ho-tone-${tone}`)}>{value ?? "—"}</div>
      {sub ? <div className="ho-stat-sub">{sub}</div> : null}
    </div>
  );
}

/** The colour of a span kind as a small square. */
export function KindDot({ kind }: { kind: Kind }) {
  return <span className="ho-kind-dot" style={{ background: KIND_COLOR[kind] }} aria-hidden="true" />;
}

/** A span kind: its colour and its name. */
export function KindTag({ kind }: { kind: Kind }) {
  return (
    <span className="ho-kind-tag">
      <KindDot kind={kind} />
      {kind.replace("_", " ")}
    </span>
  );
}

/** A status dot: ok, error, or still running. */
export function StateDot({ state, label }: { state: "ok" | "error" | "running" | "idle"; label?: string }) {
  return <span className={cn("ho-state-dot", `ho-state-${state}`)} role={label ? "img" : undefined} aria-label={label} />;
}

/** A raw identifier, shortened, with a copy button on hover. */
export function Id({ value, chars = 12, label }: { value: string; chars?: number; label?: string }) {
  return (
    <span className="ho-id">
      <span className="ho-mono" title={value}>
        {value.length > chars ? value.slice(0, chars) : value}
      </span>
      <CopyButton text={value} appearance="inline" showLabel={false} label={label || "Copy"} className="ho-id-copy" />
    </span>
  );
}

/** An icon-only button with a tooltip naming what it does. */
export function IconButton({
  codicon,
  label,
  onClick,
  active,
  disabled,
}: {
  codicon: string;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <Tip label={label}>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        className={active ? "ho-active" : undefined}
      >
        <Codicon name={codicon} />
      </Button>
    </Tip>
  );
}

/** A labelled dropdown over a short list of choices. */
export function Pick({
  value,
  onChange,
  options,
  label,
  width,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: React.ReactNode; disabled?: boolean }[];
  label: string;
  width?: number;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="xs" aria-label={label} style={width ? { width } : undefined}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A row of bars for a short series (the activity strip). */
export function Bars({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(1, ...values);
  return (
    <div className="ho-bars" role="img" aria-label={label}>
      {values.map((v, i) => (
        <span key={i} className={cn("ho-bar", v > 0 && "ho-bar-on")} style={{ height: `${v > 0 ? Math.max(8, (v / max) * 100) : 4}%` }} />
      ))}
    </div>
  );
}

/** Label and value pairs in a compact grid; entries with no value are left out. */
/** Label/value pairs in a grid; a `wide` item (a path, a URL) takes a whole row. */
export function Facts({ items }: { items: { label: string; value: React.ReactNode; wide?: boolean }[] }) {
  const shown = items.filter((i) => i.value != null && i.value !== "" && i.value !== false);
  if (!shown.length) return null;
  return (
    <dl className="ho-facts">
      {shown.map((i) => (
        <div key={i.label} className={i.wide ? "ho-fact ho-fact-wide" : "ho-fact"}>
          <dt>{i.label}</dt>
          <dd>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ── source picker ──────────────────────────────────────────────────────────

/**
 * Where the data comes from: the local store on this machine, or one of the
 * configured backends. Only readable destinations are listed (2.0 modes), a
 * badge marks one that is not read_write; a backend that cannot serve `need`
 * is listed but cannot be picked, with the reason beside it.
 */
export function SourcePicker({ need }: { need: Need }) {
  const { source, setSource, status } = useSourceInfo();
  const { local, usable, unusable } = readableSources(status, need);
  const options = [
    ...(local || source === LOCAL ? [{ value: LOCAL, label: local ? "Local store" : "Local store (not readable)", disabled: !local }] : []),
    ...usable.map((b) => ({ value: b.name, label: sourceLabel(b), disabled: false })),
    ...unusable.map((b) => ({ value: b.name, label: `${b.name} (${unusableReason(b, need)})`, disabled: true })),
  ];
  return <Pick value={source} onChange={setSource} options={options} label="Data source" width={168} />;
}
