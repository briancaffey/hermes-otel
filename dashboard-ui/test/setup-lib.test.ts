// The settings-report helpers both UIs share: summary, problems, sections, display values.
import { describe, expect, it } from "vitest";

import {
  backendEndpoint,
  configFileWarnings,
  defaultHint,
  displayValue,
  editablePath,
  invalidEnvNotes,
  matchingLineCount,
  queryCapabilities,
  reportBackends,
  setupProblems,
  setupSections,
  setupSummary,
  type SettingsReport,
} from "../src/core/settings-lib";
import { settingField, settingsBackend, settingsReport } from "./desktop/fixtures";

const report = (over: Record<string, any> = {}) => settingsReport(over) as unknown as SettingsReport;

describe("display values", () => {
  it("shows switches as on/off, backends as a count and nothing for unset", () => {
    expect(displayValue({ kind: "bool", value: true })).toBe("on");
    expect(displayValue({ kind: "backends", value: [1, 2] })).toBe("2 configured");
    expect(displayValue({ kind: "int", value: null })).toBeNull();
  });

  it("names the default only under a changed scalar", () => {
    expect(defaultHint(settingField({ changed: true, kind: "int", default: 512, value: 9 }) as any)).toBe("default 512");
    expect(defaultHint(settingField({ changed: true, kind: "bool", default: null, value: true }) as any)).toBe("default unset");
    expect(defaultHint(settingField({ changed: false }) as any)).toBeNull();
  });
});

describe("report readers", () => {
  it("finds the backends, the endpoint and the file to edit", () => {
    const r = report();
    expect(reportBackends(r).map((b) => b.name)).toEqual(["jaeger-local"]);
    expect(reportBackends(null)).toEqual([]);
    expect(backendEndpoint(reportBackends(r)[0])).toBe("http://localhost:4318/v1/traces");
    expect(backendEndpoint({ fields: { base_url: "https://x" } })).toBe("https://x");
    expect(backendEndpoint({ fields: {} })).toBeNull();
    expect(editablePath({ ...r.config, path: null })).toBe(r.config.durable_path);
  });

  it("maps /status to query capabilities and notes rejected variables", () => {
    expect(queryCapabilities([{ name: "a", supported: true, metrics: false, logs: true }])).toEqual({ a: { supported: true, metrics: false, logs: true } });
    expect(queryCapabilities(undefined)).toEqual({});
    expect(invalidEnvNotes([settingField({ env_var: "X", env_invalid: true, kind: "int" }) as any])).toEqual({ X: "not a valid int; ignored" });
  });

  it("counts matching lines and says why the file is not in effect", () => {
    expect(matchingLineCount("a: 1\nb: 2\nab: 3", "A")).toBe(2);
    expect(matchingLineCount("a", " ")).toBe(0);
    const c = report().config;
    expect(configFileWarnings(c)).toEqual([]);
    expect(configFileWarnings({ ...c, exists: false })).toEqual(["file does not exist; defaults and environment variables apply"]);
    expect(configFileWarnings({ ...c, parse_ok: false })[0]).toContain("could not be parsed");
  });
});

describe("setupSummary", () => {
  it("reads the switch, the exporting backends and the local store", () => {
    const s = setupSummary(report());
    expect(s.enabled).toBe(true);
    expect(s.exporting.map((b) => b.name)).toEqual(["jaeger-local"]);
    expect(s.liveStore).toBe(true);
    expect(s.sampleRate).toBe(0.5);
  });

  it("says nothing it was not told", () => {
    const s = setupSummary(report({ fields: [] }));
    expect(s.enabled).toBeNull();
    expect(s.liveStore).toBeNull();
    expect(s.sampleRate).toBeNull();
  });
});

describe("setupProblems", () => {
  it("finds none in a working setup", () => {
    expect(setupProblems(report())).toEqual([]);
  });

  it("puts what stops telemetry first, each with a fix", () => {
    const base = report();
    const silent = settingsBackend(false, {
      name: "quiet",
      signals: { traces: { supported: true, configured: "on", exported: false } },
      credentials: [{ field: "api_key", set: false, source: null }],
    });
    const forced = settingsBackend(false, { name: "loud", signals: { logs: { supported: false, configured: "on", exported: true } } });
    const problems = setupProblems(
      report({
        config: { ...base.config, unknown_keys: [{ key: "tpyo", note: null }], deprecated_keys: [{ key: "log_level", note: null }] },
        env_notices: ["OTEL_KEY is set without its opt-in"],
        fields: [
          settingField({ key: "enabled", value: false, source: "env", env_var: "HERMES_OTEL_ENABLED" }),
          settingField({ key: "flush_interval_ms", kind: "int", env_var: "HERMES_OTEL_FLUSH", env_invalid: true, env_raw: "soon" }),
          settingField({ key: "backends", kind: "backends", group: "Backends", value: [silent, forced] }),
        ],
      })
    );
    const levels = problems.map((p) => p.level);
    expect(levels.indexOf("warn")).toBeGreaterThan(levels.lastIndexOf("bad"));
    expect(problems[0]).toMatchObject({ id: "disabled", fix: "Unset HERMES_OTEL_ENABLED or set it to true, then restart the gateway." });
    const ids = problems.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining(["cred-quiet-api_key", "silent-quiet", "forced-loud-logs", "env-flush_interval_ms", "unknown-tpyo", "deprecated", "notice-0"])
    );
    expect(problems.find((p) => p.id === "env-flush_interval_ms")?.title).toContain("HERMES_OTEL_FLUSH=soon");
  });

  it("does not call a read_only destination silent", () => {
    const reader = settingsBackend(false, {
      name: "relay",
      signals: { traces: { supported: true, configured: "auto", exported: false, mode: "read_only", readable: true } },
    });
    const ids = setupProblems(report({ fields: [settingField({ key: "backends", kind: "backends", group: "Backends", value: [reader] })] })).map((p) => p.id);
    expect(ids).not.toContain("silent-relay");
  });
});

describe("setupSections", () => {
  it("lists the overview, the backends, each non-empty group, the file and the environment", () => {
    expect(setupSections(report()).map((s) => [s.id, s.count])).toEqual([
      ["overview", undefined],
      ["backends", 1],
      ["group:General", 2],
      ["group:Content capture", 1],
      ["group:Dashboard", 1],
      ["file", undefined],
      ["env", 1],
    ]);
  });
});
