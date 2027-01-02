// "Where the plugin shows up": two small drawings of the Desktop window, one
// with a chat open and one with the plugin's page open, with each part the
// plugin adds drawn in place. A part that is on is lit; pointing at a part or
// at its row below lights both, and a click on either turns it on or off.
import * as React from "react";
import { Codicon, Switch, cn, useValue } from "@hermes/plugin-sdk";

import { $prefs, setPref, type Prefs } from "../state";

type PartId = "nav" | "link" | "pane" | "status" | "agent";
type Part = { id: PartId; name: string; what: string; pref?: keyof Prefs & ("chatLinks" | "chatPane" | "statusItem" | "agentPicker") };

export const PARTS: Part[] = [
  { id: "nav", name: "Sidebar entry", what: "Opens the page. Desktop's own sidebar settings can hide or move it." },
  {
    id: "link",
    name: "Buttons in chat",
    what: "The agent can put a button in its answer that opens the page on a view with filters applied.",
    pref: "chatLinks",
  },
  { id: "pane", name: "Telemetry pane", what: "The turns of the chat beside it.", pref: "chatPane" },
  { id: "status", name: "Status-bar item", what: "Turns and failures in the last hour.", pref: "statusItem" },
  {
    id: "agent",
    name: "Agent menu",
    what: "Off: the page names the agent of the chat in focus. On: the name is a menu, so the page can be pinned to any agent. It uses parts of Desktop that plugins have no official access to yet, so a Desktop update may break it.",
    pref: "agentPicker",
  },
];

export function PartsMap() {
  const prefs = useValue($prefs);
  const [active, setActive] = React.useState<PartId | null>(null);
  const isOn = (p: Part) => (p.pref ? prefs[p.pref] !== false : true);
  const toggle = (p: Part) => p.pref && setPref(p.pref, !isOn(p));
  const part = (id: PartId, className: string, children?: React.ReactNode) => {
    const p = PARTS.find((x) => x.id === id)!;
    return (
      <button
        type="button"
        className={cn("ho-map-part", className, isOn(p) ? "ho-map-on" : "ho-map-off", active === id && "ho-map-active")}
        aria-label={`${p.name}: ${isOn(p) ? "on" : "off"}`}
        aria-pressed={isOn(p)}
        disabled={!p.pref}
        title={p.name}
        onMouseEnter={() => setActive(id)}
        onMouseLeave={() => setActive(null)}
        onFocus={() => setActive(id)}
        onBlur={() => setActive(null)}
        onClick={() => toggle(p)}
      >
        {children}
      </button>
    );
  };
  const sidebar = (
    <div className="ho-map-side">
      <i />
      <i />
      <i />
      {part("nav", "ho-map-nav")}
    </div>
  );
  return (
    <div className="ho-map">
      <div className="ho-map-windows" aria-label="Where the plugin's parts are in Hermes Desktop">
        <figure className="ho-map-window">
          <div className="ho-map-frame">
            {sidebar}
            <div className="ho-map-main">
              <i className="ho-map-line ho-map-user" />
              <i className="ho-map-line" />
              <i className="ho-map-line ho-map-short" />
              {part("link", "ho-map-link", <Codicon name="broadcast" />)}
            </div>
            {part("pane", "ho-map-pane")}
            <div className="ho-map-bar">{part("status", "ho-map-status")}</div>
          </div>
          <figcaption>In a chat</figcaption>
        </figure>
        <figure className="ho-map-window">
          <div className="ho-map-frame">
            {sidebar}
            <div className="ho-map-main">
              <div className="ho-map-head">
                <i className="ho-map-title" />
                {part("agent", "ho-map-agent")}
              </div>
              <i className="ho-map-tabs" />
              <i className="ho-map-line" />
              <i className="ho-map-line" />
              <i className="ho-map-line ho-map-short" />
            </div>
            <div className="ho-map-bar">{part("status", "ho-map-status")}</div>
          </div>
          <figcaption>On the OpenTelemetry page</figcaption>
        </figure>
      </div>
      <ul className="ho-map-list">
        {PARTS.map((p) => (
          <li
            key={p.id}
            className={cn("ho-map-row", active === p.id && "ho-map-active")}
            onMouseEnter={() => setActive(p.id)}
            onMouseLeave={() => setActive(null)}
          >
            <span className={cn("ho-map-key", isOn(p) ? "ho-map-on" : "ho-map-off")} aria-hidden="true" />
            <span className="ho-map-text">
              <span className="ho-map-name">{p.name}</span>
              <span className="ho-map-what">{p.what}</span>
            </span>
            {p.pref ? (
              <Switch checked={isOn(p)} onCheckedChange={(on: boolean) => setPref(p.pref!, on)} aria-label={p.name} />
            ) : (
              <span className="ho-map-always">always on</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
