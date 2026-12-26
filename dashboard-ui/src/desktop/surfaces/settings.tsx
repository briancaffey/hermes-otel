// Settings → Plugins → OpenTelemetry: the Desktop plugin's own preferences
// (how often the views refresh, which view the page opens on, the status-bar
// item), its shortcut and commands, and two sub-pages: the backends in brief
// and what the plugin is. The agent plugin's settings are the "Agent
// settings" sub-page Hermes generates from its config schema.
import * as React from "react";
import { Button, KEYBINDS_AREA, KbdGroup, ListRow, PALETTE_AREA, SegmentedControl, ToggleRow, useValue } from "@hermes/plugin-sdk";

import { DOCS_BASE, REPO_URL, editablePath, reportBackends } from "../../core/settings-lib";

import { commands } from "../commands";
import { useSourceInfo } from "../data";
import { openPage } from "../host";
import { BackendList } from "../setup/backends";
import { useSettingsReport } from "../setup/report";
import { Copyable, ExternalLink } from "../setup/text";
import { $prefs, DEFAULT_PREFS, POLL_CHOICES, VIEWS, goTo, setPref, type Prefs } from "../state";
import { Blank, Busy, Fault, Facts, Pick, Section } from "../ui";

import { PartsMap } from "./parts-map";

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const KEY_NAMES: Record<string, string> = MAC ? { mod: "⌘", alt: "⌥", shift: "⇧", ctrl: "⌃" } : { mod: "Ctrl", alt: "Alt", shift: "Shift", ctrl: "Ctrl" };

/** "mod+alt+o" as the keys to press on this platform. */
export function comboKeys(combo: string): string[] {
  return combo.split("+").map((k) => KEY_NAMES[k] ?? k.toUpperCase());
}

/** The shortcut and the palette commands, as commands.ts registers them. */
function shortcutsOf() {
  const all = commands();
  const key = all.find((c) => c.area === KEYBINDS_AREA)?.data;
  const palette = all.filter((c) => c.area === PALETTE_AREA).map((c) => c.data as { id: string; label: string });
  return { key: key as { label: string; defaults: string[] } | undefined, palette };
}

const START_OPTIONS = [{ value: "last", label: "The last view shown" }, ...VIEWS.map((v) => ({ value: v.id, label: v.label }))];

function Preferences() {
  const prefs = useValue($prefs);
  const { key, palette } = shortcutsOf();
  const isDefault = (Object.keys(DEFAULT_PREFS) as (keyof Prefs)[]).every((k) => prefs[k] === DEFAULT_PREFS[k]);
  return (
    <div className="ho-settings">
      <Section title="Where the plugin shows up">
        <PartsMap />
        {prefs.agentPicker ? (
          <ListRow
            title="Pinned agent label"
            description="What the page header shows beside the agent's name while the page is pinned to an agent."
            action={
              <SegmentedControl
                options={[
                  { id: "name", label: "Name only" },
                  { id: "icon", label: "Pin icon" },
                  { id: "words", label: "Words" },
                ]}
                value={prefs.agentLabel}
                onChange={(id: string) => setPref("agentLabel", id as Prefs["agentLabel"])}
                sizing="content"
              />
            }
          />
        ) : null}
      </Section>
      <Section title="Views">
        <ListRow
          title="Refresh every"
          description="How often the live views ask for new data. Pausing from the page header stops it."
          action={
            <SegmentedControl
              options={POLL_CHOICES.map((n) => ({ id: String(n), label: `${n} s` }))}
              value={String(prefs.pollSeconds)}
              onChange={(id: string) => setPref("pollSeconds", Number(id))}
              sizing="content"
            />
          }
        />
        <ListRow
          title="Open on"
          description="The view the page shows when it opens."
          action={
            <Pick value={prefs.startView} onChange={(v) => setPref("startView", v as Prefs["startView"])} options={START_OPTIONS} label="Open on" width={180} />
          }
        />
        <ListRow
          title="Span rows"
          description="Dense rows are shorter, so more of a long trace fits without scrolling. A trace with many spans also offers this above its rows."
          action={
            <SegmentedControl
              options={[
                { id: "regular", label: "Regular" },
                { id: "dense", label: "Dense" },
              ]}
              value={prefs.rowDensity ?? "regular"}
              onChange={(id: string) => setPref("rowDensity", id as Prefs["rowDensity"])}
              sizing="content"
            />
          }
        />
        <ListRow
          title="Context chart"
          description="A light line over a trace's spans that shows the context growing through the turn, with its size along the bottom."
          action={
            <SegmentedControl
              options={[
                { id: "k", label: "Thousands" },
                { id: "tokens", label: "Exact tokens" },
                { id: "off", label: "Off" },
              ]}
              value={prefs.contextChart}
              onChange={(id: string) => setPref("contextChart", id as Prefs["contextChart"])}
              sizing="content"
            />
          }
        />
        {prefs.contextChart !== "off" ? (
          <ListRow
            title="Context line ends at"
            description="Where the line's bottom right corner sits when a trace has fewer spans than the panel has room for."
            action={
              <SegmentedControl
                options={[
                  { id: "rows", label: "The last span" },
                  { id: "panel", label: "The bottom of the panel" },
                ]}
                value={prefs.contextFit}
                onChange={(id: string) => setPref("contextFit", id as Prefs["contextFit"])}
                sizing="content"
              />
            }
          />
        ) : null}
        <ToggleRow
          label="Show MCP connection traffic"
          description="Between turns Hermes pings its MCP servers, repeats the handshake when it reconnects and lists their tools. These are hidden from the turn lists unless this is on. A failed one always shows."
          checked={prefs.showPings}
          onChange={(on: boolean) => setPref("showPings", on)}
        />
      </Section>
      <Section title="Shortcut and commands">
        {key ? <ListRow title={key.label} description="Default shortcut." action={<KbdGroup keys={comboKeys(key.defaults[0])} size="sm" />} /> : null}
        <ul className="ho-settings-commands">
          {palette.map((c) => (
            <li key={c.id}>{c.label}</li>
          ))}
        </ul>
      </Section>
      <div className="ho-settings-actions">
        <Button variant="default" size="sm" onClick={openPage}>
          Open OpenTelemetry
        </Button>
        <Button variant="outline" size="sm" disabled={isDefault} onClick={() => $prefs.set(DEFAULT_PREFS)}>
          Reset to defaults
        </Button>
      </div>
    </div>
  );
}

function BackendsPage() {
  const { report, loading, error, refetch } = useSettingsReport(false);
  const info = useSourceInfo();
  const backends = reportBackends(report);
  return (
    <div className="ho-settings">
      {loading ? <Busy /> : null}
      {error ? <Fault error={error} onRetry={() => void refetch()} compact /> : null}
      {report && !backends.length ? <Blank title="No backends configured">Telemetry stays in the local store on this machine.</Blank> : null}
      {backends.length ? <BackendList backends={backends} infos={info.backends} source={info.source} onUse={info.setSource} compact /> : null}
      <div className="ho-settings-actions">
        <Button variant="outline" size="sm" onClick={() => goTo("setup")}>
          Open the Setup view
        </Button>
      </div>
    </div>
  );
}

function AboutPage() {
  const { report, error } = useSettingsReport(false);
  return (
    <div className="ho-settings">
      <p className="ho-setup-para">
        hermes-otel is an OpenTelemetry plugin for Hermes Agent: it exports traces, metrics and logs of every turn to the backends you configure. This part of
        it shows that telemetry inside Hermes Desktop, from the plugin&apos;s local store or a backend it can query.
      </p>
      {error ? <Fault error={error} compact /> : null}
      {report ? (
        <Facts
          items={[
            { label: "Version", value: report.process.plugin_version ? `hermes-otel ${report.process.plugin_version}` : null },
            { label: "Config file", value: <Copyable value={editablePath(report.config)} label="Copy the config file path" /> },
          ]}
        />
      ) : null}
      <div className="ho-settings-actions">
        <ExternalLink href={`${DOCS_BASE}/`}>Documentation</ExternalLink>
        <ExternalLink href={REPO_URL}>GitHub repository</ExternalLink>
      </div>
    </div>
  );
}

/** Called from `register`: adds the page where the running Desktop supports plugin settings pages. */
export function registerSettings(ctx: any): void {
  ctx.registerSettingsPage?.({
    id: "settings",
    title: "OpenTelemetry",
    icon: "broadcast",
    order: 60,
    render: () => <Preferences />,
    children: [
      { id: "backends", title: "Backends", render: () => <BackendsPage /> },
      { id: "about", title: "About", render: () => <AboutPage /> },
    ],
  });
}
