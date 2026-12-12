// Command palette entries and the keyboard shortcut. A command with a shortcut
// is registered in both areas under one id, so the palette row shows the
// combination the person has bound.
import { KEYBINDS_AREA, PALETTE_AREA, host, pluginSettingsHref } from "@hermes/plugin-sdk";

import { refreshAll } from "./data";
import { PLUGIN_ID, openPage, showPane } from "./host";
import { $paused, VIEWS, goTo, revealSession } from "./state";

const OPEN = "open";

type Command = { id: string; label: string; keywords: string[]; run: () => void; action?: string };

const COMMANDS: Command[] = [
  { id: OPEN, label: "OpenTelemetry: Open", keywords: ["otel", "telemetry", "traces", "observability"], run: openPage, action: `${PLUGIN_ID}:${OPEN}` },
  ...VIEWS.map((v) => ({ id: `view-${v.id}`, label: `OpenTelemetry: Show ${v.label}`, keywords: ["otel", v.id], run: () => goTo(v.id) })),
  {
    id: "this-chat",
    label: "OpenTelemetry: Show this chat's session",
    keywords: ["otel", "session", "chat", "turns"],
    run: () => {
      const session = host.state?.focusedStoredSessionId?.get?.();
      if (session) revealSession(String(session));
      else goTo("sessions");
    },
  },
  { id: "pane", label: "OpenTelemetry: Show the Telemetry pane beside the chat", keywords: ["otel", "pane", "sidebar", "chat"], run: showPane },
  { id: "pause", label: "OpenTelemetry: Pause or resume live updates", keywords: ["otel", "follow", "pause"], run: () => $paused.set(!$paused.get()) },
  { id: "refresh", label: "OpenTelemetry: Refresh", keywords: ["otel", "reload"], run: refreshAll },
  { id: "settings", label: "OpenTelemetry: Plugin settings", keywords: ["otel", "preferences"], run: () => host.navigate(pluginSettingsHref(PLUGIN_ID)) },
];

/** The contributions `plugin.tsx` registers. */
export function commands(): any[] {
  return [
    { id: `key-${OPEN}`, area: KEYBINDS_AREA, data: { id: OPEN, label: "Open OpenTelemetry", category: "navigation", defaults: ["mod+alt+o"], run: openPage } },
    ...COMMANDS.map((c) => ({ id: `cmd-${c.id}`, area: PALETTE_AREA, data: { id: c.id, label: c.label, keywords: c.keywords, run: c.run, action: c.action } })),
  ];
}
