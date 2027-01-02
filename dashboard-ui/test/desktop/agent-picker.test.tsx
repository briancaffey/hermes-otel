// The page's agent picker: the chip names the agent whose telemetry shows, the
// menu lists Desktop's agents by machine with the hidden ones apart, and a held
// agent's requests go through the app's bridge with that agent's route.
import React, { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { host } from "@hermes/plugin-sdk";

import { AgentPicker } from "../../src/desktop/agent-picker";
import { groupAgents, sameAgent, sidebarKey } from "../../src/desktop/agents";
import { api } from "../../src/desktop/host";
import { $agent, $pageOpen, $prefs, DEFAULT_PREFS, revealTrace } from "../../src/desktop/state";
import { serve } from "../desktop-harness";
import { liveTrace } from "./fixtures";
import { mount, type Mounted } from "./mount";

const ROSTER = {
  sources: [
    { connectionId: "local", label: "This Mac", reachable: true },
    { connectionId: "c1", label: "hermes.lan", reachable: true },
    { connectionId: "c2", label: "vps", reachable: false },
  ],
  agents: [
    { connectionId: "local", connectionLabel: "This Mac", profile: "default" },
    { connectionId: "local", connectionLabel: "This Mac", profile: "minimal" },
    { connectionId: "c1", connectionLabel: "hermes.lan", profile: "director", profileMetadata: { title: "Directs films" } },
    { connectionId: "c1", connectionLabel: "hermes.lan", profile: "hnfm" },
  ],
};

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  $agent.set(null);
  $pageOpen.set(false);
  $prefs.set(DEFAULT_PREFS);
  host.agents = undefined;
  localStorage.clear();
  delete (globalThis as any).hermesDesktop;
});

const text = (sel: string) => view!.el.querySelector(sel)?.textContent;
const row = (name: string) =>
  [...view!.el.querySelectorAll<HTMLButtonElement>(".ho-agent-row")].find((r) => r.querySelector(".ho-agent-name")?.textContent === name)!;

async function click(el: HTMLElement) {
  await act(async () => el.click());
  await view!.settle();
}

async function open(agentPicker = true) {
  serve({});
  // After `serve`, which binds the plugin and so reloads the stored preferences.
  $prefs.set({ ...DEFAULT_PREFS, agentPicker });
  host.agents = async () => ROSTER;
  view = await mount(<AgentPicker />);
}

describe("agent picker", () => {
  it("is a plain label, with no menu and no hold, while the setting is off", async () => {
    $agent.set({ connectionId: "c1", profile: "director" });
    await open(false);
    expect(text(".ho-agent-chip-name")).toBe("This device · Hermes");
    expect(view!.el.querySelector(".ho-agent-chip")?.tagName).toBe("SPAN");
    expect(view!.el.querySelector(".ho-agent-row")).toBeNull();
    expect(view!.el.querySelector(".ho-agent-release")).toBeNull();
    const bridge = vi.fn(async () => ({}));
    (globalThis as any).hermesDesktop = { api: bridge };
    $pageOpen.set(true);
    await api("/status").catch(() => undefined);
    expect(bridge).not.toHaveBeenCalled();
  });

  it("shows each agent's turns and failures over the page's range, and a dash where the plugin does not answer", async () => {
    const bridge = vi.fn(async ({ path, profile }: any) => {
      expect(path).toContain("/api/plugins/hermes_otel/local/traces?lookback_hours=1");
      if (profile === "director")
        return {
          traces: [liveTrace({ traceId: "a" }), liveTrace({ traceId: "b", error: true }), liveTrace({ traceId: "c", rootName: "MCP send server/discover" })],
        };
      if (profile === "default") return { traces: [] };
      throw new Error("404: Not Found");
    });
    (globalThis as any).hermesDesktop = { api: bridge };
    await open();
    await click(view!.el.querySelector<HTMLButtonElement>(".ho-agent-chip")!);
    expect(row("director").querySelector(".ho-agent-count")?.textContent).toBe("2 turns · 1 failed");
    expect(row("Hermes").querySelector(".ho-agent-count")?.textContent).toBe("no turns");
    expect(row("minimal").querySelector(".ho-agent-count")?.textContent?.trim()).toBe("–");
    expect(view!.text()).toContain("Turns in the last 1h");
    delete (globalThis as any).hermesDesktop;
  });

  it("draws each agent with its own avatar", async () => {
    await open();
    expect(row("director").querySelector(".agent-orb")?.getAttribute("data-connection")).toBe("c1");
    expect(view!.el.querySelector(".ho-agent-chip .agent-orb")?.getAttribute("data-profile")).toBe("default");
  });

  it("goes back to the chat's agent when something is opened from a chat", async () => {
    await open();
    await click(row("director"));
    await act(async () => revealTrace("abc"));
    expect($agent.get()).toBeNull();
  });

  it("names the agent of the chat in focus until one is chosen", async () => {
    await open();
    expect(text(".ho-agent-chip-name")).toBe("This device · Hermes");
    expect(view!.el.querySelector(".ho-agent-chip-mode")).toBeNull();
    expect(view!.el.querySelector(".ho-agent-release")).toBeNull();
  });

  it("lists agents under their machine and holds the page on the one picked", async () => {
    await open();
    expect([...view!.el.querySelectorAll(".ho-agent-group-name")].map((n) => n.textContent)).toEqual(["This device", "hermes.lan", "vps"]);
    await click(row("director"));
    expect($agent.get()).toEqual({ connectionId: "c1", profile: "director", targetProfile: undefined });
    expect(text(".ho-agent-chip-name")).toBe("hermes.lan · director");
    expect(view!.el.querySelector(".ho-agent-chip .codicon-pinned")).not.toBeNull();
    $prefs.set({ ...$prefs.get(), agentLabel: "words" });
    await act(async () => {});
    expect(text(".ho-agent-chip-mode")).toBe("pinned");
    $prefs.set({ ...$prefs.get(), agentLabel: "name" });
    await act(async () => {});
    expect(view!.el.querySelector(".ho-agent-chip-mode")).toBeNull();
    expect(view!.el.querySelector(".ho-agent-chip")?.getAttribute("title")).toContain("The chat in focus belongs to This device · Hermes");
    await click(view!.el.querySelector<HTMLButtonElement>(".ho-agent-release")!);
    expect($agent.get()).toBeNull();
  });

  it("keeps agents hidden from the chat list in a folded section", async () => {
    localStorage.setItem("hermes.desktop.hiddenSidebarAgents.v1", JSON.stringify([sidebarKey({ connectionId: "c1", profile: "hnfm" })]));
    await open();
    expect(row("hnfm")).toBeUndefined();
    await click(view!.el.querySelector<HTMLButtonElement>(".ho-agent-hidden-toggle")!);
    await click(row("hnfm"));
    $prefs.set({ ...$prefs.get(), agentLabel: "words" });
    await act(async () => {});
    expect(text(".ho-agent-chip-mode")).toBe("pinned · hidden");
  });

  it("sends a held agent's requests through the app's bridge, and only while the page is open", async () => {
    const calls = serve({ "/status": { ok: 1 } }).calls;
    $prefs.set({ ...DEFAULT_PREFS, agentPicker: true });
    const bridge = vi.fn(async () => ({ held: true }));
    (globalThis as any).hermesDesktop = { api: bridge };
    $agent.set({ connectionId: "c1", profile: "director" });
    await expect(api("/status")).resolves.toEqual({ ok: 1 });
    expect(bridge).not.toHaveBeenCalled();
    $pageOpen.set(true);
    await expect(api("/status", { limit: 5 })).resolves.toEqual({ held: true });
    expect(bridge).toHaveBeenCalledWith({ path: "/api/plugins/hermes_otel/status?limit=5", profile: "director", connectionId: "c1" });
    expect(calls.length).toBe(1);
  });
});

describe("agent model", () => {
  it("treats a missing connection as this device and compares backend profiles", () => {
    expect(sameAgent({ connectionId: "local", profile: "default" }, { connectionId: "", profile: "default" })).toBe(true);
    expect(sameAgent({ connectionId: "c1", profile: "work", targetProfile: "default" }, { connectionId: "c1", profile: "default" })).toBe(true);
    expect(sameAgent({ connectionId: "c1", profile: "a" }, { connectionId: "c2", profile: "a" })).toBe(false);
  });

  it("keeps the heading of an unreachable machine with no agents", () => {
    const { groups, hidden } = groupAgents(ROSTER, []);
    expect(groups.map((g) => [g.source.label, g.agents.length])).toEqual([
      ["This Mac", 2],
      ["hermes.lan", 2],
      ["vps", 0],
    ]);
    expect(hidden).toEqual([]);
  });
});
