// Pure helpers for the metrics views: the bucket shape the API answers
// (contract §6), totals per series, the units of the instruments the plugin
// emits, and how a canonical instrument name maps onto a source's catalogue.
// No React and no host import: both UIs (dashboard tab, Desktop plugin) use it.
import { metricOtlpName } from "./lib";

export type Buckets = {
  name: string;
  agg: string;
  bucketS: number;
  buckets: number[];
  series: Record<string, (number | null)[]>;
  points: number;
  cumulative?: boolean;
  instrument?: string;
};

// Units for the instruments the plugin emits, by OTLP name. The live store
// records the same names as the backends since #95; a Prometheus-style name
// (hermes_token_usage, hermes_tool_duration_sum) is normalised in unit().
export const UNITS: Record<string, string> = {
  "hermes.token.usage": "tokens",
  "hermes.cost.usage": "USD",
  "hermes.model.usage": "calls",
  "hermes.tool.duration": "ms",
  "hermes.approval.count": "approvals",
  "hermes.approval.duration": "ms",
  "hermes.message.count": "messages",
  "hermes.session.count": "sessions",
  "hermes.session.turns": "turns",
  "hermes.session.duration": "s",
  "hermes.prompt_cache.tokens": "tokens",
  "hermes.prompt_cache.observations": "observations",
  "hermes.api.error.count": "errors",
  "hermes.retry.count": "retries",
  "hermes.subagent.count": "runs",
  "hermes.subagent.duration": "ms",
  "hermes.skill.inferred": "hits",
  "gen_ai.client.token.usage": "tokens",
  "gen_ai.client.operation.duration": "s",
  "gen_ai.agent.token.usage": "tokens",
  "process.cpu.utilization": "ratio",
  "system.cpu.utilization": "ratio",
  "hw.gpu.utilization": "ratio",
  "hw.gpu.memory.usage": "bytes",
  "hw.power": "W",
};
export const GROUP_KEYS = ["", "model", "provider", "token_type", "tool_name", "choice", "status", "operation", "error_type"];

export function seriesTotal(b: Buckets | null, label?: string): number {
  if (!b) return 0;
  const keys = label ? [label] : Object.keys(b.series);
  let t = 0;
  for (const k of keys) for (const v of b.series[k] || []) if (v != null) t += v;
  return t;
}

export function totalsByLabel(b: Buckets | null): { label: string; value: number }[] {
  if (!b) return [];
  return Object.keys(b.series)
    .map((label) => ({ label, value: seriesTotal(b, label) }))
    .sort((x, y) => y.value - x.value);
}

// Average of the per-bucket averages weighted by count is unavailable from
// buckets alone; for "avg" panels the server already averaged per bucket, so
// the panel shows the mean of buckets that have data.
export function meanByLabel(b: Buckets | null): { label: string; value: number }[] {
  if (!b) return [];
  return Object.keys(b.series)
    .map((label) => {
      const vals = (b.series[label] || []).filter((v): v is number => v != null);
      return { label, value: vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : 0 };
    })
    .sort((x, y) => y.value - x.value);
}

export function rangeLabel(r: { label: string; bucket: number }): string {
  const b = r.bucket >= 3600 ? `${r.bucket / 3600}h` : r.bucket >= 60 ? `${r.bucket / 60}m` : `${r.bucket}s`;
  return `last ${r.label} · ${b} buckets`;
}

/** The name to query for a canonical instrument, from the source's catalogue
 *  (contract §6). A histogram lands on a backend as ``_sum`` / ``_count`` (and
 *  ``_bucket``) streams; ``prefer`` picks the one the panel wants. */
export function resolveInstrument(names: { name: string; otlp_name?: string }[], otlp: string, prefer?: string): string | null {
  const all = new Set(names.map((n) => n.name));
  // SigNoz spells a histogram's parts "<name>.sum" / "<name>.count": both
  // exist together, which tells them from a real ".count" instrument.
  const canonical = (n: string) => {
    const m = /^(.*)\.(sum|count)$/.exec(n);
    if (m && all.has(`${m[1]}.sum`) && all.has(`${m[1]}.count`)) return m[1];
    return metricOtlpName(n);
  };
  const matches = names.filter((n) => n.otlp_name === otlp || n.name === otlp || canonical(n.name) === otlp).map((n) => n.name);
  if (!matches.length) return null;
  if (prefer) {
    // "_count" also matches SigNoz's dotted "hermes.tool.duration.count"
    const hit = matches.find((n) => n.endsWith(prefer) || n.endsWith(prefer.replace("_", ".")));
    if (hit) return hit;
  }
  // The bare name first (the live store, Uptrace), then any spelling.
  return matches.find((n) => n === otlp) || matches.find((n) => !/[_.](sum|count|bucket|total)$/.test(n)) || matches[0];
}

/** The unit of an instrument, whichever spelling the source uses. */
export function unitOf(name: string): string {
  return UNITS[name] || UNITS[metricOtlpName(name)] || "";
}
