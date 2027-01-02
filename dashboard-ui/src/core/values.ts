// Pure helpers behind the structured attribute views (tested in
// test/values.test.ts): what an attribute value *is* (a conversation, a list
// of tool calls, a JSON object, prose, a command, a list, a number...) and
// the per-key display rules the trace detail applies.

export type MessagePart =
  | { type: "text"; text: string }
  | { type: "tool_call"; id: string | null; name: string; args: any }
  | { type: "image"; src: string }
  | { type: "other"; label: string; value: any };

export type Message = {
  role: string; // system | user | assistant | tool | developer | ...
  parts: MessagePart[];
  toolCallId: string | null; // for role=tool: the call this result answers
  name: string | null; // tool name on a tool result, when given
};

export type ToolCall = { id: string | null; name: string; args: any };

export type ValueKind =
  "messages" | "tool_calls" | "json" | "markdown" | "text" | "code" | "list" | "command" | "path" | "url" | "duration" | "count" | "bool" | "id" | "empty";

export type Classified = { kind: ValueKind; value: any; text: string };

/** Parse a JSON string; anything else comes back unchanged (objects pass through). */
export function parseJsonish(raw: any): any {
  if (typeof raw !== "string") return raw;
  const t = raw.trim();
  if (!(t.startsWith("[") || t.startsWith("{"))) return raw;
  try {
    return JSON.parse(t);
  } catch {
    return raw;
  }
}

/**
 * Read JSON that was cut off part-way (the plugin records a long tool result
 * as a preview of its first characters): everything up to the cut is kept,
 * open strings, lists and objects are closed, and the string the cut fell in
 * ends with "…". Null when the text is not JSON-shaped or is broken before
 * its end. `cut` says whether anything was missing.
 */
export function parseCutJson(text: string): { value: any; cut: boolean } | null {
  const s = text.trim();
  if (!/^[[{]/.test(s)) return null;
  let i = 0;
  let cut = false;
  const BAD = new Error("not JSON");
  const ws = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };
  const str = (): string => {
    let j = i + 1;
    while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
    if (j >= s.length) {
      // The cut fell inside this string: keep what there is, minus a half-written escape.
      const body = s.slice(i + 1).replace(/\\(u[0-9a-fA-F]{0,3})?$/, "");
      i = s.length;
      cut = true;
      try {
        return `${JSON.parse(`"${body}"`)}…`;
      } catch {
        return `${body}…`;
      }
    }
    const lit = s.slice(i, j + 1);
    i = j + 1;
    try {
      return JSON.parse(lit);
    } catch {
      throw BAD;
    }
  };
  // `undefined` means the cut came before a value started.
  const val = (): any => {
    ws();
    if (i >= s.length) {
      cut = true;
      return undefined;
    }
    const c = s[i];
    if (c === "{") {
      i++;
      const o: Record<string, any> = {};
      for (;;) {
        ws();
        if (i >= s.length) {
          cut = true;
          return o;
        }
        if (s[i] === "}") {
          i++;
          return o;
        }
        if (s[i] === ",") {
          i++;
          continue;
        }
        if (s[i] !== '"') throw BAD;
        const k = str();
        ws();
        if (i >= s.length) {
          cut = true;
          return o;
        }
        if (s[i] !== ":") throw BAD;
        i++;
        const v = val();
        if (v !== undefined) o[k] = v;
      }
    }
    if (c === "[") {
      i++;
      const a: any[] = [];
      for (;;) {
        ws();
        if (i >= s.length) {
          cut = true;
          return a;
        }
        if (s[i] === "]") {
          i++;
          return a;
        }
        if (s[i] === ",") {
          i++;
          continue;
        }
        const v = val();
        if (v !== undefined) a.push(v);
      }
    }
    if (c === '"') return str();
    const m = /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.])/.exec(s.slice(i, i + 64));
    if (m) {
      i += m[0].length;
      return JSON.parse(m[0]);
    }
    // A literal the cut left unfinished ("tru", "12."): drop it.
    if (/^[-+.\w]*$/.test(s.slice(i))) {
      i = s.length;
      cut = true;
      return undefined;
    }
    throw BAD;
  };
  try {
    const value = val();
    ws();
    if (i < s.length || !value || typeof value !== "object") return null;
    return { value, cut };
  } catch {
    return null;
  }
}

/** A JSON value from its text, whole or cut off; anything else comes back unchanged. */
export function parseLoose(raw: any): any {
  const v = parseJsonish(raw);
  if (typeof v !== "string") return v;
  return parseCutJson(v)?.value ?? v;
}

/** True when the value is JSON text that was cut off before its end. */
export function isCutJson(raw: any): boolean {
  return typeof raw === "string" && typeof parseJsonish(raw) === "string" && !!parseCutJson(raw);
}

/** Python list/dict repr the plugin sometimes leaves as text ("['tool_calls']"). */
export function parsePyRepr(raw: any): any {
  if (typeof raw !== "string") return raw;
  const t = raw.trim();
  if (!((t.startsWith("[") && t.endsWith("]")) || (t.startsWith("{") && t.endsWith("}")))) return raw;
  if (!t.includes("'")) return raw;
  try {
    return JSON.parse(
      t
        .replace(/'/g, '"')
        .replace(/\bTrue\b/g, "true")
        .replace(/\bFalse\b/g, "false")
        .replace(/\bNone\b/g, "null")
    );
  } catch {
    return raw;
  }
}

function toolCallOf(tc: any): ToolCall | null {
  if (!tc || typeof tc !== "object") return null;
  const fn = tc.function && typeof tc.function === "object" ? tc.function : tc;
  const name = fn.name ?? tc.name;
  if (typeof name !== "string" || !name) return null;
  let args = fn.arguments ?? tc.arguments ?? tc.args ?? tc.input ?? null;
  if (typeof args === "string") args = parseJsonish(args);
  return { id: tc.id != null ? String(tc.id) : null, name, args };
}

/** A list of tool calls, in either the OpenAI or the flattened Hermes shape. */
export function parseToolCalls(raw: any): ToolCall[] | null {
  const v = parseJsonish(raw);
  if (!Array.isArray(v) || !v.length) return null;
  const calls = v.map(toolCallOf);
  return calls.every((c) => c !== null) ? (calls as ToolCall[]) : null;
}

/** The address of an image part, in the GenAI, OpenAI or Anthropic shape; null when it is none. */
function imageSrc(p: any): string | null {
  if (!p || typeof p !== "object") return null;
  let src: unknown = null;
  if (p.type === "uri" && p.modality === "image") src = p.uri;
  else if (p.type === "image_url" || p.type === "input_image") src = typeof p.image_url === "string" ? p.image_url : p.image_url?.url;
  else if (p.type === "image" && p.source) src = p.source.data ? `data:${p.source.media_type || "image/png"};base64,${p.source.data}` : p.source.url;
  return typeof src === "string" && src ? src : null;
}

export type ImageView = { src: string | null; note: string };

/**
 * How an image in a message is shown. Only bytes recorded with the message are
 * drawn: opening a trace must not fetch anything from the address a prompt
 * named, so a web image is its address. Bytes cut short draw nothing either.
 */
export function imageView(src: string): ImageView {
  const m = /^data:image\/([a-z0-9.+*-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(src);
  if (m) {
    const bytes = Math.floor((m[2].length * 3) / 4);
    const size = bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return { src, note: `${m[1] === "*" ? "" : `${m[1].replace(/\+.*/, "").toUpperCase()} `}image, ${size}` };
  }
  return src.startsWith("data:") ? { src: null, note: "An image, not recorded in full" } : { src: null, note: `Image at ${src}` };
}

function partsOfContent(c: any): MessagePart[] {
  if (c == null || c === "") return [];
  if (typeof c === "string") return [{ type: "text", text: c }];
  if (Array.isArray(c)) {
    const out: MessagePart[] = [];
    for (const p of c) {
      if (typeof p === "string") out.push({ type: "text", text: p });
      else if (p && typeof p === "object" && typeof p.text === "string") out.push({ type: "text", text: p.text });
      // OTel GenAI parts schema: {type: "text" | "reasoning", content}, {type: "tool_call_response", response}
      else if (p && typeof p === "object" && (p.type === "text" || p.type === "reasoning") && typeof p.content === "string")
        out.push({ type: "text", text: p.content });
      else if (p && typeof p === "object" && p.type === "tool_call_response")
        out.push({ type: "text", text: typeof p.response === "string" ? p.response : JSON.stringify(p.response) });
      else if (p && typeof p === "object" && (p.type === "tool_use" || p.type === "tool_call")) {
        const tc = toolCallOf(p);
        if (tc) out.push({ type: "tool_call", ...tc });
      } else if (imageSrc(p)) out.push({ type: "image", src: imageSrc(p) as string });
      else out.push({ type: "other", label: (p && p.type) || "part", value: p });
    }
    return out;
  }
  return [{ type: "other", label: "content", value: c }];
}

/**
 * Chat messages (OpenAI-style, OpenInference `message.*`, the OTel GenAI
 * `parts` schema, or the Hermes flattened form) → a list the view renders as
 * a conversation. `null` when the value is not a message list.
 */
export function parseChat(raw: any): Message[] | null {
  const v = parseJsonish(raw);
  const list = Array.isArray(v) ? v : v && typeof v === "object" && (v.role || v["message.role"]) ? [v] : null;
  if (!list || !list.length) return null;
  const out: Message[] = [];
  for (const m of list) {
    if (!m || typeof m !== "object") return null;
    const role = m.role ?? m["message.role"];
    if (typeof role !== "string") return null;
    const parts = partsOfContent(m.content ?? m["message.content"] ?? m.parts);
    const response = Array.isArray(m.parts) ? m.parts.find((p: any) => p && p.type === "tool_call_response") : null;
    const tcs = m.tool_calls ?? m["message.tool_calls"];
    if (Array.isArray(tcs)) {
      for (const tc of tcs) {
        const call = toolCallOf(tc);
        if (call) parts.push({ type: "tool_call", ...call });
      }
    }
    out.push({
      role,
      parts,
      toolCallId: m.tool_call_id != null ? String(m.tool_call_id) : response && response.id != null ? String(response.id) : null,
      name: typeof m.name === "string" ? m.name : null,
    });
  }
  return out;
}

const MD_CUES = /(^|\n)(#{1,6} |\s*[-*] |\s*\d+\. |```|> )|\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)/;

/** JSON that did not parse (a truncated preview) or other code-like text: keep it monospace. */
export function looksLikeCode(text: string): boolean {
  const t = text.trim();
  return /^[[{]/.test(t) || /\\n.*\\n/.test(t);
}

/** Prose that carries markdown structure (headings, lists, fences, emphasis, links). */
export function looksLikeMarkdown(text: string): boolean {
  return typeof text === "string" && text.length > 0 && MD_CUES.test(text);
}

const COMMAND_KEYS = new Set(["hermes.tool.command", "hermes.approval.command", "hermes.turn.tool_commands"]);
const PATH_KEYS = new Set(["hermes.skill.path", "hermes.tool.target", "hermes.turn.tool_targets", "code.file.path"]);
const ID_KEYS = new Set([
  "hermes.session_id",
  "session.id",
  "session_id",
  "gen_ai.conversation.id",
  "wandb.thread_id",
  "gen_ai.tool.call.id",
  "gen_ai.response.id",
  "hermes.session.previous_id",
  "hermes.subagent.child_session_id",
  "hermes.subagent.child_id",
  "hermes.subagent.parent_session_id",
  "hermes.subagent.parent_turn_id",
  "hermes.subagent.parent_id",
  "hermes.cron.job_id",
  "correlation.id",
]);
const PROSE_KEYS = new Set([
  "gen_ai.system_instructions",
  "hermes.subagent.goal",
  "hermes.subagent.summary",
  "hermes.approval.description",
  "llm.output.content",
  "error.message",
]);
// Keys whose value is a delimited list: the separator the plugin uses.
const LIST_KEYS: Record<string, string> = {
  "hermes.turn.tools": ",",
  "hermes.turn.tool_outcomes": ",",
  "hermes.turn.tool_targets": "|",
  "hermes.turn.skills": ",",
  "hermes.turn.tool_commands": "|",
  "hermes.approval.pattern_keys": ",",
  "gen_ai.request.stop_sequences": ",",
};

/** Split one of the plugin's delimited list attributes. */
export function splitList(key: string, value: any): string[] | null {
  if (typeof value !== "string") return Array.isArray(value) ? value.map(String) : null;
  const sep = LIST_KEYS[key];
  const py = parsePyRepr(value);
  if (Array.isArray(py)) return py.map(String);
  if (!sep) return null;
  return value
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** A JSON list of OTel GenAI text parts (`gen_ai.system_instructions`) → its text, else null. */
export function textParts(raw: any): string | null {
  const v = parseJsonish(raw);
  if (!Array.isArray(v) || !v.length) return null;
  if (!v.every((p) => p && typeof p === "object" && p.type === "text" && typeof p.content === "string")) return null;
  return v.map((p) => p.content).join("\n\n");
}

/** What an attribute value is, given its key; drives the per-key rendering. */
export function classify(key: string, raw: any): Classified {
  if (raw == null || raw === "") return { kind: "empty", value: raw, text: "" };
  const text = typeof raw === "string" ? raw : JSON.stringify(raw);
  const k = key.toLowerCase();
  if (typeof raw === "boolean" || /^(true|false)$/i.test(text.trim())) {
    return { kind: "bool", value: /^true$/i.test(text.trim()) || raw === true, text };
  }
  if (COMMAND_KEYS.has(key) && key !== "hermes.turn.tool_commands") return { kind: "command", value: text, text };
  const list = splitList(key, raw);
  const isRepr = typeof raw === "string" && Array.isArray(parsePyRepr(raw));
  if (list && (list.length > 1 || key in LIST_KEYS || isRepr)) return { kind: "list", value: list, text };
  if (ID_KEYS.has(key)) return { kind: "id", value: text, text };
  if (PATH_KEYS.has(key)) return { kind: "path", value: text, text };
  if (/^https?:\/\/\S+$/.test(text.trim())) return { kind: "url", value: text.trim(), text };
  const num = typeof raw === "number" ? raw : /^-?\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : null;
  if (num != null && Number.isFinite(num)) {
    if (/(_ms|\.ms|duration_ms|latency_ms)$/.test(k)) return { kind: "duration", value: num, text };
    if (/duration_s$/.test(k)) return { kind: "duration", value: num * 1000, text };
    return { kind: "count", value: num, text };
  }
  const instructions = textParts(raw);
  if (instructions != null) return { kind: "markdown", value: instructions, text };
  const chat = parseChat(raw);
  if (chat) return { kind: "messages", value: chat, text };
  const calls = parseToolCalls(raw);
  if (calls) return { kind: "tool_calls", value: calls, text };
  const parsed = parseLoose(raw);
  if (parsed && typeof parsed === "object") return { kind: "json", value: parsed, text };
  if (looksLikeCode(text)) return { kind: "code", value: text, text };
  if (PROSE_KEYS.has(key) || looksLikeMarkdown(text)) return { kind: "markdown", value: text, text };
  return { kind: "text", value: text, text };
}

/** Pretty JSON for the raw view; text stays text. */
export function pretty(raw: any): string {
  if (raw == null) return "";
  const v = parseLoose(raw);
  return typeof v === "string" ? v : JSON.stringify(v, null, 2);
}

/** `1234567` → `1,234,567`. */
export function fmtCount(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString("en-US") : String(n);
}

/** A tool result: `{output: "...", ...rest}` → the output text and the other fields. */
export function splitToolResult(raw: any): { output: string | null; rest: Record<string, any> | null; error: string | null } {
  const v = parseLoose(raw);
  if (!v || typeof v !== "object" || Array.isArray(v)) return { output: typeof v === "string" ? v : null, rest: null, error: null };
  const out: any = v.output ?? v.result ?? v.content ?? v.stdout ?? null;
  const rest: Record<string, any> = {};
  for (const [k, val] of Object.entries(v)) {
    if (k === "output" || k === "result" || k === "content" || k === "stdout") continue;
    rest[k] = val;
  }
  const err = typeof v.error === "string" ? v.error : v.success === false ? "failed" : null;
  return {
    output: typeof out === "string" ? out : out == null ? null : JSON.stringify(out, null, 2),
    rest: Object.keys(rest).length ? rest : null,
    error: err,
  };
}

/** The turn summary's tool lists (#612). The plugin keeps each as its own set
 *  (hooks/attributes.py, session_state.TurnSummary): `tools` and `outcomes` are
 *  the sorted distinct names and outcomes; `commands` and `targets` are the
 *  distinct commands and paths/URLs in first-use order. Nothing ties the i-th
 *  entry of one list to the i-th of another, so they are returned apart and
 *  never zipped into per-call rows. */
export type TurnTools = { tools: string[]; outcomes: string[]; commands: string[]; targets: string[] };

export function turnTools(a: Record<string, any>): TurnTools {
  return {
    tools: splitList("hermes.turn.tools", a["hermes.turn.tools"]) || [],
    outcomes: splitList("hermes.turn.tool_outcomes", a["hermes.turn.tool_outcomes"]) || [],
    commands: splitList("hermes.turn.tool_commands", a["hermes.turn.tool_commands"]) || [],
    targets: splitList("hermes.turn.tool_targets", a["hermes.turn.tool_targets"]) || [],
  };
}

// ── how a value is drawn (both UIs) ─────────────────────────────────────

/** Long text shows this many characters until the person asks for all of it. */
export const CLAMP_CHARS = 1600;
/** Above this a value is offered for copying rather than rendered in full (#283). */
export const HUGE_CHARS = 200_000;
/** A system or developer message longer than this starts collapsed. */
export const SYSTEM_CLAMP_CHARS = 400;

/** Kinds that have a structured reading worth a structured / raw switch. */
export function isRich(kind: ValueKind): boolean {
  return kind === "messages" || kind === "tool_calls" || kind === "json" || kind === "markdown";
}

/** An outcome or status that reads as a failure (error, failed, denied, timed out, cancelled). */
export function isBadStatus(value: any): boolean {
  return /error|fail|denied|timed?_?out|cancel/.test(String(value).toLowerCase());
}

const ROLE_LABEL: Record<string, string> = { system: "system", user: "user", assistant: "assistant", tool: "tool result", developer: "developer" };

/** A chat role as a person reads it ("tool" is a tool result). */
export function roleLabel(role: string): string {
  return ROLE_LABEL[role] || role;
}

/** The text parts of a message, joined. */
export function messageText(m: Message): string {
  return m.parts
    .filter((p) => p.type === "text")
    .map((p: any) => p.text)
    .join("\n");
}

/** How one text part of a message reads: a tool result, markdown, or plain prose. */
export function messageTextView(role: string, text: string): "tool_result" | "markdown" | "prose" {
  if (role === "tool") return "tool_result";
  return looksLikeMarkdown(text) || role === "assistant" ? "markdown" : "prose";
}

/** A tool's result: a JSON list, `{output, ...}` fields, or text. */
export type ToolResultView =
  | { t: "list"; value: any[] }
  | { t: "fields"; output: string | null; markdown: boolean; rest: Record<string, any> | null }
  | { t: "text"; text: string; markdown: boolean };

export function toolResultView(raw: any): ToolResultView {
  const v = parseLoose(raw);
  if (Array.isArray(v)) return { t: "list", value: v };
  if (v && typeof v === "object") {
    const { output, rest } = splitToolResult(raw);
    return { t: "fields", output, markdown: output != null && looksLikeMarkdown(output), rest };
  }
  const text = String(v ?? "");
  return { t: "text", text, markdown: looksLikeMarkdown(text) && !looksLikeCode(text) };
}

export type ViewMode = "structured" | "raw";
const MODE_KEY = "hermes_otel.attr_view";

export function readViewMode(): ViewMode {
  try {
    return localStorage.getItem(MODE_KEY) === "raw" ? "raw" : "structured";
  } catch {
    return "structured";
  }
}

export function writeViewMode(m: ViewMode): void {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    /* storage unavailable */
  }
}

// ── reading a value three ways ──────────────────────────────────────────────

/**
 * How a rich value is shown: `structured` breaks it into fields and draws each
 * by what it holds, `json` is the value pretty-printed, `raw` is the text as
 * it was recorded.
 */
export type ValueView = "structured" | "json" | "raw";
export const VALUE_VIEWS: { id: ValueView; label: string }[] = [
  { id: "structured", label: "Structured" },
  { id: "json", label: "JSON" },
  { id: "raw", label: "Raw" },
];

/** The value as it was recorded: a string unchanged, anything else as compact JSON. */
export function rawText(raw: any): string {
  if (raw == null) return "";
  return typeof raw === "string" ? raw : JSON.stringify(raw);
}

/** True when the value is (or is the text of) a JSON object or array, so a pretty-printed reading exists. */
export function isJsonValue(raw: any): boolean {
  const v = parseLoose(raw);
  return !!v && typeof v === "object";
}

export type JsonToken = { t: "key" | "str" | "num" | "lit" | "null" | "punct"; v: string };

const JSON_TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b|([\s{}[\],:]+)|(.)/g;

/** Pretty-printed JSON as coloured pieces: keys, strings, numbers, literals and the punctuation between. */
export function jsonTokens(text: string): JsonToken[] {
  const out: JsonToken[] = [];
  const push = (t: JsonToken["t"], v: string) => {
    const last = out[out.length - 1];
    if (t === "punct" && last?.t === "punct") last.v += v;
    else out.push({ t, v });
  };
  for (const m of text.matchAll(JSON_TOKEN)) {
    if (m[1] != null) {
      push(m[2] != null ? "key" : "str", m[1]);
      if (m[2] != null) push("punct", m[2]);
    } else if (m[3] != null) push("num", m[3]);
    else if (m[4] != null) push("lit", m[4]);
    else if (m[5] != null) push("null", m[5]);
    else push("punct", m[6] ?? m[7]);
  }
  return out;
}

export type DiffLine = { sign: "+" | "-" | "@" | "h" | " "; text: string };

/**
 * What a string inside a structured value holds, so each field reads as what
 * it is rather than as one escaped line:
 *   json      text that is itself a JSON object or list (a result inside a result)
 *   diff      a unified diff (a patch tool's result)
 *   numbered  file content with `12|` line-number prefixes (a read tool's result)
 *   markdown  prose with headings, lists, links or fences
 *   url       one web address
 *   text      anything else; `block` when it is long or has line breaks
 */
export type TextView =
  | { t: "json"; value: any }
  | { t: "diff"; lines: DiffLine[] }
  | { t: "numbered"; lines: { n: string; text: string }[] }
  | { t: "markdown" }
  | { t: "url" }
  | { t: "text"; block: boolean };

const NUMBERED_LINE = /^\s*(\d+)\|(.*)$/;

export function textView(text: string): TextView {
  const t = text.trim();
  if (/^https?:\/\/\S+$/.test(t)) return { t: "url" };
  const parsed = parseJsonish(text);
  if (parsed && typeof parsed === "object") return { t: "json", value: parsed };
  const lines = text.split("\n");
  if (/^(--- |diff --git )/.test(t) && /\n\+\+\+ /.test(t) && /\n@@ /.test(t)) {
    return {
      t: "diff",
      lines: lines.map((l) => {
        const sign: DiffLine["sign"] = /^(---|\+\+\+|diff --git|index )/.test(l)
          ? "h"
          : l.startsWith("@@")
            ? "@"
            : l.startsWith("+")
              ? "+"
              : l.startsWith("-")
                ? "-"
                : " ";
        return { sign, text: l };
      }),
    };
  }
  const filled = lines.filter((l) => l.trim());
  if (filled.length >= 2 && filled.every((l) => NUMBERED_LINE.test(l))) {
    return {
      t: "numbered",
      lines: lines
        .filter((l, i) => l.trim() || i < lines.length - 1)
        .map((l) => {
          const m = NUMBERED_LINE.exec(l);
          return m ? { n: m[1], text: m[2] } : { n: "", text: l };
        }),
    };
  }
  if (looksLikeMarkdown(text) && !looksLikeCode(text)) return { t: "markdown" };
  return { t: "text", block: text.length > 120 || text.includes("\n") };
}

const TITLE_KEYS = ["title", "name", "label", "url", "path", "file", "id", "goal", "query", "command"];

/** A few words standing for a folded object or list: a naming field when it has one, else its size. */
export function nodePreview(v: Record<string, any> | any[]): string {
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? "" : "s"}`;
  for (const k of TITLE_KEYS) {
    const x = v[k];
    if (typeof x === "string" && x.trim()) return x.length > 80 ? `${x.slice(0, 80)}…` : x;
  }
  const n = Object.keys(v).length;
  return `${n} field${n === 1 ? "" : "s"}`;
}
