// hermes-otel for Hermes Desktop.
//
// This file is the plugin's manifest and its registration: what the plugin
// adds to the app and nothing else. Each surface is drawn in its own file.
//
//   page.tsx              the page at /otel (views/ holds one file per view)
//   surfaces/pane.tsx     the pane beside a chat: that chat's telemetry
//   surfaces/statusbar    the status-bar item
//   surfaces/settings     Settings → Plugins → OpenTelemetry
//   commands.ts           command palette entries and the keyboard shortcut
//
// Built by dashboard-ui/build.mjs into hermes_otel/desktop/plugin.js, the one
// file Hermes Desktop loads. See dashboard-ui/README.md.
import * as React from "react";
import { PANES_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, STATUSBAR_AREAS, TRANSCRIPT_DIRECTIVE_AREA } from "@hermes/plugin-sdk";

import { commands } from "./commands";
import { PANE_ID, PLUGIN_ID, ROUTE, bind } from "./host";
import { Page } from "./page";
import { CSS, STYLE_ID } from "./styles";
import { SessionPane } from "./surfaces/pane";
import { $prefs, type Prefs } from "./state";
import { ChatLinkButton, LINK_DIRECTIVE } from "./surfaces/chat-link";
import { managePane, resetPane, setPaneWanted } from "./surfaces/pane-presence";
import { registerSettings } from "./surfaces/settings";
import { StatusItem } from "./surfaces/statusbar";

/** Desktop does not scan a disk plugin for Tailwind classes, so the plugin injects its own stylesheet. */
function injectStyles(ctx: any): void {
  document.getElementById(STYLE_ID)?.remove();
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
  ctx.onDispose?.(() => style.remove());
}

/**
 * Where the chat-side pane goes. The redesigned shell has one side panel on
 * the right, whose first tab is the app's own overview: docking beside that
 * tab puts "Telemetry" in the same panel. The classic shell has no such pane
 * and falls back to `placement`.
 */
const PANE_PLACEMENT = { placement: "right", minWidth: "21rem", dock: { pane: "portal-overview", pos: "center" } };

export default {
  id: PLUGIN_ID,
  name: "OpenTelemetry",
  description: "Traces, sessions, metrics and logs of your Hermes agents, from the hermes-otel plugin.",

  register(ctx: any) {
    bind(ctx);
    injectStyles(ctx);

    ctx.registerMany([
      { id: "page", area: ROUTES_AREA, title: "OpenTelemetry", data: { path: ROUTE }, render: () => <Page /> },
      { id: "nav", area: SIDEBAR_NAV_AREA, order: 60, data: { path: ROUTE, label: "OpenTelemetry", codicon: "broadcast" } },
      { id: "status", area: STATUSBAR_AREAS.right, order: 85, render: () => <StatusItem /> },
      ...commands(),
    ]);
    // A button the agent can put in a chat message (`::otel{...}`), where this Desktop has transcript directives.
    if (TRANSCRIPT_DIRECTIVE_AREA && typeof ctx.register === "function") {
      ctx.register({
        id: "chat-link",
        area: TRANSCRIPT_DIRECTIVE_AREA,
        data: { name: LINK_DIRECTIVE, render: (props: any) => <ChatLinkButton attrs={props.attrs} source={props.source} /> },
      });
    }
    // The pane is registered apart: it is taken away while the page is on screen.
    if (typeof ctx.register === "function") {
      managePane(() => ctx.register({ id: PANE_ID, area: PANES_AREA, title: "Telemetry", data: PANE_PLACEMENT, render: () => <SessionPane /> }));
      const stop = $prefs.subscribe((p: Prefs) => setPaneWanted(p.chatPane !== false));
      ctx.onDispose?.(() => {
        stop?.();
        resetPane();
      });
    } else {
      ctx.registerMany([{ id: PANE_ID, area: PANES_AREA, title: "Telemetry", data: PANE_PLACEMENT, render: () => <SessionPane /> }]);
    }
    registerSettings(ctx);
  },
};
