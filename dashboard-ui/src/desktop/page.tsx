// The plugin's page (`/otel`): a header with the store's state and the page's
// controls, the view tabs, and the view that is showing. Each view is one file
// in views/; this file only frames them.
import * as React from "react";
import { pageShown } from "./surfaces/pane-presence";
import { Codicon, cn, pluginSettingsHref, useValue } from "@hermes/plugin-sdk";
import { host } from "@hermes/plugin-sdk";

import { fmtInt } from "../core/lib";
import { LOOKBACKS } from "../core/params";

import { AgentPicker } from "./agent-picker";
import { refreshAll, useLiveStatus, useScope } from "./data";
import { PLUGIN_ID } from "./host";
import { $fullScreen, $heldAgent, $openTrace, $pageOpen, $paused, $prefs, $range, setRange, showView, $view, VIEWS, type ViewId } from "./state";
import { IconButton, Pick, SourcePicker, StateDot } from "./ui";
import { AboutView } from "./views/about";
import { LiveView } from "./views/live";
import { LogsView } from "./views/logs";
import { MetricsView } from "./views/metrics";
import { SessionsView } from "./views/sessions";
import { SetupView } from "./views/setup";
import { TracesView } from "./views/traces";

/** The views that read a time range; the others (Setup, About) show no range control. */
const RANGED: ViewId[] = ["live", "traces", "sessions", "metrics", "logs"];

const VIEW: Record<ViewId, () => React.ReactNode> = {
  live: () => <LiveView />,
  traces: () => <TracesView />,
  sessions: () => <SessionsView />,
  metrics: () => <MetricsView />,
  logs: () => <LogsView />,
  setup: () => <SetupView />,
  about: () => <AboutView />,
};

/** Which signal the source picker must be able to serve on each view (none: the view has no source). */
const NEEDS: Partial<Record<ViewId, "traces" | "metrics" | "logs">> = { traces: "traces", sessions: "traces", metrics: "metrics", logs: "logs" };

/** The store's state in a few words: on and how much it holds, off, or unreachable. */
function StoreNote() {
  const status = useLiveStatus();
  const paused = useValue($paused);
  const held = useValue($heldAgent);
  if (status.isError) {
    return (
      <span className="ho-header-note">
        <StateDot state="error" /> {held ? "hermes-otel does not answer on this agent" : "plugin API unreachable"}
      </span>
    );
  }
  if (!status.data) return null;
  if (status.data.live === false) {
    return (
      <span className="ho-header-note">
        <StateDot state="idle" /> local store off
      </span>
    );
  }
  return (
    <span className="ho-header-note">
      <StateDot state={paused ? "idle" : "running"} /> {fmtInt(status.data.spans)} spans buffered{paused ? ", paused" : ""}
    </span>
  );
}

export function Page() {
  // No Telemetry pane beside the page itself (surfaces/pane-presence.ts).
  React.useEffect(pageShown, []);
  // The agent hold applies while the page is on screen (state.ts).
  React.useEffect(() => {
    $pageOpen.set(true);
    return () => $pageOpen.set(false);
  }, []);
  const stored = useValue($view);
  const paused = useValue($paused);
  // The start view applies once, when the page first mounts.
  const [started] = React.useState(() => {
    const start = $prefs.get().startView;
    if (start !== "last" && start !== $view.get()) $view.set(start);
    return true;
  });
  const view: ViewId = started && stored in VIEW ? stored : "live";
  const need = NEEDS[view];
  const range = useValue($range);
  // A trace open full screen takes the page: the header and the tabs come back when it closes.
  const fullScreen = useValue($fullScreen);
  const openTrace = useValue($openTrace);
  const full = fullScreen && !!openTrace;
  // Another agent is another store: its views start empty instead of keeping the
  // last agent's rows on screen while they load, and a trace open from the last one closes.
  const scope = useScope().join("\u0000");
  const lastScope = React.useRef(scope);
  React.useEffect(() => {
    if (lastScope.current === scope) return;
    lastScope.current = scope;
    $openTrace.set(null);
  }, [scope]);

  return (
    <div className="ho-root" data-view={view} data-full={full ? "" : undefined}>
      <header className="ho-header">
        <h1 className="ho-title">OpenTelemetry</h1>
        <AgentPicker />
        <StoreNote />
        <div className="ho-header-actions">
          {need ? <SourcePicker need={need} /> : null}
          <IconButton
            codicon={paused ? "debug-start" : "debug-pause"}
            label={paused ? "Resume live updates" : "Pause live updates"}
            active={paused}
            onClick={() => $paused.set(!paused)}
          />
          <IconButton codicon="refresh" label="Refresh" onClick={refreshAll} />
          <IconButton codicon="settings" label="Plugin settings" onClick={() => host.navigate(pluginSettingsHref(PLUGIN_ID))} />
        </div>
      </header>
      <nav className="ho-tabs" role="tablist" aria-label="OpenTelemetry views">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={cn("ho-tab")} onClick={() => showView(v.id)}>
            <Codicon name={v.codicon} />
            {v.label}
          </button>
        ))}
        <span className="ho-spacer" />
        {RANGED.includes(view) ? (
          <span className="ho-range">
            <Pick
              value={String(range)}
              onChange={(v) => setRange(Number(v))}
              options={LOOKBACKS.map((l) => ({ value: String(l.hours), label: `Last ${l.label}` }))}
              label="Time range"
              width={96}
            />
          </span>
        ) : null}
      </nav>
      <div key={scope} className="ho-body" role="tabpanel" aria-label={VIEWS.find((v) => v.id === view)?.label}>
        {VIEW[view]()}
      </div>
    </div>
  );
}
