// Pure helpers for the Settings tab (tested in test/settings.test.ts).
// The shapes mirror hermes_otel/settings_report.py.

export type Source = "env" | "file" | "default";

export type SettingField = {
  key: string;
  group: string;
  kind: "bool" | "int" | "float" | "str" | "map" | "backends";
  description: string;
  env_var: string | null;
  source: Source;
  default: any;
  file_value: any;
  file_invalid: boolean;
  env_raw: string | null;
  env_invalid: boolean;
  value: any;
  changed: boolean;
  derived_from?: string[] | null;
};

export type EnvEntry = {
  name: string;
  group: string;
  description: string;
  set: boolean;
  value: string | null;
  maps_to: string | null;
};

export type SignalState = {
  supported: boolean; // the backend type accepts this OTLP signal
  configured: "on" | "off" | "auto"; // what the entry says
  exported: boolean; // what the plugin wires (backends.resolve)
  mode?: string; // the signal's resolved mode (2.0)
  readable?: boolean; // whether the readers may read it (2.0)
};

export type BackendSummary = {
  type: string;
  name: string;
  display_type: string;
  known_type: boolean;
  docs_path: string | null;
  ui: { url: string | null; source: "file" | "derived" | null; note: string };
  signals: Record<string, SignalState>;
  metrics_temporality: { value: string; source: string };
  fields: Record<string, any>;
  query_fields: Record<string, any>;
  headers: Record<string, any> | null;
  credentials: { field: string; set: boolean; source: string | null; value?: string }[];
};

/** What the dashboard's /status says it can query from a backend. */
export type QueryCapability = { supported: boolean; metrics: boolean; logs: boolean };

export const SIGNALS = ["traces", "metrics", "logs"] as const;

export type SignalPill = { label: string; cls: "on" | "off" | "na" | "forced"; title: string };

/** One signal pill on a backend card: support by the type and the export state, with the why. */
export function signalPill(signal: string, s: SignalState, typeName: string): SignalPill {
  const how = s.configured === "auto" ? "by default" : `${signal}: ${s.configured === "on"} in the config file`;
  if (s.exported && s.supported) {
    return { label: `${signal} on`, cls: "on", title: `${typeName} accepts OTLP ${signal}; exported (${how})` };
  }
  if (s.exported) {
    return {
      label: `${signal} forced`,
      cls: "forced",
      title: `${typeName} does not accept OTLP ${signal}, but the entry sets ${signal}: true; exports fail unless a collector fronts it`,
    };
  }
  if (s.supported) {
    return { label: `${signal} off`, cls: "off", title: `${typeName} accepts OTLP ${signal}; not exported (${how})` };
  }
  return { label: `${signal} n/a`, cls: "na", title: `${typeName} does not accept OTLP ${signal}; not exported` };
}

/** "dashboard queries traces, metrics" line; null when /status was unavailable. */
export function queryCapabilityLine(q: QueryCapability | undefined, typeName: string): { text: string; title: string } | null {
  if (!q) return null;
  if (!q.supported) {
    return {
      text: "not queryable from this dashboard",
      title: `no query adapter for ${typeName}; the Traces, Metrics and Logs tabs use the Local store source or another backend`,
    };
  }
  const what = ["traces", ...(q.metrics ? ["metrics"] : []), ...(q.logs ? ["logs"] : [])];
  return {
    text: `dashboard queries ${what.join(", ")}`,
    title: `the Traces${q.metrics ? ", Metrics" : ""}${q.logs ? ", Logs" : ""} tab${what.length > 1 ? "s" : ""} can read from this backend`,
  };
}

/** The type badge is shown only when it adds something to the name. */
export function showTypeBadge(b: Pick<BackendSummary, "name" | "type" | "display_type">): boolean {
  const n = b.name.toLowerCase();
  return n !== b.type.toLowerCase() && n !== b.display_type.toLowerCase();
}

export type SettingsReport = {
  resolved_at: number;
  reveal: boolean;
  config: {
    path: string | null;
    path_source: "env" | "durable" | "legacy" | "explicit" | "none";
    exists: boolean;
    parse_ok: boolean;
    mtime: number | null;
    raw: string | null;
    raw_error: string | null;
    durable_path: string;
    legacy_path: string;
    unknown_keys: { key: string; note: string | null }[];
    deprecated_keys?: { key: string; note: string | null }[];
    /** Short fingerprint of the resolved configuration; the plugin logs the same value at init (#484). */
    fingerprint?: string;
  };
  counts: { env: number; file: number; default: number; changed: number };
  groups: string[];
  fields: SettingField[];
  effective_yaml: string;
  env: EnvEntry[];
  /** Vendor credentials present without their OTEL_* opt-in (env-var mode only); empty otherwise. */
  env_notices?: string[];
  process: {
    role: string;
    pid: number;
    python: string;
    plugin_version: string | null;
    hermes_home: string;
    note: string;
  };
  capture_summary: { mode: "off" | "preview" | "full"; detail: string; conversation_history: boolean; logs: boolean; sender_id: boolean };
};

export const DOCS_BASE = "https://briancaffey.github.io/hermes-otel";

export type DescToken = { t: "text" | "code" | "link"; v: string; href?: string };

/** Split a FIELD_DOCS line into text, `code` and [link](/path) tokens. */
export function renderDescription(desc: string): DescToken[] {
  const out: DescToken[] = [];
  const re = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(desc))) {
    if (m.index > last) out.push({ t: "text", v: desc.slice(last, m.index) });
    if (m[1] != null) out.push({ t: "code", v: m[1] });
    else out.push({ t: "link", v: m[2], href: m[3].startsWith("/") ? DOCS_BASE + m[3] : m[3] });
    last = m.index + m[0].length;
  }
  if (last < desc.length) out.push({ t: "text", v: desc.slice(last) });
  return out;
}

/** A one-line, searchable rendering of a field's value. */
export function fmtSettingValue(f: Pick<SettingField, "kind" | "value">): string {
  const v = f.value;
  if (v == null) return "unset";
  if (f.kind === "bool") return v ? "true" : "false";
  if (f.kind === "backends") {
    const n = Array.isArray(v) ? v.length : 0;
    return n === 1 ? "1 backend" : `${n} backends`;
  }
  if (f.kind === "map") {
    return Object.entries(v as Record<string, any>)
      .map(([k, x]) => `${k}=${x}`)
      .join(", ");
  }
  return String(v);
}

export function filterFields(fields: SettingField[], opts: { query?: string; changedOnly?: boolean }): SettingField[] {
  const q = (opts.query || "").trim().toLowerCase();
  return fields.filter((f) => {
    if (opts.changedOnly && !f.changed && !f.env_invalid && !f.file_invalid) return false;
    if (!q) return true;
    const hay = [f.key, f.group, f.description, fmtSettingValue(f), f.env_var || "", f.source].join(" ").toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
}

export function groupFields(fields: SettingField[], groups: string[]): { group: string; fields: SettingField[] }[] {
  const order = groups.length ? groups : Array.from(new Set(fields.map((f) => f.group)));
  return order.map((g) => ({ group: g, fields: fields.filter((f) => f.group === g) })).filter((g) => g.fields.length > 0);
}

export function pathSourceLabel(ps: SettingsReport["config"]["path_source"]): string {
  switch (ps) {
    case "env":
      return "HERMES_OTEL_CONFIG";
    case "durable":
      return "$HERMES_HOME/hermes_otel.yaml";
    case "legacy":
      return "plugin directory (legacy location)";
    case "explicit":
      return "explicit path";
    default:
      return "no config file";
  }
}

export const ENV_GROUP_LABELS: Record<string, string> = {
  override: "Setting overrides (HERMES_OTEL_*)",
  plugin: "Plugin",
  hermes: "Hermes",
  backend: "Backends: single-backend mode and credential fallbacks",
  otel: "OpenTelemetry SDK",
  other: "Other OTEL_* / HERMES_OTEL_* variables set here",
};
const ENV_GROUP_ORDER = ["override", "plugin", "hermes", "backend", "otel", "other"];

export function groupEnv(env: EnvEntry[], showUnset: boolean, query = ""): { group: string; label: string; entries: EnvEntry[] }[] {
  const seen = new Set<string>();
  const q = query.trim().toLowerCase();
  const matches = (e: EnvEntry) => !q || [e.name, e.description, e.value || "", e.maps_to || ""].join(" ").toLowerCase().includes(q);
  const groups = [...ENV_GROUP_ORDER, ...env.map((e) => e.group).filter((g) => !ENV_GROUP_ORDER.includes(g))];
  return groups
    .filter((g) => (seen.has(g) ? false : (seen.add(g), true)))
    .map((g) => ({
      group: g,
      label: ENV_GROUP_LABELS[g] || g,
      entries: env.filter((e) => e.group === g && (showUnset || e.set) && matches(e)),
    }))
    .filter((g) => g.entries.length > 0);
}

/** "3 set · 41 known" for the Environment view header. */
export function envCounts(env: EnvEntry[]): { set: number; known: number } {
  return { set: env.filter((e) => e.set).length, known: env.length };
}

/** Short explanation of why a value is what it is, shown under the value. */
export function sourceNote(f: SettingField): string | null {
  if (f.env_invalid && f.env_var) return `${f.env_var}=${f.env_raw} is not a valid ${f.kind}; ignored`;
  if (f.derived_from && f.derived_from.length) return `follows ${f.derived_from.join(", ")}`;
  if (f.file_invalid) return `file value "${f.file_value}" is not a valid ${f.kind}; ignored`;
  if (f.source === "env" && f.file_value != null) return `overrides the file's ${fmtSettingValue({ kind: f.kind, value: f.file_value })}`;
  if (f.source === "env" && f.env_var) return `from ${f.env_var}`;
  return null;
}

// ── shared by the dashboard's Settings tab and the Desktop Setup view ──────

export const REPO_URL = "https://github.com/briancaffey/hermes-otel";

/** What each value origin means, for the small origin label beside a value. */
export const SOURCE_TITLES: Record<Source, string> = {
  env: "set by a HERMES_OTEL_* environment variable",
  file: "set in the config file",
  default: "the built-in default",
};

/** A scalar field's value as shown beside it: on/off for switches, null when unset. Maps are drawn entry by entry. */
export function displayValue(f: Pick<SettingField, "kind" | "value">): string | null {
  const v = f.value;
  if (v == null) return null;
  if (f.kind === "bool") return v ? "on" : "off";
  if (f.kind === "backends") return `${Array.isArray(v) ? v.length : 0} configured`;
  return String(v);
}

/** "default 512" under a value that differs from its default; null when it does not or cannot say. */
export function defaultHint(f: SettingField): string | null {
  if (!f.changed || f.kind === "backends" || f.kind === "map") return null;
  return `default ${displayValue({ kind: f.kind, value: f.default }) ?? "unset"}`;
}

/** The configured backends, as the report's `backends` field lists them. */
export function reportBackends(r: Pick<SettingsReport, "fields"> | null | undefined): BackendSummary[] {
  return (r?.fields.find((f) => f.key === "backends")?.value as BackendSummary[]) || [];
}

/** The value of one field of the report, or undefined when the report has no such field. */
export function fieldValue(r: Pick<SettingsReport, "fields">, key: string): any {
  return r.fields.find((f) => f.key === key)?.value;
}

/** What /status says each backend can be queried for, by backend name. */
export function queryCapabilities(
  available: { name: string; supported: boolean; metrics: boolean; logs: boolean }[] | null | undefined
): Record<string, QueryCapability> {
  const out: Record<string, QueryCapability> = {};
  for (const a of available || []) out[a.name] = { supported: a.supported, metrics: a.metrics, logs: a.logs };
  return out;
}

/** Environment variables whose value the plugin rejected, with why, by variable name. */
export function invalidEnvNotes(fields: SettingField[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) if (f.env_invalid && f.env_var) out[f.env_var] = `not a valid ${f.kind}; ignored`;
  return out;
}

/** How many lines of `text` contain `query` (case-insensitive); 0 for an empty query. */
export function matchingLineCount(text: string, query: string): number {
  const q = query.trim().toLowerCase();
  return q ? text.split("\n").filter((l) => l.toLowerCase().includes(q)).length : 0;
}

/** Why the config file is not in effect, when it is not. */
export function configFileWarnings(c: SettingsReport["config"]): string[] {
  const out: string[] = [];
  if (c.path && !c.exists) out.push("file does not exist; defaults and environment variables apply");
  if (c.exists && !c.parse_ok) out.push("file could not be parsed; defaults and environment variables apply");
  return out;
}

/** The file a person edits to change a setting: the one in use, else where one would be read from. */
export function editablePath(c: SettingsReport["config"]): string {
  return c.path || c.durable_path;
}

/** Where a backend receives telemetry: its endpoint, or the base URL of a type configured by one. */
export function backendEndpoint(b: Pick<BackendSummary, "fields">): string | null {
  const v = b.fields.endpoint ?? b.fields.base_url;
  return v == null || v === "" ? null : String(v);
}

/** The signals the plugin sends to a backend. */
export function exportedSignals(b: Pick<BackendSummary, "signals">): string[] {
  return SIGNALS.filter((s) => b.signals[s]?.exported);
}

/** The setup at a glance: on or off, where telemetry goes, what content it carries. */
export type SetupSummary = {
  /** The master switch; null when the report does not carry it. */
  enabled: boolean | null;
  backends: BackendSummary[];
  /** Backends that receive at least one signal. */
  exporting: BackendSummary[];
  /** Whether the in-process local store is written; null when the report does not say. */
  liveStore: boolean | null;
  sampleRate: number | null;
  capture: SettingsReport["capture_summary"] | null;
};

export function setupSummary(r: SettingsReport): SetupSummary {
  const backends = reportBackends(r);
  const bool = (key: string) => {
    const v = fieldValue(r, key);
    return typeof v === "boolean" ? v : null;
  };
  const rate = fieldValue(r, "sample_rate");
  return {
    enabled: bool("enabled"),
    backends,
    exporting: backends.filter((b) => exportedSignals(b).length > 0),
    liveStore: bool("local_store_enabled"),
    sampleRate: typeof rate === "number" ? rate : null,
    capture: r.capture_summary || null,
  };
}

/** Something about the setup that does not work as written, and what to do about it. */
export type SetupProblem = {
  id: string;
  level: "bad" | "warn";
  title: string;
  /** What to do; null when the title already says it. */
  fix: string | null;
  /** The setting or backend it concerns, to point at in the UI. */
  subject?: string;
};

/** Every problem the report shows, the ones that stop telemetry first. */
export function setupProblems(r: SettingsReport): SetupProblem[] {
  const out: SetupProblem[] = [];
  const c = r.config;
  const path = editablePath(c);
  const enabled = r.fields.find((f) => f.key === "enabled");
  if (enabled && enabled.value === false) {
    out.push({
      id: "disabled",
      level: "bad",
      title: "The plugin is switched off: no hooks run and nothing is exported",
      fix:
        enabled.source === "env" && enabled.env_var
          ? `Unset ${enabled.env_var} or set it to true, then restart the gateway.`
          : `Set enabled: true in ${path}, then restart the gateway.`,
      subject: "enabled",
    });
  }
  if (c.exists && !c.parse_ok) {
    out.push({
      id: "parse",
      level: "bad",
      title: "The config file could not be parsed",
      fix: `Fix the YAML in ${c.path}; until then defaults and environment variables apply.`,
    });
  }
  for (const b of reportBackends(r)) {
    for (const cred of b.credentials) {
      if (cred.set) continue;
      out.push({
        id: `cred-${b.name}-${cred.field}`,
        level: "bad",
        title: `${b.name}: ${cred.field} is not set`,
        fix: cred.source ? `${cred.source}.` : `Set ${cred.field} on the ${b.name} entry, or the environment variable it reads.`,
        subject: b.name,
      });
    }
    for (const sig of SIGNALS) {
      const st = b.signals[sig];
      if (st && st.exported && !st.supported) {
        out.push({
          id: `forced-${b.name}-${sig}`,
          level: "warn",
          title: `${b.name}: ${signalPill(sig, st, b.display_type).title}`,
          fix: null,
          subject: b.name,
        });
      }
    }
    // A destination the readers read (a read_only entry, 2.0) is doing its
    // job when nothing is exported to it.
    if (!exportedSignals(b).length && !SIGNALS.some((s) => b.signals[s]?.readable)) {
      out.push({
        id: `silent-${b.name}`,
        level: "warn",
        title: `${b.name} receives no signal`,
        fix: "Every signal is off or not accepted by this type; switch one on in the entry or remove it.",
        subject: b.name,
      });
    }
  }
  if (c.path && !c.exists) {
    out.push({
      id: "missing",
      level: "warn",
      title: `${c.path} does not exist`,
      fix: "Defaults and environment variables apply. Create the file to change settings.",
    });
  }
  for (const f of r.fields) {
    if (f.env_invalid && f.env_var)
      out.push({ id: `env-${f.key}`, level: "warn", title: sourceNote(f) || f.key, fix: `Correct or unset ${f.env_var}.`, subject: f.key });
    else if (f.file_invalid)
      out.push({ id: `file-${f.key}`, level: "warn", title: sourceNote(f) || f.key, fix: `Correct ${f.key} in ${path}.`, subject: f.key });
  }
  for (const u of c.unknown_keys) {
    if (u.note) continue;
    out.push({
      id: `unknown-${u.key}`,
      level: "warn",
      title: `${u.key} is not a known setting`,
      fix: "The plugin ignores it; check the spelling against the configuration reference.",
      subject: u.key,
    });
  }
  if (c.deprecated_keys?.length) {
    out.push({
      id: "deprecated",
      level: "warn",
      title: `Deprecated spelling: ${c.deprecated_keys.map((k) => k.key).join(", ")}`,
      fix: "The logs: block is the preferred form; see the logs configuration page.",
    });
  }
  (r.env_notices || []).forEach((n, i) => out.push({ id: `notice-${i}`, level: "warn", title: n, fix: null }));
  // The sort is stable: within a level, the order above holds.
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "bad" ? -1 : 1));
}

/** One entry of a settings section list: the overview, the backends, each group of fields, the file and the environment. */
export type SetupSection = { id: string; label: string; count?: number };

export function setupSections(r: SettingsReport): SetupSection[] {
  const groups = groupFields(r.fields, r.groups).filter((g) => g.group !== "Backends");
  return [
    { id: "overview", label: "Overview" },
    { id: "backends", label: "Backends", count: reportBackends(r).length },
    ...groups.map((g) => ({ id: `group:${g.group}`, label: g.group, count: g.fields.length })),
    { id: "file", label: "Config file" },
    { id: "env", label: "Environment", count: envCounts(r.env).set },
  ];
}
