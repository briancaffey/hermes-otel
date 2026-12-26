// A button the agent can put in a chat message that opens this plugin's page
// on a chosen view with filters applied. The agent writes a directive,
//   ::otel{view="traces" status="error" range="24h"}
// and Desktop draws this component in its place (a transcript directive).
// Every attribute is model output: each is checked here, and one that does
// not pass is left out rather than trusted.
import * as React from "react";
import { Codicon, useValue } from "@hermes/plugin-sdk";

import { DEFAULT_FILTERS, DEFAULT_LOG_FILTERS, LOG_LEVELS, MAX_RANGE_HOURS, MIN_RANGE_HOURS, lookbackLabel } from "../../core/params";

import { openPage } from "../host";
import {
  $fullScreen,
  $logFilters,
  $prefs,
  $range,
  $traceFilters,
  VIEWS,
  followChat,
  revealSession,
  revealTrace,
  setRange,
  showView,
  type ViewId,
} from "../state";

/** The name the agent addresses: `::otel{...}`. */
export const LINK_DIRECTIVE = "otel";
const LINK_VIEWS: ViewId[] = ["live", "traces", "sessions", "metrics", "logs"];

export type ChatLink = {
  view: ViewId;
  hours: number | null;
  status: "" | "ok" | "error";
  tool: string;
  model: string;
  text: string;
  session: string;
  trace: string;
  level: string;
  full: boolean;
  label: string;
};

const clean = (v: unknown, max = 160) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** "15m", "6h", "7d" or a bare number of hours, as hours within what the API takes. */
export function parseRange(value: unknown): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*([mhd]?)$/i.exec(clean(value, 12));
  if (!m) return null;
  const hours = Number(m[1]) * ({ m: 1 / 60, h: 1, d: 24 }[m[2].toLowerCase() || "h"] as number);
  return hours >= MIN_RANGE_HOURS && hours <= MAX_RANGE_HOURS ? hours : null;
}

/** What a directive's attributes ask for, with anything invalid dropped. */
export function parseLink(attrs: Readonly<Record<string, string>>): ChatLink {
  const trace = /^[0-9a-f]{16,64}$/i.test(clean(attrs.trace)) ? clean(attrs.trace).toLowerCase() : "";
  const session = clean(attrs.session);
  const asked = clean(attrs.view).toLowerCase() as ViewId;
  const view = LINK_VIEWS.includes(asked) ? asked : session && !trace ? "sessions" : "traces";
  const status = clean(attrs.status).toLowerCase();
  const level = clean(attrs.level).toLowerCase();
  return {
    view,
    hours: parseRange(attrs.range),
    status: status === "ok" || status === "error" ? status : "",
    tool: clean(attrs.tool, 80),
    model: clean(attrs.model, 80),
    text: clean(attrs.text, 120),
    session,
    trace,
    level: (level && LOG_LEVELS.find((l) => l.label.toLowerCase().startsWith(level.slice(0, 4)))?.value) || "",
    full: /^(true|1|yes)$/i.test(clean(attrs.full)),
    label: clean(attrs.label, 80),
  };
}

/** The link in words: "Traces · errors · tool terminal · last 24h". */
export function describeLink(link: ChatLink): string {
  if (link.trace) return `Trace ${link.trace.slice(0, 8)}${link.full ? " · full screen" : ""}`;
  const parts: string[] = [VIEWS.find((v) => v.id === link.view)!.label];
  const filtered = link.view === "traces" || link.view === "logs";
  if (link.view === "traces" && link.status) parts.push(link.status === "error" ? "errors" : "ok only");
  if (link.view === "traces" && link.tool) parts.push(`tool ${link.tool}`);
  if (link.view === "traces" && link.model) parts.push(`model ${link.model}`);
  if (link.view === "logs" && link.level) parts.push(LOG_LEVELS.find((l) => l.value === link.level)!.label.split(" ")[0]);
  if (filtered && link.text) parts.push(`"${link.text}"`);
  if (link.session) parts.push(`session ${link.session.slice(0, 12)}`);
  if (link.hours != null) parts.push(`last ${lookbackLabel(link.hours)}`);
  return parts.join(" · ");
}

/** Open the page as the link asks. The link came from a chat, so the page goes to that chat's agent. */
export function openLink(link: ChatLink): void {
  followChat();
  if (link.hours != null) setRange(link.hours);
  const lookback = $range.get();
  if (link.trace) {
    revealTrace(link.trace);
    $fullScreen.set(link.full);
    return;
  }
  if (link.view === "sessions" && link.session) return revealSession(link.session);
  if (link.view === "traces") {
    $traceFilters.set({ ...DEFAULT_FILTERS, lookback, status: link.status, tool: link.tool, model: link.model, text: link.text, session: link.session });
  }
  if (link.view === "logs") {
    $logFilters.set({ ...DEFAULT_LOG_FILTERS, lookback, minLevel: link.level || DEFAULT_LOG_FILTERS.minLevel, text: link.text, session: link.session });
  }
  showView(link.view);
  openPage();
}

/** What Desktop draws for `::otel{...}` in an assistant message. */
export function ChatLinkButton({ attrs, source }: { attrs: Readonly<Record<string, string>>; source?: string }) {
  const { chatLinks } = useValue($prefs);
  const link = parseLink(attrs || {});
  // Turned off in the plugin's settings: the message keeps the text the agent wrote.
  if (!chatLinks) return <span className="ho-chat-link-off">{source}</span>;
  const what = describeLink(link);
  return (
    <button type="button" className="ho-chat-link" title={`Open OpenTelemetry: ${what}`} onClick={() => openLink(link)}>
      <Codicon name="broadcast" />
      <span className="ho-chat-link-label">{link.label || what}</span>
      {link.label ? <span className="ho-chat-link-what">{what}</span> : null}
      <Codicon name="arrow-right" />
    </button>
  );
}
