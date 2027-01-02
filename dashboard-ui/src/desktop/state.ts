// What the plugin's surfaces are showing, as small stores every surface can
// read (`useValue($view)`) and change through the actions below. The page, the
// chat pane, the status-bar item and the command palette all go through these,
// so "open this trace" means the same thing wherever it is asked.
import { atom, computed } from "@hermes/plugin-sdk";

import { isMcpTraffic, type TraceRow } from "../core/lib";
import type { ValueView } from "../core/values";
import { DEFAULT_FILTERS, DEFAULT_LOG_FILTERS, LOCAL, RANGES, rangeFor, type ExplorerState, type LogFilters, type TraceFilters } from "../core/params";

import type { AgentTarget } from "./agents";
import { holdAgent, openPage, persisted } from "./host";

export const VIEWS = [
  { id: "live", label: "Live", codicon: "pulse" },
  { id: "theater", label: "Theater", codicon: "play-circle" },
  { id: "traces", label: "Traces", codicon: "list-tree" },
  { id: "sessions", label: "Sessions", codicon: "comment-discussion" },
  { id: "metrics", label: "Metrics", codicon: "graph-line" },
  { id: "logs", label: "Logs", codicon: "output" },
  { id: "setup", label: "Setup", codicon: "settings-gear" },
  { id: "about", label: "About", codicon: "info" },
] as const;
export type ViewId = (typeof VIEWS)[number]["id"];

/** Preferences, kept across restarts (Settings → Plugins → OpenTelemetry edits them). */
export type Prefs = {
  /** Seconds between refreshes of the live views. */
  pollSeconds: number;
  /** Show the MCP connection traffic (pings, handshakes, tool listings) Hermes sends between turns. */
  showPings: boolean;
  /** While the traffic is hidden, hide the requests that failed too. Off: a failed one stays in the lists. */
  hideFailedMcp: boolean;
  /** The view the page opens on; "last" reopens the one that was showing. */
  startView: ViewId | "last";
  /** Show the status-bar item. */
  statusItem: boolean;
  /** Let the page be held on a chosen agent. Off: it follows the chat in focus, as every Desktop plugin does. */
  agentPicker: boolean;
  /** What the header says beside a pinned agent's name: nothing, a pin, or a word. */
  agentLabel: "name" | "icon" | "words";
  /** Show the Telemetry pane beside a chat. */
  chatPane: boolean;
  /** What the chat pane shows: the chat's totals and turns, or its newest turn drawn as it runs. */
  paneView: "summary" | "live";
  /** Draw the buttons the agent puts in a chat message to open this page. */
  chatLinks: boolean;
  /** The context line over a trace's waterfall: in thousands of tokens, in exact tokens, or not drawn. */
  contextChart: "k" | "tokens" | "off";
  /** How tall a waterfall's span rows are: the usual height, or shorter rows that fit more of a long trace. */
  rowDensity: "regular" | "dense";
};
export const DEFAULT_PREFS: Prefs = {
  pollSeconds: 3,
  showPings: false,
  hideFailedMcp: true,
  startView: "last",
  statusItem: true,
  agentPicker: false,
  agentLabel: "icon",
  chatPane: true,
  paneView: "summary",
  chatLinks: true,
  contextChart: "k",
  rowDensity: "regular",
};
export const POLL_CHOICES = [2, 3, 5, 10, 30];

export const $prefs = persisted<Prefs>("prefs", DEFAULT_PREFS);
export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]): void {
  $prefs.set({ ...$prefs.get(), [key]: value });
}

/** How the page divides its room, kept across restarts. `null` sizes are the defaults in the stylesheet. */
export type Layout = {
  /** Width in px of the list beside an open detail. */
  listWidth: number | null;
  /** The list is put away while a detail is open. */
  listHidden: boolean;
  /** The most height in px the inspector's waterfall may take. */
  waterfallHeight: number | null;
  /** The waterfall is put away, leaving the span's place in the trace as a path. */
  waterfallHidden: boolean;
  /** Width in px of the waterfall when it sits beside the span (a wide inspector). */
  waterfallWidth: number | null;
  /** The inspector shows the turn's full figures rather than one line of them. */
  turnFacts: boolean;
};
export const DEFAULT_LAYOUT: Layout = {
  listWidth: null,
  listHidden: false,
  waterfallHeight: null,
  waterfallHidden: false,
  waterfallWidth: null,
  turnFacts: false,
};
export const $layout = persisted<Layout>("layout", DEFAULT_LAYOUT);
/** The open trace takes the whole page: the page's header, tabs and list step aside until it closes. */
export const $fullScreen = atom(false);

export function setLayout(patch: Partial<Layout>): void {
  $layout.set({ ...$layout.get(), ...patch });
}

/** How rich span values read in the inspector (core/values.ts `ValueView`); one choice for every value. */
export const $valueView = persisted<ValueView>("valueView", "structured");

/** The view the page shows. */
export const $view = persisted<ViewId>("view", "live");
/** Where the data comes from: the in-process local store (`LOCAL`) or a configured backend's name. */
export const $source = persisted<string>("source", LOCAL);
/** Live views stop refreshing while paused. */
export const $paused = atom(false);

/** The trace open in the inspector, with the list row it was opened from when there is one. */
export type OpenTrace = { traceId: string; row: TraceRow | null; source: string };
export const $openTrace = atom<OpenTrace | null>(null);
/** The session open in the Sessions view. */
export const $openSession = atom<string | null>(null);

export const $traceFilters = atom<TraceFilters>(DEFAULT_FILTERS);
export const $logFilters = atom<LogFilters>(DEFAULT_LOG_FILTERS);
export const $explorer = atom<ExplorerState>({ range: RANGES[1], instrument: "", groupBy: "", agg: "sum" });

/**
 * The time range every view reads: the last N hours, any length the API takes. It is
 * chosen in one place (the right end of the view tabs) and kept across
 * restarts. The trace filters, the log filters and the metrics explorer each
 * carry their own copy of it, because their queries are built from those
 * objects; the listeners below keep the copies and this atom equal, whichever
 * side changes (a link that opens the logs of a trace widens the range too).
 */
export const $range = persisted<number>("range", DEFAULT_FILTERS.lookback);
export function setRange(hours: number): void {
  if ($range.get() !== hours) $range.set(hours);
}
$range.subscribe((hours: number) => {
  if ($traceFilters.get().lookback !== hours) $traceFilters.set({ ...$traceFilters.get(), lookback: hours });
  if ($logFilters.get().lookback !== hours) $logFilters.set({ ...$logFilters.get(), lookback: hours });
  if ($explorer.get().range.hours !== hours) $explorer.set({ ...$explorer.get(), range: rangeFor(hours) });
});
$traceFilters.listen((f: TraceFilters) => setRange(f.lookback));
$logFilters.listen((f: LogFilters) => setRange(f.lookback));
$explorer.listen((e: ExplorerState) => setRange(e.range.hours));

/**
 * What the theater shows. Without a turn it finds one: the newest that runs,
 * else the last that ran. `pinned` keeps it on that turn's chat; otherwise it
 * goes on to whichever turn runs next. `replay` plays the turn from its start.
 */
export type Watch = { traceId: string | null; pinned: boolean; replay: boolean };
export const $watch = atom<Watch>({ traceId: null, pinned: false, replay: false });

// ── actions ────────────────────────────────────────────────────────────────

/** The view the theater was opened from, which closing it goes back to. */
let beforeTheater: ViewId = "live";

export function showView(view: ViewId): void {
  if ($view.get() !== view) $openTrace.set(null);
  if (view === "theater" && $view.get() !== "theater") {
    beforeTheater = $view.get();
    $watch.set({ traceId: null, pinned: false, replay: false });
  }
  $view.set(view);
}

/** Open the page on a view (from the palette, the status bar or the chat pane). */
export function goTo(view: ViewId): void {
  showView(view);
  openPage();
}

/** Put a turn on stage: a running one as it runs, a finished one from its start with `replay`. */
export function watch(traceId: string, replay = false): void {
  showView("theater");
  $watch.set({ traceId, pinned: true, replay });
}

export function leaveTheater(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  showView(beforeTheater);
}

/** Open a trace in the inspector of the current view (Live and Traces both have one). */
export function openTrace(traceId: string, row: TraceRow | null = null, source = $source.get()): void {
  $openTrace.set({ traceId, row, source });
}

export function closeTrace(): void {
  $openTrace.set(null);
}

/** Open a trace from anywhere outside the page: lands on Traces with the inspector open. */
export function revealTrace(traceId: string, source = $source.get()): void {
  followChat();
  if ($view.get() !== "live" && $view.get() !== "traces") $view.set("traces");
  $openTrace.set({ traceId, row: null, source });
  openPage();
}

/** Open the Sessions view on one session. */
export function revealSession(session: string): void {
  followChat();
  $openTrace.set(null);
  $openSession.set(session);
  $view.set("sessions");
  openPage();
}

/** Show the trace list narrowed to one session. `lookback` (hours) widens the search when the session is older than the current window. */
export function showSessionTraces(session: string, lookback = 0): void {
  $traceFilters.set({ ...DEFAULT_FILTERS, lookback: Math.max($traceFilters.get().lookback, lookback), session });
  showView("traces");
}

/** Show the log lines of one trace, or of one session, over the last `lookback` hours. */
export function showLogsFor(target: { traceId?: string; session?: string }, lookback = 24): void {
  $logFilters.set({ ...DEFAULT_LOG_FILTERS, lookback, traceId: target.traceId || "", session: target.session || "" });
  showView("logs");
}

/** Open the page on the log lines of one session (from the chat pane). */
export function revealLogs(session: string): void {
  followChat();
  showLogsFor({ session });
  openPage();
}

/** The agent the page is held on; null follows the chat in focus, as Desktop plugins do by default. */
export const $agent = persisted<AgentTarget | null>("agent", null);
/** Whether the page is on screen. */
export const $pageOpen = atom(false);
/**
 * The agent every request of the plugin goes to now, or null for the chat in
 * focus. A hold counts only with the setting on and while the page is on
 * screen: the pane beside a chat is never up at the same time, and the status
 * bar then counts the turns of the agent the page shows.
 */
export const $heldAgent = computed([$agent, $pageOpen, $prefs], (agent: AgentTarget | null, open: boolean, prefs: Prefs) =>
  open && prefs.agentPicker ? agent : null
);
$heldAgent.subscribe(holdAgent);

/** Let go of a held agent. A trace, session or log line opened from a chat belongs to that chat's agent, so the page goes back to following it. */
export function followChat(): void {
  if ($agent.get()) $agent.set(null);
}

/** Whether the turn lists leave this trace out as MCP connection traffic, under these preferences. */
export function hidesMcp(
  prefs: Pick<Prefs, "showPings"> & Partial<Pick<Prefs, "hideFailedMcp">>,
  rootName: string | null | undefined,
  error: boolean
): boolean {
  return !prefs.showPings && isMcpTraffic(rootName, error && !(prefs.hideFailedMcp ?? true));
}
