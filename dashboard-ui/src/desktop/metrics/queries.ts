// The Metrics view's data: the instrument catalogue, the overview panels and
// the explorer's one query. Every bucket is computed by the server (local store
// or backend); nothing is aggregated here. No query keeps the previous answer
// while a new key loads: figures from another range or instrument would be
// shown under the wrong label.
import { useQuery, useValue } from "@hermes/plugin-sdk";

import type { MetricName } from "../../core/api";
import { PANEL_QUERIES, panelRequest, type Buckets, type PanelData, type PanelKey } from "../../core/metrics-lib";
import type { ExplorerState } from "../../core/params";

import { useScope } from "../data";
import { client } from "../host";
import { $paused } from "../state";

// Every refresh asks one query per panel, so metrics refresh on a slow beat
// whatever the source, as the dashboard tab does.
const POLL_MS = 30_000;

export function useMetricPoll(): number | false {
  return useValue($paused) ? false : POLL_MS;
}

type Range = ExplorerState["range"];

/** Every instrument the source recorded in the range. */
export function useMetricNames(source: string, range: Range, enabled: boolean) {
  const scope = useScope();
  return useQuery<MetricName[]>({
    queryKey: [...scope, "metric-names", source, range.hours],
    queryFn: () => client.metricNames(source, range.hours),
    enabled,
    refetchInterval: useMetricPoll(),
    staleTime: 0,
    retry: 1,
  });
}

export type Overview = { data: PanelData; errors: Partial<Record<PanelKey, unknown>> };

/**
 * The overview panels' buckets, one request per panel. A panel that fails
 * keeps its error and the others still draw; an instrument the source never
 * recorded is null.
 */
export function useOverview(source: string, range: Range, names: MetricName[] | undefined, isLocal: boolean) {
  const scope = useScope();
  const catalogue = (names || []).map((n) => n.name).join(",");
  return useQuery<Overview>({
    queryKey: [...scope, "metric-overview", source, range.hours, range.bucket, catalogue],
    queryFn: async () => {
      const out: Overview = { data: {}, errors: {} };
      await Promise.all(
        PANEL_QUERIES.map(async (def) => {
          const req = panelRequest(names || [], def, isLocal);
          out.data[def.key] = null;
          if (!req) return;
          try {
            out.data[def.key] = await client.metricQuery(source, { ...req, lookbackHours: range.hours, bucketS: range.bucket });
          } catch (e) {
            out.errors[def.key] = e;
          }
        })
      );
      return out;
    },
    enabled: !!names && names.length > 0,
    refetchInterval: useMetricPoll(),
    staleTime: 0,
    retry: false,
  });
}

/** The explorer's query: the chosen instrument, aggregation and grouping over the range. */
export function useExplore(source: string, ex: ExplorerState) {
  const scope = useScope();
  return useQuery<Buckets>({
    queryKey: [...scope, "metric-explore", source, ex.range.hours, ex.range.bucket, ex.instrument, ex.groupBy, ex.agg],
    queryFn: () =>
      client.metricQuery(source, { name: ex.instrument, agg: ex.agg, groupBy: ex.groupBy, lookbackHours: ex.range.hours, bucketS: ex.range.bucket }),
    enabled: !!ex.instrument,
    refetchInterval: useMetricPoll(),
    staleTime: 0,
    retry: 1,
  });
}
