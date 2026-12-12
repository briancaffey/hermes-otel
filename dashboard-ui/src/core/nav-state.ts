// The view state both UIs keep (the dashboard in its URL, the Desktop plugin
// in memory): one flat record of strings, so a filter set can round-trip
// through a link.
export type NavState = {
  tab?: string;
  source?: string;
  trace?: string;
  session?: string;
  view?: string;
  // Traces tab search bar (#281)
  status?: string;
  kind?: string;
  tool?: string;
  model?: string;
  mindur?: string;
  text?: string;
  q?: string;
  service?: string;
  roots?: string; // "0" = roots only off
  lookback?: string;
  before?: string; // keyset cursor, unix ns (traces and logs)
  // Logs tab filters and paging (#186)
  level?: string;
  logger?: string;
  events?: string; // "1" = events only (logs.events)
  event?: string; // one event name
  center?: string; // context window centre, unix ns
  win?: string; // context window half-width, seconds
  size?: string;
  // Metrics tab (#284)
  range?: string;
  inst?: string;
  group?: string;
  agg?: string;
};
