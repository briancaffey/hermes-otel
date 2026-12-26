// Settings → Plugins → OpenTelemetry: the plugin's preferences and its two sub-pages.
import React from "react";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { $prefs, $view, DEFAULT_PREFS } from "../../src/desktop/state";
import { comboKeys, registerSettings } from "../../src/desktop/surfaces/settings";
import { serve } from "../desktop-harness";
import { STATUS, settingsReport } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

let page: Mounted | null = null;
afterEach(() => {
  page?.unmount();
  page = null;
  $prefs.set(DEFAULT_PREFS);
  $view.set("live");
});

const ROUTES = { "/settings": settingsReport(), "/status": STATUS };

/** What `registerSettings` hands the app. */
function registered(): any {
  let page: any = null;
  registerSettings({ registerSettingsPage: (p: any) => (page = p) });
  return page;
}

async function render(component: React.ComponentType): Promise<Mounted> {
  serve(ROUTES);
  return mount(React.createElement(component));
}

describe("registerSettings", () => {
  it("registers one page with Backends and About beneath it", () => {
    const p = registered();
    expect(p).toMatchObject({ id: "settings", title: "OpenTelemetry", icon: "broadcast" });
    expect(p.children.map((c: any) => c.id)).toEqual(["backends", "about"]);
  });

  it("does nothing on a Desktop without plugin settings pages", () => {
    expect(() => registerSettings({})).not.toThrow();
  });
});

describe("Preferences page", () => {
  it("wraps its content in the settings root", async () => {
    page = await render(registered().render);
    expect(page.el.querySelector(".ho-settings")).not.toBeNull();
  });

  it("edits the refresh interval, the pings, the start view and the status-bar item", async () => {
    page = await render(registered().render);
    await click(page, "10 s");
    expect($prefs.get().pollSeconds).toBe(10);

    const toggle = async (label: string) => {
      const input = [...page!.el.querySelectorAll("label")].find((l) => l.textContent?.includes(label))!.querySelector("input")!;
      await act(async () => input.click());
    };
    await toggle("Show MCP connection traffic");
    expect($prefs.get().showPings).toBe(true);
    expect($prefs.get().hideFailedMcp).toBe(true);
    await toggle("Hide failed MCP connection traffic too");
    expect($prefs.get().hideFailedMcp).toBe(false);
    const part = async (label: string) => {
      await act(async () => page!.el.querySelector<HTMLInputElement>(`.ho-map-list input[aria-label="${label}"]`)!.click());
    };
    await part("Status-bar item");
    expect($prefs.get().statusItem).toBe(false);
    expect(DEFAULT_PREFS.agentPicker).toBe(false);
    await part("Agent menu");
    expect($prefs.get().agentPicker).toBe(true);

    const select = page.el.querySelector("select")!;
    await act(async () => {
      select.value = "metrics";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect($prefs.get().startView).toBe("metrics");
  });

  it("draws where each part is and turns one on or off from the drawing", async () => {
    page = await render(registered().render);
    const parts = (sel: string) => [...page!.el.querySelectorAll<HTMLButtonElement>(sel)];
    // Two windows: a chat (sidebar entry, chat button, pane, status item) and the page (sidebar entry, agent menu, status item).
    expect(page.el.querySelectorAll(".ho-map-window")).toHaveLength(2);
    expect(parts(".ho-map-part.ho-map-on").length).toBe(6);
    expect(parts(".ho-map-agent")[0].className).toContain("ho-map-off");
    expect(parts(".ho-map-nav")[0].disabled).toBe(true);
    expect(page.text()).toContain("always on");
    expect(page.text()).not.toContain("Pinned agent label");

    await act(async () => parts(".ho-map-pane")[0].click());
    expect($prefs.get().chatPane).toBe(false);
    await act(async () => parts(".ho-map-agent")[0].click());
    expect($prefs.get().agentPicker).toBe(true);
    await click(page, "Words");
    expect($prefs.get().agentLabel).toBe("words");
  });

  it("resets to the defaults", async () => {
    $prefs.set({ ...DEFAULT_PREFS, pollSeconds: 30, showPings: true });
    page = await render(registered().render);
    await click(page, "Reset to defaults");
    expect($prefs.get()).toEqual(DEFAULT_PREFS);
  });

  it("shows the shortcut and the palette commands", async () => {
    page = await render(registered().render);
    expect(page.text()).toContain("Open OpenTelemetry");
    expect(page.el.querySelector("kbd")?.textContent).toBe(comboKeys("mod+alt+o").join("+"));
    expect(page.text()).toContain("OpenTelemetry: Show Setup");
    expect(page.text()).toContain("OpenTelemetry: Refresh");
  });

  it("names the keys of a combination", () => {
    expect(comboKeys("mod+alt+o").at(-1)).toBe("O");
    expect(comboKeys("mod+alt+o")).toHaveLength(3);
  });
});

describe("Backends sub-page", () => {
  it("lists the backends in brief and opens the Setup view", async () => {
    page = await render(registered().children[0].render);
    expect(page.text()).toContain("jaeger-local");
    expect(page.text()).toContain("http://localhost:4318/v1/traces");
    expect(page.text()).not.toContain("api_key");
    await click(page, "Open the Setup view");
    expect($view.get()).toBe("setup");
  });
});

describe("About sub-page", () => {
  it("shows the version, the config path and the links", async () => {
    page = await render(registered().children[1].render);
    expect(page.text()).toContain("hermes-otel 1.33.5");
    expect(page.text()).toContain("/home/me/.hermes/hermes_otel.yaml");
    expect(page.text()).toContain("Documentation");
    expect(page.text()).toContain("GitHub repository");
  });
});
