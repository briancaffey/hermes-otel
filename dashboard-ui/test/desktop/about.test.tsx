// The About view (2.0): versions, the destinations table with each mode and
// what is written and read, the config file and the links, all from /about.
import React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { readableText, rowsText, sizeText, writtenText, type AboutReport } from "../../src/core/about";
import { AboutView } from "../../src/desktop/views/about";
import { serve } from "../desktop-harness";
import { mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const sig = (written: boolean, readable: boolean) => ({ traces: { written, readable }, metrics: { written, readable }, logs: { written, readable } });

const ABOUT: AboutReport = {
  versions: {
    plugin: "2.0.0",
    hermes: null,
    opentelemetry_sdk: "1.41.0",
    opentelemetry_semconv: "0.62b0",
    semconv_schema_url: "https://opentelemetry.io/schemas/1.40.0",
    python: "3.13.2",
  },
  mode: "read_write",
  destinations: [
    {
      kind: "local_store",
      name: "Local store",
      type: "local_store",
      enabled: true,
      mode: "read_write",
      signals: sig(true, true),
      rows: { traces: 12, metrics: 3, logs: 0 },
      size_bytes: 2048,
      path: "/h/hermes_otel_local.db",
    },
    {
      kind: "backend",
      name: "relay-phoenix-1",
      type: "phoenix",
      enabled: true,
      mode: "read_only",
      signals: sig(false, true),
      rows: null,
      size_bytes: null,
      path: "http://localhost:6006/v1/traces",
      origin: "relay",
    },
    {
      kind: "backend",
      name: "out",
      type: "jaeger",
      enabled: true,
      mode: "write_only",
      signals: sig(true, false),
      rows: null,
      size_bytes: null,
      path: "http://localhost:4318/v1/traces",
      origin: "config",
    },
  ],
  config: { path: "/h/hermes_otel.yaml", path_source: "durable", exists: true, fingerprint: "abc123def456" },
  hermes_home: "/h",
  links: [
    { label: "Documentation", url: "https://example.invalid/docs/" },
    { label: "Changelog", url: "https://example.invalid/CHANGELOG.md" },
  ],
};

describe("About helpers", () => {
  it("says what each destination writes and reads", () => {
    expect(writtenText(ABOUT.destinations[0])).toBe("traces, metrics, logs");
    expect(writtenText(ABOUT.destinations[1])).toBe("nothing");
    expect(readableText(ABOUT.destinations[2])).toBe("nothing");
    expect(rowsText(ABOUT.destinations[0])).toBe("12 spans, 3 metrics, 0 logs");
    expect(rowsText(ABOUT.destinations[1])).toBeNull();
    expect(sizeText(2048)).toBe("2.0 KB");
  });
});

describe("About view", () => {
  it("shows the versions, every destination with its mode, the config file and the links", async () => {
    serve({ "/about": ABOUT });
    view = await mount(<AboutView />);
    const text = view.text();
    expect(text).toContain("1.41.0");
    expect(text).toContain("0.62b0");
    expect(text).toContain("not reported"); // Hermes version absent outside Hermes
    expect(text).toContain("relay-phoenix-1");
    expect(text).toContain("from NeMo Relay");
    expect(text).toContain("read only");
    expect(text).toContain("write only");
    expect(text).toContain("12 spans, 3 metrics, 0 logs");
    expect(text).toContain("/h/hermes_otel.yaml");
    expect(text).toContain("Changelog");
    expect(view.el.querySelectorAll("tbody tr").length).toBe(3);
  });
});
