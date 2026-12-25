// Traces: a search over the turns of the selected source, the local store or a
// configured backend. The filters live in `$traceFilters`, so other surfaces
// can narrow the list (a session's "Show in Traces"); opening a turn shows its
// trace beside the list.
import * as React from "react";
import { Button, useValue } from "@hermes/plugin-sdk";

import { isMcpTraffic } from "../../core/lib";
import { activeTraceFilters, clearedFilters } from "../../core/params";

import { useLiveStatus, useSourceInfo } from "../data";
import { TraceInspector } from "../inspector";
import { TurnRow } from "../rows";
import { $openTrace, $prefs, $traceFilters, closeTrace, openTrace } from "../state";
import { FilterBar } from "../traces/filters";
import { SearchFooter } from "../traces/footer";
import { sourceNotice } from "../traces/notice";
import { useTraceSearch, type TraceSearch } from "../traces/search";
import { Blank, Busy, Fault, Split } from "../ui";

/** The body when the page has no rows: why, and the one step that helps. */
function Empty({ search, isLocal, hiddenPings, narrowed }: { search: TraceSearch; isLocal: boolean; hiddenPings: number; narrowed: boolean }) {
  const back = (
    <Button variant="outline" size="xs" onClick={search.newer}>
      Back to the newer page
    </Button>
  );
  if (search.before) return <Blank title="No older traces" action={back} />;
  if (hiddenPings) {
    return (
      <Blank title="Only MCP connection traffic matched">{`${hiddenPings} MCP ping${hiddenPings === 1 ? "" : "s"} and handshake${hiddenPings === 1 ? "" : "s"} hidden: show them with the MCP traffic switch below.`}</Blank>
    );
  }
  if (isLocal && !narrowed) {
    return <Blank title="No traces yet">Run a Hermes turn. Each turn appears here as a trace you can open into its spans. No backend needed.</Blank>;
  }
  return (
    <Blank
      title="Nothing matched"
      action={
        <Button variant="outline" size="xs" onClick={() => $traceFilters.set(clearedFilters($traceFilters.get()))}>
          Clear filters
        </Button>
      }
    >
      Widen the lookback or clear a filter.
    </Blank>
  );
}

export function TracesView() {
  const info = useSourceInfo();
  const live = useLiveStatus();
  const filters = useValue($traceFilters);
  const open = useValue($openTrace);
  const { showPings } = useValue($prefs);
  const notice = sourceNotice(info, live.data);
  const search = useTraceSearch({ filters, source: info.source, isLocal: info.isLocal, enabled: !notice });

  const rows = search.page?.rows || [];
  const shown = showPings ? rows : rows.filter((t) => !isMcpTraffic(t.rootName, t.error));
  const hiddenPings = rows.length - shown.length;

  let body: React.ReactNode;
  if (notice) body = notice;
  else if (search.loading) body = <Busy />;
  else if (!shown.length)
    body = search.error ? null : (
      <Empty search={search} isLocal={info.isLocal} hiddenPings={hiddenPings} narrowed={activeTraceFilters(filters, !info.isLocal).length > 0} />
    );
  else {
    body = (
      <div className="ho-rows">
        {shown.map((row) => (
          <TurnRow key={row.traceId} row={row} compact={!!open} selected={open?.traceId === row.traceId} onOpen={(r) => openTrace(r.traceId, r, info.source)} />
        ))}
      </div>
    );
  }

  const list = (
    <>
      <FilterBar filters={filters} onChange={(f) => $traceFilters.set(f)} info={info} />
      {info.error && !notice ? <Fault error={info.error} /> : null}
      {search.error && !notice ? <Fault error={search.error} onRetry={() => void search.refetch()} /> : null}
      {body}
      {notice || search.loading ? null : (
        <SearchFooter
          search={search}
          shown={shown}
          hiddenPings={hiddenPings}
          filters={filters}
          isLocal={info.isLocal}
          backendName={info.backend?.name || null}
        />
      )}
    </>
  );

  return (
    <Split
      open={!!open}
      list={list}
      detail={open ? <TraceInspector traceId={open.traceId} row={open.row} source={open.source} onClose={closeTrace} /> : null}
    />
  );
}
