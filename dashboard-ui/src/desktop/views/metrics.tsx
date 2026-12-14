// Metrics: what the agent has used over a time range, from the local store or a
// backend that serves metrics. The dashboard shows the curated panels (tokens,
// cost, calls, tool durations, approvals, host utilisation); the explorer
// opens any instrument the source recorded. The server computes every bucket.
import * as React from "react";
import { SegmentedControl, useValue } from "@hermes/plugin-sdk";

import { metricSources, metricsQueryable, rangeLabel } from "../../core/metrics-lib";
import { RANGES } from "../../core/params";
import { unusableReason } from "../../core/sources";

import { fault, useSourceInfo } from "../data";
import { Explorer } from "../metrics/explorer";
import { Headlines, PanelGrid } from "../metrics/overview";
import { useMetricNames, useOverview } from "../metrics/queries";
import { $explorer } from "../state";
import { Blank, Busy, Fault, Spacer, Toolbar } from "../ui";

type Mode = "dashboard" | "explorer";

export function MetricsView() {
  const info = useSourceInfo();
  const ex = useValue($explorer);
  // An instrument already chosen (from an earlier visit) opens the explorer.
  const [mode, setMode] = React.useState<Mode>(() => ($explorer.get().instrument ? "explorer" : "dashboard"));
  const queryable = metricsQueryable(info.status, info.source, info.isLocal);
  const names = useMetricNames(info.source, ex.range, queryable);
  const overview = useOverview(info.source, ex.range, names.data, info.isLocal);
  const count = names.data?.length;

  const toolbar = (
    <Toolbar className="ho-metric-toolbar">
      <SegmentedControl
        options={RANGES.map((r) => ({ id: String(r.hours), label: r.label }))}
        value={String(ex.range.hours)}
        onChange={(id: string) => $explorer.set({ ...$explorer.get(), range: RANGES.find((r) => String(r.hours) === id) || RANGES[1] })}
        sizing="content"
        aria-label="Time range"
      />
      <span className="ho-muted">{rangeLabel(ex.range)}</span>
      <Spacer />
      {count != null ? (
        <span className="ho-muted">
          {count} instrument{count === 1 ? "" : "s"}
          {info.isLocal ? " in the store" : " in this range"}
        </span>
      ) : null}
      <SegmentedControl
        options={[
          { id: "dashboard", label: "Dashboard" },
          { id: "explorer", label: "Explorer" },
        ]}
        value={mode}
        onChange={(id: Mode) => setMode(id)}
        sizing="content"
        aria-label="Metrics view"
      />
    </Toolbar>
  );

  // A backend's abilities come from /status: until it answers, nothing can be said.
  if (!info.isLocal && !info.status) {
    return (
      <>
        {toolbar}
        {info.error ? <Fault error={info.error} /> : <Busy />}
      </>
    );
  }

  if (!queryable) {
    const others = metricSources(info.status);
    const reason = info.backend ? unusableReason(info.backend, "metrics") : null;
    return (
      <>
        {toolbar}
        <Blank title="This backend does not serve metrics">
          {reason ? `${info.source} ${reason}. ` : ""}
          Pick the Local store{others.length ? ` or one of: ${others.join(", ")}` : ", or configure a backend whose adapter serves metrics"} in the data source
          menu.
        </Blank>
      </>
    );
  }

  const namesError = fault(names.error);
  let body: React.ReactNode;
  if (namesError) body = <Fault error={namesError} onRetry={() => void names.refetch()} />;
  else if (names.isLoading || !names.data) body = <Busy />;
  else if (names.data.length === 0)
    body = (
      <Blank title="No metrics recorded in this range">
        Run a Hermes turn, or pick a longer range. Token usage, cost, tool durations and approvals appear here as they are recorded.
      </Blank>
    );
  else if (mode === "explorer") body = <Explorer source={info.source} names={names.data} />;
  else
    body = (
      <>
        <Headlines overview={overview.data} isLocal={info.isLocal} />
        <PanelGrid overview={overview.data} loading={overview.isLoading} isLocal={info.isLocal} bucketS={ex.range.bucket} />
      </>
    );

  return (
    <>
      {toolbar}
      <div className="ho-scroll ho-metrics">{body}</div>
    </>
  );
}
