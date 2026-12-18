// Why a source cannot list traces right now, read the same way by Traces and
// Sessions: the status is still loading or failed, the local store is off, no
// backend is configured, or the selected one cannot serve traces.
import * as React from "react";

import { unusableReason } from "../../core/sources";

import type { SourceInfo } from "../data";
import { Blank, Busy, Fault } from "../ui";

/** What to draw instead of the list, or null when the source can be searched. */
export function sourceNotice(info: SourceInfo, liveStatus: any): React.ReactNode | null {
  if (info.isLocal) {
    if (liveStatus?.live !== false) return null;
    return (
      <Blank title="The local store is off">
        {liveStatus.reason || "Set local_store.enabled: true in hermes_otel.yaml (it is on by default), then run a turn."}
        {liveStatus.path ? <div className="ho-mono">{liveStatus.path}</div> : null}
      </Blank>
    );
  }
  if (!info.status) return info.error ? <Fault error={info.error} /> : <Busy />;
  if (!info.status.configured) {
    const types = (info.status.queryable_types || []).join(", ");
    return (
      <Blank title="No trace backend configured">
        {info.status.reason || "No queryable trace backend is configured."} The local store needs no backend. Add a backend of a queryable type to browse older
        traces here{types ? <span className="ho-mono">: {types}</span> : null}.
      </Blank>
    );
  }
  if (info.backend && !info.serves("traces")) {
    return <Blank title={`${info.backend.name} cannot serve traces`}>{unusableReason(info.backend, "traces")}</Blank>;
  }
  return null;
}
