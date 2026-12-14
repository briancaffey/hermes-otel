// The trace search's controls: the common fields in one toolbar row, the
// rare ones in a "Filters" popover, and every field that narrows the search
// as a removable chip underneath. The selected source's filter support
// (contract §1) marks each field it filters after the fact or ignores.
import * as React from "react";
import {
  Badge,
  Button,
  Codicon,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SearchField,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  cn,
} from "@hermes/plugin-sdk";

import { KINDS, LOOKBACKS, activeTraceFilters, clearTraceFilter, clearedFilters, fieldSupport, type FilterSupport, type TraceFilters } from "../../core/params";

import type { SourceInfo } from "../data";
import { openTrace } from "../state";
import { Pick, Toolbar } from "../ui";

import { Field, SupportTip, TextField, ignored, useDraft } from "./fields";

/** The fields the popover holds; the toolbar shows the others. */
const POPOVER_FIELDS: (keyof TraceFilters)[] = ["tool", "model", "session", "minDurationMs", "traceId", "q", "service", "rootsOnly"];

const ANY = "any";
const STATUS_OPTIONS = [
  { id: ANY, label: "Any" },
  { id: "ok", label: "OK" },
  { id: "error", label: "Errors" },
];

function rawQueryLabel(status: any): string {
  const lang: string = status?.query_lang_label || "";
  if (!lang) return "Native query";
  return /filter$/i.test(lang.trim()) ? lang : `${lang} query`;
}

/** The rare fields, and opening a trace by its id. */
function MoreFilters({ filters, set, info }: { filters: TraceFilters; set: (k: keyof TraceFilters, v: any) => void; info: SourceInfo }) {
  const sup = (k: keyof TraceFilters) => fieldSupport(info.filters, k);
  const backend = !info.isLocal;
  const [traceId, setTraceId] = React.useState("");
  const open = () => {
    const id = traceId.trim();
    if (id) openTrace(id, null, info.source);
  };
  const service = info.status?.default_service ? `any (adapter default ${info.status.default_service})` : "any";
  return (
    <div className="ho-tf-pop">
      <Field label="Tool" support={sup("tool")}>
        <TextField label="Tool" value={filters.tool} onCommit={(v) => set("tool", v)} placeholder="terminal" disabled={sup("tool") === "none"} />
      </Field>
      <Field label="Model" support={sup("model")}>
        <TextField
          label="Model"
          value={filters.model}
          onCommit={(v) => set("model", v)}
          placeholder={backend ? "exact model name" : "part of the name"}
          disabled={sup("model") === "none"}
        />
      </Field>
      <Field label="Session" support={sup("session")}>
        <TextField
          label="Session"
          value={filters.session}
          onCommit={(v) => set("session", v)}
          placeholder="20260920_0814…"
          disabled={sup("session") === "none"}
        />
      </Field>
      <Field label="Minimum duration (ms)" support={sup("minDurationMs")}>
        <TextField
          label="Minimum duration (ms)"
          type="number"
          value={filters.minDurationMs}
          onCommit={(v) => set("minDurationMs", v)}
          placeholder="0"
          disabled={sup("minDurationMs") === "none"}
        />
      </Field>
      {backend ? (
        <>
          <Field label={rawQueryLabel(info.status)} support={sup("q")}>
            <TextField
              label={rawQueryLabel(info.status)}
              value={filters.q}
              onCommit={(v) => set("q", v)}
              placeholder={info.status?.raw_placeholder || ""}
              disabled={sup("q") === "none"}
            />
          </Field>
          <Field label="Service" support={sup("service")}>
            <TextField label="Service" value={filters.service} onCommit={(v) => set("service", v)} placeholder={service} disabled={sup("service") === "none"} />
          </Field>
          <label className="ho-inline-toggle ho-tf-wide">
            <Switch size="xs" checked={filters.rootsOnly} onCheckedChange={(on: boolean) => set("rootsOnly", on)} aria-label="Roots only" />
            Whole turns only (roots)
            {sup("rootsOnly") === "client" ? <span className="ho-tf-note">after fetch</span> : null}
          </label>
        </>
      ) : null}
      <div className="ho-tf-field ho-tf-wide">
        <span className="ho-tf-label">Open a trace by id</span>
        <span className="ho-tf-open">
          <Input
            size="xs"
            value={traceId}
            placeholder="trace id"
            aria-label="Trace id"
            className="ho-mono"
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTraceId(e.target.value)}
            onKeyDown={(e: React.KeyboardEvent) => {
              if (e.key === "Enter") open();
            }}
          />
          <Button variant="secondary" size="xs" onClick={open} disabled={!traceId.trim()}>
            Open
          </Button>
        </span>
      </div>
    </div>
  );
}

export function FilterBar({ filters, onChange, info }: { filters: TraceFilters; onChange: (f: TraceFilters) => void; info: SourceInfo }) {
  const support: FilterSupport | null = info.filters;
  const sup = (k: keyof TraceFilters) => fieldSupport(support, k);
  const set = (k: keyof TraceFilters, v: any) => onChange({ ...filters, [k]: v });
  const active = activeTraceFilters(filters, !info.isLocal);
  const inPopover = active.filter((a) => POPOVER_FIELDS.includes(a.key)).length;
  const text = useDraft(filters.text, (v) => set("text", v));
  const textOff = sup("text") === "none";

  return (
    <>
      <Toolbar className="ho-tf-toolbar">
        <span className="ho-tf-search">
          <SearchField
            value={text.draft}
            onChange={text.setDraft}
            onKeyDown={(e: React.KeyboardEvent) => {
              if (e.key === "Enter") text.flush();
            }}
            onClear={() => set("text", "")}
            placeholder={textOff ? "Text search: this source ignores it" : info.isLocal ? "Search attributes" : "Search the prompt"}
            aria-label="Search text"
          />
        </span>
        <SupportTip support={sup("status")}>
          <span>
            <SegmentedControl
              options={STATUS_OPTIONS}
              value={filters.status || ANY}
              onChange={(id: string) => set("status", id === ANY ? "" : id)}
              disabled={sup("status") === "none"}
              sizing="content"
            />
          </span>
        </SupportTip>
        <SupportTip support={sup("kind")}>
          <span>
            <Select value={filters.kind || ANY} onValueChange={(v: string) => set("kind", v === ANY ? "" : v)} disabled={sup("kind") === "none"}>
              <SelectTrigger size="xs" aria-label="Span kind" className="ho-tf-kind">
                <SelectValue placeholder="Kind" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>Any kind</SelectItem>
                {KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {k.replace("_", " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </span>
        </SupportTip>
        <Pick
          value={String(filters.lookback)}
          onChange={(v) => set("lookback", Number(v))}
          options={LOOKBACKS.map((l) => ({ value: String(l.hours), label: `Last ${l.label}` }))}
          label="Lookback"
          width={96}
        />
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="xs" aria-label={inPopover ? `More filters, ${inPopover} set` : "More filters"}>
              <Codicon name="filter" />
              Filters
              {inPopover ? (
                <Badge variant="default" size="xs">
                  {inPopover}
                </Badge>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="ho-tf-popover">
            <MoreFilters filters={filters} set={set} info={info} />
          </PopoverContent>
        </Popover>
      </Toolbar>
      {active.length ? (
        <div className="ho-tf-chips" aria-label="Active filters">
          {active.map((a) => (
            <span key={a.key} className={cn("ho-tf-chip", ignored(sup(a.key)) && "ho-tf-chip-off")}>
              <span className={a.key === "session" || a.key === "traceId" || a.key === "q" ? "ho-mono" : undefined}>{a.label}</span>
              {sup(a.key) === "none" ? (
                <span className="ho-tf-note">ignored</span>
              ) : sup(a.key) === "client" ? (
                <span className="ho-tf-note">after fetch</span>
              ) : null}
              <button type="button" className="ho-tf-chip-x" aria-label={`Remove ${a.label}`} onClick={() => onChange(clearTraceFilter(filters, a.key))}>
                <Codicon name="close" />
              </button>
            </span>
          ))}
          <Button variant="text" size="xs" onClick={() => onChange(clearedFilters(filters))}>
            Clear filters
          </Button>
        </div>
      ) : null}
    </>
  );
}
