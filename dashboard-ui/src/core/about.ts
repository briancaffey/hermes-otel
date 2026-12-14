// The About view's data (`GET /about`, 2.0): versions read from the running
// process, the active mode, every destination with what it writes and reads,
// the config file and the links. Pure helpers, shared by both UIs.

export type Signal = "traces" | "metrics" | "logs";

export type Destination = {
  kind: "local_store" | "backend";
  name: string | null;
  type: string | null;
  enabled: boolean;
  mode: string;
  signals: Partial<Record<Signal, { written: boolean; readable: boolean }>>;
  rows: Partial<Record<Signal, number | null>> | null;
  size_bytes: number | null;
  path: string | null;
  origin?: string;
  note?: string | null;
  exists?: boolean;
  error?: string | null;
};

export type AboutReport = {
  versions: {
    plugin: string | null;
    hermes: string | null;
    opentelemetry_sdk: string | null;
    opentelemetry_semconv: string | null;
    semconv_schema_url: string | null;
    python: string | null;
  };
  mode: string;
  destinations: Destination[];
  config: { path: string | null; path_source: string; exists: boolean; fingerprint: string };
  hermes_home: string;
  links: { label: string; url: string }[];
};

const SIGNALS: Signal[] = ["traces", "metrics", "logs"];

/** The signals a destination writes, or "nothing". */
export function writtenText(d: Destination): string {
  const s = SIGNALS.filter((x) => d.signals[x]?.written);
  return s.length ? s.join(", ") : "nothing";
}

/** The signals the readers may read from a destination, or "nothing". */
export function readableText(d: Destination): string {
  const s = SIGNALS.filter((x) => d.signals[x]?.readable);
  return s.length ? s.join(", ") : "nothing";
}

/** A mode as words: read_write -> "read and write". */
export function modeText(mode: string | null | undefined): string {
  switch (mode) {
    case "read_write":
      return "read and write";
    case "read_only":
      return "read only";
    case "write_only":
      return "write only";
    case "off":
      return "off";
    case "mixed":
      return "mixed (per signal)";
    default:
      return mode || "unknown";
  }
}

/** Bytes as KB / MB, or null when unknown. */
export function sizeText(bytes: number | null | undefined): string | null {
  if (bytes == null) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The local store's row counts in one line ("12 spans, 3 metrics, 0 logs"), or null. */
export function rowsText(d: Destination): string | null {
  if (!d.rows || d.rows.traces == null) return null;
  return `${d.rows.traces} spans, ${d.rows.metrics ?? 0} metrics, ${d.rows.logs ?? 0} logs`;
}

/** The version rows, in display order; a value the process could not read stays null. */
export function versionRows(r: AboutReport): { label: string; value: string | null }[] {
  const v = r.versions;
  return [
    { label: "hermes-otel", value: v.plugin },
    { label: "Hermes", value: v.hermes },
    { label: "OpenTelemetry SDK", value: v.opentelemetry_sdk },
    { label: "Semantic conventions package", value: v.opentelemetry_semconv },
    { label: "Newest semconv schema known", value: v.semconv_schema_url },
    { label: "Python", value: v.python },
  ];
}
