// The Setup view: the plugin's effective configuration, by section.
import React from "react";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { host } from "@hermes/plugin-sdk";

import { LOCAL } from "../../src/core/params";
import { $source } from "../../src/desktop/state";
import { SetupView } from "../../src/desktop/views/setup";
import { serve } from "../desktop-harness";
import { STATUS, settingsBackend, settingsReport } from "./fixtures";
import { click, mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  $source.set(LOCAL);
  host.state.viewport.narrow.set(false);
});

const settings = (path: string) => settingsReport({}, path.includes("reveal=true"));
const ROUTES = { "/settings": settings, "/status": STATUS };

async function toggle(m: Mounted, label: string) {
  const input = m.el.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement | null;
  if (!input) throw new Error(`no switch ${label}`);
  await act(async () => input.click());
  await m.settle();
}

async function search(m: Mounted, text: string) {
  const input = m.el.querySelector('input[type="search"]') as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await m.settle();
}

const navLabels = (m: Mounted) => [...m.el.querySelectorAll(".ho-setup-nav-label")].map((n) => n.textContent);

describe("Setup view", () => {
  it("lists the sections the report has and leads with the health of the setup", async () => {
    serve(ROUTES);
    view = await mount(<SetupView />);
    expect(navLabels(view)).toEqual(["Overview", "Backends", "General", "Content capture", "Dashboard", "Config file", "Environment"]);
    expect(view.text()).toContain("Exporting to jaeger-local");
    expect(view.text()).toContain("hermes-otel 1.33.5");
    expect(view.text()).toContain("preview: previews only");
    expect(view.text()).toContain("/home/me/.hermes/hermes_otel.yaml");
    expect(view.text()).toContain("Agent settings");
    expect(view.text()).not.toContain("Problems");
  });

  it("puts problems first, each with what to do", async () => {
    const report = settingsReport({
      config: { ...settingsReport().config, parse_ok: false },
      fields: [
        ...settingsReport().fields.filter((f: any) => f.key !== "backends"),
        { ...settingsReport().fields[4], value: [settingsBackend(false, { credentials: [{ field: "api_key", set: false, source: null }] })] },
      ],
    });
    serve({ ...ROUTES, "/settings": report });
    view = await mount(<SetupView />);
    expect(view.text()).toContain("2 problems stop telemetry");
    const problems = [...view.el.querySelectorAll(".ho-problem")].map((p) => p.textContent);
    expect(problems[0]).toContain("could not be parsed");
    expect(problems[0]).toContain("Fix the YAML in /home/me/.hermes/hermes_otel.yaml");
    expect(problems[1]).toContain("jaeger-local: api_key is not set");
  });

  it("shows each backend with its endpoint, signals and what the views can read back, and uses it as the source", async () => {
    serve(ROUTES);
    view = await mount(<SetupView />);
    await click(view, "Backends");
    const block = view.el.querySelector('[aria-label="jaeger-local"]')!;
    expect(block.textContent).toContain("http://localhost:4318/v1/traces");
    expect(block.textContent).toContain("traces on");
    expect(block.textContent).toContain("metrics n/a");
    expect(block.textContent).toContain("metrics: does not serve metrics to the tab");
    expect(block.textContent).toContain("••••");
    expect(block.textContent).toContain("api_key_env JAEGER_KEY");
    await click(view, "Use as source");
    expect($source.get()).toBe("jaeger-local");
    expect(view.text()).toContain("views read from here");
  });

  it("re-fetches with reveal and drops the revealed values when switched off", async () => {
    const server = serve(ROUTES);
    view = await mount(<SetupView />);
    await click(view, "Backends");
    expect(server.calls.filter((c) => c.startsWith("/settings"))).toEqual(["/settings?reveal=false"]);
    await toggle(view, "Reveal secrets");
    expect(server.calls).toContain("/settings?reveal=true");
    expect(view.text()).toContain("sk-revealed-123");
    await toggle(view, "Reveal secrets");
    expect(view.text()).not.toContain("sk-revealed-123");
    expect(view.text()).toContain("••••");
  });

  it("shows each option with its value and where it came from", async () => {
    serve(ROUTES);
    view = await mount(<SetupView />);
    await click(view, "General");
    const row = view.el.querySelector("#ho-field-sample_rate")!;
    expect(row.textContent).toContain("0.5");
    expect(row.textContent).toContain("env");
    expect(row.textContent).toContain("from HERMES_OTEL_SAMPLE_RATE");
    expect(view.el.querySelector("#ho-field-enabled code")?.textContent).toBe("false");
  });

  it("filters the options across sections", async () => {
    serve(ROUTES);
    view = await mount(<SetupView />);
    await search(view, "local store");
    expect(view.text()).toContain("local_store_enabled");
    expect(view.text()).not.toContain("sample_rate");
    await search(view, "nothing like this");
    expect(view.text()).toContain("No setting matches");
  });

  it("shows the config file as written and as the effective config", async () => {
    serve(ROUTES);
    view = await mount(<SetupView />);
    await click(view, "Config file");
    expect(view.el.querySelector(".ho-yaml")?.textContent).toContain("name: jaeger-local");
    expect(view.text()).toContain("secrets masked");
    await click(view, "Effective config");
    expect(view.el.querySelector(".ho-yaml")?.textContent).toContain("sample_rate: 0.5  # env");
  });

  it("lists the environment variables that are set, and the unset ones on request", async () => {
    serve(ROUTES);
    view = await mount(<SetupView />);
    await click(view, "Environment");
    expect(view.text()).toContain("1 set of 2");
    expect(view.text()).toContain("HERMES_OTEL_SAMPLE_RATE");
    expect(view.text()).not.toContain("HERMES_OTEL_DEBUG");
    await toggle(view, "Show unset variables");
    expect(view.text()).toContain("HERMES_OTEL_DEBUG");
  });

  it("turns the section list into a strip in a narrow window", async () => {
    host.state.viewport.narrow.set(true);
    serve(ROUTES);
    view = await mount(<SetupView />);
    expect(view.el.querySelector(".ho-setup-nav-strip")).not.toBeNull();
  });

  it("reads a failed request as an error with a retry", async () => {
    serve({ ...ROUTES, "/settings": new Error('500: {"detail":"settings exploded"}') });
    view = await mount(<SetupView />);
    expect(view.el.querySelector("[role=alert]")?.textContent).toContain("settings exploded");
  });
});
