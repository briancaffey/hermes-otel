// The Metrics view's explorer: any instrument the source recorded, with the
// aggregation and grouping the person picks, as a chart and totals by label.
// The choice lives in the `$explorer` store, so it survives switching views.
import * as React from "react";
import { Input, SegmentedControl, useValue } from "@hermes/plugin-sdk";

import type { MetricName } from "../../core/api";
import { fmtAxis } from "../../core/charts";
import { fmtInt, metricOtlpName } from "../../core/lib";
import { GROUP_KEYS, breakdown, explorerSummary, instrumentLabel, labelName, unitOf } from "../../core/metrics-lib";
import { AGGS } from "../../core/params";

import { BarList } from "../charts";
import { fault } from "../data";
import { $explorer } from "../state";
import { Blank, Busy, Fault, Pick, Section } from "../ui";

import { SeriesChart } from "./overview";
import { useExplore } from "./queries";

// Radix refuses an empty item value, so "no grouping" travels as this.
const NO_GROUP = "(none)";

function setExplorer(patch: Partial<ReturnType<typeof $explorer.get>>): void {
  $explorer.set({ ...$explorer.get(), ...patch });
}

/** Group by a known attribute, or type any other one (applied on Enter or when the field loses focus). */
function GroupBy({ value }: { value: string }) {
  const custom = !GROUP_KEYS.includes(value);
  const [draft, setDraft] = React.useState(custom ? value : "");
  const commit = () => {
    const next = draft.trim();
    if (next && next !== value) setExplorer({ groupBy: next });
  };
  const options = [
    ...GROUP_KEYS.map((k) => ({ value: k || NO_GROUP, label: k ? `by ${k}` : "no grouping" })),
    ...(custom && value ? [{ value, label: `by ${value}` }] : []),
  ];
  return (
    <>
      <Pick
        value={value || NO_GROUP}
        onChange={(v) => {
          setDraft("");
          setExplorer({ groupBy: v === NO_GROUP ? "" : v });
        }}
        options={options}
        label="Group by"
        width={150}
      />
      <Input
        size="xs"
        value={draft}
        placeholder="or any attribute"
        aria-label="Group by any attribute"
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && commit()}
        onBlur={commit}
        className="ho-metric-attr"
      />
    </>
  );
}

export function Explorer({ source, names }: { source: string; names: MetricName[] }) {
  const ex = useValue($explorer);
  const q = useExplore(source, ex);
  const picked = names.find((n) => n.name === ex.instrument) || null;
  const otlp = picked?.otlp_name || (ex.instrument ? metricOtlpName(ex.instrument) : "");
  const unit = unitOf(otlp || ex.instrument);
  const mode = ex.agg === "avg" ? "mean" : "total";
  const fmt = mode === "mean" ? fmtAxis : (n: number) => fmtInt(Math.round(n));
  const error = fault(q.error);
  const b = q.data;

  return (
    <div className="ho-metric-explorer">
      <div className="ho-metric-controls">
        <Pick
          value={ex.instrument}
          onChange={(v) => setExplorer({ instrument: v })}
          options={names.map((n) => ({ value: n.name, label: instrumentLabel(n) }))}
          label="Pick an instrument"
          width={260}
        />
        <SegmentedControl
          options={AGGS.map((a) => ({ id: a, label: a }))}
          value={ex.agg}
          onChange={(agg: string) => setExplorer({ agg })}
          sizing="content"
          aria-label="Aggregation"
        />
        <GroupBy key={ex.groupBy} value={ex.groupBy} />
      </div>

      {!ex.instrument ? (
        <Blank title="Pick an instrument">
          {names.length} instrument{names.length === 1 ? "" : "s"} recorded in this range. Choose one, then an aggregation and an attribute to group by; the
          buckets are computed by the server.
        </Blank>
      ) : (
        <Section
          title={ex.instrument}
          hint={
            <>
              {otlp && otlp !== ex.instrument ? <span className="ho-mono">{otlp}</span> : null}
              {unit ? <span> · {unit}</span> : null}
            </>
          }
          className="ho-metric-result"
        >
          {error ? (
            <Fault error={error} compact onRetry={() => void q.refetch()} />
          ) : q.isLoading || !b ? (
            <Busy />
          ) : !Object.keys(b.series).length ? (
            <div className="ho-chart-note">
              {b.note || `Nothing recorded for ${ex.instrument} in this range. Widen the range, or pick another aggregation.`}
            </div>
          ) : (
            <>
              <div className="ho-chart-note">{explorerSummary(b, ex.instrument)}</div>
              <SeriesChart b={b} title={ex.instrument} fmt={fmt} mode={mode} unit={unit} />
              <h3 className="ho-metric-title ho-metric-subhead">{mode === "mean" ? "Mean by label" : "Totals by label"}</h3>
              <BarList
                rows={breakdown(b, mode).map((r) => ({ ...r, label: labelName(r.label) }))}
                fmt={fmt}
                label={`${ex.instrument} ${mode === "mean" ? "mean" : "total"} by label${unit ? `, in ${unit}` : ""}`}
              />
            </>
          )}
        </Section>
      )}
    </div>
  );
}
