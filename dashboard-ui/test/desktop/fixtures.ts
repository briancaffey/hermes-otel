// Payloads the plugin's routes answer, shared by the Desktop view tests.
export const NOW_NS = Date.now() * 1e6;

export function liveSpan(over: Record<string, any> = {}) {
  return {
    trace_id: "t1",
    span_id: "s1",
    parent_span_id: null,
    name: "agent",
    start_time_unix_nano: NOW_NS - 2e9,
    end_time_unix_nano: NOW_NS - 1e9,
    duration_ms: 1000,
    status: "OK",
    attributes: {
      "hermes.session_id": "sess-1",
      "gen_ai.request.model": "gpt-4o-mini",
      "gen_ai.usage.total_tokens": 42,
      "hermes.cost.usage": 0.0012,
      "input.value": "hello",
      "output.value": "world",
    },
    seq: 1,
    ...over,
  };
}

/** One row of `/local/traces` (lib.LiveTrace). */
export function liveTrace(over: Record<string, any> = {}) {
  return {
    traceId: "t1",
    rootName: "agent",
    rootKind: "agent",
    service: "hermes",
    startNs: NOW_NS - 2e9,
    endNs: NOW_NS - 1e9,
    durationMs: 1000,
    spanCount: 3,
    model: "gpt-4o-mini",
    tokens: 42,
    cost: 0.0012,
    error: false,
    session: "sess-1",
    root: liveSpan(),
    ...over,
  };
}

export const LIVE_STATUS = { live: true, spans: 3, path: "/tmp/hermes_otel_local.db" };
export const STATUS = {
  configured: true,
  active: "jaeger-local",
  available: [{ name: "jaeger-local", type: "jaeger", supported: true, metrics: false, logs: false }],
};

/** One field of `/settings` (settings-lib SettingField). */
export function settingField(over: Record<string, any>) {
  return {
    key: "k",
    group: "General",
    kind: "bool",
    description: "d",
    env_var: null,
    source: "default",
    default: null,
    file_value: null,
    file_invalid: false,
    env_raw: null,
    env_invalid: false,
    value: null,
    changed: false,
    ...over,
  };
}

/** One backend of the `/settings` report (settings-lib BackendSummary); `reveal` shows its key. */
export function settingsBackend(reveal = false, over: Record<string, any> = {}) {
  return {
    type: "jaeger",
    name: "jaeger-local",
    display_type: "Jaeger",
    known_type: true,
    docs_path: "/backends/jaeger",
    ui: { url: "http://localhost:16686", source: "derived", note: "derived from the endpoint" },
    signals: {
      traces: { supported: true, configured: "auto", exported: true },
      metrics: { supported: false, configured: "auto", exported: false },
      logs: { supported: false, configured: "auto", exported: false },
    },
    metrics_temporality: { value: "cumulative", source: "default" },
    fields: { endpoint: "http://localhost:4318/v1/traces" },
    query_fields: {},
    headers: null,
    credentials: [{ field: "api_key", set: true, source: "api_key_env JAEGER_KEY", value: reveal ? "sk-revealed-123" : "••••" }],
    ...over,
  };
}

/** `/settings`: a file with one backend, previews on, nothing wrong. */
export function settingsReport(over: Record<string, any> = {}, reveal = false) {
  return {
    resolved_at: Date.now() / 1000,
    reveal,
    config: {
      path: "/home/me/.hermes/hermes_otel.yaml",
      path_source: "durable",
      exists: true,
      parse_ok: true,
      mtime: Date.now() / 1000 - 60,
      raw: "backends:\n  - type: jaeger\n    name: jaeger-local\n",
      raw_error: null,
      durable_path: "/home/me/.hermes/hermes_otel.yaml",
      legacy_path: "/plugins/hermes_otel/config.yaml",
      unknown_keys: [],
      fingerprint: "0a1b2c3d4e5f",
    },
    counts: { env: 1, file: 1, default: 3, changed: 2 },
    groups: ["General", "Content capture", "Dashboard", "Backends"],
    fields: [
      settingField({ key: "enabled", description: "Master switch; `false` exports nothing", env_var: "HERMES_OTEL_ENABLED", default: true, value: true }),
      settingField({
        key: "sample_rate",
        kind: "float",
        description: "Head sampling ratio",
        env_var: "HERMES_OTEL_SAMPLE_RATE",
        source: "env",
        env_raw: "0.5",
        value: 0.5,
        changed: true,
      }),
      settingField({
        key: "content_capture",
        group: "Content capture",
        kind: "str",
        description: "How much content spans carry",
        env_var: "HERMES_OTEL_CONTENT_CAPTURE",
        default: "preview",
        value: "preview",
      }),
      settingField({
        key: "local_store_enabled",
        group: "Dashboard",
        description: "Write to the local store",
        env_var: "HERMES_OTEL_LOCAL_STORE_ENABLED",
        default: true,
        value: true,
      }),
      settingField({
        key: "backends",
        group: "Backends",
        kind: "backends",
        description: "Where telemetry goes",
        source: "file",
        default: [],
        value: [settingsBackend(reveal)],
        changed: true,
      }),
    ],
    effective_yaml: "enabled: true  # default\nsample_rate: 0.5  # env\n",
    env: [
      { name: "HERMES_OTEL_SAMPLE_RATE", group: "override", description: "sets sample_rate", set: true, value: "0.5", maps_to: "sample_rate" },
      { name: "HERMES_OTEL_DEBUG", group: "plugin", description: "debug log", set: false, value: null, maps_to: null },
    ],
    env_notices: [],
    process: {
      role: "dashboard",
      pid: 4242,
      python: "3.12",
      plugin_version: "1.33.5",
      hermes_home: "/home/me/.hermes",
      note: "resolved by the dashboard process",
    },
    capture_summary: { mode: "preview", detail: "previews only", conversation_history: false, logs: false, sender_id: false },
    ...over,
  };
}

/** One result of a backend's `/traces/search` (an adapter's card: the root span's attributes). */
export function backendCard(id: string, session: string | null, over: Record<string, any> = {}) {
  const attrs: Record<string, any> = {
    "llm.model_name": "gpt-4o-mini",
    "gen_ai.usage.total_tokens": 100,
    "hermes.cost.usage": 0.002,
    ...(session ? { "hermes.session_id": session } : {}),
  };
  for (const [k, v] of Object.entries(over.attrs || {})) attrs[k] = v;
  return {
    traceID: id,
    rootTraceName: over.name || "agent",
    rootServiceName: "hermes",
    startTimeUnixNano: String(over.startNs ?? NOW_NS - 60e9),
    durationMs: over.durationMs ?? 1500,
    spanCount: over.spanCount ?? 4,
    spanSets: [
      {
        spans: [
          {
            name: over.name || "agent",
            attributes: Object.entries(attrs).map(([key, v]) => ({ key, value: typeof v === "number" ? { doubleValue: v } : { stringValue: String(v) } })),
          },
        ],
      },
    ],
  };
}
