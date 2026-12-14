// The Logs tab: the log lines recorded during this trace (searched in the
// trace's own window, core/api.ts `traceLogs`), narrowed to the selected span
// when the lines carry span ids.
import * as React from "react";
import { SegmentedControl, useQuery } from "@hermes/plugin-sdk";

import { LOCAL } from "../../core/params";
import { backendUsable } from "../../core/sources";
import type { LogRec } from "../../core/logs-lib";

import { fault, useScope, useSourceInfo } from "../data";
import { client } from "../host";
import { LogLines } from "../logs/lines";
import { showLogsFor } from "../state";
import { Blank, Busy, Fault } from "../ui";

type Scope = "span" | "trace";

export function LogsTab({ source, traceId, spanId, windowNs }: { source: string; traceId: string; spanId: string; windowNs: [number, number] }) {
  const scope = useScope();
  const { backends, status } = useSourceInfo();
  const backend = backends.find((b) => b.name === source);
  const serves = source === LOCAL || (!!backend && backendUsable(backend, "logs"));
  const q = useQuery<LogRec[]>({
    queryKey: [...scope, "trace-logs", source, traceId, windowNs[0], windowNs[1]],
    queryFn: () => client.traceLogs(source, traceId, windowNs),
    enabled: serves,
    staleTime: 30_000,
    retry: 1,
  });
  const [which, setWhich] = React.useState<Scope>("span");

  // Until /status answers, whether the backend serves logs is not known yet.
  if (!serves && !status) return <Busy />;
  if (!serves) {
    return <Blank title="No logs from this backend">{source} is not set up to serve log records. The local store keeps the log lines of recent turns.</Blank>;
  }
  const error = fault(q.error);
  if (error) return <Fault error={error} onRetry={() => void q.refetch()} compact />;
  if (q.isLoading) return <Busy />;
  const all = q.data || [];
  const tagged = all.some((l) => !!l.span_id);
  const lines = tagged && which === "span" ? all.filter((l) => l.span_id === spanId) : all;

  return (
    <div className="ho-insp-logs">
      <div className="ho-insp-logs-bar">
        {tagged ? (
          <SegmentedControl
            options={[
              { id: "span", label: "This span" },
              { id: "trace", label: "Whole trace" },
            ]}
            value={which}
            onChange={(id: Scope) => setWhich(id)}
            sizing="content"
          />
        ) : null}
        <span className="ho-muted">
          {lines.length} line{lines.length === 1 ? "" : "s"}
          {tagged && which === "span" ? ` of ${all.length} in this trace` : all.length && !tagged ? ", the whole trace (these lines carry no span id)" : ""}
        </span>
        <span className="ho-spacer" />
        <button type="button" className="ho-link" onClick={() => showLogsFor({ traceId })}>
          Open in Logs
        </button>
      </div>
      {lines.length ? (
        <LogLines logs={lines} compact />
      ) : (
        <Blank title={all.length ? "No log lines from this span" : "No log lines carry this trace id"}>
          {all.length ? "Switch to the whole trace to see the lines recorded by other spans." : null}
        </Blank>
      )}
    </div>
  );
}
