/* hermes-otel for Hermes Desktop — built from dashboard-ui/src/desktop (esbuild). Edit the TSX, not this file. */

// src/desktop/plugin.tsx
import * as React60 from "react";
import { PANES_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, STATUSBAR_AREAS, TRANSCRIPT_DIRECTIVE_AREA } from "@hermes/plugin-sdk";

// src/desktop/commands.ts
import { KEYBINDS_AREA, PALETTE_AREA, host as host3, pluginSettingsHref } from "@hermes/plugin-sdk";

// src/desktop/data.ts
import { atom as atom3, host as host2, queryClient, useQuery, useValue } from "@hermes/plugin-sdk";

// src/core/errors.ts
var KIND_TEXT = {
  not_found: "Not found",
  auth: "The backend rejected the credentials",
  config: "The backend entry is not configured for this",
  request: "The plugin rejected the request",
  backend: "The backend did not answer",
  validation: "The request was rejected",
  network: "The dashboard server is unreachable",
  unknown: "Request failed"
};
var NETWORK_RE = /unreachable|cannot reach|failed to fetch|network|refused|offline/i;
function parts(e) {
  const msg = String(e?.message ?? e ?? "").trim();
  const status2 = e?.status;
  const body = e?.body;
  if (typeof status2 === "number" && Number.isFinite(status2)) {
    return { status: status2, body: typeof body === "string" ? body : null, msg };
  }
  const m = /^(\d{3}):\s*([\s\S]*)$/.exec(msg);
  if (m) return { status: Number(m[1]), body: m[2].trim(), msg: m[2].trim() };
  return { status: null, body: null, msg };
}
function describeError(e) {
  const { status: status2, body, msg } = parts(e);
  let detail = msg;
  let kind = "unknown";
  if (status2 !== null && status2 !== 0) {
    try {
      const parsed = JSON.parse(body ?? "");
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.detail === "string") detail = parsed.detail;
        else if (Array.isArray(parsed.detail)) detail = parsed.detail.map((d) => d?.msg || JSON.stringify(d)).join("; ");
        else if (parsed.detail != null) detail = JSON.stringify(parsed.detail);
        if (typeof parsed.kind === "string" && parsed.kind in KIND_TEXT) kind = parsed.kind;
      }
    } catch {
    }
    if (kind === "unknown") {
      if (status2 === 404) kind = "not_found";
      else if (status2 === 401 || status2 === 403) kind = "auth";
      else if (status2 === 422 || status2 === 400) kind = "validation";
      else if (status2 === 503) kind = "config";
      else if (status2 === 502 || status2 === 504) kind = "backend";
    }
  } else if (status2 === 0 || NETWORK_RE.test(msg)) {
    kind = "network";
  }
  const hint = kind === "auth" ? "Check the credential on the backend entry in the Settings tab." : kind === "config" ? "Check the backend entry in the Settings tab." : kind === "backend" ? "The Local store source needs no backend and always works." : kind === "network" ? "Is the Hermes dashboard still running?" : null;
  return { status: status2, kind, detail, text: KIND_TEXT[kind], hint };
}

// src/core/semconv.generated.ts
var CARD_SESSION_KEYS = [
  "hermes.session_id",
  "langfuse.sessionId",
  "session.id",
  "session_id"
];
var MODEL_KEYS = [
  "gen_ai.request.model",
  "llm.model_name",
  "gen_ai.response.model"
];
var TOTAL_TOKEN_KEYS = [
  "gen_ai.usage.total_tokens",
  "llm.token_count.total"
];
var COST_KEYS = [
  "hermes.cost.usage"
];
var TURN_TOTAL_KEYS = [
  "gen_ai.usage.total_tokens",
  "gen_ai.usage.input_tokens",
  "gen_ai.usage.output_tokens",
  "llm.token_count.total",
  "llm.token_count.prompt",
  "llm.token_count.completion",
  "hermes.cost.usage"
];
var KIND_OVERRIDE_ATTR = "hermes.span_kind";
var KIND_OVERRIDES = [
  "skill",
  "approval",
  "human_input",
  "cron",
  "subagent"
];
var KIND_RULES = [
  {
    "kind": "agent",
    "prefixes": [],
    "exact": [
      "hermes.turn"
    ]
  },
  {
    "kind": "cron",
    "prefixes": [],
    "exact": []
  },
  {
    "kind": "session",
    "prefixes": [
      "invoke_agent "
    ],
    "exact": [
      "hermes.session"
    ]
  },
  {
    "kind": "skill",
    "prefixes": [
      "hermes.skill "
    ],
    "exact": []
  },
  {
    "kind": "approval",
    "prefixes": [
      "hermes.approval"
    ],
    "exact": []
  },
  {
    "kind": "human_input",
    "prefixes": [
      "human_input."
    ],
    "exact": []
  },
  {
    "kind": "subagent",
    "prefixes": [],
    "exact": []
  },
  {
    "kind": "llm",
    "prefixes": [],
    "exact": [
      "hermes.logical_llm_call"
    ]
  },
  {
    "kind": "api",
    "prefixes": [
      "chat "
    ],
    "exact": [
      "chat",
      "openai.chat_completions"
    ]
  },
  {
    "kind": "tool",
    "prefixes": [
      "execute_tool "
    ],
    "exact": []
  }
];
var OPENINFERENCE_KIND_ATTR = "openinference.span.kind";
var OPENINFERENCE_KIND_FALLBACK = {
  "LLM": "api",
  "TOOL": "tool",
  "AGENT": "session"
};

// src/core/lib.ts
var SPAN_TURN = "hermes.turn";
function decodeAttrValue(v) {
  if (v == null) return null;
  if (typeof v !== "object") return v;
  if ("stringValue" in v) return v.stringValue;
  if ("intValue" in v) return Number(v.intValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("boolValue" in v) return v.boolValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decodeAttrValue);
  if ("kvlistValue" in v) return attrsObject(v.kvlistValue.values);
  return JSON.stringify(v);
}
function attrsObject(attrs) {
  const out = {};
  for (const a of attrs || []) if (a && a.key) out[a.key] = decodeAttrValue(a.value);
  return out;
}
function fmtDurationMs(ms2) {
  if (ms2 == null) return "\u2014";
  if (ms2 < 1) return `${(ms2 * 1e3).toFixed(0)}\xB5s`;
  if (ms2 < 1e3) return `${ms2.toFixed(ms2 < 10 ? 1 : 0)}ms`;
  if (ms2 < 6e4) return `${(ms2 / 1e3).toFixed(2)}s`;
  const m = Math.floor(ms2 / 6e4);
  return `${m}m ${Math.round(ms2 % 6e4 / 1e3)}s`;
}
var CLOCK_FMT = { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false };
function fmtAbsTime(unixNano) {
  if (!unixNano) return "";
  try {
    const d = new Date(unixNano / 1e6);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  } catch {
    return "";
  }
}
function fmtClock(unixNano) {
  if (!unixNano) return "";
  try {
    return new Date(unixNano / 1e6).toLocaleTimeString(void 0, CLOCK_FMT);
  } catch {
    return "";
  }
}
function fmtTimeAgo(unixNano) {
  if (!unixNano) return "";
  const diff = Date.now() - unixNano / 1e6;
  if (diff < 1500) return "just now";
  if (diff < 6e4) return `${Math.round(diff / 1e3)}s ago`;
  if (diff < 36e5) return `${Math.round(diff / 6e4)}m ago`;
  if (diff < 864e5) return `${Math.round(diff / 36e5)}h ago`;
  return `${Math.round(diff / 864e5)}d ago`;
}
function fmtTokens(n) {
  if (n == null || isNaN(Number(n))) return null;
  const num2 = Number(n);
  if (num2 >= 1e4) return `${(num2 / 1e3).toFixed(num2 >= 1e5 ? 0 : 1)}k`;
  return num2.toLocaleString("en-US");
}
function fmtCost(usd) {
  if (usd == null || isNaN(Number(usd))) return "\u2014";
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}
function fmtCostExact(usd) {
  if (usd == null || isNaN(Number(usd))) return "\u2014";
  return `$${Number(usd).toFixed(4)}`;
}
function fmtInt(n) {
  return n == null ? "\u2014" : n.toLocaleString("en-US");
}
function clip(s2, max) {
  if (s2 == null) return null;
  const str2 = (typeof s2 === "string" ? s2 : String(s2)).replace(/\s+/g, " ").trim();
  if (!str2) return null;
  return str2.length <= max ? str2 : str2.slice(0, max - 1) + "\u2026";
}
function kindOf(name, attrs) {
  const a = attrs || {};
  const override = a[KIND_OVERRIDE_ATTR];
  if (typeof override === "string" && KIND_OVERRIDES.includes(override)) return override;
  const n = (name || "").toLowerCase();
  for (const rule of KIND_RULES) {
    if (rule.exact.includes(n) || rule.prefixes.some((p) => n.startsWith(p))) return rule.kind;
  }
  const oi = String(a[OPENINFERENCE_KIND_ATTR] ?? "").toUpperCase();
  return OPENINFERENCE_KIND_FALLBACK[oi] || "other";
}
var KIND_COLOR = {
  agent: "var(--otel-kind-agent)",
  llm: "var(--otel-kind-llm)",
  api: "var(--otel-kind-api)",
  tool: "var(--otel-kind-tool)",
  skill: "var(--otel-kind-skill)",
  approval: "var(--otel-kind-approval)",
  human_input: "var(--otel-kind-approval)",
  // a wait on the person, like an approval
  subagent: "var(--otel-kind-subagent)",
  session: "var(--otel-kind-agent)",
  cron: "var(--otel-kind-cron)",
  other: "var(--otel-kind-other)"
};
var IMAGE_COLOR = "var(--otel-image)";
function traceAttrs(trace) {
  const out = {};
  const spanSets = trace.spanSets || (trace.spanSet ? [trace.spanSet] : []);
  if (!spanSets.length) return out;
  const spans = spanSets[0].spans || [];
  const order = { api: 0, tool: 1, llm: 2 };
  const priority = (s2) => order[kindOf(s2.name || "")] ?? 3;
  for (const sp of spans.slice().sort((a, b) => priority(a) - priority(b))) {
    for (const a of sp.attributes || []) {
      if (!a.key || out[a.key] != null) continue;
      const d = decodeAttrValue(a.value);
      if (d !== null && d !== void 0 && d !== "") out[a.key] = d;
    }
  }
  const root = spans.find((s2) => priority(s2) === 3);
  if (root && spans.length > 1) {
    for (const a of root.attributes || []) {
      if (!a.key || !TURN_TOTAL_KEYS2.has(a.key)) continue;
      const d = decodeAttrValue(a.value);
      if (d !== null && d !== void 0 && d !== "") out[a.key] = d;
    }
  }
  return out;
}
var TURN_TOTAL_KEYS2 = new Set(TURN_TOTAL_KEYS);
function traceSpanCount(trace) {
  if (typeof trace.spanCount === "number" && trace.spanCount > 0) return trace.spanCount;
  if (typeof trace.span_count === "number" && trace.span_count > 0) return trace.span_count;
  if (trace.serviceStats) {
    let total = 0;
    for (const k in trace.serviceStats) total += trace.serviceStats[k].spanCount || 0;
    if (total) return total;
  }
  return null;
}
function extractInputPreview(attrs) {
  const raw = attrs["input.value"];
  if (raw == null) return null;
  if (typeof raw === "string") {
    const t = raw.trim();
    if (t[0] === "[" || t[0] === "{") {
      try {
        const parsed = JSON.parse(t);
        if (Array.isArray(parsed)) {
          for (let i = parsed.length - 1; i >= 0; i--) {
            const m = parsed[i];
            if (m && m.role === "user") {
              const c = m.content;
              if (typeof c === "string") return c;
              if (Array.isArray(c)) {
                const parts2 = [];
                for (const p of c) {
                  if (typeof p === "string") parts2.push(p);
                  else if (p && typeof p.text === "string") parts2.push(p.text);
                }
                if (parts2.length) return parts2.join(" ");
              }
              if (c != null) return JSON.stringify(c);
            }
          }
          for (const m of parsed) if (m && typeof m.content === "string") return m.content;
        }
        return t;
      } catch {
        return raw;
      }
    }
    return raw;
  }
  return String(raw);
}
function extractOutputPreview(attrs) {
  return attrs["llm.output.content"] || attrs["output.value"] || null;
}
var SPAN_LOGICAL_CALL = "hermes.logical_llm_call";
function collapseSingleAttempts(roots) {
  const walk = (n) => {
    const kids = n.children.map(walk);
    if (n.name === SPAN_LOGICAL_CALL) {
      const attempts = kids.filter((k) => kindOf(k.name, k._attrs) === "api");
      const role = n._attrs["hermes.call_role"];
      if (kids.length === 1 && attempts.length === 1) {
        const only = attempts[0];
        const attrs = role != null && only._attrs["hermes.call_role"] == null ? { ...only._attrs, "hermes.call_role": role } : only._attrs;
        return { ...only, parentSpanId: n.parentSpanId, _attrs: attrs, note: role != null ? String(role) : only.note, collapsedFrom: n.spanId };
      }
      if (attempts.length > 1) {
        const numbered = kids.map((k) => {
          const i = attempts.indexOf(k);
          return i < 0 ? k : { ...k, note: `attempt ${i + 1} of ${attempts.length}` };
        });
        return { ...n, children: numbered, note: `${attempts.length} attempts${role != null ? ` \xB7 ${role}` : ""}` };
      }
    }
    return { ...n, children: betweenAttempts(kids) };
  };
  return roots.map(walk);
}
var isHelperCall = (s2) => String(s2._attrs["hermes.call_role"] ?? "").startsWith("auxiliary");
function betweenAttempts(kids) {
  const retried = kids.filter((k) => k.name === SPAN_LOGICAL_CALL && k.children.filter((c) => kindOf(c.name, c._attrs) === "api").length > 1);
  if (!retried.length) return kids;
  const home = /* @__PURE__ */ new Map();
  const rest = [];
  for (const k of kids) {
    const into = isHelperCall(k) ? retried.find((r) => {
      const attempts = r.children.filter((c) => kindOf(c.name, c._attrs) === "api");
      return attempts.some((a, i) => i + 1 < attempts.length && k.startNs >= a.endNs && k.endNs > 0 && k.endNs <= attempts[i + 1].startNs);
    }) : void 0;
    if (into) home.set(into, [...home.get(into) ?? [], k]);
    else rest.push(k);
  }
  return rest.map((k) => {
    const more = home.get(k);
    return more ? { ...k, children: [...k.children, ...more].sort((a, b) => a.startNs - b.startNs) } : k;
  });
}
function buildSpanTree(batches) {
  if (!batches || !batches.length) return { roots: [], all: [] };
  const all = [];
  for (const b of batches) {
    const scopeSpans = b.scopeSpans || b.scope_spans || b.instrumentationLibrarySpans || [];
    for (const ss of scopeSpans) {
      for (const span of ss.spans || []) {
        const startNs = Number(span.startTimeUnixNano || span.start_time_unix_nano || 0);
        const endNs = Number(span.endTimeUnixNano || span.end_time_unix_nano || 0);
        all.push({
          spanId: span.spanId || span.span_id,
          parentSpanId: span.parentSpanId || span.parent_span_id || null,
          name: span.name,
          startNs,
          endNs,
          durationMs: endNs && startNs ? (endNs - startNs) / 1e6 : 0,
          status: span.status || null,
          _attrs: attrsObject(span.attributes),
          children: []
        });
      }
    }
  }
  return linkTree(all);
}
function linkTree(all) {
  const byId = {};
  all.forEach((s2) => byId[s2.spanId] = s2);
  const roots = [];
  all.forEach((s2) => {
    if (s2.parentSpanId && byId[s2.parentSpanId]) byId[s2.parentSpanId].children.push(s2);
    else roots.push(s2);
  });
  const sortRec = (list2) => {
    list2.sort((a, b) => a.startNs - b.startNs);
    list2.forEach((n) => sortRec(n.children));
  };
  sortRec(roots);
  return { roots, all };
}
function flatten(roots) {
  const out = [];
  const walk = (n, depth) => {
    out.push({ span: n, depth });
    n.children.forEach((c) => walk(c, depth + 1));
  };
  roots.forEach((r) => walk(r, 0));
  return out;
}
function statusCode(status2) {
  if (!status2) return null;
  const code = status2.code ?? status2.statusCode;
  if (code === 2 || code === "STATUS_CODE_ERROR" || status2 === "ERROR") return "error";
  if (code === 1 || code === "STATUS_CODE_OK" || status2 === "OK") return "ok";
  return null;
}
function firstAttr(a, keys) {
  for (const k of keys) {
    const v = a[k];
    if (v !== null && v !== void 0 && v !== "") return v;
  }
  return null;
}
function attrNum(a, ...keys) {
  for (const k of keys) {
    const v = a[k];
    if (typeof v === "number") return v;
    if (typeof v === "string" && v.trim() && !isNaN(Number(v))) return Number(v);
  }
  return null;
}
var liveModel = (s2) => s2.attributes["gen_ai.request.model"] || s2.attributes["llm.model_name"] || s2.attributes["gen_ai.response.model"] || null;
function findRoot(spans) {
  const ids = new Set(spans.map((s2) => s2.span_id ?? s2.spanId));
  return spans.find((s2) => !(s2.parent_span_id ?? s2.parentSpanId) || !ids.has(s2.parent_span_id ?? s2.parentSpanId)) || null;
}
function rowFromLive(t) {
  return {
    traceId: String(t.traceId),
    rootName: t.rootName,
    rootKind: t.rootKind || kindOf(t.rootName),
    service: t.service || null,
    startNs: t.startNs,
    endNs: t.endNs || t.startNs,
    durationMs: t.durationMs,
    spanCount: t.spanCount ?? null,
    model: t.model,
    tokens: t.tokens,
    cost: t.cost,
    error: !!t.error,
    session: t.session,
    partial: !!t.partial,
    background: !!t.fork,
    toolName: null,
    inPreview: clip(t.input != null ? extractInputPreview({ "input.value": t.input }) : null, 140),
    outPreview: clip(t.output, 140),
    raw: t,
    subagents: t.subagents || null
  };
}
function rowFromBackend(t) {
  const attrs = traceAttrs(t);
  const startNs = t.startTimeUnixNano ? Number(t.startTimeUnixNano) : 0;
  const durationMs = Number(t.durationMs || 0);
  const name = t.rootTraceName || "";
  return {
    traceId: String(t.traceID || t.traceId || ""),
    rootName: name || "\u2014",
    rootKind: kindOf(name, attrs),
    service: t.rootServiceName || null,
    startNs,
    endNs: startNs + durationMs * 1e6,
    durationMs,
    spanCount: traceSpanCount(t),
    model: firstAttr(attrs, MODEL_KEYS),
    tokens: attrNum(attrs, ...TOTAL_TOKEN_KEYS),
    cost: attrNum(attrs, ...COST_KEYS),
    error: attrs["status"] === "error" || !!attrs["error.type"],
    session: sessionOfCard(t),
    partial: false,
    toolName: attrs["tool.name"] ? String(attrs["tool.name"]) : null,
    inPreview: clip(extractInputPreview(attrs), 140),
    outPreview: clip(extractOutputPreview(attrs), 140),
    raw: t,
    // A backend card is the root alone; the split needs the spans (trace detail).
    subagents: null
  };
}
function sessionOfCard(trace) {
  const a = traceAttrs(trace);
  const sid = firstAttr(a, CARD_SESSION_KEYS);
  return sid == null ? null : String(sid);
}
function groupBySession(traces) {
  const by = {};
  for (const t of traces) {
    const tid = String(t.traceID || t.traceId || "");
    const sid = sessionOfCard(t) || tid;
    if (!sid) continue;
    const a = traceAttrs(t);
    const start = Number(t.startTimeUnixNano || 0);
    const end = start + Number(t.durationMs || 0) * 1e6;
    const tok = attrNum(a, "gen_ai.usage.total_tokens", "llm.token_count.total");
    const cost = attrNum(a, "hermes.cost.usage");
    const spanCount = traceSpanCount(t);
    const row = by[sid] ||= {
      session: sid,
      turns: 0,
      spans: 0,
      errors: 0,
      tokens: null,
      cost: null,
      toolCalls: null,
      startNs: start,
      endNs: end,
      model: a["llm.model_name"] || a["gen_ai.request.model"] || null,
      platform: a["hermes.platform"] || null,
      traceIds: [],
      fromTrace: sid === tid && !sessionOfCard(t)
    };
    row.turns += attrNum(a, "hermes.session.turn_count") || 1;
    row.spans = spanCount == null || row.spans == null ? null : row.spans + spanCount;
    if (a["status"] === "error" || a["error.type"]) row.errors += 1;
    if (tok != null) row.tokens = (row.tokens || 0) + tok;
    if (cost != null) row.cost = (row.cost || 0) + cost;
    row.startNs = Math.min(row.startNs, start);
    row.endNs = Math.max(row.endNs, end);
    row.traceIds.push(t.traceID || t.traceId);
  }
  return Object.values(by).sort((x, y) => y.endNs - x.endNs);
}
function sumApiSpans(spans, ...keys) {
  let sum = 0;
  let seen = false;
  for (const s2 of spans) {
    if (kindOf(s2.name || "", s2.attributes) !== "api") continue;
    if ((s2.attributes || {})["hermes.query_source"] === "auxiliary") continue;
    const v = attrNum(s2.attributes || {}, ...keys);
    if (v != null) {
      sum += v;
      seen = true;
    }
  }
  return seen ? sum : null;
}
function rollup(v) {
  return v ? v : null;
}
var MCP_TRAFFIC_NAMES = ["MCP send ping", "MCP send initialize", "MCP send server/discover", "MCP send tools/list"];
function isMcpTraffic(rootName, error) {
  return !error && !!rootName && MCP_TRAFFIC_NAMES.includes(rootName);
}
function liveTreeFromSpans(spans) {
  const all = spans.map((s2) => ({
    spanId: s2.span_id,
    parentSpanId: s2.parent_span_id || null,
    name: s2.name,
    startNs: s2.start_time_unix_nano || 0,
    endNs: s2.end_time_unix_nano || s2.start_time_unix_nano || 0,
    durationMs: s2.duration_ms || 0,
    status: s2.status === "ERROR" ? { code: 2 } : null,
    _attrs: s2.attributes || {},
    children: []
  }));
  return linkTree(all);
}
var DUPLICATE_GROUPS = [
  ["gen_ai.request.model", "llm.model_name"],
  ["gen_ai.usage.input_tokens", "llm.token_count.prompt"],
  ["gen_ai.usage.output_tokens", "llm.token_count.completion"],
  ["gen_ai.usage.total_tokens", "llm.token_count.total"],
  ["gen_ai.usage.reasoning.output_tokens", "llm.token_count.completion_details.reasoning"],
  ["gen_ai.usage.cache_read.input_tokens", "gen_ai.usage.cache_read_input_tokens", "llm.token_count.prompt_details.cache_read"],
  ["gen_ai.provider.name", "gen_ai.system", "llm.provider"],
  ["hermes.session_id", "session.id", "session_id", "gen_ai.conversation.id", "wandb.thread_id"],
  ["openinference.span.kind", "traceloop.span.kind"]
];
function groupAttrs(attrs) {
  const folded = /* @__PURE__ */ new Set();
  const alias = {};
  for (const grp of DUPLICATE_GROUPS) {
    const present2 = grp.filter((k) => attrs[k] !== void 0 && attrs[k] !== null && attrs[k] !== "");
    if (present2.length > 1) {
      alias[present2[0]] = present2.slice(1);
      present2.slice(1).forEach((k) => folded.add(k));
    }
  }
  const groups = {};
  for (const key of Object.keys(attrs).sort()) {
    if (folded.has(key)) continue;
    const prefix = key.includes(".") ? key.split(".")[0] : "other";
    (groups[prefix] ||= { prefix, entries: [] }).entries.push({ key, value: attrs[key], aliases: alias[key] || [] });
  }
  const order = ["hermes", "gen_ai", "llm", "tool", "input", "output", "session", "openinference"];
  return Object.values(groups).sort((a, b) => {
    const ia = order.indexOf(a.prefix);
    const ib = order.indexOf(b.prefix);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.prefix.localeCompare(b.prefix);
  });
}
function headerFacts(root, spans = []) {
  const a = root || {};
  const num2 = (...keys) => attrNum(a, ...keys);
  let totalTokens = rollup(num2("gen_ai.usage.total_tokens", "llm.token_count.total"));
  let inputTokens = rollup(num2("gen_ai.usage.input_tokens", "llm.token_count.prompt"));
  let outputTokens = rollup(num2("gen_ai.usage.output_tokens", "llm.token_count.completion"));
  if (totalTokens == null) {
    const t = sumApiSpans(spans, "gen_ai.usage.total_tokens", "llm.token_count.total");
    if (t != null) {
      totalTokens = t;
      inputTokens = inputTokens ?? sumApiSpans(spans, "gen_ai.usage.input_tokens", "llm.token_count.prompt");
      outputTokens = outputTokens ?? sumApiSpans(spans, "gen_ai.usage.output_tokens", "llm.token_count.completion");
    } else {
      totalTokens = num2("gen_ai.usage.total_tokens", "llm.token_count.total");
    }
  }
  const costUnknown = a["hermes.cost.status"] != null && num2("hermes.cost.usage") == null;
  const cost = costUnknown ? null : num2("hermes.cost.usage") ?? sumApiSpans(spans, "hermes.cost.usage");
  const toolsRaw = a["hermes.turn.tools"];
  let tools = [];
  if (Array.isArray(toolsRaw)) tools = toolsRaw.map(String);
  else if (typeof toolsRaw === "string" && toolsRaw.trim()) {
    try {
      const parsed = JSON.parse(toolsRaw);
      tools = Array.isArray(parsed) ? parsed.map(String) : toolsRaw.split(",").map((s2) => s2.trim()).filter(Boolean);
    } catch {
      tools = toolsRaw.split(",").map((s2) => s2.trim()).filter(Boolean);
    }
  }
  const firstCall = a["gen_ai.request.model"] || a["llm.model_name"] ? null : spans.find((s2) => kindOf(s2.name || "", s2.attributes) === "api" && firstAttr(s2.attributes || {}, MODEL_KEYS));
  const requestModel = a["gen_ai.request.model"] || a["llm.model_name"] || (firstCall ? String(firstAttr(firstCall.attributes, MODEL_KEYS)) : null);
  const responseModel = a["gen_ai.response.model"] || null;
  return {
    requestModel,
    responseModel: responseModel && responseModel !== requestModel ? responseModel : null,
    inputTokens,
    outputTokens,
    reasoningTokens: num2("gen_ai.usage.reasoning.output_tokens", "llm.token_count.completion_details.reasoning"),
    cacheReadTokens: num2("gen_ai.usage.cache_read.input_tokens", "gen_ai.usage.cache_read_input_tokens", "llm.token_count.prompt_details.cache_read"),
    totalTokens,
    cost,
    costUnknown,
    tools,
    exitReason: a["hermes.turn.exit_reason"] || null,
    finalStatus: a["hermes.turn.final_status"] || null,
    session: a["hermes.session_id"] || a["session.id"] || a["session_id"] || null,
    turn: num2("hermes.turn.number"),
    platform: a["hermes.platform"] || null,
    images: num2("hermes.turn.image_count")
  };
}
function topLevelSubagents(spans) {
  const subs = spans.filter((s2) => kindOf(s2.name || "", s2.attributes) === "subagent");
  const children = new Set(
    subs.map((s2) => s2.attributes?.["hermes.subagent.child_session_id"]).filter((v) => v != null && v !== "").map(String)
  );
  return subs.filter((s2) => !children.has(String(s2.attributes?.["hermes.subagent.parent_session_id"] ?? "")));
}
var SUBAGENT_ERROR_STATUSES = /* @__PURE__ */ new Set(["error", "errored", "failed", "failure", "cancelled", "canceled", "timeout", "timed_out", "stalled"]);
var sumKnown = (vals) => {
  const known = vals.filter((v) => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};
function agentBreakdown(rootAttrs, spans) {
  const top = topLevelSubagents(spans);
  if (!top.length) return null;
  const f = headerFacts(rootAttrs, spans);
  const main = {
    label: "main",
    main: true,
    model: f.requestModel,
    tokens: f.totalTokens,
    calls: attrNum(rootAttrs || {}, "hermes.turn.api_call_count"),
    cost: f.cost,
    error: false
  };
  const subs = top.map((s2) => {
    const a = s2.attributes || {};
    const role = a["hermes.subagent.role"] || a["gen_ai.agent.name"] || "";
    return {
      label: role ? String(role) : "subagent",
      main: false,
      model: a["gen_ai.request.model"] || null,
      tokens: attrNum(a, "hermes.subagent.usage.total_tokens"),
      calls: attrNum(a, "hermes.subagent.api_call_count"),
      cost: attrNum(a, "hermes.subagent.cost.usage"),
      error: SUBAGENT_ERROR_STATUSES.has(String(a["hermes.subagent.status"] || "").toLowerCase())
    };
  });
  const rows = [main, ...subs];
  return {
    rows,
    total: {
      tokens: sumKnown(rows.map((r) => r.tokens)),
      calls: sumKnown(rows.map((r) => r.calls)),
      cost: rows.every((r) => r.cost != null) ? sumKnown(rows.map((r) => r.cost)) : null
    }
  };
}
var UNDERSCORE_SEGMENTS = ["gen_ai", "prompt_cache", "execute_tool", "time_to_first_chunk"];
function metricOtlpName(n) {
  if (n.includes(".")) return n;
  const base2 = n.replace(/_(sum|count|bucket|total)$/, "").replace(/_(milliseconds|seconds|bytes|ratio|percent|watts)$/, "");
  const toks = base2.split("_");
  const out = [];
  for (let i = 0; i < toks.length; ) {
    const seg = UNDERSCORE_SEGMENTS.find((s2) => toks.slice(i, i + s2.split("_").length).join("_") === s2);
    out.push(seg || toks[i]);
    i += seg ? seg.split("_").length : 1;
  }
  return out.join(".");
}

// src/core/logs-lib.ts
var EVENT_FIELD_PREFIXES = ["body.", "body_"];
var SKIP_SUMMARY_KEYS = /* @__PURE__ */ new Set(["event.name", "event_name", "nemo_relay.mark.name", "nemo_relay_mark_name"]);
function emptyBodySummary(r, max = 120) {
  if (r.body) return "";
  const attrs = r.attributes || {};
  const scalar = (v) => v != null && v !== "" && typeof v !== "object";
  const keys = Object.keys(attrs).filter((k) => scalar(attrs[k]) && !SKIP_SUMMARY_KEYS.has(k));
  const fields = keys.filter((k) => EVENT_FIELD_PREFIXES.some((p) => k.startsWith(p)));
  const chosen = (fields.length ? fields : keys).sort();
  const parts2 = chosen.map((k) => {
    const short = EVENT_FIELD_PREFIXES.reduce((name, p) => name.startsWith(p) ? name.slice(p.length) : name, k);
    return `${short}=${String(attrs[k])}`;
  });
  const text = parts2.join(" ");
  return text.length > max ? text.slice(0, max - 1) + "\u2026" : text;
}
var SEVERITY_OF = {
  FATAL: "ERROR",
  CRITICAL: "ERROR",
  ERROR: "ERROR",
  WARN: "WARN",
  WARNING: "WARN",
  INFO: "INFO",
  DEBUG: "DEBUG",
  TRACE: "DEBUG"
};
function severityOf(level) {
  return SEVERITY_OF[String(level || "").toUpperCase()] || "OTHER";
}
function levelName(level) {
  return String(level || "").toUpperCase();
}
function logKey(l, index) {
  return String(l.id ?? l.seq ?? `${l.time_unix_nano || 0}:${l.logger || ""}:${index}`);
}
function logsSpan(rows) {
  if (!rows.length) return null;
  return { oldestNs: rows[rows.length - 1].time_unix_nano || 0, newestNs: rows[0].time_unix_nano || 0 };
}
function logPageNote(page, paused) {
  const parts2 = page > 1 ? [`page ${page}`] : [];
  parts2.push(page > 1 ? "older page, not following" : paused ? "paused" : "following");
  return parts2.join(" \xB7 ");
}
function severityCounts(rows) {
  const bySeverity = { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0, OTHER: 0 };
  let events = 0;
  for (const r of rows) {
    bySeverity[severityOf(r.level)] += 1;
    if (r.event_name) events += 1;
  }
  return { total: rows.length, events, bySeverity };
}
function timeBuckets(rows, n, startNs, endNs) {
  const times = rows.map((r) => Number(r.time_unix_nano || 0)).filter((t) => t > 0);
  if (!n || n < 1) return [];
  const lo = startNs ?? (times.length ? Math.min(...times) : 0);
  const hi = endNs ?? (times.length ? Math.max(...times) : 0);
  if (!(hi > lo)) {
    const one = { startNs: lo, total: 0, errors: 0, warns: 0 };
    for (const r of rows) {
      one.total += 1;
      const s2 = severityOf(r.level);
      if (s2 === "ERROR") one.errors += 1;
      else if (s2 === "WARN") one.warns += 1;
    }
    return [one];
  }
  const width = (hi - lo) / n;
  const out = Array.from({ length: n }, (_, i) => ({ startNs: Math.round(lo + i * width), total: 0, errors: 0, warns: 0 }));
  for (const r of rows) {
    const t = Number(r.time_unix_nano || 0);
    if (!t) continue;
    let i = Math.floor((t - lo) / width);
    if (i >= n) i = n - 1;
    if (i < 0) i = 0;
    out[i].total += 1;
    const s2 = severityOf(r.level);
    if (s2 === "ERROR") out[i].errors += 1;
    else if (s2 === "WARN") out[i].warns += 1;
  }
  return out;
}
var GROUP_ORDER = ["event", "hermes", "gen_ai", "exception", "code", "resource", "other"];
var GROUP_LABEL = {
  event: "Event",
  hermes: "Hermes",
  gen_ai: "GenAI",
  exception: "Exception",
  code: "Code location",
  resource: "Resource",
  other: "Other"
};
var RESOURCE_KEY = /^(service|host|process|os|telemetry|deployment|container|k8s|cloud)\./;
function groupLogAttributes(attrs, opts = {}) {
  const buckets = { event: [], hermes: [], gen_ai: [], exception: [], code: [], resource: [], other: [] };
  let stacktrace = null;
  for (const [k, v] of Object.entries(attrs || {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (k === "exception.stacktrace") {
      stacktrace = String(v);
      continue;
    }
    if (k.startsWith("hermes.")) buckets.hermes.push([k, v]);
    else if (k.startsWith("gen_ai.")) buckets.gen_ai.push([k, v]);
    else if (k.startsWith("exception.")) buckets.exception.push([k, v]);
    else if (k.startsWith("code.")) buckets.code.push([k, v]);
    else if (k === "event.name" || k === "event_name") buckets.event.push([k, v]);
    else if (opts.resource && RESOURCE_KEY.test(k)) buckets.resource.push([k, v]);
    else buckets.other.push([k, v]);
  }
  return {
    groups: GROUP_ORDER.filter((g) => buckets[g].length).map((g) => ({ label: GROUP_LABEL[g], entries: buckets[g] })),
    stacktrace
  };
}
var RICH_KEY = /^(gen_ai\.(input|output)\.messages|gen_ai\.(prompt|completion)|gen_ai\.tool\.call\.(arguments|result)|input\.value|output\.value|hermes\.tool\.(command|output)|exception\.message)$/;
function isRichLogValue(key, value2) {
  return RICH_KEY.test(key) || typeof value2 === "string" && value2.length > 200;
}
function codeLocation(attrs) {
  const a = attrs || {};
  const file = a["code.file.path"] || a["code.filepath"];
  if (!file) return null;
  const line = a["code.line.number"] ?? a["code.lineno"];
  const fn = a["code.function.name"] || a["code.function"];
  return `${String(file).split("/").slice(-2).join("/")}${line != null ? `:${line}` : ""}${fn ? ` (${fn})` : ""}`;
}
function contextWindow(timeUnixNano, windowS) {
  const centerS = Math.floor(Number(timeUnixNano || 0) / 1e9);
  return { startS: Math.max(0, centerS - windowS), endS: centerS + windowS + 1 };
}
function attributionHint(attrs) {
  const tier = (attrs || {})["hermes.log.attribution"];
  if (!tier) return null;
  const titles = {
    context: "a span was current on the logging thread",
    session_tag: "Hermes's own session tag on the record",
    single_session: "the one session with a turn in flight"
  };
  return { text: String(tier).replace("_", " "), title: titles[String(tier)] || String(tier) };
}
function dedupe(rows) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const r of rows) {
    const k = r.id != null ? `id:${r.id}` : r.seq != null ? `seq:${r.seq}` : `${r.time_unix_nano || 0}|${r.logger || ""}|${r.body || ""}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

// src/core/params.ts
var LOCAL = "local";
var LEGACY_LOCAL = "live";
function normalizeSource(source) {
  return !source || source === LEGACY_LOCAL ? LOCAL : source;
}
function withBackend(params, source) {
  if (source && source !== LOCAL) params.set("backend", source);
  return params;
}
var DEFAULT_FILTERS = {
  lookback: 1,
  status: "",
  kind: "",
  tool: "",
  model: "",
  session: "",
  minDurationMs: "",
  text: "",
  traceId: "",
  q: "",
  service: "",
  rootsOnly: true
};
function isDefaultFilters(f) {
  return Object.keys(DEFAULT_FILTERS).every((k) => DEFAULT_FILTERS[k] === f[k]);
}
function clearedFilters(f) {
  return { ...DEFAULT_FILTERS, lookback: f.lookback, rootsOnly: f.rootsOnly };
}
var BACKEND_ONLY_FILTERS = ["q", "service", "rootsOnly"];
function activeTraceFilters(f, backend) {
  const out = [];
  const add = (key, label) => {
    if (backend || !BACKEND_ONLY_FILTERS.includes(key)) out.push({ key, label });
  };
  if (f.status) add("status", f.status === "error" ? "errors only" : "ok only");
  if (f.kind) add("kind", `kind ${f.kind}`);
  if (f.tool.trim()) add("tool", `tool ${f.tool.trim()}`);
  if (f.model.trim()) add("model", `model ${f.model.trim()}`);
  if (f.session.trim()) add("session", `session ${f.session.trim()}`);
  if (Number(f.minDurationMs) > 0) add("minDurationMs", `\u2265 ${Math.floor(Number(f.minDurationMs))} ms`);
  if (f.text.trim()) add("text", `"${f.text.trim()}"`);
  if (f.traceId.trim()) add("traceId", `trace ${f.traceId.trim()}`);
  if (f.q.trim()) add("q", `query ${f.q.trim()}`);
  if (f.service.trim()) add("service", `service ${f.service.trim()}`);
  if (f.rootsOnly !== DEFAULT_FILTERS.rootsOnly) add("rootsOnly", "every matching span");
  return out;
}
function clearTraceFilter(f, key) {
  return { ...f, [key]: DEFAULT_FILTERS[key] };
}
var LOOKBACKS = [
  { label: "15m", hours: 0.25 },
  { label: "1h", hours: 1 },
  { label: "6h", hours: 6 },
  { label: "24h", hours: 24 },
  { label: "3d", hours: 72 },
  { label: "7d", hours: 168 },
  { label: "30d", hours: 720 }
];
function lookbackLabel(hours) {
  const l = LOOKBACKS.find((x) => x.hours === hours);
  if (l) return l.label;
  const round = (n) => String(Math.round(n * 100) / 100);
  if (hours < 1) return `${round(hours * 60)}m`;
  if (hours >= 24 && hours % 24 === 0) return `${hours / 24}d`;
  return `${round(hours)}h`;
}
var KINDS = ["agent", "cron", "subagent", "tool", "llm", "api", "approval", "human_input", "skill", "session", "other"];
var firstName = (kind) => {
  const rule = KIND_RULES.find((r) => r.kind === kind);
  return rule ? [...rule.prefixes, ...rule.exact][0] : void 0;
};
var KIND_PREFIX = Object.fromEntries(
  KINDS.map((k) => [k, firstName(k === "cron" ? "agent" : k === "subagent" ? "session" : k)]).filter((e) => !!e[1])
);
var KIND_SPAN_KIND = { cron: "cron", subagent: "subagent" };
function liveParams(f, limit = 50, beforeNs) {
  const p = new URLSearchParams({ lookback_hours: String(f.lookback), limit: String(limit) });
  if (f.status) p.set("status", f.status);
  if (f.kind) p.set("kind", f.kind);
  if (f.tool.trim()) p.set("tool", f.tool.trim());
  if (f.model.trim()) p.set("model", f.model.trim());
  if (f.session.trim()) p.set("session", f.session.trim());
  if (Number(f.minDurationMs) > 0) p.set("min_duration_ms", String(Math.floor(Number(f.minDurationMs))));
  if (f.text.trim()) p.set("text", f.text.trim());
  if (f.traceId.trim()) p.set("trace_id", f.traceId.trim());
  if (beforeNs && /^\d+$/.test(beforeNs)) p.set("before_ns", beforeNs);
  return p;
}
function backendParams(f, source, limit = 50, beforeNs) {
  const p = withBackend(new URLSearchParams({ lookback_hours: String(f.lookback), limit: String(limit) }), source);
  const rootsOnly = f.rootsOnly && !f.kind && !f.tool.trim();
  p.set("roots_only", String(rootsOnly));
  if (f.status) p.set("status", f.status);
  if (f.kind && KIND_PREFIX[f.kind]) p.set("name_prefix", KIND_PREFIX[f.kind]);
  if (f.kind && KIND_SPAN_KIND[f.kind]) p.set("span_kind", KIND_SPAN_KIND[f.kind]);
  if (f.tool.trim()) p.set("tool", f.tool.trim());
  if (f.model.trim()) p.set("model", f.model.trim());
  if (f.session.trim()) p.set("session", f.session.trim());
  if (Number(f.minDurationMs) > 0) p.set("min_duration_ms", String(Math.floor(Number(f.minDurationMs))));
  if (f.text.trim()) p.set("free_text", f.text.trim());
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.service.trim()) p.set("service", f.service.trim());
  if (beforeNs && /^\d+$/.test(beforeNs)) p.set("before_ns", beforeNs);
  return p;
}
var FILTER_FIELD_OF = {
  lookback: "lookback",
  status: "status_error",
  kind: "name",
  tool: "tool",
  model: "model",
  session: "session",
  minDurationMs: "min_duration",
  text: "free_text",
  traceId: "trace_id",
  q: "raw",
  service: "service",
  rootsOnly: "roots_only"
};
function fieldSupport(support, field) {
  if (!support) return "unknown";
  const key = FILTER_FIELD_OF[field];
  const v = support[key];
  if (field === "status" && v === void 0) return support["status_ok"] ?? "unknown";
  return v ?? "unknown";
}
var DEFAULT_LOG_FILTERS = {
  minLevel: "0",
  logger: "",
  session: "",
  traceId: "",
  text: "",
  lookback: 1,
  eventsOnly: false,
  eventName: "",
  centerNs: "",
  windowS: 30
};
var LOG_PAGE_SIZES = [100, 200, 500, 1e3];
var DEFAULT_LOG_PAGE = 200;
var LOG_LEVELS = [
  { value: "0", label: "All levels", otel: 0 },
  { value: "10", label: "DEBUG+ (sev 5)", otel: 5 },
  { value: "20", label: "INFO+ (sev 9)", otel: 9 },
  { value: "30", label: "WARN+ (sev 13)", otel: 13 },
  { value: "40", label: "ERROR+ (sev 17)", otel: 17 }
];
function logFiltersForSession(session, lookback) {
  return { ...DEFAULT_LOG_FILTERS, session, lookback };
}
function logFiltersAround(timeUnixNano, lookback, windowS = DEFAULT_LOG_FILTERS.windowS) {
  return { ...DEFAULT_LOG_FILTERS, centerNs: String(timeUnixNano || ""), windowS, lookback };
}
function logFiltersForEvent(f, eventName) {
  return { ...f, eventName, eventsOnly: true };
}
function withoutLogContext(f) {
  return { ...f, centerNs: "" };
}
function activeLogFilters(f) {
  const out = [];
  if (Number(f.minLevel) > 0) out.push({ key: "minLevel", label: LOG_LEVELS.find((l) => l.value === f.minLevel)?.label || `level ${f.minLevel}+` });
  if (f.logger.trim()) out.push({ key: "logger", label: `logger ${f.logger.trim()}` });
  if (f.session.trim()) out.push({ key: "session", label: `session ${f.session.trim()}` });
  if (f.traceId.trim()) out.push({ key: "traceId", label: `trace ${f.traceId.trim()}` });
  if (f.text.trim()) out.push({ key: "text", label: `"${f.text.trim()}"` });
  if (f.eventName.trim()) out.push({ key: "events", label: `event ${f.eventName.trim()}` });
  else if (f.eventsOnly) out.push({ key: "events", label: "events only" });
  if (f.centerNs) out.push({ key: "context", label: `\xB1${f.windowS} s around ${fmtAbsTime(Number(f.centerNs))}` });
  return out;
}
function clearLogFilter(f, key) {
  switch (key) {
    case "minLevel":
      return { ...f, minLevel: DEFAULT_LOG_FILTERS.minLevel };
    case "events":
      return { ...f, eventsOnly: false, eventName: "" };
    case "context":
      return withoutLogContext(f);
    default:
      return { ...f, [key]: "" };
  }
}
function logParams(f, source, limit, beforeNs) {
  const p = withBackend(new URLSearchParams({ lookback_hours: String(f.lookback), limit: String(limit) }), source);
  if (Number(f.minLevel) > 0) p.set("min_level", f.minLevel);
  if (f.logger.trim()) p.set("logger", f.logger.trim());
  if (f.session.trim()) p.set("session", f.session.trim());
  if (f.traceId.trim()) p.set("trace_id", f.traceId.trim());
  if (f.text.trim()) p.set("text", f.text.trim());
  if (f.eventName.trim()) p.set("event_name", f.eventName.trim());
  else if (f.eventsOnly) p.set("events_only", "1");
  if (f.centerNs && /^\d+$/.test(f.centerNs)) {
    const { startS, endS } = contextWindow(Number(f.centerNs), f.windowS);
    p.set("start_s", String(startS));
    p.set("end_s", String(endS));
  }
  if (beforeNs && /^\d+$/.test(beforeNs)) p.set("before_ns", beforeNs);
  return p;
}
function cursorOf(cursors) {
  return cursors.length ? cursors[cursors.length - 1] : null;
}
function olderCursors(cursors, next) {
  return next ? [...cursors, next] : cursors;
}
function newerCursors(cursors) {
  return cursors.slice(0, -1);
}
function lookbackCovering(hours) {
  return (LOOKBACKS.find((l) => l.hours >= hours) || LOOKBACKS[LOOKBACKS.length - 1]).hours;
}
function sessionLookback(startNs, now = Date.now()) {
  return Math.min(720, Math.max(1, Math.ceil((now - startNs / 1e6) / 36e5) + 1));
}
var RANGES = [
  { label: "15m", hours: 0.25, bucket: 15 },
  { label: "1h", hours: 1, bucket: 60 },
  { label: "6h", hours: 6, bucket: 300 },
  { label: "24h", hours: 24, bucket: 900 },
  { label: "3d", hours: 72, bucket: 3600 },
  { label: "7d", hours: 168, bucket: 3600 * 3 },
  { label: "30d", hours: 720, bucket: 3600 * 12 }
];
var AGGS = ["sum", "count", "avg", "max", "last"];
var RANGE_GROUPS = [
  { label: "Minutes", hours: [5 / 60, 0.25, 0.5] },
  { label: "Hours", hours: [1, 3, 6, 12, 24] },
  { label: "Days", hours: [48, 72, 168, 336, 720, 2160] }
];
var RANGE_STEPS = RANGE_GROUPS.flatMap((g) => g.hours);
var MIN_RANGE_HOURS = 1 / 60;
var MAX_RANGE_HOURS = 8760;
var BUCKET_STEPS = [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];
function rangeFor(hours) {
  const listed = RANGES.find((r) => r.hours === hours);
  if (listed) return listed;
  const want = hours * 3600 / 100;
  return { label: lookbackLabel(hours), hours, bucket: BUCKET_STEPS.find((b) => b >= want) ?? 86400 };
}

// src/core/sources.ts
function backendUsable(b, need) {
  if (!b.supported) return false;
  if (need === "metrics") return b.metrics;
  if (need === "logs") return b.logs;
  return b.traces !== false;
}
function unusableReason(b, need) {
  if (!b.supported) return `no dashboard adapter for type ${b.type}`;
  const mode = b.modes?.[need];
  if (mode === "write_only" || mode === "off") return `${need} are ${mode.replace("_", " ")} here`;
  if (need === "traces" && b.traces === false) return "traces are not read from it";
  if (need === "metrics" && !b.metrics) return "does not serve metrics to the tab";
  if (need === "logs" && !b.logs) return "does not serve logs to the tab";
  return null;
}
function localReadable(status2) {
  return status2?.local_store?.readable !== false;
}
function readableSources(status2, need) {
  const all = status2?.available || [];
  const readableAtAll = (b) => !b.modes || Object.values(b.modes).some((m) => m === "read_write" || m === "read_only");
  const listed = all.filter(readableAtAll);
  return {
    local: localReadable(status2),
    usable: listed.filter((b) => backendUsable(b, need)),
    unusable: listed.filter((b) => !backendUsable(b, need))
  };
}
function modeBadge(mode) {
  if (!mode || mode === "read_write") return null;
  if (mode === "read_only") return "read only";
  if (mode === "write_only") return "write only";
  return mode;
}
function sourceLabel(b) {
  const base2 = b.type !== b.name ? `${b.name} (${b.type})` : b.name;
  const badge2 = modeBadge(b.mode);
  return badge2 ? `${base2} \xB7 ${badge2}` : base2;
}
function servesLogs(status2, source, isLocal) {
  if (isLocal) return true;
  const entry = (status2?.available || []).find((b) => b.name === source) || null;
  return !!(entry?.logs || status2?.active === source && status2?.logs);
}
function logSources(status2) {
  return (status2?.available || []).filter((b) => b.logs).map((b) => b.name);
}
var LOCAL_FILTERS = {
  service: "none",
  name: "server",
  model: "server",
  session: "server",
  tool: "server",
  min_duration: "server",
  status_error: "server",
  status_ok: "server",
  free_text: "server",
  trace_id: "server",
  raw: "none",
  roots_only: "none",
  lookback: "server"
};

// src/core/values.ts
function parseJsonish(raw) {
  if (typeof raw !== "string") return raw;
  const t = raw.trim();
  if (!(t.startsWith("[") || t.startsWith("{"))) return raw;
  try {
    return JSON.parse(t);
  } catch {
    return raw;
  }
}
function parseCutJson(text) {
  const s2 = text.trim();
  if (!/^[[{]/.test(s2)) return null;
  let i = 0;
  let cut = false;
  const BAD = new Error("not JSON");
  const ws = () => {
    while (i < s2.length && /\s/.test(s2[i])) i++;
  };
  const str2 = () => {
    let j = i + 1;
    while (j < s2.length && s2[j] !== '"') j += s2[j] === "\\" ? 2 : 1;
    if (j >= s2.length) {
      const body = s2.slice(i + 1).replace(/\\(u[0-9a-fA-F]{0,3})?$/, "");
      i = s2.length;
      cut = true;
      try {
        return `${JSON.parse(`"${body}"`)}\u2026`;
      } catch {
        return `${body}\u2026`;
      }
    }
    const lit = s2.slice(i, j + 1);
    i = j + 1;
    try {
      return JSON.parse(lit);
    } catch {
      throw BAD;
    }
  };
  const val = () => {
    ws();
    if (i >= s2.length) {
      cut = true;
      return void 0;
    }
    const c = s2[i];
    if (c === "{") {
      i++;
      const o = {};
      for (; ; ) {
        ws();
        if (i >= s2.length) {
          cut = true;
          return o;
        }
        if (s2[i] === "}") {
          i++;
          return o;
        }
        if (s2[i] === ",") {
          i++;
          continue;
        }
        if (s2[i] !== '"') throw BAD;
        const k = str2();
        ws();
        if (i >= s2.length) {
          cut = true;
          return o;
        }
        if (s2[i] !== ":") throw BAD;
        i++;
        const v = val();
        if (v !== void 0) o[k] = v;
      }
    }
    if (c === "[") {
      i++;
      const a = [];
      for (; ; ) {
        ws();
        if (i >= s2.length) {
          cut = true;
          return a;
        }
        if (s2[i] === "]") {
          i++;
          return a;
        }
        if (s2[i] === ",") {
          i++;
          continue;
        }
        const v = val();
        if (v !== void 0) a.push(v);
      }
    }
    if (c === '"') return str2();
    const m = /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.])/.exec(s2.slice(i, i + 64));
    if (m) {
      i += m[0].length;
      return JSON.parse(m[0]);
    }
    if (/^[-+.\w]*$/.test(s2.slice(i))) {
      i = s2.length;
      cut = true;
      return void 0;
    }
    throw BAD;
  };
  try {
    const value2 = val();
    ws();
    if (i < s2.length || !value2 || typeof value2 !== "object") return null;
    return { value: value2, cut };
  } catch {
    return null;
  }
}
function parseLoose(raw) {
  const v = parseJsonish(raw);
  if (typeof v !== "string") return v;
  return parseCutJson(v)?.value ?? v;
}
function isCutJson(raw) {
  return typeof raw === "string" && typeof parseJsonish(raw) === "string" && !!parseCutJson(raw);
}
function parsePyRepr(raw) {
  if (typeof raw !== "string") return raw;
  const t = raw.trim();
  if (!(t.startsWith("[") && t.endsWith("]") || t.startsWith("{") && t.endsWith("}"))) return raw;
  if (!t.includes("'")) return raw;
  try {
    return JSON.parse(
      t.replace(/'/g, '"').replace(/\bTrue\b/g, "true").replace(/\bFalse\b/g, "false").replace(/\bNone\b/g, "null")
    );
  } catch {
    return raw;
  }
}
function toolCallOf(tc) {
  if (!tc || typeof tc !== "object") return null;
  const fn = tc.function && typeof tc.function === "object" ? tc.function : tc;
  const name = fn.name ?? tc.name;
  if (typeof name !== "string" || !name) return null;
  let args = fn.arguments ?? tc.arguments ?? tc.args ?? tc.input ?? null;
  if (typeof args === "string") args = parseJsonish(args);
  return { id: tc.id != null ? String(tc.id) : null, name, args };
}
function parseToolCalls(raw) {
  const v = parseJsonish(raw);
  if (!Array.isArray(v) || !v.length) return null;
  const calls = v.map(toolCallOf);
  return calls.every((c) => c !== null) ? calls : null;
}
function imageSrc(p) {
  if (!p || typeof p !== "object") return null;
  let src = null;
  if (p.type === "uri" && p.modality === "image") src = p.uri;
  else if (p.type === "image_url" || p.type === "input_image") src = typeof p.image_url === "string" ? p.image_url : p.image_url?.url;
  else if (p.type === "image" && p.source) src = p.source.data ? `data:${p.source.media_type || "image/png"};base64,${p.source.data}` : p.source.url;
  return typeof src === "string" && src ? src : null;
}
function imageView(src) {
  const m = /^data:image\/([a-z0-9.+*-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(src);
  if (m) {
    const bytes = Math.floor(m[2].length * 3 / 4);
    const size = bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return { src, note: `${m[1] === "*" ? "" : `${m[1].replace(/\+.*/, "").toUpperCase()} `}image, ${size}` };
  }
  return src.startsWith("data:") ? { src: null, note: "An image, not recorded in full" } : { src: null, note: `Image at ${src}` };
}
function partsOfContent(c) {
  if (c == null || c === "") return [];
  if (typeof c === "string") return [{ type: "text", text: c }];
  if (Array.isArray(c)) {
    const out = [];
    for (const p of c) {
      if (typeof p === "string") out.push({ type: "text", text: p });
      else if (p && typeof p === "object" && typeof p.text === "string") out.push({ type: "text", text: p.text });
      else if (p && typeof p === "object" && (p.type === "text" || p.type === "reasoning") && typeof p.content === "string")
        out.push({ type: "text", text: p.content });
      else if (p && typeof p === "object" && p.type === "tool_call_response")
        out.push({ type: "text", text: typeof p.response === "string" ? p.response : JSON.stringify(p.response) });
      else if (p && typeof p === "object" && (p.type === "tool_use" || p.type === "tool_call")) {
        const tc = toolCallOf(p);
        if (tc) out.push({ type: "tool_call", ...tc });
      } else if (imageSrc(p)) out.push({ type: "image", src: imageSrc(p) });
      else out.push({ type: "other", label: p && p.type || "part", value: p });
    }
    return out;
  }
  return [{ type: "other", label: "content", value: c }];
}
function parseChat(raw) {
  const v = parseJsonish(raw);
  const list2 = Array.isArray(v) ? v : v && typeof v === "object" && (v.role || v["message.role"]) ? [v] : null;
  if (!list2 || !list2.length) return null;
  const out = [];
  for (const m of list2) {
    if (!m || typeof m !== "object") return null;
    const role = m.role ?? m["message.role"];
    if (typeof role !== "string") return null;
    const parts2 = partsOfContent(m.content ?? m["message.content"] ?? m.parts);
    const response = Array.isArray(m.parts) ? m.parts.find((p) => p && p.type === "tool_call_response") : null;
    const tcs = m.tool_calls ?? m["message.tool_calls"];
    if (Array.isArray(tcs)) {
      for (const tc of tcs) {
        const call2 = toolCallOf(tc);
        if (call2) parts2.push({ type: "tool_call", ...call2 });
      }
    }
    out.push({
      role,
      parts: parts2,
      toolCallId: m.tool_call_id != null ? String(m.tool_call_id) : response && response.id != null ? String(response.id) : null,
      name: typeof m.name === "string" ? m.name : null
    });
  }
  return out;
}
var MD_CUES = /(^|\n)(#{1,6} |\s*[-*] |\s*\d+\. |```|> )|\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)/;
function looksLikeCode(text) {
  const t = text.trim();
  return /^[[{]/.test(t) || /\\n.*\\n/.test(t);
}
function looksLikeMarkdown(text) {
  return typeof text === "string" && text.length > 0 && MD_CUES.test(text);
}
var COMMAND_KEYS = /* @__PURE__ */ new Set(["hermes.tool.command", "hermes.approval.command", "hermes.turn.tool_commands"]);
var PATH_KEYS = /* @__PURE__ */ new Set(["hermes.skill.path", "hermes.tool.target", "hermes.turn.tool_targets", "code.file.path"]);
var ID_KEYS = /* @__PURE__ */ new Set([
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
  "correlation.id"
]);
var PROSE_KEYS = /* @__PURE__ */ new Set([
  "gen_ai.system_instructions",
  "hermes.subagent.goal",
  "hermes.subagent.summary",
  "hermes.approval.description",
  "llm.output.content",
  "error.message"
]);
var LIST_KEYS = {
  "hermes.turn.tools": ",",
  "hermes.turn.tool_outcomes": ",",
  "hermes.turn.tool_targets": "|",
  "hermes.turn.skills": ",",
  "hermes.turn.tool_commands": "|",
  "hermes.approval.pattern_keys": ",",
  "gen_ai.request.stop_sequences": ","
};
function splitList(key, value2) {
  if (typeof value2 !== "string") return Array.isArray(value2) ? value2.map(String) : null;
  const sep = LIST_KEYS[key];
  const py = parsePyRepr(value2);
  if (Array.isArray(py)) return py.map(String);
  if (!sep) return null;
  return value2.split(sep).map((s2) => s2.trim()).filter(Boolean);
}
function textParts(raw) {
  const v = parseJsonish(raw);
  if (!Array.isArray(v) || !v.length) return null;
  if (!v.every((p) => p && typeof p === "object" && p.type === "text" && typeof p.content === "string")) return null;
  return v.map((p) => p.content).join("\n\n");
}
function classify(key, raw) {
  if (raw == null || raw === "") return { kind: "empty", value: raw, text: "" };
  const text = typeof raw === "string" ? raw : JSON.stringify(raw);
  const k = key.toLowerCase();
  if (typeof raw === "boolean" || /^(true|false)$/i.test(text.trim())) {
    return { kind: "bool", value: /^true$/i.test(text.trim()) || raw === true, text };
  }
  if (COMMAND_KEYS.has(key) && key !== "hermes.turn.tool_commands") return { kind: "command", value: text, text };
  const list2 = splitList(key, raw);
  const isRepr = typeof raw === "string" && Array.isArray(parsePyRepr(raw));
  if (list2 && (list2.length > 1 || key in LIST_KEYS || isRepr)) return { kind: "list", value: list2, text };
  if (ID_KEYS.has(key)) return { kind: "id", value: text, text };
  if (PATH_KEYS.has(key)) return { kind: "path", value: text, text };
  if (/^https?:\/\/\S+$/.test(text.trim())) return { kind: "url", value: text.trim(), text };
  const num2 = typeof raw === "number" ? raw : /^-?\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : null;
  if (num2 != null && Number.isFinite(num2)) {
    if (/(_ms|\.ms|duration_ms|latency_ms)$/.test(k)) return { kind: "duration", value: num2, text };
    if (/duration_s$/.test(k)) return { kind: "duration", value: num2 * 1e3, text };
    return { kind: "count", value: num2, text };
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
function pretty(raw) {
  if (raw == null) return "";
  const v = parseLoose(raw);
  return typeof v === "string" ? v : JSON.stringify(v, null, 2);
}
function fmtCount(n) {
  return Number.isInteger(n) ? n.toLocaleString("en-US") : String(n);
}
function splitToolResult(raw) {
  const v = parseLoose(raw);
  if (!v || typeof v !== "object" || Array.isArray(v)) return { output: typeof v === "string" ? v : null, rest: null, error: null };
  const out = v.output ?? v.result ?? v.content ?? v.stdout ?? null;
  const rest = {};
  for (const [k, val] of Object.entries(v)) {
    if (k === "output" || k === "result" || k === "content" || k === "stdout") continue;
    rest[k] = val;
  }
  const err = typeof v.error === "string" ? v.error : v.success === false ? "failed" : null;
  return {
    output: typeof out === "string" ? out : out == null ? null : JSON.stringify(out, null, 2),
    rest: Object.keys(rest).length ? rest : null,
    error: err
  };
}
function turnTools(a) {
  return {
    tools: splitList("hermes.turn.tools", a["hermes.turn.tools"]) || [],
    outcomes: splitList("hermes.turn.tool_outcomes", a["hermes.turn.tool_outcomes"]) || [],
    commands: splitList("hermes.turn.tool_commands", a["hermes.turn.tool_commands"]) || [],
    targets: splitList("hermes.turn.tool_targets", a["hermes.turn.tool_targets"]) || []
  };
}
var CLAMP_CHARS = 1600;
var HUGE_CHARS = 2e5;
var SYSTEM_CLAMP_CHARS = 400;
function isRich(kind) {
  return kind === "messages" || kind === "tool_calls" || kind === "json" || kind === "markdown";
}
function isBadStatus(value2) {
  return /error|fail|denied|timed?_?out|cancel/.test(String(value2).toLowerCase());
}
var ROLE_LABEL = { system: "system", user: "user", assistant: "assistant", tool: "tool result", developer: "developer" };
function roleLabel(role) {
  return ROLE_LABEL[role] || role;
}
function messageText(m) {
  return m.parts.filter((p) => p.type === "text").map((p) => p.text).join("\n");
}
function messageTextView(role, text) {
  if (role === "tool") return "tool_result";
  return looksLikeMarkdown(text) || role === "assistant" ? "markdown" : "prose";
}
function toolResultView(raw) {
  const v = parseLoose(raw);
  if (Array.isArray(v)) return { t: "list", value: v };
  if (v && typeof v === "object") {
    const { output, rest } = splitToolResult(raw);
    return { t: "fields", output, markdown: output != null && looksLikeMarkdown(output), rest };
  }
  const text = String(v ?? "");
  return { t: "text", text, markdown: looksLikeMarkdown(text) && !looksLikeCode(text) };
}
var VALUE_VIEWS = [
  { id: "structured", label: "Structured" },
  { id: "json", label: "JSON" },
  { id: "raw", label: "Raw" }
];
function rawText(raw) {
  if (raw == null) return "";
  return typeof raw === "string" ? raw : JSON.stringify(raw);
}
function isJsonValue(raw) {
  const v = parseLoose(raw);
  return !!v && typeof v === "object";
}
var JSON_TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b|([\s{}[\],:]+)|(.)/g;
function jsonTokens(text) {
  const out = [];
  const push = (t, v) => {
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
var NUMBERED_LINE = /^\s*(\d+)\|(.*)$/;
function textView(text) {
  const t = text.trim();
  if (/^https?:\/\/\S+$/.test(t)) return { t: "url" };
  const parsed = parseJsonish(text);
  if (parsed && typeof parsed === "object") return { t: "json", value: parsed };
  const lines = text.split("\n");
  if (/^(--- |diff --git )/.test(t) && /\n\+\+\+ /.test(t) && /\n@@ /.test(t)) {
    return {
      t: "diff",
      lines: lines.map((l) => {
        const sign = /^(---|\+\+\+|diff --git|index )/.test(l) ? "h" : l.startsWith("@@") ? "@" : l.startsWith("+") ? "+" : l.startsWith("-") ? "-" : " ";
        return { sign, text: l };
      })
    };
  }
  const filled = lines.filter((l) => l.trim());
  if (filled.length >= 2 && filled.every((l) => NUMBERED_LINE.test(l))) {
    return {
      t: "numbered",
      lines: lines.filter((l, i) => l.trim() || i < lines.length - 1).map((l) => {
        const m = NUMBERED_LINE.exec(l);
        return m ? { n: m[1], text: m[2] } : { n: "", text: l };
      })
    };
  }
  if (looksLikeMarkdown(text) && !looksLikeCode(text)) return { t: "markdown" };
  return { t: "text", block: text.length > 120 || text.includes("\n") };
}
var TITLE_KEYS = ["title", "name", "label", "url", "path", "file", "id", "goal", "query", "command"];
function nodePreview(v) {
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? "" : "s"}`;
  for (const k of TITLE_KEYS) {
    const x = v[k];
    if (typeof x === "string" && x.trim()) return x.length > 80 ? `${x.slice(0, 80)}\u2026` : x;
  }
  const n = Object.keys(v).length;
  return `${n} field${n === 1 ? "" : "s"}`;
}

// src/core/span-model.ts
var SUMMARY_CONTENT_KEYS = /* @__PURE__ */ new Set([
  "input.value",
  "output.value",
  "gen_ai.input.messages",
  "gen_ai.output.messages",
  "llm.input_messages",
  "llm.output.content",
  "gen_ai.tool.call.arguments",
  "gen_ai.tool.call.result",
  "gen_ai.system_instructions",
  "hermes.conversation.history"
]);
var present = (v) => v != null && v !== "";
var isTrue = (v) => String(v) === "true";
function first(a, ...keys) {
  for (const k of keys) if (present(a[k])) return a[k];
  return null;
}
function facts(items) {
  const shown = items.filter((f) => f.value != null && f.value !== "" && f.value !== false).map((f) => ({ ...f, value: String(f.value) }));
  return shown.length ? { t: "facts", items: shown } : null;
}
function badge(text, extra = {}) {
  return { text: String(text), ...extra };
}
function status(value2) {
  return present(value2) ? badge(value2, isBadStatus(value2) ? { tone: "bad" } : {}) : null;
}
function badges(items) {
  return { t: "badges", items: items.filter((b) => !!b) };
}
function value(a, label, keys, links) {
  const key = keys.find((k) => present(a[k]));
  if (!key) return null;
  return { t: "value", label, key, value: a[key], view: classify(key, a[key]), ...links ? { links } : {} };
}
function errorBlock(a) {
  const err = a["error.message"] ?? a["exception.message"];
  if (!err) return null;
  const stack2 = a["exception.stacktrace"];
  return {
    t: "error",
    label: a["error.type"] ? `error \xB7 ${a["error.type"]}` : "error",
    key: "error.message",
    value: err,
    view: classify("error.message", err),
    stack: present(stack2) ? String(stack2) : null
  };
}
var ms = (v) => v != null ? fmtDurationMs(Number(v)) : null;
var pair = (avg, peak) => avg != null ? `${avg} / ${peak ?? "?"}` : null;
function turnTokensText(f) {
  if (f.totalTokens == null) return null;
  if (f.inputTokens == null && f.outputTokens == null) return `${fmtTokens(f.totalTokens)}`;
  const parts2 = [`in ${fmtTokens(f.inputTokens ?? 0)}`, `out ${fmtTokens(f.outputTokens ?? 0)}`];
  if (f.reasoningTokens) parts2.push(`reasoning ${fmtTokens(f.reasoningTokens)}`);
  if (f.cacheReadTokens) parts2.push(`cache read ${fmtTokens(f.cacheReadTokens)}`);
  return `${fmtTokens(f.totalTokens)} (${parts2.join(" \xB7 ")})`;
}
function callTokensText(f) {
  if (f.totalTokens == null) return null;
  if (f.inputTokens == null) return `${fmtTokens(f.totalTokens)}`;
  const parts2 = [`in ${fmtTokens(f.inputTokens)}`, `out ${fmtTokens(f.outputTokens ?? 0)}`];
  if (f.reasoningTokens) parts2.push(`reasoning ${fmtTokens(f.reasoningTokens)}`);
  if (f.cacheReadTokens) parts2.push(`cache ${fmtTokens(f.cacheReadTokens)}`);
  return `${fmtTokens(f.totalTokens)} (${parts2.join(" \xB7 ")})`;
}
function outcomeText(f) {
  const parts2 = [f.finalStatus, f.exitReason].filter(Boolean);
  return parts2.length ? parts2.join(" \xB7 ") : null;
}
var tool = (a) => {
  const truncated = isTrue(a["hermes.preview.output.truncated"]);
  const origChars = Number(a["hermes.preview.output.original_chars"]);
  const name = first(a, "tool.name", "gen_ai.tool.name");
  return [
    badges([
      !!name && badge(name, { mono: true }),
      status(a["hermes.tool.outcome"] || a["status"]),
      !!a["hermes.tool.blocked_by"] && badge(`blocked by ${a["hermes.tool.blocked_by"]}`, { tone: "bad" }),
      !!a["hermes.tool.decided_by"] && badge(`decided by ${a["hermes.tool.decided_by"]}`, { note: true })
    ]),
    facts([
      { label: "target", value: a["hermes.tool.target"], mono: true },
      { label: "call id", value: a["gen_ai.tool.call.id"], mono: true },
      { label: "cpu avg / peak", value: pair(a["hermes.tool.cpu.utilization.avg"], a["hermes.tool.cpu.utilization.peak"]) },
      { label: "gpu avg / peak", value: pair(a["hermes.tool.gpu.utilization.avg"], a["hermes.tool.gpu.utilization.peak"]) }
    ]),
    errorBlock(a),
    value(a, "command", ["hermes.tool.command"]),
    value(a, "arguments", ["input.value", "gen_ai.tool.call.arguments"]),
    value(a, truncated ? `result \xB7 preview of ${Number.isFinite(origChars) ? fmtCount(origChars) : "?"} chars` : "result", [
      "output.value",
      "gen_ai.tool.call.result"
    ])
  ];
};
var call = (kind) => (a) => {
  const f = headerFacts(a);
  const http = first(a, "http.response.status_code", "gen_ai.response.status_code");
  const retries = a["hermes.retry.count"];
  return [
    facts([
      { label: "model", value: f.requestModel, mono: true },
      { label: "served by", value: f.responseModel, mono: true },
      { label: "tokens", value: callTokensText(f) },
      { label: "cost", value: f.cost != null ? fmtCostExact(f.cost) : null },
      { label: "finish", value: first(a, "llm.response.finish_reason", "gen_ai.response.finish_reasons") },
      { label: "latency", value: ms(a["llm.response.duration_ms"]) },
      { label: "messages", value: a["llm.request.message_count"] },
      { label: "mode", value: a["llm.api_mode"] },
      { label: "tool calls", value: a["llm.response.tool_calls"] },
      { label: "http", value: http, tone: http != null && Number(http) >= 400 ? "bad" : void 0 },
      { label: "retries", value: retries != null ? `${retries}${a["hermes.max_retries"] != null ? ` of ${a["hermes.max_retries"]}` : ""}` : null },
      { label: "role", value: a["hermes.call_role"], mono: true }
    ]),
    errorBlock(a),
    value(a, kind === "llm" ? "input" : "prompt", ["llm.input_messages", "input.value", "gen_ai.input.messages"]),
    value(a, "response", ["llm.output.content", "output.value", "gen_ai.output.messages"]),
    a["gen_ai.system_instructions"] && !a["input.value"] ? value(a, "system instructions", ["gen_ai.system_instructions"]) : null
  ];
};
function looksLikeScopeValue(v) {
  return v != null && typeof v === "object" && !Array.isArray(v) || typeof v === "string" && v.trim().startsWith("{");
}
var turn = (a) => {
  const f = headerFacts(a);
  const scopeIn = looksLikeScopeValue(a["input.value"]);
  const scopeOut = looksLikeScopeValue(a["output.value"]);
  const tools = turnTools(a);
  const skills = splitList("hermes.turn.skills", a["hermes.turn.skills"]);
  return [
    badges([
      status(a["hermes.turn.final_status"]),
      !!a["hermes.session.kind"] && badge(a["hermes.session.kind"]),
      isTrue(a["hermes.session.is_subagent"]) && badge("sub-agent"),
      isTrue(a["hermes.turn.fork"]) && badge("background", { hint: "a turn Hermes ran on its own, such as the background memory and skill review" }),
      isTrue(a["hermes.session.interrupted"]) && badge("interrupted", { tone: "bad" }),
      isTrue(a["hermes.session.failed"]) && badge("failed", { tone: "bad" }),
      isTrue(a["hermes.session.synthesized"]) && badge("synthesized", { hint: "root recreated by the plugin after a restart" })
    ]),
    facts([
      { label: "exit", value: a["hermes.turn.exit_reason"] },
      { label: "api calls", value: a["hermes.turn.api_call_count"] },
      { label: "tokens", value: f.totalTokens != null ? fmtTokens(f.totalTokens) : null },
      { label: "cost", value: f.cost != null ? fmtCostExact(f.cost) : f.costUnknown ? "no pricing data" : null },
      { label: "platform", value: a["hermes.platform"] },
      { label: "surface", value: a["hermes.execution_surface"] },
      { label: "profile", value: a["hermes.profile"] },
      { label: "turn", value: a["hermes.turn.number"] },
      { label: "previous session", value: a["hermes.session.previous_id"], mono: true }
    ]),
    errorBlock(a),
    value(a, "user message", scopeIn ? ["gen_ai.input.messages"] : ["input.value", "gen_ai.input.messages"], true),
    value(a, "final response", scopeOut ? ["gen_ai.output.messages"] : ["output.value", "gen_ai.output.messages"]),
    scopeIn ? value(a, "scope input", ["input.value"]) : null,
    scopeOut ? value(a, "scope output", ["output.value"]) : null,
    tools.tools.length || tools.commands.length || tools.targets.length ? { t: "tools", label: tools.tools.length ? `tools \xB7 ${tools.tools.length}` : "tools", tools } : null,
    skills && skills.length ? { t: "chips", label: "skills", items: skills, mono: true } : null
  ];
};
var skill = (a) => {
  const name = first(a, "hermes.skill.name", "gen_ai.skill.name");
  return [
    badges([
      !!name && badge(name, { mono: true }),
      status(a["hermes.skill.result_status"]),
      !!a["hermes.skill.source"] && badge(`loaded via ${a["hermes.skill.source"]}`, { note: true })
    ]),
    facts([{ label: "path", value: a["hermes.skill.path"], mono: true }]),
    errorBlock(a)
  ];
};
var approval = (a) => {
  const granted = a["hermes.approval.granted"];
  return [
    badges([
      !!a["hermes.approval.choice"] && badge(`choice: ${a["hermes.approval.choice"]}`),
      granted != null && (isTrue(granted) ? badge("granted") : badge("denied", { tone: "bad" })),
      isTrue(a["hermes.approval.timed_out"]) && badge("timed out", { tone: "bad" })
    ]),
    facts([
      { label: "decided by", value: a["hermes.approval.decided_by"] },
      { label: "surface", value: a["hermes.approval.surface"] },
      { label: "waited", value: ms(a["hermes.approval.duration_ms"]) },
      { label: "pattern", value: first(a, "hermes.approval.pattern_key", "hermes.approval.pattern_keys"), mono: true }
    ]),
    value(a, "command", ["hermes.approval.command"]),
    value(a, "description", ["hermes.approval.description"])
  ];
};
var subagent = (a) => [
  badges([!!a["hermes.subagent.role"] && badge(a["hermes.subagent.role"]), status(a["hermes.subagent.status"])]),
  facts([
    { label: "duration", value: ms(a["hermes.subagent.duration_ms"]) },
    { label: "child session", value: first(a, "hermes.subagent.child_session_id", "hermes.subagent.child_id"), mono: true },
    { label: "parent session", value: first(a, "hermes.subagent.parent_session_id", "hermes.subagent.parent_id"), mono: true }
  ]),
  errorBlock(a),
  value(a, "goal", ["hermes.subagent.goal", "input.value"]),
  value(a, "summary", ["hermes.subagent.summary", "output.value"])
];
var cron = (a) => [
  facts([{ label: "job", value: a["hermes.cron.job_id"], mono: true }]),
  errorBlock(a),
  value(a, "input", ["input.value"]),
  value(a, "output", ["output.value"])
];
var generic = (a, span) => [
  facts([
    { label: "span", value: span.name, mono: true },
    { label: "duration", value: fmtDurationMs(span.durationMs) },
    { label: "status", value: span.status?.code === 2 ? "error" : span.status?.code === 1 ? "ok" : null },
    { label: "kind", value: a["openinference.span.kind"] || a["hermes.span_kind"] || null },
    { label: "role", value: a["hermes.call_role"], mono: true },
    { label: "surface", value: a["hermes.execution_surface"] }
  ]),
  errorBlock(a),
  value(a, "input", ["input.value"]),
  value(a, "output", ["output.value"])
];
var BUILDERS = {
  tool,
  llm: call("llm"),
  api: call("api"),
  agent: turn,
  session: turn,
  skill,
  approval,
  subagent,
  cron
};
function spanSummary(span) {
  const a = span._attrs || {};
  const kind = kindOf(span.name, a);
  const build = BUILDERS[kind] || generic;
  return { kind, blocks: build(a, span).filter((b) => b !== null) };
}

// src/core/trace-detail.ts
function detailFromLive(trace, spans) {
  const list2 = spans || [];
  const { roots, all } = liveTreeFromSpans(list2);
  const root = findRoot(list2) || list2[0];
  const startNs = list2.length ? Math.min(...list2.map((s2) => s2.start_time_unix_nano || 0)) : trace.startNs;
  const endNs = list2.length ? Math.max(...list2.map((s2) => s2.end_time_unix_nano || s2.start_time_unix_nano || 0)) : trace.endNs;
  return {
    traceId: String(trace.traceId),
    title: trace.rootName,
    service: trace.service ?? null,
    durationMs: trace.durationMs,
    rootAttrs: root?.attributes || {},
    named: list2.map((s2) => ({ name: s2.name, attributes: s2.attributes || {} })),
    roots,
    all,
    error: !!trace.error,
    partial: !!trace.partial || list2.length > 0 && !findRoot(list2),
    truncated: false,
    spanCount: list2.length || null,
    uiUrl: null,
    windowNs: [startNs, endNs],
    raw: list2
  };
}
function detailFromBackend(row, detail) {
  const tree = detail ? buildSpanTree(detail.batches || detail.trace && detail.trace.batches) : { roots: [], all: [] };
  const rootSpan = tree.roots[0] || null;
  return {
    traceId: row.traceId,
    title: rootSpan?.name || row.rootName || "\u2014",
    service: row.service,
    durationMs: rootSpan ? rootSpan.durationMs : row.durationMs,
    rootAttrs: rootSpan ? rootSpan._attrs : traceAttrs(row.raw),
    named: tree.all.map((s2) => ({ name: s2.name, attributes: s2._attrs })),
    roots: tree.roots,
    all: tree.all,
    error: tree.all.some((s2) => statusCode(s2.status) === "error") || row.error,
    partial: false,
    truncated: !!detail?.truncated,
    spanCount: detail?.span_count ?? row.spanCount,
    uiUrl: detail?.ui_url || null,
    windowNs: [
      tree.all.length ? Math.min(...tree.all.map((s2) => s2.startNs)) : row.startNs,
      tree.all.length ? Math.max(...tree.all.map((s2) => s2.endNs)) : row.endNs
    ],
    raw: detail
  };
}
function rowForTraceId(traceId) {
  return {
    traceId,
    rootName: "(by id)",
    rootKind: "other",
    service: null,
    startNs: 0,
    endNs: 0,
    durationMs: 0,
    spanCount: null,
    model: null,
    tokens: null,
    cost: null,
    error: false,
    session: null,
    partial: false,
    toolName: null,
    inPreview: null,
    outPreview: null,
    raw: { traceID: traceId },
    subagents: null
  };
}
function traceState(d) {
  return d.partial ? "running" : d.error ? "error" : "ok";
}
var STATE_TEXT = { running: "in progress", error: "error", ok: "ok" };
function traceSummaryText(d) {
  const f = headerFacts(d.rootAttrs, d.named);
  const lines = [`${d.title} \xB7 ${STATE_TEXT[traceState(d)]} \xB7 ${fmtDurationMs(d.durationMs)}`, `trace ${d.traceId}`];
  const add = (label, value2) => {
    if (value2 != null && value2 !== "") lines.push(`${label}: ${value2}`);
  };
  add("model", f.requestModel && f.responseModel ? `${f.requestModel} (served: ${f.responseModel})` : f.requestModel);
  add("tokens", turnTokensText(f));
  add("cost", f.cost != null ? fmtCostExact(f.cost) : f.costUnknown ? "no pricing data" : null);
  add("tools", f.tools.join(", "));
  add("outcome", outcomeText(f));
  add("session", f.session);
  add("turn", f.turn);
  add("platform", f.platform);
  add("spans", d.spanCount);
  if (d.uiUrl) lines.push(d.uiUrl);
  return lines.join("\n");
}
function rawSpanOf(d, spanId) {
  const raw = d.raw;
  if (Array.isArray(raw)) return raw.find((s2) => s2 && s2.span_id === spanId) ?? null;
  const batches = raw?.batches || raw?.trace?.batches || [];
  for (const b of batches) {
    for (const ss of b.scopeSpans || b.scope_spans || b.instrumentationLibrarySpans || []) {
      const hit = (ss.spans || []).find((s2) => (s2.spanId || s2.span_id) === spanId);
      if (hit) return hit;
    }
  }
  return null;
}

// src/desktop/agents.ts
var LOCAL_CONNECTION = "local";
var conn = (id) => id && id.trim() && id !== LOCAL_CONNECTION ? id.trim() : LOCAL_CONNECTION;
var backendProfile = (a) => (a.targetProfile || a.profile || "").trim() || "default";
var sameAgent = (a, b) => !!a && !!b && conn(a.connectionId) === conn(b.connectionId) && backendProfile(a) === backendProfile(b);
var sidebarKey = (a) => JSON.stringify([conn(a.connectionId) === LOCAL_CONNECTION ? null : conn(a.connectionId), backendProfile(a)]);
var machineName = (id, label) => conn(id) === LOCAL_CONNECTION ? "This device" : label?.trim() || conn(id);
function agentName(a) {
  const shown = a.profileMetadata?.display_name?.trim();
  if (shown) return shown;
  return backendProfile(a) === "default" ? "Hermes" : a.profile;
}
function groupAgents(roster, hiddenKeys) {
  const hiddenSet = new Set(hiddenKeys);
  const agents = roster?.agents ?? [];
  const hidden = agents.filter((a) => hiddenSet.has(sidebarKey(a)));
  const shown = agents.filter((a) => !hiddenSet.has(sidebarKey(a)));
  const sources = [...roster?.sources ?? []];
  for (const a of agents) {
    if (!sources.some((s2) => conn(s2.connectionId) === conn(a.connectionId))) {
      sources.push({ connectionId: a.connectionId, label: a.connectionLabel || a.connectionId, reachable: a.reachable !== false });
    }
  }
  const groups = sources.map((source) => ({ source, agents: shown.filter((a) => conn(a.connectionId) === conn(source.connectionId)) })).filter((g) => g.agents.length > 0 || !g.source.reachable);
  return { groups, hidden };
}
var findAgent = (roster, t) => t ? (roster?.agents ?? []).find((a) => sameAgent(a, t)) : void 0;
function describeAgent(roster, t) {
  const row = findAgent(roster, t);
  const source = (roster?.sources ?? []).find((s2) => conn(s2.connectionId) === conn(t.connectionId));
  return `${machineName(t.connectionId, source?.label || row?.connectionLabel)} \xB7 ${agentName(row ?? t)}`;
}
var HIDDEN_KEY = "hermes.desktop.hiddenSidebarAgents.v1";
function readHiddenKeys() {
  try {
    const stored = JSON.parse(globalThis.localStorage?.getItem(HIDDEN_KEY) || "[]");
    return Array.isArray(stored) ? stored.filter((k) => typeof k === "string") : [];
  } catch {
    return [];
  }
}

// src/desktop/host.ts
import { atom, host } from "@hermes/plugin-sdk";

// src/core/api.ts
function queryString(params) {
  let q = "";
  if (params instanceof URLSearchParams) q = params.toString();
  else if (params) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v != null && v !== "") sp.set(k, String(v));
    q = sp.toString();
  }
  return q ? `?${q}` : "";
}
var base = (source) => source === LOCAL ? "/local" : "";
var cursor = (v) => v != null ? String(v) : null;
function traceLogParams(source, traceId, windowNs, limit = 500) {
  const p = withBackend(new URLSearchParams({ trace_id: traceId, limit: String(limit) }), source);
  const [startNs, endNs] = windowNs || [0, 0];
  if (startNs > 0 && endNs > 0) {
    p.set("start_s", String(Math.max(0, Math.floor(startNs / 1e9) - 300)));
    p.set("end_s", String(Math.ceil(endNs / 1e9) + 300));
  } else {
    p.set("lookback_hours", "720");
  }
  return p;
}
function createClient(api2) {
  return {
    /** What is configured, and what the selected backend can serve. */
    status: (source) => api2("/status", withBackend(new URLSearchParams(), source)),
    /** The effective configuration report (credentials masked unless `reveal`). */
    settings: (reveal = false) => api2("/settings", { reveal: reveal ? "true" : "false" }),
    about: () => api2("/about"),
    // ── local store ────────────────────────────────────────────────────────
    /** Whether the in-process store is on, and how much it holds. */
    liveStatus: () => api2("/local/status"),
    /** The newest turns of the last `lookbackHours`, unfiltered (the Live view). */
    async liveRecent(lookbackHours, limit) {
      const r = await api2("/local/traces", { lookback_hours: lookbackHours, limit });
      return (r.traces || []).map(rowFromLive);
    },
    /** One page of the local store's traces for a search. */
    async liveTraces(filters, limit, before) {
      const r = await api2("/local/traces", liveParams(filters, limit, before));
      const rows = (r.traces || []).map(rowFromLive);
      return {
        rows,
        total: typeof r.total === "number" ? r.total : null,
        hasMore: !!r.has_more,
        nextBefore: r.next_before_ns != null ? String(r.next_before_ns) : rows.length === limit ? String(rows[rows.length - 1].startNs) : null,
        ignored: []
      };
    },
    /** The raw live rows of one session, oldest window first as the store answers them. */
    async liveSessionTurns(filters, session, limit = 200) {
      const r = await api2("/local/traces", liveParams({ ...filters, session }, limit));
      return r.traces || [];
    },
    /** One live trace: `{trace, spans}`. */
    liveTrace: (traceId) => api2(`/local/traces/${encodeURIComponent(traceId)}`),
    /** Every span running at this moment: `{live, open, now_ns}` (the theater's list of running turns). */
    localNow: () => api2("/local/now"),
    /** One trace as it runs: what finished after `since`, what is running, and the cursor for the next call. */
    theater: (traceId, since) => api2(`/local/theater/${encodeURIComponent(traceId)}`, { since }),
    /** Session aggregates from the local store: `{sessions, has_more}`. */
    liveSessions: (lookbackHours, limit) => api2("/local/sessions", { lookback_hours: lookbackHours, limit }),
    // ── backend adapters ──────────────────────────────────────────────────
    /** One page of a backend's traces for a search. */
    async searchTraces(filters, source, limit, before) {
      const r = await api2("/traces/search", backendParams(filters, source, limit, before));
      return {
        rows: (r.traces || []).map(rowFromBackend),
        total: null,
        hasMore: !!r.has_more,
        nextBefore: cursor(r.next_before_ns),
        ignored: r.ignored_filters || []
      };
    },
    /** One backend trace in OTLP batches, with `ui_url`, `truncated`, `span_count`. */
    backendTrace: (source, traceId) => api2(`/traces/${encodeURIComponent(traceId)}`, withBackend(new URLSearchParams(), source)),
    // ── logs ──────────────────────────────────────────────────────────────
    async logs(source, filters, limit, before) {
      const r = await api2(`${base(source)}/logs/search`, logParams(filters, source, limit, before));
      return { logs: dedupe(r.logs || []), hasMore: !!r.has_more, nextBefore: cursor(r.next_before_ns) };
    },
    /** The log lines recorded during one trace. */
    async traceLogs(source, traceId, windowNs) {
      const r = await api2(`${base(source)}/logs/search`, traceLogParams(source, traceId, windowNs));
      return r.logs || [];
    },
    async loggers(source, lookbackHours) {
      const r = await api2(`${base(source)}/loggers`, withBackend(new URLSearchParams({ lookback_hours: String(lookbackHours) }), source));
      return r.loggers || [];
    },
    // ── metrics ───────────────────────────────────────────────────────────
    async metricNames(source, lookbackHours) {
      const r = await api2(`${base(source)}/metrics/names`, withBackend(new URLSearchParams({ lookback_hours: String(lookbackHours) }), source));
      return r.names || [];
    },
    metricQuery(source, q) {
      const p = withBackend(new URLSearchParams({ name: q.name, agg: q.agg, lookback_hours: String(q.lookbackHours), bucket_s: String(q.bucketS) }), source);
      if (q.groupBy) p.set("group_by", q.groupBy);
      return api2(`${base(source)}/metrics/query`, p);
    }
  };
}

// src/desktop/host.ts
var PLUGIN_ID = "hermes_otel";
var ROUTE = "/otel";
var ctx = null;
var held = null;
function holdAgent(target) {
  held = target;
}
function listAgents() {
  return host.agents ? Promise.resolve(host.agents()) : Promise.resolve(null);
}
var persistedAtoms = [];
function bind(context) {
  ctx = context;
  for (const p of persistedAtoms) {
    p.store.set(read(p.key, p.fallback));
    const stop = p.store.listen((value2) => ctx?.storage?.set(p.key, value2));
    ctx.onDispose?.(stop);
  }
  ctx.onDispose?.(() => {
    ctx = null;
  });
}
function read(key, fallback) {
  try {
    const stored = ctx?.storage?.get(key, fallback);
    if (fallback && typeof fallback === "object" && !Array.isArray(fallback)) return { ...fallback, ...stored || {} };
    return stored ?? fallback;
  } catch {
    return fallback;
  }
}
function persisted(key, fallback) {
  const store = atom(fallback);
  persistedAtoms.push({ key, store, fallback });
  return store;
}
var IPC_PREFIX = /^Error invoking remote method '[^']+': Error: /;
function unwrap(e) {
  const raw = e instanceof Error ? e.message : String(e?.message ?? e ?? "");
  const err = new Error(raw.replace(IPC_PREFIX, ""));
  if (typeof e?.status === "number") {
    err.status = e.status;
    err.body = e.body;
  }
  return err;
}
function apiOf(agent, path, params) {
  const bridge = globalThis.hermesDesktop?.api;
  if (!bridge) return Promise.reject(new Error("This Hermes Desktop cannot read another agent's plugin. Follow the chat in focus instead."));
  return Promise.resolve(
    bridge({ path: `/api/plugins/${PLUGIN_ID}${path}${queryString(params)}`, profile: agent.profile, connectionId: agent.connectionId })
  ).catch((e) => {
    throw unwrap(e);
  });
}
function api(path, params) {
  if (!ctx) return Promise.reject(new Error("The OpenTelemetry plugin is not loaded"));
  if (held) return apiOf(held, path, params);
  return ctx.rest(`${path}${queryString(params)}`).catch((e) => {
    throw unwrap(e);
  });
}
var client = createClient(api);
function openExternal(url) {
  ctx?.os?.openExternal?.(url);
}
function copyText(text) {
  ctx?.os?.writeClipboard?.(text);
}
function notify(message, kind = "info") {
  host.notify?.({ kind, message });
}
var PANE_ID = "session";
function showPane() {
  host.revealPane?.(`${PLUGIN_ID}:${PANE_ID}`);
}
function openPage() {
  host.navigate(ROUTE);
}

// src/desktop/state.ts
import { atom as atom2, computed } from "@hermes/plugin-sdk";
var VIEWS = [
  { id: "live", label: "Live", codicon: "pulse" },
  { id: "theater", label: "Theater", codicon: "play-circle" },
  { id: "traces", label: "Traces", codicon: "list-tree" },
  { id: "sessions", label: "Sessions", codicon: "comment-discussion" },
  { id: "metrics", label: "Metrics", codicon: "graph-line" },
  { id: "logs", label: "Logs", codicon: "output" },
  { id: "setup", label: "Setup", codicon: "settings-gear" },
  { id: "about", label: "About", codicon: "info" }
];
var DEFAULT_PREFS = {
  pollSeconds: 3,
  showPings: false,
  hideFailedMcp: true,
  startView: "last",
  statusItem: true,
  agentPicker: false,
  agentLabel: "icon",
  chatPane: true,
  paneView: "summary",
  chatLinks: true,
  contextChart: "k",
  rowDensity: "regular"
};
var POLL_CHOICES = [2, 3, 5, 10, 30];
var $prefs = persisted("prefs", DEFAULT_PREFS);
function setPref(key, value2) {
  $prefs.set({ ...$prefs.get(), [key]: value2 });
}
var DEFAULT_LAYOUT = {
  listWidth: null,
  listHidden: false,
  waterfallHeight: null,
  waterfallHidden: false,
  waterfallWidth: null,
  turnFacts: false
};
var $layout = persisted("layout", DEFAULT_LAYOUT);
var $fullScreen = atom2(false);
function setLayout(patch) {
  $layout.set({ ...$layout.get(), ...patch });
}
var $valueView = persisted("valueView", "structured");
var $view = persisted("view", "live");
var $source = persisted("source", LOCAL);
var $paused = atom2(false);
var $openTrace = atom2(null);
var $openSession = atom2(null);
var $traceFilters = atom2(DEFAULT_FILTERS);
var $logFilters = atom2(DEFAULT_LOG_FILTERS);
var $explorer = atom2({ range: RANGES[1], instrument: "", groupBy: "", agg: "sum" });
var $range = persisted("range", DEFAULT_FILTERS.lookback);
function setRange(hours) {
  if ($range.get() !== hours) $range.set(hours);
}
$range.subscribe((hours) => {
  if ($traceFilters.get().lookback !== hours) $traceFilters.set({ ...$traceFilters.get(), lookback: hours });
  if ($logFilters.get().lookback !== hours) $logFilters.set({ ...$logFilters.get(), lookback: hours });
  if ($explorer.get().range.hours !== hours) $explorer.set({ ...$explorer.get(), range: rangeFor(hours) });
});
$traceFilters.listen((f) => setRange(f.lookback));
$logFilters.listen((f) => setRange(f.lookback));
$explorer.listen((e) => setRange(e.range.hours));
var $watch = atom2({ traceId: null, pinned: false, replay: false });
var beforeTheater = "live";
function showView(view) {
  if ($view.get() !== view) $openTrace.set(null);
  if (view === "theater" && $view.get() !== "theater") {
    beforeTheater = $view.get();
    $watch.set({ traceId: null, pinned: false, replay: false });
  }
  $view.set(view);
}
function goTo(view) {
  showView(view);
  openPage();
}
function watch(traceId, replay = false) {
  showView("theater");
  $watch.set({ traceId, pinned: true, replay });
}
function leaveTheater() {
  if (document.fullscreenElement) void document.exitFullscreen();
  showView(beforeTheater);
}
function openTrace(traceId, row = null, source = $source.get()) {
  $openTrace.set({ traceId, row, source });
}
function closeTrace() {
  $openTrace.set(null);
}
function revealTrace(traceId, source = $source.get()) {
  followChat();
  if ($view.get() !== "live" && $view.get() !== "traces") $view.set("traces");
  $openTrace.set({ traceId, row: null, source });
  openPage();
}
function revealSession(session) {
  followChat();
  $openTrace.set(null);
  $openSession.set(session);
  $view.set("sessions");
  openPage();
}
function showSessionTraces(session, lookback = 0) {
  $traceFilters.set({ ...DEFAULT_FILTERS, lookback: Math.max($traceFilters.get().lookback, lookback), session });
  showView("traces");
}
function showLogsFor(target, lookback = 24) {
  $logFilters.set({ ...DEFAULT_LOG_FILTERS, lookback, traceId: target.traceId || "", session: target.session || "" });
  showView("logs");
}
function revealLogs(session) {
  followChat();
  showLogsFor({ session });
  openPage();
}
var $agent = persisted("agent", null);
var $pageOpen = atom2(false);
var $heldAgent = computed(
  [$agent, $pageOpen, $prefs],
  (agent, open, prefs) => open && prefs.agentPicker ? agent : null
);
$heldAgent.subscribe(holdAgent);
function followChat() {
  if ($agent.get()) $agent.set(null);
}
function hidesMcp(prefs, rootName, error) {
  return !prefs.showPings && isMcpTraffic(rootName, error && !(prefs.hideFailedMcp ?? true));
}

// src/desktop/data.ts
var absent = atom3(null);
function useScope() {
  const connection = useValue(host2.state?.connectionId ?? absent);
  const profile = useValue(host2.state?.profile ?? absent);
  const held2 = useValue($heldAgent);
  if (held2) return [PLUGIN_ID, held2.connectionId || "local", held2.profile || "default", "held"];
  return [PLUGIN_ID, connection ?? "local", profile ?? "default"];
}
function useFocusedAgent() {
  const connection = useValue(host2.state?.connectionId ?? absent);
  const profile = useValue(host2.state?.profile ?? absent);
  return { connectionId: connection ?? "local", profile: profile ?? "default" };
}
function useAgents() {
  return useQuery({ queryKey: [PLUGIN_ID, "agents"], queryFn: listAgents, staleTime: 3e4, retry: 1 });
}
function refreshAll() {
  void queryClient.invalidateQueries({ queryKey: [PLUGIN_ID] });
}
var COUNT_LIMIT = 200;
function agentKey(a) {
  return `${sidebarKey(a)}:${a.profile}`;
}
var COUNT_WAIT_MS = 8e3;
function useAgentCount(agent, hours, enabled) {
  return useQuery({
    queryKey: [PLUGIN_ID, "agent-count", agentKey(agent), hours],
    queryFn: async () => {
      let timer;
      const late = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("no answer")), COUNT_WAIT_MS);
      });
      try {
        const r = await Promise.race([apiOf(agent, "/local/traces", { lookback_hours: hours, limit: COUNT_LIMIT }), late]);
        const all = (r?.traces || []).map(rowFromLive);
        const rows = all.filter((t) => !hidesMcp({ ...$prefs.get(), showPings: false }, t.rootName, t.error));
        return { turns: rows.length, failed: rows.filter((t) => t.error).length, running: rows.some((t) => t.partial), capped: all.length >= COUNT_LIMIT };
      } finally {
        clearTimeout(timer);
      }
    },
    enabled,
    // An agent without the plugin answers with an error that the app writes to its log: ask again at most once a minute.
    staleTime: 6e4,
    retry: 0
  });
}
function usePollMs() {
  const paused = useValue($paused);
  const prefs = useValue($prefs);
  return paused ? false : Math.max(1, prefs.pollSeconds) * 1e3;
}
var RECENT_HOURS = 1;
var RECENT_TURNS = 50;
function useRecentTurns(enabled, hours = RECENT_HOURS) {
  const scope = useScope();
  return useQuery({
    queryKey: [...scope, "live-recent", hours, RECENT_TURNS],
    queryFn: () => client.liveRecent(hours, RECENT_TURNS),
    enabled,
    refetchInterval: usePollMs(),
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous
  });
}
function fault(error) {
  return error ? describeError(error) : null;
}
function useLiveStatus() {
  const scope = useScope();
  return useQuery({ queryKey: [...scope, "live-status"], queryFn: () => client.liveStatus(), refetchInterval: usePollMs(), staleTime: 0, retry: 1 });
}
function useSourceInfo() {
  const scope = useScope();
  const chosen = normalizeSource(useValue($source));
  const asked = useQuery({ queryKey: [...scope, "status", chosen], queryFn: () => client.status(chosen), staleTime: 3e4, retry: 1 });
  const refused2 = chosen !== LOCAL && asked.isError;
  const local = useQuery({
    queryKey: [...scope, "status", LOCAL],
    queryFn: () => client.status(LOCAL),
    staleTime: 3e4,
    retry: 1,
    enabled: refused2
  });
  const q = refused2 ? local : asked;
  const status2 = q.data ?? null;
  const backends = status2?.available || [];
  const known = chosen === LOCAL || !status2 && !refused2 || backends.some((b) => b.name === chosen);
  let source = known ? chosen : LOCAL;
  if (source === LOCAL && status2 && !localReadable(status2)) {
    const first2 = backends.find((b) => backendUsable(b, "traces"));
    if (first2) source = first2.name;
  }
  const isLocal = source === LOCAL;
  const backend = isLocal ? null : backends.find((b) => b.name === source) || null;
  return {
    source,
    setSource: (s2) => $source.set(s2),
    isLocal,
    status: status2,
    backends,
    backend,
    filters: isLocal ? LOCAL_FILTERS : backend?.filters || status2?.filters || null,
    error: fault(q.error),
    serves: (need) => isLocal || !!backend && backendUsable(backend, need)
  };
}
function useTraceDetail(source, traceId, row, fastMs) {
  const scope = useScope();
  const pollMs = usePollMs();
  const isLocal = source === LOCAL;
  const unfinished = (data) => isLocal && !!data && (!!data.trace?.partial || !findRoot(data.spans || []));
  const q = useQuery({
    queryKey: [...scope, "trace", source, traceId],
    queryFn: () => isLocal ? client.liveTrace(traceId) : client.backendTrace(source, traceId),
    enabled: !!traceId,
    staleTime: 0,
    retry: 1,
    // A view that draws the turn as it runs asks more often than the lists do.
    refetchInterval: (query) => unfinished(query.state.data) && pollMs ? Math.min(pollMs, fastMs ?? pollMs) : false
  });
  let detail = null;
  if (traceId) {
    if (isLocal) {
      const trace = q.data?.trace || row?.raw || null;
      if (trace) detail = detailFromLive({ ...trace, traceId: String(trace.traceId ?? traceId) }, q.data ? q.data.spans || [] : null);
    } else {
      detail = detailFromBackend(row || rowForTraceId(traceId), q.data ?? null);
    }
  }
  return { detail, loading: q.isLoading, error: fault(q.error), running: unfinished(q.data), refetch: q.refetch };
}

// src/desktop/commands.ts
var OPEN = "open";
var COMMANDS = [
  { id: OPEN, label: "OpenTelemetry: Open", keywords: ["otel", "telemetry", "traces", "observability"], run: openPage, action: `${PLUGIN_ID}:${OPEN}` },
  ...VIEWS.map((v) => ({ id: `view-${v.id}`, label: `OpenTelemetry: Show ${v.label}`, keywords: ["otel", v.id], run: () => goTo(v.id) })),
  {
    id: "this-chat",
    label: "OpenTelemetry: Show this chat's session",
    keywords: ["otel", "session", "chat", "turns"],
    run: () => {
      const session = host3.state?.focusedStoredSessionId?.get?.();
      if (session) revealSession(String(session));
      else goTo("sessions");
    }
  },
  { id: "pane", label: "OpenTelemetry: Show the Telemetry pane beside the chat", keywords: ["otel", "pane", "sidebar", "chat"], run: showPane },
  { id: "pause", label: "OpenTelemetry: Pause or resume live updates", keywords: ["otel", "follow", "pause"], run: () => $paused.set(!$paused.get()) },
  { id: "refresh", label: "OpenTelemetry: Refresh", keywords: ["otel", "reload"], run: refreshAll },
  { id: "settings", label: "OpenTelemetry: Plugin settings", keywords: ["otel", "preferences"], run: () => host3.navigate(pluginSettingsHref(PLUGIN_ID)) }
];
function commands() {
  return [
    { id: `key-${OPEN}`, area: KEYBINDS_AREA, data: { id: OPEN, label: "Open OpenTelemetry", category: "navigation", defaults: ["mod+alt+o"], run: openPage } },
    ...COMMANDS.map((c) => ({ id: `cmd-${c.id}`, area: PALETTE_AREA, data: { id: c.id, label: c.label, keywords: c.keywords, run: c.run, action: c.action } }))
  ];
}

// src/desktop/page.tsx
import * as React51 from "react";

// src/desktop/surfaces/pane-presence.ts
var register = null;
var dispose = null;
var pages = 0;
var wanted = true;
function sync() {
  const show = wanted && pages === 0 && !!register;
  if (show && !dispose) dispose = register() || null;
  if (!show && dispose) {
    dispose();
    dispose = null;
  }
}
function setPaneWanted(on) {
  wanted = on;
  sync();
}
function managePane(reg) {
  register = reg;
  sync();
}
function pageShown() {
  pages += 1;
  sync();
  return () => {
    pages = Math.max(0, pages - 1);
    sync();
  };
}
function resetPane() {
  dispose?.();
  register = null;
  dispose = null;
  pages = 0;
  wanted = true;
}

// src/desktop/page.tsx
import { Codicon as Codicon9, cn as cn23, pluginSettingsHref as pluginSettingsHref2, useValue as useValue20 } from "@hermes/plugin-sdk";
import { host as host5 } from "@hermes/plugin-sdk";

// src/desktop/agent-picker.tsx
import * as React from "react";
import * as sdk from "@hermes/plugin-sdk";
import { Codicon, Popover, PopoverContent, PopoverTrigger, cn, useValue as useValue2 } from "@hermes/plugin-sdk";
function Avatar({ agent, size }) {
  const Orb = sdk.AgentOrb;
  if (!Orb) return /* @__PURE__ */ React.createElement("span", { className: "ho-agent-dot", "aria-hidden": "true" });
  return /* @__PURE__ */ React.createElement(
    Orb,
    {
      profile: agent.targetProfile || agent.profile,
      connectionId: agent.connectionId === "local" ? null : agent.connectionId,
      size,
      className: "ho-agent-orb"
    }
  );
}
function Count({ agent, hours, enabled }) {
  const q = useAgentCount(agent, hours, enabled);
  const count2 = q.data;
  if (q.isError) {
    return /* @__PURE__ */ React.createElement("span", { className: "ho-agent-count", title: "hermes-otel did not answer on this agent" }, "\u2013");
  }
  if (!count2) return /* @__PURE__ */ React.createElement("span", { className: "ho-agent-count" });
  const turns = `${fmtInt(count2.turns)}${count2.capped ? "+" : ""}`;
  return /* @__PURE__ */ React.createElement("span", { className: "ho-agent-count" }, count2.running ? /* @__PURE__ */ React.createElement("span", { className: "ho-state-dot ho-state-running", "aria-label": "a turn is running" }) : null, count2.turns ? `${turns} turn${count2.turns === 1 ? "" : "s"}` : "no turns", count2.failed ? /* @__PURE__ */ React.createElement("span", { className: "ho-agent-count-failed" }, " \xB7 ", fmtInt(count2.failed), " failed") : null);
}
function AgentRow({
  agent,
  current,
  note,
  counts,
  onPick
}) {
  const off = agent.reachable === false;
  return /* @__PURE__ */ React.createElement("button", { type: "button", role: "option", "aria-selected": current, disabled: off, className: "ho-agent-row", onClick: onPick }, /* @__PURE__ */ React.createElement(Avatar, { agent, size: 18 }), /* @__PURE__ */ React.createElement("span", { className: "ho-agent-name" }, agentName(agent)), /* @__PURE__ */ React.createElement("span", { className: "ho-agent-sub" }, off ? "not served" : note || agent.profileMetadata?.title || ""), off ? null : /* @__PURE__ */ React.createElement(Count, { agent, ...counts }), current ? /* @__PURE__ */ React.createElement(Codicon, { name: "check" }) : null);
}
function AgentPicker() {
  const roster = useAgents().data;
  const focused = useFocusedAgent();
  const { agentPicker: enabled, agentLabel = "icon" } = useValue2($prefs);
  const chosen = useValue2($agent);
  const held2 = enabled ? chosen : null;
  const [open, setOpen] = React.useState(false);
  const [showHidden, setShowHidden] = React.useState(false);
  const hiddenKeys = React.useMemo(() => readHiddenKeys(), [open]);
  const { groups, hidden } = groupAgents(roster, hiddenKeys);
  const hours = useValue2($range);
  const counts = { hours, enabled: enabled && open };
  const showing = held2 ?? focused;
  const shown = findAgent(roster, showing) ?? showing;
  const heldHidden = !!held2 && hiddenKeys.includes(sidebarKey(held2));
  const elsewhere = !!held2 && !sameAgent(held2, focused);
  const gone = !!held2 && roster != null && !findAgent(roster, held2);
  const mode = !held2 ? "follows chat" : gone ? "pinned \xB7 not listed" : heldHidden ? "pinned \xB7 hidden" : "pinned";
  const hint = !held2 ? "This page shows the agent of the chat in focus" : `Pinned: this page stays on ${describeAgent(roster, held2)}${elsewhere ? `. The chat in focus belongs to ${describeAgent(roster, focused)}` : ""}`;
  if (!enabled) {
    return /* @__PURE__ */ React.createElement(
      "span",
      {
        className: "ho-agent-chip ho-agent-chip-static",
        title: "The agent of the chat in focus. Settings \u2192 Plugins \u2192 OpenTelemetry can turn this into an agent menu."
      },
      /* @__PURE__ */ React.createElement(Avatar, { agent: shown, size: 16 }),
      /* @__PURE__ */ React.createElement("span", { className: "ho-agent-chip-name" }, describeAgent(roster, showing))
    );
  }
  const pick = (target) => {
    $agent.set(target ? { connectionId: target.connectionId, profile: target.profile, targetProfile: target.targetProfile } : null);
    setOpen(false);
  };
  return /* @__PURE__ */ React.createElement("span", { className: "ho-agent" }, /* @__PURE__ */ React.createElement(Popover, { open, onOpenChange: setOpen }, /* @__PURE__ */ React.createElement(PopoverTrigger, { asChild: true }, /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      className: cn("ho-agent-chip", held2 && "ho-agent-chip-held"),
      title: hint,
      "aria-label": `Showing ${describeAgent(roster, showing)}, ${held2 ? "pinned" : "following the chat in focus"}. Choose an agent`
    },
    /* @__PURE__ */ React.createElement(Avatar, { agent: shown, size: 16 }),
    /* @__PURE__ */ React.createElement("span", { className: "ho-agent-chip-name" }, describeAgent(roster, showing)),
    agentLabel === "words" ? /* @__PURE__ */ React.createElement("span", { className: "ho-agent-chip-mode" }, mode) : null,
    agentLabel === "icon" && held2 ? /* @__PURE__ */ React.createElement(Codicon, { name: "pinned", className: "ho-agent-chip-mode" }) : null,
    /* @__PURE__ */ React.createElement(Codicon, { name: "chevron-down" })
  )), /* @__PURE__ */ React.createElement(PopoverContent, { align: "start", variant: "menu", className: "ho-agent-menu" }, /* @__PURE__ */ React.createElement("div", { role: "listbox", "aria-label": "Agent whose telemetry this page shows" }, /* @__PURE__ */ React.createElement("div", { className: "ho-agent-menu-note" }, "Turns in the last ", lookbackLabel(hours)), /* @__PURE__ */ React.createElement("button", { type: "button", role: "option", "aria-selected": !held2, className: "ho-agent-row", onClick: () => pick(null) }, /* @__PURE__ */ React.createElement(Codicon, { name: "comment-discussion", className: "ho-agent-follow-icon" }), /* @__PURE__ */ React.createElement("span", { className: "ho-agent-name" }, "Follow the chat in focus"), /* @__PURE__ */ React.createElement("span", { className: "ho-agent-sub" }, describeAgent(roster, focused)), !held2 ? /* @__PURE__ */ React.createElement(Codicon, { name: "check" }) : null), groups.map(({ source, agents }) => /* @__PURE__ */ React.createElement("div", { key: source.connectionId, className: "ho-agent-group", role: "group", "aria-label": machineName(source.connectionId, source.label) }, /* @__PURE__ */ React.createElement("div", { className: "ho-agent-group-head" }, /* @__PURE__ */ React.createElement("span", { className: cn("ho-state-dot", source.reachable ? "ho-state-ok" : "ho-state-idle"), "aria-hidden": "true" }), /* @__PURE__ */ React.createElement("span", { className: "ho-agent-group-name" }, machineName(source.connectionId, source.label)), /* @__PURE__ */ React.createElement("span", { className: "ho-agent-sub" }, source.needsSignIn ? "sign in needed" : source.reachable ? `${agents.length} agent${agents.length === 1 ? "" : "s"}` : "unreachable")), agents.map((a) => /* @__PURE__ */ React.createElement(AgentRow, { key: sidebarKey(a) + a.profile, agent: a, current: sameAgent(held2, a), counts, onPick: () => pick(a) })))), hidden.length ? /* @__PURE__ */ React.createElement("div", { className: "ho-agent-group", role: "group", "aria-label": "Hidden agents" }, /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      className: "ho-agent-group-head ho-agent-hidden-toggle",
      "aria-expanded": showHidden,
      onClick: () => setShowHidden(!showHidden)
    },
    /* @__PURE__ */ React.createElement(Codicon, { name: "eye-closed" }),
    /* @__PURE__ */ React.createElement("span", { className: "ho-agent-group-name" }, "Hidden agents"),
    /* @__PURE__ */ React.createElement("span", { className: "ho-agent-sub" }, hidden.length),
    /* @__PURE__ */ React.createElement(Codicon, { name: showHidden ? "chevron-up" : "chevron-right" })
  ), showHidden || hidden.some((a) => sameAgent(held2, a)) ? hidden.map((a) => /* @__PURE__ */ React.createElement(
    AgentRow,
    {
      key: sidebarKey(a) + a.profile,
      agent: a,
      current: sameAgent(held2, a),
      note: machineName(a.connectionId, a.connectionLabel),
      counts,
      onPick: () => pick(a)
    }
  )) : null) : null, roster == null ? /* @__PURE__ */ React.createElement("p", { className: "ho-agent-empty ho-muted" }, "This Hermes Desktop does not list its agents to plugins.") : null))), held2 ? /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      className: "ho-agent-release",
      title: `Unpin: follow the chat in focus (${describeAgent(roster, focused)})`,
      "aria-label": "Unpin",
      onClick: () => $agent.set(null)
    },
    /* @__PURE__ */ React.createElement(Codicon, { name: "close" })
  ) : null);
}

// src/desktop/range-picker.tsx
import * as React2 from "react";
import { Button, Codicon as Codicon2, Input, Popover as Popover2, PopoverContent as PopoverContent2, PopoverTrigger as PopoverTrigger2, SegmentedControl, cn as cn2, useValue as useValue3 } from "@hermes/plugin-sdk";
var UNITS = [
  { id: "m", label: "minutes", hours: 1 / 60 },
  { id: "h", label: "hours", hours: 1 },
  { id: "d", label: "days", hours: 24 }
];
function split(hours) {
  if (hours < 1) return { amount: String(Math.round(hours * 60)), unit: "m" };
  if (hours >= 24 && hours % 24 === 0) return { amount: String(hours / 24), unit: "d" };
  return { amount: String(hours), unit: "h" };
}
function windowStart(hours, now = Date.now()) {
  const start = new Date(now - hours * 36e5);
  const time = start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(start).setHours(0, 0, 0, 0)) / 864e5);
  if (days === 0) return `today ${time}`;
  if (days === 1) return `yesterday ${time}`;
  return `${start.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}
function stepRange(hours, direction) {
  if (direction > 0) return RANGE_STEPS.find((h) => h > hours) ?? null;
  return [...RANGE_STEPS].reverse().find((h) => h < hours) ?? null;
}
function RangePicker() {
  const hours = useValue3($range);
  const [open, setOpen] = React2.useState(false);
  const [draft, setDraft] = React2.useState(() => split(hours));
  React2.useEffect(() => {
    if (open) setDraft(split(hours));
  }, [open, hours]);
  const choose = (h) => {
    setRange(h);
    setOpen(false);
  };
  const amount = Number(draft.amount);
  const custom = amount > 0 ? amount * UNITS.find((u) => u.id === draft.unit).hours : NaN;
  const valid = Number.isFinite(custom) && custom >= MIN_RANGE_HOURS && custom <= MAX_RANGE_HOURS;
  const wider = stepRange(hours, 1);
  const narrower = stepRange(hours, -1);
  return /* @__PURE__ */ React2.createElement("span", { className: "ho-range" }, /* @__PURE__ */ React2.createElement(
    "button",
    {
      type: "button",
      className: "ho-range-step",
      disabled: narrower == null,
      title: "Narrower range",
      "aria-label": "Narrower range",
      onClick: () => narrower != null && setRange(narrower)
    },
    /* @__PURE__ */ React2.createElement(Codicon2, { name: "zoom-in" })
  ), /* @__PURE__ */ React2.createElement(Popover2, { open, onOpenChange: setOpen }, /* @__PURE__ */ React2.createElement(PopoverTrigger2, { asChild: true }, /* @__PURE__ */ React2.createElement(
    "button",
    {
      type: "button",
      className: "ho-range-button",
      "aria-label": `Time range: last ${lookbackLabel(hours)}. Change it`,
      title: `Since ${windowStart(hours)}`
    },
    /* @__PURE__ */ React2.createElement(Codicon2, { name: "history" }),
    /* @__PURE__ */ React2.createElement("span", null, "Last ", lookbackLabel(hours)),
    /* @__PURE__ */ React2.createElement(Codicon2, { name: "chevron-down" })
  )), /* @__PURE__ */ React2.createElement(PopoverContent2, { align: "end", variant: "menu", className: "ho-range-menu" }, RANGE_GROUPS.map((group) => /* @__PURE__ */ React2.createElement("div", { key: group.label, className: "ho-range-group", role: "group", "aria-label": group.label }, /* @__PURE__ */ React2.createElement("span", { className: "ho-range-group-name" }, group.label), group.hours.map((h) => /* @__PURE__ */ React2.createElement(
    "button",
    {
      key: h,
      type: "button",
      className: cn2("ho-range-chip", h === hours && "ho-range-chip-on"),
      "aria-pressed": h === hours,
      onClick: () => choose(h)
    },
    lookbackLabel(h)
  )))), /* @__PURE__ */ React2.createElement(
    "form",
    {
      className: "ho-range-custom",
      onSubmit: (e) => {
        e.preventDefault();
        if (valid) choose(custom);
      }
    },
    /* @__PURE__ */ React2.createElement("span", { className: "ho-range-group-name" }, "Last"),
    /* @__PURE__ */ React2.createElement(
      Input,
      {
        size: "xs",
        type: "number",
        min: 1,
        step: "any",
        inputMode: "decimal",
        value: draft.amount,
        "aria-label": "Amount",
        containerClassName: "ho-range-amount",
        className: "ho-range-amount",
        onChange: (e) => setDraft({ ...draft, amount: e.target.value })
      }
    ),
    /* @__PURE__ */ React2.createElement(
      SegmentedControl,
      {
        options: UNITS.map((u) => ({ id: u.id, label: u.label })),
        value: draft.unit,
        onChange: (unit) => setDraft({ ...draft, unit }),
        sizing: "content",
        "aria-label": "Unit"
      }
    ),
    /* @__PURE__ */ React2.createElement(Button, { type: "submit", variant: "default", size: "xs", disabled: !valid }, "Apply")
  ), /* @__PURE__ */ React2.createElement("div", { className: "ho-range-foot" }, valid || !draft.amount ? `Showing since ${windowStart(hours)}` : `Between 1 minute and ${MAX_RANGE_HOURS / 24} days`))), /* @__PURE__ */ React2.createElement(
    "button",
    {
      type: "button",
      className: "ho-range-step",
      disabled: wider == null,
      title: "Wider range",
      "aria-label": "Wider range",
      onClick: () => wider != null && setRange(wider)
    },
    /* @__PURE__ */ React2.createElement(Codicon2, { name: "zoom-out" })
  ));
}

// src/desktop/ui.tsx
import * as React3 from "react";
import {
  Button as Button2,
  Codicon as Codicon3,
  CopyButton,
  EmptyState,
  Loader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tip,
  atom as atom4,
  cn as cn3,
  host as host4,
  useValue as useValue4
} from "@hermes/plugin-sdk";
function Toolbar({ children, className }) {
  return /* @__PURE__ */ React3.createElement("div", { className: cn3("ho-toolbar", className) }, children);
}
function Spacer() {
  return /* @__PURE__ */ React3.createElement("span", { className: "ho-spacer" });
}
function Section({
  title,
  hint,
  actions,
  children,
  className
}) {
  return /* @__PURE__ */ React3.createElement("section", { className: cn3("ho-section", className) }, title || actions ? /* @__PURE__ */ React3.createElement("header", { className: "ho-section-head" }, title ? /* @__PURE__ */ React3.createElement("h2", { className: "ho-section-title" }, title) : null, hint ? /* @__PURE__ */ React3.createElement("span", { className: "ho-section-hint" }, hint) : null, actions ? /* @__PURE__ */ React3.createElement("span", { className: "ho-section-actions" }, actions) : null) : null, children);
}
var wide = atom4(false);
function useNarrow() {
  return !!useValue4(host4.state?.viewport?.narrow ?? wide);
}
function useAtLeast(ref, min) {
  const [wide2, setWide] = React3.useState(false);
  React3.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setWide(el.getBoundingClientRect().width >= min);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [ref, min]);
  return wide2;
}
function Resizer({
  axis,
  label,
  target,
  onSize,
  onReset
}) {
  const [dragging, setDragging] = React3.useState(false);
  const size = () => {
    const r = target.current?.getBoundingClientRect();
    return r ? axis === "x" ? r.width : r.height : 0;
  };
  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = axis === "x" ? e.clientX : e.clientY;
    const from = size();
    const move = (ev) => onSize(Math.round(from + (axis === "x" ? ev.clientX : ev.clientY) - start));
    const stop = () => {
      setDragging(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    setDragging(true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };
  const onKeyDown = (e) => {
    const [less, more] = axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    if (e.key === less || e.key === more) onSize(Math.round(size() + (e.key === more ? 24 : -24)));
    else if (e.key === "Enter") onReset();
    else return;
    e.preventDefault();
  };
  return /* @__PURE__ */ React3.createElement(
    "div",
    {
      className: cn3("ho-resizer", `ho-resizer-${axis}`, dragging && "ho-resizer-on"),
      role: "separator",
      "aria-orientation": axis === "x" ? "vertical" : "horizontal",
      "aria-label": label,
      title: `${label}: drag, or double-click to reset`,
      tabIndex: 0,
      onPointerDown,
      onDoubleClick: onReset,
      onKeyDown
    }
  );
}
function Split({ list: list2, detail, open }) {
  const narrow = useNarrow();
  const { listWidth, listHidden } = useValue4($layout);
  const full = useValue4($fullScreen);
  const listRef = React3.useRef(null);
  const beside = open && !narrow;
  const showList = !open || !narrow && !listHidden && !full;
  return /* @__PURE__ */ React3.createElement("div", { className: cn3("ho-split", open && "ho-split-open", narrow && "ho-split-narrow") }, showList ? /* @__PURE__ */ React3.createElement("div", { className: "ho-split-list", ref: listRef, style: beside && listWidth ? { "--ho-list-w": `${listWidth}px` } : void 0 }, list2) : null, beside && showList ? /* @__PURE__ */ React3.createElement(
    Resizer,
    {
      axis: "x",
      label: "Resize the list",
      target: listRef,
      onSize: (px) => setLayout({ listWidth: Math.max(220, px) }),
      onReset: () => setLayout({ listWidth: null })
    }
  ) : null, open ? /* @__PURE__ */ React3.createElement("div", { className: "ho-split-detail" }, detail) : null);
}
function Busy({ label }) {
  return /* @__PURE__ */ React3.createElement("div", { className: "ho-center" }, /* @__PURE__ */ React3.createElement(Loader, { type: "lemniscate-bloom", label: label || "Loading" }));
}
function Blank({ title, children, action }) {
  return /* @__PURE__ */ React3.createElement("div", { className: "ho-center" }, /* @__PURE__ */ React3.createElement(EmptyState, { title, description: children, action }));
}
function Fault({ error, onRetry, compact }) {
  return /* @__PURE__ */ React3.createElement("div", { role: "alert", className: cn3("ho-fault", compact && "ho-fault-compact") }, /* @__PURE__ */ React3.createElement(Codicon3, { name: "error", className: "ho-fault-icon" }), /* @__PURE__ */ React3.createElement("div", { className: "ho-fault-body" }, /* @__PURE__ */ React3.createElement("div", { className: "ho-fault-text" }, error.text, error.status ? /* @__PURE__ */ React3.createElement("span", { className: "ho-fault-status" }, error.status) : null), error.detail && error.detail !== error.text ? /* @__PURE__ */ React3.createElement("div", { className: "ho-fault-detail" }, error.detail) : null, error.hint ? /* @__PURE__ */ React3.createElement("div", { className: "ho-fault-hint" }, error.hint) : null), onRetry ? /* @__PURE__ */ React3.createElement(Button2, { variant: "outline", size: "xs", onClick: onRetry }, "Retry") : null);
}
function Stat({ label, value: value2, sub, tone }) {
  return /* @__PURE__ */ React3.createElement("div", { className: "ho-stat" }, /* @__PURE__ */ React3.createElement("div", { className: "ho-stat-label" }, label), /* @__PURE__ */ React3.createElement("div", { className: cn3("ho-stat-value", tone && `ho-tone-${tone}`) }, value2 ?? "\u2014"), sub ? /* @__PURE__ */ React3.createElement("div", { className: "ho-stat-sub" }, sub) : null);
}
function KindDot({ kind }) {
  return /* @__PURE__ */ React3.createElement("span", { className: "ho-kind-dot", style: { background: KIND_COLOR[kind] }, "aria-hidden": "true" });
}
function KindTag({ kind }) {
  return /* @__PURE__ */ React3.createElement("span", { className: "ho-kind-tag" }, /* @__PURE__ */ React3.createElement(KindDot, { kind }), kind.replace("_", " "));
}
function StateDot({ state, label }) {
  return /* @__PURE__ */ React3.createElement("span", { className: cn3("ho-state-dot", `ho-state-${state}`), role: label ? "img" : void 0, "aria-label": label });
}
function Id({ value: value2, chars = 12, label }) {
  return /* @__PURE__ */ React3.createElement("span", { className: "ho-id" }, /* @__PURE__ */ React3.createElement("span", { className: "ho-mono", title: value2 }, value2.length > chars ? value2.slice(0, chars) : value2), /* @__PURE__ */ React3.createElement(CopyButton, { text: value2, appearance: "inline", showLabel: false, label: label || "Copy", className: "ho-id-copy" }));
}
function IconButton({
  codicon,
  label,
  onClick,
  active,
  disabled
}) {
  return /* @__PURE__ */ React3.createElement(Tip, { label }, /* @__PURE__ */ React3.createElement(
    Button2,
    {
      variant: "ghost",
      size: "icon-xs",
      "aria-label": label,
      "aria-pressed": active,
      disabled,
      onClick,
      className: active ? "ho-active" : void 0
    },
    /* @__PURE__ */ React3.createElement(Codicon3, { name: codicon })
  ));
}
function Pick({
  value: value2,
  onChange,
  options,
  label,
  width
}) {
  return /* @__PURE__ */ React3.createElement(Select, { value: value2, onValueChange: onChange }, /* @__PURE__ */ React3.createElement(SelectTrigger, { size: "xs", "aria-label": label, style: width ? { width } : void 0 }, /* @__PURE__ */ React3.createElement(SelectValue, { placeholder: label })), /* @__PURE__ */ React3.createElement(SelectContent, null, options.map((o) => /* @__PURE__ */ React3.createElement(SelectItem, { key: o.value, value: o.value, disabled: o.disabled }, o.label))));
}
function Bars({ values, label }) {
  const max = Math.max(1, ...values);
  return /* @__PURE__ */ React3.createElement("div", { className: "ho-bars", role: "img", "aria-label": label }, values.map((v, i) => /* @__PURE__ */ React3.createElement("span", { key: i, className: cn3("ho-bar", v > 0 && "ho-bar-on"), style: { height: `${v > 0 ? Math.max(8, v / max * 100) : 4}%` } })));
}
function Facts({ items }) {
  const shown = items.filter((i) => i.value != null && i.value !== "" && i.value !== false);
  if (!shown.length) return null;
  return /* @__PURE__ */ React3.createElement("dl", { className: "ho-facts" }, shown.map((i) => /* @__PURE__ */ React3.createElement("div", { key: i.label, className: i.wide ? "ho-fact ho-fact-wide" : "ho-fact" }, /* @__PURE__ */ React3.createElement("dt", null, i.label), /* @__PURE__ */ React3.createElement("dd", null, i.value))));
}
function SourcePicker({ need }) {
  const { source, setSource, status: status2 } = useSourceInfo();
  const { local, usable, unusable } = readableSources(status2, need);
  const options = [
    ...local || source === LOCAL ? [{ value: LOCAL, label: local ? "Local store" : "Local store (not readable)", disabled: !local }] : [],
    ...usable.map((b) => ({ value: b.name, label: sourceLabel(b), disabled: false })),
    ...unusable.map((b) => ({ value: b.name, label: `${b.name} (${unusableReason(b, need)})`, disabled: true }))
  ];
  return /* @__PURE__ */ React3.createElement(Pick, { value: source, onChange: setSource, options, label: "Data source", width: 168 });
}

// src/desktop/theater/index.tsx
import * as React9 from "react";
import { Codicon as Codicon4, cn as cn6, useValue as useValue5 } from "@hermes/plugin-sdk";

// src/core/activity.ts
var s = (v) => typeof v === "string" && v.trim() ? v : null;
var list = (v) => Array.isArray(v) ? v : [];
var count = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
var firstLine = (t) => t.trim().split("\n")[0].trim();
var ANSI = /\u001b\[[0-9;?]*[A-Za-z]|\u001b\][^\u0007]*\u0007/g;
var stripAnsi = (t) => t.replace(ANSI, "");
function shortPath(path) {
  const parts2 = path.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean);
  return parts2.length <= 2 ? path : parts2.slice(-2).join("/");
}
function hostOf(url) {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}
function shortenPaths(text) {
  return text.replace(/(^|[\s"'=(:])((?:~|[A-Za-z]:)?(?:[\\/][\w.@+-]+){4,})/g, (_m, before, path) => `${before}\u2026/${shortPath(path)}`);
}
function shortCommand(command) {
  const bare = command.trim().replace(/^cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*/, "");
  return shortenPaths(firstLine(bare || command)) + (bare.trim().includes("\n") ? " \u2026" : "");
}
function diffScreen(text, path) {
  const view = textView(text);
  let lines;
  if (view.t === "diff") lines = view.lines.filter((l) => l.sign !== "h");
  else {
    lines = text.split("\n").map((l) => ({ sign: l.startsWith("@@") ? "@" : l.startsWith("+") ? "+" : l.startsWith("-") ? "-" : " ", text: l }));
    lines = lines.filter((l) => !/^\*\*\* |^(---|\+\+\+) /.test(l.text));
  }
  while (lines.length && !lines[lines.length - 1].text.trim()) lines.pop();
  const added = lines.filter((l) => l.sign === "+").length;
  const removed = lines.filter((l) => l.sign === "-").length;
  return added || removed ? { t: "diff", path, lines, added, removed } : null;
}
function editScreen(path, before, after) {
  if (before != null && after != null) {
    const a = before.split("\n");
    const b = after.split("\n");
    let head = 0;
    while (head < Math.min(a.length, b.length) && a[head] === b[head]) head++;
    let tail = 0;
    while (tail < Math.min(a.length, b.length) - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
    const as = (sign, lines2) => lines2.map((l) => ({ sign, text: sign + l }));
    const minus = as("-", a.slice(head, a.length - tail));
    const plus = as("+", b.slice(head, b.length - tail));
    if (!minus.length && !plus.length) return null;
    return {
      t: "diff",
      path,
      lines: [...as(" ", a.slice(0, head)), ...minus, ...plus, ...as(" ", a.slice(a.length - tail))],
      added: plus.length,
      removed: minus.length
    };
  }
  const side = (sign, text) => text == null ? [] : text.split("\n").map((l) => ({ sign, text: sign + l }));
  const lines = [...side("-", before), ...side("+", after)];
  if (!lines.length) return null;
  return { t: "diff", path, lines, added: side("+", after).length, removed: side("-", before).length };
}
function codeScreen(text, path) {
  const view = textView(text);
  if (view.t === "numbered") return { t: "code", path, lines: view.lines };
  return {
    t: "code",
    path,
    lines: text.replace(/\n$/, "").split("\n").map((l, i) => ({ n: String(i + 1), text: l }))
  };
}
function checks(v) {
  return list(v).map((i) => ({ text: s(i?.content) ?? s(i?.text) ?? s(i?.title) ?? "", state: i?.status ?? "pending" })).filter((i) => i.text);
}
var pathOf = (a) => s(a.path) ?? s(a.file_path) ?? s(a.filename);
var isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var READERS = {
  terminal(a, r, text) {
    const command = s(a.command) ?? s(a.cmd) ?? "";
    const exit = typeof r?.exit_code === "number" ? r.exit_code : null;
    const output = s(r?.output) ?? s(r?.stdout) ?? text;
    return {
      doing: "Running",
      did: "Ran",
      object: shortCommand(command) || null,
      mono: true,
      outcome: exit == null ? null : exit === 0 ? "exit 0" : `exit ${exit}`,
      bad: exit != null && exit !== 0,
      screen: { t: "terminal", command: command.trim(), output: output == null ? r ? "" : null : stripAnsi(output).replace(/\s+$/, ""), exit }
    };
  },
  execute_code(a, r, text) {
    const code = s(a.code) ?? "";
    const output = s(r?.output) ?? s(r?.stdout) ?? text;
    return {
      doing: "Running",
      did: "Ran",
      object: "Python code",
      screen: output != null ? { t: "terminal", command: code.trim(), output: stripAnsi(output).replace(/\s+$/, ""), exit: null } : code ? codeScreen(code, null) : null
    };
  },
  process_manage(a, r) {
    const action = s(a.action) ?? "check";
    const output = s(r?.output) ?? s(r?.output_preview);
    const words = {
      wait: ["Waiting for", "Waited for"],
      poll: ["Checking", "Checked"],
      log: ["Reading the log of", "Read the log of"],
      kill: ["Stopping", "Stopped"],
      write: ["Typing into", "Typed into"],
      submit: ["Typing into", "Typed into"],
      list: ["Listing", "Listed"]
    };
    const [doing, did] = words[action] ?? ["Checking", "Checked"];
    return {
      doing,
      did,
      object: action === "list" ? "background processes" : "a background process",
      outcome: s(r?.status),
      screen: output ? {
        t: "terminal",
        command: s(r?.command) ?? "",
        output: stripAnsi(output).replace(/\s+$/, ""),
        exit: typeof r?.exit_code === "number" ? r.exit_code : null
      } : null
    };
  },
  read_file(a, r, text) {
    const path = pathOf(a);
    const content = s(r?.content) ?? text;
    return {
      doing: "Reading",
      did: "Read",
      object: path && shortPath(path),
      mono: true,
      outcome: typeof r?.total_lines === "number" && content ? count(r.total_lines, "line") : null,
      screen: content ? codeScreen(content, path) : null
    };
  },
  write_file(a, r) {
    const path = pathOf(a);
    const content = s(a.content);
    return {
      doing: "Writing",
      did: "Wrote",
      object: path && shortPath(path),
      mono: true,
      outcome: content && r ? count(content.replace(/\n$/, "").split("\n").length, "line") : null,
      counted: true,
      screen: content ? codeScreen(content, path) : null
    };
  },
  patch(a, r) {
    const path = pathOf(a) ?? s(list(r?.files_modified)[0]);
    const diff = s(r?.diff) ?? s(a.patch);
    const screen = diff && diffScreen(diff, path) || editScreen(path, s(a.old_string), s(a.new_string));
    return {
      doing: "Editing",
      did: "Edited",
      object: path && shortPath(path),
      mono: true,
      outcome: r && screen?.t === "diff" ? `+${screen.added} \u2212${screen.removed}` : null,
      counted: true,
      screen
    };
  },
  search_files(a, r) {
    const pattern = s(a.pattern) ?? s(a.query);
    const names = a.target === "files";
    const matches = list(r?.matches);
    const files = list(r?.files);
    const items = matches.length ? matches.map((m) => ({
      title: clip(s(m?.content) ?? s(m?.text) ?? s(m?.line) ?? "", 240) ?? "",
      detail: m?.path ? `${shortPath(String(m.path))}${m.line_number ?? m.line ? `:${m.line_number ?? m.line}` : ""}` : null,
      url: null
    })) : files.map((f) => ({ title: shortPath(String(f?.path ?? f)), detail: null, url: null }));
    const total = typeof r?.total_count === "number" ? r.total_count : r ? items.length : null;
    return {
      doing: names ? "Looking for files like" : "Searching for",
      did: names ? "Looked for files like" : "Searched for",
      object: pattern,
      mono: true,
      outcome: total == null ? null : total === 0 ? "nothing found" : count(total, names ? "file" : "match", names ? "files" : "matches"),
      counted: typeof r?.total_count !== "number",
      screen: items.length ? { t: "list", items } : null
    };
  },
  web_search(a, r) {
    const hits = list(r?.data?.web ?? r?.results ?? r?.web);
    return {
      doing: "Searching the web for",
      did: "Searched the web for",
      object: s(a.query),
      outcome: r ? count(hits.length, "result") : null,
      counted: true,
      screen: hits.length ? {
        t: "list",
        items: hits.map((h) => ({
          title: clip(s(h?.title) ?? s(h?.url) ?? "", 160) ?? "",
          detail: clip(s(h?.description) ?? s(h?.snippet), 280),
          url: s(h?.url)
        }))
      } : null
    };
  },
  web_extract(a, r) {
    const urls = list(a.urls).map(String);
    const pages2 = list(r?.results);
    const only = pages2.length === 1 ? s(pages2[0]?.content) : null;
    return {
      doing: "Reading",
      did: "Read",
      object: urls.length === 1 ? hostOf(urls[0]) : urls.length ? count(urls.length, "web page") : "a web page",
      outcome: r && pages2.length > 1 ? count(pages2.length, "page") : null,
      counted: true,
      screen: only ? { t: "prose", text: only } : pages2.length || urls.length ? {
        t: "list",
        items: pages2.length ? pages2.map((p) => ({
          title: clip(s(p?.title) ?? s(p?.url) ?? "", 160) ?? "",
          detail: clip(s(p?.content) ?? s(p?.error), 240),
          url: s(p?.url)
        })) : urls.map((u) => ({ title: hostOf(u), detail: null, url: u }))
      } : null
    };
  },
  todo_list(a, r) {
    const written = Array.isArray(a.todos);
    const items = checks(r?.todos ?? a.todos);
    const done = items.filter((i) => i.state === "completed").length;
    return {
      doing: written ? "Updating" : "Checking",
      did: written ? "Updated" : "Checked",
      object: "the plan",
      outcome: items.length ? `${done} of ${items.length} done` : null,
      counted: true,
      screen: items.length ? { t: "checks", items } : null
    };
  },
  delegate_task(a, r) {
    const tasks = list(a.tasks).length ? list(a.tasks) : s(a.goal) ? [a] : [];
    const results = list(r?.results);
    const items = tasks.map((t, i) => {
      const done = results.find((x) => x?.task_index === i) ?? (tasks.length === 1 ? results[0] : void 0);
      return { goal: s(t?.goal) ?? s(t) ?? "", status: s(done?.status), summary: s(done?.summary) ?? s(done?.error) };
    });
    const one = items.length === 1;
    const object = items.length ? count(items.length, "subagent") : "a subagent";
    if (s(r?.error) && !results.length)
      return { doing: "Working with", did: "Could not start", object, bad: true, screen: { t: "prose", text: s(r.error) } };
    return {
      doing: "Working with",
      did: "Delegated to",
      object,
      outcome: results.length < items.length || !results.length ? null : results.every((x) => x?.status === "completed") ? one ? "finished" : "all finished" : "not all finished",
      bad: !!r && results.some((x) => x?.status && x.status !== "completed"),
      screen: items.length ? { t: "agents", items } : null
    };
  },
  skills_list(_a, r) {
    const skills = list(r?.skills);
    return {
      doing: "Looking through",
      did: "Looked through",
      object: "its skills",
      outcome: r ? count(typeof r.count === "number" ? r.count : skills.length, "skill") : null,
      counted: typeof r?.count !== "number",
      screen: skills.length ? { t: "list", items: skills.map((k) => ({ title: String(k?.name ?? ""), detail: clip(s(k?.description), 200), url: null })) } : null
    };
  },
  skill_view(a, r) {
    const text = s(r?.content);
    return {
      doing: "Opening the skill",
      did: "Opened the skill",
      object: s(a.name),
      mono: true,
      screen: text ? { t: "prose", text: text.replace(/^---\n[\s\S]*?\n---\n/, "") } : null
    };
  },
  skill_manage(a) {
    const op = list(a.operations)[0] ?? a;
    const text = s(op?.content) ?? s(op?.file_content) ?? s(op?.new_string);
    return { doing: "Changing the skill", did: "Changed the skill", object: s(op?.name) ?? s(a.name), mono: true, screen: text ? { t: "prose", text } : null };
  },
  memory(a) {
    const ops = list(a.operations).length ? list(a.operations) : [a];
    const removing = ops.every((o) => o?.action === "remove");
    const items = ops.map((o) => s(o?.content) ?? s(o?.old_text)).filter((t) => !!t);
    return {
      doing: removing ? "Forgetting" : "Remembering",
      did: removing ? "Forgot" : "Remembered",
      object: items.length === 1 ? clip(items[0], 120) : items.length ? count(items.length, "thing") : null,
      screen: items.length ? { t: "list", items: items.map((t) => ({ title: t, detail: null, url: null })) } : null
    };
  },
  session_search(a, r) {
    const hits = list(r?.results ?? r?.sessions);
    return {
      doing: "Looking back for",
      did: "Looked back for",
      object: s(a.query) ?? "earlier chats",
      outcome: r ? count(hits.length, "chat") : null,
      counted: true
    };
  },
  clarify(a, r) {
    const qs = list(a.questions).length ? list(a.questions) : [a];
    const q = qs[0] ?? {};
    const question = s(q.question) ?? s(q) ?? "a question";
    const answer = s(r?.user_response) ?? s(r?.answer) ?? s(list(r?.answers)[0]?.answer) ?? s(list(r?.responses)[0]?.user_response);
    return {
      doing: "Asking:",
      did: "Asked:",
      object: clip(question, 160),
      outcome: answer && clip(answer, 80),
      screen: {
        t: "ask",
        question,
        command: null,
        choices: list(q.choices).map((c) => s(c) ?? s(c?.label) ?? "").filter(Boolean)
      }
    };
  },
  vision_analyze(a, r, text) {
    const answer = s(r?.analysis) ?? text;
    return {
      doing: "Looking at",
      did: "Looked at",
      object: "an image",
      screen: answer ? { t: "prose", text: answer } : s(a.question) ? { t: "prose", text: a.question } : null
    };
  },
  image_generate: (a) => ({ doing: "Drawing", did: "Drew", object: clip(s(a.prompt), 140) ?? "an image" }),
  text_to_speech: (a) => ({ doing: "Speaking", did: "Spoke", object: clip(s(a.text), 140) }),
  cronjob_manage: (a) => ({ doing: "Scheduling", did: "Scheduled", object: s(a.name) ?? s(a.schedule) ?? "a job" }),
  tool_describe: (a) => ({ doing: "Looking up", did: "Looked up", object: list(a.names).join(", ") || "a tool", mono: true }),
  tool_search: (a) => ({ doing: "Looking for a tool for", did: "Looked for a tool for", object: s(a.query) ?? list(a.queries).join(", ") }),
  browser_navigate: (a) => ({ doing: "Opening", did: "Opened", object: s(a.url) && hostOf(a.url) }),
  browser_click: () => ({ doing: "Clicking", did: "Clicked", object: "on the page" }),
  browser_type: () => ({ doing: "Typing", did: "Typed", object: "into the page" }),
  browser_snapshot: () => ({ doing: "Reading", did: "Read", object: "the page" }),
  browser_scroll: () => ({ doing: "Scrolling", did: "Scrolled", object: "the page" })
};
var ALIASES = { todo: "todo_list", process: "process_manage", cronjob: "cronjob_manage", shell: "terminal", bash: "terminal" };
var NAMING = ["command", "path", "file_path", "url", "query", "pattern", "name", "title", "goal", "prompt", "text"];
function mcpWords(name) {
  const m = /^mcp_+([^_]+)_+(.+)$/.exec(name);
  return m ? `${m[2].replace(/_+/g, " ")} (${m[1]})` : null;
}
function unknownTool(name, a, r, text) {
  const key = NAMING.find((k) => s(a[k]));
  const words = mcpWords(name) ?? name.replace(/_/g, " ");
  const body = s(r?.output) ?? s(r?.result) ?? s(r?.content) ?? text;
  return {
    doing: "Using",
    did: "Used",
    object: key ? `${words}: ${clip(a[key], 100)}` : words,
    screen: body ? { t: "prose", text: stripAnsi(body) } : null
  };
}
var SHORTENED = /… [\d,]+ characters left out …/;
var isPart = (v) => isCutJson(v) || typeof v === "string" && SHORTENED.test(v);
function describeTool(name, args, result, error = null, failed = false) {
  const a = parseLoose(args);
  const parsed = result == null ? null : parseLoose(result);
  const r = parsed && typeof parsed === "object" ? parsed : null;
  const text = typeof parsed === "string" ? unquote(parsed) : null;
  const argsMap = isMap(a) ? a : {};
  const read2 = READERS[ALIASES[name] ?? name];
  const { counted, ...parts2 } = read2 ? read2(argsMap, r, text) : unknownTool(name, argsMap, r, text);
  if (counted && (isPart(args) || isPart(result))) parts2.outcome = null;
  const message = error ?? s(r?.error);
  const bad = failed || !!parts2.bad || !!s(r?.error) || r?.success === false;
  const outcome = bad && message && !/^exit \d/.test(parts2.outcome ?? "") ? clip(shortenPaths(firstLine(message)), 140) : parts2.outcome ?? (bad ? "failed" : null);
  const stopped = refused(r, message);
  if (stopped) return { object: null, mono: false, screen: null, ...parts2, did: `Was not allowed: ${parts2.doing.toLowerCase()}`, outcome: null, bad: true };
  const did = bad && message && !/^exit \d/.test(outcome ?? "") && !parts2.bad ? `Failed ${parts2.doing.toLowerCase()}` : parts2.did;
  return { object: null, mono: false, screen: null, ...parts2, did, outcome, bad };
}
var refused = (r, message) => r?.status === "blocked" || r?.status === "denied" || /^\s*(BLOCKED|DENIED)\b/i.test(message ?? "");
function unquote(t) {
  const v = t.startsWith('"') ? safeParse(t) : t;
  return typeof v === "string" ? v : t;
}
function safeParse(t) {
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}
var OUTCOMES_BAD = /* @__PURE__ */ new Set(["error", "timeout", "blocked", "denied", "failed"]);
var toolOf = (span) => String(span.attributes["gen_ai.tool.name"] || span.attributes["tool.name"] || span.name.replace(/^(execute_tool |tool\.)/, ""));
function toolActivity(span) {
  const a = span.attributes;
  const args = a["gen_ai.tool.call.arguments"] ?? a["input.value"];
  const result = a["gen_ai.tool.call.result"] ?? a["output.value"] ?? null;
  const outcome = String(a["hermes.tool.outcome"] ?? "");
  const act = describeTool(toolOf(span), args, result, s(a["error.message"]), span.status === "ERROR" || OUTCOMES_BAD.has(outcome));
  const code = a["hermes.terminal.returncode"];
  if (act.screen?.t === "terminal" && act.screen.exit == null && typeof code === "number") {
    act.screen = { ...act.screen, exit: code };
    act.outcome ??= `exit ${code}`;
    act.bad ||= code !== 0;
  }
  if (args == null) {
    if (result == null) act.screen = null;
    const named = s(a["hermes.tool.command"]) ?? s(a["hermes.tool.target"]);
    if (named && (!act.object || !act.mono)) return { ...act, object: a["hermes.tool.command"] ? shortCommand(named) : shortPath(named), mono: true };
  }
  return act;
}
function approvalActivity(span) {
  const a = span.attributes;
  const command = s(a["hermes.approval.command"]) ?? s(a["input.value"]);
  const why = s(a["hermes.approval.description"]);
  const choice = s(a["hermes.approval.choice"]);
  const granted = a["hermes.approval.granted"];
  const timedOut = a["hermes.approval.timed_out"] === true;
  const refused2 = granted === false || timedOut;
  return {
    doing: "Waiting for approval of",
    did: timedOut ? "No answer about" : refused2 ? "Refused" : "Approved",
    object: command && shortCommand(command),
    mono: true,
    outcome: timedOut ? "timed out" : choice,
    bad: refused2,
    screen: { t: "ask", question: why ? `Flagged: ${why}` : "May the agent do this?", command, choices: [] }
  };
}
function humanInputActivity(span) {
  const a = span.attributes;
  const question = s(a["hermes.human_input.prompt"]) ?? s(a["input.value"]);
  const outcome = s(a["hermes.human_input.outcome"]);
  const kind = (s(a["hermes.human_input.kind"]) ?? span.name.replace(/^human_input\./, "")).replace(/_/g, " ");
  return {
    doing: "Waiting for an answer",
    did: "Asked:",
    object: clip(question, 160) ?? kind,
    mono: false,
    outcome,
    bad: !!outcome && /timeout|cancel|denied/.test(outcome),
    screen: question ? { t: "ask", question, command: null, choices: [] } : null
  };
}
function imageCall(attributes) {
  const n = Number(attributes["hermes.request.image_count"]);
  const helper = attributes["hermes.auxiliary.task"] === "vision";
  if (!helper && !(n > 0)) return null;
  const count2 = n > 1 ? `${n} images` : "an image";
  const before = attributes["hermes.span.before_turn"] === true || attributes["hermes.span.before_turn"] === "true";
  return { object: before ? `${count2} sent with the message` : count2, helper, before };
}
function spanColor(name, attributes) {
  const kind = kindOf(name, attributes);
  return (kind === "api" || kind === "llm") && imageCall(attributes) ? IMAGE_COLOR : KIND_COLOR[kind];
}
function spanLabel(span) {
  const kind = kindOf(span.name, span.attributes);
  const act = kind === "tool" ? toolActivity(span) : kind === "approval" ? approvalActivity(span) : kind === "human_input" ? humanInputActivity(span) : null;
  if (act) return act.object;
  if (kind === "api" || kind === "llm") {
    const image = imageCall(span.attributes);
    if (image) return image.helper ? `looks at ${image.object}` : `sent ${image.object}`;
  }
  if (kind === "subagent") return clip(s(span.attributes["hermes.subagent.goal"]) ?? s(span.attributes["input.value"]), 160);
  return null;
}
function saidBy(span) {
  const v = parseLoose(span.attributes["gen_ai.output.messages"]);
  const messages = Array.isArray(v) ? v : [];
  const text = [];
  const thought = [];
  const calls = [];
  for (const m of messages) {
    for (const p of list(m?.parts ?? (typeof m?.content === "string" ? [{ type: "text", content: m.content }] : m?.content))) {
      const words = s(p?.content) ?? s(p?.text);
      if (p?.type === "reasoning" && words) thought.push(words);
      else if (p?.type === "text" && words) text.push(words);
      else if (p?.type === "tool_call" && p?.name) calls.push(String(p.name));
    }
  }
  if (!messages.length) {
    const raw = span.attributes["output.value"];
    if (typeof raw === "string" && typeof parseJsonish(raw) === "string" && raw.trim() && !/^[[{]/.test(raw.trim())) text.push(raw);
  }
  return { text: text.join("\n\n").trim() || null, thought: thought.join("\n\n").trim() || null, calls };
}

// src/core/theater.ts
var unmarked = (text) => text === null ? null : text.replace(/^\s*```.*$/gm, "").replace(/^\s*(#{1,6}|[-*+]|>)\s+/gm, "").replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "$2").replace(/`([^`\n]+)`/g, "$1").trim();
var NS_MS = 1e6;
var LEARNED_AT_END = /^(output\.|gen_ai\.output|gen_ai\.usage|gen_ai\.response|llm\.token_count|llm\.response|gen_ai\.tool\.call\.result|hermes\.tool\.(outcome|result)|hermes\.cost|hermes\.turn\.(final_status|exit_reason|tool|api_call|skills)|hermes\.session\.(completed|interrupted|failed)|hermes\.subagent\.(status|summary|usage|duration|api_call|cost)|hermes\.approval\.(choice|granted|timed_out|decision|decided_by|duration|wait)|hermes\.human_input\.(outcome|wait_s)|error\.)/;
function asOf(spans, t) {
  const out = [];
  for (const s2 of spans) {
    if (s2.start_time_unix_nano > t) continue;
    const ended = !s2.open && s2.end_time_unix_nano != null && s2.end_time_unix_nano <= t;
    if (ended || s2.open) out.push(s2);
    else {
      const attributes = Object.fromEntries(Object.entries(s2.attributes).filter(([k]) => !LEARNED_AT_END.test(k)));
      out.push({ ...s2, attributes, end_time_unix_nano: null, duration_ms: null, status: "UNSET", open: true });
    }
  }
  return out;
}
function momentOf(spans, t) {
  let n = 0;
  for (const s2 of spans) {
    if (s2.start_time_unix_nano <= t) n++;
    if (!s2.open && s2.end_time_unix_nano != null && s2.end_time_unix_nano <= t) n++;
  }
  return n;
}
var isTurn = (s2) => s2.name === SPAN_TURN || kindOf(s2.name, s2.attributes) === "cron";
var str = (v) => typeof v === "string" && v.trim() ? v : null;
function stack(bars, now) {
  const ends = [];
  for (const b of bars) {
    let level = ends.findIndex((e) => e <= b.start);
    if (level < 0) level = ends.length;
    ends[level] = b.end ?? Math.max(now, b.start + 1);
    b.level = level;
  }
  return Math.max(1, ends.length);
}
function splitOf(bars, start, end) {
  const rank = ["wait", "agent", "tool", "model"];
  const edges = [];
  for (const b of bars) {
    const a = Math.max(start, b.start);
    const z = Math.min(end, b.end ?? end);
    if (z <= a) continue;
    edges.push({ at: a, tone: b.tone, d: 1 }, { at: z, tone: b.tone, d: -1 });
  }
  edges.sort((x, y) => x.at - y.at);
  const on = {};
  const sum = { model: 0, tool: 0, wait: 0, agent: 0, other: 0 };
  let at = start;
  const add = (until) => {
    const top = rank.find((r) => (on[r] || 0) > 0);
    sum[top ?? "other"] += (until - at) / NS_MS;
    at = until;
  };
  for (const e of edges) {
    add(e.at);
    on[e.tone] = (on[e.tone] || 0) + e.d;
  }
  add(Math.max(at, end));
  return sum;
}
var sentence = (a, running) => ({ verb: running ? a.doing : a.did, object: a.object, mono: a.mono, outcome: running ? null : a.outcome });
var EMPTY = {
  state: "idle",
  tone: "idle",
  turnId: null,
  traceId: null,
  session: null,
  prompt: null,
  model: null,
  turnNumber: null,
  platform: null,
  trigger: null,
  start: 0,
  end: null,
  headline: { verb: "Nothing is running", object: null, mono: false, since: 0 },
  act: null,
  voice: null,
  also: [],
  focus: null,
  steps: [],
  lanes: [],
  crew: [],
  figures: { tokens: null, cost: null, calls: 0, tools: 0, errors: 0, context: null },
  split: { model: 0, tool: 0, wait: 0, agent: 0, other: 0 }
};
function stageAt(all, now) {
  const spans = asOf(all, now).sort((a2, b) => a2.start_time_unix_nano - b.start_time_unix_nano);
  if (!spans.length) return EMPTY;
  const byId = new Map(spans.map((s2) => [s2.span_id, s2]));
  const kinds = new Map(spans.map((s2) => [s2.span_id, kindOf(s2.name, s2.attributes)]));
  const kind = (s2) => kinds.get(s2.span_id);
  const crewCache = /* @__PURE__ */ new Map();
  const crewOf = (s2) => {
    const known = crewCache.get(s2.span_id);
    if (known !== void 0) return known;
    crewCache.set(s2.span_id, null);
    const parent = s2.parent_span_id ? byId.get(s2.parent_span_id) : void 0;
    const above = parent ? crewOf(parent) : null;
    const crew2 = above ?? (kind(s2) === "subagent" ? s2.span_id : null);
    crewCache.set(s2.span_id, crew2);
    return crew2;
  };
  const turns = spans.filter((s2) => isTurn(s2) && crewOf(s2) === null);
  const turn2 = turns[turns.length - 1] ?? spans.find((s2) => !s2.parent_span_id || !byId.has(s2.parent_span_id)) ?? spans[0];
  const lost = !!turn2.lost || !turns.length && !!turn2.parent_span_id;
  const a = turn2.attributes;
  const root = turn2.parent_span_id && byId.get(turn2.parent_span_id) || turn2;
  const start = turn2.start_time_unix_nano;
  const end = turn2.open ? null : lost && !turn2.lost ? Math.max(...spans.map((s2) => s2.end_time_unix_nano ?? 0)) : turn2.end_time_unix_nano ?? null;
  const mine = spans.filter((s2) => s2 !== turn2 && s2 !== root && s2.start_time_unix_nano >= start && !(isTurn(s2) && crewOf(s2) === null));
  const steps = [];
  const model = { id: "model", label: "Model", tone: "model", bars: [], levels: 1 };
  const tools = { id: "tools", label: "Tools", tone: "tool", bars: [], levels: 1 };
  const you = { id: "you", label: "Person", tone: "wait", bars: [], levels: 1 };
  const crewLanes = /* @__PURE__ */ new Map();
  const crew = /* @__PURE__ */ new Map();
  const figures = { tokens: null, cost: null, calls: 0, tools: 0, errors: 0, context: null };
  const own = [];
  let thinking = null;
  let retrying = null;
  for (const s2 of mine) {
    const k = kind(s2);
    const member = crewOf(s2);
    const from = s2.start_time_unix_nano;
    const to = s2.open ? null : s2.end_time_unix_nano ?? null;
    const running2 = to == null;
    const bad = s2.status === "ERROR";
    const span = s2;
    const put = (lane, tone2, label, isBad = bad, image = false) => {
      const home = member ? crewLanes.get(member) ?? lane : lane;
      home.bars.push({ id: s2.span_id, start: from, end: to, tone: tone2, bad: isBad, label, level: 0, ...image ? { image } : null });
      if (!member) own.push({ start: from, end: to, tone: tone2 });
    };
    const step = (kindOfStep, tone2, patch) => steps.push({
      id: s2.span_id,
      kind: kindOfStep,
      start: from,
      end: to,
      tone: tone2,
      bad,
      crew: member,
      crewNo: member ? crew.get(member)?.no ?? null : null,
      verb: "",
      object: null,
      mono: false,
      outcome: null,
      text: null,
      screen: null,
      ...patch
    });
    if (k === "subagent" && member === s2.span_id) {
      const goal = clip(str(s2.attributes["hermes.subagent.goal"]) ?? str(s2.attributes["input.value"]), 400) ?? "a task";
      const status2 = str(s2.attributes["hermes.subagent.status"]);
      const failed2 = !running2 && (bad || !!s2.lost || !!status2 && !/complet|ok|success/i.test(status2));
      const no = crew.size + 1;
      crewLanes.set(s2.span_id, { id: s2.span_id, label: `${no}  ${goal}`, tone: "agent", bars: [], levels: 1 });
      crew.set(s2.span_id, {
        id: s2.span_id,
        no,
        goal,
        state: running2 ? "running" : failed2 ? "failed" : "done",
        start: from,
        end: to,
        doing: null,
        steps: 0,
        summary: unmarked(str(s2.attributes["hermes.subagent.summary"]) ?? str(s2.attributes["output.value"]))
      });
      own.push({ start: from, end: to, tone: "agent" });
      step("agent", failed2 ? "bad" : "agent", {
        bad: failed2,
        verb: `Subagent ${no}:`,
        object: goal,
        outcome: running2 ? null : failed2 ? "did not finish" : "finished",
        text: running2 ? null : unmarked(str(s2.attributes["hermes.subagent.summary"]))
      });
    } else if (k === "api" || k === "llm" && !mine.some((c) => c.parent_span_id === s2.span_id)) {
      const aux = s2.attributes["hermes.query_source"] === "auxiliary" || s2.attributes["hermes.call_role"] === "auxiliary";
      const image = imageCall(s2.attributes);
      put(model, "model", image ? image.helper ? "looks at an image" : "image" : null, bad, !!image);
      figures.calls++;
      const tokens = attrNum(s2.attributes, ...TOTAL_TOKEN_KEYS);
      if (tokens != null) figures.tokens = (figures.tokens ?? 0) + tokens;
      const cost = attrNum(s2.attributes, ...COST_KEYS);
      if (cost != null) figures.cost = (figures.cost ?? 0) + cost;
      const look = !member && image?.helper && image.before;
      if (look && !bad)
        step("tool", "model", {
          verb: running2 ? "Looking at" : "Looked at",
          object: image.object,
          screen: saidBy(span).text ? { t: "prose", text: saidBy(span).text } : null
        });
      if (bad) {
        figures.errors++;
        step("error", "bad", {
          verb: look ? "Could not look at the image" : "The model call failed",
          object: null,
          outcome: clip(str(firstAttr(s2.attributes, ["error.message", "exception.message"])), 220),
          text: str(s2.attributes["error.message"])
        });
      }
      if (member || aux) continue;
      const context = attrNum(s2.attributes, "gen_ai.usage.input_tokens", "llm.token_count.prompt");
      if (context != null) figures.context = context;
      retrying = bad ? s2 : null;
      if (running2) thinking = s2;
      else if (!bad) {
        const said = saidBy(span);
        if (said.text) {
          const last = said.calls.length === 0 && s2.attributes["llm.response.finish_reason"] !== "tool_calls";
          step(last ? "answer" : "say", last ? "done" : "model", { verb: last ? "Answered" : "Said", text: said.text, start: to });
        }
      }
    } else if (k === "tool") {
      const act2 = toolActivity(span);
      const delegating = toolOf(span) === "delegate_task";
      const asking = toolOf(span) === "clarify";
      const isBad = act2.bad;
      figures.tools++;
      if (isBad) figures.errors++;
      if (delegating && !member) own.push({ start: from, end: to, tone: "agent" });
      else put(tools, asking ? "wait" : "tool", act2.object ?? act2.did, isBad);
      step(asking ? "ask" : "tool", isBad ? "bad" : delegating ? "agent" : asking ? "wait" : "tool", {
        ...sentence(act2, running2),
        // Its process went away: how it ended is not known.
        ...s2.lost && !running2 ? { verb: `Was ${act2.doing.toLowerCase()}`, outcome: null } : {},
        bad: isBad,
        screen: act2.screen
      });
    } else if (k === "approval" || k === "human_input") {
      const act2 = k === "approval" ? approvalActivity(span) : humanInputActivity(span);
      const parent = s2.parent_span_id ? byId.get(s2.parent_span_id) : void 0;
      put(you, "wait", act2.object, act2.bad);
      if (k === "human_input" && (parent && kind(parent) === "tool" && toolOf(parent) === "clarify" || /clarify/.test(s2.name))) continue;
      step("ask", act2.bad ? "bad" : "wait", { ...sentence(act2, running2), bad: act2.bad, screen: act2.screen });
    }
  }
  for (const s2 of steps) {
    const c = s2.crew && s2.kind !== "agent" ? crew.get(s2.crew) : void 0;
    if (!c) continue;
    c.steps++;
    c.doing = [s2.verb, s2.object].filter(Boolean).join(" ");
  }
  const lanes = [model, ...tools.bars.length ? [tools] : [], ...you.bars.length ? [you] : [], ...crewLanes.values()];
  for (const l of lanes) l.levels = stack(l.bars, now);
  steps.sort((x, y) => x.start - y.start || (x.kind === "say" ? -1 : 1));
  const exit = str(a["hermes.turn.exit_reason"]);
  const interrupted = end != null && (a["hermes.session.interrupted"] === true || /interrupt/.test(String(a["hermes.turn.final_status"] ?? "")));
  const failed = end != null && !interrupted && (turn2.status === "ERROR" || a["hermes.session.failed"] === true || /fail|error|timed_out|incomplete/.test(String(a["hermes.turn.final_status"] ?? "")));
  const output = str(a["output.value"]);
  if (end != null && output && !steps.some((s2) => s2.kind === "answer")) {
    steps.push({
      id: turn2.span_id,
      kind: "answer",
      start: end,
      end,
      tone: "done",
      bad: false,
      crew: null,
      crewNo: null,
      verb: "Answered",
      object: null,
      mono: false,
      outcome: null,
      text: saidBy(turn2).text ?? output,
      screen: null
    });
  }
  const running = steps.filter((s2) => s2.end == null);
  const waiting = running.filter((s2) => s2.kind === "ask").pop();
  const held2 = waiting && running.find((s2) => s2.kind === "tool" && s2.mono && s2.object === waiting.object && s2.crew === waiting.crew);
  if (held2) Object.assign(held2, { verb: "Wants to run", tone: "wait" });
  const agents = running.filter((s2) => s2.kind === "agent");
  const tool2 = running.filter((s2) => s2.kind === "tool" && s2.crew === null && s2.tone !== "agent").pop();
  const delegation = running.find((s2) => s2.kind === "tool" && s2.crew === null && s2.tone === "agent");
  const answer = steps.filter((s2) => s2.kind === "answer" && s2.crew === null).pop() ?? null;
  let state;
  let tone;
  let headline;
  const say = (verb, object, since, mono = false) => ({ verb, object, mono, since });
  if (end != null) {
    state = interrupted || lost ? "stopped" : failed ? "failed" : "done";
    tone = interrupted || lost ? "wait" : failed ? "bad" : "done";
    headline = lost ? say("Stopped reporting", null, end) : interrupted ? say("Stopped", null, end) : failed ? say("Did not finish", null, end) : say("Finished", null, end);
  } else if (waiting) {
    state = "waiting";
    tone = "wait";
    headline = waiting.crew === null || waiting.verb ? say(waiting.verb, waiting.object, waiting.start, waiting.mono) : say("Waiting for a person", null, waiting.start);
  } else if (delegation || agents.length) {
    state = "delegating";
    tone = "agent";
    const n = agents.length;
    if (!n && delegation) headline = say(delegation.verb, delegation.object, delegation.start);
    else headline = say(n > 1 ? `${n} subagents are working` : "A subagent is working", n === 1 ? agents[0].object : null, (delegation ?? agents[0]).start);
  } else if (tool2) {
    state = "tool";
    tone = "tool";
    headline = say(tool2.verb, tool2.object, tool2.start, tool2.mono);
  } else {
    state = "thinking";
    tone = "model";
    const since = thinking?.start_time_unix_nano ?? Math.max(start, ...own.map((b) => b.end ?? 0));
    headline = say(retrying && !thinking?.open ? "Waiting to try again" : "Thinking", null, since);
  }
  const main = waiting ?? tool2 ?? null;
  const acts = steps.filter((s2) => s2.crew === null && (s2.kind === "tool" || s2.kind === "ask" || s2.kind === "error"));
  const lately = acts.reduce((a2, b) => a2 && (a2.end ?? Infinity) > (b.end ?? Infinity) ? a2 : b, null);
  const act = main ?? delegation ?? lately;
  const voice = steps.filter((s2) => s2.kind === "say" && s2.crew === null).pop()?.text ?? null;
  const also = running.filter((s2) => s2 !== main && s2 !== held2 && s2.kind === "tool" && s2.tone !== "agent" && s2.crew === null).map((s2) => [s2.verb, s2.object].filter(Boolean).join(" "));
  const readable = (s2) => s2.crew === null && (s2.screen != null || s2.kind === "error");
  const failure = failed ? steps.filter((s2) => s2.kind === "error").pop() ?? null : null;
  const focus = end != null ? failure ?? answer ?? steps.filter(readable).pop() ?? null : waiting ?? (delegation && agents.length ? delegation : null) ?? (tool2?.screen ? tool2 : null) ?? steps.filter(readable).pop() ?? null;
  return {
    state,
    tone,
    turnId: turn2.span_id,
    traceId: turn2.trace_id,
    session: str(firstAttr(a, ["hermes.session_id", "session.id"])) ?? str(firstAttr(root.attributes, ["hermes.session_id", "session.id"])),
    prompt: str(a["input.value"]) ?? str(root.attributes["input.value"]),
    model: liveModel(turn2) ?? (spans.map((s2) => liveModel(s2)).find(Boolean) || null),
    turnNumber: attrNum(a, "hermes.turn.number"),
    platform: str(a["hermes.platform"]) ?? str(root.attributes["hermes.platform"]),
    trigger: str(a["hermes.turn.trigger"]),
    start,
    end,
    headline: failed && exit && exit !== "unknown" && !failure && headline.object == null ? { ...headline, object: clip(exit.replace(/_/g, " "), 120) } : headline,
    act,
    voice,
    also,
    focus,
    steps,
    lanes,
    crew: [...crew.values()],
    figures,
    split: splitOf(own, start, end ?? Math.max(now, start))
  };
}
function channelsOf(open, now) {
  const byTrace = /* @__PURE__ */ new Map();
  for (const s2 of open) byTrace.set(s2.trace_id, [...byTrace.get(s2.trace_id) ?? [], s2]);
  const out = [];
  for (const [traceId, spans] of byTrace) {
    if (!spans.some(isTurn)) continue;
    const st = stageAt(spans, now);
    out.push({
      traceId,
      session: st.session,
      prompt: st.prompt,
      start: st.start,
      doing: [st.headline.verb, st.headline.object].filter(Boolean).join(" "),
      tone: st.tone,
      model: st.model,
      agent: str(spans.map((s2) => s2.attributes["hermes.profile"]).find(Boolean))
    });
  }
  return out.sort((a, b) => b.start - a.start);
}
function nextWatch(current, channels, now, pinned, seen = [], holdNs = 6e9) {
  if (!current) return channels[0]?.traceId ?? null;
  if (channels.some((c) => c.traceId === current.traceId)) return current.traceId;
  const ended = current.endedAt ?? 0;
  const began = seen.find((c) => c.traceId === current.traceId)?.start ?? ended;
  const after = seen.filter((c) => c.traceId !== current.traceId && c.start > began && c.start > ended - 1e9).sort((a, b) => b.start - a.start);
  const same = (c) => c.session != null && c.session === current.session;
  const next = pinned ? channels.find((c) => same(c) && c.start > ended - 1e9) ?? after.find(same) : channels[0] ?? after[0];
  if (!next) return current.traceId;
  if (pinned) return next.traceId;
  return current.endedAt != null && now - current.endedAt < (same(next) ? holdNs / 3 : holdNs) ? current.traceId : next.traceId;
}
function clock(ns) {
  const t = Math.max(0, ns / 1e9);
  if (t < 10) return `${(Math.floor(t * 10) / 10).toFixed(1)}s`;
  if (t < 60) return `${Math.floor(t)}s`;
  const p = (n) => String(Math.floor(n)).padStart(2, "0");
  return t < 3600 ? `${Math.floor(t / 60)}:${p(t % 60)}` : `${Math.floor(t / 3600)}:${p(t / 60 % 60)}:${p(t % 60)}`;
}
function stamp(ns) {
  const t = Math.max(0, Math.floor(ns / 1e9));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
function beats(stage) {
  const at = stage.steps.map((s2) => s2.start);
  if (stage.end != null) at.push(stage.end);
  return [.../* @__PURE__ */ new Set([stage.start, ...at])].sort((a, b) => a - b);
}

// src/desktop/inspector/markdown.tsx
import * as React4 from "react";

// src/core/md.ts
var SAFE_HREF = /^(https?:\/\/|mailto:|#|\/)/i;
function parseInline(src) {
  const out = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ t: "text", v: buf });
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "`") {
      const end = src.indexOf("`", i + 1);
      if (end > i) {
        flush();
        out.push({ t: "code", v: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "*" && src[i + 1] === "*") {
      const end = src.indexOf("**", i + 2);
      if (end > i + 2) {
        flush();
        out.push({ t: "strong", children: parseInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if ((ch === "*" || ch === "_") && src[i + 1] !== ch && src[i + 1] !== " ") {
      const end = src.indexOf(ch, i + 1);
      if (end > i + 1 && src[end - 1] !== " ") {
        flush();
        out.push({ t: "em", children: parseInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "[") {
      const close = src.indexOf("](", i + 1);
      const end = close > 0 ? src.indexOf(")", close + 2) : -1;
      if (close > i && end > close) {
        const href = src.slice(close + 2, end).trim();
        if (SAFE_HREF.test(href)) {
          flush();
          out.push({ t: "link", href, children: parseInline(src.slice(i + 1, close)) });
          i = end + 1;
          continue;
        }
      }
    }
    if (ch === "h" && /^https?:\/\/\S+/.test(src.slice(i))) {
      const m = /^https?:\/\/[^\s<>)]+/.exec(src.slice(i));
      flush();
      out.push({ t: "link", href: m[0], children: [{ t: "text", v: m[0] }] });
      i += m[0].length;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}
function splitRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}
var isSeparatorRow = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
function parseBlocks(src) {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let para = [];
  const flushPara = () => {
    if (para.length) blocks.push({ t: "paragraph", children: parseInline(para.join("\n")) });
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*```\s*(\S*)\s*$/.exec(line);
    if (fence) {
      flushPara();
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      blocks.push({ t: "code", lang: fence[1] || "", text: buf.join("\n") });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flushPara();
      blocks.push({ t: "heading", level: heading[1].length, children: parseInline(heading[2]) });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushPara();
      blocks.push({ t: "rule" });
      i++;
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    const number = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || number) {
      flushPara();
      const ordered = !!number;
      const items = [];
      const re = ordered ? /^\s*\d+[.)]\s+(.*)$/ : /^\s*[-*+]\s+(.*)$/;
      while (i < lines.length) {
        const m = re.exec(lines[i]);
        if (m) {
          items.push(parseInline(m[1]));
          i++;
        } else if (/^\s{2,}\S/.test(lines[i]) && items.length) {
          const last = items[items.length - 1];
          last.push({ t: "text", v: " " }, ...parseInline(lines[i].trim()));
          i++;
        } else break;
      }
      blocks.push({ t: "list", ordered, items });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushPara();
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push({ t: "quote", children: parseInline(buf.join("\n")) });
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isSeparatorRow(lines[i + 1])) {
      flushPara();
      const header = splitRow(line).map(parseInline);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(splitRow(lines[i++]).map(parseInline));
      blocks.push({ t: "table", header, rows });
      continue;
    }
    if (!line.trim()) {
      flushPara();
      i++;
      continue;
    }
    para.push(line);
    i++;
  }
  flushPara();
  return blocks;
}

// src/desktop/inspector/markdown.tsx
function Inlines({ nodes }) {
  return /* @__PURE__ */ React4.createElement(React4.Fragment, null, nodes.map((n, i) => {
    if (n.t === "text") return /* @__PURE__ */ React4.createElement(React4.Fragment, { key: i }, n.v);
    if (n.t === "code")
      return /* @__PURE__ */ React4.createElement("code", { key: i, className: "ho-md-code" }, n.v);
    if (n.t === "strong")
      return /* @__PURE__ */ React4.createElement("strong", { key: i }, /* @__PURE__ */ React4.createElement(Inlines, { nodes: n.children }));
    if (n.t === "em")
      return /* @__PURE__ */ React4.createElement("em", { key: i }, /* @__PURE__ */ React4.createElement(Inlines, { nodes: n.children }));
    if (!/^https?:\/\//i.test(n.href)) return /* @__PURE__ */ React4.createElement(Inlines, { key: i, nodes: n.children });
    return /* @__PURE__ */ React4.createElement("button", { key: i, type: "button", className: "ho-link", onClick: () => openExternal(n.href) }, /* @__PURE__ */ React4.createElement(Inlines, { nodes: n.children }));
  }));
}
function BlockView({ b }) {
  switch (b.t) {
    case "heading":
      return /* @__PURE__ */ React4.createElement("div", { className: "ho-md-h", role: "heading", "aria-level": Math.min(6, b.level) }, /* @__PURE__ */ React4.createElement(Inlines, { nodes: b.children }));
    case "paragraph":
      return /* @__PURE__ */ React4.createElement("p", { className: "ho-md-p" }, /* @__PURE__ */ React4.createElement(Inlines, { nodes: b.children }));
    case "code":
      return /* @__PURE__ */ React4.createElement("pre", { className: "ho-v-pre" }, b.text);
    case "list": {
      const items = b.items.map((it, i) => /* @__PURE__ */ React4.createElement("li", { key: i }, /* @__PURE__ */ React4.createElement(Inlines, { nodes: it })));
      return b.ordered ? /* @__PURE__ */ React4.createElement("ol", { className: "ho-md-list" }, items) : /* @__PURE__ */ React4.createElement("ul", { className: "ho-md-list" }, items);
    }
    case "quote":
      return /* @__PURE__ */ React4.createElement("blockquote", { className: "ho-md-quote" }, /* @__PURE__ */ React4.createElement(Inlines, { nodes: b.children }));
    case "table":
      return /* @__PURE__ */ React4.createElement("div", { className: "ho-md-tablewrap" }, /* @__PURE__ */ React4.createElement("table", { className: "ho-insp-table" }, /* @__PURE__ */ React4.createElement("thead", null, /* @__PURE__ */ React4.createElement("tr", null, b.header.map((c, i) => /* @__PURE__ */ React4.createElement("th", { key: i }, /* @__PURE__ */ React4.createElement(Inlines, { nodes: c }))))), /* @__PURE__ */ React4.createElement("tbody", null, b.rows.map((r, i) => /* @__PURE__ */ React4.createElement("tr", { key: i }, r.map((c, j) => /* @__PURE__ */ React4.createElement("td", { key: j }, /* @__PURE__ */ React4.createElement(Inlines, { nodes: c }))))))));
    default:
      return /* @__PURE__ */ React4.createElement("hr", { className: "ho-md-rule" });
  }
}
function Markdown({ text }) {
  const blocks = React4.useMemo(() => parseBlocks(text || ""), [text]);
  return /* @__PURE__ */ React4.createElement("div", { className: "ho-md" }, blocks.map((b, i) => /* @__PURE__ */ React4.createElement(BlockView, { key: i, b })));
}

// src/desktop/theater/player.ts
import * as React5 from "react";
var LIVE_DELAY_NS = 13e8;
var RATES = [1, 2, 4, 8];
function usePlayer(skewNs, start, limit) {
  const ref = React5.useRef({ live: true, playing: false, rate: 1, at: 0, mark: 0 });
  const bounds = React5.useRef({ skewNs, start, limit });
  bounds.current = { skewNs, start, limit };
  const [, redraw] = React5.useReducer((n) => n + 1, 0);
  return React5.useMemo(() => {
    const t = ref.current;
    const liveNow = () => Date.now() * 1e6 + bounds.current.skewNs - LIVE_DELAY_NS;
    const end = () => bounds.current.limit ?? liveNow();
    const now = () => {
      if (t.live) return liveNow();
      const at = t.playing ? t.at + (performance.now() - t.mark) * 1e6 * t.rate : t.at;
      return Math.min(at, end());
    };
    const set = (patch) => {
      const at = now();
      Object.assign(t, { at, mark: performance.now() }, patch);
      redraw();
    };
    return {
      get live() {
        return t.live;
      },
      get playing() {
        return t.playing;
      },
      get rate() {
        return t.rate;
      },
      now,
      goLive: () => set({ live: true, playing: false, rate: 1 }),
      seek: (at) => set({ live: false, at: Math.max(bounds.current.start, Math.min(at, end())) }),
      play: (from) => set({ live: false, playing: true, ...from == null ? {} : { at: from } }),
      pause: () => set({ live: false, playing: false }),
      setRate: (rate) => set({ rate })
    };
  }, []);
}
function useTick(ms2, on = true) {
  const [, tick] = React5.useReducer((n) => n + 1, 0);
  React5.useEffect(() => {
    if (!on) return;
    const id = setInterval(tick, ms2);
    return () => clearInterval(id);
  }, [ms2, on]);
}

// src/desktop/theater/score.tsx
import * as React6 from "react";
var LANE = 18;
var LANE_GAP = 7;
var AXIS = 20;
var OVERVIEW = 10;
var GUTTER = 148;
var WINDOW_S = 75;
var MIN_WINDOW_S = 16;
var MAX_LEVELS = 3;
var MAX_LANES = 8;
var TONES = ["model", "tool", "wait", "agent", "bad", "done", "idle"];
function readInk(probe) {
  const ink = {};
  for (const el of Array.from(probe.children)) ink[el.dataset.ink] = getComputedStyle(el).color;
  return ink;
}
var STEPS_S = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
function fitText(c, text, width) {
  if (c.measureText(text).width <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = lo + hi + 1 >> 1;
    if (c.measureText(`${text.slice(0, mid)}\u2026`).width <= width) lo = mid;
    else hi = mid - 1;
  }
  return lo > 1 ? `${text.slice(0, lo)}\u2026` : "";
}
var scaleFor = (width) => Math.max(1, width / 1900);
function scoreHeight(stage) {
  const rows = stage.lanes.slice(0, MAX_LANES).reduce((n, l) => n + Math.min(MAX_LEVELS, l.levels), 0);
  return Math.max(2, rows) * (LANE + LANE_GAP) + AXIS + OVERVIEW + 14;
}
function Score({
  stage,
  player,
  limit
}) {
  const canvas = React6.useRef(null);
  const probe = React6.useRef(null);
  const live = React6.useRef(stage);
  live.current = stage;
  const until = React6.useRef(limit);
  until.current = limit;
  const view = React6.useRef({ from: 0, to: 0, turn: "" });
  const [zoom, setZoom] = React6.useState(1);
  const height = scoreHeight(stage) * zoom;
  React6.useEffect(() => {
    const el = canvas.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setZoom(scaleFor(el.getBoundingClientRect().width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  React6.useEffect(() => {
    const el = canvas.current;
    const c = el?.getContext?.("2d");
    if (!el || !c || !probe.current) return;
    let frame = 0;
    let ink = readInk(probe.current);
    let font = getComputedStyle(el).fontFamily;
    let inkAt = 0;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const draw = (at) => {
      frame = requestAnimationFrame(draw);
      const box = el.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      if (!box.width) return;
      if (el.width !== Math.round(box.width * ratio) || el.height !== Math.round(box.height * ratio)) {
        el.width = Math.round(box.width * ratio);
        el.height = Math.round(box.height * ratio);
      }
      if (at - inkAt > 1e3 && probe.current) {
        ink = readInk(probe.current);
        font = getComputedStyle(el).fontFamily;
        inkAt = at;
      }
      const st = live.current;
      const now = Math.min(player.now(), st.end ?? Infinity);
      const k = scaleFor(box.width);
      const W = box.width / k;
      const H = box.height / k;
      c.setTransform(ratio * k, 0, 0, ratio * k, 0, 0);
      c.clearRect(0, 0, W, H);
      if (!st.turnId) return;
      const gutter = W < 720 ? 84 : GUTTER;
      const plot = W - gutter - 16;
      const ran = Math.max(0, (now - st.start) / 1e9);
      const whole = st.end != null && player.live;
      const span = whole ? Math.max(1, ran) : Math.min(WINDOW_S, Math.max(MIN_WINDOW_S, ran * 1.12));
      const to = whole ? now : Math.max(st.start + span * 1e9, now + span * 6e7);
      const from = whole ? st.start : to - span * 1e9;
      const v = view.current;
      if (v.turn !== st.turnId || still || !v.to) Object.assign(v, { from, to, turn: st.turnId });
      else {
        v.from += (from - v.from) * 0.12;
        v.to += (to - v.to) * 0.12;
      }
      const x = (t) => gutter + (t - v.from) / (v.to - v.from) * plot;
      const visible = (v.to - v.from) / 1e9;
      const step = STEPS_S.find((s2) => s2 / visible * plot > 74) ?? 7200;
      const laneBottom = H - OVERVIEW - AXIS - 6;
      c.font = `11px ${font}`;
      c.textBaseline = "middle";
      for (let s2 = Math.max(0, Math.ceil((v.from - st.start) / 1e9 / step) * step); s2 <= (v.to - st.start) / 1e9; s2 += step) {
        const px = Math.round(x(st.start + s2 * 1e9)) + 0.5;
        if (px < gutter) continue;
        c.strokeStyle = ink.line;
        c.beginPath();
        c.moveTo(px, 0);
        c.lineTo(px, laneBottom);
        c.stroke();
        c.fillStyle = ink.dim;
        c.textAlign = "center";
        if (px > gutter + 12 && px < W - 24) c.fillText(stamp(s2 * 1e9), px, laneBottom + AXIS / 2);
      }
      let y = 0;
      const bar = (b, top2, h, label) => {
        if (b.start > now) return;
        const open = b.end == null || b.end > now;
        const left = Math.max(gutter, x(b.start));
        const right = Math.min(W, x(open ? now : b.end));
        if (right < gutter || left > W) return;
        const w = Math.max(2, right - left);
        c.globalAlpha = open ? 1 : b.tone === "model" && !b.image ? 0.5 : 0.82;
        c.fillStyle = ink[b.bad ? "bad" : b.image ? "image" : b.tone];
        c.beginPath();
        c.roundRect(left, top2, w, h, Math.min(4, w / 2));
        c.fill();
        c.globalAlpha = 1;
        if (!label || !b.label || w < 46) return;
        c.fillStyle = ink.page;
        c.textAlign = "left";
        c.fillText(fitText(c, b.label, w - 14), left + 7, top2 + h / 2 + 0.5);
      };
      const shown = st.lanes.slice(0, MAX_LANES);
      for (const lane of shown) {
        const levels = Math.min(MAX_LEVELS, lane.levels);
        c.fillStyle = ink.text;
        c.textAlign = "left";
        c.fillText(fitText(c, lane.label, gutter - 18), 0, y + LANE / 2 + 0.5);
        for (const b of lane.bars) if (b.level < levels) bar(b, y + b.level * (LANE + LANE_GAP), LANE, true);
        y += levels * (LANE + LANE_GAP);
      }
      const top = H - OVERVIEW;
      const last = Math.max(st.start + 1e9, until.current ?? now, now);
      const ox = (t) => gutter + (t - st.start) / (last - st.start) * plot;
      c.fillStyle = ink.line;
      c.beginPath();
      c.roundRect(gutter, top, plot, OVERVIEW, 5);
      c.fill();
      c.save();
      c.clip();
      for (const lane of st.lanes) {
        for (const b of lane.bars) {
          if (b.tone === "model" && !b.bad) continue;
          c.fillStyle = ink[b.bad ? "bad" : b.tone];
          const l = ox(b.start);
          c.fillRect(l, top, Math.max(1.5, ox(Math.min(now, b.end ?? now)) - l), OVERVIEW);
        }
      }
      c.restore();
      if (!whole && v.from > st.start + 1e8) {
        c.strokeStyle = ink.text;
        c.globalAlpha = 0.5;
        c.beginPath();
        c.roundRect(Math.max(gutter, ox(v.from)), top - 2, Math.min(W - 16, ox(v.to)) - Math.max(gutter, ox(v.from)), OVERVIEW + 4, 6);
        c.stroke();
        c.globalAlpha = 1;
      }
      if (!whole) {
        const px = x(now);
        c.strokeStyle = ink.text;
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(px, 0);
        c.lineTo(px, laneBottom + 2);
        c.moveTo(ox(now), top - 3);
        c.lineTo(ox(now), H);
        c.stroke();
        c.lineWidth = 1;
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [player]);
  const timeAt = (e, strip) => {
    const box = canvas.current.getBoundingClientRect();
    const z = scaleFor(box.width);
    const gutter = (box.width < 720 ? 84 : GUTTER) * z;
    const k = Math.max(0, Math.min(1, (e.clientX - box.left - gutter) / (box.width - gutter - 16 * z)));
    const st = live.current;
    const v = view.current;
    const last = Math.max(st.start + 1e9, until.current ?? player.now());
    return strip ? st.start + k * (last - st.start) : Math.max(st.start, v.from + k * (v.to - v.from));
  };
  const onPointerDown = (e) => {
    if (e.button !== 0 || !live.current.turnId) return;
    const box = canvas.current.getBoundingClientRect();
    const strip = e.clientY > box.bottom - (OVERVIEW + 6) * scaleFor(box.width);
    player.pause();
    player.seek(timeAt(e, strip));
    if (!strip) return;
    const move = (ev) => player.seek(timeAt(ev, true));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };
  return /* @__PURE__ */ React6.createElement("div", { className: "ho-th-score" }, /* @__PURE__ */ React6.createElement("span", { ref: probe, className: "ho-th-probe", "aria-hidden": "true" }, [...TONES, "image", "text", "dim", "line", "page"].map((t) => /* @__PURE__ */ React6.createElement("span", { key: t, "data-ink": t }))), /* @__PURE__ */ React6.createElement(
    "canvas",
    {
      ref: canvas,
      className: "ho-th-canvas",
      style: { height },
      role: "img",
      "aria-label": "Timeline of the turn. Press it to go to that moment.",
      onPointerDown
    }
  ));
}

// src/desktop/theater/screen.tsx
import * as React7 from "react";
import { cn as cn4 } from "@hermes/plugin-sdk";
var MAX_LINES = 400;
function Tail({ children, className, stamp: stamp2 }) {
  const ref = React7.useRef(null);
  React7.useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [stamp2]);
  return /* @__PURE__ */ React7.createElement("div", { ref, className, tabIndex: 0, role: "region", "aria-label": "Command output" }, children);
}
function Terminal({ command, output, exit }) {
  const all = output ? output.split("\n") : [];
  const lines = all.slice(-MAX_LINES);
  return /* @__PURE__ */ React7.createElement(Tail, { className: "ho-th-body ho-th-term", stamp: output }, command ? /* @__PURE__ */ React7.createElement("div", { className: "ho-th-cmd" }, command) : null, lines.length ? /* @__PURE__ */ React7.createElement("pre", { className: cn4("ho-th-out", exit ? "ho-th-out-bad" : void 0) }, lines.join("\n")) : null, output === null ? /* @__PURE__ */ React7.createElement("div", { className: "ho-th-wait", "aria-label": "running" }) : output === "" ? /* @__PURE__ */ React7.createElement("div", { className: "ho-th-quiet" }, "No output") : null);
}
function Crew({ crew, player }) {
  const running = crew.some((c) => c.state === "running");
  useTick(200, running);
  const now = player.now();
  return /* @__PURE__ */ React7.createElement("div", { className: "ho-th-body ho-th-crew" }, crew.map((c) => /* @__PURE__ */ React7.createElement("article", { key: c.id, className: "ho-th-member", "data-state": c.state }, /* @__PURE__ */ React7.createElement("h3", { className: "ho-th-member-goal" }, /* @__PURE__ */ React7.createElement("span", { className: "ho-th-crew-no ho-num" }, c.no), c.goal), /* @__PURE__ */ React7.createElement("p", { className: "ho-th-member-doing" }, c.state === "running" ? c.doing || "Thinking" : c.summary || (c.state === "failed" ? "Did not finish" : "Finished")), /* @__PURE__ */ React7.createElement("p", { className: "ho-th-member-meta ho-num" }, clock((c.end ?? now) - c.start), c.steps ? ` \xB7 ${c.steps} step${c.steps === 1 ? "" : "s"}` : ""))));
}
var CHECK_WORD = { completed: "done", in_progress: "in progress", cancelled: "dropped", pending: "to do" };
function ScreenView({ screen, stage, player }) {
  switch (screen.t) {
    case "terminal":
      return /* @__PURE__ */ React7.createElement(Terminal, { ...screen });
    case "code":
      return /* @__PURE__ */ React7.createElement("div", { className: "ho-th-body ho-th-code", tabIndex: 0, role: "region", "aria-label": screen.path || "File" }, screen.lines.slice(0, MAX_LINES).map((l, i) => /* @__PURE__ */ React7.createElement("div", { key: i, className: "ho-th-line" }, /* @__PURE__ */ React7.createElement("span", { className: "ho-th-n" }, l.n), /* @__PURE__ */ React7.createElement("span", { className: "ho-th-src" }, l.text || " "))));
    case "diff":
      return /* @__PURE__ */ React7.createElement("div", { className: "ho-th-body ho-th-code", tabIndex: 0, role: "region", "aria-label": `Changes to ${screen.path || "a file"}` }, screen.lines.slice(0, MAX_LINES).map(
        (l, i) => l.sign === "@" ? i === 0 ? null : /* @__PURE__ */ React7.createElement("div", { key: i, className: "ho-th-hunk" }) : /* @__PURE__ */ React7.createElement("div", { key: i, className: "ho-th-line", "data-sign": l.sign.trim() || void 0 }, /* @__PURE__ */ React7.createElement("span", { className: "ho-th-n" }, l.sign === "-" ? "\u2212" : l.sign), /* @__PURE__ */ React7.createElement("span", { className: "ho-th-src" }, l.text.slice(1) || " "))
      ));
    case "list":
      return /* @__PURE__ */ React7.createElement("ol", { className: "ho-th-body ho-th-list" }, screen.items.slice(0, 60).map((i, n) => /* @__PURE__ */ React7.createElement("li", { key: n }, /* @__PURE__ */ React7.createElement("span", { className: "ho-th-item" }, i.title), i.url ? /* @__PURE__ */ React7.createElement("span", { className: "ho-th-from" }, hostOf(i.url)) : null, i.detail ? /* @__PURE__ */ React7.createElement("span", { className: i.url ? "ho-th-detail" : "ho-th-from" }, i.detail) : null)));
    case "checks":
      return /* @__PURE__ */ React7.createElement("ul", { className: "ho-th-body ho-th-checks" }, screen.items.map((i, n) => /* @__PURE__ */ React7.createElement("li", { key: n, "data-state": i.state }, /* @__PURE__ */ React7.createElement("span", { className: "ho-th-box", role: "img", "aria-label": CHECK_WORD[i.state] ?? i.state }), i.text)));
    case "agents":
      return /* @__PURE__ */ React7.createElement(
        Crew,
        {
          crew: stage.crew.length ? stage.crew : screen.items.map((i, n) => ({
            id: String(n),
            no: n + 1,
            goal: i.goal,
            state: i.status ? "done" : "running",
            start: stage.start,
            end: stage.start,
            doing: null,
            steps: 0,
            summary: i.summary
          })),
          player
        }
      );
    case "ask":
      return /* @__PURE__ */ React7.createElement("div", { className: "ho-th-body ho-th-ask" }, stage.act?.object === screen.question ? null : /* @__PURE__ */ React7.createElement("p", null, screen.question), screen.command ? /* @__PURE__ */ React7.createElement("pre", { className: "ho-th-cmd" }, screen.command) : null, screen.choices.length ? /* @__PURE__ */ React7.createElement("ul", null, screen.choices.map((c, i) => /* @__PURE__ */ React7.createElement("li", { key: i }, c))) : null);
    default:
      return /* @__PURE__ */ React7.createElement("div", { className: "ho-th-body ho-th-prose", tabIndex: 0, role: "region", "aria-label": "Text" }, /* @__PURE__ */ React7.createElement(Markdown, { text: screen.text.slice(0, 12e3) }));
  }
}
var screenPath = (s2) => s2 && (s2.t === "code" || s2.t === "diff") && s2.path ? shortPath(s2.path) : null;

// src/desktop/theater/script.tsx
import * as React8 from "react";
import { cn as cn5 } from "@hermes/plugin-sdk";
var SHOWN = 250;
var STICK = 60;
var plain = (text) => clip(text.replace(/\*\*|`|^#+ |^> /gm, ""), 420) ?? "";
var Line = React8.memo(function Line2({
  step,
  at,
  current,
  goal,
  onPick
}) {
  const words = step.kind === "say" || step.kind === "answer";
  return /* @__PURE__ */ React8.createElement(
    "button",
    {
      type: "button",
      className: cn5("ho-th-step", step.crew && step.kind !== "agent" && "ho-th-step-crew"),
      "data-tone": step.tone,
      "data-open": step.end == null ? "" : void 0,
      "aria-current": current ? "step" : void 0,
      title: goal ? `Subagent: ${goal}` : void 0,
      onClick: () => onPick(words || step.end == null ? step.start : step.end)
    },
    /* @__PURE__ */ React8.createElement("span", { className: "ho-th-step-at ho-num" }, stamp(at)),
    words ? /* @__PURE__ */ React8.createElement("span", { className: "ho-th-step-say" }, plain(step.text || "")) : /* @__PURE__ */ React8.createElement("span", { className: "ho-th-step-act" }, step.crewNo != null && step.kind !== "agent" ? /* @__PURE__ */ React8.createElement("span", { className: "ho-th-crew-no ho-num" }, step.crewNo) : null, step.verb, " ", step.object ? /* @__PURE__ */ React8.createElement("span", { className: step.mono ? "ho-th-mono" : void 0 }, step.object) : null, step.outcome ? /* @__PURE__ */ React8.createElement("span", { className: "ho-th-step-out" }, step.outcome) : null)
  );
});
function Script({ stage, player }) {
  const ref = React8.useRef(null);
  const stuck = React8.useRef(true);
  const count2 = stage.steps.length;
  React8.useEffect(() => {
    const el = ref.current;
    if (el && stuck.current) el.scrollTo?.({ top: el.scrollHeight, behavior: "smooth" });
  }, [count2, stage.turnId]);
  React8.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stuck.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pick = React8.useCallback(
    (t) => {
      player.pause();
      player.seek(t + 1);
    },
    [player]
  );
  const goals = new Map(stage.crew.map((c) => [c.id, c.goal]));
  const first2 = Math.max(0, count2 - SHOWN);
  return /* @__PURE__ */ React8.createElement(
    "div",
    {
      ref,
      className: "ho-th-script",
      role: "group",
      "aria-label": "The turn so far",
      onScroll: (e) => {
        const el = e.currentTarget;
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK;
      }
    },
    first2 ? /* @__PURE__ */ React8.createElement("p", { className: "ho-th-earlier" }, first2, " earlier steps") : null,
    stage.steps.slice(first2).map((s2, i) => /* @__PURE__ */ React8.createElement(
      Line,
      {
        key: `${s2.id}-${s2.kind}`,
        step: s2,
        at: s2.start - stage.start,
        current: first2 + i === count2 - 1,
        goal: s2.crew && s2.kind !== "agent" ? goals.get(s2.crew) ?? null : null,
        onPick: pick
      }
    ))
  );
}

// src/desktop/theater/tape.ts
import { useQuery as useQuery2 } from "@hermes/plugin-sdk";
var POLL_MS = 700;
var IDLE_MS = 2500;
var PAGE = 600;
var KEEP = 12;
var tapes = /* @__PURE__ */ new Map();
function lostSpans(before, open, done, nowNs) {
  const gone = before.filter((s2) => !done.has(s2.span_id) && !open.some((o) => o.span_id === s2.span_id));
  if (!gone.some((s2) => s2.name === SPAN_TURN)) return [];
  return gone.map((s2) => ({ ...s2, open: false, lost: true, end_time_unix_nano: nowNs, status: "UNSET" }));
}
async function pull(key, traceId) {
  const tape = tapes.get(key) ?? { cursor: 0, done: /* @__PURE__ */ new Map(), open: [] };
  tapes.delete(key);
  tapes.set(key, tape);
  while (tapes.size > KEEP) tapes.delete(tapes.keys().next().value);
  let r = await client.theater(traceId, tape.cursor);
  for (; ; ) {
    for (const s2 of r.spans) tape.done.set(s2.span_id, s2);
    const more = r.cursor > tape.cursor && r.spans.length >= PAGE;
    tape.cursor = Math.max(tape.cursor, r.cursor);
    if (!more) break;
    r = await client.theater(traceId, tape.cursor);
  }
  const open = r.open.filter((s2) => !tape.done.has(s2.span_id));
  for (const s2 of lostSpans(tape.open, open, tape.done, r.now_ns)) tape.done.set(s2.span_id, s2);
  tape.open = open;
  return { traceId, spans: [...tape.done.values(), ...open], running: open.length > 0, skewNs: r.now_ns - Date.now() * 1e6 };
}
function useReel(traceId) {
  const scope = useScope();
  const key = [...scope, traceId].join("\0");
  return useQuery2({
    queryKey: [...scope, "theater", traceId],
    queryFn: () => pull(key, traceId),
    enabled: !!traceId,
    refetchInterval: (q) => q.state.data && !q.state.data.running ? IDLE_MS : POLL_MS,
    staleTime: 0,
    retry: 1
  });
}
function useChannels(everyMs = 1e3, enabled = true) {
  const scope = useScope();
  return useQuery2({
    queryKey: [...scope, "theater-now"],
    queryFn: async () => {
      const r = await client.localNow();
      return { live: r.live, channels: channelsOf(r.open, r.now_ns), nowNs: r.now_ns };
    },
    enabled,
    refetchInterval: everyMs,
    staleTime: 0,
    retry: 1
  });
}

// src/desktop/theater/index.tsx
var LOOK_MS = 100;
var QUIET_MS = 3e3;
var NO_SPANS = [];
function useStage(spans, player) {
  const [, redraw] = React9.useReducer((n) => n + 1, 0);
  const seen = React9.useRef("");
  const keyAt = (t) => `${momentOf(spans, t)}:${Math.floor(t / 1e9)}`;
  React9.useEffect(() => {
    const id = setInterval(() => {
      if (keyAt(player.now()) !== seen.current) redraw();
    }, LOOK_MS);
    return () => clearInterval(id);
  });
  const now = player.now();
  const key = keyAt(now);
  seen.current = key;
  return React9.useMemo(() => stageAt(spans, now), [spans, key]);
}
function Since({ from, to, player }) {
  useTick(100, to == null);
  return /* @__PURE__ */ React9.createElement("span", { className: "ho-num" }, clock((to ?? player.now()) - from));
}
var STATUS = {
  idle: "",
  thinking: "Thinking",
  tool: "Working",
  waiting: "Waiting for a person",
  delegating: "Delegating",
  done: "Finished in",
  failed: "Did not finish, after",
  stopped: "Stopped after"
};
function Act({ stage, player }) {
  const { act, focus, state } = stage;
  const over = stage.end != null;
  const answer = over && focus?.kind === "answer" ? focus.text : null;
  const opening = !over && !act && !stage.voice;
  const lost = state === "stopped" && stage.headline.verb === "Stopped reporting";
  const verb = state === "delegating" ? stage.headline.verb : act?.verb;
  const path = screenPath(focus?.screen ?? null);
  const caption = focus && act && focus.id !== act.id && !over ? [focus.verb, focus.object].filter(Boolean).join(" ") : path && !(act?.object || "").endsWith(path) ? path : null;
  return /* @__PURE__ */ React9.createElement("section", { className: "ho-th-act", "aria-live": "off" }, /* @__PURE__ */ React9.createElement("p", { className: "ho-th-status" }, /* @__PURE__ */ React9.createElement("span", { className: "ho-th-status-word" }, state === "thinking" ? stage.headline.verb : lost ? "Stopped reporting after" : STATUS[state]), " ", /* @__PURE__ */ React9.createElement(Since, { from: over ? stage.start : stage.headline.since, to: stage.end, player }), stage.also.length ? /* @__PURE__ */ React9.createElement("span", { className: "ho-th-also" }, "also ", stage.also.join(", ")) : null), opening ? /* @__PURE__ */ React9.createElement("h2", { key: "opening", className: "ho-th-opening" }, clip(stage.prompt, 420) || "A turn has started") : answer ? null : /* @__PURE__ */ React9.createElement("h2", { key: act?.id ?? "act", className: "ho-th-sentence", "data-bad": act?.bad ? "" : void 0 }, over && state !== "done" && stage.headline.object ? stage.headline.object : /* @__PURE__ */ React9.createElement(React9.Fragment, null, verb, " ", act?.object && state !== "delegating" ? /* @__PURE__ */ React9.createElement("span", { className: act.mono ? "ho-th-mono" : void 0 }, clip(act.object, 180)) : null, act?.outcome ? /* @__PURE__ */ React9.createElement("span", { className: "ho-th-outcome", "data-long": act.outcome.length > 36 ? "" : void 0 }, act.outcome) : null)), lost ? /* @__PURE__ */ React9.createElement("p", { className: "ho-th-voice" }, "The process that ran this turn went away before the turn ended. This is what it had recorded.") : null, stage.voice && !over ? /* @__PURE__ */ React9.createElement("div", { key: stage.voice, className: "ho-th-voice" }, /* @__PURE__ */ React9.createElement(Markdown, { text: clip(stage.voice.split(/\n{2,}/)[0], 420) || "" })) : null, answer ? /* @__PURE__ */ React9.createElement("div", { key: "answer", className: "ho-th-answer", tabIndex: 0, role: "region", "aria-label": "The answer" }, /* @__PURE__ */ React9.createElement(Markdown, { text: answer.slice(0, 2e4) })) : focus?.screen ? /* @__PURE__ */ React9.createElement("div", { key: `${focus.id}-${focus.screen.t}`, className: "ho-th-screen", "data-kind": focus.screen.t }, caption ? /* @__PURE__ */ React9.createElement("p", { className: "ho-th-caption" }, caption) : null, /* @__PURE__ */ React9.createElement(ScreenView, { screen: focus.screen, stage, player })) : focus?.kind === "error" && focus.text ? /* @__PURE__ */ React9.createElement("div", { key: focus.id, className: "ho-th-screen" }, /* @__PURE__ */ React9.createElement("pre", { className: "ho-th-body ho-th-out ho-th-out-bad" }, focus.text)) : /* @__PURE__ */ React9.createElement("div", { className: "ho-th-empty" }));
}
var PART = [
  ["model", "model"],
  ["tool", "tools"],
  ["agent", "subagents"],
  ["wait", "waiting"],
  ["other", "other"]
];
function Figures({ stage, player }) {
  const f = stage.figures;
  const total = Object.values(stage.split).reduce((a, b) => a + b, 0) || 1;
  const parts2 = PART.map(([key, label]) => ({ key, label, pct: stage.split[key] / total * 100 })).filter((p) => p.pct >= 1);
  const item = (label, value2, tone) => /* @__PURE__ */ React9.createElement("div", { className: "ho-th-fig", "data-tone": tone }, /* @__PURE__ */ React9.createElement("dd", { className: "ho-num" }, value2), /* @__PURE__ */ React9.createElement("dt", null, label));
  return /* @__PURE__ */ React9.createElement("dl", { className: "ho-th-figs" }, item("elapsed", /* @__PURE__ */ React9.createElement(Since, { from: stage.start, to: stage.end, player })), item("model calls", f.calls), item("tool calls", f.tools), f.errors ? item(f.errors === 1 ? "error" : "errors", f.errors, "bad") : null, f.tokens != null ? item("tokens", fmtTokens(f.tokens)) : null, f.context != null ? item("in context", fmtTokens(f.context)) : null, f.cost != null ? item("cost", fmtCost(f.cost)) : null, /* @__PURE__ */ React9.createElement("div", { className: "ho-th-split", role: "img", "aria-label": `Time: ${parts2.map((p) => `${p.label} ${Math.round(p.pct)}%`).join(", ")}` }, /* @__PURE__ */ React9.createElement("span", { className: "ho-th-split-bar" }, parts2.map((p) => /* @__PURE__ */ React9.createElement("span", { key: p.key, "data-tone": p.key, style: { width: `${p.pct}%` } }))), /* @__PURE__ */ React9.createElement("span", { className: "ho-th-split-key" }, parts2.map((p) => /* @__PURE__ */ React9.createElement("span", { key: p.key, "data-tone": p.key }, p.label, " ", Math.round(p.pct), "%")))));
}
function Transport({ stage, player }) {
  const over = stage.end != null;
  if (player.live && !over)
    return /* @__PURE__ */ React9.createElement("p", { className: "ho-th-live" }, /* @__PURE__ */ React9.createElement("span", { className: "ho-th-live-dot", "aria-hidden": "true" }), "Live");
  if (player.live)
    return /* @__PURE__ */ React9.createElement("button", { type: "button", className: "ho-th-btn", onClick: () => player.play(stage.start) }, /* @__PURE__ */ React9.createElement(Codicon4, { name: "debug-restart" }), " Replay");
  return /* @__PURE__ */ React9.createElement("div", { className: "ho-th-transport", role: "group", "aria-label": "Replay" }, /* @__PURE__ */ React9.createElement("button", { type: "button", className: "ho-th-btn", onClick: () => player.playing ? player.pause() : player.play(over ? stage.start : void 0) }, /* @__PURE__ */ React9.createElement(Codicon4, { name: player.playing && !over ? "debug-pause" : "play" }), " ", player.playing && !over ? "Pause" : "Play"), /* @__PURE__ */ React9.createElement("span", { className: "ho-th-rates", role: "group", "aria-label": "Speed" }, RATES.map((r) => /* @__PURE__ */ React9.createElement("button", { key: r, type: "button", className: "ho-th-rate ho-num", "aria-pressed": player.rate === r, onClick: () => player.setRate(r) }, r, "\xD7"))), /* @__PURE__ */ React9.createElement("button", { type: "button", className: "ho-th-btn", onClick: player.goLive }, /* @__PURE__ */ React9.createElement(Codicon4, { name: "debug-continue" }), " Back to now"));
}
function Channels({ channels, current, nowNs }) {
  if (channels.length < 2) return null;
  return /* @__PURE__ */ React9.createElement("nav", { className: "ho-th-channels", "aria-label": "Turns running now" }, channels.slice(0, 8).map((c) => /* @__PURE__ */ React9.createElement(
    "button",
    {
      key: c.traceId,
      type: "button",
      className: "ho-th-channel",
      "data-tone": c.tone,
      "aria-pressed": c.traceId === current,
      onClick: () => watch(c.traceId)
    },
    /* @__PURE__ */ React9.createElement("span", { className: "ho-th-channel-prompt" }, clip(c.prompt, 90) || "A turn"),
    /* @__PURE__ */ React9.createElement("span", { className: "ho-th-channel-doing" }, /* @__PURE__ */ React9.createElement("span", { className: "ho-num" }, clock(nowNs - c.start)), " ", clip(c.doing, 80))
  )));
}
function useFullScreen(ref) {
  const [full, setFull] = React9.useState(false);
  React9.useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement && document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, [ref]);
  const toggle = React9.useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void ref.current?.requestFullscreen?.().catch(() => {
    });
  }, [ref]);
  return [full, toggle];
}
function useQuiet(on) {
  const [quiet, setQuiet] = React9.useState(false);
  React9.useEffect(() => {
    if (!on) return setQuiet(false);
    let id;
    const wake = () => {
      setQuiet(false);
      clearTimeout(id);
      id = setTimeout(() => setQuiet(true), QUIET_MS);
    };
    wake();
    const events = ["pointermove", "pointerdown", "keydown"];
    for (const e of events) window.addEventListener(e, wake);
    return () => {
      clearTimeout(id);
      for (const e of events) window.removeEventListener(e, wake);
    };
  }, [on]);
  return quiet;
}
function Theater() {
  const root = React9.useRef(null);
  const status2 = useLiveStatus();
  const off = status2.data?.live === false;
  const target = useValue5($watch);
  const now = useChannels(1e3, !off);
  const prefs = useValue5($prefs);
  const [ended, setEnded] = React9.useState(false);
  const recent = useRecentTurns(!off && (!target.traceId || ended), 24 * 7);
  const turns = React9.useMemo(
    () => (recent.data || []).filter((t) => !t.background && !hidesMcp(prefs, t.rootName, t.error) && t.rootKind !== "other"),
    [recent.data, prefs]
  );
  const last = turns[0]?.traceId ?? null;
  const channels = now.data?.channels ?? [];
  const traceId = target.traceId ?? channels[0]?.traceId ?? (now.data ? last : null);
  const reel = useReel(traceId);
  const held2 = React9.useRef(null);
  if (reel.data?.spans.length) held2.current = reel.data;
  const spans = traceId && held2.current?.spans || NO_SPANS;
  const bounds = React9.useMemo(() => {
    const st = stageAt(spans, Infinity);
    return { start: st.start, end: reel.data?.running ? null : st.end };
  }, [spans, reel.data?.running]);
  const player = usePlayer(reel.data?.skewNs ?? 0, bounds.start, bounds.end);
  const stage = useStage(spans, player);
  const [full, toggleFull] = useFullScreen(root);
  const quiet = useQuiet(full);
  const session = stage.session;
  React9.useEffect(() => {
    setEnded(bounds.end != null);
    if (!player.live || !now.data) return;
    const arrived = spans[0]?.trace_id === traceId;
    const next = nextWatch(
      traceId ? { traceId, session: arrived ? session : null, endedAt: arrived ? bounds.end : null } : null,
      now.data.channels.filter((c) => c.traceId === traceId || c.start < player.now()),
      now.data.nowNs,
      target.pinned,
      (arrived ? turns : []).map((t) => ({ traceId: t.traceId, session: t.session, start: t.startNs }))
    );
    if (next && next !== target.traceId) $watch.set({ traceId: next, pinned: target.pinned, replay: false });
  }, [now.data, turns, spans, traceId, session, bounds.end, player, player.live, target]);
  React9.useEffect(() => {
    if (target.replay && bounds.end != null && spans.length) {
      $watch.set({ ...target, replay: false });
      player.play(bounds.start);
    }
  }, [target, bounds, spans, player]);
  const shown = React9.useRef(traceId);
  React9.useEffect(() => {
    if (shown.current !== traceId && !target.replay) player.goLive();
    shown.current = traceId;
  }, [traceId, target.replay, player]);
  const keys = React9.useRef(() => {
  });
  keys.current = (e) => {
    const on = e.target;
    if (e.metaKey || e.ctrlKey || e.altKey || on && /^(INPUT|TEXTAREA|SELECT)$/.test(on.tagName)) return;
    const jump = (d) => {
      const at = player.now();
      const all = beats(stageAt(spans, bounds.end ?? at));
      const to = d > 0 ? all.find((b) => b > at + 1e6) : [...all].reverse().find((b) => b < at - 4e8);
      player.pause();
      player.seek((to ?? (d > 0 ? bounds.end ?? at : bounds.start)) + 1);
    };
    const toggle = () => {
      if (player.playing || player.live && stage.end == null) player.pause();
      else player.play(stage.end != null ? stage.start : void 0);
    };
    if (e.key === "Escape") {
      if (!full) leaveTheater();
    } else if (e.key === "f") toggleFull();
    else if (e.key === "l") player.goLive();
    else if (e.key === "ArrowLeft") jump(-1);
    else if (e.key === "ArrowRight") jump(1);
    else if (e.key === " " && on?.tagName !== "BUTTON") toggle();
    else return;
    e.preventDefault();
  };
  React9.useEffect(() => {
    const on = (e) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const error = fault(reel.error) || fault(now.error);
  const who = [
    stage.trigger === "user" || !stage.trigger ? null : stage.trigger.replace(/_/g, " "),
    stage.model,
    stage.turnNumber != null ? `turn ${stage.turnNumber}` : null
  ].filter(Boolean);
  const opening = stage.end == null && !stage.act && !stage.voice;
  return /* @__PURE__ */ React9.createElement(
    "div",
    {
      ref: root,
      className: "ho-theater",
      "data-tone": stage.tone,
      "data-state": stage.state,
      "data-quiet": quiet ? "" : void 0,
      "data-full": full ? "" : void 0
    },
    /* @__PURE__ */ React9.createElement("div", { className: "ho-th-light", "aria-hidden": "true" }),
    /* @__PURE__ */ React9.createElement("header", { className: "ho-th-top" }, /* @__PURE__ */ React9.createElement("p", { className: "ho-th-prompt", title: stage.prompt || void 0, "data-hidden": opening || !stage.turnId ? "" : void 0 }, clip(stage.prompt, 260)), /* @__PURE__ */ React9.createElement("p", { className: "ho-th-who" }, who.join("  \xB7  ")), /* @__PURE__ */ React9.createElement("div", { className: "ho-th-actions" }, target.pinned ? /* @__PURE__ */ React9.createElement(
      "button",
      {
        type: "button",
        className: "ho-th-btn",
        title: "Go to whichever turn runs next, in any chat",
        onClick: () => $watch.set({ ...target, pinned: false })
      },
      /* @__PURE__ */ React9.createElement(Codicon4, { name: "pinned" }),
      " This chat only"
    ) : null, /* @__PURE__ */ React9.createElement(
      IconButton,
      {
        codicon: full ? "screen-normal" : "screen-full",
        label: full ? "Leave full screen (F)" : "Full screen (F)",
        active: full,
        onClick: toggleFull
      }
    ), /* @__PURE__ */ React9.createElement(IconButton, { codicon: "close", label: "Leave the theater (Esc)", onClick: leaveTheater }))),
    off ? /* @__PURE__ */ React9.createElement(Blank, { title: "The local store is off" }, "The theater reads the turns as the local store records them. Set local_store.enabled: true in hermes_otel.yaml, then run a turn.") : error && !spans.length ? /* @__PURE__ */ React9.createElement(Fault, { error, onRetry: () => void reel.refetch() }) : !stage.turnId ? traceId || !now.data || recent.isLoading ? /* @__PURE__ */ React9.createElement(Busy, null) : /* @__PURE__ */ React9.createElement("div", { className: "ho-th-vacant" }, /* @__PURE__ */ React9.createElement("h2", { className: "ho-th-opening" }, "Nothing is running"), /* @__PURE__ */ React9.createElement("p", null, "Send a message in any chat, from any platform. The turn comes on stage as soon as it starts.")) : /* @__PURE__ */ React9.createElement(React9.Fragment, null, /* @__PURE__ */ React9.createElement(Channels, { channels, current: traceId, nowNs: now.data?.nowNs ?? 0 }), /* @__PURE__ */ React9.createElement("div", { className: "ho-th-main", key: stage.turnId }, /* @__PURE__ */ React9.createElement(Act, { stage, player }), /* @__PURE__ */ React9.createElement(Script, { stage, player })), /* @__PURE__ */ React9.createElement("footer", { className: cn6("ho-th-foot", !player.live && "ho-th-foot-replay") }, /* @__PURE__ */ React9.createElement("div", { className: "ho-th-row" }, /* @__PURE__ */ React9.createElement(Figures, { stage, player }), /* @__PURE__ */ React9.createElement(Transport, { stage, player })), /* @__PURE__ */ React9.createElement(Score, { stage, player, limit: bounds.end })))
  );
}

// src/desktop/views/about.tsx
import * as React11 from "react";
import { useQuery as useQuery3 } from "@hermes/plugin-sdk";

// src/core/about.ts
var SIGNALS = ["traces", "metrics", "logs"];
function writtenText(d) {
  const s2 = SIGNALS.filter((x) => d.signals[x]?.written);
  return s2.length ? s2.join(", ") : "nothing";
}
function readableText(d) {
  const s2 = SIGNALS.filter((x) => d.signals[x]?.readable);
  return s2.length ? s2.join(", ") : "nothing";
}
function modeText(mode) {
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
function sizeText(bytes) {
  if (bytes == null) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function rowsText(d) {
  if (!d.rows || d.rows.traces == null) return null;
  return `${d.rows.traces} spans, ${d.rows.metrics ?? 0} metrics, ${d.rows.logs ?? 0} logs`;
}
function versionRows(r) {
  const v = r.versions;
  return [
    { label: "hermes-otel", value: v.plugin },
    { label: "Hermes", value: v.hermes },
    { label: "OpenTelemetry SDK", value: v.opentelemetry_sdk },
    { label: "Semantic conventions package", value: v.opentelemetry_semconv },
    { label: "Newest semconv schema known", value: v.semconv_schema_url },
    { label: "Python", value: v.python }
  ];
}

// src/desktop/setup/text.tsx
import * as React10 from "react";
import { CopyButton as CopyButton2, Tip as Tip2, cn as cn7 } from "@hermes/plugin-sdk";

// src/core/settings-lib.ts
var SIGNALS2 = ["traces", "metrics", "logs"];
function signalPill(signal, s2, typeName) {
  const how = s2.configured === "auto" ? "by default" : `${signal}: ${s2.configured === "on"} in the config file`;
  if (s2.exported && s2.supported) {
    return { label: `${signal} on`, cls: "on", title: `${typeName} accepts OTLP ${signal}; exported (${how})` };
  }
  if (s2.exported) {
    return {
      label: `${signal} forced`,
      cls: "forced",
      title: `${typeName} does not accept OTLP ${signal}, but the entry sets ${signal}: true; exports fail unless a collector fronts it`
    };
  }
  if (s2.supported) {
    return { label: `${signal} off`, cls: "off", title: `${typeName} accepts OTLP ${signal}; not exported (${how})` };
  }
  return { label: `${signal} n/a`, cls: "na", title: `${typeName} does not accept OTLP ${signal}; not exported` };
}
function showTypeBadge(b) {
  const n = b.name.toLowerCase();
  return n !== b.type.toLowerCase() && n !== b.display_type.toLowerCase();
}
var DOCS_BASE = "https://briancaffey.github.io/hermes-otel";
function renderDescription(desc) {
  const out = [];
  const re = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let m;
  while (m = re.exec(desc)) {
    if (m.index > last) out.push({ t: "text", v: desc.slice(last, m.index) });
    if (m[1] != null) out.push({ t: "code", v: m[1] });
    else out.push({ t: "link", v: m[2], href: m[3].startsWith("/") ? DOCS_BASE + m[3] : m[3] });
    last = m.index + m[0].length;
  }
  if (last < desc.length) out.push({ t: "text", v: desc.slice(last) });
  return out;
}
function fmtSettingValue(f) {
  const v = f.value;
  if (v == null) return "unset";
  if (f.kind === "bool") return v ? "true" : "false";
  if (f.kind === "backends") {
    const n = Array.isArray(v) ? v.length : 0;
    return n === 1 ? "1 backend" : `${n} backends`;
  }
  if (f.kind === "map") {
    return Object.entries(v).map(([k, x]) => `${k}=${x}`).join(", ");
  }
  return String(v);
}
function filterFields(fields, opts) {
  const q = (opts.query || "").trim().toLowerCase();
  return fields.filter((f) => {
    if (opts.changedOnly && !f.changed && !f.env_invalid && !f.file_invalid) return false;
    if (!q) return true;
    const hay = [f.key, f.group, f.description, fmtSettingValue(f), f.env_var || "", f.source].join(" ").toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
}
function groupFields(fields, groups) {
  const order = groups.length ? groups : Array.from(new Set(fields.map((f) => f.group)));
  return order.map((g) => ({ group: g, fields: fields.filter((f) => f.group === g) })).filter((g) => g.fields.length > 0);
}
function pathSourceLabel(ps) {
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
var ENV_GROUP_LABELS = {
  override: "Setting overrides (HERMES_OTEL_*)",
  plugin: "Plugin",
  hermes: "Hermes",
  backend: "Backends: single-backend mode and credential fallbacks",
  otel: "OpenTelemetry SDK",
  other: "Other OTEL_* / HERMES_OTEL_* variables set here"
};
var ENV_GROUP_ORDER = ["override", "plugin", "hermes", "backend", "otel", "other"];
function groupEnv(env, showUnset, query = "") {
  const seen = /* @__PURE__ */ new Set();
  const q = query.trim().toLowerCase();
  const matches = (e) => !q || [e.name, e.description, e.value || "", e.maps_to || ""].join(" ").toLowerCase().includes(q);
  const groups = [...ENV_GROUP_ORDER, ...env.map((e) => e.group).filter((g) => !ENV_GROUP_ORDER.includes(g))];
  return groups.filter((g) => seen.has(g) ? false : (seen.add(g), true)).map((g) => ({
    group: g,
    label: ENV_GROUP_LABELS[g] || g,
    entries: env.filter((e) => e.group === g && (showUnset || e.set) && matches(e))
  })).filter((g) => g.entries.length > 0);
}
function envCounts(env) {
  return { set: env.filter((e) => e.set).length, known: env.length };
}
function sourceNote(f) {
  if (f.env_invalid && f.env_var) return `${f.env_var}=${f.env_raw} is not a valid ${f.kind}; ignored`;
  if (f.derived_from && f.derived_from.length) return `follows ${f.derived_from.join(", ")}`;
  if (f.file_invalid) return `file value "${f.file_value}" is not a valid ${f.kind}; ignored`;
  if (f.source === "env" && f.file_value != null) return `overrides the file's ${fmtSettingValue({ kind: f.kind, value: f.file_value })}`;
  if (f.source === "env" && f.env_var) return `from ${f.env_var}`;
  return null;
}
var REPO_URL = "https://github.com/briancaffey/hermes-otel";
var SOURCE_TITLES = {
  env: "set by a HERMES_OTEL_* environment variable",
  file: "set in the config file",
  default: "the built-in default"
};
function displayValue(f) {
  const v = f.value;
  if (v == null) return null;
  if (f.kind === "bool") return v ? "on" : "off";
  if (f.kind === "backends") return `${Array.isArray(v) ? v.length : 0} configured`;
  return String(v);
}
function defaultHint(f) {
  if (!f.changed || f.kind === "backends" || f.kind === "map") return null;
  return `default ${displayValue({ kind: f.kind, value: f.default }) ?? "unset"}`;
}
function reportBackends(r) {
  return r?.fields.find((f) => f.key === "backends")?.value || [];
}
function fieldValue(r, key) {
  return r.fields.find((f) => f.key === key)?.value;
}
function invalidEnvNotes(fields) {
  const out = {};
  for (const f of fields) if (f.env_invalid && f.env_var) out[f.env_var] = `not a valid ${f.kind}; ignored`;
  return out;
}
function matchingLineCount(text, query) {
  const q = query.trim().toLowerCase();
  return q ? text.split("\n").filter((l) => l.toLowerCase().includes(q)).length : 0;
}
function configFileWarnings(c) {
  const out = [];
  if (c.path && !c.exists) out.push("file does not exist; defaults and environment variables apply");
  if (c.exists && !c.parse_ok) out.push("file could not be parsed; defaults and environment variables apply");
  return out;
}
function editablePath(c) {
  return c.path || c.durable_path;
}
function backendEndpoint(b) {
  const v = b.fields.endpoint ?? b.fields.base_url;
  return v == null || v === "" ? null : String(v);
}
function exportedSignals(b) {
  return SIGNALS2.filter((s2) => b.signals[s2]?.exported);
}
function setupSummary(r) {
  const backends = reportBackends(r);
  const bool = (key) => {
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
    capture: r.capture_summary || null
  };
}
function setupProblems(r) {
  const out = [];
  const c = r.config;
  const path = editablePath(c);
  const enabled = r.fields.find((f) => f.key === "enabled");
  if (enabled && enabled.value === false) {
    out.push({
      id: "disabled",
      level: "bad",
      title: "The plugin is switched off: no hooks run and nothing is exported",
      fix: enabled.source === "env" && enabled.env_var ? `Unset ${enabled.env_var} or set it to true, then restart the gateway.` : `Set enabled: true in ${path}, then restart the gateway.`,
      subject: "enabled"
    });
  }
  if (c.exists && !c.parse_ok) {
    out.push({
      id: "parse",
      level: "bad",
      title: "The config file could not be parsed",
      fix: `Fix the YAML in ${c.path}; until then defaults and environment variables apply.`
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
        subject: b.name
      });
    }
    for (const sig of SIGNALS2) {
      const st = b.signals[sig];
      if (st && st.exported && !st.supported) {
        out.push({
          id: `forced-${b.name}-${sig}`,
          level: "warn",
          title: `${b.name}: ${signalPill(sig, st, b.display_type).title}`,
          fix: null,
          subject: b.name
        });
      }
    }
    if (!exportedSignals(b).length && !SIGNALS2.some((s2) => b.signals[s2]?.readable)) {
      out.push({
        id: `silent-${b.name}`,
        level: "warn",
        title: `${b.name} receives no signal`,
        fix: "Every signal is off or not accepted by this type; switch one on in the entry or remove it.",
        subject: b.name
      });
    }
  }
  if (c.path && !c.exists) {
    out.push({
      id: "missing",
      level: "warn",
      title: `${c.path} does not exist`,
      fix: "Defaults and environment variables apply. Create the file to change settings."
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
      subject: u.key
    });
  }
  if (c.deprecated_keys?.length) {
    out.push({
      id: "deprecated",
      level: "warn",
      title: `Deprecated spelling: ${c.deprecated_keys.map((k) => k.key).join(", ")}`,
      fix: "The logs: block is the preferred form; see the logs configuration page."
    });
  }
  (r.env_notices || []).forEach((n, i) => out.push({ id: `notice-${i}`, level: "warn", title: n, fix: null }));
  return out.sort((a, b) => a.level === b.level ? 0 : a.level === "bad" ? -1 : 1);
}
function setupSections(r) {
  const groups = groupFields(r.fields, r.groups).filter((g) => g.group !== "Backends");
  return [
    { id: "overview", label: "Overview" },
    { id: "backends", label: "Backends", count: reportBackends(r).length },
    ...groups.map((g) => ({ id: `group:${g.group}`, label: g.group, count: g.fields.length })),
    { id: "file", label: "Config file" },
    { id: "env", label: "Environment", count: envCounts(r.env).set }
  ];
}

// src/desktop/setup/text.tsx
function ExternalLink({ href, children }) {
  return /* @__PURE__ */ React10.createElement("button", { type: "button", className: "ho-link", onClick: () => openExternal(href) }, children);
}
function DocsLink({ path, children }) {
  return /* @__PURE__ */ React10.createElement(ExternalLink, { href: DOCS_BASE + path }, children);
}
function Description({ text }) {
  return /* @__PURE__ */ React10.createElement(React10.Fragment, null, renderDescription(text).map(
    (tok, i) => tok.t === "code" ? /* @__PURE__ */ React10.createElement("code", { key: i, className: "ho-code" }, tok.v) : tok.t === "link" && tok.href ? /* @__PURE__ */ React10.createElement(ExternalLink, { key: i, href: tok.href }, tok.v) : /* @__PURE__ */ React10.createElement(React10.Fragment, { key: i }, tok.v)
  ));
}
function Origin({ source, children }) {
  const title = SOURCE_TITLES[source];
  const fromEnv = source === "env";
  const label = /* @__PURE__ */ React10.createElement("span", { className: cn7("ho-origin", fromEnv && "ho-origin-env") }, children ?? source);
  return title ? /* @__PURE__ */ React10.createElement(Tip2, { label: title }, label) : label;
}
function Copyable({ value: value2, label }) {
  return /* @__PURE__ */ React10.createElement("span", { className: "ho-copyable" }, /* @__PURE__ */ React10.createElement("span", { className: "ho-mono" }, value2), /* @__PURE__ */ React10.createElement(CopyButton2, { text: value2, appearance: "inline", label: label || "Copy" }));
}

// src/desktop/views/about.tsx
function versionFacts(r) {
  const items = versionRows(r).map((v) => ({ label: v.label, value: v.value ?? "not reported", wide: !!v.value?.startsWith("http") }));
  return [...items.filter((i) => !i.wide), ...items.filter((i) => i.wide)];
}
function DestinationRow({ d }) {
  const detail = [rowsText(d), sizeText(d.size_bytes)].filter(Boolean).join(" \xB7 ");
  return /* @__PURE__ */ React11.createElement("tr", null, /* @__PURE__ */ React11.createElement("td", null, /* @__PURE__ */ React11.createElement("div", null, d.name || d.type), /* @__PURE__ */ React11.createElement("div", { className: "ho-muted" }, d.kind === "local_store" ? "this machine" : d.name && d.name !== d.type ? d.type : "", d.origin === "relay" ? " \xB7 from NeMo Relay" : "")), /* @__PURE__ */ React11.createElement("td", null, d.enabled ? modeText(d.mode) : "off"), /* @__PURE__ */ React11.createElement("td", null, writtenText(d)), /* @__PURE__ */ React11.createElement("td", null, readableText(d)), /* @__PURE__ */ React11.createElement("td", { className: "ho-about-path" }, d.path ? /* @__PURE__ */ React11.createElement(Copyable, { value: d.path, label: "Copy" }) : /* @__PURE__ */ React11.createElement("span", { className: "ho-muted" }, "none"), detail ? /* @__PURE__ */ React11.createElement("div", { className: "ho-muted" }, detail) : null, d.note || d.error ? /* @__PURE__ */ React11.createElement("div", { className: "ho-tone-warn" }, d.note || d.error) : null));
}
function Content({ r }) {
  return /* @__PURE__ */ React11.createElement(React11.Fragment, null, /* @__PURE__ */ React11.createElement(Section, { title: "Versions" }, /* @__PURE__ */ React11.createElement(Facts, { items: versionFacts(r) })), /* @__PURE__ */ React11.createElement(Section, { title: "Destinations", hint: `mode: ${modeText(r.mode)}` }, r.destinations.length ? /* @__PURE__ */ React11.createElement("table", { className: "ho-insp-table ho-about-table" }, /* @__PURE__ */ React11.createElement("thead", null, /* @__PURE__ */ React11.createElement("tr", null, /* @__PURE__ */ React11.createElement("th", null, "Destination"), /* @__PURE__ */ React11.createElement("th", null, "Mode"), /* @__PURE__ */ React11.createElement("th", null, "Written"), /* @__PURE__ */ React11.createElement("th", null, "Read"), /* @__PURE__ */ React11.createElement("th", null, "Path or endpoint"))), /* @__PURE__ */ React11.createElement("tbody", null, r.destinations.map((d, i) => /* @__PURE__ */ React11.createElement(DestinationRow, { key: `${d.kind}-${d.name}-${i}`, d })))) : /* @__PURE__ */ React11.createElement(Blank, { title: "No destinations" })), /* @__PURE__ */ React11.createElement(Section, { title: "Configuration" }, /* @__PURE__ */ React11.createElement(
    Facts,
    {
      items: [
        { label: "Config file", value: r.config.path ? /* @__PURE__ */ React11.createElement(Copyable, { value: r.config.path, label: "Copy" }) : "none", wide: true },
        { label: "Found by", value: r.config.path_source },
        { label: "File exists", value: r.config.exists ? "yes" : "no" },
        { label: "Fingerprint", value: r.config.fingerprint },
        { label: "HERMES_HOME", value: r.hermes_home, wide: true }
      ]
    }
  )), /* @__PURE__ */ React11.createElement(Section, { title: "Links" }, /* @__PURE__ */ React11.createElement("ul", { className: "ho-about-links" }, r.links.map((l) => /* @__PURE__ */ React11.createElement("li", { key: l.url }, /* @__PURE__ */ React11.createElement(ExternalLink, { href: l.url }, l.label))))));
}
function AboutView() {
  const scope = useScope();
  const q = useQuery3({ queryKey: [...scope, "about"], queryFn: () => client.about(), staleTime: 3e4, retry: 1 });
  const error = fault(q.error);
  if (q.isLoading && !q.data) return /* @__PURE__ */ React11.createElement(Busy, null);
  if (!q.data) return error ? /* @__PURE__ */ React11.createElement(Fault, { error, onRetry: () => void q.refetch() }) : /* @__PURE__ */ React11.createElement(Busy, null);
  return /* @__PURE__ */ React11.createElement("div", { className: "ho-about" }, /* @__PURE__ */ React11.createElement(Toolbar, null, /* @__PURE__ */ React11.createElement(Spacer, null), /* @__PURE__ */ React11.createElement(IconButton, { codicon: "refresh", label: "Read again", onClick: () => void q.refetch(), disabled: q.isFetching })), error ? /* @__PURE__ */ React11.createElement(Fault, { error, onRetry: () => void q.refetch() }) : null, /* @__PURE__ */ React11.createElement("div", { className: "ho-scroll" }, /* @__PURE__ */ React11.createElement(Content, { r: q.data })));
}

// src/desktop/views/live.tsx
import * as React28 from "react";
import { Switch, useValue as useValue10 } from "@hermes/plugin-sdk";

// src/core/live-stats.ts
var BUCKETS = 50;
var BUCKET_S = 2;
function deriveStats(rows) {
  let cost = null;
  let tokens = null;
  let errors = 0;
  let spans = 0;
  let spansKnown = true;
  const byKind = {};
  for (const t of rows) {
    if (t.cost != null) cost = (cost || 0) + t.cost;
    if (t.tokens != null) tokens = (tokens || 0) + t.tokens;
    if (t.subagents?.cost != null) cost = (cost || 0) + t.subagents.cost;
    if (t.subagents?.tokens != null) tokens = (tokens || 0) + t.subagents.tokens;
    if (t.error) errors++;
    if (t.spanCount == null) spansKnown = false;
    else spans += t.spanCount;
    byKind[t.rootKind] = (byKind[t.rootKind] || 0) + 1;
  }
  return { cost, tokens, errors, turns: rows.length, spans: spansKnown ? spans : null, byKind };
}
function activityBuckets(rows, now = Date.now()) {
  const buckets = new Array(BUCKETS).fill(0);
  for (const t of rows) {
    const endMs = (t.endNs || t.startNs) / 1e6;
    const idx = BUCKETS - 1 - Math.floor((now - endMs) / (BUCKET_S * 1e3));
    if (idx >= 0 && idx < BUCKETS) buckets[idx] += t.spanCount || 1;
  }
  return buckets;
}

// src/desktop/inspector/index.tsx
import * as React26 from "react";
import { cn as cn15, useValue as useValue9 } from "@hermes/plugin-sdk";

// src/desktop/inspector/header.tsx
import * as React12 from "react";
import { Badge, Codicon as Codicon5, useValue as useValue6 } from "@hermes/plugin-sdk";
var STATE_LABEL = { running: "in progress", error: "error", ok: "ok" };
var dash = /* @__PURE__ */ React12.createElement("span", { className: "ho-muted" }, "\u2014");
function AgentTable({ b }) {
  const num2 = (v, fmt) => v != null ? fmt(v) : dash;
  return /* @__PURE__ */ React12.createElement("table", { className: "ho-insp-table", "aria-label": "Cost and tokens by agent" }, /* @__PURE__ */ React12.createElement("thead", null, /* @__PURE__ */ React12.createElement("tr", null, /* @__PURE__ */ React12.createElement("th", null, "agent"), /* @__PURE__ */ React12.createElement("th", null, "model"), /* @__PURE__ */ React12.createElement("th", { className: "ho-num" }, "tokens"), /* @__PURE__ */ React12.createElement("th", { className: "ho-num" }, "API calls"), /* @__PURE__ */ React12.createElement("th", { className: "ho-num" }, "cost"))), /* @__PURE__ */ React12.createElement("tbody", null, b.rows.map((r, i) => /* @__PURE__ */ React12.createElement("tr", { key: i }, /* @__PURE__ */ React12.createElement("td", { className: r.error ? "ho-tone-bad" : void 0 }, r.main ? "main" : /* @__PURE__ */ React12.createElement("span", { className: "ho-mono" }, r.label)), /* @__PURE__ */ React12.createElement("td", { className: "ho-mono" }, r.model || dash), /* @__PURE__ */ React12.createElement("td", { className: "ho-num" }, num2(r.tokens, fmtTokens)), /* @__PURE__ */ React12.createElement("td", { className: "ho-num" }, num2(r.calls, fmtInt)), /* @__PURE__ */ React12.createElement("td", { className: "ho-num" }, num2(r.cost, fmtCostExact)))), /* @__PURE__ */ React12.createElement("tr", { className: "ho-insp-total" }, /* @__PURE__ */ React12.createElement("td", null, "whole run"), /* @__PURE__ */ React12.createElement("td", null), /* @__PURE__ */ React12.createElement("td", { className: "ho-num" }, num2(b.total.tokens, fmtTokens)), /* @__PURE__ */ React12.createElement("td", { className: "ho-num" }, num2(b.total.calls, fmtInt)), /* @__PURE__ */ React12.createElement("td", { className: "ho-num" }, num2(b.total.cost, fmtCostExact)))));
}
function InspectorHeader({
  detail,
  uiLabel,
  onClose,
  onWatch
}) {
  const f = React12.useMemo(() => headerFacts(detail.rootAttrs, detail.named), [detail.rootAttrs, detail.named]);
  const breakdown2 = React12.useMemo(() => agentBreakdown(detail.rootAttrs, detail.named), [detail.rootAttrs, detail.named]);
  const state = traceState(detail);
  const { turnFacts, listHidden } = useValue6($layout);
  const narrow = useNarrow();
  const full = useValue6($fullScreen);
  const brief = [f.requestModel, turnTokensText(f), outcomeText(f)].filter(Boolean).join(" \xB7 ");
  const copySummary = () => {
    copyText(traceSummaryText(detail));
    notify("Trace summary copied", "success");
  };
  return /* @__PURE__ */ React12.createElement("header", { className: "ho-insp-head" }, /* @__PURE__ */ React12.createElement("div", { className: "ho-insp-title-row" }, narrow || full ? null : /* @__PURE__ */ React12.createElement(
    IconButton,
    {
      codicon: listHidden ? "layout-sidebar-left-off" : "layout-sidebar-left",
      label: listHidden ? "Show the list" : "Hide the list",
      onClick: () => setLayout({ listHidden: !listHidden })
    }
  ), /* @__PURE__ */ React12.createElement(StateDot, { state, label: STATE_LABEL[state] }), /* @__PURE__ */ React12.createElement("h2", { className: "ho-insp-title" }, detail.title), /* @__PURE__ */ React12.createElement("span", { className: state === "error" ? "ho-tone-bad" : "ho-muted" }, STATE_LABEL[state]), /* @__PURE__ */ React12.createElement("span", { className: "ho-num" }, fmtDurationMs(detail.durationMs)), /* @__PURE__ */ React12.createElement(Id, { value: detail.traceId, label: "Copy trace id" }), /* @__PURE__ */ React12.createElement("span", { className: "ho-spacer" }), onWatch ? /* @__PURE__ */ React12.createElement(IconButton, { codicon: "play-circle", label: detail.partial ? "Watch in the theater" : "Replay in the theater", onClick: onWatch }) : null, detail.uiUrl ? /* @__PURE__ */ React12.createElement(IconButton, { codicon: "link-external", label: `Open in ${uiLabel || "the backend"}`, onClick: () => openExternal(detail.uiUrl) }) : null, /* @__PURE__ */ React12.createElement(IconButton, { codicon: "output", label: "Show this trace's logs", onClick: () => showLogsFor({ traceId: detail.traceId }) }), /* @__PURE__ */ React12.createElement(IconButton, { codicon: "copy", label: "Copy a summary of this trace", onClick: copySummary }), narrow ? null : /* @__PURE__ */ React12.createElement(
    IconButton,
    {
      codicon: full ? "screen-normal" : "screen-full",
      label: full ? "Leave full screen (Esc)" : "Full screen",
      active: full,
      onClick: () => $fullScreen.set(!full)
    }
  ), /* @__PURE__ */ React12.createElement(IconButton, { codicon: "close", label: "Close", onClick: onClose })), detail.partial ? /* @__PURE__ */ React12.createElement("p", { className: "ho-insp-notice" }, "In progress: the root span has not finished, so the figures are provisional.") : null, detail.truncated ? /* @__PURE__ */ React12.createElement("p", { className: "ho-insp-notice" }, "Truncated: the backend returned only the first spans", detail.spanCount ? ` of ${fmtInt(detail.spanCount)}` : "", ".") : null, /* @__PURE__ */ React12.createElement("button", { type: "button", className: "ho-insp-more", "aria-expanded": turnFacts, onClick: () => setLayout({ turnFacts: !turnFacts }) }, /* @__PURE__ */ React12.createElement(Codicon5, { name: turnFacts ? "chevron-down" : "chevron-right" }), /* @__PURE__ */ React12.createElement("span", { className: "ho-insp-more-label" }, turnFacts ? "Turn details" : "Turn details:"), turnFacts ? null : /* @__PURE__ */ React12.createElement("span", { className: "ho-insp-brief ho-mono" }, brief || "open for the figures")), turnFacts ? /* @__PURE__ */ React12.createElement(
    Facts,
    {
      items: [
        {
          label: "model",
          value: f.requestModel ? /* @__PURE__ */ React12.createElement("span", { className: "ho-mono" }, f.requestModel, f.responseModel ? /* @__PURE__ */ React12.createElement("span", { className: "ho-muted" }, " (served: ", f.responseModel, ")") : null) : null
        },
        { label: breakdown2 ? "tokens (main)" : "tokens", value: turnTokensText(f) },
        {
          label: breakdown2 ? "cost (main)" : "cost",
          value: f.cost != null ? fmtCostExact(f.cost) : f.costUnknown ? /* @__PURE__ */ React12.createElement("span", { className: "ho-muted" }, "no pricing data") : null
        },
        { label: "tools", value: f.tools.length ? f.tools.join(", ") : null },
        { label: "images", value: f.images ? fmtInt(f.images) : null },
        { label: "outcome", value: outcomeText(f) },
        {
          label: "session",
          value: f.session ? /* @__PURE__ */ React12.createElement("button", { type: "button", className: "ho-link ho-mono ho-insp-session", title: String(f.session), onClick: () => revealSession(String(f.session)) }, String(f.session)) : null
        },
        { label: "turn", value: f.turn != null ? fmtInt(f.turn) : null },
        {
          label: "platform",
          value: f.platform ? /* @__PURE__ */ React12.createElement(Badge, { variant: "muted", size: "xs" }, f.platform) : null
        },
        { label: "service", value: detail.service && detail.service !== "hermes" ? detail.service : null },
        { label: "spans", value: detail.spanCount != null ? fmtInt(detail.spanCount) : null }
      ]
    }
  ) : null, turnFacts && breakdown2 ? /* @__PURE__ */ React12.createElement(AgentTable, { b: breakdown2 }) : null);
}

// src/desktop/inspector/span-panel.tsx
import * as React23 from "react";
import { CopyButton as CopyButton6, SegmentedControl as SegmentedControl4 } from "@hermes/plugin-sdk";

// src/desktop/inspector/attributes.tsx
import * as React17 from "react";
import { CopyButton as CopyButton4, SearchField, Tip as Tip3 } from "@hermes/plugin-sdk";

// src/desktop/inspector/values.tsx
import * as React16 from "react";
import { CopyButton as CopyButton3, SegmentedControl as SegmentedControl2, cn as cn10, useValue as useValue7 } from "@hermes/plugin-sdk";

// src/desktop/inspector/chat.tsx
import * as React15 from "react";

// src/desktop/inspector/json.tsx
import * as React14 from "react";
import { cn as cn9 } from "@hermes/plugin-sdk";

// src/desktop/inspector/text.tsx
import * as React13 from "react";
import { cn as cn8 } from "@hermes/plugin-sdk";
function LongText({ text, mono, markdown }) {
  const [open, setOpen] = React13.useState(false);
  const long = text.length > CLAMP_CHARS;
  const shown = long && !open ? text.slice(0, CLAMP_CHARS) : text;
  return /* @__PURE__ */ React13.createElement("div", { className: "ho-v-long" }, markdown ? /* @__PURE__ */ React13.createElement(Markdown, { text: shown }) : /* @__PURE__ */ React13.createElement("pre", { className: cn8("ho-v-pre", !mono && "ho-v-prose") }, shown), long ? /* @__PURE__ */ React13.createElement("button", { type: "button", className: "ho-link ho-v-more", onClick: () => setOpen(!open) }, open ? "Show less" : `Show all (${fmtCount(text.length)} chars${text.length > HUGE_CHARS ? ", large" : ""})`) : null);
}
function Chips({ items, mono }) {
  return /* @__PURE__ */ React13.createElement("span", { className: "ho-v-chips" }, items.map((s2, i) => /* @__PURE__ */ React13.createElement("span", { key: i, className: cn8("ho-v-chip", mono && "ho-mono") }, s2)));
}

// src/desktop/inspector/json.tsx
var PAGE2 = 100;
var SMALL_NODE_CHARS = 400;
var LINES = 60;
var isNode = (v) => !!v && typeof v === "object";
function Lines({ lines, row, className }) {
  const [all, setAll] = React14.useState(false);
  const shown = all ? lines : lines.slice(0, LINES);
  return /* @__PURE__ */ React14.createElement("div", { className: "ho-v-long" }, /* @__PURE__ */ React14.createElement("div", { className: cn9("ho-v-pre ho-v-lines", className) }, shown.map(row)), lines.length > LINES ? /* @__PURE__ */ React14.createElement("button", { type: "button", className: "ho-link ho-v-more", onClick: () => setAll(!all) }, all ? "Show less" : `Show all ${lines.length} lines`) : null);
}
var DIFF_CLASS = { "+": "ho-diff-add", "-": "ho-diff-del", "@": "ho-diff-hunk", h: "ho-diff-file", " ": "" };
function TextBlock({ text, view }) {
  const v = view || textView(text);
  switch (v.t) {
    case "json":
      return /* @__PURE__ */ React14.createElement(JsonTree, { value: v.value });
    case "diff":
      return /* @__PURE__ */ React14.createElement(
        Lines,
        {
          lines: v.lines,
          className: "ho-diff",
          row: (l, i) => /* @__PURE__ */ React14.createElement("div", { key: i, className: cn9("ho-v-line", DIFF_CLASS[l.sign]) }, l.text || " ")
        }
      );
    case "numbered":
      return /* @__PURE__ */ React14.createElement(
        Lines,
        {
          lines: v.lines,
          className: "ho-numbered",
          row: (l, i) => /* @__PURE__ */ React14.createElement("div", { key: i, className: "ho-v-line" }, /* @__PURE__ */ React14.createElement("span", { className: "ho-v-lineno", "aria-hidden": "true" }, l.n), /* @__PURE__ */ React14.createElement("span", null, l.text || " "))
        }
      );
    case "markdown":
      return /* @__PURE__ */ React14.createElement("div", { className: "ho-v-md" }, /* @__PURE__ */ React14.createElement(LongText, { text, markdown: true }));
    case "url":
      return /* @__PURE__ */ React14.createElement("button", { type: "button", className: "ho-link ho-mono ho-v-break", onClick: () => openExternal(text.trim()) }, text.trim());
    default:
      return /* @__PURE__ */ React14.createElement(LongText, { text, mono: true });
  }
}
var BLOCK_TAG = { json: "JSON in text", diff: "diff", numbered: "file lines", markdown: "markdown" };
function Scalar({ value: value2 }) {
  if (value2 === null) return /* @__PURE__ */ React14.createElement("span", { className: "ho-json-null" }, "null");
  if (typeof value2 === "string") return value2 === "" ? /* @__PURE__ */ React14.createElement("span", { className: "ho-json-null" }, "empty") : /* @__PURE__ */ React14.createElement("span", { className: "ho-json-str" }, value2);
  return /* @__PURE__ */ React14.createElement("span", { className: cn9(typeof value2 === "number" ? "ho-json-num" : "ho-json-lit") }, String(value2));
}
function Entry({ name, value: value2, depth, openDepth }) {
  const view = React14.useMemo(() => typeof value2 === "string" ? textView(value2) : null, [value2]);
  const node = isNode(value2) ? value2 : view?.t === "json" ? view.value : null;
  const small = React14.useMemo(() => !!node && depth > 0 && JSON.stringify(node).length <= SMALL_NODE_CHARS, [node, depth]);
  const [open, setOpen] = React14.useState(depth < openDepth || small);
  const pad = { paddingLeft: depth * 14 };
  if (node) {
    const empty = !(Array.isArray(node) ? node.length : Object.keys(node).length);
    if (empty) {
      return /* @__PURE__ */ React14.createElement("div", { className: "ho-json-row", style: pad }, /* @__PURE__ */ React14.createElement("span", { className: "ho-json-key" }, name), /* @__PURE__ */ React14.createElement("span", { className: "ho-json-null" }, Array.isArray(node) ? "empty list" : "empty"));
    }
    return /* @__PURE__ */ React14.createElement(React14.Fragment, null, /* @__PURE__ */ React14.createElement("div", { className: "ho-json-row", style: pad }, /* @__PURE__ */ React14.createElement("button", { type: "button", className: "ho-json-toggle", "aria-expanded": open, onClick: () => setOpen(!open) }, /* @__PURE__ */ React14.createElement("span", { className: cn9("ho-twisty", open && "ho-twisty-open"), "aria-hidden": "true" }), /* @__PURE__ */ React14.createElement("span", { className: "ho-json-key" }, name), /* @__PURE__ */ React14.createElement("span", { className: "ho-json-meta" }, nodePreview(node)), view?.t === "json" ? /* @__PURE__ */ React14.createElement("span", { className: "ho-json-tag" }, BLOCK_TAG.json) : null)), open ? /* @__PURE__ */ React14.createElement(Children, { value: node, depth: depth + 1, openDepth }) : null);
  }
  const block = view && (view.t !== "text" || view.block) && view.t !== "url";
  if (typeof value2 === "string" && view && block) {
    return /* @__PURE__ */ React14.createElement("div", { className: "ho-json-field", style: pad }, /* @__PURE__ */ React14.createElement("div", { className: "ho-json-row" }, /* @__PURE__ */ React14.createElement("span", { className: "ho-json-key" }, name), BLOCK_TAG[view.t] ? /* @__PURE__ */ React14.createElement("span", { className: "ho-json-tag" }, BLOCK_TAG[view.t]) : null), /* @__PURE__ */ React14.createElement(TextBlock, { text: value2, view }));
  }
  return /* @__PURE__ */ React14.createElement("div", { className: "ho-json-row", style: pad }, /* @__PURE__ */ React14.createElement("span", { className: "ho-json-key" }, name), typeof value2 === "string" && view?.t === "url" ? /* @__PURE__ */ React14.createElement(TextBlock, { text: value2, view }) : /* @__PURE__ */ React14.createElement(Scalar, { value: value2 }));
}
function Children({ value: value2, depth, openDepth }) {
  const [limit, setLimit] = React14.useState(PAGE2);
  const entries = Array.isArray(value2) ? value2.map((v, i) => [String(i + 1), v]) : Object.entries(value2);
  return /* @__PURE__ */ React14.createElement(React14.Fragment, null, entries.slice(0, limit).map(([k, v]) => /* @__PURE__ */ React14.createElement(Entry, { key: k, name: k, value: v, depth, openDepth })), entries.length > limit ? /* @__PURE__ */ React14.createElement("div", { className: "ho-json-row", style: { paddingLeft: depth * 14 } }, /* @__PURE__ */ React14.createElement("button", { type: "button", className: "ho-link", onClick: () => setLimit(limit + PAGE2 * 5) }, "Show ", Math.min(entries.length - limit, PAGE2 * 5), " more of ", entries.length - limit)) : null);
}
function JsonTree({ value: value2, openDepth = 2 }) {
  if (!isNode(value2)) return typeof value2 === "string" ? /* @__PURE__ */ React14.createElement(TextBlock, { text: value2 }) : /* @__PURE__ */ React14.createElement(Scalar, { value: value2 });
  if (!(Array.isArray(value2) ? value2.length : Object.keys(value2).length))
    return /* @__PURE__ */ React14.createElement("span", { className: "ho-json-null" }, Array.isArray(value2) ? "empty list" : "empty");
  return /* @__PURE__ */ React14.createElement("div", { className: "ho-json" }, /* @__PURE__ */ React14.createElement(Children, { value: value2, depth: 0, openDepth }));
}
var CODE_CHARS = 2e4;
var TOKEN_CLASS = { key: "ho-json-key-c", str: "ho-json-str", num: "ho-json-num", lit: "ho-json-lit", null: "ho-json-null", punct: "ho-json-punct" };
function JsonCode({ text }) {
  const [all, setAll] = React14.useState(false);
  const long = text.length > CODE_CHARS;
  const shown = long && !all ? text.slice(0, CODE_CHARS) : text;
  const tokens = React14.useMemo(() => jsonTokens(shown), [shown]);
  return /* @__PURE__ */ React14.createElement("div", { className: "ho-v-long" }, /* @__PURE__ */ React14.createElement("pre", { className: "ho-v-pre ho-json-code" }, tokens.map((t, i) => /* @__PURE__ */ React14.createElement("span", { key: i, className: TOKEN_CLASS[t.t] }, t.v))), long ? /* @__PURE__ */ React14.createElement("button", { type: "button", className: "ho-link ho-v-more", onClick: () => setAll(!all) }, all ? "Show less" : `Show all (${text.length.toLocaleString("en-US")} chars)`) : null);
}

// src/desktop/inspector/chat.tsx
function ToolResult({ raw }) {
  const v = toolResultView(raw);
  if (v.t === "list") return /* @__PURE__ */ React15.createElement(JsonTree, { value: v.value });
  if (v.t === "fields") {
    return /* @__PURE__ */ React15.createElement("div", { className: "ho-v-stack" }, v.output != null ? /* @__PURE__ */ React15.createElement(TextBlock, { text: v.output }) : null, v.rest ? /* @__PURE__ */ React15.createElement(JsonTree, { value: v.rest }) : null);
  }
  return /* @__PURE__ */ React15.createElement(TextBlock, { text: v.text });
}
function ToolCallView({ call: call2 }) {
  const args = call2.args;
  return /* @__PURE__ */ React15.createElement("div", { className: "ho-v-call" }, /* @__PURE__ */ React15.createElement("div", { className: "ho-v-call-head" }, /* @__PURE__ */ React15.createElement("span", { className: "ho-v-chip ho-mono" }, call2.name), call2.id ? /* @__PURE__ */ React15.createElement("span", { className: "ho-mono ho-muted" }, call2.id) : null), args && typeof args === "object" ? /* @__PURE__ */ React15.createElement(JsonTree, { value: args, openDepth: 2 }) : args != null ? /* @__PURE__ */ React15.createElement("pre", { className: "ho-v-pre" }, String(args)) : null);
}
function ToolCalls({ calls }) {
  return /* @__PURE__ */ React15.createElement("div", { className: "ho-v-stack" }, calls.map((c, i) => /* @__PURE__ */ React15.createElement(ToolCallView, { key: c.id || i, call: c })));
}
function ImagePart({ src }) {
  const v = imageView(src);
  const [broken, setBroken] = React15.useState(false);
  return /* @__PURE__ */ React15.createElement("figure", { className: "ho-v-image" }, v.src && !broken ? /* @__PURE__ */ React15.createElement("img", { src: v.src, alt: "What the model was sent", onError: () => setBroken(true) }) : null, /* @__PURE__ */ React15.createElement("figcaption", { className: "ho-muted" }, broken ? "An image that cannot be drawn" : v.note));
}
function MessageView({ m }) {
  const role = m.role.toLowerCase();
  const text = messageText(m);
  const [open, setOpen] = React15.useState(false);
  const folded = (role === "system" || role === "developer") && !open && text.length > SYSTEM_CLAMP_CHARS;
  return /* @__PURE__ */ React15.createElement("div", { className: "ho-msg", "data-role": role }, /* @__PURE__ */ React15.createElement("div", { className: "ho-msg-head" }, /* @__PURE__ */ React15.createElement("span", { className: "ho-msg-role" }, roleLabel(role)), m.name ? /* @__PURE__ */ React15.createElement("span", { className: "ho-mono ho-muted" }, m.name) : null, m.toolCallId ? /* @__PURE__ */ React15.createElement("span", { className: "ho-mono ho-muted" }, "answers ", m.toolCallId) : null, folded ? /* @__PURE__ */ React15.createElement("button", { type: "button", className: "ho-link", onClick: () => setOpen(true) }, "Show all (", fmtCount(text.length), " chars)") : null), m.parts.map((p, j) => {
    if (p.type === "text") {
      const body = folded ? `${p.text.slice(0, SYSTEM_CLAMP_CHARS)} \u2026` : p.text;
      const view = messageTextView(role, body);
      if (view === "tool_result") return /* @__PURE__ */ React15.createElement(ToolResult, { key: j, raw: body });
      return view === "markdown" ? /* @__PURE__ */ React15.createElement(Markdown, { key: j, text: body }) : /* @__PURE__ */ React15.createElement(LongText, { key: j, text: body });
    }
    if (p.type === "tool_call") return /* @__PURE__ */ React15.createElement(ToolCallView, { key: j, call: p });
    if (p.type === "image") return /* @__PURE__ */ React15.createElement(ImagePart, { key: j, src: p.src });
    return /* @__PURE__ */ React15.createElement("div", { key: j, className: "ho-v-stack" }, /* @__PURE__ */ React15.createElement("span", { className: "ho-v-chip" }, p.label), /* @__PURE__ */ React15.createElement(JsonTree, { value: p.value }));
  }));
}
function Chat({ messages }) {
  return /* @__PURE__ */ React15.createElement("div", { className: "ho-chat" }, messages.map((m, i) => /* @__PURE__ */ React15.createElement(MessageView, { key: i, m })));
}

// src/desktop/inspector/values.tsx
var SESSION_KEY = /session|conversation|thread/;
function ValueBody({ attrKey, value: value2, view, links }) {
  const c = view || classify(attrKey, value2);
  switch (c.kind) {
    case "empty":
      return /* @__PURE__ */ React16.createElement("span", { className: "ho-muted" }, "unset");
    case "messages":
      return /* @__PURE__ */ React16.createElement(Chat, { messages: c.value });
    case "tool_calls":
      return /* @__PURE__ */ React16.createElement(ToolCalls, { calls: c.value });
    case "json":
      return /* @__PURE__ */ React16.createElement(JsonTree, { value: c.value });
    case "markdown":
      return /* @__PURE__ */ React16.createElement(TextBlock, { text: c.value, view: { t: "markdown" } });
    case "code":
      return /* @__PURE__ */ React16.createElement(LongText, { text: c.value, mono: true });
    case "command":
      return /* @__PURE__ */ React16.createElement("pre", { className: "ho-v-pre" }, "$ ", c.value);
    case "list":
      return /* @__PURE__ */ React16.createElement(Chips, { items: c.value, mono: attrKey.includes("command") || attrKey.includes("target") });
    case "path":
      return /* @__PURE__ */ React16.createElement("span", { className: "ho-mono ho-v-break" }, c.value);
    case "url":
      return /* @__PURE__ */ React16.createElement("button", { type: "button", className: "ho-link ho-mono ho-v-break", onClick: () => openExternal(c.value) }, c.value);
    case "duration":
      return /* @__PURE__ */ React16.createElement("span", { className: "ho-num" }, fmtDurationMs(c.value));
    case "count":
      return /* @__PURE__ */ React16.createElement("span", { className: "ho-num" }, fmtCount(c.value));
    case "bool":
      return /* @__PURE__ */ React16.createElement("span", { className: cn10("ho-v-chip", c.value && "ho-v-yes") }, c.value ? "yes" : "no");
    case "id":
      return links && SESSION_KEY.test(attrKey) ? /* @__PURE__ */ React16.createElement("button", { type: "button", className: "ho-link ho-mono", onClick: () => revealSession(c.value) }, c.value) : /* @__PURE__ */ React16.createElement("span", { className: "ho-mono ho-v-break" }, c.value);
    default:
      return c.text.length > 200 || c.text.includes("\n") ? /* @__PURE__ */ React16.createElement(LongText, { text: c.text }) : /* @__PURE__ */ React16.createElement("span", { className: "ho-v-break" }, c.text);
  }
}
var TEXT_VIEWS = VALUE_VIEWS.filter((v) => v.id !== "json");
function ValueBlock({
  label,
  attrKey,
  value: value2,
  view,
  links,
  tone
}) {
  const c = view || classify(attrKey, value2);
  const chosen = useValue7($valueView);
  const rich = isRich(c.kind);
  const json = rich && isJsonValue(value2);
  const mode = !rich ? "structured" : chosen === "json" && !json ? "raw" : chosen;
  const text = mode === "raw" ? rawText(value2) : pretty(value2);
  const cut = json && isCutJson(value2);
  return /* @__PURE__ */ React16.createElement("div", { className: "ho-v-block" }, /* @__PURE__ */ React16.createElement("div", { className: "ho-v-head" }, /* @__PURE__ */ React16.createElement("span", { className: cn10("ho-v-label", tone && `ho-tone-${tone}`) }, label), rich ? /* @__PURE__ */ React16.createElement("span", { className: "ho-v-tools" }, /* @__PURE__ */ React16.createElement(SegmentedControl2, { options: json ? VALUE_VIEWS : TEXT_VIEWS, value: mode, onChange: (id) => $valueView.set(id), sizing: "content" }), /* @__PURE__ */ React16.createElement(CopyButton3, { text, appearance: "inline", label: mode === "raw" ? "Copy as recorded" : "Copy" })) : null), cut && mode !== "raw" ? /* @__PURE__ */ React16.createElement("p", { className: "ho-v-note" }, "Only the start of this value was recorded, so it stops part-way: the field ending in \u2026 is incomplete and later fields are missing.") : null, mode === "structured" ? /* @__PURE__ */ React16.createElement(ValueBody, { attrKey, value: value2, view: c, links }) : mode === "json" ? /* @__PURE__ */ React16.createElement(JsonCode, { text }) : /* @__PURE__ */ React16.createElement(LongText, { text, mono: true }));
}

// src/desktop/inspector/attributes.tsx
var asText = (v) => typeof v === "string" ? v : JSON.stringify(v, null, 2);
function Folded({ attrKey, value: value2 }) {
  const [open, setOpen] = React17.useState(false);
  return open ? /* @__PURE__ */ React17.createElement(ValueBody, { attrKey, value: value2, links: true }) : /* @__PURE__ */ React17.createElement("button", { type: "button", className: "ho-link", onClick: () => setOpen(true) }, fmtCount(asText(value2).length), " chars");
}
function AttributesTab({ attrs }) {
  const [query, setQuery] = React17.useState("");
  const groups = React17.useMemo(() => groupAttrs(attrs || {}), [attrs]);
  const q = query.trim().toLowerCase();
  const shown = q ? groups.map((g) => ({ ...g, entries: g.entries.filter((e) => e.key.toLowerCase().includes(q) || asText(e.value).toLowerCase().includes(q)) })).filter((g) => g.entries.length) : groups;
  if (!groups.length) return /* @__PURE__ */ React17.createElement("p", { className: "ho-muted" }, "This span has no attributes.");
  return /* @__PURE__ */ React17.createElement("div", { className: "ho-insp-attrs" }, /* @__PURE__ */ React17.createElement(SearchField, { placeholder: "Filter attributes", value: query, onChange: setQuery, onClear: () => setQuery(""), "aria-label": "Filter attributes" }), shown.length === 0 ? /* @__PURE__ */ React17.createElement("p", { className: "ho-muted" }, "No attribute key or value contains \u201C", query, "\u201D.") : null, shown.map((g) => /* @__PURE__ */ React17.createElement("section", { key: g.prefix, className: "ho-insp-group" }, /* @__PURE__ */ React17.createElement("h3", { className: "ho-section-title" }, g.prefix), /* @__PURE__ */ React17.createElement("dl", { className: "ho-insp-kv" }, g.entries.map((e) => /* @__PURE__ */ React17.createElement(React17.Fragment, { key: e.key }, /* @__PURE__ */ React17.createElement("dt", { className: "ho-mono" }, e.key, e.aliases.length ? /* @__PURE__ */ React17.createElement(Tip3, { label: `also: ${e.aliases.join(", ")}` }, /* @__PURE__ */ React17.createElement("span", { className: "ho-insp-alias", tabIndex: 0, "aria-label": `also recorded as ${e.aliases.join(", ")}` }, "+", e.aliases.length)) : null), /* @__PURE__ */ React17.createElement("dd", { className: "ho-insp-value" }, /* @__PURE__ */ React17.createElement("div", { className: "ho-insp-value-body" }, SUMMARY_CONTENT_KEYS.has(e.key) ? /* @__PURE__ */ React17.createElement(Folded, { attrKey: e.key, value: e.value }) : /* @__PURE__ */ React17.createElement(ValueBody, { attrKey: e.key, value: e.value, links: true })), /* @__PURE__ */ React17.createElement(CopyButton4, { text: asText(e.value), appearance: "inline", showLabel: false, label: `Copy ${e.key}`, className: "ho-insp-copy" }))))))));
}

// src/desktop/inspector/logs.tsx
import * as React21 from "react";
import { SegmentedControl as SegmentedControl3, useQuery as useQuery4 } from "@hermes/plugin-sdk";

// src/desktop/logs/lines.tsx
import * as React20 from "react";
import { cn as cn11 } from "@hermes/plugin-sdk";

// src/desktop/logs/detail.tsx
import * as React19 from "react";
import { Button as Button3, CopyButton as CopyButton5, Tip as Tip4 } from "@hermes/plugin-sdk";

// src/desktop/logs/options.ts
import * as React18 from "react";
var LogLinesContext = React18.createContext({ wrap: false, times: "clock" });

// src/desktop/logs/detail.tsx
function showValue(value2) {
  return typeof value2 === "string" ? value2 : JSON.stringify(value2);
}
function Attributes({ attrs }) {
  const { groups } = groupLogAttributes(attrs, { resource: true });
  if (!groups.length) return /* @__PURE__ */ React19.createElement("div", { className: "ho-muted" }, "No attributes on this record.");
  return /* @__PURE__ */ React19.createElement("div", { className: "ho-log-groups" }, groups.map((g) => /* @__PURE__ */ React19.createElement("section", { key: g.label, className: "ho-log-group" }, /* @__PURE__ */ React19.createElement("h3", { className: "ho-log-group-title" }, g.label), /* @__PURE__ */ React19.createElement("dl", { className: "ho-log-kv" }, g.entries.map(([k, v]) => /* @__PURE__ */ React19.createElement("div", { key: k, className: "ho-log-kv-row" }, /* @__PURE__ */ React19.createElement("dt", null, k), /* @__PURE__ */ React19.createElement("dd", null, isRichLogValue(k, v) ? /* @__PURE__ */ React19.createElement("pre", { className: "ho-log-pre" }, showValue(v)) : showValue(v))))))));
}
function LineDetail({ line, onOpenTrace }) {
  const options = React19.useContext(LogLinesContext);
  const attrs = line.attributes || {};
  const { stacktrace } = groupLogAttributes(attrs);
  const where = codeLocation(attrs);
  const hint = attributionHint(attrs);
  const ns = line.time_unix_nano || 0;
  const session = line.session_id ? String(line.session_id) : "";
  const traceId = line.trace_id ? String(line.trace_id) : "";
  return /* @__PURE__ */ React19.createElement("div", { className: "ho-log-detail" }, /* @__PURE__ */ React19.createElement("dl", { className: "ho-log-facts" }, ns ? /* @__PURE__ */ React19.createElement("div", null, /* @__PURE__ */ React19.createElement("dt", null, "Time"), /* @__PURE__ */ React19.createElement("dd", null, fmtAbsTime(ns), " ", /* @__PURE__ */ React19.createElement("span", { className: "ho-mono ho-muted" }, String(ns), " ns"))) : null, line.logger ? /* @__PURE__ */ React19.createElement("div", null, /* @__PURE__ */ React19.createElement("dt", null, "Logger"), /* @__PURE__ */ React19.createElement("dd", { className: "ho-mono" }, line.logger)) : null, line.event_name ? /* @__PURE__ */ React19.createElement("div", null, /* @__PURE__ */ React19.createElement("dt", null, "Event"), /* @__PURE__ */ React19.createElement("dd", { className: "ho-mono" }, line.event_name)) : null, line.severity_number != null ? /* @__PURE__ */ React19.createElement("div", null, /* @__PURE__ */ React19.createElement("dt", null, "Severity"), /* @__PURE__ */ React19.createElement("dd", { className: "ho-num" }, line.severity_number)) : null, where ? /* @__PURE__ */ React19.createElement("div", null, /* @__PURE__ */ React19.createElement("dt", null, "Written at"), /* @__PURE__ */ React19.createElement("dd", { className: "ho-mono" }, where)) : null, hint ? /* @__PURE__ */ React19.createElement("div", null, /* @__PURE__ */ React19.createElement("dt", null, "Attributed by"), /* @__PURE__ */ React19.createElement("dd", null, /* @__PURE__ */ React19.createElement(Tip4, { label: hint.title }, /* @__PURE__ */ React19.createElement("span", null, hint.text)))) : null, session ? /* @__PURE__ */ React19.createElement("div", null, /* @__PURE__ */ React19.createElement("dt", null, "Session"), /* @__PURE__ */ React19.createElement("dd", null, /* @__PURE__ */ React19.createElement(Id, { value: session, chars: 16, label: "Copy session id" }))) : null, traceId ? /* @__PURE__ */ React19.createElement("div", null, /* @__PURE__ */ React19.createElement("dt", null, "Trace"), /* @__PURE__ */ React19.createElement("dd", null, /* @__PURE__ */ React19.createElement(Id, { value: traceId, chars: 16, label: "Copy trace id" }))) : null, line.span_id ? /* @__PURE__ */ React19.createElement("div", null, /* @__PURE__ */ React19.createElement("dt", null, "Span"), /* @__PURE__ */ React19.createElement("dd", null, /* @__PURE__ */ React19.createElement(Id, { value: String(line.span_id), chars: 16, label: "Copy span id" }))) : null), /* @__PURE__ */ React19.createElement("div", { className: "ho-log-actions" }, traceId && onOpenTrace ? /* @__PURE__ */ React19.createElement(Button3, { variant: "secondary", size: "xs", onClick: () => onOpenTrace(traceId) }, "Open trace") : null, session ? /* @__PURE__ */ React19.createElement(Button3, { variant: "secondary", size: "xs", onClick: () => revealSession(session) }, "Open session") : null, session && options.onSessionLines ? /* @__PURE__ */ React19.createElement(Button3, { variant: "ghost", size: "xs", onClick: () => options.onSessionLines?.(session) }, "Lines of this session") : null, ns && options.onContext ? /* @__PURE__ */ React19.createElement(Button3, { variant: "ghost", size: "xs", onClick: () => options.onContext?.(line) }, "Lines around this one") : null, line.event_name && options.onEvent ? /* @__PURE__ */ React19.createElement(Button3, { variant: "ghost", size: "xs", onClick: () => options.onEvent?.(String(line.event_name)) }, "Only this event") : null, /* @__PURE__ */ React19.createElement("span", { className: "ho-spacer" }), line.body ? /* @__PURE__ */ React19.createElement(CopyButton5, { text: line.body, appearance: "button", buttonSize: "xs", label: "Copy message", showLabel: true }) : null, /* @__PURE__ */ React19.createElement(CopyButton5, { text: JSON.stringify(line, null, 2), appearance: "button", buttonSize: "xs", label: "Copy JSON", showLabel: true })), line.body ? /* @__PURE__ */ React19.createElement("pre", { className: "ho-log-pre ho-log-body" }, line.body) : null, /* @__PURE__ */ React19.createElement(Attributes, { attrs }), stacktrace ? /* @__PURE__ */ React19.createElement("pre", { className: "ho-log-pre ho-log-stack" }, stacktrace) : null);
}

// src/desktop/logs/lines.tsx
var TIME = { clock: fmtClock, date: fmtAbsTime, ago: fmtTimeAgo };
function LevelMark({ level }) {
  const name = levelName(level);
  return /* @__PURE__ */ React20.createElement("span", { className: cn11("ho-log-level", `ho-lv-${severityOf(level).toLowerCase()}`) }, name ? name.slice(0, 5) : "\u2014");
}
function LogLine({
  line,
  open,
  onToggle,
  onOpenTrace,
  showLogger,
  current
}) {
  const options = React20.useContext(LogLinesContext);
  const ns = line.time_unix_nano || 0;
  const traceId = line.trace_id ? String(line.trace_id) : "";
  return /* @__PURE__ */ React20.createElement("div", { className: cn11("ho-log", open && "ho-log-open") }, /* @__PURE__ */ React20.createElement("div", { className: "ho-log-line" }, /* @__PURE__ */ React20.createElement("button", { type: "button", className: "ho-log-main", "aria-expanded": open, "aria-current": current ? "true" : void 0, onClick: onToggle }, /* @__PURE__ */ React20.createElement("span", { className: "ho-log-time" }, ns ? TIME[options.times](ns) : "\u2014"), /* @__PURE__ */ React20.createElement(LevelMark, { level: line.level }), showLogger ? line.event_name ? /* @__PURE__ */ React20.createElement("span", { className: "ho-log-source ho-log-event" }, line.event_name) : /* @__PURE__ */ React20.createElement("span", { className: "ho-log-source" }, line.logger || "") : null, /* @__PURE__ */ React20.createElement("span", { className: cn11("ho-log-msg", options.wrap && "ho-log-wrap") }, !showLogger && line.event_name ? /* @__PURE__ */ React20.createElement("span", { className: "ho-log-event" }, line.event_name, " ") : null, line.body || /* @__PURE__ */ React20.createElement("span", { className: "ho-muted" }, emptyBodySummary(line)))), traceId && onOpenTrace ? /* @__PURE__ */ React20.createElement("button", { type: "button", className: "ho-log-trace", "aria-label": `Open trace ${traceId}`, onClick: () => onOpenTrace(traceId) }, traceId.slice(0, 8)) : null), open ? /* @__PURE__ */ React20.createElement(LineDetail, { line, onOpenTrace }) : null);
}
function LogLines({ logs, onOpenTrace, compact }) {
  const options = React20.useContext(LogLinesContext);
  const narrow = useNarrow();
  const [open, setOpen] = React20.useState(null);
  const showLogger = !compact && !narrow;
  return /* @__PURE__ */ React20.createElement("div", { className: cn11("ho-log-lines", compact && "ho-log-lines-compact"), role: "list" }, logs.map((line, i) => {
    const key = logKey(line, i);
    return /* @__PURE__ */ React20.createElement("div", { key, role: "listitem", "data-key": key }, /* @__PURE__ */ React20.createElement(
      LogLine,
      {
        line,
        open: open === key,
        onToggle: () => setOpen(open === key ? null : key),
        onOpenTrace,
        showLogger,
        current: !!options.centerNs && String(line.time_unix_nano || "") === options.centerNs
      }
    ));
  }));
}

// src/desktop/inspector/logs.tsx
function LogsTab({ source, traceId, spanId, windowNs }) {
  const scope = useScope();
  const { backends, status: status2 } = useSourceInfo();
  const backend = backends.find((b) => b.name === source);
  const serves = source === LOCAL || !!backend && backendUsable(backend, "logs");
  const q = useQuery4({
    queryKey: [...scope, "trace-logs", source, traceId, windowNs[0], windowNs[1]],
    queryFn: () => client.traceLogs(source, traceId, windowNs),
    enabled: serves,
    staleTime: 3e4,
    retry: 1
  });
  const [which, setWhich] = React21.useState("span");
  if (!serves && !status2) return /* @__PURE__ */ React21.createElement(Busy, null);
  if (!serves) {
    return /* @__PURE__ */ React21.createElement(Blank, { title: "No logs from this backend" }, source, " is not set up to serve log records. The local store keeps the log lines of recent turns.");
  }
  const error = fault(q.error);
  if (error) return /* @__PURE__ */ React21.createElement(Fault, { error, onRetry: () => void q.refetch(), compact: true });
  if (q.isLoading) return /* @__PURE__ */ React21.createElement(Busy, null);
  const all = q.data || [];
  const tagged = all.some((l) => !!l.span_id);
  const lines = tagged && which === "span" ? all.filter((l) => l.span_id === spanId) : all;
  return /* @__PURE__ */ React21.createElement("div", { className: "ho-insp-logs" }, /* @__PURE__ */ React21.createElement("div", { className: "ho-insp-logs-bar" }, tagged ? /* @__PURE__ */ React21.createElement(
    SegmentedControl3,
    {
      options: [
        { id: "span", label: "This span" },
        { id: "trace", label: "Whole trace" }
      ],
      value: which,
      onChange: (id) => setWhich(id),
      sizing: "content"
    }
  ) : null, /* @__PURE__ */ React21.createElement("span", { className: "ho-muted" }, lines.length, " line", lines.length === 1 ? "" : "s", tagged && which === "span" ? ` of ${all.length} in this trace` : all.length && !tagged ? ", the whole trace (these lines carry no span id)" : ""), /* @__PURE__ */ React21.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React21.createElement("button", { type: "button", className: "ho-link", onClick: () => showLogsFor({ traceId }) }, "Open in Logs")), lines.length ? /* @__PURE__ */ React21.createElement(LogLines, { logs: lines, compact: true }) : /* @__PURE__ */ React21.createElement(Blank, { title: all.length ? "No log lines from this span" : "No log lines carry this trace id" }, all.length ? "Switch to the whole trace to see the lines recorded by other spans." : null));
}

// src/desktop/inspector/summary.tsx
import * as React22 from "react";
import { Badge as Badge2, Tip as Tip5, cn as cn12 } from "@hermes/plugin-sdk";
function Label({ b }) {
  if (b.note) return /* @__PURE__ */ React22.createElement("span", { className: "ho-muted" }, b.text);
  const badge2 = /* @__PURE__ */ React22.createElement(Badge2, { variant: b.tone === "bad" ? "destructive" : "muted", size: "xs" }, b.mono ? /* @__PURE__ */ React22.createElement("span", { className: "ho-mono" }, b.text) : b.text);
  return b.hint ? /* @__PURE__ */ React22.createElement(Tip5, { label: b.hint }, badge2) : badge2;
}
function ErrorView({ label, attrKey, value: value2, stack: stack2 }) {
  const [open, setOpen] = React22.useState(false);
  return /* @__PURE__ */ React22.createElement("div", { className: "ho-insp-error" }, /* @__PURE__ */ React22.createElement(ValueBlock, { label, attrKey, value: value2, tone: "bad" }), stack2 ? /* @__PURE__ */ React22.createElement(React22.Fragment, null, /* @__PURE__ */ React22.createElement("button", { type: "button", className: "ho-link", "aria-expanded": open, onClick: () => setOpen(!open) }, open ? "Hide stack trace" : "Stack trace"), open ? /* @__PURE__ */ React22.createElement(LongText, { text: stack2, mono: true }) : null) : null);
}
function Tools({ b }) {
  const { tools, outcomes, commands: commands2, targets } = b.tools;
  return /* @__PURE__ */ React22.createElement("div", { className: "ho-v-block" }, /* @__PURE__ */ React22.createElement("div", { className: "ho-v-head" }, /* @__PURE__ */ React22.createElement("span", { className: "ho-v-label" }, b.label)), /* @__PURE__ */ React22.createElement("dl", { className: "ho-insp-kv" }, tools.length ? /* @__PURE__ */ React22.createElement(React22.Fragment, null, /* @__PURE__ */ React22.createElement("dt", null, "used"), /* @__PURE__ */ React22.createElement("dd", null, /* @__PURE__ */ React22.createElement(Chips, { items: tools, mono: true }))) : null, outcomes.length ? /* @__PURE__ */ React22.createElement(React22.Fragment, null, /* @__PURE__ */ React22.createElement("dt", null, "outcomes"), /* @__PURE__ */ React22.createElement("dd", { className: "ho-insp-labels" }, outcomes.map((o) => /* @__PURE__ */ React22.createElement(Badge2, { key: o, variant: isBadStatus(o) ? "destructive" : "muted", size: "xs" }, o)))) : null, commands2.map((c, i) => /* @__PURE__ */ React22.createElement(React22.Fragment, { key: `c${i}` }, /* @__PURE__ */ React22.createElement("dt", null, "command"), /* @__PURE__ */ React22.createElement("dd", { className: "ho-mono" }, c))), targets.map((t, i) => /* @__PURE__ */ React22.createElement(React22.Fragment, { key: `t${i}` }, /* @__PURE__ */ React22.createElement("dt", null, "target"), /* @__PURE__ */ React22.createElement("dd", { className: "ho-mono ho-muted" }, t)))));
}
function BlockView2({ b }) {
  switch (b.t) {
    case "badges":
      return b.items.length ? /* @__PURE__ */ React22.createElement("div", { className: "ho-insp-labels" }, b.items.map((x, i) => /* @__PURE__ */ React22.createElement(Label, { key: i, b: x }))) : null;
    case "facts":
      return /* @__PURE__ */ React22.createElement(
        Facts,
        {
          items: b.items.map((f) => ({
            label: f.label,
            value: /* @__PURE__ */ React22.createElement("span", { className: cn12(f.mono && "ho-mono", f.tone && `ho-tone-${f.tone}`) }, f.value)
          }))
        }
      );
    case "error":
      return /* @__PURE__ */ React22.createElement(ErrorView, { label: b.label, attrKey: b.key, value: b.value, stack: b.stack });
    case "value":
      return /* @__PURE__ */ React22.createElement(ValueBlock, { label: b.label, attrKey: b.key, value: b.value, view: b.view, links: b.links });
    case "tools":
      return /* @__PURE__ */ React22.createElement(Tools, { b });
    case "chips":
      return /* @__PURE__ */ React22.createElement("div", { className: "ho-v-block" }, /* @__PURE__ */ React22.createElement("div", { className: "ho-v-head" }, /* @__PURE__ */ React22.createElement("span", { className: "ho-v-label" }, b.label)), /* @__PURE__ */ React22.createElement(Chips, { items: b.items, mono: b.mono }));
  }
}
function SpanSummaryView({ span }) {
  const model = React22.useMemo(() => spanSummary(span), [span]);
  if (!model.blocks.length) return /* @__PURE__ */ React22.createElement("p", { className: "ho-muted" }, "This span recorded nothing to summarise; its attributes are under Attributes.");
  return /* @__PURE__ */ React22.createElement("div", { className: "ho-insp-summary" }, model.blocks.map((b, i) => /* @__PURE__ */ React22.createElement(BlockView2, { key: i, b })));
}

// src/desktop/inspector/span-panel.tsx
var TABS = [
  { id: "summary", label: "Summary" },
  { id: "attributes", label: "Attributes" },
  { id: "logs", label: "Logs" },
  { id: "raw", label: "Raw" }
];
function treeRecord(s2) {
  return {
    spanId: s2.spanId,
    parentSpanId: s2.parentSpanId,
    name: s2.name,
    startNs: s2.startNs,
    endNs: s2.endNs,
    durationMs: s2.durationMs,
    status: s2.status,
    attributes: s2._attrs
  };
}
function RawTab({ span, detail }) {
  const [which, setWhich] = React23.useState("span");
  const text = React23.useMemo(
    () => JSON.stringify(which === "span" ? rawSpanOf(detail, span.spanId) || treeRecord(span) : detail.raw, null, 2) ?? "",
    [which, span, detail]
  );
  return /* @__PURE__ */ React23.createElement("div", { className: "ho-insp-raw" }, /* @__PURE__ */ React23.createElement("div", { className: "ho-insp-logs-bar" }, /* @__PURE__ */ React23.createElement(
    SegmentedControl4,
    {
      options: [
        { id: "span", label: "This span" },
        { id: "trace", label: "Whole trace" }
      ],
      value: which,
      onChange: (id) => setWhich(id),
      sizing: "content"
    }
  ), /* @__PURE__ */ React23.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React23.createElement(CopyButton6, { text, appearance: "button", buttonSize: "xs", showLabel: true, label: "Copy JSON" })), /* @__PURE__ */ React23.createElement(LongText, { text, mono: true }));
}
function SpanPanel({ span, detail, source, tools }) {
  const [tab, setTab] = React23.useState("summary");
  const kind = kindOf(span.name, span._attrs);
  const error = statusCode(span.status) === "error";
  const t0 = detail.windowNs[0];
  return /* @__PURE__ */ React23.createElement("section", { className: "ho-insp-span", "aria-label": `Span ${span.name}` }, /* @__PURE__ */ React23.createElement("header", { className: "ho-insp-span-head" }, /* @__PURE__ */ React23.createElement(StateDot, { state: error ? "error" : "ok", label: error ? "error" : "ok" }), /* @__PURE__ */ React23.createElement("span", { className: "ho-insp-span-name ho-mono" }, span.name), /* @__PURE__ */ React23.createElement(KindTag, { kind }), /* @__PURE__ */ React23.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React23.createElement("span", { className: "ho-muted ho-num" }, t0 && span.startNs >= t0 ? `+${fmtDurationMs((span.startNs - t0) / 1e6)} \xB7 ` : "", fmtDurationMs(span.durationMs)), /* @__PURE__ */ React23.createElement(Id, { value: span.spanId, chars: 8, label: "Copy span id" }), tools), /* @__PURE__ */ React23.createElement("div", { className: "ho-insp-tabs" }, /* @__PURE__ */ React23.createElement(SegmentedControl4, { options: TABS, value: tab, onChange: (id) => setTab(id), sizing: "content" })), /* @__PURE__ */ React23.createElement("div", { className: "ho-insp-span-body" }, tab === "summary" ? /* @__PURE__ */ React23.createElement(SpanSummaryView, { span }) : null, tab === "attributes" ? /* @__PURE__ */ React23.createElement(AttributesTab, { attrs: span._attrs }) : null, tab === "logs" ? /* @__PURE__ */ React23.createElement(LogsTab, { source, traceId: detail.traceId, spanId: span.spanId, windowNs: detail.windowNs }) : null, tab === "raw" ? /* @__PURE__ */ React23.createElement(RawTab, { span, detail }) : null));
}

// src/desktop/inspector/waterfall.tsx
import * as React25 from "react";
import { Codicon as Codicon6, SearchField as SearchField2, SegmentedControl as SegmentedControl5, cn as cn14, useValue as useValue8 } from "@hermes/plugin-sdk";

// src/core/charts.ts
function yTicks(max, n = 3) {
  if (!(max > 0)) return [0];
  const raw = max / n;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s2) => s2 >= raw) || raw;
  const out = [];
  for (let v = 0; ; v += step) {
    out.push(Number(v.toFixed(10)));
    if (v >= max - 1e-9) break;
  }
  return out;
}
function axisTicks(totalMs, n = 5) {
  if (!(totalMs > 0)) return [];
  const out = [];
  for (let i = 0; i <= n; i++) out.push({ pct: i / n * 100, label: fmtDurationMs(totalMs * i / n) });
  return out;
}
var SERIES_LIMIT = 8;
function chartSeries(b, limit = SERIES_LIMIT) {
  const all = Object.keys(b.series);
  return { series: all.slice(0, limit).map((key) => ({ key, label: key === "_" ? b.name : key, points: b.series[key] })), total: all.length };
}
function bucketAxisLabels(b) {
  const n = b.buckets.length;
  if (!n) return [];
  const withDate = b.bucketS >= 3600;
  return [0, Math.floor(n / 2), n - 1].map((i) => withDate ? fmtAbsTime(b.buckets[i]).slice(5, 16) : fmtClock(b.buckets[i]));
}
function bucketTimes(b) {
  return b.buckets.map((t) => fmtAbsTime(t));
}
function yScale(series) {
  let raw = 0;
  for (const s2 of series) for (const v of s2) if (v != null && v > raw) raw = v;
  const ticks = yTicks(raw);
  return { ticks, max: Math.max(ticks[ticks.length - 1] || 0, raw) || 1 };
}
function fmtAxis(v) {
  if (v >= 1e3) return `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k`;
  return v.toFixed(v < 10 && v !== Math.round(v) ? 2 : 0);
}
function linePath(points, x, y) {
  let d = "";
  let pen = false;
  points.forEach((v, i) => {
    if (v == null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"} ${x(i).toFixed(2)} ${y(v).toFixed(2)} `;
    pen = true;
  });
  return d.trim();
}
function isolatedPoints(points) {
  const out = [];
  points.forEach((v, i) => {
    if (v != null && points[i - 1] == null && points[i + 1] == null) out.push(i);
  });
  return out;
}
function nearestIndex(fraction, n) {
  if (n <= 1) return 0;
  return Math.max(0, Math.min(n - 1, Math.round(fraction * (n - 1))));
}
function shares(values) {
  const max = Math.max(0, ...values);
  return values.map((v) => max > 0 && v > 0 ? v / max : 0);
}
function distinctLabels(labels) {
  const tails = labels.map((l) => l.includes("/") ? l.slice(l.lastIndexOf("/") + 1) : l);
  if (tails.some((t) => !t) || new Set(tails).size !== new Set(labels).size) return labels;
  return tails;
}

// src/desktop/inspector/context-chart.tsx
import * as React24 from "react";
import { cn as cn13 } from "@hermes/plugin-sdk";

// src/desktop/inspector/tree.ts
var isErrorSpan = (s2) => statusCode(s2.status) === "error";
var isOpenSpan = (s2) => !s2.endNs || s2.endNs < s2.startNs;
var filtering = (f) => !!f.text.trim() || f.errorsOnly;
function visibleRows(flat, folded, filter) {
  const row = (n, match) => ({ ...n, hasKids: n.span.children.length > 0, match });
  if (!filtering(filter)) {
    const out = [];
    let hideBelow = Infinity;
    for (const n of flat) {
      if (n.depth > hideBelow) continue;
      hideBelow = folded.has(n.span.spanId) ? n.depth : Infinity;
      out.push(row(n, true));
    }
    return out;
  }
  const text = filter.text.trim().toLowerCase();
  const matches = (s2) => (!text || s2.name.toLowerCase().includes(text)) && (!filter.errorsOnly || isErrorSpan(s2));
  const keep = /* @__PURE__ */ new Map();
  const stack2 = [];
  for (const n of flat) {
    while (stack2.length && stack2[stack2.length - 1].depth >= n.depth) stack2.pop();
    stack2.push(n);
    if (matches(n.span)) {
      for (const a of stack2) if (!keep.get(a.span.spanId)) keep.set(a.span.spanId, a === n);
      keep.set(n.span.spanId, true);
    }
  }
  return flat.filter((n) => keep.has(n.span.spanId)).map((n) => row(n, !!keep.get(n.span.spanId)));
}
function timeScale(all, running, nowNs) {
  if (!all.length) return { t0: 0, totalNs: 1 };
  const t0 = Math.min(...all.map((s2) => s2.startNs));
  let end = Math.max(...all.map((s2) => s2.endNs || s2.startNs));
  if (running || all.some(isOpenSpan)) end = Math.max(end, nowNs);
  return { t0, totalNs: end - t0 || 1 };
}
function overrun(roots, all, scale) {
  const root = roots.length === 1 ? roots[0] : null;
  if (!root || isOpenSpan(root)) return null;
  const late = all.filter((s2) => s2 !== root && (s2.endNs || s2.startNs) > root.endNs);
  const lastNs = Math.max(root.endNs, ...late.map((s2) => s2.endNs || s2.startNs));
  const afterMs = (lastNs - root.endNs) / 1e6;
  if (afterMs < 50) return null;
  return {
    atPct: Math.max(0, Math.min(100, (root.endNs - scale.t0) / scale.totalNs * 100)),
    turnMs: (root.endNs - root.startNs) / 1e6,
    afterMs,
    spans: late.length,
    subagent: late.some((s2) => kindOf(s2.name, s2._attrs) === "subagent")
  };
}
function barOf(s2, scale) {
  const open = isOpenSpan(s2);
  const left = Math.max(0, Math.min(100, (s2.startNs - scale.t0) / scale.totalNs * 100));
  const width = open ? 100 - left : Math.min(100 - left, Math.max(0.4, (s2.endNs - s2.startNs) / scale.totalNs * 100));
  return { left, width, open };
}
var num = (v) => v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
function llmPhases(s2) {
  const a = s2._attrs || {};
  const output = num(a["gen_ai.usage.output_tokens"]) ?? num(a["llm.token_count.completion"]);
  const reasoning = num(a["gen_ai.usage.reasoning.output_tokens"]) ?? num(a["llm.token_count.completion_details.reasoning"]);
  if (!output || !reasoning || reasoning <= 0 || !(s2.durationMs > 0) || isOpenSpan(s2)) return null;
  const ttfcS = num(a["gen_ai.response.time_to_first_chunk"]);
  const waitMs = num(a["hermes.api.ttfc_ms"]) ?? (ttfcS == null ? null : ttfcS * 1e3);
  const wait = waitMs == null ? 0 : Math.max(0, Math.min(1, waitMs / s2.durationMs));
  const think = (1 - wait) * Math.min(1, reasoning / output);
  return {
    wait: wait * 100,
    think: think * 100,
    out: (1 - wait - think) * 100,
    waitMs,
    reasoningTokens: reasoning,
    answerTokens: Math.max(0, output - reasoning)
  };
}
function phaseTotals(all) {
  const t = { waitMs: 0, thinkMs: 0, outMs: 0, calls: 0 };
  for (const s2 of all) {
    if (kindOf(s2.name, s2._attrs) !== "api") continue;
    const p = llmPhases(s2);
    if (!p) continue;
    t.waitMs += s2.durationMs * p.wait / 100;
    t.thinkMs += s2.durationMs * p.think / 100;
    t.outMs += s2.durationMs * p.out / 100;
    t.calls += 1;
  }
  return t.calls ? t : null;
}
var isAuxiliary = (a) => a["hermes.query_source"] === "auxiliary" || a["hermes.auxiliary.task"] != null || String(a["hermes.call_role"] ?? "").startsWith("auxiliary");
function dropsOf(calls, summaries) {
  const out = [];
  let si = 0;
  for (let i = 0; i <= calls.length; i++) {
    const prev = calls[i - 1];
    const next = calls[i];
    let last = null;
    let count2 = 0;
    for (; si < summaries.length && (!next || summaries[si].endNs <= next.startNs); si++, count2++) last = summaries[si];
    const before = prev ? prev.input + prev.output : null;
    const after = next ? next.input : null;
    const drop = { at: i, before, after, summaries: count2, summarySpan: last ? last.spanId : null };
    if (last) out.push({ ...drop, atNs: prev ? Math.max(last.endNs, prev.endNs) : last.endNs, reason: "compaction" });
    else if (prev && next && prev.session && next.session && prev.session !== next.session) out.push({ ...drop, atNs: next.startNs, reason: "compaction" });
    else if (prev && next && next.input < prev.input) out.push({ ...drop, atNs: next.startNs, reason: "shrank" });
  }
  return out;
}
function contextLines(all) {
  const byId = new Map(all.map((s2) => [s2.spanId, s2]));
  const up = (s2) => s2.parentSpanId ? byId.get(s2.parentSpanId) : void 0;
  const agentKind = (s2) => kindOf(s2.name, s2._attrs) === "agent";
  const agentOf = (s2) => {
    for (let p = up(s2), i = 0; p && i < 64; p = up(p), i++) {
      if (kindOf(p.name, p._attrs) === "subagent") return p.spanId;
      if (!agentKind(p)) continue;
      for (let q = up(p), j = 0; q && j < 64; q = up(q), j++) if (agentKind(q)) return p.spanId;
    }
    return "";
  };
  const lines = /* @__PURE__ */ new Map();
  const summaries = /* @__PURE__ */ new Map();
  for (const s2 of [...all].sort((a, b) => a.startNs - b.startNs)) {
    if (kindOf(s2.name, s2._attrs) !== "api") continue;
    const a = s2._attrs || {};
    const open = isOpenSpan(s2);
    if (isAuxiliary(a)) {
      if (a["hermes.auxiliary.task"] === "compression" && !open && !isErrorSpan(s2)) {
        const agent2 = agentOf(s2);
        summaries.set(agent2, [...summaries.get(agent2) ?? [], { endNs: s2.endNs, spanId: s2.spanId }]);
      }
      continue;
    }
    const input = num(a["gen_ai.usage.input_tokens"]) ?? num(a["llm.token_count.prompt"]);
    if (input == null || input <= 0) continue;
    const endNs = open ? s2.startNs : s2.endNs;
    const ttfcS = num(a["gen_ai.response.time_to_first_chunk"]);
    const waitMs = num(a["hermes.api.ttfc_ms"]) ?? (ttfcS == null ? null : ttfcS * 1e3);
    const firstNs = Math.min(endNs, s2.startNs + Math.max(0, waitMs ?? 0) * 1e6);
    const output = open ? 0 : num(a["gen_ai.usage.output_tokens"]) ?? num(a["llm.token_count.completion"]) ?? 0;
    const agent = agentOf(s2);
    if (!lines.has(agent)) lines.set(agent, { agent, main: agent === "", calls: [], drops: [] });
    const session = String(a["session.id"] ?? a["gen_ai.conversation.id"] ?? "");
    lines.get(agent).calls.push({ spanId: s2.spanId, name: s2.name, startNs: s2.startNs, firstNs, endNs, input, output: Math.max(0, output), session });
  }
  for (const l of lines.values())
    l.drops = dropsOf(
      l.calls,
      (summaries.get(l.agent) ?? []).sort((a, b) => a.endNs - b.endNs)
    );
  return [...lines.values()].sort((a, b) => Number(b.main) - Number(a.main));
}
function contextPath(line, rowOf, rows) {
  const pts = [];
  const steps = [];
  if (!line.calls.length) return { pts, steps };
  let size = line.calls[0].input;
  let y = 0;
  const to = (tokens, at) => {
    y = Math.max(y, at);
    pts.push([tokens, y]);
  };
  const summaryY = (d) => {
    const r = d && d.summarySpan ? rowOf(d.summarySpan) : null;
    return r == null ? null : r + 0.5;
  };
  line.calls.forEach((c, i) => {
    const r = rowOf(c.spanId);
    const top = r == null ? y : r + 0.25;
    const drop = line.drops.find((d) => d.at === i);
    if (i === 0) to(size, line.main ? 0 : top);
    const sy = summaryY(drop);
    let marked = false;
    if (drop && sy != null && sy >= y && sy <= top) {
      to(size, sy);
      if (i > 0) to(c.input, sy);
      steps.push({ drop, y: sy, from: size, to: c.input });
      size = c.input;
      marked = true;
    }
    to(size, top);
    if (c.input !== size) to(c.input, top);
    if (drop && !marked && i > 0) steps.push({ drop, y, from: size, to: c.input });
    to(c.input + c.output, r == null ? y : r + 0.75);
    size = c.input + c.output;
  });
  const last = line.drops.find((d) => d.at === line.calls.length);
  const ly = summaryY(last);
  if (last && ly != null && ly >= y) {
    to(size, ly);
    steps.push({ drop: last, y: ly, from: size, to: size });
  }
  if (line.main) to(size, rows);
  return { pts, steps };
}
function contextRange(lines, marks = 5) {
  const sizes = lines.flatMap((l) => l.calls.flatMap((c) => [c.input, c.input + c.output]));
  if (!sizes.length) return null;
  const max = Math.max(...sizes);
  const min = Math.min(...sizes);
  if (min === max) return { low: 0, high: max };
  for (let mag = 10 ** Math.floor(Math.log10((max - min) / marks)); ; mag *= 10) {
    for (const m of [1, 2, 2.5, 5]) {
      const step = m * mag;
      const low = Math.floor(min / step) * step;
      if (low + step * marks >= max) return { low, high: low + step * marks };
    }
  }
}

// src/desktop/inspector/context-chart.tsx
function fmtContext(tokens, unit) {
  if (unit === "tokens" || tokens === 0) return fmtInt(Math.round(tokens));
  if (tokens >= 1e6) return `${(tokens / 1e6).toFixed(2)}M`;
  return `${(tokens / 1e3).toFixed(tokens >= 1e5 ? 0 : 1)}k`;
}
function dropLabel(d, unit, short) {
  const word = d.reason === "compaction" ? "compacted" : "context shrank";
  if (short || d.before == null || d.after == null) return word;
  return `${word} ${fmtContext(d.before, unit)} \u2192 ${fmtContext(d.after, unit)}`;
}
var dropTitle = (d, unit, atMs) => `${dropLabel(d, unit)} at ${fmtDurationMs(atMs)}. ` + (d.reason === "shrank" ? "The next model call was sent less than the one before it; the trace does not say why." : d.summaries ? `${d.summaries} summary call${d.summaries === 1 ? "" : "s"} rewrote the conversation.` : "The session id changed between two model calls, which a compaction does.");
function ContextLayer({
  lines,
  rowOf,
  rows,
  t0,
  unit,
  short,
  marks,
  ticks = 5
}) {
  const range = contextRange(lines, ticks);
  if (!range || !rows) return null;
  const x = (tokens) => (tokens - range.low) / (range.high - range.low) * 100;
  const paths = lines.map((l) => ({ line: l, ...contextPath(l, rowOf, rows) }));
  const steps = paths.flatMap((p) => p.steps.map((s2) => ({ ...s2, key: `${p.line.agent}:${s2.drop.at}` })));
  if (marks && !steps.length) return null;
  const d = (pts) => pts.map(([tokens, y], i) => `${i ? "L" : "M"}${x(tokens).toFixed(3)} ${y.toFixed(3)}`).join(" ");
  return /* @__PURE__ */ React24.createElement(
    "div",
    {
      className: cn13("ho-ctx-layer", marks && "ho-ctx-layer-top"),
      style: { height: `calc(${rows} * var(--ho-wf-row-h))` },
      "aria-hidden": marks ? void 0 : true
    },
    /* @__PURE__ */ React24.createElement("span", null),
    /* @__PURE__ */ React24.createElement("span", { className: "ho-ctx-plot" }, marks ? steps.map((m) => {
      const mid = (x(m.from) + x(m.to)) / 2;
      return /* @__PURE__ */ React24.createElement(
        "span",
        {
          key: m.key,
          className: cn13("ho-ctx-mark", mid < 25 && "ho-ctx-mark-start", mid > 75 && "ho-ctx-mark-end"),
          "data-reason": m.drop.reason,
          style: { left: `${mid < 25 ? 0 : mid > 75 ? 100 : mid}%`, top: `${m.y / rows * 100}%` },
          title: dropTitle(m.drop, unit, (m.drop.atNs - t0) / 1e6)
        },
        /* @__PURE__ */ React24.createElement("i", null),
        dropLabel(m.drop, unit, short)
      );
    }) : /* @__PURE__ */ React24.createElement("svg", { viewBox: `0 0 100 ${rows}`, preserveAspectRatio: "none" }, paths.map((p) => /* @__PURE__ */ React24.createElement("path", { key: p.line.agent, className: cn13("ho-ctx-line", !p.line.main && "ho-ctx-line-sub"), d: d(p.pts), vectorEffect: "non-scaling-stroke" })), steps.map(
      (m) => m.from === m.to ? null : /* @__PURE__ */ React24.createElement(
        "path",
        {
          key: m.key,
          className: "ho-ctx-drop",
          d: d([
            [m.from, m.y],
            [m.to, m.y]
          ]),
          vectorEffect: "non-scaling-stroke"
        }
      )
    )))
  );
}
function ContextAxis({ lines, unit, ticks, short }) {
  const range = contextRange(lines, Math.max(1, ticks.length - 1));
  if (!range) return null;
  const subs = lines.filter((l) => !l.main).length;
  const calls = lines.reduce((n, l) => n + l.calls.length, 0);
  return /* @__PURE__ */ React24.createElement(
    "div",
    {
      className: "ho-wf-axis ho-ctx-axis",
      role: "group",
      "aria-label": "Context size",
      title: `The line over the rows is read against this axis: further right is a larger context. It runs down the rows in time; on a model call's row it steps to the call's input and slopes to its input plus output. A step back to the left is a compaction. Helper calls (titles, image descriptions, compaction summaries) are sent their own prompt and are not on the line. ${calls} model call${calls === 1 ? "" : "s"}${subs ? `; ${subs} sub-agent${subs === 1 ? " has its" : "s have their"} own dashed line` : ""}.`
    },
    /* @__PURE__ */ React24.createElement("span", { className: "ho-wf-tree ho-ctx-label" }, /* @__PURE__ */ React24.createElement("i", { className: "ho-ctx-key" }), " ", short ? "context" : `context, ${unit === "tokens" ? "tokens" : "thousands of tokens"}`),
    /* @__PURE__ */ React24.createElement("span", { className: "ho-wf-time" }, ticks.map((t, i) => /* @__PURE__ */ React24.createElement(
      "span",
      {
        key: t.pct,
        className: cn13("ho-wf-tick", i === 0 && "ho-wf-tick-first", i === ticks.length - 1 && "ho-wf-tick-last"),
        style: { left: `${t.pct}%` }
      },
      fmtContext(range.low + (range.high - range.low) * t.pct / 100, unit)
    )))
  );
}

// src/desktop/inspector/waterfall.tsx
var DENSE_FROM = 12;
var DUR_ROOM = 78;
function Row({
  row,
  scale,
  selected,
  focusable,
  onSelect,
  onFold,
  folded,
  turnEndPct
}) {
  const { span, depth, hasKids, match } = row;
  const kind = kindOf(span.name, span._attrs);
  const color = spanColor(span.name, span._attrs);
  const error = isErrorSpan(span);
  const said = React25.useMemo(() => spanLabel({ name: span.name, attributes: span._attrs, status: isErrorSpan(span) ? "ERROR" : "OK" }), [span]);
  const bar = barOf(span, scale);
  const label = bar.open ? "running" : fmtDurationMs(span.durationMs);
  const end = bar.left + bar.width;
  const dur = end <= DUR_ROOM ? "after" : bar.left >= 100 - DUR_ROOM ? "before" : "over";
  const durStyle = dur === "after" ? { left: `${end}%` } : dur === "before" ? { right: `${100 - bar.left}%` } : { right: `${100 - end}%` };
  const phases = kind === "llm" || kind === "api" ? llmPhases(span) : null;
  const phaseTitle = phases ? [
    phases.waitMs == null ? null : `first chunk after ${fmtDurationMs(phases.waitMs)}`,
    `thinking about ${fmtDurationMs(span.durationMs * phases.think / 100)} (${phases.reasoningTokens} tokens)`,
    `answer about ${fmtDurationMs(span.durationMs * phases.out / 100)} (${phases.answerTokens} tokens)`
  ].filter(Boolean).join(" \xB7 ") : void 0;
  return /* @__PURE__ */ React25.createElement(
    "button",
    {
      type: "button",
      role: "treeitem",
      "data-span": span.spanId,
      "aria-level": depth + 1,
      "aria-selected": selected,
      "aria-expanded": hasKids ? !folded : void 0,
      tabIndex: focusable ? 0 : -1,
      className: cn14("ho-row ho-wf-row", !match && "ho-wf-context"),
      onClick: (e) => e.target.closest(".ho-wf-twisty") ? onFold() : onSelect()
    },
    /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-tree" }, Array.from({ length: depth }, (_, i) => /* @__PURE__ */ React25.createElement("span", { key: i, className: "ho-wf-guide", "aria-hidden": "true" })), /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-twisty", "aria-hidden": "true" }, hasKids ? /* @__PURE__ */ React25.createElement("span", { className: cn14("ho-twisty", !folded && "ho-twisty-open") }) : null), /* @__PURE__ */ React25.createElement("span", { className: "ho-kind-dot", style: { background: KIND_COLOR[kind] }, "aria-hidden": "true" }), (kind === "api" || kind === "llm") && imageCall(span._attrs) ? /* @__PURE__ */ React25.createElement(Codicon6, { name: "file-media", className: "ho-wf-image" }) : null, /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-name ho-mono", title: said ? `${span.name}: ${said}` : span.name }, said ? span.name.replace(/^execute_tool /, "") : span.name, said ? /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-said" }, said) : null), span.note ? /* @__PURE__ */ React25.createElement("span", { className: "ho-muted ho-mono ho-wf-note" }, span.note) : null, error ? /* @__PURE__ */ React25.createElement("span", { className: "ho-state-dot ho-state-error", role: "img", "aria-label": "error" }) : null),
    /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-time" }, turnEndPct != null ? /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-mark", style: { left: `${turnEndPct}%` }, "aria-hidden": "true" }) : null, phases ? /* @__PURE__ */ React25.createElement(
      "span",
      {
        className: cn14("ho-wf-bar ho-wf-bar-phased", error && "ho-wf-bar-error"),
        style: { left: `${bar.left}%`, width: `${bar.width}%`, color },
        title: phaseTitle
      },
      /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-phase ho-wf-phase-wait", style: { width: `${phases.wait}%` } }),
      /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-phase ho-wf-phase-think", style: { width: `${phases.think}%` } }),
      /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-phase ho-wf-phase-out", style: { width: `${phases.out}%` } })
    ) : /* @__PURE__ */ React25.createElement(
      "span",
      {
        className: cn14("ho-wf-bar", error && "ho-wf-bar-error", bar.open && "ho-wf-bar-open"),
        style: { left: `${bar.left}%`, width: `${bar.width}%`, background: color }
      }
    ), /* @__PURE__ */ React25.createElement("span", { className: cn14("ho-wf-dur ho-num", `ho-wf-dur-${dur}`), style: durStyle }, label))
  );
}
var LIVE_TICK_MS = 250;
function useNowNs(everyMs) {
  const [, tick] = React25.useReducer((n) => n + 1, 0);
  React25.useEffect(() => {
    if (!everyMs) return;
    const id = setInterval(tick, everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return Date.now() * 1e6;
}
function Axis({ scale, marks }) {
  const ticks = axisTicks(scale.totalNs / 1e6, marks);
  return /* @__PURE__ */ React25.createElement("div", { className: "ho-wf-axis", "aria-hidden": "true" }, /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-tree" }), /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-time" }, ticks.map((t, i) => /* @__PURE__ */ React25.createElement(
    "span",
    {
      key: t.pct,
      className: cn14("ho-wf-tick", i === 0 && "ho-wf-tick-first", i === ticks.length - 1 && "ho-wf-tick-last"),
      style: { left: `${t.pct}%` }
    },
    t.label
  ))));
}
function Waterfall({
  roots,
  all,
  selectedId,
  onSelect,
  running,
  rootRef,
  height,
  width,
  compact,
  live
}) {
  const [folded, setFolded] = React25.useState(() => /* @__PURE__ */ new Set());
  const [text, setText] = React25.useState("");
  const [errorsOnly, setErrorsOnly] = React25.useState(false);
  const listRef = React25.useRef(null);
  const flat = React25.useMemo(() => flatten(collapseSingleAttempts(roots)), [roots]);
  const rows = React25.useMemo(() => visibleRows(flat, folded, { text, errorsOnly }), [flat, folded, text, errorsOnly]);
  const marks = compact ? 3 : 5;
  const moving = !!live && running;
  const nowNs = useNowNs(moving ? LIVE_TICK_MS : 0);
  const scale = timeScale(all, running, nowNs);
  const lastEndNs = moving ? Math.max(scale.t0, ...all.map((s2) => s2.endNs || s2.startNs)) : 0;
  const tailLeft = moving ? Math.max(0, Math.min(100, (lastEndNs - scale.t0) / scale.totalNs * 100)) : 0;
  const pinned = React25.useRef(true);
  React25.useEffect(() => {
    const el = listRef.current;
    if (moving && el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [moving, rows.length]);
  const after = overrun(roots, all, scale);
  const errors = React25.useMemo(() => all.filter(isErrorSpan).length, [all]);
  const totals = React25.useMemo(() => phaseTotals(all), [all]);
  const { contextChart = "k", rowDensity = "regular" } = useValue8($prefs);
  const dense = rowDensity === "dense";
  const context = React25.useMemo(() => contextChart === "off" ? [] : contextLines(all), [all, contextChart]);
  const rowOf = React25.useMemo(() => {
    const at = new Map(rows.map((r, i) => [r.span.spanId, i]));
    const parent = new Map(all.map((sp) => [sp.spanId, sp.parentSpanId]));
    return (id) => {
      for (let cur = id, i = 0; cur && i < 64; cur = parent.get(cur), i++) {
        const row = at.get(cur);
        if (row != null) return row;
      }
      return null;
    };
  }, [rows, all]);
  const ctx2 = { lines: context, rowOf, rows: rows.length, t0: scale.t0, unit: contextChart, short: compact, ticks: marks };
  const focusId = rows.some((r) => r.span.spanId === selectedId) ? selectedId : rows[0]?.span.spanId;
  const fold = (id, on) => setFolded((prev) => {
    const next = new Set(prev);
    if (on ?? !next.has(id)) next.add(id);
    else next.delete(id);
    return next;
  });
  const move = (id) => {
    onSelect(id);
    const rowEls = listRef.current ? Array.from(listRef.current.querySelectorAll("[data-span]")) : [];
    rowEls.find((el) => el.dataset.span === id)?.focus();
  };
  const onKeyDown = (e) => {
    const at = rows.findIndex((r) => r.span.spanId === selectedId);
    const cur = rows[at];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) move(next.span.spanId);
    } else if (e.key === "ArrowRight" && cur?.hasKids) {
      if (folded.has(cur.span.spanId)) fold(cur.span.spanId, false);
      else if (rows[at + 1]) move(rows[at + 1].span.spanId);
    } else if (e.key === "ArrowLeft" && cur) {
      if (cur.hasKids && !folded.has(cur.span.spanId)) fold(cur.span.spanId, true);
      else if (cur.span.parentSpanId && rows.some((r) => r.span.spanId === cur.span.parentSpanId)) move(cur.span.parentSpanId);
    } else if (e.key === "Home" && rows[0]) move(rows[0].span.spanId);
    else if (e.key === "End" && rows.length) move(rows[rows.length - 1].span.spanId);
    else return;
    e.preventDefault();
  };
  return /* @__PURE__ */ React25.createElement(
    "section",
    {
      className: cn14("ho-wf", height ? "ho-wf-sized" : null, compact && "ho-wf-compact", moving && "ho-wf-live", dense && "ho-wf-dense"),
      "aria-label": "Spans",
      ref: rootRef,
      style: height || width ? { "--ho-wf-h": height ? `${height}px` : void 0, "--ho-wf-w": width ? `${width}px` : void 0 } : void 0
    },
    compact ? null : /* @__PURE__ */ React25.createElement("div", { className: "ho-wf-bar-tools" }, /* @__PURE__ */ React25.createElement(SearchField2, { placeholder: "Filter spans", value: text, onChange: setText, onClear: () => setText(""), "aria-label": "Filter spans" }), /* @__PURE__ */ React25.createElement(
      SegmentedControl5,
      {
        options: [
          { id: "all", label: `All ${all.length}` },
          { id: "errors", label: `Errors ${errors}` }
        ],
        value: errorsOnly ? "errors" : "all",
        onChange: (id) => setErrorsOnly(id === "errors"),
        sizing: "content"
      }
    ), /* @__PURE__ */ React25.createElement("span", { className: "ho-spacer" }), totals ? /* @__PURE__ */ React25.createElement(
      "span",
      {
        className: "ho-wf-legend ho-muted",
        "aria-label": "How a model call's bar divides, with the time in each state",
        title: `Over ${totals.calls} model call${totals.calls === 1 ? "" : "s"} that reported reasoning tokens. The wait is measured; thinking and answer are the rest of each call, divided by its tokens.`
      },
      /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-key ho-wf-phase-wait" }),
      " wait ",
      /* @__PURE__ */ React25.createElement("b", { className: "ho-num" }, fmtDurationMs(totals.waitMs)),
      /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-key ho-wf-phase-think" }),
      " thinking ",
      /* @__PURE__ */ React25.createElement("b", { className: "ho-num" }, fmtDurationMs(totals.thinkMs)),
      /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-key ho-wf-phase-out" }),
      " answer ",
      /* @__PURE__ */ React25.createElement("b", { className: "ho-num" }, fmtDurationMs(totals.outMs))
    ) : null, dense || all.length > DENSE_FROM ? /* @__PURE__ */ React25.createElement(
      SegmentedControl5,
      {
        options: [
          { id: "regular", label: "Regular" },
          { id: "dense", label: "Dense" }
        ],
        value: rowDensity,
        onChange: (id) => setPref("rowDensity", id),
        sizing: "content"
      }
    ) : null, /* @__PURE__ */ React25.createElement(IconButton, { codicon: "expand-all", label: "Expand all", onClick: () => setFolded(/* @__PURE__ */ new Set()) }), /* @__PURE__ */ React25.createElement(
      IconButton,
      {
        codicon: "collapse-all",
        label: "Collapse all",
        onClick: () => setFolded(new Set(all.filter((s2) => s2.children.length).map((s2) => s2.spanId)))
      }
    )),
    after ? /* @__PURE__ */ React25.createElement("p", { className: "ho-wf-after" }, /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-mark-key", "aria-hidden": "true" }), "The turn ended at ", fmtDurationMs(after.turnMs), ".", " ", after.subagent ? "A sub-agent it started in the background" : `${after.spans} span${after.spans === 1 ? "" : "s"}`, " ran on for", " ", fmtDurationMs(after.afterMs), " more.") : null,
    /* @__PURE__ */ React25.createElement(Axis, { scale, marks }),
    /* @__PURE__ */ React25.createElement(
      "div",
      {
        className: "ho-wf-rows",
        role: "tree",
        "aria-label": "Span tree",
        ref: listRef,
        onKeyDown,
        onScroll: (e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }
      },
      /* @__PURE__ */ React25.createElement("div", { className: "ho-wf-rows-inner" }, context.length ? /* @__PURE__ */ React25.createElement(ContextLayer, { ...ctx2 }) : null, rows.length === 0 ? /* @__PURE__ */ React25.createElement("p", { className: "ho-wf-empty ho-muted" }, errorsOnly && !text ? "No span in this trace failed." : "No span name matches the filter.") : rows.map((r) => /* @__PURE__ */ React25.createElement(
        Row,
        {
          key: r.span.spanId,
          row: r,
          scale,
          selected: r.span.spanId === selectedId,
          focusable: r.span.spanId === focusId,
          folded: folded.has(r.span.spanId),
          turnEndPct: after ? after.atPct : null,
          onSelect: () => onSelect(r.span.spanId),
          onFold: () => fold(r.span.spanId)
        }
      )), context.length ? /* @__PURE__ */ React25.createElement(ContextLayer, { ...ctx2, marks: true }) : null, moving ? /* @__PURE__ */ React25.createElement(
        "div",
        {
          className: "ho-row ho-wf-row ho-wf-tail",
          role: "status",
          title: "A span is stored when it finishes, so the step that is running now has no row yet. This is the time since the last one finished."
        },
        /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-tree" }, /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-twisty", "aria-hidden": "true" }), /* @__PURE__ */ React25.createElement("span", { className: "ho-state-dot ho-state-running", "aria-hidden": "true" }), /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-name" }, "working")),
        /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-time" }, /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-bar ho-wf-bar-open ho-wf-bar-tail", style: { left: `${tailLeft}%`, width: `${100 - tailLeft}%` } }), /* @__PURE__ */ React25.createElement("span", { className: "ho-wf-dur ho-wf-dur-over ho-num", style: { right: 0 } }, fmtDurationMs(Math.max(0, (nowNs - lastEndNs) / 1e6))))
      ) : null)
    ),
    context.length ? /* @__PURE__ */ React25.createElement(ContextAxis, { lines: context, unit: contextChart, ticks: axisTicks(scale.totalNs / 1e6, marks), short: compact }) : null
  );
}

// src/desktop/inspector/index.tsx
function SpanPath({ span, all, onSelect }) {
  const byId = new Map(all.map((s2) => [s2.spanId, s2]));
  const path = [];
  for (let s2 = span; s2 && path.length < 64; s2 = s2.parentSpanId ? byId.get(s2.parentSpanId) : void 0) path.unshift(s2);
  return /* @__PURE__ */ React26.createElement("nav", { className: "ho-insp-path", "aria-label": "Where this span is in the trace" }, path.map((s2, i) => /* @__PURE__ */ React26.createElement(React26.Fragment, { key: s2.spanId }, i ? /* @__PURE__ */ React26.createElement("span", { className: "ho-muted" }, "\u203A") : null, /* @__PURE__ */ React26.createElement(
    "button",
    {
      type: "button",
      className: cn15("ho-insp-path-step ho-mono", s2 === span && "ho-insp-path-here"),
      title: s2.name,
      onClick: () => onSelect(s2.spanId)
    },
    s2.name
  ))));
}
var BESIDE_PX = 980;
function TraceInspector({ traceId, row, source, onClose }) {
  const { detail, loading, error, running, refetch } = useTraceDetail(source, traceId, row);
  const { backends } = useSourceInfo();
  const narrow = useNarrow();
  const { waterfallHeight, waterfallHidden, waterfallWidth } = useValue9($layout);
  const full = useValue9($fullScreen);
  const wfRef = React26.useRef(null);
  const rootRef = React26.useRef(null);
  const beside = useAtLeast(rootRef, BESIDE_PX) && !narrow;
  React26.useEffect(() => () => $fullScreen.set(false), []);
  React26.useEffect(() => {
    if (!full) return;
    const onKey = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) $fullScreen.set(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  const [selected, setSelected] = React26.useState(null);
  React26.useEffect(() => setSelected(null), [traceId, source]);
  if (!detail) {
    return /* @__PURE__ */ React26.createElement("div", { className: "ho-insp", ref: rootRef }, /* @__PURE__ */ React26.createElement("div", { className: "ho-insp-title-row ho-insp-bare" }, /* @__PURE__ */ React26.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React26.createElement(IconButton, { codicon: "close", label: "Close", onClick: onClose })), error ? /* @__PURE__ */ React26.createElement(Fault, { error, onRetry: () => void refetch() }) : loading ? /* @__PURE__ */ React26.createElement(Busy, null) : /* @__PURE__ */ React26.createElement(Blank, { title: "Trace not found" }, "The source has no trace with this id."));
  }
  const span = selected && detail.all.find((s2) => s2.spanId === selected) || detail.roots[0] || null;
  const backend = backends.find((b) => b.name === source);
  const order = flatten(detail.roots).map((r) => r.span);
  const at = span ? order.indexOf(span) : -1;
  const step = (by) => order[at + by] && setSelected(order[at + by].spanId);
  const tools = narrow ? null : /* @__PURE__ */ React26.createElement(React26.Fragment, null, waterfallHidden ? /* @__PURE__ */ React26.createElement(React26.Fragment, null, /* @__PURE__ */ React26.createElement("span", { className: "ho-muted ho-num" }, at + 1, " of ", order.length), /* @__PURE__ */ React26.createElement(IconButton, { codicon: "arrow-up", label: "Previous span", disabled: at <= 0, onClick: () => step(-1) }), /* @__PURE__ */ React26.createElement(IconButton, { codicon: "arrow-down", label: "Next span", disabled: at < 0 || at >= order.length - 1, onClick: () => step(1) })) : null, /* @__PURE__ */ React26.createElement(
    IconButton,
    {
      codicon: waterfallHidden ? "chevron-down" : "chevron-up",
      label: waterfallHidden ? "Show the waterfall" : "Hide the waterfall",
      onClick: () => setLayout({ waterfallHidden: !waterfallHidden })
    }
  ));
  const folded = waterfallHidden && !narrow;
  return /* @__PURE__ */ React26.createElement("div", { className: cn15("ho-insp", narrow && "ho-insp-narrow", beside && "ho-insp-beside"), "aria-label": `Trace ${detail.title}`, role: "region", ref: rootRef }, /* @__PURE__ */ React26.createElement(
    InspectorHeader,
    {
      detail,
      uiLabel: backend ? backend.name : null,
      onClose,
      onWatch: source === LOCAL ? () => watch(traceId, !detail.partial) : void 0
    }
  ), error ? /* @__PURE__ */ React26.createElement(Fault, { error, onRetry: () => void refetch() }) : null, detail.all.length === 0 ? loading ? /* @__PURE__ */ React26.createElement(Busy, { label: "Loading spans" }) : /* @__PURE__ */ React26.createElement(Blank, { title: "No spans" }, "The source answered this trace without any spans.") : /* @__PURE__ */ React26.createElement("div", { className: "ho-insp-body" }, folded ? span ? /* @__PURE__ */ React26.createElement(SpanPath, { span, all: detail.all, onSelect: setSelected }) : null : /* @__PURE__ */ React26.createElement(React26.Fragment, null, /* @__PURE__ */ React26.createElement(
    Waterfall,
    {
      roots: detail.roots,
      all: detail.all,
      selectedId: span?.spanId ?? null,
      onSelect: setSelected,
      running,
      rootRef: wfRef,
      height: narrow || beside ? null : waterfallHeight,
      width: beside ? waterfallWidth : null
    }
  ), narrow ? null : beside ? /* @__PURE__ */ React26.createElement(
    Resizer,
    {
      axis: "x",
      label: "Resize the waterfall",
      target: wfRef,
      onSize: (px) => setLayout({ waterfallWidth: Math.max(280, px) }),
      onReset: () => setLayout({ waterfallWidth: null })
    }
  ) : /* @__PURE__ */ React26.createElement(
    Resizer,
    {
      axis: "y",
      label: "Resize the waterfall",
      target: wfRef,
      onSize: (px) => setLayout({ waterfallHeight: Math.max(72, px) }),
      onReset: () => setLayout({ waterfallHeight: null })
    }
  )), span ? /* @__PURE__ */ React26.createElement(SpanPanel, { span, detail, source, tools }) : null));
}

// src/desktop/rows.tsx
import * as React27 from "react";
import { Badge as Badge3, cn as cn16 } from "@hermes/plugin-sdk";
function turnState(row) {
  return row.error || row.lost ? "error" : row.partial ? "running" : "ok";
}
var PLAIN_ROOTS = /* @__PURE__ */ new Set([SPAN_TURN, "invoke_agent hermes.session"]);
function turnTitle(row) {
  return row.inPreview || (PLAIN_ROOTS.has(row.rootName) ? "Turn with no recorded prompt" : row.rootName);
}
function subagentNote(s2) {
  const parts2 = [`+${s2.count} subagent${s2.count === 1 ? "" : "s"}`];
  const tokens = fmtTokens(s2.tokens);
  if (tokens) parts2.push(`${tokens} tok`);
  if (s2.cost != null) parts2.push(fmtCostExact(s2.cost));
  return parts2.join(" \xB7 ");
}
function TurnMeta({ row }) {
  const tokens = fmtTokens(row.tokens);
  return /* @__PURE__ */ React27.createElement("span", { className: "ho-turn-meta" }, row.inPreview && !PLAIN_ROOTS.has(row.rootName) ? /* @__PURE__ */ React27.createElement("span", { className: "ho-mono" }, row.rootName) : null, row.model ? /* @__PURE__ */ React27.createElement("span", { className: "ho-mono" }, row.model) : null, row.service && row.service !== "hermes" ? /* @__PURE__ */ React27.createElement("span", null, row.service) : null, row.spanCount != null ? /* @__PURE__ */ React27.createElement("span", null, row.spanCount, " span", row.spanCount === 1 ? "" : "s") : null, tokens ? /* @__PURE__ */ React27.createElement("span", null, tokens, " tok") : null, row.cost != null ? /* @__PURE__ */ React27.createElement("span", null, fmtCostExact(row.cost)) : null, row.subagents ? /* @__PURE__ */ React27.createElement("span", null, subagentNote(row.subagents)) : null);
}
function TurnRow({ row, selected, onOpen, compact }) {
  const state = turnState(row);
  return /* @__PURE__ */ React27.createElement(
    "button",
    {
      type: "button",
      className: cn16("ho-row ho-turn", compact && "ho-turn-compact"),
      "aria-current": selected ? "true" : void 0,
      onClick: () => onOpen(row)
    },
    /* @__PURE__ */ React27.createElement(StateDot, { state, label: state === "ok" ? "finished" : state === "error" ? row.lost ? "never finished" : "error" : "in progress" }),
    /* @__PURE__ */ React27.createElement("span", { className: "ho-turn-main" }, /* @__PURE__ */ React27.createElement("span", { className: "ho-turn-head" }, /* @__PURE__ */ React27.createElement(KindDot, { kind: row.rootKind }), /* @__PURE__ */ React27.createElement("span", { className: "ho-turn-name", title: row.inPreview || void 0 }, turnTitle(row)), row.toolName ? /* @__PURE__ */ React27.createElement(Badge3, { variant: "muted", size: "xs" }, row.toolName) : null, row.background ? /* @__PURE__ */ React27.createElement(Badge3, { variant: "muted", size: "xs", title: "A turn Hermes ran on its own, such as the background memory and skill review" }, "background") : null, row.partial ? /* @__PURE__ */ React27.createElement(
      Badge3,
      {
        variant: row.lost ? "muted" : "default",
        size: "xs",
        title: row.lost ? "No process reports this turn as running any more: the one that ran it went away" : void 0
      },
      row.lost ? "never finished" : "in progress"
    ) : null, /* @__PURE__ */ React27.createElement("span", { className: "ho-turn-when" }, /* @__PURE__ */ React27.createElement("span", { className: "ho-num" }, fmtDurationMs(row.durationMs)), row.startNs ? /* @__PURE__ */ React27.createElement("span", { className: "ho-muted" }, fmtTimeAgo(row.startNs)) : null)), !compact && row.outPreview ? /* @__PURE__ */ React27.createElement("span", { className: "ho-turn-preview ho-turn-out" }, row.outPreview) : null, /* @__PURE__ */ React27.createElement(TurnMeta, { row }))
  );
}

// src/desktop/views/live.tsx
var LOST_AFTER_NS = 25e9;
function RunningNow({ channels, nowNs, compact }) {
  return /* @__PURE__ */ React28.createElement("section", { className: "ho-now", "aria-label": "Running now" }, channels.map((c) => /* @__PURE__ */ React28.createElement("button", { key: c.traceId, type: "button", className: "ho-now-row", "data-tone": c.tone, onClick: () => watch(c.traceId) }, /* @__PURE__ */ React28.createElement("span", { className: "ho-now-time ho-num" }, clock(nowNs - c.start)), /* @__PURE__ */ React28.createElement("span", { className: "ho-now-main" }, /* @__PURE__ */ React28.createElement("span", { className: "ho-now-doing" }, clip(c.doing, 160)), /* @__PURE__ */ React28.createElement("span", { className: "ho-now-prompt" }, clip(c.prompt, 200) || "No recorded prompt")), compact ? null : /* @__PURE__ */ React28.createElement("span", { className: "ho-now-watch" }, "Watch"))));
}
function LiveView() {
  const status2 = useLiveStatus();
  const storeOff = status2.data?.live === false;
  const hours = useValue10($range);
  const turns = useRecentTurns(!storeOff, hours);
  const open = useValue10($openTrace);
  const mcpPrefs = useValue10($prefs);
  const { showPings } = mcpPrefs;
  const paused = useValue10($paused);
  const now = useChannels(1e3, !storeOff && !paused);
  const channels = now.data?.channels ?? [];
  if (storeOff) {
    return /* @__PURE__ */ React28.createElement(Blank, { title: "The local store is off" }, status2.data?.reason || "Set local_store.enabled: true in hermes_otel.yaml (it is on by default), then run a turn.", status2.data?.path ? /* @__PURE__ */ React28.createElement("div", { className: "ho-mono" }, status2.data.path) : null);
  }
  const all = turns.data || [];
  const rows = all.filter((t) => !hidesMcp(mcpPrefs, t.rootName, t.error));
  const nowNs = now.data?.nowNs;
  const ended = rows.filter((t) => !channels.some((c) => c.traceId === t.traceId)).map((t) => t.partial && nowNs && nowNs - t.endNs > LOST_AFTER_NS ? { ...t, lost: true } : t);
  const hiddenPings = all.length - rows.length;
  const stats = deriveStats(rows);
  const kinds = Object.keys(stats.byKind).sort((a, b) => (stats.byKind[b] || 0) - (stats.byKind[a] || 0)).slice(0, 7);
  const error = fault(turns.error) || fault(status2.error);
  const list2 = /* @__PURE__ */ React28.createElement(React28.Fragment, null, open ? null : /* @__PURE__ */ React28.createElement("div", { className: "ho-live-top" }, /* @__PURE__ */ React28.createElement("div", { className: "ho-stats" }, /* @__PURE__ */ React28.createElement(Stat, { label: "Cost", value: stats.cost != null ? fmtCost(stats.cost) : null, sub: stats.cost == null ? "no pricing data" : void 0 }), /* @__PURE__ */ React28.createElement(Stat, { label: "Tokens", value: stats.tokens != null ? fmtInt(stats.tokens) : null, sub: stats.tokens == null ? "not recorded" : void 0 }), /* @__PURE__ */ React28.createElement(Stat, { label: "Turns", value: fmtInt(stats.turns) }), /* @__PURE__ */ React28.createElement(Stat, { label: "Spans", value: stats.spans != null ? fmtInt(stats.spans) : null }), /* @__PURE__ */ React28.createElement(Stat, { label: "Errors", value: fmtInt(stats.errors), tone: stats.errors ? "bad" : void 0 })), /* @__PURE__ */ React28.createElement("div", { className: "ho-live-activity" }, /* @__PURE__ */ React28.createElement(Bars, { values: activityBuckets(rows), label: `spans finished per ${BUCKET_S} seconds over the last ${BUCKETS * BUCKET_S} seconds` }), /* @__PURE__ */ React28.createElement("div", { className: "ho-live-kinds" }, kinds.map((k) => /* @__PURE__ */ React28.createElement("span", { key: k, className: "ho-kind-tag" }, /* @__PURE__ */ React28.createElement(KindDot, { kind: k }), k.replace("_", " "), " ", /* @__PURE__ */ React28.createElement("span", { className: "ho-num" }, stats.byKind[k])))))), channels.length ? /* @__PURE__ */ React28.createElement(RunningNow, { channels, nowNs: now.data?.nowNs ?? 0, compact: !!open }) : null, error ? /* @__PURE__ */ React28.createElement(Fault, { error, onRetry: () => void turns.refetch() }) : null, status2.data?.write_error ? /* @__PURE__ */ React28.createElement(Fault, { error: { status: null, kind: "config", text: "The local store could not be written", detail: String(status2.data.write_error), hint: null } }) : null, /* @__PURE__ */ React28.createElement("div", { className: "ho-list-caption" }, /* @__PURE__ */ React28.createElement("span", null, "Last ", lookbackLabel(hours), ", newest ", RECENT_TURNS, " turns"), /* @__PURE__ */ React28.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React28.createElement("label", { className: "ho-inline-toggle" }, /* @__PURE__ */ React28.createElement(Switch, { size: "xs", checked: showPings, onCheckedChange: (on) => setPref("showPings", on), "aria-label": "Show MCP connection traffic" }), "MCP traffic", hiddenPings ? ` (${hiddenPings} hidden)` : "")), turns.isLoading ? /* @__PURE__ */ React28.createElement(Busy, null) : ended.length === 0 && channels.length ? null : ended.length === 0 ? /* @__PURE__ */ React28.createElement(Blank, { title: "Waiting for activity" }, "Send a message in any chat. Each turn appears here as it runs; open one to see every span, its timing and its attributes.") : /* @__PURE__ */ React28.createElement("div", { className: "ho-rows" }, ended.map((row) => /* @__PURE__ */ React28.createElement(TurnRow, { key: row.traceId, row, compact: !!open, selected: open?.traceId === row.traceId, onOpen: (r) => openTrace(r.traceId, r, LOCAL) }))));
  return /* @__PURE__ */ React28.createElement(Split, { open: !!open, list: list2, detail: open ? /* @__PURE__ */ React28.createElement(TraceInspector, { traceId: open.traceId, row: open.row, source: LOCAL, onClose: closeTrace }) : null });
}

// src/desktop/views/logs.tsx
import * as React31 from "react";
import { Button as Button5, SearchField as SearchField3, useQuery as useQuery5, useValue as useValue11 } from "@hermes/plugin-sdk";

// src/desktop/logs/filters.tsx
import * as React29 from "react";
import { Badge as Badge4, Button as Button4, Input as Input2, Popover as Popover3, PopoverContent as PopoverContent3, PopoverTrigger as PopoverTrigger3, SegmentedControl as SegmentedControl6, Switch as Switch2, cn as cn17 } from "@hermes/plugin-sdk";
var LEVEL_OPTIONS = LOG_LEVELS.map((l) => ({ id: l.value, label: l.value === "0" ? "All" : l.label.split("+")[0] }));
function LevelControl({ value: value2, onChange }) {
  return /* @__PURE__ */ React29.createElement(SegmentedControl6, { options: LEVEL_OPTIONS, value: value2, onChange, sizing: "content", "aria-label": "Minimum level" });
}
var POPOVER_KEYS = ["logger", "session", "traceId", "events"];
var ANY = "__any";
var TIME_OPTIONS = [
  { id: "clock", label: "Clock" },
  { id: "date", label: "Date" },
  { id: "ago", label: "Ago" }
];
function FiltersPopover({
  filters,
  loggers,
  onApply,
  times,
  onTimes
}) {
  const [draft, setDraft] = React29.useState(filters);
  React29.useEffect(() => setDraft(filters), [filters]);
  const set = (key, value2) => setDraft({ ...draft, [key]: value2 });
  const count2 = activeLogFilters(filters).filter((f) => POPOVER_KEYS.includes(f.key)).length;
  const loggerOptions = [
    { value: ANY, label: "Any logger" },
    ...draft.logger && !loggers.some((l) => l.logger === draft.logger) ? [{ value: draft.logger, label: draft.logger }] : [],
    ...loggers.map((l) => ({ value: l.logger, label: `${l.logger} (${fmtInt(l.count)})` }))
  ];
  const submit = (e) => {
    e.preventDefault();
    onApply(draft);
  };
  return /* @__PURE__ */ React29.createElement(Popover3, null, /* @__PURE__ */ React29.createElement(PopoverTrigger3, { asChild: true }, /* @__PURE__ */ React29.createElement(Button4, { variant: "ghost", size: "xs", "aria-label": count2 ? `Filters, ${count2} set` : "Filters" }, "Filters", count2 ? /* @__PURE__ */ React29.createElement(Badge4, { variant: "default", size: "xs" }, count2) : null)), /* @__PURE__ */ React29.createElement(PopoverContent3, { align: "end", className: "ho-log-popover" }, /* @__PURE__ */ React29.createElement("form", { className: "ho-log-form", onSubmit: submit }, /* @__PURE__ */ React29.createElement("label", { className: "ho-log-field" }, /* @__PURE__ */ React29.createElement("span", null, "Logger"), /* @__PURE__ */ React29.createElement(Pick, { value: draft.logger || ANY, onChange: (v) => set("logger", v === ANY ? "" : v), options: loggerOptions, label: "Logger" })), /* @__PURE__ */ React29.createElement("label", { className: "ho-log-field" }, /* @__PURE__ */ React29.createElement("span", null, "Session"), /* @__PURE__ */ React29.createElement(
    Input2,
    {
      size: "xs",
      className: "ho-mono",
      value: draft.session,
      placeholder: "session id",
      "aria-label": "Session id",
      onChange: (e) => set("session", e.target.value)
    }
  )), /* @__PURE__ */ React29.createElement("label", { className: "ho-log-field" }, /* @__PURE__ */ React29.createElement("span", null, "Trace"), /* @__PURE__ */ React29.createElement(
    Input2,
    {
      size: "xs",
      className: "ho-mono",
      value: draft.traceId,
      placeholder: "trace id",
      "aria-label": "Trace id",
      onChange: (e) => set("traceId", e.target.value)
    }
  )), /* @__PURE__ */ React29.createElement("label", { className: "ho-log-field ho-log-field-inline" }, /* @__PURE__ */ React29.createElement(
    Switch2,
    {
      size: "xs",
      checked: draft.eventsOnly || !!draft.eventName,
      "aria-label": "Structured events only",
      onCheckedChange: (on) => setDraft({ ...draft, eventsOnly: on, eventName: on ? draft.eventName : "" })
    }
  ), /* @__PURE__ */ React29.createElement("span", null, "Structured events only (hermes.* and GenAI events)")), /* @__PURE__ */ React29.createElement("label", { className: "ho-log-field" }, /* @__PURE__ */ React29.createElement("span", null, "Event name"), /* @__PURE__ */ React29.createElement(
    Input2,
    {
      size: "xs",
      className: "ho-mono",
      value: draft.eventName,
      placeholder: "hermes.tool.call",
      "aria-label": "Event name",
      onChange: (e) => set("eventName", e.target.value)
    }
  )), /* @__PURE__ */ React29.createElement("div", { className: "ho-log-form-actions" }, /* @__PURE__ */ React29.createElement(
    Button4,
    {
      type: "button",
      variant: "ghost",
      size: "xs",
      onClick: () => setDraft({ ...draft, logger: "", session: "", traceId: "", eventsOnly: false, eventName: "" })
    },
    "Clear"
  ), /* @__PURE__ */ React29.createElement(Button4, { type: "submit", variant: "default", size: "xs" }, "Apply")), /* @__PURE__ */ React29.createElement("div", { className: "ho-log-field ho-log-field-inline" }, /* @__PURE__ */ React29.createElement("span", null, "Times"), /* @__PURE__ */ React29.createElement(SegmentedControl6, { options: TIME_OPTIONS, value: times, onChange: onTimes, sizing: "content", "aria-label": "Time format" })))));
}
function FilterChips({ filters, onChange, onLeaveContext }) {
  const chips = activeLogFilters(filters).filter((f) => f.key !== "minLevel" && f.key !== "text");
  if (!chips.length) return null;
  return /* @__PURE__ */ React29.createElement("div", { className: "ho-log-chips" }, chips.map((c) => /* @__PURE__ */ React29.createElement(
    "button",
    {
      key: c.key,
      type: "button",
      className: "ho-log-chip",
      "aria-label": `Remove filter ${c.label}`,
      onClick: () => c.key === "context" ? onLeaveContext() : onChange(clearLogFilter(filters, c.key))
    },
    /* @__PURE__ */ React29.createElement("span", { className: "ho-log-chip-text" }, c.label),
    /* @__PURE__ */ React29.createElement("span", { "aria-hidden": "true" }, "\xD7")
  )));
}
var WINDOWS = [
  { id: "10", label: "\xB110 s" },
  { id: "30", label: "\xB130 s" },
  { id: "60", label: "\xB11 m" },
  { id: "300", label: "\xB15 m" }
];
function WindowControl({ seconds, onChange }) {
  const options = WINDOWS.some((w) => Number(w.id) === seconds) ? WINDOWS : [...WINDOWS, { id: String(seconds), label: `\xB1${seconds} s` }];
  return /* @__PURE__ */ React29.createElement(SegmentedControl6, { options, value: String(seconds), onChange: (id) => onChange(Number(id)), sizing: "content", "aria-label": "Context window" });
}
function LevelCounts({ rows }) {
  const c = severityCounts(rows);
  const buckets = timeBuckets(rows, 32);
  const max = Math.max(1, ...buckets.map((b) => b.total));
  const levels = [
    { key: "ERROR", label: "error" },
    { key: "WARN", label: "warn" },
    { key: "INFO", label: "info" },
    { key: "DEBUG", label: "debug" },
    { key: "OTHER", label: "other" }
  ];
  return /* @__PURE__ */ React29.createElement("div", { className: "ho-log-counts" }, levels.filter((l) => c.bySeverity[l.key] || l.key === "ERROR" || l.key === "WARN").map((l) => /* @__PURE__ */ React29.createElement("span", { key: l.key, className: "ho-log-count" }, /* @__PURE__ */ React29.createElement("span", { className: cn17("ho-log-count-dot", `ho-lv-${l.key.toLowerCase()}`), "aria-hidden": "true" }), /* @__PURE__ */ React29.createElement("span", { className: "ho-num" }, fmtInt(c.bySeverity[l.key])), " ", l.label)), c.events ? /* @__PURE__ */ React29.createElement("span", { className: "ho-log-count" }, /* @__PURE__ */ React29.createElement("span", { className: "ho-num" }, fmtInt(c.events)), " event", c.events === 1 ? "" : "s") : null, buckets.length > 1 ? /* @__PURE__ */ React29.createElement("span", { className: "ho-log-strip", role: "img", "aria-label": "Lines over the page's time span, oldest left; errors and warnings marked" }, buckets.map((b, i) => /* @__PURE__ */ React29.createElement(
    "span",
    {
      key: i,
      className: cn17("ho-log-strip-bar", b.errors ? "ho-lv-error" : b.warns ? "ho-lv-warn" : null),
      style: { height: `${b.total ? Math.max(12, b.total / max * 100) : 0}%` }
    }
  ))) : null);
}

// src/desktop/logs/scroll.ts
import * as React30 from "react";
var NEAR = 24;
function firstVisible(el) {
  for (const row of Array.from(el.querySelectorAll("[data-key]"))) {
    const offset = row.offsetTop - el.scrollTop;
    if (offset + row.offsetHeight > 0) return { key: row.dataset.key || "", offset };
  }
  return null;
}
function useReadingPlace(ref, rows, tail) {
  const anchor = React30.useRef(null);
  const [atEnd, setAtEnd] = React30.useState(true);
  const onScroll = React30.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    anchor.current = el.scrollTop > NEAR ? firstVisible(el) : null;
    setAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR * 3);
  }, [ref]);
  React30.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (tail) {
      if (atEnd) el.scrollTop = el.scrollHeight;
      return;
    }
    const a = anchor.current;
    if (!a) return;
    const row = Array.from(el.querySelectorAll("[data-key]")).find((r) => r.dataset.key === a.key);
    if (row) el.scrollTop = row.offsetTop - a.offset;
  }, [rows, tail]);
  const jumpToEnd = React30.useCallback(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
    setAtEnd(true);
  }, [ref]);
  return { onScroll, atEnd, jumpToEnd };
}

// src/desktop/views/logs.tsx
var TEXT_DEBOUNCE_MS = 350;
function useLogPage(source, filters, pageSize, before, enabled, follow) {
  const scope = useScope();
  const pollMs = usePollMs();
  return useQuery5({
    queryKey: [...scope, "logs", source, filters, pageSize, before],
    queryFn: () => client.logs(source, filters, pageSize, before),
    enabled,
    refetchInterval: follow ? pollMs : false,
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous
  });
}
function useLoggers(source, lookback, enabled) {
  const scope = useScope();
  return useQuery5({
    queryKey: [...scope, "loggers", source, lookback],
    queryFn: () => client.loggers(source, lookback),
    enabled,
    staleTime: 3e4,
    retry: 1
  });
}
function useCursors(searchKey) {
  const [state, setState] = React31.useState({ key: searchKey, cursors: [] });
  const cursors = state.key === searchKey ? state.cursors : [];
  const set = (next) => setState({ key: searchKey, cursors: next });
  return {
    cursors,
    older: (before) => set([...cursors, before]),
    newer: () => set(cursors.slice(0, -1)),
    newest: () => set([])
  };
}
function useTextDraft(applied, apply) {
  const [draft, setDraft] = React31.useState(applied);
  const latest = React31.useRef(apply);
  latest.current = apply;
  React31.useEffect(() => setDraft(applied), [applied]);
  React31.useEffect(() => {
    if (draft === applied) return;
    const t = setTimeout(() => latest.current(draft), TEXT_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [draft, applied]);
  return [draft, setDraft];
}
function LogsView() {
  const info = useSourceInfo();
  const filters = useValue11($logFilters);
  const paused = useValue11($paused);
  const liveStatus = useLiveStatus();
  const [pageSize, setPageSize] = React31.useState(DEFAULT_LOG_PAGE);
  const [wrap, setWrap] = React31.useState(false);
  const [tail, setTail] = React31.useState(false);
  const [times, setTimes] = React31.useState("clock");
  const [returnTo, setReturnTo] = React31.useState(null);
  const apply = (f) => $logFilters.set(f);
  const [text, setText] = useTextDraft(filters.text, (t) => apply({ ...$logFilters.get(), text: t }));
  const canQuery = servesLogs(info.status, info.source, info.isLocal);
  const storeOff = info.isLocal && liveStatus.data?.live === false;
  const paging = useCursors(JSON.stringify([info.source, filters, pageSize]));
  const before = paging.cursors.length ? paging.cursors[paging.cursors.length - 1] : null;
  const onNewestPage = paging.cursors.length === 0;
  const page = useLogPage(info.source, filters, pageSize, before, canQuery && !storeOff, onNewestPage);
  const loggers = useLoggers(info.source, filters.lookback, canQuery && !storeOff);
  const logs = page.data?.logs || [];
  const ordered = React31.useMemo(() => tail ? [...logs].reverse() : logs, [logs, tail]);
  const scroller = React31.useRef(null);
  const place = useReadingPlace(scroller, ordered, tail && onNewestPage);
  const enterContext = (line) => {
    if (!filters.centerNs) setReturnTo(filters);
    apply(logFiltersAround(line.time_unix_nano, filters.lookback));
  };
  const leaveContext = () => {
    apply(returnTo || withoutLogContext(filters));
    setReturnTo(null);
  };
  const options = {
    wrap,
    times,
    centerNs: filters.centerNs,
    onSessionLines: (session) => apply(logFiltersForSession(session, filters.lookback)),
    onContext: enterContext,
    onEvent: (name) => apply(logFiltersForEvent(filters, name))
  };
  if (!info.isLocal && !info.status) return info.error ? /* @__PURE__ */ React31.createElement(Fault, { error: info.error }) : /* @__PURE__ */ React31.createElement(Busy, null);
  if (!canQuery) {
    const others = logSources(info.status);
    return /* @__PURE__ */ React31.createElement(Blank, { title: "This source does not serve logs" }, info.backend ? `${info.backend.name}: ${unusableReason(info.backend, "logs") || "its adapter does not serve logs"}. ` : "", "Pick the local store", others.length ? ` or one of: ${others.join(", ")}` : ", or configure a backend whose adapter serves logs", ".");
  }
  if (storeOff) {
    return /* @__PURE__ */ React31.createElement(Blank, { title: "The local store is off" }, liveStatus.data?.reason ? `${liveStatus.data.reason}. ` : "", "Set local_store.enabled: true and logs.capture: true (or logs.events.enabled: true) in hermes_otel.yaml, then run a turn.");
  }
  const error = fault(page.error);
  const span = logsSpan(logs);
  const nextBefore = page.data?.nextBefore || null;
  const hasOlder = !!page.data?.hasMore && !!nextBefore;
  let body;
  if (page.isLoading) body = /* @__PURE__ */ React31.createElement(Busy, null);
  else if (!logs.length && error) body = null;
  else if (!logs.length) {
    body = !onNewestPage ? /* @__PURE__ */ React31.createElement(
      Blank,
      {
        title: "No older lines",
        action: /* @__PURE__ */ React31.createElement(Button5, { variant: "outline", size: "xs", onClick: paging.newer }, "Back to the newer page")
      }
    ) : /* @__PURE__ */ React31.createElement(Blank, { title: "No log lines" }, info.isLocal ? "Set logs.capture: true or logs.events.enabled: true in the plugin config and run a turn. Lines written while a turn runs carry its trace and session; open a line for its attributes." : "Nothing matched in this window.");
  } else {
    body = /* @__PURE__ */ React31.createElement("div", { className: "ho-log-scroll", ref: scroller, onScroll: place.onScroll }, /* @__PURE__ */ React31.createElement(LogLinesContext.Provider, { value: options }, /* @__PURE__ */ React31.createElement(LogLines, { logs: ordered, onOpenTrace: (id) => revealTrace(id, info.source) })));
  }
  return /* @__PURE__ */ React31.createElement("div", { className: "ho-logs" }, /* @__PURE__ */ React31.createElement(Toolbar, null, /* @__PURE__ */ React31.createElement(SearchField3, { placeholder: "Search messages", value: text, onChange: setText, onClear: () => setText(""), "aria-label": "Search log messages" }), /* @__PURE__ */ React31.createElement(LevelControl, { value: filters.minLevel, onChange: (minLevel) => apply({ ...filters, minLevel }) }), /* @__PURE__ */ React31.createElement(FiltersPopover, { filters, loggers: loggers.data || [], onApply: apply, times, onTimes: setTimes }), /* @__PURE__ */ React31.createElement(Spacer, null), /* @__PURE__ */ React31.createElement(IconButton, { codicon: "word-wrap", label: wrap ? "Do not wrap long lines" : "Wrap long lines", active: wrap, onClick: () => setWrap(!wrap) }), /* @__PURE__ */ React31.createElement(
    IconButton,
    {
      codicon: "arrow-down",
      label: tail ? "Newest first" : "Follow: oldest first, newest at the bottom",
      active: tail,
      onClick: () => setTail(!tail)
    }
  )), /* @__PURE__ */ React31.createElement(FilterChips, { filters, onChange: apply, onLeaveContext: leaveContext }), logs.length || filters.centerNs ? /* @__PURE__ */ React31.createElement("div", { className: "ho-log-summary" }, /* @__PURE__ */ React31.createElement(LevelCounts, { rows: logs }), filters.centerNs ? /* @__PURE__ */ React31.createElement("span", { className: "ho-log-context" }, /* @__PURE__ */ React31.createElement("span", null, "Lines around ", fmtAbsTime(Number(filters.centerNs))), /* @__PURE__ */ React31.createElement(WindowControl, { seconds: filters.windowS, onChange: (windowS) => apply({ ...filters, windowS }) }), /* @__PURE__ */ React31.createElement(Button5, { variant: "ghost", size: "xs", onClick: leaveContext }, "Back")) : null) : null, error ? /* @__PURE__ */ React31.createElement(Fault, { error, onRetry: () => void page.refetch() }) : null, body, tail && onNewestPage && !place.atEnd && logs.length ? /* @__PURE__ */ React31.createElement("div", { className: "ho-log-jump" }, /* @__PURE__ */ React31.createElement(Button5, { variant: "secondary", size: "xs", onClick: place.jumpToEnd }, "Jump to newest")) : null, /* @__PURE__ */ React31.createElement("footer", { className: "ho-footer" }, /* @__PURE__ */ React31.createElement("span", null, fmtInt(logs.length), " line", logs.length === 1 ? "" : "s", " \xB7 ", logPageNote(paging.cursors.length + 1, paused)), span ? /* @__PURE__ */ React31.createElement("span", { className: "ho-log-range" }, fmtAbsTime(span.oldestNs), " \u2192 ", fmtAbsTime(span.newestNs)) : null, /* @__PURE__ */ React31.createElement(Spacer, null), /* @__PURE__ */ React31.createElement(Button5, { variant: "ghost", size: "xs", disabled: onNewestPage, onClick: paging.newest }, "Newest"), /* @__PURE__ */ React31.createElement(Button5, { variant: "ghost", size: "xs", disabled: onNewestPage, onClick: paging.newer }, "Newer"), /* @__PURE__ */ React31.createElement(Button5, { variant: "ghost", size: "xs", disabled: !hasOlder, onClick: () => nextBefore && paging.older(nextBefore) }, "Older"), /* @__PURE__ */ React31.createElement(
    Pick,
    {
      value: String(pageSize),
      onChange: (v) => setPageSize(Number(v)),
      options: LOG_PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} / page` })),
      label: "Page size",
      width: 96
    }
  )));
}

// src/desktop/views/metrics.tsx
import * as React35 from "react";
import { SegmentedControl as SegmentedControl8, useValue as useValue14 } from "@hermes/plugin-sdk";

// src/core/metrics-lib.ts
var UNITS2 = {
  "hermes.token.usage": "tokens",
  "hermes.cost.usage": "USD",
  "hermes.model.usage": "calls",
  "hermes.approval.count": "approvals",
  "hermes.approval.wait.duration": "s",
  "hermes.message.count": "messages",
  "hermes.session.count": "sessions",
  "hermes.session.turns": "turns",
  "hermes.session.duration": "s",
  "hermes.prompt_cache.tokens": "tokens",
  "hermes.prompt_cache.observations": "observations",
  "hermes.api.error.count": "errors",
  "hermes.retry.count": "retries",
  "hermes.subagent.count": "runs",
  "hermes.subagent.run.duration": "s",
  "hermes.skill.inferred": "hits",
  "gen_ai.client.token.usage": "tokens",
  "gen_ai.client.operation.duration": "s",
  "gen_ai.execute_tool.duration": "s",
  "gen_ai.agent.token.usage": "tokens",
  "process.cpu.utilization": "ratio",
  "system.cpu.utilization": "ratio",
  "hw.gpu.utilization": "ratio",
  "hw.gpu.memory.usage": "bytes",
  "hw.power": "W"
};
var GROUP_KEYS = ["", "model", "provider", "token_type", "gen_ai.tool.name", "choice", "status", "operation", "error_type"];
function seriesTotal(b, label) {
  if (!b) return 0;
  const keys = label ? [label] : Object.keys(b.series);
  let t = 0;
  for (const k of keys) for (const v of b.series[k] || []) if (v != null) t += v;
  return t;
}
function totalsByLabel(b) {
  if (!b) return [];
  return Object.keys(b.series).map((label) => ({ label, value: seriesTotal(b, label) })).sort((x, y) => y.value - x.value);
}
function meanByLabel(b) {
  if (!b) return [];
  return Object.keys(b.series).map((label) => {
    const vals = (b.series[label] || []).filter((v) => v != null);
    return { label, value: vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : 0 };
  }).sort((x, y) => y.value - x.value);
}
function rangeLabel(r) {
  const b = r.bucket >= 3600 ? `${r.bucket / 3600}h` : r.bucket >= 60 ? `${r.bucket / 60}m` : `${r.bucket}s`;
  return `last ${r.label} \xB7 ${b} buckets`;
}
function resolveInstrument(names, otlp, prefer) {
  const all = new Set(names.map((n) => n.name));
  const canonical = (n) => {
    const m = /^(.*)\.(sum|count)$/.exec(n);
    if (m && all.has(`${m[1]}.sum`) && all.has(`${m[1]}.count`)) return m[1];
    return metricOtlpName(n);
  };
  const matches = names.filter((n) => n.otlp_name === otlp || n.name === otlp || canonical(n.name) === otlp).map((n) => n.name);
  if (!matches.length) return null;
  if (prefer) {
    const hit = matches.find((n) => n.endsWith(prefer) || n.endsWith(prefer.replace("_", ".")));
    if (hit) return hit;
  }
  return matches.find((n) => n === otlp) || matches.find((n) => !/[_.](sum|count|bucket|total)$/.test(n)) || matches[0];
}
function unitOf(name) {
  return UNITS2[name] || UNITS2[metricOtlpName(name)] || "";
}
function metricsQueryable(status2, source, isLocal) {
  if (isLocal) return true;
  const entry = (status2?.available || []).find((b) => b.name === source) || null;
  return !!(entry?.metrics || status2?.active === source && status2?.metrics);
}
function metricSources(status2) {
  return (status2?.available || []).filter((b) => b.metrics).map((b) => b.name);
}
var PANEL_QUERIES = [
  { key: "tokens", otlp: "hermes.token.usage", group: "token_type", agg: { live: "sum", backend: "sum" } },
  { key: "cost", otlp: "hermes.cost.usage", group: "", agg: { live: "sum", backend: "sum" } },
  { key: "calls", otlp: "hermes.model.usage", group: "model", agg: { live: "count", backend: "sum" } },
  // the duration histogram: its _sum on a backend, the raw points on live
  { key: "tools", otlp: "gen_ai.execute_tool.duration", group: "gen_ai.tool.name", agg: { live: "avg", backend: "sum" }, prefer: "_sum" },
  // the histogram's _count is the number of tool calls on a backend
  { key: "toolcalls", otlp: "gen_ai.execute_tool.duration", group: "gen_ai.tool.name", agg: { live: "count", backend: "sum" }, prefer: "_count" },
  { key: "approvals", otlp: "hermes.approval.count", group: "choice", agg: { live: "count", backend: "sum" } },
  { key: "cache", otlp: "hermes.prompt_cache.tokens", group: "token_type", agg: { live: "sum", backend: "sum" } },
  { key: "callduration", otlp: "gen_ai.client.operation.duration", group: "gen_ai.request.model", agg: { live: "avg", backend: "avg" } },
  { key: "ttfc", otlp: "hermes.api.time_to_first_chunk", group: "model", agg: { live: "avg", backend: "avg" } },
  { key: "cpu", otlp: "process.cpu.utilization", group: "", agg: { live: "avg", backend: "avg" } },
  { key: "gpu", otlp: "hw.gpu.utilization", group: "", agg: { live: "avg", backend: "avg" } }
];
function panelRequest(names, def, isLocal) {
  const native = resolveInstrument(names, def.otlp, isLocal ? void 0 : def.prefer);
  if (!native) return null;
  const agg = isLocal ? def.agg.live : def.prefer === "_count" && !/[_.]count$/.test(native) ? "count" : def.agg.backend;
  return { name: native, agg, groupBy: def.group };
}
function breakdown(b, mode) {
  return mode === "mean" ? meanByLabel(b) : totalsByLabel(b);
}
function labelName(label) {
  return label === "_" ? "all" : label;
}
var per = (bucketS) => `per ${bucketS}s`;
var OVERVIEW_PANELS = [
  {
    id: "tokens-time",
    query: "tokens",
    chart: "line",
    title: () => "Tokens over time",
    sub: (_l, _b, s2) => `by token_type \xB7 ${per(s2)}`,
    unit: "tokens",
    rows: () => "total"
  },
  {
    id: "cost-time",
    query: "cost",
    chart: "line",
    title: () => "Cost over time",
    sub: (_l, b, s2) => b && b.points ? `USD \xB7 ${per(s2)}` : "no pricing data for the models used",
    unit: "USD",
    fmt: fmtCost,
    rows: () => "total",
    hideWhenEmpty: true
  },
  { id: "tokens-type", query: "tokens", chart: "bars", title: () => "Tokens by type", unit: "tokens", rows: () => "total", color: 1 },
  { id: "calls-model", query: "calls", chart: "bars", title: () => "Calls by model", unit: "calls", rows: () => "total", color: 4 },
  {
    id: "tool-duration",
    query: "tools",
    chart: "bars",
    title: (live) => live ? "Avg tool duration" : "Tool duration (sum)",
    sub: () => "s",
    unit: "s",
    fmt: (n) => fmtDurationMs(n * 1e3),
    rows: (live) => live ? "mean" : "total",
    color: 3
  },
  {
    id: "approvals",
    query: "approvals",
    chart: "bars",
    title: () => "Approvals by choice",
    unit: "approvals",
    rows: () => "total",
    color: 5,
    hideWhenEmpty: true
  },
  {
    id: "tool-calls",
    query: "toolcalls",
    chart: "bars",
    title: () => "Tool calls by tool",
    unit: "calls",
    rows: () => "total",
    color: 2,
    onlyWithData: true,
    hideWhenEmpty: true
  },
  {
    id: "call-duration",
    query: "callduration",
    chart: "bars",
    title: () => "Avg model call duration",
    sub: () => "by model",
    unit: "s",
    fmt: (n) => fmtDurationMs(n * 1e3),
    rows: () => "mean",
    color: 4,
    onlyWithData: true,
    hideWhenEmpty: true
  },
  {
    id: "ttfc",
    query: "ttfc",
    chart: "bars",
    title: () => "Avg time to first chunk",
    sub: () => "by model",
    unit: "s",
    fmt: (n) => fmtDurationMs(n * 1e3),
    rows: () => "mean",
    color: 6,
    onlyWithData: true,
    hideWhenEmpty: true
  },
  {
    id: "cpu",
    query: "cpu",
    chart: "line",
    title: () => "CPU",
    sub: () => "utilisation ratio, avg per bucket",
    unit: "ratio",
    rows: () => "mean",
    onlyWithData: true
  },
  {
    id: "gpu",
    query: "gpu",
    chart: "line",
    title: () => "GPU",
    sub: () => "utilisation ratio, avg per bucket",
    unit: "ratio",
    rows: () => "mean",
    onlyWithData: true
  }
];
function panelFigure(panel, b, isLocal) {
  if (!b || !b.points || !Object.keys(b.series).length) return null;
  if (panel.rows(isLocal) === "total") return seriesTotal(b);
  const vals = Object.values(b.series).flatMap((s2) => s2.filter((v) => v != null));
  return vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : null;
}
function visiblePanels(data, errors, isLocal) {
  return OVERVIEW_PANELS.filter((p) => {
    const b = data[p.query] ?? null;
    if (errors[p.query]) return true;
    if (p.onlyWithData && !b) return false;
    return !(p.hideWhenEmpty && panelFigure(p, b, isLocal) == null);
  });
}
function panelFormat(panel, isLocal) {
  if (panel.fmt) return panel.fmt;
  return panel.rows(isLocal) === "mean" ? fmtAxis : (n) => fmtInt(Math.round(n));
}
function overviewHeadlines(panels, isLocal) {
  const tokens = panels.tokens || null;
  const cost = panels.cost || null;
  const calls = panels.calls || null;
  const tools = panels.tools || null;
  const toolCallsB = panels.toolcalls || null;
  const toolCalls = isLocal ? tools ? fmtInt(tools.points) : null : toolCallsB ? fmtInt(Math.round(seriesTotal(toolCallsB))) : null;
  const totalCost = cost && cost.points ? seriesTotal(cost) : null;
  const tokenRows = totalsByLabel(tokens);
  const cacheRows = totalsByLabel(panels.cache || null);
  const cacheRead = tokenRows.find((r) => /cache/i.test(r.label))?.value ?? cacheRows.find((r) => /read|hit/i.test(r.label))?.value ?? null;
  const cacheAll = tokenRows.find((r) => r.label === "input")?.value ?? cacheRows.reduce((a, r) => a + r.value, 0);
  return [
    { label: "Tokens", value: tokens ? fmtInt(Math.round(seriesTotal(tokens))) : null, unknown: "not recorded" },
    { label: "Cost", value: totalCost != null ? fmtCost(totalCost) : null, unknown: "no pricing data", accent: "cost" },
    { label: "Model calls", value: calls ? fmtInt(Math.round(seriesTotal(calls))) : null, unknown: "not recorded" },
    {
      label: "Tool calls",
      value: toolCalls,
      unknown: "not recorded",
      sub: isLocal ? "duration points, one per call" : "from the duration histogram's count"
    },
    {
      label: "Cache read",
      value: cacheRead != null && cacheAll ? `${Math.round(cacheRead / cacheAll * 100)}%` : null,
      sub: cacheRead != null ? `${fmtInt(Math.round(cacheRead))} of ${fmtInt(Math.round(cacheAll))} input tokens` : void 0,
      unknown: "no cache data"
    }
  ];
}
function instrumentLabel(n) {
  const u = unitOf(n.otlp_name || n.name);
  return `${n.name}${n.count != null ? ` (${n.count})` : ""}${u ? ` \xB7 ${u}` : ""}`;
}
function explorerSummary(b, instrument) {
  const u = unitOf(instrument);
  const parts2 = [
    `${b.points} point${b.points === 1 ? "" : "s"}`,
    `${Object.keys(b.series).length} series`,
    `${b.agg} per ${b.bucketS}s`,
    u,
    b.cumulative ? "cumulative counter shown as increases" : "",
    b.instrument || ""
  ];
  return parts2.filter(Boolean).join(" \xB7 ");
}

// src/desktop/metrics/explorer.tsx
import * as React34 from "react";
import { Input as Input3, SegmentedControl as SegmentedControl7, useValue as useValue13 } from "@hermes/plugin-sdk";

// src/desktop/charts.tsx
import * as React32 from "react";
import { cn as cn18 } from "@hermes/plugin-sdk";
function seriesColor(i) {
  return `var(--ho-series-${i % 8 + 1})`;
}
var FALLBACK_WIDTH = 480;
function useWidth() {
  const ref = React32.useRef(null);
  const [width, setWidth] = React32.useState(0);
  React32.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setWidth(Math.round(entries[0]?.contentRect.width || 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}
var AXIS_H = 16;
var TOP = 6;
function LineChart({
  series,
  times,
  axis,
  fmt,
  height = 140,
  label
}) {
  const [ref, measured] = useWidth();
  const [hover, setHover] = React32.useState(null);
  const width = measured || FALLBACK_WIDTH;
  const n = Math.max(1, ...series.map((s2) => s2.points.length));
  const { ticks, max } = yScale(series.map((s2) => s2.points));
  const fmtY = fmt || fmtAxis;
  const tickText = ticks.map(fmtY);
  const left = Math.max(...tickText.map((t) => t.length)) * 6 + 8;
  const plotW = Math.max(1, width - left - 4);
  const plotH = Math.max(1, height - AXIS_H - TOP);
  const x = (i) => left + (n > 1 ? i / (n - 1) * plotW : plotW / 2);
  const y = (v) => TOP + plotH - v / max * plotH;
  const colors = series.map((s2, i) => s2.color || seriesColor(i));
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width) return;
    const scale = width / r.width;
    setHover(nearestIndex(((e.clientX - r.left) * scale - left) / plotW, n));
  };
  const onKey = (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 1 : -1;
      setHover((h) => Math.max(0, Math.min(n - 1, h == null ? step > 0 ? 0 : n - 1 : h + step)));
    } else if (e.key === "Escape") setHover(null);
  };
  return /* @__PURE__ */ React32.createElement(
    "div",
    {
      ref,
      className: "ho-chart",
      style: { height },
      tabIndex: 0,
      onPointerMove: onMove,
      onPointerLeave: () => setHover(null),
      onKeyDown: onKey,
      onBlur: () => setHover(null)
    },
    /* @__PURE__ */ React32.createElement("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-label": label }, ticks.map((t, i) => /* @__PURE__ */ React32.createElement("g", { key: t }, /* @__PURE__ */ React32.createElement("line", { className: "ho-chart-grid", x1: left, x2: left + plotW, y1: y(t), y2: y(t) }), /* @__PURE__ */ React32.createElement("text", { className: "ho-chart-tick", x: left - 6, y: y(t), dy: "0.32em", textAnchor: "end" }, tickText[i]))), (axis || []).map((a, i, all) => /* @__PURE__ */ React32.createElement(
      "text",
      {
        key: i,
        className: "ho-chart-tick",
        x: all.length > 1 ? left + i / (all.length - 1) * plotW : left,
        y: height - 3,
        textAnchor: i === 0 ? "start" : i === all.length - 1 ? "end" : "middle"
      },
      a
    )), series.map((s2, si) => /* @__PURE__ */ React32.createElement("path", { key: s2.label, className: "ho-chart-line", d: linePath(s2.points, x, y), stroke: colors[si] })), series.map(
      (s2, si) => isolatedPoints(s2.points).map((i) => /* @__PURE__ */ React32.createElement("circle", { key: `${s2.label}-${i}`, cx: x(i), cy: y(s2.points[i]), r: 2, fill: colors[si] }))
    ), hover != null ? /* @__PURE__ */ React32.createElement("g", null, /* @__PURE__ */ React32.createElement("line", { className: "ho-chart-cross", x1: x(hover), x2: x(hover), y1: TOP, y2: TOP + plotH }), series.map(
      (s2, si) => s2.points[hover] != null ? /* @__PURE__ */ React32.createElement("circle", { key: s2.label, cx: x(hover), cy: y(s2.points[hover]), r: 2.5, fill: colors[si] }) : null
    )) : null),
    hover != null ? /* @__PURE__ */ React32.createElement("div", { className: cn18("ho-chart-readout", hover > (n - 1) / 2 && "ho-chart-readout-left"), style: { left: `${x(hover) / width * 100}%` } }, /* @__PURE__ */ React32.createElement("div", { className: "ho-chart-readout-time" }, times?.[hover] || `bucket ${hover + 1}`), series.map((s2, si) => /* @__PURE__ */ React32.createElement("div", { key: s2.label, className: "ho-chart-readout-row" }, /* @__PURE__ */ React32.createElement("span", { className: "ho-swatch", style: { background: colors[si] } }), /* @__PURE__ */ React32.createElement("span", { className: "ho-chart-readout-label" }, s2.label), /* @__PURE__ */ React32.createElement("span", { className: "ho-num" }, s2.points[hover] == null ? "no data" : fmtY(s2.points[hover]))))) : null
  );
}
function Legend({ items }) {
  return /* @__PURE__ */ React32.createElement("ul", { className: "ho-legend" }, items.map((it) => /* @__PURE__ */ React32.createElement("li", { key: it.label }, /* @__PURE__ */ React32.createElement("span", { className: "ho-swatch", style: { background: it.color } }), /* @__PURE__ */ React32.createElement("span", { className: "ho-legend-label" }, it.label), it.value ? /* @__PURE__ */ React32.createElement("span", { className: "ho-num ho-legend-value" }, it.value) : null)));
}
function BarList({
  rows,
  fmt,
  color,
  limit = 10,
  label
}) {
  const show = fmt || ((n) => fmtInt(Math.round(n)));
  const top = rows.slice(0, limit);
  const share = shares(top.map((r) => r.value));
  const names = distinctLabels(top.map((r) => r.label));
  return /* @__PURE__ */ React32.createElement("div", { className: "ho-barlist" }, /* @__PURE__ */ React32.createElement("ul", { "aria-label": label }, top.map((r, i) => /* @__PURE__ */ React32.createElement("li", { key: r.label, className: "ho-barlist-row" }, /* @__PURE__ */ React32.createElement("span", { className: "ho-barlist-label ho-mono", title: r.label }, names[i]), /* @__PURE__ */ React32.createElement("span", { className: "ho-barlist-track", "aria-hidden": "true" }, /* @__PURE__ */ React32.createElement("span", { className: "ho-barlist-bar", style: { width: `${share[i] * 100}%`, background: color || seriesColor(0) } })), /* @__PURE__ */ React32.createElement("span", { className: "ho-barlist-value ho-num" }, show(r.value))))), rows.length > top.length ? /* @__PURE__ */ React32.createElement("div", { className: "ho-chart-note" }, "+", rows.length - top.length, " more series") : null);
}

// src/desktop/metrics/overview.tsx
import * as React33 from "react";
function Headlines({ overview, isLocal }) {
  const figures = overviewHeadlines(overview?.data || {}, isLocal);
  return /* @__PURE__ */ React33.createElement("div", { className: "ho-stats ho-metric-headlines" }, figures.map((h) => /* @__PURE__ */ React33.createElement(Stat, { key: h.label, label: h.label, value: overview ? h.value : null, sub: h.value != null ? h.sub : overview ? h.unknown : void 0 })));
}
function PanelGrid({ overview, loading, isLocal, bucketS }) {
  return /* @__PURE__ */ React33.createElement("div", { className: "ho-metric-grid" }, (overview ? visiblePanels(overview.data, overview.errors, isLocal) : OVERVIEW_PANELS.filter((p) => !p.onlyWithData)).map((panel) => {
    const b = overview?.data[panel.query] ?? null;
    const error = overview?.errors[panel.query];
    return /* @__PURE__ */ React33.createElement(MetricPanel, { key: panel.id, panel, b, error, loading: loading && !overview, isLocal, bucketS });
  }));
}
function MetricPanel({
  panel,
  b,
  error,
  loading,
  isLocal,
  bucketS
}) {
  const title = panel.title(isLocal);
  const fmt = panelFormat(panel, isLocal);
  const figure = panelFigure(panel, b, isLocal);
  const problem = fault(error);
  return /* @__PURE__ */ React33.createElement("section", { className: "ho-metric-panel", "aria-label": title }, /* @__PURE__ */ React33.createElement("header", { className: "ho-metric-head" }, /* @__PURE__ */ React33.createElement("h3", { className: "ho-metric-title" }, title), panel.sub?.(isLocal, b, bucketS) ? /* @__PURE__ */ React33.createElement("span", { className: "ho-metric-sub" }, panel.sub(isLocal, b, bucketS)) : null), /* @__PURE__ */ React33.createElement("div", { className: "ho-metric-figure" }, /* @__PURE__ */ React33.createElement("span", { className: "ho-num" }, figure != null ? fmt(figure) : "\u2014"), figure != null && !panel.fmt ? /* @__PURE__ */ React33.createElement("span", { className: "ho-metric-unit" }, panel.unit) : null, figure != null && panel.rows(isLocal) === "mean" ? /* @__PURE__ */ React33.createElement("span", { className: "ho-metric-unit" }, "average") : null), problem ? /* @__PURE__ */ React33.createElement(Fault, { error: problem, compact: true }) : loading ? /* @__PURE__ */ React33.createElement(Busy, null) : figure == null ? /* @__PURE__ */ React33.createElement("div", { className: "ho-chart-note" }, b?.note || "Nothing recorded in this range.") : panel.chart === "line" ? /* @__PURE__ */ React33.createElement(SeriesChart, { b, title, fmt, mode: panel.rows(isLocal) }) : /* @__PURE__ */ React33.createElement(
    BarList,
    {
      rows: breakdown(b, panel.rows(isLocal)).map((r) => ({ ...r, label: labelName(r.label) })),
      fmt,
      color: seriesColor((panel.color || 1) - 1),
      label: `${title}, in ${panel.unit}`
    }
  ));
}
function SeriesChart({ b, title, fmt, mode, unit }) {
  const { series, total } = chartSeries(b);
  const figures = new Map(breakdown(b, mode).map((r) => [r.label, r.value]));
  const shown = series.map((s2, i) => ({ ...s2, color: seriesColor(i) }));
  const names = shown.map((s2) => s2.label).join(", ");
  return /* @__PURE__ */ React33.createElement(React33.Fragment, null, /* @__PURE__ */ React33.createElement(
    LineChart,
    {
      series: shown,
      times: bucketTimes(b),
      axis: bucketAxisLabels(b),
      fmt,
      label: `${title}: ${names}, ${b.agg} per ${b.bucketS} seconds${unit ? `, in ${unit}` : ""}`
    }
  ), /* @__PURE__ */ React33.createElement(
    Legend,
    {
      items: shown.map((s2) => {
        const v = figures.get(s2.key);
        return { label: s2.label, color: s2.color, value: v != null ? `${fmt(v)}${mode === "mean" ? " avg" : ""}` : void 0 };
      })
    }
  ), total > shown.length ? /* @__PURE__ */ React33.createElement("div", { className: "ho-chart-note" }, "Showing ", shown.length, " of ", total, " series.") : null);
}

// src/desktop/metrics/queries.ts
import { useQuery as useQuery6, useValue as useValue12 } from "@hermes/plugin-sdk";
var POLL_MS2 = 3e4;
function useMetricPoll() {
  return useValue12($paused) ? false : POLL_MS2;
}
function useMetricNames(source, range, enabled) {
  const scope = useScope();
  return useQuery6({
    queryKey: [...scope, "metric-names", source, range.hours],
    queryFn: () => client.metricNames(source, range.hours),
    enabled,
    refetchInterval: useMetricPoll(),
    staleTime: 0,
    retry: 1
  });
}
function useOverview(source, range, names, isLocal) {
  const scope = useScope();
  const catalogue = (names || []).map((n) => n.name).join(",");
  return useQuery6({
    queryKey: [...scope, "metric-overview", source, range.hours, range.bucket, catalogue],
    queryFn: async () => {
      const out = { data: {}, errors: {} };
      await Promise.all(
        PANEL_QUERIES.map(async (def) => {
          const req = panelRequest(names || [], def, isLocal);
          out.data[def.key] = null;
          if (!req) return;
          try {
            out.data[def.key] = await client.metricQuery(source, { ...req, lookbackHours: range.hours, bucketS: range.bucket });
          } catch (e) {
            out.errors[def.key] = e;
          }
        })
      );
      return out;
    },
    enabled: !!names && names.length > 0,
    refetchInterval: useMetricPoll(),
    staleTime: 0,
    retry: false
  });
}
function useExplore(source, ex) {
  const scope = useScope();
  return useQuery6({
    queryKey: [...scope, "metric-explore", source, ex.range.hours, ex.range.bucket, ex.instrument, ex.groupBy, ex.agg],
    queryFn: () => client.metricQuery(source, { name: ex.instrument, agg: ex.agg, groupBy: ex.groupBy, lookbackHours: ex.range.hours, bucketS: ex.range.bucket }),
    enabled: !!ex.instrument,
    refetchInterval: useMetricPoll(),
    staleTime: 0,
    retry: 1
  });
}

// src/desktop/metrics/explorer.tsx
var NO_GROUP = "(none)";
function setExplorer(patch) {
  $explorer.set({ ...$explorer.get(), ...patch });
}
function GroupBy({ value: value2 }) {
  const custom = !GROUP_KEYS.includes(value2);
  const [draft, setDraft] = React34.useState(custom ? value2 : "");
  const commit = () => {
    const next = draft.trim();
    if (next && next !== value2) setExplorer({ groupBy: next });
  };
  const options = [
    ...GROUP_KEYS.map((k) => ({ value: k || NO_GROUP, label: k ? `by ${k}` : "no grouping" })),
    ...custom && value2 ? [{ value: value2, label: `by ${value2}` }] : []
  ];
  return /* @__PURE__ */ React34.createElement(React34.Fragment, null, /* @__PURE__ */ React34.createElement(
    Pick,
    {
      value: value2 || NO_GROUP,
      onChange: (v) => {
        setDraft("");
        setExplorer({ groupBy: v === NO_GROUP ? "" : v });
      },
      options,
      label: "Group by",
      width: 150
    }
  ), /* @__PURE__ */ React34.createElement(
    Input3,
    {
      size: "xs",
      value: draft,
      placeholder: "or any attribute",
      "aria-label": "Group by any attribute",
      onChange: (e) => setDraft(e.target.value),
      onKeyDown: (e) => e.key === "Enter" && commit(),
      onBlur: commit,
      className: "ho-metric-attr"
    }
  ));
}
function Explorer({ source, names }) {
  const ex = useValue13($explorer);
  const q = useExplore(source, ex);
  const picked = names.find((n) => n.name === ex.instrument) || null;
  const otlp = picked?.otlp_name || (ex.instrument ? metricOtlpName(ex.instrument) : "");
  const unit = unitOf(otlp || ex.instrument);
  const mode = ex.agg === "avg" ? "mean" : "total";
  const fmt = mode === "mean" ? fmtAxis : (n) => fmtInt(Math.round(n));
  const error = fault(q.error);
  const b = q.data;
  return /* @__PURE__ */ React34.createElement("div", { className: "ho-metric-explorer" }, /* @__PURE__ */ React34.createElement("div", { className: "ho-metric-controls" }, /* @__PURE__ */ React34.createElement(
    Pick,
    {
      value: ex.instrument,
      onChange: (v) => setExplorer({ instrument: v }),
      options: names.map((n) => ({ value: n.name, label: instrumentLabel(n) })),
      label: "Pick an instrument",
      width: 260
    }
  ), /* @__PURE__ */ React34.createElement(
    SegmentedControl7,
    {
      options: AGGS.map((a) => ({ id: a, label: a })),
      value: ex.agg,
      onChange: (agg) => setExplorer({ agg }),
      sizing: "content",
      "aria-label": "Aggregation"
    }
  ), /* @__PURE__ */ React34.createElement(GroupBy, { key: ex.groupBy, value: ex.groupBy })), !ex.instrument ? /* @__PURE__ */ React34.createElement(Blank, { title: "Pick an instrument" }, names.length, " instrument", names.length === 1 ? "" : "s", " recorded in this range. Choose one, then an aggregation and an attribute to group by; the buckets are computed by the server.") : /* @__PURE__ */ React34.createElement(
    Section,
    {
      title: ex.instrument,
      hint: /* @__PURE__ */ React34.createElement(React34.Fragment, null, otlp && otlp !== ex.instrument ? /* @__PURE__ */ React34.createElement("span", { className: "ho-mono" }, otlp) : null, unit ? /* @__PURE__ */ React34.createElement("span", null, " \xB7 ", unit) : null),
      className: "ho-metric-result"
    },
    error ? /* @__PURE__ */ React34.createElement(Fault, { error, compact: true, onRetry: () => void q.refetch() }) : q.isLoading || !b ? /* @__PURE__ */ React34.createElement(Busy, null) : !Object.keys(b.series).length ? /* @__PURE__ */ React34.createElement("div", { className: "ho-chart-note" }, b.note || `Nothing recorded for ${ex.instrument} in this range. Widen the range, or pick another aggregation.`) : /* @__PURE__ */ React34.createElement(React34.Fragment, null, /* @__PURE__ */ React34.createElement("div", { className: "ho-chart-note" }, explorerSummary(b, ex.instrument)), /* @__PURE__ */ React34.createElement(SeriesChart, { b, title: ex.instrument, fmt, mode, unit }), /* @__PURE__ */ React34.createElement("h3", { className: "ho-metric-title ho-metric-subhead" }, mode === "mean" ? "Mean by label" : "Totals by label"), /* @__PURE__ */ React34.createElement(
      BarList,
      {
        rows: breakdown(b, mode).map((r) => ({ ...r, label: labelName(r.label) })),
        fmt,
        label: `${ex.instrument} ${mode === "mean" ? "mean" : "total"} by label${unit ? `, in ${unit}` : ""}`
      }
    ))
  ));
}

// src/desktop/views/metrics.tsx
function MetricsView() {
  const info = useSourceInfo();
  const ex = useValue14($explorer);
  const [mode, setMode] = React35.useState(() => $explorer.get().instrument ? "explorer" : "dashboard");
  const queryable = metricsQueryable(info.status, info.source, info.isLocal);
  const names = useMetricNames(info.source, ex.range, queryable);
  const overview = useOverview(info.source, ex.range, names.data, info.isLocal);
  const count2 = names.data?.length;
  const toolbar = /* @__PURE__ */ React35.createElement(Toolbar, { className: "ho-metric-toolbar" }, /* @__PURE__ */ React35.createElement("span", { className: "ho-muted" }, rangeLabel(ex.range)), /* @__PURE__ */ React35.createElement(Spacer, null), count2 != null ? /* @__PURE__ */ React35.createElement("span", { className: "ho-muted" }, count2, " instrument", count2 === 1 ? "" : "s", info.isLocal ? " in the store" : " in this range") : null, /* @__PURE__ */ React35.createElement(
    SegmentedControl8,
    {
      options: [
        { id: "dashboard", label: "Dashboard" },
        { id: "explorer", label: "Explorer" }
      ],
      value: mode,
      onChange: (id) => setMode(id),
      sizing: "content",
      "aria-label": "Metrics view"
    }
  ));
  if (!info.isLocal && !info.status) {
    return /* @__PURE__ */ React35.createElement(React35.Fragment, null, toolbar, info.error ? /* @__PURE__ */ React35.createElement(Fault, { error: info.error }) : /* @__PURE__ */ React35.createElement(Busy, null));
  }
  if (!queryable) {
    const others = metricSources(info.status);
    const reason = info.backend ? unusableReason(info.backend, "metrics") : null;
    return /* @__PURE__ */ React35.createElement(React35.Fragment, null, toolbar, /* @__PURE__ */ React35.createElement(Blank, { title: "This backend does not serve metrics" }, reason ? `${info.source} ${reason}. ` : "", "Pick the Local store", others.length ? ` or one of: ${others.join(", ")}` : ", or configure a backend whose adapter serves metrics", " in the data source menu."));
  }
  const namesError = fault(names.error);
  let body;
  if (namesError) body = /* @__PURE__ */ React35.createElement(Fault, { error: namesError, onRetry: () => void names.refetch() });
  else if (names.isLoading || !names.data) body = /* @__PURE__ */ React35.createElement(Busy, null);
  else if (names.data.length === 0)
    body = /* @__PURE__ */ React35.createElement(Blank, { title: "No metrics recorded in this range" }, "Run a Hermes turn, or pick a longer range. Token usage, cost, tool durations and approvals appear here as they are recorded.");
  else if (mode === "explorer") body = /* @__PURE__ */ React35.createElement(Explorer, { source: info.source, names: names.data });
  else
    body = /* @__PURE__ */ React35.createElement(React35.Fragment, null, /* @__PURE__ */ React35.createElement(Headlines, { overview: overview.data, isLocal: info.isLocal }), /* @__PURE__ */ React35.createElement(PanelGrid, { overview: overview.data, loading: overview.isLoading, isLocal: info.isLocal, bucketS: ex.range.bucket }));
  return /* @__PURE__ */ React35.createElement(React35.Fragment, null, toolbar, /* @__PURE__ */ React35.createElement("div", { className: "ho-scroll ho-metrics" }, body));
}

// src/desktop/views/sessions.tsx
import * as React41 from "react";
import { Button as Button8, useValue as useValue17 } from "@hermes/plugin-sdk";

// src/desktop/traces/footer.tsx
import * as React36 from "react";
import { Button as Button6, Switch as Switch3, useValue as useValue15 } from "@hermes/plugin-sdk";
function plural(n, word) {
  return `${fmtInt(n)} ${word}${n === 1 ? "" : "s"}`;
}
function countText(shown, total, filters, isLocal) {
  if (!isLocal) return `${plural(shown.length, "trace")} on this page`;
  const matching = isDefaultFilters({ ...filters, lookback: DEFAULT_FILTERS.lookback }) ? "" : " matching";
  const of = total != null ? `${fmtInt(shown.length)} of ${plural(total, "trace")}` : plural(shown.length, "trace");
  return `${of}${matching} in the last ${lookbackLabel(filters.lookback)}`;
}
function followText(search, isLocal) {
  if (search.before) return isLocal ? "older page, not following" : "older page";
  if (!search.following) return "paused";
  return isLocal ? "following" : "refreshing";
}
function SearchFooter({
  search,
  shown,
  hiddenPings,
  filters,
  isLocal,
  backendName
}) {
  const { showPings } = useValue15($prefs);
  const page = search.page;
  const newestRow = shown[0];
  const oldestRow = shown[shown.length - 1];
  return /* @__PURE__ */ React36.createElement("div", { className: "ho-footer ho-pager" }, /* @__PURE__ */ React36.createElement("span", { className: "ho-pager-count" }, page ? countText(shown, page.total, filters, isLocal) : null, page?.hasMore ? " \xB7 more available" : "", page ? ` \xB7 ${followText(search, isLocal)}` : ""), page?.ignored.length ? /* @__PURE__ */ React36.createElement("span", { className: "ho-pager-ignored" }, backendName || "The backend", " ignored: ", page.ignored.join(", ")) : null, newestRow?.startNs && oldestRow?.startNs ? /* @__PURE__ */ React36.createElement("span", { className: "ho-num" }, fmtClock(oldestRow.startNs), " \u2192 ", fmtClock(newestRow.startNs)) : null, /* @__PURE__ */ React36.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React36.createElement("label", { className: "ho-inline-toggle" }, /* @__PURE__ */ React36.createElement(Switch3, { size: "xs", checked: showPings, onCheckedChange: (on) => setPref("showPings", on), "aria-label": "Show MCP connection traffic" }), "MCP traffic", hiddenPings ? ` (${hiddenPings} hidden)` : ""), /* @__PURE__ */ React36.createElement("span", { className: "ho-pager-buttons" }, search.before ? /* @__PURE__ */ React36.createElement(Button6, { variant: "ghost", size: "xs", onClick: search.newest }, "Newest") : null, /* @__PURE__ */ React36.createElement(Button6, { variant: "ghost", size: "xs", onClick: search.newer, disabled: !search.before }, "Newer"), /* @__PURE__ */ React36.createElement("span", { className: "ho-num ho-muted", "aria-label": `page ${search.pageNumber}` }, search.pageNumber), /* @__PURE__ */ React36.createElement(Button6, { variant: "ghost", size: "xs", onClick: search.older, disabled: !page?.hasMore || !page.nextBefore }, "Older")));
}

// src/desktop/traces/notice.tsx
import * as React37 from "react";
function sourceNotice(info, liveStatus) {
  if (info.isLocal) {
    if (liveStatus?.live !== false) return null;
    return /* @__PURE__ */ React37.createElement(Blank, { title: "The local store is off" }, liveStatus.reason || "Set local_store.enabled: true in hermes_otel.yaml (it is on by default), then run a turn.", liveStatus.path ? /* @__PURE__ */ React37.createElement("div", { className: "ho-mono" }, liveStatus.path) : null);
  }
  if (!info.status) return info.error ? /* @__PURE__ */ React37.createElement(Fault, { error: info.error }) : /* @__PURE__ */ React37.createElement(Busy, null);
  if (!info.status.configured) {
    const types = (info.status.queryable_types || []).join(", ");
    return /* @__PURE__ */ React37.createElement(Blank, { title: "No trace backend configured" }, info.status.reason || "No queryable trace backend is configured.", " The local store needs no backend. Add a backend of a queryable type to browse older traces here", types ? /* @__PURE__ */ React37.createElement("span", { className: "ho-mono" }, ": ", types) : null, ".");
  }
  if (info.backend && !info.serves("traces")) {
    return /* @__PURE__ */ React37.createElement(Blank, { title: `${info.backend.name} cannot serve traces` }, unusableReason(info.backend, "traces"));
  }
  return null;
}

// src/desktop/traces/search.ts
import * as React38 from "react";
import { useQuery as useQuery7 } from "@hermes/plugin-sdk";
var PAGE3 = 50;
var BACKEND_POLL_MS = 15e3;
function useTraceSearch({
  filters,
  source,
  isLocal,
  enabled,
  limit = PAGE3
}) {
  const scope = useScope();
  const pollMs = usePollMs();
  const [cursors, setCursors] = React38.useState([]);
  const search = JSON.stringify([source, filters, limit]);
  const [searched, setSearched] = React38.useState(search);
  if (searched !== search) {
    setSearched(search);
    setCursors([]);
  }
  const before = searched === search ? cursorOf(cursors) : null;
  const follow = !before && pollMs !== false;
  const q = useQuery7({
    queryKey: [...scope, "traces", source, filters, limit, before],
    queryFn: () => isLocal ? client.liveTraces(filters, limit, before) : client.searchTraces(filters, source, limit, before),
    enabled,
    refetchInterval: follow ? isLocal ? pollMs : Math.max(pollMs, BACKEND_POLL_MS) : false,
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous
  });
  return {
    page: q.data ?? null,
    loading: q.isLoading,
    fetching: q.isFetching,
    error: fault(q.error),
    refetch: q.refetch,
    before,
    following: follow,
    pageNumber: cursors.length + 1,
    older: () => setCursors((c) => olderCursors(c, q.data?.nextBefore ?? null)),
    newer: () => setCursors(newerCursors),
    newest: () => setCursors([])
  };
}

// src/desktop/traces/session-detail.tsx
import * as React40 from "react";
import { Badge as Badge6, Button as Button7, Codicon as Codicon7, useValue as useValue16 } from "@hermes/plugin-sdk";

// src/desktop/traces/session-row.tsx
import * as React39 from "react";
import { Badge as Badge5, Tip as Tip6 } from "@hermes/plugin-sdk";
function plural2(n, word) {
  return `${fmtInt(n)} ${word}${n === 1 ? "" : "s"}`;
}
function sessionWallMs(row) {
  return (row.endNs - row.startNs) / 1e6;
}
function SessionMeta({ row }) {
  const tokens = fmtTokens(row.tokens);
  const sub = row.subagentTokens ? fmtTokens(row.subagentTokens) : null;
  return /* @__PURE__ */ React39.createElement("span", { className: "ho-turn-meta" }, row.model ? /* @__PURE__ */ React39.createElement("span", { className: "ho-mono" }, row.model) : null, /* @__PURE__ */ React39.createElement("span", null, plural2(row.turns, "turn")), row.spans != null ? /* @__PURE__ */ React39.createElement("span", null, plural2(row.spans, "span")) : null, row.toolCalls != null ? /* @__PURE__ */ React39.createElement("span", null, plural2(row.toolCalls, "tool call")) : null, tokens ? /* @__PURE__ */ React39.createElement("span", null, tokens, " tok") : null, sub ? /* @__PURE__ */ React39.createElement("span", null, "+", sub, " sub-agents") : null, row.cost != null ? /* @__PURE__ */ React39.createElement("span", null, fmtCostExact(row.cost)) : null, /* @__PURE__ */ React39.createElement("span", null, fmtDurationMs(sessionWallMs(row)), " wall"), row.errors ? /* @__PURE__ */ React39.createElement("span", { className: "ho-tone-bad" }, plural2(row.errors, "error")) : null);
}
function SessionListRow({
  row,
  selected,
  partial,
  onOpen
}) {
  return /* @__PURE__ */ React39.createElement("button", { type: "button", className: "ho-row ho-turn ho-session-row", "aria-current": selected ? "true" : void 0, onClick: () => onOpen(row.session) }, /* @__PURE__ */ React39.createElement(StateDot, { state: row.errors ? "error" : "ok", label: row.errors ? "has errors" : "no errors" }), /* @__PURE__ */ React39.createElement("span", { className: "ho-turn-main" }, /* @__PURE__ */ React39.createElement("span", { className: "ho-turn-head" }, /* @__PURE__ */ React39.createElement("span", { className: "ho-mono ho-session-id" }, row.session), row.platform ? /* @__PURE__ */ React39.createElement(Badge5, { variant: "muted", size: "xs" }, row.platform) : null, partial ? /* @__PURE__ */ React39.createElement(Tip6, { label: "Grouped from the traces on this page of results, not the whole session" }, /* @__PURE__ */ React39.createElement("span", null, /* @__PURE__ */ React39.createElement(Badge5, { variant: "outline", size: "xs" }, "this page only"))) : null, /* @__PURE__ */ React39.createElement("span", { className: "ho-turn-when" }, /* @__PURE__ */ React39.createElement(Tip6, { label: `${fmtAbsTime(row.startNs)} \u2192 ${fmtAbsTime(row.endNs)}` }, /* @__PURE__ */ React39.createElement("span", { className: "ho-muted" }, fmtTimeAgo(row.endNs))))), /* @__PURE__ */ React39.createElement(SessionMeta, { row })));
}

// src/desktop/traces/sessions-data.ts
import { useQuery as useQuery8 } from "@hermes/plugin-sdk";
var TURN_LIMIT = 200;
var REVEAL_LOOKBACK = 168;
function useLiveSessions(lookback, limit, enabled) {
  const scope = useScope();
  return useQuery8({
    queryKey: [...scope, "live-sessions", lookback, limit],
    queryFn: () => client.liveSessions(lookback, limit),
    enabled,
    refetchInterval: usePollMs(),
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous
  });
}
function useLiveSessionLookup(session, enabled) {
  const q = useLiveSessions(REVEAL_LOOKBACK, 500, enabled && !!session);
  return enabled ? (q.data?.sessions || []).find((s2) => s2.session === session) || null : null;
}
var byStart = (a, b) => a.startNs - b.startNs;
function useSessionTurns(source, isLocal, session, lookback) {
  const scope = useScope();
  const q = useQuery8({
    queryKey: [...scope, "session-turns", source, session, lookback],
    queryFn: async () => {
      if (isLocal) {
        const traces = await client.liveSessionTurns({ ...DEFAULT_FILTERS, lookback }, session, TURN_LIMIT);
        return { rows: traces.map(rowFromLive).sort(byStart), grouped: null, ignored: [] };
      }
      const page = await client.searchTraces({ ...DEFAULT_FILTERS, lookback, session }, source, TURN_LIMIT);
      const rows = page.rows.filter((r) => r.session === session).sort(byStart);
      const grouped = groupBySession(rows.map((r) => r.raw)).find((s2) => s2.session === session) || null;
      return { rows, grouped, ignored: page.ignored };
    },
    enabled: !!session,
    refetchInterval: usePollMs(),
    staleTime: 0,
    retry: 1
  });
  return { data: q.data ?? null, loading: q.isLoading, error: fault(q.error), refetch: q.refetch };
}

// src/desktop/traces/session-detail.tsx
function SessionFigures({ row }) {
  const sub = row.subagentTokens ? fmtTokens(row.subagentTokens) : null;
  return /* @__PURE__ */ React40.createElement("div", { className: "ho-session-figures" }, /* @__PURE__ */ React40.createElement("div", { className: "ho-stats" }, /* @__PURE__ */ React40.createElement(Stat, { label: "Turns", value: fmtInt(row.turns) }), /* @__PURE__ */ React40.createElement(Stat, { label: "Tokens", value: row.tokens != null ? fmtTokens(row.tokens) : null, sub: sub ? `+${sub} sub-agents` : void 0 }), /* @__PURE__ */ React40.createElement(Stat, { label: "Cost", value: row.cost != null ? fmtCostExact(row.cost) : null }), /* @__PURE__ */ React40.createElement(Stat, { label: "Errors", value: fmtInt(row.errors), tone: row.errors ? "bad" : void 0 }), /* @__PURE__ */ React40.createElement(Stat, { label: "Wall time", value: fmtDurationMs(sessionWallMs(row)) })), /* @__PURE__ */ React40.createElement(
    Facts,
    {
      items: [
        { label: "Spans", value: row.spans != null ? fmtInt(row.spans) : null },
        { label: "Tool calls", value: row.toolCalls != null ? fmtInt(row.toolCalls) : null },
        { label: "Model", value: row.model ? /* @__PURE__ */ React40.createElement("span", { className: "ho-mono" }, row.model) : null },
        { label: "Platform", value: row.platform },
        { label: "Started", value: row.startNs ? fmtAbsTime(row.startNs) : null },
        { label: "Last active", value: row.endNs ? `${fmtTimeAgo(row.endNs)} \xB7 ${fmtAbsTime(row.endNs)}` : null }
      ]
    }
  ));
}
function SessionDetail({ session, listRow, partial, info }) {
  const open = useValue16($openTrace);
  const lookback = listRow ? sessionLookback(listRow.startNs) : REVEAL_LOOKBACK;
  const turns = useSessionTurns(info.source, info.isLocal, session, lookback);
  const looked = useLiveSessionLookup(session, info.isLocal && !listRow);
  const row = !info.isLocal && turns.data?.grouped || listRow || looked;
  const pageOnly = !info.isLocal && !turns.data?.grouped && partial;
  const rows = turns.data?.rows || [];
  const openTurn = open && rows.some((r) => r.traceId === open.traceId) ? open : null;
  const reach = row ? lookbackCovering(sessionLookback(row.startNs)) : REVEAL_LOOKBACK;
  const showTraces = () => showSessionTraces(session, reach);
  const showLogs = () => showLogsFor({ session }, row ? reach : void 0);
  const close = () => {
    closeTrace();
    $openSession.set(null);
  };
  return /* @__PURE__ */ React40.createElement("div", { className: "ho-session-detail" }, /* @__PURE__ */ React40.createElement("header", { className: "ho-session-head" }, /* @__PURE__ */ React40.createElement(Codicon7, { name: "comment-discussion", className: "ho-muted" }), /* @__PURE__ */ React40.createElement(Id, { value: session, chars: 48, label: "Copy session id" }), row?.platform ? /* @__PURE__ */ React40.createElement(Badge6, { variant: "muted", size: "xs" }, row.platform) : null, pageOnly ? /* @__PURE__ */ React40.createElement(Badge6, { variant: "outline", size: "xs" }, "this page only") : null, /* @__PURE__ */ React40.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React40.createElement(Button7, { variant: "ghost", size: "xs", onClick: showTraces }, /* @__PURE__ */ React40.createElement(Codicon7, { name: "list-tree" }), "Show in Traces"), /* @__PURE__ */ React40.createElement(Button7, { variant: "ghost", size: "xs", onClick: showLogs }, /* @__PURE__ */ React40.createElement(Codicon7, { name: "output" }), "Show logs"), /* @__PURE__ */ React40.createElement(IconButton, { codicon: "close", label: "Close session", onClick: close })), openTurn ? /* @__PURE__ */ React40.createElement(React40.Fragment, null, /* @__PURE__ */ React40.createElement("div", { className: "ho-session-back" }, /* @__PURE__ */ React40.createElement("button", { type: "button", className: "ho-link", onClick: closeTrace }, /* @__PURE__ */ React40.createElement(Codicon7, { name: "arrow-left" }), " All turns of this session")), /* @__PURE__ */ React40.createElement(TraceInspector, { traceId: openTurn.traceId, row: openTurn.row, source: openTurn.source, onClose: closeTrace })) : /* @__PURE__ */ React40.createElement(React40.Fragment, null, row ? /* @__PURE__ */ React40.createElement(SessionFigures, { row }) : null, turns.error ? /* @__PURE__ */ React40.createElement(Fault, { error: turns.error, onRetry: () => void turns.refetch() }) : null, turns.data?.ignored.length ? /* @__PURE__ */ React40.createElement("div", { className: "ho-list-caption" }, info.backend?.name || "The backend", " ignored: ", turns.data.ignored.join(", "), ". The turns below are the results that carry this session id.") : null, /* @__PURE__ */ React40.createElement("div", { className: "ho-list-caption" }, /* @__PURE__ */ React40.createElement("span", null, "Turns, oldest first"), rows.length >= TURN_LIMIT ? /* @__PURE__ */ React40.createElement("span", null, "\xB7 showing the first ", TURN_LIMIT) : null), turns.loading ? /* @__PURE__ */ React40.createElement(Busy, null) : rows.length ? /* @__PURE__ */ React40.createElement("div", { className: "ho-rows" }, rows.map((r) => /* @__PURE__ */ React40.createElement(TurnRow, { key: r.traceId, row: r, onOpen: (t) => openTrace(t.traceId, t, info.source) }))) : turns.error ? null : /* @__PURE__ */ React40.createElement(Blank, { title: "No turns in this window" }, row ? null : `Session ${session} has no turns in the last ${REVEAL_LOOKBACK / 24} days on this source.`)));
}

// src/desktop/views/sessions.tsx
function openSession(session) {
  closeTrace();
  $openSession.set(session);
}
function SessionRows({ rows, openId, partial }) {
  return /* @__PURE__ */ React41.createElement("div", { className: "ho-rows" }, rows.map((row) => /* @__PURE__ */ React41.createElement(SessionListRow, { key: row.session, row, partial, selected: openId === row.session, onOpen: openSession })));
}
function useLiveList(lookback, enabled) {
  const [limit, setLimit] = React41.useState(PAGE3);
  const [limitFor, setLimitFor] = React41.useState(lookback);
  if (limitFor !== lookback) {
    setLimitFor(lookback);
    setLimit(PAGE3);
  }
  const q = useLiveSessions(lookback, limit, enabled);
  return { q, more: () => setLimit((n) => n + PAGE3) };
}
function LiveList({ list: list2, lookback, openId }) {
  const { q, more } = list2;
  const rows = q.data?.sessions || [];
  const error = fault(q.error);
  if (q.isLoading) return /* @__PURE__ */ React41.createElement(Busy, null);
  return /* @__PURE__ */ React41.createElement(React41.Fragment, null, error ? /* @__PURE__ */ React41.createElement(Fault, { error, onRetry: () => void q.refetch() }) : null, rows.length ? /* @__PURE__ */ React41.createElement(SessionRows, { rows, openId }) : error ? null : /* @__PURE__ */ React41.createElement(Blank, { title: `No sessions in the last ${lookbackLabel(lookback)}` }, "Turns carry ", /* @__PURE__ */ React41.createElement("span", { className: "ho-mono" }, "hermes.session_id"), "; sessions group them."), /* @__PURE__ */ React41.createElement("div", { className: "ho-footer" }, /* @__PURE__ */ React41.createElement("span", null, fmtInt(rows.length), " session", rows.length === 1 ? "" : "s", " in the last ", lookbackLabel(lookback), q.data?.has_more ? " \xB7 more available" : ""), /* @__PURE__ */ React41.createElement("span", { className: "ho-spacer" }), q.data?.has_more ? /* @__PURE__ */ React41.createElement(Button8, { variant: "ghost", size: "xs", onClick: more }, "Show more sessions") : null));
}
function groupPage(search, mcpPrefs) {
  const all = search.page?.rows || [];
  const shown = all.filter((t) => !hidesMcp(mcpPrefs, t.rootName, t.error));
  const rows = groupBySession(shown.map((r) => r.raw));
  return { all, shown, rows, fromTrace: rows.filter((r) => r.fromTrace).length };
}
function BackendList({
  search,
  grouped,
  lookback,
  openId,
  backendName
}) {
  const { all, shown, rows, fromTrace } = grouped;
  if (search.loading) return /* @__PURE__ */ React41.createElement(Busy, null);
  return /* @__PURE__ */ React41.createElement(React41.Fragment, null, search.error ? /* @__PURE__ */ React41.createElement(Fault, { error: search.error, onRetry: () => void search.refetch() }) : null, rows.length ? /* @__PURE__ */ React41.createElement(React41.Fragment, null, /* @__PURE__ */ React41.createElement("div", { className: "ho-list-caption" }, fmtInt(rows.length), " session", rows.length === 1 ? "" : "s", " grouped from the ", fmtInt(shown.length), " results on this page", fromTrace ? ` \xB7 ${fmtInt(fromTrace)} without a session id, each shown as its own session (named by its trace id)` : ""), /* @__PURE__ */ React41.createElement(SessionRows, { rows, openId, partial: true })) : search.error ? null : /* @__PURE__ */ React41.createElement(Blank, { title: search.before ? "No older traces" : `No sessions in the last ${lookbackLabel(lookback)}` }, "Widen the lookback or run a turn."), /* @__PURE__ */ React41.createElement(
    SearchFooter,
    {
      search,
      shown,
      hiddenPings: all.length - shown.length,
      filters: { ...DEFAULT_FILTERS, lookback },
      isLocal: false,
      backendName
    }
  ));
}
function SessionsView() {
  const info = useSourceInfo();
  const live = useLiveStatus();
  const openId = useValue17($openSession);
  const mcpPrefs = useValue17($prefs);
  const lookback = useValue17($range);
  const notice = sourceNotice(info, live.data);
  const liveList = useLiveList(lookback, !notice && info.isLocal);
  const filters = React41.useMemo(() => ({ ...DEFAULT_FILTERS, lookback }), [lookback]);
  const search = useTraceSearch({ filters, source: info.source, isLocal: false, enabled: !notice && !info.isLocal });
  const grouped = groupPage(search, mcpPrefs);
  const listed = info.isLocal ? liveList.q.data?.sessions || [] : grouped.rows;
  const listRow = openId && listed.find((r) => r.session === openId) || null;
  const list2 = /* @__PURE__ */ React41.createElement(React41.Fragment, null, /* @__PURE__ */ React41.createElement(Toolbar, null, /* @__PURE__ */ React41.createElement("span", { className: "ho-muted" }, info.isLocal ? "Whole sessions from the local store" : "Grouped from trace search results")), notice || (info.isLocal ? /* @__PURE__ */ React41.createElement(LiveList, { list: liveList, lookback, openId }) : /* @__PURE__ */ React41.createElement(BackendList, { search, grouped, lookback, openId, backendName: info.backend?.name || null })));
  return /* @__PURE__ */ React41.createElement(
    Split,
    {
      open: !!openId,
      list: list2,
      detail: openId ? /* @__PURE__ */ React41.createElement(SessionDetail, { key: `${info.source}:${openId}`, session: openId, listRow, partial: !info.isLocal, info }) : null
    }
  );
}

// src/desktop/views/setup.tsx
import * as React47 from "react";
import { SearchField as SearchField4, Switch as Switch5, cn as cn20, useValue as useValue18 } from "@hermes/plugin-sdk";

// src/desktop/setup/backends.tsx
import * as React42 from "react";
import { Badge as Badge7, Button as Button9, Tip as Tip7 } from "@hermes/plugin-sdk";
var PILL_VARIANT = { on: "success", forced: "warn", off: "muted", na: "outline" };
function Signals({ b }) {
  return /* @__PURE__ */ React42.createElement("span", { className: "ho-backend-signals" }, SIGNALS2.map((sig) => {
    const st = b.signals[sig];
    if (!st) return null;
    const pill = signalPill(sig, st, b.display_type);
    return /* @__PURE__ */ React42.createElement(Tip7, { key: sig, label: pill.title }, /* @__PURE__ */ React42.createElement(Badge7, { variant: PILL_VARIANT[pill.cls], size: "xs" }, pill.label));
  }));
}
function ReadBack({ info }) {
  if (!info.supported) return /* @__PURE__ */ React42.createElement("span", { className: "ho-muted" }, unusableReason(info, "traces"));
  const needs = ["traces", "metrics", "logs"];
  const readable = needs.filter((n) => backendUsable(info, n));
  const not = needs.filter((n) => !backendUsable(info, n));
  return /* @__PURE__ */ React42.createElement("span", null, readable.join(", "), not.length ? /* @__PURE__ */ React42.createElement("span", { className: "ho-muted" }, " \xB7 ", not.map((n) => `${n}: ${unusableReason(info, n)}`).join(" \xB7 ")) : null);
}
function Details({ b }) {
  const endpoint = backendEndpoint(b);
  const rows = [];
  for (const [k, v] of Object.entries(b.fields)) {
    if (!((k === "endpoint" || k === "base_url") && String(v) === endpoint)) rows.push({ k, v: /* @__PURE__ */ React42.createElement("span", { className: "ho-mono" }, String(v)) });
  }
  rows.push({
    k: "ui",
    v: b.ui.url ? /* @__PURE__ */ React42.createElement("span", { className: "ho-kv-value" }, /* @__PURE__ */ React42.createElement(ExternalLink, { href: b.ui.url }, b.ui.url), /* @__PURE__ */ React42.createElement(Origin, { source: b.ui.source === "file" ? "ui_url" : "derived" })) : /* @__PURE__ */ React42.createElement("span", { className: "ho-muted" }, b.ui.note)
  });
  if (b.signals.metrics?.exported) {
    rows.push({
      k: "temporality",
      v: /* @__PURE__ */ React42.createElement("span", { className: "ho-kv-value" }, /* @__PURE__ */ React42.createElement("span", { className: "ho-mono" }, b.metrics_temporality.value), /* @__PURE__ */ React42.createElement(Origin, { source: b.metrics_temporality.source }))
    });
  }
  for (const [k, v] of Object.entries(b.query_fields || {})) {
    rows.push({
      k,
      v: /* @__PURE__ */ React42.createElement("span", { className: "ho-kv-value" }, /* @__PURE__ */ React42.createElement("span", { className: "ho-mono" }, String(v)), /* @__PURE__ */ React42.createElement(Origin, { source: "query" }, "query"))
    });
  }
  for (const [k, v] of Object.entries(b.headers || {})) rows.push({ k: `header ${k}`, v: /* @__PURE__ */ React42.createElement("span", { className: "ho-mono" }, String(v)) });
  for (const c of b.credentials) {
    rows.push({
      k: c.field,
      v: c.set ? /* @__PURE__ */ React42.createElement("span", { className: "ho-kv-value" }, /* @__PURE__ */ React42.createElement("span", { className: "ho-mono" }, c.value ?? "set"), c.source ? /* @__PURE__ */ React42.createElement(Origin, { source: c.source }) : null) : /* @__PURE__ */ React42.createElement("span", { className: "ho-tone-warn" }, c.source || "not set")
    });
  }
  return /* @__PURE__ */ React42.createElement("dl", { className: "ho-kv" }, rows.map((r) => /* @__PURE__ */ React42.createElement(React42.Fragment, { key: r.k }, /* @__PURE__ */ React42.createElement("dt", null, r.k), /* @__PURE__ */ React42.createElement("dd", null, r.v))));
}
function BackendBlock({
  b,
  info,
  source,
  onUse,
  compact
}) {
  const endpoint = backendEndpoint(b);
  const queryable = !!info && backendUsable(info, "traces");
  return /* @__PURE__ */ React42.createElement("section", { className: "ho-backend", "aria-label": b.name }, /* @__PURE__ */ React42.createElement("header", { className: "ho-backend-head" }, /* @__PURE__ */ React42.createElement("span", { className: "ho-backend-name" }, b.name), showTypeBadge(b) ? /* @__PURE__ */ React42.createElement(Badge7, { variant: "muted", size: "xs" }, b.display_type) : null, !compact && b.docs_path ? /* @__PURE__ */ React42.createElement(DocsLink, { path: b.docs_path }, "docs") : null, /* @__PURE__ */ React42.createElement("span", { className: "ho-spacer" }), queryable && onUse ? source === b.name ? /* @__PURE__ */ React42.createElement("span", { className: "ho-muted" }, "views read from here") : /* @__PURE__ */ React42.createElement(Button9, { variant: "outline", size: "xs", onClick: () => onUse(b.name) }, "Use as source") : null), /* @__PURE__ */ React42.createElement("dl", { className: "ho-kv" }, /* @__PURE__ */ React42.createElement("dt", null, "endpoint"), /* @__PURE__ */ React42.createElement("dd", null, endpoint ? /* @__PURE__ */ React42.createElement(Copyable, { value: endpoint, label: `Copy the ${b.name} endpoint` }) : /* @__PURE__ */ React42.createElement("span", { className: "ho-muted" }, "none")), /* @__PURE__ */ React42.createElement("dt", null, "receives"), /* @__PURE__ */ React42.createElement("dd", null, /* @__PURE__ */ React42.createElement(Signals, { b })), info ? /* @__PURE__ */ React42.createElement(React42.Fragment, null, /* @__PURE__ */ React42.createElement("dt", null, "read back"), /* @__PURE__ */ React42.createElement("dd", null, /* @__PURE__ */ React42.createElement(ReadBack, { info }))) : null), compact ? null : /* @__PURE__ */ React42.createElement(Details, { b }));
}
function BackendList2({
  backends,
  infos,
  source,
  onUse,
  compact
}) {
  return /* @__PURE__ */ React42.createElement("div", { className: "ho-backends" }, backends.map((b, i) => /* @__PURE__ */ React42.createElement(BackendBlock, { key: `${b.name}-${i}`, b, info: infos.find((x) => x.name === b.name), source, onUse, compact })));
}

// src/desktop/setup/config.tsx
import * as React43 from "react";
import { CopyButton as CopyButton7, SegmentedControl as SegmentedControl9 } from "@hermes/plugin-sdk";
var MODES = [
  { id: "file", label: "File as written" },
  { id: "effective", label: "Effective config" }
];
function Yaml({ text, query }) {
  const q = query.trim().toLowerCase();
  return /* @__PURE__ */ React43.createElement("pre", { className: "ho-yaml" }, q ? text.split("\n").map((line, i) => /* @__PURE__ */ React43.createElement(React43.Fragment, { key: i }, line.toLowerCase().includes(q) ? /* @__PURE__ */ React43.createElement("mark", { className: "ho-mark" }, line) : line, "\n")) : text);
}
function FileFacts({ report }) {
  const c = report.config;
  return /* @__PURE__ */ React43.createElement(React43.Fragment, null, /* @__PURE__ */ React43.createElement(
    Facts,
    {
      items: [
        { label: "Path", value: /* @__PURE__ */ React43.createElement(Copyable, { value: editablePath(c), label: "Copy the config file path" }) },
        { label: "Chosen by", value: /* @__PURE__ */ React43.createElement(Origin, { source: c.path_source }, pathSourceLabel(c.path_source)) },
        { label: "Edited", value: c.exists && c.mtime ? /* @__PURE__ */ React43.createElement("span", { title: fmtAbsTime(c.mtime * 1e9) }, fmtTimeAgo(c.mtime * 1e9)) : null }
      ]
    }
  ), configFileWarnings(c).map((w) => /* @__PURE__ */ React43.createElement("p", { key: w, className: "ho-setup-para ho-tone-warn" }, w)), !c.path ? /* @__PURE__ */ React43.createElement("p", { className: "ho-setup-para ho-muted" }, "No config file. Create ", /* @__PURE__ */ React43.createElement("span", { className: "ho-mono" }, c.durable_path), " to change settings; see the", " ", /* @__PURE__ */ React43.createElement(DocsLink, { path: "/configuration/overview" }, "configuration guide"), ".") : null, c.unknown_keys.length ? /* @__PURE__ */ React43.createElement("p", { className: "ho-setup-para ho-muted" }, "Also in the file:", " ", c.unknown_keys.map((u, i) => /* @__PURE__ */ React43.createElement(React43.Fragment, { key: u.key }, i ? ", " : "", /* @__PURE__ */ React43.createElement("span", { className: "ho-mono" }, u.key), u.note ? /* @__PURE__ */ React43.createElement(React43.Fragment, null, " (", /* @__PURE__ */ React43.createElement(Description, { text: u.note }), ")") : /* @__PURE__ */ React43.createElement("span", { className: "ho-tone-warn" }, " (not a known setting)")))) : null, c.deprecated_keys?.length ? /* @__PURE__ */ React43.createElement("p", { className: "ho-setup-para ho-muted" }, /* @__PURE__ */ React43.createElement("span", { className: "ho-tone-warn" }, "Deprecated spelling:"), " ", /* @__PURE__ */ React43.createElement("span", { className: "ho-mono" }, c.deprecated_keys.map((u) => u.key).join(", ")), ". The", " ", /* @__PURE__ */ React43.createElement("span", { className: "ho-mono" }, "logs:"), " block is the preferred form; see the", " ", /* @__PURE__ */ React43.createElement(DocsLink, { path: "/configuration/logs#configuration" }, "logs configuration"), ".") : null);
}
function ConfigFile({ report, query }) {
  const [mode, setMode] = React43.useState("file");
  const c = report.config;
  const text = mode === "file" ? c.raw || "" : report.effective_yaml;
  const matches = matchingLineCount(text, query);
  const caption = mode === "file" ? c.exists ? `${c.path}${report.reveal ? "" : " \xB7 secrets masked"}` : "no config file to show" : "every setting after env, file and defaults are applied; each key notes its source";
  return /* @__PURE__ */ React43.createElement(React43.Fragment, null, /* @__PURE__ */ React43.createElement(Section, { title: "Config file" }, /* @__PURE__ */ React43.createElement(FileFacts, { report })), /* @__PURE__ */ React43.createElement(
    Section,
    {
      title: "YAML",
      hint: query.trim() ? `${matches} line${matches === 1 ? "" : "s"} match` : void 0,
      actions: text ? /* @__PURE__ */ React43.createElement(CopyButton7, { text, appearance: "button", label: "Copy", showLabel: true, buttonSize: "xs" }) : null
    },
    /* @__PURE__ */ React43.createElement("div", { className: "ho-setup-yaml-bar" }, /* @__PURE__ */ React43.createElement(SegmentedControl9, { options: MODES, value: mode, onChange: (id) => setMode(id), sizing: "content" }), /* @__PURE__ */ React43.createElement("span", { className: "ho-muted ho-setup-caption" }, caption)),
    mode === "file" && c.raw == null ? /* @__PURE__ */ React43.createElement("p", { className: "ho-setup-para ho-muted" }, c.raw_error || /* @__PURE__ */ React43.createElement(React43.Fragment, null, "Create ", /* @__PURE__ */ React43.createElement("span", { className: "ho-mono" }, c.durable_path), ". The effective config is a starting point you can paste in.")) : /* @__PURE__ */ React43.createElement(Yaml, { text, query })
  ));
}

// src/desktop/setup/env.tsx
import * as React44 from "react";
import { Switch as Switch4 } from "@hermes/plugin-sdk";
function Environment({ report, query }) {
  const [showUnset, setShowUnset] = React44.useState(false);
  const counts = envCounts(report.env);
  const groups = groupEnv(report.env, showUnset, query);
  const invalid = invalidEnvNotes(report.fields);
  return /* @__PURE__ */ React44.createElement(React44.Fragment, null, (report.env_notices ?? []).map((n) => /* @__PURE__ */ React44.createElement("p", { key: n, className: "ho-setup-para ho-tone-warn", role: "status" }, n)), /* @__PURE__ */ React44.createElement("div", { className: "ho-setup-env-bar" }, /* @__PURE__ */ React44.createElement("span", { className: "ho-muted" }, counts.set, " set of ", counts.known, " the plugin reads, as seen by the process that answered (pid ", report.process.pid, "); the gateway may differ"), /* @__PURE__ */ React44.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React44.createElement("label", { className: "ho-inline-toggle" }, /* @__PURE__ */ React44.createElement(Switch4, { size: "xs", checked: showUnset, onCheckedChange: setShowUnset, "aria-label": "Show unset variables" }), "Show unset variables")), groups.length === 0 ? /* @__PURE__ */ React44.createElement(Blank, { title: query.trim() ? "No variable matches" : "No plugin environment variables set" }, query.trim() ? null : "Every setting comes from the file or its default. Show unset variables to see every variable the plugin would read.") : null, groups.map((g) => /* @__PURE__ */ React44.createElement(Section, { key: g.group, title: g.label, hint: String(g.entries.length) }, /* @__PURE__ */ React44.createElement("div", { className: "ho-fields" }, g.entries.map((e) => /* @__PURE__ */ React44.createElement("div", { key: e.name, className: "ho-field" }, /* @__PURE__ */ React44.createElement("div", { className: "ho-field-name" }, /* @__PURE__ */ React44.createElement("span", { className: "ho-mono ho-field-key" }, e.name), e.maps_to ? /* @__PURE__ */ React44.createElement("span", { className: "ho-field-env" }, "sets ", /* @__PURE__ */ React44.createElement("span", { className: "ho-mono" }, e.maps_to)) : null, /* @__PURE__ */ React44.createElement("div", { className: "ho-field-desc" }, /* @__PURE__ */ React44.createElement(Description, { text: e.description }))), /* @__PURE__ */ React44.createElement("div", { className: "ho-field-value" }, e.set ? /* @__PURE__ */ React44.createElement("span", { className: "ho-mono" }, e.value) : /* @__PURE__ */ React44.createElement("span", { className: "ho-muted" }, "unset"), invalid[e.name] ? /* @__PURE__ */ React44.createElement("div", { className: "ho-field-note ho-tone-warn" }, invalid[e.name]) : null)))))));
}

// src/desktop/setup/fields.tsx
import * as React45 from "react";
import { cn as cn19 } from "@hermes/plugin-sdk";
function Value({ f }) {
  if (f.value == null) return /* @__PURE__ */ React45.createElement("span", { className: "ho-muted" }, "unset");
  if (f.kind === "map") {
    const entries = Object.entries(f.value);
    if (!entries.length) return /* @__PURE__ */ React45.createElement("span", { className: "ho-muted" }, "empty");
    return /* @__PURE__ */ React45.createElement("span", { className: "ho-field-map" }, entries.map(([k, v]) => /* @__PURE__ */ React45.createElement("span", { key: k, className: "ho-mono" }, /* @__PURE__ */ React45.createElement("span", { className: "ho-muted" }, k, ":"), " ", String(v))));
  }
  if (f.kind !== "bool") return /* @__PURE__ */ React45.createElement("span", { className: "ho-mono" }, displayValue(f));
  return /* @__PURE__ */ React45.createElement("span", { className: f.value ? "ho-field-on" : void 0 }, displayValue(f));
}
function FieldRow({ f }) {
  const note = sourceNote(f);
  const hint = defaultHint(f);
  const flagged = f.env_invalid || f.file_invalid;
  return /* @__PURE__ */ React45.createElement("div", { className: "ho-field", id: `ho-field-${f.key}` }, /* @__PURE__ */ React45.createElement("div", { className: "ho-field-name" }, /* @__PURE__ */ React45.createElement("span", { className: "ho-mono ho-field-key" }, f.key), /* @__PURE__ */ React45.createElement("span", { className: "ho-field-env" }, f.env_var ? /* @__PURE__ */ React45.createElement("span", { className: "ho-mono" }, f.env_var) : "yaml only"), /* @__PURE__ */ React45.createElement("div", { className: "ho-field-desc" }, /* @__PURE__ */ React45.createElement(Description, { text: f.description }))), /* @__PURE__ */ React45.createElement("div", { className: "ho-field-value" }, /* @__PURE__ */ React45.createElement("div", { className: "ho-field-line" }, /* @__PURE__ */ React45.createElement(Value, { f }), /* @__PURE__ */ React45.createElement(Origin, { source: f.source })), hint ? /* @__PURE__ */ React45.createElement("div", { className: "ho-field-note" }, hint) : null, note ? /* @__PURE__ */ React45.createElement("div", { className: cn19("ho-field-note", flagged && "ho-tone-warn") }, note) : null));
}
function FieldList({ fields }) {
  return /* @__PURE__ */ React45.createElement("div", { className: "ho-fields" }, fields.map((f) => /* @__PURE__ */ React45.createElement(FieldRow, { key: f.key, f })));
}

// src/desktop/setup/overview.tsx
import * as React46 from "react";
import { Button as Button10 } from "@hermes/plugin-sdk";
function Health({ report }) {
  const s2 = setupSummary(report);
  const blocking = setupProblems(report).filter((p) => p.level === "bad").length;
  let state = "ok";
  let text;
  if (s2.enabled === false) {
    state = "error";
    text = "Switched off: no hooks run and nothing is exported";
  } else if (blocking) {
    state = "error";
    text = `${blocking} problem${blocking === 1 ? "" : "s"} stop${blocking === 1 ? "s" : ""} telemetry from arriving`;
  } else if (s2.exporting.length) {
    text = `Exporting to ${s2.exporting.map((b) => b.name).join(", ")}`;
  } else if (s2.liveStore) {
    text = "No backend: telemetry stays in the local store on this machine";
  } else {
    state = "idle";
    text = "No backend and the local store is off: telemetry goes nowhere";
  }
  return /* @__PURE__ */ React46.createElement("div", { className: "ho-setup-health" }, /* @__PURE__ */ React46.createElement(StateDot, { state }), /* @__PURE__ */ React46.createElement("span", null, text));
}
function Problem({ p }) {
  return /* @__PURE__ */ React46.createElement("li", { className: "ho-problem" }, /* @__PURE__ */ React46.createElement(
    "span",
    {
      className: p.level === "bad" ? "ho-state-dot ho-state-error" : "ho-state-dot ho-dot-warn",
      role: "img",
      "aria-label": p.level === "bad" ? "blocking" : "warning"
    }
  ), /* @__PURE__ */ React46.createElement("div", { className: "ho-problem-body" }, /* @__PURE__ */ React46.createElement("div", { className: p.level === "bad" ? "ho-tone-bad" : "ho-tone-warn" }, p.title), p.fix ? /* @__PURE__ */ React46.createElement("div", { className: "ho-muted" }, p.fix) : null));
}
function Overview({
  report,
  source,
  onSection
}) {
  const s2 = setupSummary(report);
  const problems = setupProblems(report);
  const c = report.config;
  const onOff = (v) => v == null ? null : v ? "on" : "off";
  return /* @__PURE__ */ React46.createElement(React46.Fragment, null, /* @__PURE__ */ React46.createElement(Section, null, /* @__PURE__ */ React46.createElement(Health, { report })), problems.length ? /* @__PURE__ */ React46.createElement(Section, { title: "Problems", hint: fmtInt(problems.length) }, /* @__PURE__ */ React46.createElement("ul", { className: "ho-problems" }, problems.map((p) => /* @__PURE__ */ React46.createElement(Problem, { key: p.id, p })))) : null, /* @__PURE__ */ React46.createElement(
    Section,
    {
      title: "At a glance",
      actions: /* @__PURE__ */ React46.createElement(Button10, { variant: "ghost", size: "xs", onClick: () => onSection("backends") }, "Backends")
    },
    /* @__PURE__ */ React46.createElement(
      Facts,
      {
        items: [
          { label: "Plugin", value: report.process.plugin_version ? `hermes-otel ${report.process.plugin_version}` : null },
          { label: "Enabled", value: onOff(s2.enabled) },
          { label: "Backends", value: s2.backends.length ? s2.backends.map((b) => b.name).join(", ") : "none" },
          { label: "Views read from", value: source === LOCAL ? "Local store" : source },
          { label: "Local store", value: onOff(s2.liveStore) },
          { label: "Content", value: s2.capture ? `${s2.capture.mode}: ${s2.capture.detail}` : null },
          { label: "Sample rate", value: s2.sampleRate != null ? String(s2.sampleRate) : null },
          { label: "Config fingerprint", value: c.fingerprint ? /* @__PURE__ */ React46.createElement("span", { className: "ho-mono" }, c.fingerprint) : null },
          { label: "Resolved", value: /* @__PURE__ */ React46.createElement("span", { title: fmtAbsTime(report.resolved_at * 1e9) }, fmtTimeAgo(report.resolved_at * 1e9)) }
        ]
      }
    )
  ), /* @__PURE__ */ React46.createElement(Section, { title: "Values" }, /* @__PURE__ */ React46.createElement("div", { className: "ho-stats" }, /* @__PURE__ */ React46.createElement(Stat, { label: "Settings", value: fmtInt(report.fields.length), sub: `${fmtInt(report.counts.changed)} changed from default` }), /* @__PURE__ */ React46.createElement(Stat, { label: "From file", value: fmtInt(report.counts.file), sub: c.exists ? "in the config file" : "no file" }), /* @__PURE__ */ React46.createElement(Stat, { label: "From env", value: fmtInt(report.counts.env), sub: "HERMES_OTEL_* variables" }), /* @__PURE__ */ React46.createElement(Stat, { label: "Defaults", value: fmtInt(report.counts.default) })), /* @__PURE__ */ React46.createElement("div", { className: "ho-setup-precedence" }, "Precedence: ", /* @__PURE__ */ React46.createElement(Origin, { source: "env" }), " over ", /* @__PURE__ */ React46.createElement(Origin, { source: "file" }), " over ", /* @__PURE__ */ React46.createElement(Origin, { source: "default" }))), /* @__PURE__ */ React46.createElement(Section, { title: "Where to change it" }, /* @__PURE__ */ React46.createElement("p", { className: "ho-setup-para" }, "This view is read-only. The plugin reads its settings from"), /* @__PURE__ */ React46.createElement("div", { className: "ho-setup-path" }, /* @__PURE__ */ React46.createElement(Copyable, { value: editablePath(c), label: "Copy the config file path" }), /* @__PURE__ */ React46.createElement(Origin, { source: c.path_source }, pathSourceLabel(c.path_source))), /* @__PURE__ */ React46.createElement("p", { className: "ho-setup-para" }, "Edit that file, or use Settings \u2192 Plugins \u2192 OpenTelemetry \u2192 Agent settings for the form Hermes generates. See the", " ", /* @__PURE__ */ React46.createElement(DocsLink, { path: "/configuration/overview" }, "configuration guide"), "."), /* @__PURE__ */ React46.createElement("p", { className: "ho-setup-para ho-muted" }, report.process.note)));
}

// src/desktop/setup/report.ts
import { useQuery as useQuery9 } from "@hermes/plugin-sdk";
function useSettingsReport(reveal = false) {
  const scope = useScope();
  const q = useQuery9({
    queryKey: [...scope, "settings", reveal],
    queryFn: () => client.settings(reveal),
    staleTime: 3e4,
    gcTime: reveal ? 0 : void 0,
    retry: 1,
    placeholderData: (previous) => previous && !previous.reveal ? previous : void 0
  });
  return { report: q.data ?? null, loading: q.isLoading, fetching: q.isFetching, error: fault(q.error), refetch: q.refetch };
}

// src/desktop/views/setup.tsx
var isFieldSection = (id) => id !== "file" && id !== "env";
function SectionNav({ report, current, onSelect }) {
  const narrow = useNarrow();
  const problems = setupProblems(report);
  const blocking = problems.some((p) => p.level === "bad");
  return /* @__PURE__ */ React47.createElement("nav", { className: cn20("ho-setup-nav", narrow && "ho-setup-nav-strip"), "aria-label": "Setup sections" }, setupSections(report).map((s2) => /* @__PURE__ */ React47.createElement("button", { key: s2.id, type: "button", className: "ho-setup-nav-item", "aria-current": s2.id === current ? "true" : void 0, onClick: () => onSelect(s2.id) }, /* @__PURE__ */ React47.createElement("span", { className: "ho-setup-nav-label" }, s2.label), s2.id === "overview" && problems.length ? /* @__PURE__ */ React47.createElement("span", { className: cn20("ho-num", blocking ? "ho-tone-bad" : "ho-tone-warn"), "aria-label": `${problems.length} problems` }, problems.length) : s2.count != null ? /* @__PURE__ */ React47.createElement("span", { className: "ho-num ho-muted" }, s2.count) : null)));
}
function Backends({ report }) {
  const info = useSourceInfo();
  const source = useValue18($source);
  const backends = reportBackends(report);
  const options = report.fields.filter((f) => f.group === "Backends");
  return /* @__PURE__ */ React47.createElement(React47.Fragment, null, backends.length ? /* @__PURE__ */ React47.createElement(BackendList2, { backends, infos: info.backends, source, onUse: info.setSource }) : /* @__PURE__ */ React47.createElement(Blank, { title: "No backends configured" }, "Telemetry stays in the local store on this machine. Add a backends: entry to the config file to export it; single-backend environment variables, if any, are listed under Environment."), options.length ? /* @__PURE__ */ React47.createElement(Section, { title: "Options" }, /* @__PURE__ */ React47.createElement(FieldList, { fields: options })) : null);
}
function Matches({ report, query, changedOnly }) {
  const groups = groupFields(filterFields(report.fields, { query, changedOnly }), report.groups);
  if (!groups.length) return /* @__PURE__ */ React47.createElement(Blank, { title: "No setting matches" });
  return /* @__PURE__ */ React47.createElement(React47.Fragment, null, groups.map((g) => /* @__PURE__ */ React47.createElement(Section, { key: g.group, title: g.group, hint: String(g.fields.length) }, /* @__PURE__ */ React47.createElement(FieldList, { fields: g.fields }))));
}
function Content2({
  report,
  section,
  query,
  changedOnly,
  onSection
}) {
  const source = useValue18($source);
  if (section === "file") return /* @__PURE__ */ React47.createElement(ConfigFile, { report, query });
  if (section === "env") return /* @__PURE__ */ React47.createElement(Environment, { report, query });
  if (query.trim()) return /* @__PURE__ */ React47.createElement(Matches, { report, query, changedOnly });
  if (section === "overview") return /* @__PURE__ */ React47.createElement(Overview, { report, source, onSection });
  if (section === "backends") return /* @__PURE__ */ React47.createElement(Backends, { report });
  const group = section.replace(/^group:/, "");
  const fields = filterFields(
    report.fields.filter((f) => f.group === group),
    { changedOnly }
  );
  return fields.length ? /* @__PURE__ */ React47.createElement(FieldList, { fields }) : /* @__PURE__ */ React47.createElement(Blank, { title: "Nothing changed from the defaults here" });
}
function SetupView() {
  const [reveal, setReveal] = React47.useState(false);
  const [section, setSection] = React47.useState("overview");
  const [query, setQuery] = React47.useState("");
  const [changedOnly, setChangedOnly] = React47.useState(false);
  const { report, loading, fetching, error, refetch } = useSettingsReport(reveal);
  const narrow = useNarrow();
  if (loading && !report) return /* @__PURE__ */ React47.createElement(Busy, null);
  if (!report) return error ? /* @__PURE__ */ React47.createElement(Fault, { error, onRetry: () => void refetch() }) : /* @__PURE__ */ React47.createElement(Busy, null);
  const known = setupSections(report).some((s2) => s2.id === section);
  const current = known ? section : "overview";
  const listsOptions = current.startsWith("group:") || isFieldSection(current) && !!query.trim();
  const placeholder = current === "file" ? "Find in the YAML" : current === "env" ? "Filter variables" : "Filter settings by name, value or description";
  return /* @__PURE__ */ React47.createElement("div", { className: cn20("ho-setup", narrow && "ho-setup-narrow") }, /* @__PURE__ */ React47.createElement(SectionNav, { report, current, onSelect: setSection }), /* @__PURE__ */ React47.createElement("div", { className: "ho-setup-main" }, /* @__PURE__ */ React47.createElement(Toolbar, null, /* @__PURE__ */ React47.createElement(SearchField4, { value: query, onChange: setQuery, placeholder, "aria-label": "Filter" }), listsOptions ? /* @__PURE__ */ React47.createElement("label", { className: "ho-inline-toggle" }, /* @__PURE__ */ React47.createElement(Switch5, { size: "xs", checked: changedOnly, onCheckedChange: setChangedOnly, "aria-label": "Changed from default only" }), "Changed only") : null, /* @__PURE__ */ React47.createElement(Spacer, null), /* @__PURE__ */ React47.createElement("label", { className: "ho-inline-toggle" }, /* @__PURE__ */ React47.createElement(Switch5, { size: "xs", checked: reveal, onCheckedChange: setReveal, "aria-label": "Reveal secrets" }), "Reveal secrets"), /* @__PURE__ */ React47.createElement(IconButton, { codicon: "refresh", label: "Re-read the file and environment", onClick: () => void refetch(), disabled: fetching })), error ? /* @__PURE__ */ React47.createElement(Fault, { error, onRetry: () => void refetch() }) : null, /* @__PURE__ */ React47.createElement("div", { className: "ho-scroll" }, /* @__PURE__ */ React47.createElement(Content2, { report, section: current, query, changedOnly, onSection: setSection }))));
}

// src/desktop/views/traces.tsx
import * as React50 from "react";
import { Button as Button12, useValue as useValue19 } from "@hermes/plugin-sdk";

// src/desktop/traces/filters.tsx
import * as React49 from "react";
import {
  Badge as Badge8,
  Button as Button11,
  Codicon as Codicon8,
  Input as Input5,
  Popover as Popover4,
  PopoverContent as PopoverContent4,
  PopoverTrigger as PopoverTrigger4,
  SearchField as SearchField5,
  SegmentedControl as SegmentedControl10,
  Select as Select2,
  SelectContent as SelectContent2,
  SelectItem as SelectItem2,
  SelectTrigger as SelectTrigger2,
  SelectValue as SelectValue2,
  Switch as Switch6,
  cn as cn22
} from "@hermes/plugin-sdk";

// src/desktop/traces/fields.tsx
import * as React48 from "react";
import { Input as Input4, Tip as Tip8, cn as cn21 } from "@hermes/plugin-sdk";
var SUPPORT_NOTE = {
  client: "Applied after the backend answers, so a page can come back short.",
  none: "This source ignores this field."
};
var ignored = (support) => support === "none";
function useDraft(value2, commit, delay = 400) {
  const [draft, setDraft] = React48.useState(value2);
  const [seen, setSeen] = React48.useState(value2);
  if (seen !== value2) {
    setSeen(value2);
    setDraft(value2);
  }
  const commitRef = React48.useRef(commit);
  commitRef.current = commit;
  React48.useEffect(() => {
    if (draft === value2) return;
    const t = setTimeout(() => commitRef.current(draft), delay);
    return () => clearTimeout(t);
  }, [draft, value2, delay]);
  const flush = () => {
    if (draft !== value2) commit(draft);
  };
  return { draft, setDraft, flush };
}
function Field({ label, support, children }) {
  return /* @__PURE__ */ React48.createElement("label", { className: cn21("ho-tf-field", ignored(support) && "ho-tf-off") }, /* @__PURE__ */ React48.createElement("span", { className: "ho-tf-label" }, label, support === "client" ? /* @__PURE__ */ React48.createElement("span", { className: "ho-tf-note" }, "after fetch") : support === "none" ? /* @__PURE__ */ React48.createElement("span", { className: "ho-tf-note" }, "ignored") : null), children);
}
function TextField({
  value: value2,
  onCommit,
  placeholder,
  label,
  type = "text",
  disabled
}) {
  const { draft, setDraft, flush } = useDraft(value2, onCommit);
  return /* @__PURE__ */ React48.createElement(
    Input4,
    {
      size: "xs",
      type,
      min: type === "number" ? 0 : void 0,
      value: draft,
      placeholder,
      "aria-label": label,
      disabled,
      onChange: (e) => setDraft(e.target.value),
      onKeyDown: (e) => {
        if (e.key === "Enter") flush();
      },
      onBlur: flush
    }
  );
}
function SupportTip({ support, children }) {
  return /* @__PURE__ */ React48.createElement(Tip8, { label: SUPPORT_NOTE[support] }, children);
}

// src/desktop/traces/filters.tsx
var POPOVER_FIELDS = ["tool", "model", "session", "minDurationMs", "traceId", "q", "service", "rootsOnly"];
var ANY2 = "any";
var STATUS_OPTIONS = [
  { id: ANY2, label: "Any" },
  { id: "ok", label: "OK" },
  { id: "error", label: "Errors" }
];
function rawQueryLabel(status2) {
  const lang = status2?.query_lang_label || "";
  if (!lang) return "Native query";
  return /filter$/i.test(lang.trim()) ? lang : `${lang} query`;
}
function MoreFilters({ filters, set, info }) {
  const sup = (k) => fieldSupport(info.filters, k);
  const backend = !info.isLocal;
  const [traceId, setTraceId] = React49.useState("");
  const open = () => {
    const id = traceId.trim();
    if (id) openTrace(id, null, info.source);
  };
  const service = info.status?.default_service ? `any (adapter default ${info.status.default_service})` : "any";
  return /* @__PURE__ */ React49.createElement("div", { className: "ho-tf-pop" }, /* @__PURE__ */ React49.createElement(Field, { label: "Tool", support: sup("tool") }, /* @__PURE__ */ React49.createElement(TextField, { label: "Tool", value: filters.tool, onCommit: (v) => set("tool", v), placeholder: "terminal", disabled: sup("tool") === "none" })), /* @__PURE__ */ React49.createElement(Field, { label: "Model", support: sup("model") }, /* @__PURE__ */ React49.createElement(
    TextField,
    {
      label: "Model",
      value: filters.model,
      onCommit: (v) => set("model", v),
      placeholder: backend ? "exact model name" : "part of the name",
      disabled: sup("model") === "none"
    }
  )), /* @__PURE__ */ React49.createElement(Field, { label: "Session", support: sup("session") }, /* @__PURE__ */ React49.createElement(
    TextField,
    {
      label: "Session",
      value: filters.session,
      onCommit: (v) => set("session", v),
      placeholder: "20260920_0814\u2026",
      disabled: sup("session") === "none"
    }
  )), /* @__PURE__ */ React49.createElement(Field, { label: "Minimum duration (ms)", support: sup("minDurationMs") }, /* @__PURE__ */ React49.createElement(
    TextField,
    {
      label: "Minimum duration (ms)",
      type: "number",
      value: filters.minDurationMs,
      onCommit: (v) => set("minDurationMs", v),
      placeholder: "0",
      disabled: sup("minDurationMs") === "none"
    }
  )), backend ? /* @__PURE__ */ React49.createElement(React49.Fragment, null, /* @__PURE__ */ React49.createElement(Field, { label: rawQueryLabel(info.status), support: sup("q") }, /* @__PURE__ */ React49.createElement(
    TextField,
    {
      label: rawQueryLabel(info.status),
      value: filters.q,
      onCommit: (v) => set("q", v),
      placeholder: info.status?.raw_placeholder || "",
      disabled: sup("q") === "none"
    }
  )), /* @__PURE__ */ React49.createElement(Field, { label: "Service", support: sup("service") }, /* @__PURE__ */ React49.createElement(TextField, { label: "Service", value: filters.service, onCommit: (v) => set("service", v), placeholder: service, disabled: sup("service") === "none" })), /* @__PURE__ */ React49.createElement("label", { className: "ho-inline-toggle ho-tf-wide" }, /* @__PURE__ */ React49.createElement(Switch6, { size: "xs", checked: filters.rootsOnly, onCheckedChange: (on) => set("rootsOnly", on), "aria-label": "Roots only" }), "Whole turns only (roots)", sup("rootsOnly") === "client" ? /* @__PURE__ */ React49.createElement("span", { className: "ho-tf-note" }, "after fetch") : null)) : null, /* @__PURE__ */ React49.createElement("div", { className: "ho-tf-field ho-tf-wide" }, /* @__PURE__ */ React49.createElement("span", { className: "ho-tf-label" }, "Open a trace by id"), /* @__PURE__ */ React49.createElement("span", { className: "ho-tf-open" }, /* @__PURE__ */ React49.createElement(
    Input5,
    {
      size: "xs",
      value: traceId,
      placeholder: "trace id",
      "aria-label": "Trace id",
      className: "ho-mono",
      onChange: (e) => setTraceId(e.target.value),
      onKeyDown: (e) => {
        if (e.key === "Enter") open();
      }
    }
  ), /* @__PURE__ */ React49.createElement(Button11, { variant: "secondary", size: "xs", onClick: open, disabled: !traceId.trim() }, "Open"))));
}
function FilterBar({ filters, onChange, info }) {
  const support = info.filters;
  const sup = (k) => fieldSupport(support, k);
  const set = (k, v) => onChange({ ...filters, [k]: v });
  const active = activeTraceFilters(filters, !info.isLocal);
  const inPopover = active.filter((a) => POPOVER_FIELDS.includes(a.key)).length;
  const text = useDraft(filters.text, (v) => set("text", v));
  const textOff = sup("text") === "none";
  return /* @__PURE__ */ React49.createElement(React49.Fragment, null, /* @__PURE__ */ React49.createElement(Toolbar, { className: "ho-tf-toolbar" }, /* @__PURE__ */ React49.createElement("span", { className: "ho-tf-search" }, /* @__PURE__ */ React49.createElement(
    SearchField5,
    {
      value: text.draft,
      onChange: text.setDraft,
      onKeyDown: (e) => {
        if (e.key === "Enter") text.flush();
      },
      onClear: () => set("text", ""),
      placeholder: textOff ? "Text search: this source ignores it" : info.isLocal ? "Search attributes" : "Search the prompt",
      "aria-label": "Search text"
    }
  )), /* @__PURE__ */ React49.createElement(SupportTip, { support: sup("status") }, /* @__PURE__ */ React49.createElement("span", null, /* @__PURE__ */ React49.createElement(
    SegmentedControl10,
    {
      options: STATUS_OPTIONS,
      value: filters.status || ANY2,
      onChange: (id) => set("status", id === ANY2 ? "" : id),
      disabled: sup("status") === "none",
      sizing: "content"
    }
  ))), /* @__PURE__ */ React49.createElement(SupportTip, { support: sup("kind") }, /* @__PURE__ */ React49.createElement("span", null, /* @__PURE__ */ React49.createElement(Select2, { value: filters.kind || ANY2, onValueChange: (v) => set("kind", v === ANY2 ? "" : v), disabled: sup("kind") === "none" }, /* @__PURE__ */ React49.createElement(SelectTrigger2, { size: "xs", "aria-label": "Span kind", className: "ho-tf-kind" }, /* @__PURE__ */ React49.createElement(SelectValue2, { placeholder: "Kind" })), /* @__PURE__ */ React49.createElement(SelectContent2, null, /* @__PURE__ */ React49.createElement(SelectItem2, { value: ANY2 }, "Any kind"), KINDS.map((k) => /* @__PURE__ */ React49.createElement(SelectItem2, { key: k, value: k }, k.replace("_", " "))))))), /* @__PURE__ */ React49.createElement(Popover4, null, /* @__PURE__ */ React49.createElement(PopoverTrigger4, { asChild: true }, /* @__PURE__ */ React49.createElement(Button11, { variant: "ghost", size: "xs", "aria-label": inPopover ? `More filters, ${inPopover} set` : "More filters" }, /* @__PURE__ */ React49.createElement(Codicon8, { name: "filter" }), "Filters", inPopover ? /* @__PURE__ */ React49.createElement(Badge8, { variant: "default", size: "xs" }, inPopover) : null)), /* @__PURE__ */ React49.createElement(PopoverContent4, { align: "start", className: "ho-tf-popover" }, /* @__PURE__ */ React49.createElement(MoreFilters, { filters, set, info })))), active.length ? /* @__PURE__ */ React49.createElement("div", { className: "ho-tf-chips", "aria-label": "Active filters" }, active.map((a) => /* @__PURE__ */ React49.createElement("span", { key: a.key, className: cn22("ho-tf-chip", ignored(sup(a.key)) && "ho-tf-chip-off") }, /* @__PURE__ */ React49.createElement("span", { className: a.key === "session" || a.key === "traceId" || a.key === "q" ? "ho-mono" : void 0 }, a.label), sup(a.key) === "none" ? /* @__PURE__ */ React49.createElement("span", { className: "ho-tf-note" }, "ignored") : sup(a.key) === "client" ? /* @__PURE__ */ React49.createElement("span", { className: "ho-tf-note" }, "after fetch") : null, /* @__PURE__ */ React49.createElement("button", { type: "button", className: "ho-tf-chip-x", "aria-label": `Remove ${a.label}`, onClick: () => onChange(clearTraceFilter(filters, a.key)) }, /* @__PURE__ */ React49.createElement(Codicon8, { name: "close" })))), /* @__PURE__ */ React49.createElement(Button11, { variant: "text", size: "xs", onClick: () => onChange(clearedFilters(filters)) }, "Clear filters")) : null);
}

// src/desktop/views/traces.tsx
function Empty({ search, isLocal, hiddenPings, narrowed }) {
  const back = /* @__PURE__ */ React50.createElement(Button12, { variant: "outline", size: "xs", onClick: search.newer }, "Back to the newer page");
  if (search.before) return /* @__PURE__ */ React50.createElement(Blank, { title: "No older traces", action: back });
  if (hiddenPings) {
    return /* @__PURE__ */ React50.createElement(Blank, { title: "Only MCP connection traffic matched" }, `${hiddenPings} MCP ping${hiddenPings === 1 ? "" : "s"} and handshake${hiddenPings === 1 ? "" : "s"} hidden: show them with the MCP traffic switch below.`);
  }
  if (isLocal && !narrowed) {
    return /* @__PURE__ */ React50.createElement(Blank, { title: "No traces yet" }, "Run a Hermes turn. Each turn appears here as a trace you can open into its spans. No backend needed.");
  }
  return /* @__PURE__ */ React50.createElement(
    Blank,
    {
      title: "Nothing matched",
      action: /* @__PURE__ */ React50.createElement(Button12, { variant: "outline", size: "xs", onClick: () => $traceFilters.set(clearedFilters($traceFilters.get())) }, "Clear filters")
    },
    "Widen the lookback or clear a filter."
  );
}
function TracesView() {
  const info = useSourceInfo();
  const live = useLiveStatus();
  const filters = useValue19($traceFilters);
  const open = useValue19($openTrace);
  const mcpPrefs = useValue19($prefs);
  const notice = sourceNotice(info, live.data);
  const search = useTraceSearch({ filters, source: info.source, isLocal: info.isLocal, enabled: !notice });
  const rows = search.page?.rows || [];
  const shown = rows.filter((t) => !hidesMcp(mcpPrefs, t.rootName, t.error));
  const hiddenPings = rows.length - shown.length;
  let body;
  if (notice) body = notice;
  else if (search.loading) body = /* @__PURE__ */ React50.createElement(Busy, null);
  else if (!shown.length)
    body = search.error ? null : /* @__PURE__ */ React50.createElement(Empty, { search, isLocal: info.isLocal, hiddenPings, narrowed: activeTraceFilters(filters, !info.isLocal).length > 0 });
  else {
    body = /* @__PURE__ */ React50.createElement("div", { className: "ho-rows" }, shown.map((row) => /* @__PURE__ */ React50.createElement(TurnRow, { key: row.traceId, row, compact: !!open, selected: open?.traceId === row.traceId, onOpen: (r) => openTrace(r.traceId, r, info.source) })));
  }
  const list2 = /* @__PURE__ */ React50.createElement(React50.Fragment, null, /* @__PURE__ */ React50.createElement(FilterBar, { filters, onChange: (f) => $traceFilters.set(f), info }), info.error && !notice ? /* @__PURE__ */ React50.createElement(Fault, { error: info.error }) : null, search.error && !notice ? /* @__PURE__ */ React50.createElement(Fault, { error: search.error, onRetry: () => void search.refetch() }) : null, body, notice || search.loading ? null : /* @__PURE__ */ React50.createElement(
    SearchFooter,
    {
      search,
      shown,
      hiddenPings,
      filters,
      isLocal: info.isLocal,
      backendName: info.backend?.name || null
    }
  ));
  return /* @__PURE__ */ React50.createElement(
    Split,
    {
      open: !!open,
      list: list2,
      detail: open ? /* @__PURE__ */ React50.createElement(TraceInspector, { traceId: open.traceId, row: open.row, source: open.source, onClose: closeTrace }) : null
    }
  );
}

// src/desktop/page.tsx
var RANGED = ["live", "traces", "sessions", "metrics", "logs"];
var VIEW = {
  live: () => /* @__PURE__ */ React51.createElement(LiveView, null),
  theater: () => /* @__PURE__ */ React51.createElement(Theater, null),
  traces: () => /* @__PURE__ */ React51.createElement(TracesView, null),
  sessions: () => /* @__PURE__ */ React51.createElement(SessionsView, null),
  metrics: () => /* @__PURE__ */ React51.createElement(MetricsView, null),
  logs: () => /* @__PURE__ */ React51.createElement(LogsView, null),
  setup: () => /* @__PURE__ */ React51.createElement(SetupView, null),
  about: () => /* @__PURE__ */ React51.createElement(AboutView, null)
};
var NEEDS = { traces: "traces", sessions: "traces", metrics: "metrics", logs: "logs" };
function StoreNote() {
  const status2 = useLiveStatus();
  const paused = useValue20($paused);
  const held2 = useValue20($heldAgent);
  if (status2.isError) {
    return /* @__PURE__ */ React51.createElement("span", { className: "ho-header-note" }, /* @__PURE__ */ React51.createElement(StateDot, { state: "error" }), " ", held2 ? "hermes-otel does not answer on this agent" : "plugin API unreachable");
  }
  if (!status2.data) return null;
  if (status2.data.live === false) {
    return /* @__PURE__ */ React51.createElement("span", { className: "ho-header-note" }, /* @__PURE__ */ React51.createElement(StateDot, { state: "idle" }), " local store off");
  }
  return /* @__PURE__ */ React51.createElement(
    "span",
    {
      className: "ho-header-note",
      title: "Spans in this agent's local store right now. The store is the plugin's own copy on disk; the oldest spans leave it at its row limit and its age limit."
    },
    /* @__PURE__ */ React51.createElement(StateDot, { state: paused ? "idle" : "running" }),
    " ",
    fmtInt(status2.data.spans),
    " spans stored",
    paused ? ", paused" : ""
  );
}
function Page() {
  React51.useEffect(pageShown, []);
  React51.useEffect(() => {
    $pageOpen.set(true);
    return () => $pageOpen.set(false);
  }, []);
  const stored = useValue20($view);
  const paused = useValue20($paused);
  const [started] = React51.useState(() => {
    const start = $prefs.get().startView;
    if (start !== "last" && start !== $view.get()) $view.set(start);
    return true;
  });
  const view = started && stored in VIEW ? stored : "live";
  const need = NEEDS[view];
  const fullScreen = useValue20($fullScreen);
  const openTrace2 = useValue20($openTrace);
  const full = fullScreen && !!openTrace2 || view === "theater";
  const scope = useScope().join("\0");
  const lastScope = React51.useRef(scope);
  React51.useEffect(() => {
    if (lastScope.current === scope) return;
    lastScope.current = scope;
    $openTrace.set(null);
    $watch.set({ traceId: null, pinned: false, replay: false });
  }, [scope]);
  return /* @__PURE__ */ React51.createElement("div", { className: "ho-root", "data-view": view, "data-full": full ? "" : void 0 }, /* @__PURE__ */ React51.createElement("header", { className: "ho-header" }, /* @__PURE__ */ React51.createElement("h1", { className: "ho-title" }, "OpenTelemetry"), /* @__PURE__ */ React51.createElement(AgentPicker, null), /* @__PURE__ */ React51.createElement(StoreNote, null), /* @__PURE__ */ React51.createElement("div", { className: "ho-header-actions" }, need ? /* @__PURE__ */ React51.createElement(SourcePicker, { need }) : null, /* @__PURE__ */ React51.createElement(
    IconButton,
    {
      codicon: paused ? "debug-start" : "debug-pause",
      label: paused ? "Resume live updates" : "Pause live updates",
      active: paused,
      onClick: () => $paused.set(!paused)
    }
  ), /* @__PURE__ */ React51.createElement(IconButton, { codicon: "refresh", label: "Refresh", onClick: refreshAll }), /* @__PURE__ */ React51.createElement(IconButton, { codicon: "settings", label: "Plugin settings", onClick: () => host5.navigate(pluginSettingsHref2(PLUGIN_ID)) }))), /* @__PURE__ */ React51.createElement("nav", { className: "ho-tabs", role: "tablist", "aria-label": "OpenTelemetry views" }, VIEWS.map((v) => /* @__PURE__ */ React51.createElement("button", { key: v.id, type: "button", role: "tab", "aria-selected": view === v.id, className: cn23("ho-tab"), onClick: () => showView(v.id) }, /* @__PURE__ */ React51.createElement(Codicon9, { name: v.codicon }), v.label)), /* @__PURE__ */ React51.createElement("span", { className: "ho-spacer" }), RANGED.includes(view) ? /* @__PURE__ */ React51.createElement(RangePicker, null) : null), /* @__PURE__ */ React51.createElement("div", { key: scope, className: "ho-body", role: "tabpanel", "aria-label": VIEWS.find((v) => v.id === view)?.label }, VIEW[view]()));
}

// src/desktop/styles/base.css
var base_default = `/*
 * base.css: tokens, the page frame and the shared building blocks (ui.tsx).
 *
 * Rules of the house (the app's DESIGN.md):
 *   - colours, fonts and radii come from the app's theme tokens, never literals
 *   - flat: one hairline between regions, no boxes inside boxes
 *   - 12px body, 11px meta; monospace only for raw data (ids, attributes)
 *   - status colour lives in a dot or one label, never in a row's fill
 */

:root {
  /* text and lines */
  --ho-text: var(--ui-text-primary);
  --ho-text-2: var(--ui-text-secondary);
  --ho-text-3: var(--ui-text-tertiary);
  --ho-text-4: var(--ui-text-quaternary);
  --ho-line: var(--ui-stroke-tertiary);
  --ho-line-strong: var(--ui-stroke-secondary);
  --ho-hover: var(--ui-row-hover-background, var(--chrome-action-hover));
  --ho-selected: var(--ui-row-active-background, var(--ui-control-active-background));
  --ho-fill: var(--ui-bg-quaternary);
  --ho-accent: var(--dt-primary, var(--ui-accent));
  --ho-mono: var(--dt-font-mono, ui-monospace, monospace);
  --ho-radius: 3px;

  /* status: the same fallback chains the app's own status colours use */
  --ho-ok: var(--portal-status-online, var(--ui-success, var(--ui-green)));
  --ho-warn: var(--portal-status-attention, var(--ui-status-warning, var(--ui-yellow)));
  --ho-bad: var(--portal-text-danger, var(--dt-destructive, var(--ui-red)));

  /* span kinds (core/lib.ts KIND_COLOR reads these names) and chart series */
  --otel-kind-agent: var(--ui-green);
  --otel-kind-llm: var(--ui-blue);
  --otel-kind-api: var(--ui-cyan);
  --otel-kind-tool: var(--ui-yellow);
  --otel-kind-skill: color-mix(in oklab, var(--ui-green) 55%, var(--ui-cyan));
  --otel-kind-approval: var(--ui-orange);
  --otel-kind-subagent: var(--ui-purple);
  --otel-kind-cron: color-mix(in oklab, var(--ui-purple) 55%, var(--ui-blue));
  --otel-kind-other: var(--ui-text-quaternary);
  /* Magenta, pulled towards the text: darker than the other model calls on a light page, lighter on a dark one. */
  --otel-image: color-mix(in oklab, color-mix(in oklab, var(--ui-blue) 27%, var(--ui-red)) 76%, var(--ho-text));
  --ho-series-1: var(--ui-blue);
  --ho-series-2: var(--ui-orange);
  --ho-series-3: var(--ui-green);
  --ho-series-4: var(--ui-purple);
  --ho-series-5: var(--ui-yellow);
  --ho-series-6: var(--ui-cyan);
  --ho-series-7: var(--ui-red);
  --ho-series-8: var(--ui-text-tertiary);
}

:root[data-shell="portal"] {
  --ho-radius: var(--portal-radius-control, 3px);
}

/* \u2500\u2500 page frame \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-root {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  color: var(--ho-text);
  font-size: 12px;
  line-height: 1.45;
}

.ho-root *,
.ho-pane *,
.ho-settings * {
  box-sizing: border-box;
}

.ho-header {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  padding: 10px 16px 0;
}

.ho-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.005em;
}

.ho-header-note {
  color: var(--ho-text-3);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ho-header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

/* The agent label: whose telemetry the page shows. A plain label while the page
   follows the chat in focus with the menu off; outlined as a menu; filled with
   the accent's tint while the page is held on one agent. */
.ho-agent-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  height: 22px;
  padding: 0 7px 0 3px;
  border: 1px solid var(--ho-line);
  border-radius: 999px;
  background: transparent;
  color: var(--ho-text);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.ho-agent-chip-static {
  padding-right: 9px;
  cursor: default;
}

.ho-agent-chip:not(.ho-agent-chip-static):hover {
  background: var(--ho-hover);
}

.ho-agent-chip-held {
  border-color: var(--ho-accent);
  background: color-mix(in srgb, var(--ho-accent) 14%, transparent);
}

.ho-agent-chip-name {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-agent-chip-mode {
  color: var(--ho-text-3);
  font-size: 11px;
  white-space: nowrap;
}

.ho-agent-chip-held .ho-agent-chip-mode {
  color: var(--ho-accent);
}

.ho-agent-orb {
  flex-shrink: 0;
}

.ho-agent-dot {
  flex: 0 0 8px;
  height: 8px;
  margin: 0 4px;
  border-radius: 50%;
  background: var(--ho-text-3);
}

/* The menu takes the app's own menu surface (the popover's "menu" variant);
   only its size and rows are the plugin's. */
.ho-agent-menu {
  width: 320px;
  max-height: 60vh;
  overflow-y: auto;
  font-size: 12px;
}

.ho-agent-group {
  margin-top: 3px;
  padding-top: 3px;
  border-top: 1px solid var(--ho-line);
}

.ho-agent-group-head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 3px 8px 2px;
  border: 0;
  background: none;
  color: var(--ho-text-3);
  font: inherit;
  font-size: 11px;
  text-align: left;
}

.ho-agent-group-name {
  color: var(--ho-text-2);
  font-weight: 600;
}

.ho-agent-hidden-toggle {
  border-radius: var(--ho-radius);
  cursor: pointer;
}

.ho-agent-hidden-toggle:hover {
  background: var(--ho-hover);
}

.ho-agent-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--ho-radius);
  background: none;
  color: var(--ho-text);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.ho-agent-row:hover:not(:disabled) {
  background: var(--ho-hover);
}

.ho-agent-row[aria-selected="true"] {
  background: var(--ho-active);
}

.ho-agent-row:disabled {
  color: var(--ho-text-3);
  cursor: default;
}

/* As wide as an avatar, so the first row lines up with the agents. */
.ho-agent-follow-icon {
  flex: 0 0 18px;
  text-align: center;
}

.ho-agent-name {
  flex-shrink: 0;
  font-weight: 500;
}

.ho-agent-sub {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--ho-text-3);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-agent-empty {
  margin: 0;
  padding: 8px;
  font-size: 11px;
}

/* An agent's turns over the page's range, at the right of its menu row. */
.ho-agent-menu-note {
  padding: 2px 8px 0;
  color: var(--ho-text-3);
  font-size: 10px;
  text-align: right;
}

.ho-agent-count {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 4px;
  min-width: 12px;
  color: var(--ho-text-3);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.ho-agent-count-failed {
  color: var(--ho-bad);
}

/* The one time range of the page, at the right end of the view tabs: the
   button, with a narrower and a wider step either side of it. */
.ho-range {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  align-self: center;
  gap: 2px;
  padding-bottom: 4px;
}

.ho-range-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--ho-line);
  border-radius: var(--ho-radius);
  background: transparent;
  color: var(--ho-text);
  font: inherit;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}

.ho-range-button:hover,
.ho-range-step:hover:not(:disabled) {
  background: var(--ho-hover);
}

.ho-range-step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: var(--ho-radius);
  background: none;
  color: var(--ho-text-2);
  cursor: pointer;
}

.ho-range-step:disabled {
  color: var(--ho-text-3);
  opacity: 0.5;
  cursor: default;
}

.ho-range-menu {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 352px;
  padding: 8px;
  font-size: 12px;
}

.ho-range-group,
.ho-range-custom {
  display: flex;
  align-items: center;
  gap: 4px;
}

.ho-range-group-name {
  flex: 0 0 54px;
  color: var(--ho-text-3);
  font-size: 11px;
}

.ho-range-chip {
  min-width: 36px;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--ho-line);
  border-radius: var(--ho-radius);
  background: none;
  color: var(--ho-text);
  font: inherit;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}

.ho-range-chip:hover {
  background: var(--ho-hover);
}

.ho-range-chip-on {
  border-color: var(--ho-accent);
  background: color-mix(in srgb, var(--ho-accent) 14%, transparent);
}

.ho-range-custom {
  padding-top: 6px;
  border-top: 1px solid var(--ho-line);
}

/* The app's input grows to fill a row and shrinks to nothing in one: hold its width. */
.ho-range-amount {
  flex: 0 0 56px;
  width: 56px;
  min-width: 56px;
}

.ho-range-foot {
  color: var(--ho-text-3);
  font-size: 11px;
}

/* The label with the button that lets go of a held agent beside it. */
.ho-agent {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.ho-agent-release {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--ho-text-3);
  cursor: pointer;
}

.ho-agent-release:hover {
  background: var(--ho-hover);
  color: var(--ho-text);
}

/* The view tabs: plain text, the current one underlined in the accent. */
.ho-tabs {
  display: flex;
  flex-shrink: 0;
  gap: 2px;
  padding: 6px 12px 0;
  border-bottom: 1px solid var(--ho-line);
  overflow-x: auto;
  scrollbar-width: none;
}

.ho-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: -1px;
  padding: 6px 8px 7px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--ho-text-3);
  font: inherit;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

.ho-tab:hover {
  color: var(--ho-text);
}

.ho-tab[aria-selected="true"] {
  border-bottom-color: var(--ho-accent);
  color: var(--ho-text);
}

.ho-tab:focus-visible,
.ho-row:focus-visible,
.ho-link:focus-visible {
  outline: 2px solid var(--dt-ring, var(--ho-accent));
  outline-offset: -2px;
}

.ho-tab .codicon {
  font-size: 13px;
}

.ho-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

/* A view that scrolls as a whole (Live's overview, Metrics, Setup). */
.ho-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 12px 16px 20px;
}

/* \u2500\u2500 layout pieces \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-toolbar {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 8px 16px;
}

.ho-spacer {
  flex: 1;
}

.ho-section {
  margin-bottom: 20px;
}

.ho-section-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 8px;
}

.ho-section-title {
  margin: 0;
  color: var(--ho-text-2);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.ho-section-hint {
  color: var(--ho-text-3);
  font-size: 11px;
}

.ho-section-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

/* A trace open full screen: the page covers the whole window, over the app's
   rail and side pane, below a strip left clear for the window's own controls
   (which also drags the window). */
.ho-root[data-full] {
  position: fixed;
  inset: 0;
  z-index: 40;
  height: auto;
  /* The app's status bar sits fixed at the foot of the window, above the page. */
  padding: 34px 0 34px;
  background: var(--background, var(--ui-bg-chrome));
  -webkit-app-region: drag;
}

.ho-root[data-full] > .ho-body {
  border-top: 1px solid var(--ho-line);
  -webkit-app-region: no-drag;
}

/* The page's header and tabs step aside. */
.ho-root[data-full] > .ho-header,
.ho-root[data-full] > .ho-tabs {
  display: none;
}

.ho-split {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}

.ho-split-list {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.ho-split-open:not(.ho-split-narrow) > .ho-split-list {
  flex: 0 0 clamp(220px, var(--ho-list-w, 34%), calc(100% - 380px));
}

/* The line between two regions; drag it to resize the one before it. */
.ho-resizer {
  position: relative;
  z-index: 1;
  flex: 0 0 1px;
  background: var(--ho-line);
  touch-action: none;
}

.ho-resizer::after {
  position: absolute;
  content: "";
}

.ho-resizer-x {
  cursor: col-resize;
}

.ho-resizer-x::after {
  inset: 0 -4px;
}

.ho-resizer-y {
  cursor: row-resize;
}

.ho-resizer-y::after {
  inset: -4px 0;
}

.ho-resizer:hover,
.ho-resizer:focus-visible,
.ho-resizer-on {
  outline: none;
  background: var(--ho-accent);
  box-shadow: 0 0 0 1px var(--ho-accent);
}

.ho-split-detail {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.ho-center {
  display: grid;
  flex: 1;
  min-height: 160px;
  place-items: center;
  padding: 24px;
  text-align: center;
}

/* \u2500\u2500 states \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-fault {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 8px 16px;
  padding: 8px 10px;
  border: 1px solid color-mix(in oklab, var(--ho-bad) 35%, transparent);
  border-radius: var(--ho-radius);
}

.ho-fault-compact {
  margin: 0;
}

.ho-fault-icon {
  margin-top: 1px;
  color: var(--ho-bad);
}

.ho-fault-body {
  flex: 1;
  min-width: 0;
}

.ho-fault-status {
  margin-left: 6px;
  color: var(--ho-text-3);
  font-family: var(--ho-mono);
  font-size: 11px;
}

.ho-fault-detail {
  margin-top: 2px;
  color: var(--ho-text-2);
  font-family: var(--ho-mono);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.ho-fault-hint {
  margin-top: 2px;
  color: var(--ho-text-3);
}

/* \u2500\u2500 small pieces \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
  gap: 4px 20px;
}

.ho-stat-label {
  color: var(--ho-text-3);
  font-size: 11px;
}

.ho-stat-value {
  font-size: 20px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
  line-height: 1.25;
}

.ho-stat-sub {
  color: var(--ho-text-3);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.ho-tone-bad {
  color: var(--ho-bad);
}

.ho-tone-warn {
  color: var(--ho-warn);
}

.ho-kind-dot {
  display: inline-block;
  flex-shrink: 0;
  width: 7px;
  height: 7px;
  border-radius: 2px;
}

.ho-kind-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ho-text-2);
  font-size: 11px;
  white-space: nowrap;
}

.ho-state-dot {
  display: inline-block;
  flex-shrink: 0;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ho-text-4);
}

.ho-state-ok {
  background: var(--ho-ok);
}

.ho-state-error {
  background: var(--ho-bad);
}

.ho-state-running {
  background: var(--ho-accent);
  animation: ho-pulse 1.4s ease-in-out infinite;
}

@keyframes ho-pulse {
  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ho-state-running {
    animation: none;
  }
}

.ho-mono {
  font-family: var(--ho-mono);
  font-size: 11px;
}

.ho-id {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--ho-text-2);
}

.ho-id-copy {
  opacity: 0;
}

.ho-id:hover .ho-id-copy,
.ho-id-copy:focus-visible {
  opacity: 1;
}

.ho-active {
  background: var(--ui-control-active-background);
  color: var(--ho-text);
}

.ho-muted {
  color: var(--ho-text-3);
}

.ho-num {
  font-variant-numeric: tabular-nums;
}

.ho-link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--ho-accent);
  font: inherit;
  cursor: pointer;
}

.ho-link:hover {
  text-decoration: underline;
}

.ho-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 36px;
}

.ho-bar {
  flex: 1;
  min-width: 2px;
  border-radius: 1px;
  background: var(--ho-line-strong);
}

.ho-bar-on {
  background: var(--ho-accent);
}

.ho-facts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px 16px;
  margin: 0;
}

.ho-fact {
  min-width: 0;
}

.ho-fact-wide {
  grid-column: 1 / -1;
}

.ho-fact dt {
  color: var(--ho-text-3);
  font-size: 11px;
}

.ho-fact dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}

/* \u2500\u2500 rows (trace, session and log lists share the frame) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-rows {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.ho-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
  padding: 6px 16px;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.ho-row:hover {
  background: var(--ho-hover);
}

.ho-row[aria-current="true"],
.ho-row[aria-selected="true"] {
  background: var(--ho-selected);
}

.ho-footer {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  padding: 6px 16px;
  border-top: 1px solid var(--ho-line);
  color: var(--ho-text-3);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

/* The button the agent puts in a chat message (\`::otel{...}\`). It is drawn in
   the chat, outside the plugin's own surfaces. */
.ho-chat-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  margin: 10px 0 2px;
  padding: 3px 9px;
  border: 1px solid var(--ho-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--ho-accent) 10%, transparent);
  color: var(--ho-text);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.ho-chat-link:hover {
  border-color: var(--ho-accent);
  background: color-mix(in srgb, var(--ho-accent) 20%, transparent);
}

.ho-chat-link-label {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-chat-link-what {
  overflow: hidden;
  color: var(--ho-text-3);
  text-overflow: ellipsis;
  white-space: nowrap;
}
`;

// src/desktop/styles/inspector.css
var inspector_default = `/* inspector.css: the trace inspector (inspector/): header, waterfall, the selected span and the value renderers. */

/* \u2500\u2500 frame \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-insp {
  --ho-wf-tree-w: clamp(160px, 40%, 340px);
  --ho-wf-row-h: 22px;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  container-type: inline-size;
}

.ho-insp-head {
  flex-shrink: 0;
  max-height: 30%;
  overflow: auto;
  padding: 10px 16px;
  border-bottom: 1px solid var(--ho-line);
}

.ho-insp-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 11px;
}

.ho-insp-title-row > .ho-num,
.ho-insp-span-head > .ho-num {
  flex-shrink: 0;
  white-space: nowrap;
}

.ho-insp-bare {
  padding: 8px 16px;
}

.ho-insp-title {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-insp-notice {
  margin: 8px 0 0;
  padding-left: 8px;
  border-left: 2px solid var(--ho-warn);
  color: var(--ho-text-2);
  font-size: 11px;
}

/* The turn's figures fold to one line, so the selected span keeps the room. */
.ho-insp-more {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  margin-top: 6px;
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--ho-text-2);
  font: inherit;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}

.ho-insp-more:hover {
  color: var(--ho-text);
}

.ho-insp-more-label {
  flex-shrink: 0;
}

.ho-insp-brief {
  min-width: 0;
  overflow: hidden;
  color: var(--ho-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The turn's facts read as short label/value lines, so the waterfall keeps the room. */
.ho-insp-head .ho-facts {
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 3px 20px;
  margin-top: 8px;
}

.ho-insp-head .ho-fact {
  display: grid;
  grid-template-columns: 58px minmax(0, 1fr);
  gap: 8px;
  align-items: baseline;
}

.ho-insp-head .ho-insp-table {
  margin-top: 10px;
}

.ho-insp-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

/* \u2500\u2500 waterfall \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

/* As tall as its rows, up to a share of the column: a short trace leaves the
   rest to the selected span. Dragging the line under it sets that limit. */
.ho-wf {
  display: flex;
  flex: 0 1 auto;
  flex-direction: column;
  min-height: 72px;
  max-height: 45%;
}

/* A dragged height is the most the waterfall takes: it never holds empty
   room below its rows, and the span under it keeps 220px. */
.ho-wf-sized {
  max-height: min(var(--ho-wf-h), calc(100% - 220px));
}

/* The waterfall put away: the span's ancestors, root first. */
.ho-insp-path {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 6px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--ho-line);
  font-size: 11px;
}

.ho-insp-path-step {
  max-width: 100%;
  padding: 1px 4px;
  overflow: hidden;
  border: 0;
  border-radius: 4px;
  background: none;
  color: var(--ho-text-2);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.ho-insp-path-step:hover {
  background: var(--ho-fill);
  color: var(--ho-text);
}

.ho-insp-path-here {
  color: var(--ho-text);
  font-weight: 600;
}

.ho-wf-bar-tools {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 6px 16px;
}

.ho-wf-axis,
.ho-wf-row {
  display: grid;
  grid-template-columns: var(--ho-wf-tree-w) minmax(0, 1fr);
}

.ho-wf-axis {
  flex-shrink: 0;
  height: 18px;
  padding: 0 16px;
  border-bottom: 1px solid var(--ho-line);
  color: var(--ho-text-3);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.ho-wf-tick {
  position: absolute;
  top: 0;
  line-height: 18px;
  white-space: nowrap;
  transform: translateX(-50%);
}

.ho-wf-tick-first {
  transform: none;
}

.ho-wf-tick-last {
  transform: translateX(-100%);
}

.ho-wf-rows {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding-bottom: 4px;
}

.ho-wf-row.ho-row {
  gap: 0;
  height: var(--ho-wf-row-h);
  padding: 0 16px;
}

.ho-wf-tree {
  display: flex;
  align-items: center;
  min-width: 0;
  height: 100%;
  padding-right: 8px;
  overflow: hidden;
}

.ho-wf-guide {
  flex: 0 0 12px;
  align-self: stretch;
  background: linear-gradient(var(--ho-line), var(--ho-line)) no-repeat 5px 0 / 1px 100%;
}

.ho-wf-twisty {
  display: inline-grid;
  flex: 0 0 14px;
  height: 100%;
  place-items: center;
  color: var(--ho-text-3);
}

.ho-wf-tree .ho-kind-dot {
  margin-right: 6px;
}

.ho-wf-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-wf-said {
  margin-left: 0.9em;
  color: var(--ho-text-3);
}

/* A model call that looks at an image: the one mark a row can carry before its name. */
.ho-wf-image {
  flex-shrink: 0;
  margin-right: 5px;
  color: var(--otel-image);
  font-size: 12px;
}

.ho-wf-note {
  flex-shrink: 0;
  margin-left: 6px;
  font-size: 10px;
  white-space: nowrap;
}

.ho-wf-tree .ho-state-dot {
  margin-left: 6px;
}

.ho-wf-context .ho-wf-name {
  color: var(--ho-text-3);
}

/* Gridlines at the axis ticks (every fifth of the scale). */
.ho-wf-time {
  position: relative;
  height: 100%;
  background-image: linear-gradient(to right, var(--ho-line) 1px, transparent 1px);
  background-size: 20% 100%;
}

/* Where the turn ended, when a background sub-agent ran on after it. */
.ho-wf-mark {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1px dashed var(--ho-warn);
}

.ho-wf-after {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0 16px 6px;
  color: var(--ho-text-2);
  font-size: 11px;
}

.ho-wf-mark-key {
  flex: 0 0 0;
  height: 12px;
  border-left: 1px dashed var(--ho-warn);
}

.ho-wf-axis .ho-wf-time {
  background: none;
}

.ho-wf-bar {
  position: absolute;
  top: 50%;
  min-width: 2px;
  height: 8px;
  margin-top: -4px;
  border-radius: 2px;
  opacity: 0.8;
}

/* A model call that reports reasoning tokens: its bar in three parts. The wait
   for the first chunk is a thin line, thinking is hatched, the answer is solid. */
.ho-wf-bar-phased {
  display: flex;
  align-items: center;
  overflow: hidden;
}

.ho-wf-phase {
  flex: 0 0 auto;
  height: 100%;
  background-color: currentColor;
}

.ho-wf-phase-wait {
  height: 2px;
}

.ho-wf-phase-think {
  background-image: repeating-linear-gradient(135deg, transparent 0 2px, var(--dt-background) 2px 3.5px);
}

.ho-wf-legend {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  white-space: nowrap;
}

.ho-wf-key {
  display: inline-block;
  width: 14px;
  height: 8px;
  margin-left: 6px;
  border-radius: 2px;
  background-color: var(--otel-kind-api);
}

.ho-wf-key.ho-wf-phase-wait {
  height: 2px;
}

.ho-wf-row[aria-selected="true"] .ho-wf-bar {
  opacity: 1;
}

.ho-wf-bar-error {
  outline: 1.5px solid var(--ho-bad);
  outline-offset: 1px;
}

/* Still running: no end to the bar yet. */
.ho-wf-bar-open {
  border-radius: 2px 0 0 2px;
  animation: ho-pulse 1.4s ease-in-out infinite;
}

/* A turn drawn as it runs: bars glide as the time axis stretches, a new row slides in. */
.ho-wf-live .ho-wf-bar,
.ho-wf-live .ho-wf-dur,
.ho-wf-live .ho-wf-tick {
  transition:
    left 250ms linear,
    right 250ms linear,
    width 250ms linear;
}

.ho-wf-live .ho-wf-row {
  animation: ho-wf-enter 320ms ease-out;
}

@keyframes ho-wf-enter {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}

/* The step in flight: no span of its own until it finishes. */
.ho-wf-tail {
  cursor: default;
  animation: none;
}

.ho-wf-tail .ho-wf-name {
  color: var(--ho-text-3);
  font-style: italic;
}

.ho-wf-bar-tail {
  background: repeating-linear-gradient(-45deg, var(--ho-accent) 0 4px, transparent 4px 8px);
  opacity: 0.7;
}

@media (prefers-reduced-motion: reduce) {
  .ho-wf-bar-open {
    animation: none;
  }

  .ho-wf-live .ho-wf-bar,
  .ho-wf-live .ho-wf-dur,
  .ho-wf-live .ho-wf-tick {
    transition: none;
  }

  .ho-wf-live .ho-wf-row {
    animation: none;
  }
}

.ho-wf-dur {
  position: absolute;
  top: 0;
  color: var(--ho-text-3);
  font-size: 10px;
  line-height: var(--ho-wf-row-h);
  white-space: nowrap;
}

.ho-wf-dur-after {
  padding-left: 4px;
}

/* A bar that ends at the right edge has no room after it: the duration reads before the bar. */
.ho-wf-dur-before {
  padding-right: 4px;
}

/* A bar with room on neither side carries the duration as a chip. It sits short
   of the bar's end, so the end still shows past it, and lets the bar's colour
   through, so the bar reads as running on underneath. */
.ho-wf-dur-over {
  top: calc(50% - 6px);
  margin-right: 10px;
  padding: 0 3px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--dt-background) 62%, transparent);
  box-shadow:
    0 0 0 0.5px var(--ho-line-strong),
    0 1px 2px color-mix(in srgb, black 28%, transparent);
  color: var(--ho-text-2);
  font-size: 9.5px;
  line-height: 12px;
}

/* Shorter rows, for a trace with more spans than fit: chosen above the rows or in Settings. */
.ho-wf-dense {
  --ho-wf-row-h: 15px;
}

.ho-wf-dense .ho-wf-row {
  font-size: 10.5px;
}

.ho-wf-dense .ho-wf-bar {
  height: 6px;
  margin-top: -3px;
}

.ho-wf-dense .ho-wf-dur {
  font-size: 9px;
}

.ho-wf-dense .ho-wf-dur-over {
  top: calc(50% - 5px);
  line-height: 10px;
}

.ho-wf-dense .ho-wf-tree .ho-kind-dot,
.ho-wf-dense .ho-wf-tree .ho-state-dot {
  transform: scale(0.8);
}

.ho-insp-session {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-wf-empty {
  margin: 0;
  padding: 12px 16px;
}

.ho-twisty {
  display: inline-block;
  width: 0;
  height: 0;
  border-top: 3.5px solid transparent;
  border-bottom: 3.5px solid transparent;
  border-left: 4.5px solid currentColor;
}

.ho-twisty-open {
  transform: rotate(90deg);
}

/* \u2500\u2500 the selected span \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-insp-span {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.ho-insp-span-head {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 16px 4px;
  font-size: 11px;
}

.ho-insp-span-name {
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-insp-tabs {
  flex-shrink: 0;
  padding: 2px 16px 6px;
}

.ho-insp-span-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 4px 16px 16px;
}

.ho-insp-summary,
.ho-insp-attrs,
.ho-insp-logs,
.ho-insp-raw {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.ho-insp-logs,
.ho-insp-raw {
  gap: 8px;
}

.ho-insp-labels {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  font-size: 11px;
}

.ho-insp-error {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.ho-insp-error > .ho-v-block {
  align-self: stretch;
}

.ho-insp-logs-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  font-size: 11px;
}

/* Attribute and tool rows: key, value. */
.ho-insp-kv {
  display: grid;
  /* The key column is as wide as its longest key, up to half the panel, so a key wraps only when it must. */
  grid-template-columns: fit-content(50%) minmax(0, 1fr);
  gap: 4px 12px;
  margin: 0;
}

/* A value that is a link starts where the other values start. */
.ho-insp-kv dd .ho-link {
  text-align: left;
}

.ho-insp-kv dt {
  color: var(--ho-text-3);
  overflow-wrap: anywhere;
}

.ho-insp-kv dd {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.ho-insp-group .ho-section-title {
  margin-bottom: 4px;
}

.ho-insp-value {
  display: flex;
  align-items: flex-start;
  gap: 4px;
}

.ho-insp-value-body {
  flex: 1;
  min-width: 0;
}

.ho-insp-copy {
  opacity: 0;
}

.ho-insp-value:hover .ho-insp-copy,
.ho-insp-value:focus-within .ho-insp-copy {
  opacity: 1;
}

.ho-insp-alias {
  margin-left: 4px;
  color: var(--ho-text-4);
  font-size: 10px;
  cursor: default;
}

.ho-insp-table {
  border-collapse: collapse;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.ho-insp-table th {
  color: var(--ho-text-3);
  font-weight: 500;
  text-align: left;
}

.ho-insp-table th,
.ho-insp-table td {
  padding: 3px 14px 3px 0;
  border-bottom: 1px solid var(--ho-line);
}

.ho-insp-table .ho-num {
  text-align: right;
}

.ho-insp-total td {
  border-bottom: 0;
  font-weight: 600;
}

/* \u2500\u2500 values \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-v-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.ho-v-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.ho-v-label {
  color: var(--ho-text-2);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.ho-v-note {
  margin: 0;
  padding-left: 8px;
  border-left: 2px solid var(--ho-warn);
  color: var(--ho-text-2);
  font-size: 11px;
}

.ho-v-tools {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

/* Diffs and numbered file content: one element per line. */
.ho-v-lines {
  padding: 4px 0;
  overflow-x: auto;
  white-space: pre;
  overflow-wrap: normal;
}

.ho-v-line {
  display: flex;
  min-height: 1.5em;
  padding: 0 8px;
}

.ho-v-lineno {
  flex: 0 0 4ch;
  margin-right: 10px;
  color: var(--ho-text-4);
  text-align: right;
  user-select: none;
}

.ho-numbered .ho-v-line > span:last-child {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.ho-diff-add {
  background: color-mix(in oklab, var(--ho-ok) 16%, transparent);
}

.ho-diff-del {
  background: color-mix(in oklab, var(--ho-bad) 16%, transparent);
}

.ho-diff-hunk,
.ho-diff-file {
  color: var(--ho-text-3);
}

/* Markdown found inside a value: set off from the fields around it. */
.ho-v-md {
  padding: 6px 10px;
  border-left: 2px solid var(--ho-line-strong);
  font-family: var(--dt-font-sans, inherit);
  font-size: 12px;
}

.ho-v-stack {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.ho-v-pre {
  margin: 0;
  padding: 6px 8px;
  border-radius: var(--ho-radius);
  background: color-mix(in oklab, var(--ho-fill) 60%, transparent);
  color: var(--ho-text);
  font-family: var(--ho-mono);
  font-size: 11px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.ho-v-prose {
  padding: 0;
  background: none;
  font-family: inherit;
  font-size: 12px;
}

.ho-v-more {
  align-self: flex-start;
  margin-top: 2px;
  font-size: 11px;
}

.ho-v-long {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.ho-v-chips {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}

.ho-v-chip {
  padding: 0 6px;
  border-radius: var(--ho-radius);
  background: var(--ho-fill);
  color: var(--ho-text-2);
  font-size: 11px;
  line-height: 18px;
}

.ho-v-yes {
  color: var(--ho-ok);
}

.ho-v-break {
  overflow-wrap: anywhere;
}

.ho-v-call {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-left: 8px;
  border-left: 2px solid var(--otel-kind-tool);
}

.ho-v-call-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

/* A conversation: each message marked by its role's colour on the left. */
.ho-chat {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ho-msg {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding-left: 10px;
  border-left: 2px solid var(--ho-line-strong);
}

.ho-msg[data-role="user"] {
  border-left-color: var(--ho-accent);
}

.ho-msg[data-role="assistant"] {
  border-left-color: var(--otel-kind-llm);
}

.ho-msg[data-role="tool"] {
  border-left-color: var(--otel-kind-tool);
}

.ho-msg-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  font-size: 11px;
}

.ho-msg-role {
  color: var(--ho-text-2);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

/* Markdown. */
.ho-md {
  min-width: 0;
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.ho-md > * + * {
  margin-top: 6px;
}

.ho-md-p,
.ho-md-list,
.ho-md-quote {
  margin: 0;
}

.ho-md-h {
  font-weight: 600;
}

.ho-md-list {
  padding-left: 18px;
}

.ho-md-quote {
  padding-left: 8px;
  border-left: 2px solid var(--ho-line-strong);
  color: var(--ho-text-2);
}

.ho-md-code {
  padding: 0 3px;
  border-radius: var(--ho-radius);
  background: var(--ho-fill);
  font-family: var(--ho-mono);
  font-size: 11px;
}

.ho-md-rule {
  border: 0;
  border-top: 1px solid var(--ho-line);
}

.ho-md-tablewrap {
  overflow-x: auto;
}

/* JSON tree. */
.ho-json {
  min-width: 0;
  font-family: var(--ho-mono);
  font-size: 11px;
}

.ho-json-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-height: 18px;
  line-height: 18px;
}

.ho-json-row > .ho-v-long {
  flex: 1;
}

/* A field whose value is a block: the key on its own line, the block under it. */
.ho-json-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 2px 0 6px;
  min-width: 0;
}

.ho-json-tag {
  padding: 0 5px;
  border-radius: var(--ho-radius);
  background: var(--ho-fill);
  color: var(--ho-text-3);
  font-size: 10px;
}

.ho-json-code {
  max-height: 60vh;
  overflow: auto;
}

.ho-json-key-c {
  color: var(--ho-series-6);
}

.ho-json-punct {
  color: var(--ho-text-3);
}

.ho-json-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.ho-json-toggle .ho-twisty {
  color: var(--ho-text-3);
}

.ho-json-toggle:focus-visible,
.ho-insp-alias:focus-visible {
  outline: 2px solid var(--dt-ring, var(--ho-accent));
  outline-offset: 1px;
}

.ho-json-key {
  flex-shrink: 0;
  color: var(--ho-text-2);
}

.ho-json-key::after {
  content: ":";
  color: var(--ho-text-4);
}

.ho-json-str {
  color: var(--ho-text);
  overflow-wrap: anywhere;
}

.ho-json-num {
  color: var(--ho-series-1);
}

.ho-json-lit {
  color: var(--ho-series-2);
}

.ho-json-null,
.ho-json-meta {
  color: var(--ho-text-3);
}

/* \u2500\u2500 side by side \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

/* A wide inspector (full screen, or the list put away): the waterfall on the
   left and the selected span on the right, each the full height. */
.ho-insp-beside .ho-insp-body {
  flex-direction: row;
}

.ho-insp-beside .ho-wf,
.ho-insp-beside .ho-wf-sized {
  flex: 0 0 clamp(280px, var(--ho-wf-w, 50%), calc(100% - 360px));
  max-height: none;
}

.ho-insp-beside .ho-insp-span {
  min-width: 0;
}

.ho-insp-beside .ho-insp-path {
  flex: 0 0 240px;
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: flex-start;
  border-right: 1px solid var(--ho-line);
  border-bottom: 0;
  overflow: auto;
}

/* \u2500\u2500 narrow \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

@container (max-width: 520px) {
  .ho-insp-body {
    --ho-wf-tree-w: 55%;
  }

  .ho-insp-kv {
    grid-template-columns: minmax(0, 1fr);
    gap: 0 12px;
  }

  .ho-insp-kv dd {
    margin-bottom: 6px;
  }
}

/* A narrow window: the column scrolls as one, nothing keeps its own scroll. */
.ho-insp-narrow {
  overflow: auto;
}

.ho-insp-narrow .ho-insp-head,
.ho-insp-narrow .ho-wf {
  flex: none;
  max-height: none;
}

.ho-insp-narrow .ho-insp-body,
.ho-insp-narrow .ho-insp-span {
  flex: none;
}

.ho-insp-narrow .ho-wf-rows,
.ho-insp-narrow .ho-insp-span-body {
  overflow: visible;
}

/* The model-call legend's seconds per state. */
.ho-wf-legend b {
  color: var(--ho-text-2);
  font-weight: 600;
}

/* The context's size over the turn: a light line behind the bars, running down
   the rows in time, the smallest context at the left and the largest at the right. */
.ho-wf-rows-inner {
  position: relative;
}

.ho-ctx-layer {
  display: grid;
  position: absolute;
  inset: 0 0 auto;
  grid-template-columns: var(--ho-wf-tree-w) minmax(0, 1fr);
  padding: 0 16px;
  pointer-events: none;
}

/* The drawing takes the rows' height, never its own square shape. */
.ho-ctx-plot {
  position: relative;
  min-height: 0;
}

.ho-ctx-layer svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.ho-ctx-line {
  fill: none;
  stroke: var(--ho-text);
  stroke-width: 1.25;
  stroke-linejoin: round;
  opacity: 0.38;
}

.ho-ctx-line-sub {
  stroke-dasharray: 4 3;
  stroke-width: 1;
  opacity: 0.28;
}

/* The bars sit over the line. */
.ho-wf-row {
  position: relative;
}

/* Under the rows, opposite the time axis: the line read off in tokens. */
.ho-ctx-axis {
  border-top: 1px solid var(--ho-line);
  border-bottom: 0;
}

.ho-ctx-label {
  gap: 5px;
  white-space: nowrap;
}

.ho-ctx-key {
  display: inline-block;
  flex: 0 0 14px;
  border-top: 1.5px solid var(--ho-text);
  opacity: 0.45;
}

/* Where the context was rebuilt smaller: the step back to the left, with what it stepped between. */
.ho-ctx-drop {
  fill: none;
  stroke: var(--ho-accent);
  stroke-width: 1.5;
  stroke-dasharray: 3 2;
  opacity: 0.85;
}

/* The words sit over the rows, on the middle of the step, on a plate that breaks the dashed line under them. */
.ho-ctx-layer-top {
  z-index: 1;
}

.ho-ctx-mark {
  display: flex;
  position: absolute;
  align-items: center;
  gap: 4px;
  padding: 0 4px;
  border-radius: 3px;
  background: var(--dt-background);
  color: var(--ho-accent);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
  line-height: 12px;
  white-space: nowrap;
  transform: translate(-50%, -50%);
  pointer-events: auto;
}

.ho-ctx-mark i {
  flex: 0 0 6px;
  width: 6px;
  height: 6px;
  background: var(--ho-accent);
  transform: rotate(45deg);
}

/* Near an edge of the drawing the words keep inside it. */
.ho-ctx-mark-start {
  transform: translate(0, -50%);
}

.ho-ctx-mark-end {
  transform: translate(-100%, -50%);
}

.ho-ctx-mark[data-reason="shrank"] {
  color: var(--ho-text-3);
}

.ho-ctx-mark[data-reason="shrank"] i {
  background: var(--ho-text-3);
}

/* \u2500\u2500 an image in a message \u2500\u2500 */
.ho-v-image {
  margin: 0;
}

.ho-v-image img {
  display: block;
  max-width: 100%;
  max-height: 280px;
  margin-bottom: 4px;
  border-radius: 4px;
}

.ho-v-image figcaption {
  font-size: 11px;
  overflow-wrap: anywhere;
}
`;

// src/desktop/styles/lists.css
var lists_default = '/* lists.css: the turn row (rows.tsx), the Live overview, the trace search and the session list. */\n\n/* \u2500\u2500 turn row \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-turn {\n  align-items: flex-start;\n  padding-top: 8px;\n  padding-bottom: 8px;\n}\n\n.ho-turn > .ho-state-dot {\n  margin-top: 6px;\n}\n\n.ho-turn-main {\n  display: flex;\n  flex: 1;\n  flex-direction: column;\n  gap: 2px;\n  min-width: 0;\n}\n\n.ho-turn-head {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n}\n\n.ho-turn-name {\n  overflow: hidden;\n  font-weight: 500;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-turn-when {\n  display: flex;\n  flex-shrink: 0;\n  gap: 8px;\n  margin-left: auto;\n  padding-left: 8px;\n  font-size: 11px;\n}\n\n.ho-turn-preview {\n  overflow: hidden;\n  color: var(--ho-text-2);\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-turn-out {\n  color: var(--ho-text-3);\n}\n\n.ho-turn-meta {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 0 10px;\n  color: var(--ho-text-3);\n  font-size: 11px;\n  font-variant-numeric: tabular-nums;\n}\n\n.ho-turn-meta:empty {\n  display: none;\n}\n\n/* \u2500\u2500 running now \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-now {\n  display: grid;\n  flex-shrink: 0;\n  border-bottom: 1px solid var(--ho-line);\n}\n.ho-now-row {\n  --ho-now-tone: var(--ho-accent);\n  display: flex;\n  align-items: baseline;\n  gap: 14px;\n  min-width: 0;\n  padding: 10px 16px;\n  border: 0;\n  background: color-mix(in oklab, var(--ho-now-tone) 9%, transparent);\n  color: var(--ho-text);\n  font: inherit;\n  text-align: left;\n  cursor: pointer;\n  transition: background-color 400ms;\n}\n.ho-now-row:hover {\n  background: color-mix(in oklab, var(--ho-now-tone) 18%, transparent);\n}\n.ho-now-row[data-tone="tool"] {\n  --ho-now-tone: var(--otel-kind-tool);\n}\n.ho-now-row[data-tone="wait"] {\n  --ho-now-tone: var(--otel-kind-approval);\n}\n.ho-now-row[data-tone="agent"] {\n  --ho-now-tone: var(--otel-kind-subagent);\n}\n.ho-now-time {\n  min-width: 3.4em;\n  color: color-mix(in oklab, var(--ho-now-tone) 70%, var(--ho-text));\n  font-size: 14px;\n}\n.ho-now-main {\n  display: grid;\n  flex: 1;\n  gap: 1px;\n  min-width: 0;\n}\n.ho-now-doing {\n  overflow: hidden;\n  font-size: 14px;\n  font-weight: 540;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n.ho-now-prompt {\n  overflow: hidden;\n  color: var(--ho-text-3);\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n.ho-now-watch {\n  align-self: center;\n  padding: 3px 11px;\n  border: 1px solid var(--ho-line-strong);\n  border-radius: 999px;\n  font-size: 11px;\n}\n\n/* \u2500\u2500 Live overview \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-live-top {\n  flex-shrink: 0;\n  padding: 12px 16px 10px;\n  border-bottom: 1px solid var(--ho-line);\n}\n\n.ho-live-activity {\n  display: flex;\n  align-items: flex-end;\n  gap: 16px;\n  margin-top: 12px;\n}\n\n.ho-live-activity .ho-bars {\n  flex: 1;\n  max-width: 420px;\n}\n\n.ho-live-kinds {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 2px 12px;\n  margin-left: auto;\n}\n\n.ho-list-caption {\n  display: flex;\n  flex-shrink: 0;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 4px 10px;\n  padding: 8px 16px 4px;\n  color: var(--ho-text-3);\n  font-size: 11px;\n}\n\n.ho-inline-toggle {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  cursor: pointer;\n}\n\n/* \u2500\u2500 trace search (traces/filters.tsx, traces/footer.tsx) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-tf-toolbar {\n  border-bottom: 1px solid var(--ho-line);\n}\n\n.ho-tf-search {\n  flex: 1 1 180px;\n  min-width: 140px;\n}\n\n.ho-tf-kind {\n  width: 112px;\n}\n\n.ho-tf-pop {\n  display: grid;\n  grid-template-columns: 1fr 1fr;\n  gap: 10px 12px;\n  font-size: 12px;\n}\n\n.ho-tf-field {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  min-width: 0;\n}\n\n.ho-tf-wide {\n  grid-column: 1 / -1;\n}\n\n.ho-tf-off {\n  opacity: 0.55;\n}\n\n.ho-tf-label {\n  display: flex;\n  align-items: baseline;\n  gap: 6px;\n  color: var(--ho-text-3);\n  font-size: 11px;\n}\n\n.ho-tf-note {\n  color: var(--ho-warn);\n  font-size: 11px;\n}\n\n.ho-tf-open {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n}\n\n.ho-tf-open > :first-child {\n  flex: 1;\n  min-width: 0;\n}\n\n.ho-tf-chips {\n  display: flex;\n  flex-shrink: 0;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 4px 6px;\n  padding: 6px 16px;\n  border-bottom: 1px solid var(--ho-line);\n}\n\n.ho-tf-chip {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  max-width: 100%;\n  padding: 1px 2px 1px 7px;\n  border-radius: var(--ho-radius);\n  background: var(--ho-fill);\n  color: var(--ho-text-2);\n  font-size: 11px;\n}\n\n.ho-tf-chip > span:first-child {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-tf-chip-off > span:first-child {\n  text-decoration: line-through;\n}\n\n.ho-tf-chip-x {\n  display: inline-grid;\n  width: 16px;\n  height: 16px;\n  padding: 0;\n  border: 0;\n  border-radius: var(--ho-radius);\n  background: none;\n  color: var(--ho-text-3);\n  font-size: 10px;\n  place-items: center;\n  cursor: pointer;\n}\n\n.ho-tf-chip-x:hover {\n  background: var(--chrome-action-hover);\n  color: var(--ho-text);\n}\n\n.ho-tf-chip-x:focus-visible {\n  outline: 1px solid var(--dt-ring, var(--ho-accent));\n}\n\n.ho-pager {\n  flex-wrap: wrap;\n  gap: 4px 12px;\n}\n\n.ho-pager-ignored {\n  color: var(--ho-warn);\n}\n\n.ho-pager-buttons {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n}\n\n/* \u2500\u2500 sessions (views/sessions.tsx, traces/session-*.tsx) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-session-id {\n  overflow: hidden;\n  color: var(--ho-text);\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-session-detail {\n  display: flex;\n  flex: 1;\n  flex-direction: column;\n  min-height: 0;\n  min-width: 0;\n}\n\n.ho-session-head {\n  display: flex;\n  flex-shrink: 0;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 4px 8px;\n  padding: 8px 12px 8px 16px;\n  border-bottom: 1px solid var(--ho-line);\n}\n\n.ho-session-figures {\n  display: flex;\n  flex-shrink: 0;\n  flex-direction: column;\n  gap: 12px;\n  padding: 12px 16px;\n  border-bottom: 1px solid var(--ho-line);\n}\n\n.ho-session-back {\n  flex-shrink: 0;\n  padding: 6px 16px;\n  border-bottom: 1px solid var(--ho-line);\n  font-size: 11px;\n}\n\n.ho-session-back .ho-link {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n}\n';

// src/desktop/styles/logs.css
var logs_default = '/* logs.css: the Logs view (views/logs.tsx) and the shared log line list (logs/). */\n\n/* \u2500\u2500 the view \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-logs {\n  display: flex;\n  flex: 1;\n  flex-direction: column;\n  min-height: 0;\n  min-width: 0;\n}\n\n.ho-log-chips {\n  display: flex;\n  flex-shrink: 0;\n  flex-wrap: wrap;\n  gap: 4px;\n  padding: 0 16px 6px;\n}\n\n.ho-log-chip {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  max-width: 320px;\n  padding: 1px 6px;\n  border: 1px solid var(--ho-line-strong);\n  border-radius: var(--ho-radius);\n  background: none;\n  color: var(--ho-text-2);\n  font: inherit;\n  font-size: 11px;\n  cursor: pointer;\n}\n\n.ho-log-chip:hover {\n  background: var(--ho-hover);\n  color: var(--ho-text);\n}\n\n.ho-log-chip:focus-visible,\n.ho-log-main:focus-visible,\n.ho-log-trace:focus-visible {\n  outline: 2px solid var(--dt-ring, var(--ho-accent));\n  outline-offset: -2px;\n}\n\n.ho-log-chip-text {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-log-summary {\n  display: flex;\n  flex-shrink: 0;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 4px 16px;\n  padding: 2px 16px 6px;\n  border-bottom: 1px solid var(--ho-line);\n  color: var(--ho-text-3);\n  font-size: 11px;\n}\n\n.ho-log-counts {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 2px 12px;\n}\n\n.ho-log-count {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  white-space: nowrap;\n}\n\n.ho-log-count-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 50%;\n  background: currentColor;\n}\n\n.ho-log-strip {\n  display: inline-flex;\n  align-items: flex-end;\n  gap: 1px;\n  width: 128px;\n  height: 14px;\n  border-bottom: 1px solid var(--ho-line);\n}\n\n.ho-log-strip-bar {\n  flex: 1;\n  min-width: 1px;\n  background: var(--ho-line-strong);\n}\n\n.ho-log-strip-bar.ho-lv-error {\n  background: var(--ho-bad);\n}\n\n.ho-log-strip-bar.ho-lv-warn {\n  background: var(--ho-warn);\n}\n\n.ho-log-context {\n  display: inline-flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 6px;\n  margin-left: auto;\n  color: var(--ho-text-2);\n}\n\n.ho-log-scroll {\n  position: relative;\n  flex: 1;\n  min-height: 0;\n  overflow: auto;\n}\n\n.ho-log-jump {\n  display: flex;\n  flex-shrink: 0;\n  justify-content: center;\n  padding: 4px 0;\n  border-top: 1px solid var(--ho-line);\n}\n\n.ho-log-range {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n/* \u2500\u2500 the Filters popover \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-log-form {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  font-size: 12px;\n}\n\n.ho-log-field {\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n  color: var(--ho-text-3);\n  font-size: 11px;\n}\n\n.ho-log-field-inline {\n  flex-direction: row;\n  align-items: center;\n  gap: 8px;\n}\n\n.ho-log-form-actions {\n  display: flex;\n  justify-content: flex-end;\n  gap: 6px;\n  padding-bottom: 8px;\n  border-bottom: 1px solid var(--ho-line);\n}\n\n/* \u2500\u2500 the line list \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-log-lines {\n  font-family: var(--ho-mono);\n  font-size: 11px;\n  line-height: 1.5;\n}\n\n.ho-log-line {\n  display: flex;\n  align-items: flex-start;\n  min-width: 0;\n}\n\n.ho-log-line:hover {\n  background: var(--ho-hover);\n}\n\n.ho-log-open > .ho-log-line {\n  background: var(--ho-selected);\n}\n\n.ho-log-main {\n  display: flex;\n  flex: 1;\n  align-items: baseline;\n  gap: 10px;\n  min-width: 0;\n  padding: 1px 8px 1px 16px;\n  border: 0;\n  background: none;\n  color: var(--ho-text-2);\n  font: inherit;\n  text-align: left;\n  cursor: pointer;\n}\n\n.ho-log-main[aria-current="true"] {\n  box-shadow: inset 2px 0 0 var(--ho-accent);\n  color: var(--ho-text);\n}\n\n.ho-log-lines-compact .ho-log-main {\n  padding-left: 12px;\n}\n\n.ho-log-time {\n  flex: 0 0 auto;\n  min-width: 8ch;\n  color: var(--ho-text-4);\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n\n.ho-log-level {\n  flex: 0 0 5ch;\n  font-weight: 600;\n  color: var(--ho-text-4);\n}\n\n.ho-lv-error {\n  color: var(--ho-bad);\n}\n\n.ho-lv-warn {\n  color: var(--ho-warn);\n}\n\n.ho-lv-info {\n  color: var(--ho-accent);\n}\n\n.ho-lv-debug,\n.ho-lv-other {\n  color: var(--ho-text-4);\n}\n\n.ho-log-source {\n  flex: 0 0 18ch;\n  overflow: hidden;\n  color: var(--ho-text-3);\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-log-event {\n  color: var(--ho-text-2);\n  font-style: italic;\n}\n\n.ho-log-msg {\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n  color: var(--ho-text);\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-log-wrap {\n  overflow: visible;\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n}\n\n.ho-log-trace {\n  flex-shrink: 0;\n  padding: 1px 16px 1px 4px;\n  border: 0;\n  background: none;\n  color: var(--ho-text-4);\n  font: inherit;\n  cursor: pointer;\n}\n\n.ho-log-trace:hover {\n  color: var(--ho-accent);\n  text-decoration: underline;\n}\n\n/* \u2500\u2500 one record, expanded \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-log-detail {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  padding: 8px 16px 12px calc(16px + 8ch + 10px);\n  border-bottom: 1px solid var(--ho-line);\n  font-family: var(--dt-font-sans, inherit);\n  font-size: 12px;\n}\n\n.ho-log-lines-compact .ho-log-detail {\n  padding-left: 12px;\n}\n\n.ho-log-facts {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px 20px;\n  margin: 0;\n}\n\n.ho-log-facts dt {\n  color: var(--ho-text-3);\n  font-size: 11px;\n}\n\n.ho-log-facts dd {\n  margin: 0;\n  overflow-wrap: anywhere;\n}\n\n.ho-log-actions {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 4px;\n}\n\n.ho-log-pre {\n  max-height: 320px;\n  margin: 0;\n  overflow: auto;\n  color: var(--ho-text);\n  font-family: var(--ho-mono);\n  font-size: 11px;\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n}\n\n.ho-log-body,\n.ho-log-stack {\n  padding: 6px 8px;\n  border-left: 2px solid var(--ho-line-strong);\n}\n\n.ho-log-stack {\n  border-left-color: color-mix(in oklab, var(--ho-bad) 60%, transparent);\n}\n\n.ho-log-groups {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));\n  gap: 8px 24px;\n}\n\n.ho-log-group {\n  min-width: 0;\n}\n\n.ho-log-group-title {\n  margin: 0 0 2px;\n  color: var(--ho-text-3);\n  font-size: 11px;\n  font-weight: 600;\n}\n\n.ho-log-kv {\n  margin: 0;\n  font-family: var(--ho-mono);\n  font-size: 11px;\n}\n\n.ho-log-kv-row {\n  display: grid;\n  grid-template-columns: minmax(96px, 40%) 1fr;\n  gap: 8px;\n}\n\n.ho-log-kv dt {\n  overflow: hidden;\n  color: var(--ho-text-3);\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-log-kv dd {\n  margin: 0;\n  min-width: 0;\n  color: var(--ho-text);\n  overflow-wrap: anywhere;\n}\n';

// src/desktop/styles/metrics.css
var metrics_default = "/*\n * metrics.css: the Metrics view (views/metrics.tsx, metrics/*) and the\n * plugin's charts (charts.tsx), which other surfaces may reuse.\n * A calm instrument panel: flat panels in a grid, separated by whitespace and\n * one hairline; series colours from --ho-series-*, axes in --ho-line / --ho-text-3.\n */\n\n/* \u2500\u2500 charts \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-chart {\n  position: relative;\n  width: 100%;\n  min-width: 0;\n  outline: none;\n  touch-action: pan-y;\n}\n\n.ho-chart:focus-visible {\n  border-radius: var(--ho-radius);\n  box-shadow: 0 0 0 2px var(--dt-ring, var(--ho-accent));\n}\n\n.ho-chart svg {\n  display: block;\n  overflow: visible;\n}\n\n.ho-chart-grid {\n  stroke: var(--ho-line);\n  stroke-width: 1;\n  shape-rendering: crispEdges;\n}\n\n.ho-chart-tick {\n  fill: var(--ho-text-3);\n  font-size: 10px;\n  font-variant-numeric: tabular-nums;\n}\n\n.ho-chart-line {\n  fill: none;\n  stroke-width: 1.5;\n  stroke-linejoin: round;\n  stroke-linecap: round;\n}\n\n.ho-chart-cross {\n  stroke: var(--ho-text-3);\n  stroke-width: 1;\n  stroke-dasharray: 2 2;\n}\n\n/* The readout floats beside the crosshair; past the middle it flips to the left. */\n.ho-chart-readout {\n  position: absolute;\n  top: 4px;\n  z-index: 2;\n  min-width: 140px;\n  max-width: 240px;\n  margin-left: 10px;\n  padding: 6px 8px;\n  border: 1px solid var(--ho-line-strong);\n  border-radius: var(--ho-radius);\n  background: var(--ui-bg-elevated, var(--dt-popover));\n  box-shadow: var(--portal-shadow-floating, var(--shadow-nous, none));\n  font-size: 11px;\n  pointer-events: none;\n}\n\n.ho-chart-readout-left {\n  margin-left: 0;\n  transform: translateX(calc(-100% - 10px));\n}\n\n.ho-chart-readout-time {\n  margin-bottom: 2px;\n  color: var(--ho-text-3);\n  font-variant-numeric: tabular-nums;\n}\n\n.ho-chart-readout-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n}\n\n.ho-chart-readout-label {\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n  color: var(--ho-text-2);\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-swatch {\n  flex-shrink: 0;\n  width: 8px;\n  height: 8px;\n  border-radius: 2px;\n}\n\n.ho-legend {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 2px 14px;\n  margin: 6px 0 0;\n  padding: 0;\n  list-style: none;\n  font-size: 11px;\n}\n\n.ho-legend li {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n}\n\n.ho-legend-label {\n  max-width: 220px;\n  overflow: hidden;\n  color: var(--ho-text-2);\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-legend-value {\n  color: var(--ho-text);\n}\n\n.ho-chart-note {\n  padding: 4px 0;\n  color: var(--ho-text-3);\n  font-size: 11px;\n}\n\n.ho-spark {\n  display: block;\n}\n\n.ho-barlist ul {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  margin: 0;\n  padding: 0;\n  list-style: none;\n}\n\n.ho-barlist-row {\n  display: grid;\n  grid-template-columns: minmax(64px, 34%) 1fr auto;\n  align-items: center;\n  gap: 8px;\n  font-size: 11px;\n}\n\n.ho-barlist-label {\n  overflow: hidden;\n  color: var(--ho-text-2);\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ho-barlist-track {\n  height: 6px;\n  border-radius: 1px;\n  background: color-mix(in oklab, var(--ho-line) 60%, transparent);\n  overflow: hidden;\n}\n\n.ho-barlist-bar {\n  display: block;\n  height: 100%;\n  border-radius: 1px;\n}\n\n.ho-barlist-value {\n  min-width: 48px;\n  color: var(--ho-text);\n  text-align: right;\n}\n\n/* \u2500\u2500 the view \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */\n\n.ho-metric-toolbar {\n  border-bottom: 1px solid var(--ho-line);\n}\n\n.ho-metric-headlines {\n  padding-bottom: 16px;\n}\n\n.ho-metric-grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));\n  column-gap: 32px;\n}\n\n.ho-metric-panel {\n  min-width: 0;\n  padding: 12px 0 20px;\n  border-top: 1px solid var(--ho-line);\n}\n\n.ho-metric-panel .ho-center {\n  min-height: 120px;\n  padding: 8px;\n}\n\n.ho-metric-head {\n  display: flex;\n  align-items: baseline;\n  gap: 8px;\n}\n\n.ho-metric-title {\n  margin: 0;\n  color: var(--ho-text-2);\n  font-size: 11px;\n  font-weight: 600;\n  letter-spacing: 0.04em;\n  text-transform: uppercase;\n}\n\n.ho-metric-subhead {\n  margin-top: 16px;\n  margin-bottom: 6px;\n}\n\n.ho-metric-sub {\n  margin-left: auto;\n  color: var(--ho-text-3);\n  font-size: 11px;\n}\n\n.ho-metric-figure {\n  display: flex;\n  align-items: baseline;\n  gap: 6px;\n  margin: 2px 0 8px;\n  font-size: 18px;\n  font-weight: 600;\n  letter-spacing: -0.01em;\n}\n\n.ho-metric-unit {\n  color: var(--ho-text-3);\n  font-size: 11px;\n  font-weight: 400;\n  letter-spacing: 0;\n}\n\n.ho-metric-controls {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 6px 8px;\n  padding-bottom: 12px;\n  border-bottom: 1px solid var(--ho-line);\n}\n\n.ho-metric-attr {\n  width: 140px;\n}\n\n.ho-metric-result {\n  padding-top: 12px;\n}\n";

// src/desktop/styles/setup.css
var setup_default = `/* setup.css: the Setup view (views/setup.tsx, setup/*) and the Settings \u2192 Plugins pages (surfaces/settings.tsx). */

/* \u2500\u2500 frame: section list beside the section \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-setup {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}

.ho-setup-narrow {
  flex-direction: column;
}

.ho-setup-nav {
  display: flex;
  flex: 0 0 176px;
  flex-direction: column;
  gap: 1px;
  padding: 10px 8px;
  border-right: 1px solid var(--ho-line);
  overflow-y: auto;
}

.ho-setup-nav-strip {
  flex: 0 0 auto;
  flex-direction: row;
  padding: 6px 12px;
  border-right: 0;
  border-bottom: 1px solid var(--ho-line);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.ho-setup-nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border: 0;
  border-radius: var(--ho-radius);
  background: none;
  color: var(--ho-text-2);
  font: inherit;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}

.ho-setup-nav-item:hover {
  background: var(--ho-hover);
  color: var(--ho-text);
}

.ho-setup-nav-item[aria-current="true"] {
  background: var(--ho-selected);
  color: var(--ho-text);
  font-weight: 500;
}

.ho-setup-nav-item:focus-visible {
  outline: 2px solid var(--dt-ring, var(--ho-accent));
  outline-offset: -2px;
}

.ho-setup-nav-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ho-setup-nav .ho-num {
  font-size: 11px;
}

.ho-setup-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.ho-setup-main > .ho-scroll {
  max-width: 920px;
}

/* \u2500\u2500 overview \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-setup-health {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 500;
}

.ho-problems {
  margin: 0;
  padding: 0;
  list-style: none;
}

.ho-problem {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 6px 0;
}

.ho-problem + .ho-problem {
  border-top: 1px solid var(--ho-line);
}

.ho-problem > .ho-state-dot {
  margin-top: 6px;
}

.ho-problem-body {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.ho-dot-warn {
  background: var(--ho-warn);
}

.ho-setup-precedence {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  color: var(--ho-text-3);
  font-size: 11px;
}

.ho-setup-para {
  margin: 0 0 8px;
  overflow-wrap: anywhere;
}

.ho-setup-path {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0 0 8px;
}

/* \u2500\u2500 values: origin label, copyable raw text, inline code \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-origin {
  color: var(--ho-text-3);
  font-size: 11px;
  white-space: nowrap;
}

.ho-origin-env {
  color: var(--ho-accent);
}

.ho-copyable {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  color: var(--ho-text-2);
  overflow-wrap: anywhere;
}

.ho-code {
  font-family: var(--ho-mono);
  font-size: 11px;
}

/* \u2500\u2500 option rows \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-fields {
  display: flex;
  flex-direction: column;
}

.ho-field {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: 4px 20px;
  padding: 8px 0;
}

.ho-field + .ho-field {
  border-top: 1px solid var(--ho-line);
}

.ho-setup-narrow .ho-field,
.ho-settings .ho-field {
  grid-template-columns: minmax(0, 1fr);
}

.ho-field-name {
  min-width: 0;
}

.ho-field-key {
  margin-right: 8px;
  color: var(--ho-text);
}

.ho-field-env {
  color: var(--ho-text-4);
  font-size: 11px;
}

.ho-field-desc {
  margin-top: 2px;
  color: var(--ho-text-3);
  font-size: 11px;
}

.ho-field-value {
  min-width: 0;
  overflow-wrap: anywhere;
}

.ho-field-line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
}

.ho-field-on {
  color: var(--ho-text);
  font-weight: 500;
}

.ho-field-map {
  display: flex;
  flex-direction: column;
}

.ho-field-note {
  margin-top: 2px;
  color: var(--ho-text-3);
  font-size: 11px;
}

/* \u2500\u2500 backends \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-backends {
  display: flex;
  flex-direction: column;
}

.ho-backend {
  padding: 12px 0;
}

.ho-backend + .ho-backend {
  border-top: 1px solid var(--ho-line);
}

.ho-backend:first-child {
  padding-top: 0;
}

.ho-backend-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin-bottom: 6px;
}

.ho-backend-name {
  font-size: 13px;
  font-weight: 600;
}

.ho-backend-signals {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}

.ho-kv {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 3px 16px;
  margin: 0;
}

.ho-kv + .ho-kv {
  margin-top: 3px;
}

.ho-kv dt {
  color: var(--ho-text-3);
  font-size: 11px;
  line-height: 18px;
}

.ho-kv dd {
  min-width: 0;
  margin: 0;
  line-height: 18px;
  overflow-wrap: anywhere;
}

.ho-kv-value {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
  min-width: 0;
}

/* \u2500\u2500 config file and environment \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-setup-yaml-bar,
.ho-setup-env-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  margin-bottom: 8px;
  font-size: 11px;
}

.ho-setup-caption {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-yaml {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--ho-line);
  border-radius: var(--ho-radius);
  color: var(--ho-text-2);
  font-family: var(--ho-mono);
  font-size: 11px;
  line-height: 1.55;
  overflow: auto;
  white-space: pre;
}

.ho-mark {
  background: color-mix(in oklab, var(--ho-accent) 22%, transparent);
  color: var(--ho-text);
}

/* \u2500\u2500 Settings \u2192 Plugins \u2192 OpenTelemetry \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-settings {
  color: var(--ho-text);
  font-size: 12px;
  line-height: 1.45;
}

.ho-settings .ho-section {
  margin-bottom: 24px;
}

.ho-settings-commands {
  margin: 4px 0 0;
  padding: 0;
  color: var(--ho-text-2);
  list-style: none;
}

.ho-settings-commands li {
  padding: 3px 0;
}

.ho-settings-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-top: 12px;
}

/* \u2500\u2500 About \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-about {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.ho-about-table {
  width: 100%;
}

.ho-about-table td {
  vertical-align: top;
}

.ho-about-path {
  overflow-wrap: anywhere;
}

.ho-about-links {
  margin: 0;
  padding-left: 16px;
  line-height: 1.8;
}

/* Settings: the drawing of where the plugin's parts are in Desktop. */
.ho-map-windows {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-bottom: 10px;
}

.ho-map-window {
  flex: 1 1 220px;
  max-width: 320px;
  margin: 0;
}

.ho-map-window figcaption {
  margin-top: 4px;
  color: var(--ho-text-3);
  font-size: 11px;
}

.ho-map-frame {
  display: grid;
  grid-template: "side main pane" 1fr "bar bar bar" 12px / 46px 1fr auto;
  height: 132px;
  overflow: hidden;
  border: 1px solid var(--ho-line);
  border-radius: 6px;
  background: color-mix(in srgb, var(--ho-text) 3%, transparent);
}

.ho-map-frame i {
  display: block;
  height: 5px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--ho-text) 12%, transparent);
}

.ho-map-side {
  display: flex;
  grid-area: side;
  flex-direction: column;
  gap: 6px;
  padding: 10px 6px;
  border-right: 1px solid var(--ho-line);
}

.ho-map-main {
  display: flex;
  grid-area: main;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
  padding: 10px;
}

.ho-map-frame .ho-map-user {
  align-self: flex-end;
  width: 45%;
}

.ho-map-frame .ho-map-short {
  width: 60%;
}

.ho-map-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ho-map-frame .ho-map-title {
  width: 34px;
  height: 7px;
}

.ho-map-frame .ho-map-tabs {
  height: 3px;
  margin-bottom: 2px;
}

.ho-map-bar {
  display: flex;
  grid-area: bar;
  align-items: center;
  justify-content: flex-end;
  padding: 0 6px;
  border-top: 1px solid var(--ho-line);
}

/* A part: lit when on, an outline when off. */
.ho-map-part {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--ho-accent);
  border-radius: 3px;
  background: color-mix(in srgb, var(--ho-accent) 55%, transparent);
  color: var(--ho-text);
  font-size: 9px;
  cursor: pointer;
}

.ho-map-part:disabled {
  cursor: default;
}

.ho-map-part.ho-map-off {
  border-style: dashed;
  border-color: var(--ho-text-3);
  background: transparent;
}

.ho-map-part.ho-map-active {
  outline: 2px solid var(--ho-accent);
  outline-offset: 2px;
}

.ho-map-nav {
  height: 9px;
}

.ho-map-link {
  align-self: flex-start;
  width: 64px;
  height: 14px;
  border-radius: 7px;
}

.ho-map-pane {
  grid-area: pane;
  width: 54px;
  margin: 6px;
}

.ho-map-status {
  width: 26px;
  height: 6px;
}

.ho-map-agent {
  width: 52px;
  height: 11px;
  border-radius: 6px;
}

.ho-map-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.ho-map-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 8px;
  border-radius: var(--ho-radius);
}

.ho-map-row.ho-map-active {
  background: var(--ho-hover);
}

.ho-map-key {
  flex: 0 0 10px;
  height: 10px;
  border: 1px solid var(--ho-accent);
  border-radius: 3px;
  background: color-mix(in srgb, var(--ho-accent) 55%, transparent);
}

.ho-map-key.ho-map-off {
  border-style: dashed;
  border-color: var(--ho-text-3);
  background: transparent;
}

.ho-map-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.ho-map-name {
  font-weight: 600;
}

.ho-map-what,
.ho-map-always {
  color: var(--ho-text-3);
  font-size: 11px;
}
`;

// src/desktop/styles/surfaces.css
var surfaces_default = `/* surfaces.css: the chat pane (surfaces/pane.tsx, surfaces/session/) and the status-bar item (surfaces/statusbar.tsx). */

/* \u2500\u2500 chat pane \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

/* The pane's body has no padding and the host scrolls it; the pane scrolls itself so its height is its own. */
.ho-pane {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  overflow: auto;
  color: var(--ho-text);
  font-size: 12px;
  line-height: 1.45;
}

.ho-pane .ho-row {
  padding-left: 12px;
  padding-right: 12px;
}

/* The turns scroll with the pane, not in a box of their own. */
.ho-pane .ho-rows {
  flex: none;
  overflow: visible;
}

.ho-pane .ho-fault {
  margin: 8px 12px;
}

.ho-pane-head {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  padding: 6px 8px 6px 12px;
  border-bottom: 1px solid var(--ho-line);
}

.ho-pane-head-state {
  overflow: hidden;
  color: var(--ho-text-3);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Summary or the live trace. */
.ho-pane-switch {
  flex-shrink: 0;
  padding: 8px 12px 0;
}

/* \u2500\u2500 chat pane, live trace \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-pane-live {
  --ho-wf-tree-w: clamp(96px, 42%, 220px);
  --ho-wf-row-h: 22px;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.ho-pane-live-head {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  padding: 8px 8px 6px 12px;
}

.ho-pane-live-title {
  font-weight: 600;
}

/* The waterfall takes the pane's height and scrolls inside it. */
.ho-pane-live .ho-wf {
  flex: 1 1 auto;
  max-height: none;
  border-top: 1px solid var(--ho-line);
}

/* Names get the room: no note beside them. */
.ho-pane-live .ho-wf-note {
  display: none;
}

.ho-pane-live .ho-wf-tail .ho-state-dot {
  flex-shrink: 0;
  margin-right: 6px;
}

.ho-pane-live .ho-wf-row.ho-row,
.ho-pane-live .ho-wf-axis,
.ho-pane-live .ho-ctx-layer {
  padding-left: 8px;
  padding-right: 10px;
}

.ho-pane-label {
  color: var(--ho-text-3);
  font-size: 11px;
}

.ho-pane-figures {
  display: grid;
  flex-shrink: 0;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 12px;
  margin: 0;
  padding: 12px;
}

.ho-pane-figure {
  min-width: 0;
}

.ho-pane-figure dt {
  color: var(--ho-text-3);
  font-size: 11px;
}

.ho-pane-figure dd {
  margin: 0;
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-pane-figure dd.ho-pane-figure-sub {
  color: var(--ho-text-3);
  font-size: 11px;
  font-weight: 400;
}

/* \u2500\u2500 per-turn chart \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-pane-chart {
  flex-shrink: 0;
  padding: 10px 12px 12px;
  border-top: 1px solid var(--ho-line);
  border-bottom: 1px solid var(--ho-line);
}

.ho-pane-chart-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.ho-pane-bars {
  display: flex;
  align-items: stretch;
  gap: 2px;
  height: 56px;
}

.ho-pane-bar {
  display: flex;
  flex: 1 1 0;
  align-items: flex-end;
  min-width: 2px;
  max-width: 18px;
  padding: 0;
  border: 0;
  border-radius: 1px;
  background: none;
  cursor: pointer;
}

.ho-pane-bar:hover,
.ho-pane-bar:focus-visible {
  background: var(--ho-hover);
}

.ho-pane-bar:focus-visible {
  outline: 2px solid var(--dt-ring, var(--ho-accent));
  outline-offset: 1px;
}

.ho-pane-bar-fill {
  width: 100%;
  height: 2px;
  border-radius: 1px;
  background: var(--ho-series-1);
}

.ho-pane-bar-error .ho-pane-bar-fill {
  background: var(--ho-bad);
}

.ho-pane-bar-running .ho-pane-bar-fill {
  background: var(--ho-accent);
  animation: ho-pulse 1.4s ease-in-out infinite;
}

/* No value recorded: a faint stub, not a bar of zero. */
.ho-pane-bar-none .ho-pane-bar-fill {
  background: var(--ho-line-strong);
}

@media (prefers-reduced-motion: reduce) {
  .ho-pane-bar-running .ho-pane-bar-fill {
    animation: none;
  }
}

.ho-pane-chart-caption {
  min-height: 16px;
  margin-top: 6px;
  overflow: hidden;
  color: var(--ho-text-3);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* \u2500\u2500 turns \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-pane-turns-label {
  padding: 10px 12px 2px;
}

.ho-pane-foot {
  margin-top: auto;
  padding: 10px 12px 12px;
  color: var(--ho-text-4);
  font-size: 11px;
}

/* \u2500\u2500 status-bar item \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

/* One button, the slot's only element: the redesigned shell restyles it as a chip, so only the classic shell gets the bar's own look. */
.ho-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 6px;
  border: 0;
  background: none;
  font: inherit;
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}

:root:not([data-shell="portal"]) .ho-status {
  height: 100%;
  border-radius: 0;
  color: var(--ui-text-tertiary);
  transition:
    color 100ms,
    background-color 100ms;
}

:root:not([data-shell="portal"]) .ho-status:hover {
  background: var(--chrome-action-hover);
  color: var(--dt-foreground);
}

.ho-status:focus-visible {
  outline: 2px solid var(--dt-ring, var(--ho-accent));
  outline-offset: -2px;
}

.ho-status-bad {
  color: var(--ho-bad);
}

.ho-status-tip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-variant-numeric: tabular-nums;
}
`;

// src/desktop/styles/theater.css
var theater_default = `/*
 * theater.css: one turn, large enough for a room (theater/).
 *
 * The stage is sized by its own box, not the window's, so a laptop pane, a
 * 1080p wall screen and a phone each get type they can be read at. Colour is
 * the light on the stage and the marks of the score; text stays text.
 */

.ho-theater {
  --ho-t-model: var(--ho-accent);
  --ho-t-tool: var(--otel-kind-tool);
  --ho-t-wait: var(--otel-kind-approval);
  --ho-t-agent: color-mix(in oklab, var(--ui-cyan) 62%, var(--ui-green));
  --ho-t-bad: var(--ho-bad);
  --ho-t-done: var(--ho-ok);
  --ho-t-idle: var(--ho-text-4);
  --ho-t-other: var(--ho-text-4);
  --ho-tone: var(--ho-t-idle);
  --ho-page: var(--background, var(--ui-bg-chrome));
  --ho-display: var(--portal-font-body, var(--dt-font-sans, inherit));
  --ho-ease: var(--portal-ease, cubic-bezier(0.2, 0.8, 0.2, 1));
  --ho-pad: clamp(14px, 2.4cqw, 104px);
  container: ho-theater / size;
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  background: var(--ho-page);
  color: var(--ho-text);
  font-family: var(--ho-display);
  isolation: isolate;
}

/* The light reaches the edges of the window; what is read keeps clear of its controls. */
.ho-root[data-view="theater"][data-full] {
  padding: 0;
}
.ho-root[data-view="theater"] .ho-theater:not([data-full]) {
  padding: 28px 0 30px;
}
:root[data-shell="portal"] .ho-root[data-view="theater"] .ho-theater:not([data-full]) {
  padding: 6px 0 0;
}
.ho-root[data-view="theater"] > .ho-body {
  display: flex;
  overflow: hidden;
  border-top: 0;
}

.ho-theater[data-full] {
  width: 100%;
  height: 100%;
}

.ho-theater[data-quiet] {
  cursor: none;
}

.ho-theater [data-tone="model"],
.ho-theater[data-tone="model"] {
  --ho-tone: var(--ho-t-model);
}
.ho-theater [data-tone="tool"],
.ho-theater[data-tone="tool"] {
  --ho-tone: var(--ho-t-tool);
}
.ho-theater [data-tone="wait"],
.ho-theater[data-tone="wait"] {
  --ho-tone: var(--ho-t-wait);
}
.ho-theater [data-tone="agent"],
.ho-theater[data-tone="agent"] {
  --ho-tone: var(--ho-t-agent);
}
.ho-theater [data-tone="bad"],
.ho-theater[data-tone="bad"] {
  --ho-tone: var(--ho-t-bad);
}
.ho-theater [data-tone="done"],
.ho-theater[data-tone="done"] {
  --ho-tone: var(--ho-t-done);
}
.ho-theater [data-tone="other"] {
  --ho-tone: var(--ho-t-other);
}

/* \u2500\u2500 the light \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

/* A wash from above the stage in the colour of what is going on. Its colour
   is a background-color under a mask, because a gradient cannot transition. */
.ho-th-light {
  position: absolute;
  inset: -30% -10% 0;
  z-index: -1;
  background-color: var(--ho-tone);
  opacity: 0.17;
  mask-image: radial-gradient(58% 62% at 34% 18%, black, transparent);
  transition:
    background-color 900ms var(--ho-ease),
    opacity 900ms var(--ho-ease);
  pointer-events: none;
}
.ho-theater[data-state="waiting"] .ho-th-light,
.ho-theater[data-state="failed"] .ho-th-light {
  opacity: 0.3;
}
.ho-theater[data-state="idle"] .ho-th-light {
  opacity: 0.08;
}

/* \u2500\u2500 the top line \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-th-top {
  display: flex;
  flex-shrink: 0;
  align-items: baseline;
  gap: 20px;
  padding: clamp(10px, 1.8cqh, 24px) var(--ho-pad) 0;
}
.ho-th-top p {
  margin: 0;
}
.ho-th-prompt {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--ho-text-2);
  font-size: clamp(13px, 1.05cqw, 40px);
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: opacity 600ms var(--ho-ease);
}
.ho-th-prompt[data-hidden] {
  opacity: 0;
}
.ho-th-who {
  flex-shrink: 0;
  color: var(--ho-text-3);
  font-size: clamp(11px, 0.8cqw, 30px);
  white-space: pre;
}
.ho-th-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  align-self: center;
  gap: 6px;
  transition: opacity 400ms;
  -webkit-app-region: no-drag;
}
.ho-theater[data-quiet] .ho-th-actions {
  opacity: 0;
}

.ho-th-btn,
.ho-th-rate {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border: 1px solid var(--ho-line-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--ho-text);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.ho-th-btn:hover,
.ho-th-rate:hover {
  background: var(--ho-hover);
}
.ho-th-rate {
  padding: 4px 8px;
  border-color: transparent;
  color: var(--ho-text-3);
}
.ho-th-rate[aria-pressed="true"] {
  background: var(--ho-selected);
  color: var(--ho-text);
}
.ho-theater button:focus-visible,
.ho-theater [tabindex]:focus-visible {
  outline: 2px solid var(--ho-accent);
  outline-offset: 2px;
}

/* \u2500\u2500 other running turns \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-th-channels {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
  padding: 12px var(--ho-pad) 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.ho-th-channel {
  display: grid;
  flex: 0 1 300px;
  gap: 2px;
  min-width: 170px;
  padding: 8px 12px;
  border: 0;
  border-radius: 8px;
  background: color-mix(in oklab, var(--ho-tone) 9%, transparent);
  color: var(--ho-text-2);
  font: inherit;
  font-size: clamp(11.5px, 0.78cqw, 30px);
  text-align: left;
  cursor: pointer;
  transition: background-color 500ms var(--ho-ease);
}
.ho-th-channel:hover,
.ho-th-channel[aria-pressed="true"] {
  background: color-mix(in oklab, var(--ho-tone) 24%, transparent);
  color: var(--ho-text);
}
.ho-th-channel-prompt,
.ho-th-channel-doing {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ho-th-channel-doing {
  color: var(--ho-text-3);
}

/* \u2500\u2500 the stage \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-th-main {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 1fr) clamp(250px, 25cqw, 960px);
  gap: clamp(20px, 3cqw, 128px);
  min-height: 0;
  padding: clamp(12px, 3cqh, 44px) var(--ho-pad) 0;
}

.ho-th-act {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.ho-th-status {
  display: flex;
  align-items: baseline;
  gap: 0.5em;
  margin: 0 0 clamp(4px, 0.8cqh, 12px);
  color: color-mix(in oklab, var(--ho-tone) 72%, var(--ho-text));
  font-size: clamp(14px, 1.2cqw, 48px);
  transition: color 600ms var(--ho-ease);
}
.ho-th-also {
  overflow: hidden;
  margin-left: 0.6em;
  color: var(--ho-text-3);
  font-size: 0.8em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ho-th-sentence,
.ho-th-opening {
  margin: 0;
  font-weight: 560;
  letter-spacing: -0.018em;
  line-height: 1.14;
  text-wrap: balance;
  overflow-wrap: anywhere;
  animation: ho-th-rise 520ms var(--ho-ease) both;
}
.ho-th-sentence {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  font-size: clamp(21px, 2.75cqw, 116px);
}
.ho-th-opening {
  max-width: 24em;
  font-size: clamp(25px, 3.5cqw, 152px);
}
.ho-th-mono {
  font-family: var(--ho-mono);
  font-size: 0.9em;
  font-weight: 500;
  letter-spacing: -0.03em;
}
.ho-th-outcome {
  margin-left: 0.5em;
  color: var(--ho-text-3);
  font-size: 0.62em;
  font-weight: 480;
  letter-spacing: -0.005em;
  white-space: nowrap;
}
.ho-th-outcome[data-long] {
  display: block;
  margin: 0.35em 0 0;
  font-size: 0.5em;
  line-height: 1.35;
}
.ho-th-sentence[data-bad] .ho-th-outcome {
  color: var(--ho-t-bad);
  white-space: normal;
}

.ho-th-voice {
  display: -webkit-box;
  flex-shrink: 0;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  max-width: 52em;
  margin-top: clamp(6px, 1.3cqh, 18px);
  color: var(--ho-text-2);
  font-size: clamp(13px, 1.12cqw, 44px);
  line-height: 1.45;
  animation: ho-th-rise 620ms 60ms var(--ho-ease) both;
}
.ho-theater .ho-md {
  font-size: inherit;
  line-height: inherit;
}
.ho-th-crew-no {
  display: inline-block;
  min-width: 1.5em;
  margin-right: 0.45em;
  border-radius: 0.3em;
  background: color-mix(in oklab, var(--ho-t-agent) 24%, transparent);
  color: var(--ho-text);
  font-size: 0.82em;
  text-align: center;
}
.ho-th-voice p {
  margin: 0;
}

.ho-th-screen,
.ho-th-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  margin-top: clamp(10px, 2.2cqh, 30px);
}
.ho-th-screen {
  animation: ho-th-rise 560ms 40ms var(--ho-ease) both;
}
.ho-th-caption {
  margin: 0 0 8px;
  color: var(--ho-text-3);
  font-size: clamp(11.5px, 0.85cqw, 32px);
}

.ho-th-body {
  flex: 0 1 auto;
  min-height: 0;
  margin: 0;
  overflow: auto;
  font-size: clamp(12px, 1.02cqw, 42px);
  line-height: 1.5;
  scrollbar-width: none;
}
.ho-th-term,
.ho-th-code {
  padding: 0.95em 1.15em;
  border-radius: 10px;
  background: color-mix(in oklab, var(--ho-text) 5%, transparent);
  font-family: var(--ho-mono);
}
.ho-th-cmd,
.ho-th-out {
  margin: 0;
  font-family: var(--ho-mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.ho-th-cmd::before {
  content: "$ ";
  color: var(--ho-text-4);
}
.ho-th-out {
  margin-top: 0.5em;
  color: var(--ho-text-2);
}
.ho-th-quiet {
  margin-top: 0.5em;
  color: var(--ho-text-4);
}
.ho-th-wait {
  width: 0.58em;
  height: 1.15em;
  margin-top: 0.55em;
  background: var(--ho-tone);
  animation: ho-th-caret 1.1s steps(2, jump-none) infinite;
}

.ho-th-line {
  display: grid;
  grid-template-columns: 2.6em minmax(0, 1fr);
  margin: 0 -1.15em;
  padding: 0 1.15em;
}
.ho-th-n {
  color: var(--ho-text-4);
  user-select: none;
}
.ho-th-src {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.ho-th-line[data-sign="+"] {
  background: color-mix(in oklab, var(--ho-ok) 15%, transparent);
}
.ho-th-line[data-sign="-"] {
  background: color-mix(in oklab, var(--ho-bad) 15%, transparent);
  color: var(--ho-text-2);
}
.ho-th-line[data-sign="+"] .ho-th-n {
  color: var(--ho-ok);
}
.ho-th-line[data-sign="-"] .ho-th-n {
  color: var(--ho-bad);
}
.ho-th-hunk {
  height: 0.9em;
}

.ho-th-list,
.ho-th-checks {
  display: grid;
  align-content: start;
  gap: 0.8em;
  padding: 0;
  list-style: none;
  font-size: clamp(13px, 1.12cqw, 46px);
}
.ho-th-list li {
  display: grid;
  gap: 0.1em;
}
.ho-th-item {
  overflow-wrap: anywhere;
}
.ho-th-from,
.ho-th-detail {
  color: var(--ho-text-3);
  font-size: 0.82em;
}
.ho-th-checks li {
  display: grid;
  grid-template-columns: 1.05em minmax(0, 1fr);
  gap: 0.75em;
  color: var(--ho-text-2);
  transition: color 400ms;
}
.ho-th-checks li[data-state="in_progress"] {
  color: var(--ho-text);
  font-weight: 560;
}
.ho-th-checks li[data-state="completed"],
.ho-th-checks li[data-state="cancelled"] {
  color: var(--ho-text-3);
}
.ho-th-checks li[data-state="cancelled"] {
  text-decoration: line-through;
}
.ho-th-box {
  width: 0.95em;
  height: 0.95em;
  margin-top: 0.27em;
  border: 1.5px solid var(--ho-text-4);
  border-radius: 50%;
}
.ho-th-checks li[data-state="in_progress"] .ho-th-box {
  border-color: var(--ho-tone);
  border-right-color: transparent;
  animation: ho-th-turn 1.3s linear infinite;
}
.ho-th-checks li[data-state="completed"] .ho-th-box {
  border-color: var(--ho-ok);
  background: var(--ho-ok);
}

.ho-th-crew {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17em), 1fr));
  align-content: start;
  gap: clamp(10px, 1.2cqw, 48px);
}
.ho-th-member {
  display: grid;
  gap: 0.5em;
  align-content: start;
  padding: 1em 1.15em;
  border-radius: 10px;
  background: color-mix(in oklab, var(--ho-t-agent) 13%, transparent);
  transition: background-color 600ms var(--ho-ease);
}
.ho-th-member[data-state="done"] {
  background: color-mix(in oklab, var(--ho-t-done) 10%, transparent);
}
.ho-th-member[data-state="failed"] {
  background: color-mix(in oklab, var(--ho-t-bad) 14%, transparent);
}
.ho-th-member h3,
.ho-th-member p {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  margin: 0;
  overflow-wrap: anywhere;
}
.ho-th-member-goal {
  font-size: 1.12em;
  font-weight: 560;
  line-height: 1.3;
}
.ho-th-member-doing {
  color: var(--ho-text-2);
}
.ho-th-member-meta {
  color: var(--ho-text-3);
  font-size: 0.85em;
}

.ho-th-ask {
  display: grid;
  align-content: start;
  gap: 1em;
  font-size: clamp(15px, 1.4cqw, 60px);
}
.ho-th-ask p,
.ho-th-ask ul {
  margin: 0;
}
.ho-th-ask .ho-th-cmd {
  padding: 0.9em 1.1em;
  border-radius: 10px;
  background: color-mix(in oklab, var(--ho-t-wait) 14%, transparent);
  font-size: 0.85em;
}

.ho-th-prose,
.ho-th-answer {
  max-width: 50em;
  overflow: auto;
  line-height: 1.55;
  scrollbar-width: none;
}
.ho-th-prose {
  color: var(--ho-text-2);
}
.ho-th-answer {
  flex: 1;
  min-height: 0;
  margin-top: 4px;
  font-size: clamp(16px, 1.65cqw, 72px);
  line-height: 1.42;
  animation: ho-th-rise 800ms var(--ho-ease) both;
}
.ho-theater .ho-md-code,
.ho-theater .ho-md pre {
  font-size: 0.88em;
}

.ho-th-vacant {
  display: grid;
  flex: 1;
  place-content: center;
  gap: 12px;
  padding: var(--ho-pad);
  text-align: center;
}
.ho-th-vacant p {
  margin: 0;
  color: var(--ho-text-3);
  font-size: clamp(13px, 1.1cqw, 40px);
}

/* \u2500\u2500 the turn so far \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-th-script {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: none;
  mask-image: linear-gradient(transparent, black 28px);
}
.ho-th-script::before {
  /* Few steps sit at the foot of the list, next to the score they are on. */
  content: "";
  flex: 1;
}
.ho-th-earlier {
  margin: 0;
  padding: 6px 0;
  color: var(--ho-text-4);
  font-size: 12px;
}
.ho-th-step {
  display: grid;
  flex-shrink: 0;
  grid-template-columns: 3.1em minmax(0, 1fr);
  gap: 0.35em;
  padding: 0.42em 0.6em 0.42em 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ho-text-2);
  font: inherit;
  font-size: clamp(12px, 0.86cqw, 34px);
  line-height: 1.42;
  text-align: left;
  cursor: pointer;
  animation: ho-th-rise 420ms var(--ho-ease) both;
}
.ho-th-step:hover {
  background: var(--ho-hover);
}
.ho-th-step-at {
  color: var(--ho-text-4);
}
.ho-th-step-crew {
  padding-left: 1.1em;
  color: var(--ho-text-3);
}
.ho-th-step[data-open],
.ho-th-step[aria-current] {
  color: var(--ho-text);
}
.ho-th-step[data-open] .ho-th-step-at {
  color: var(--ho-tone);
}
.ho-th-step-act,
.ho-th-step-say {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
}
.ho-th-step-say {
  -webkit-line-clamp: 4;
  color: var(--ho-text);
}
.ho-th-step .ho-th-mono {
  font-size: 0.93em;
  font-weight: 400;
}
.ho-th-step-out {
  margin-left: 0.5em;
  color: var(--ho-text-4);
}
.ho-th-step[data-tone="bad"] .ho-th-step-out {
  color: var(--ho-t-bad);
}

/* \u2500\u2500 figures and score \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

.ho-th-foot {
  flex-shrink: 0;
  padding: clamp(10px, 2.2cqh, 30px) var(--ho-pad) clamp(10px, 2cqh, 28px);
}
.ho-th-row {
  display: flex;
  align-items: center;
  gap: 24px;
  margin-bottom: clamp(8px, 1.6cqh, 20px);
}
.ho-th-figs {
  display: flex;
  flex: 1;
  align-items: flex-end;
  gap: clamp(14px, 2.1cqw, 92px);
  min-width: 0;
  margin: 0;
}
.ho-th-fig {
  flex-shrink: 0;
}
.ho-th-fig dd {
  margin: 0;
  font-size: clamp(17px, 1.65cqw, 72px);
  font-weight: 540;
  line-height: 1.15;
}
.ho-th-fig dt {
  color: var(--ho-text-3);
  font-size: clamp(10.5px, 0.76cqw, 30px);
}
.ho-th-fig[data-tone="bad"] dd {
  color: var(--ho-t-bad);
}
.ho-th-split {
  display: grid;
  flex: 1;
  gap: 6px;
  min-width: 120px;
  max-width: 420px;
  padding-bottom: 3px;
}
.ho-th-split-bar {
  display: flex;
  gap: 2px;
  height: 6px;
  overflow: hidden;
  border-radius: 3px;
}
.ho-th-split-bar > span {
  background: var(--ho-tone);
  transition: width 900ms var(--ho-ease);
}
.ho-th-split-bar > [data-tone="model"] {
  opacity: 0.6;
}
.ho-th-split-key {
  display: flex;
  gap: 12px;
  overflow: hidden;
  color: var(--ho-text-3);
  font-size: clamp(10.5px, 0.76cqw, 30px);
  white-space: nowrap;
}

.ho-th-transport {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
}
.ho-th-rates {
  display: inline-flex;
}
.ho-th-live {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--ho-text-2);
  font-size: clamp(12px, 0.86cqw, 34px);
}
.ho-th-live-dot {
  width: 0.55em;
  height: 0.55em;
  border-radius: 50%;
  background: var(--ho-t-bad);
}

.ho-th-score {
  position: relative;
  font-size: 11px;
}
.ho-th-canvas {
  display: block;
  width: 100%;
  font-family: var(--ho-display);
  cursor: crosshair;
  touch-action: pan-y;
}
.ho-th-probe {
  position: absolute;
  visibility: hidden;
}
.ho-th-probe [data-ink="model"] {
  color: var(--ho-t-model);
}
.ho-th-probe [data-ink="image"] {
  color: var(--otel-image);
}
.ho-th-probe [data-ink="tool"] {
  color: var(--ho-t-tool);
}
.ho-th-probe [data-ink="wait"] {
  color: var(--ho-t-wait);
}
.ho-th-probe [data-ink="agent"] {
  color: var(--ho-t-agent);
}
.ho-th-probe [data-ink="bad"] {
  color: var(--ho-t-bad);
}
.ho-th-probe [data-ink="done"] {
  color: var(--ho-t-done);
}
.ho-th-probe [data-ink="idle"] {
  color: var(--ho-t-idle);
}
.ho-th-probe [data-ink="text"] {
  color: var(--ho-text-2);
}
.ho-th-probe [data-ink="dim"] {
  color: var(--ho-text-4);
}
.ho-th-probe [data-ink="line"] {
  color: color-mix(in oklab, var(--ho-text) 9%, transparent);
}
.ho-th-probe [data-ink="page"] {
  color: var(--ho-page);
}

@keyframes ho-th-rise {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
@keyframes ho-th-caret {
  to {
    opacity: 0;
  }
}
@keyframes ho-th-turn {
  to {
    transform: rotate(1turn);
  }
}

/* \u2500\u2500 a narrow or a low stage \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */

@container ho-theater (max-width: 820px) {
  .ho-th-main {
    grid-template-rows: minmax(0, 1fr) clamp(72px, 24cqh, 190px);
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .ho-th-who,
  .ho-th-split {
    display: none;
  }
  .ho-th-row {
    flex-wrap: wrap;
    gap: 10px 24px;
  }
  .ho-th-figs {
    flex: 1 1 320px;
    gap: 8px 18px;
  }
}
@container ho-theater (max-height: 520px) {
  .ho-th-voice {
    -webkit-line-clamp: 1;
  }
  .ho-th-sentence {
    -webkit-line-clamp: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ho-theater *,
  .ho-theater *::before {
    animation: none !important;
    transition: none !important;
  }
}
`;

// src/desktop/styles/index.ts
var STYLE_ID = "hermes-otel-desktop-style";
var CSS = [base_default, lists_default, inspector_default, logs_default, metrics_default, setup_default, surfaces_default, theater_default].join("\n");

// src/desktop/surfaces/pane.tsx
import * as React55 from "react";
import { atom as atom5, host as host6, SegmentedControl as SegmentedControl12, useQuery as useQuery10, useValue as useValue21 } from "@hermes/plugin-sdk";

// src/desktop/surfaces/session/chart.tsx
import * as React52 from "react";
import { SegmentedControl as SegmentedControl11, cn as cn24 } from "@hermes/plugin-sdk";
var METRICS = [
  { id: "duration", label: "Duration" },
  { id: "tokens", label: "Tokens" }
];
var MAX_BARS = 60;
function valueOf(row, metric) {
  return metric === "duration" ? row.durationMs : deriveStats([row]).tokens;
}
function fmtValue(value2, metric) {
  if (value2 == null) return metric === "tokens" ? "tokens not recorded" : "\u2014";
  return metric === "duration" ? fmtDurationMs(value2) : `${fmtTokens(value2)} tok`;
}
function describe(row, metric) {
  const turn2 = row.raw?.turn;
  const state = turnState(row);
  return [
    turn2 != null ? `turn ${turn2}` : null,
    row.rootName,
    fmtClock(row.startNs),
    fmtValue(valueOf(row, metric), metric),
    state === "error" ? "failed" : state === "running" ? "in progress" : null
  ].filter(Boolean).join(" \xB7 ");
}
function TurnChart({ rows, onOpen }) {
  const [metric, setMetric] = React52.useState("duration");
  const [pointed, setPointed] = React52.useState(null);
  const shown = rows.slice().sort((a, b) => a.startNs - b.startNs).slice(-MAX_BARS);
  const values = shown.map((r) => valueOf(r, metric));
  const max = Math.max(0, ...values.map((v) => v ?? 0));
  const hovered = shown.find((r) => r.traceId === pointed) || null;
  const count2 = shown.length < rows.length ? `Newest ${shown.length} of ${rows.length} turns` : `${shown.length} turn${shown.length === 1 ? "" : "s"}`;
  const caption = hovered ? describe(hovered, metric) : max ? `${count2}, highest ${fmtValue(max, metric)}` : `${count2}, ${fmtValue(null, metric)}`;
  return /* @__PURE__ */ React52.createElement("div", { className: "ho-pane-chart" }, /* @__PURE__ */ React52.createElement("div", { className: "ho-pane-chart-head" }, /* @__PURE__ */ React52.createElement("span", { className: "ho-pane-label" }, "Per turn"), /* @__PURE__ */ React52.createElement(SegmentedControl11, { options: METRICS, value: metric, onChange: (id) => setMetric(id), sizing: "content" })), /* @__PURE__ */ React52.createElement("div", { className: "ho-pane-bars", onMouseLeave: () => setPointed(null) }, shown.map((row, i) => {
    const v = values[i];
    const state = turnState(row);
    return /* @__PURE__ */ React52.createElement(
      "button",
      {
        key: row.traceId,
        type: "button",
        className: cn24("ho-pane-bar", `ho-pane-bar-${state}`, v == null && "ho-pane-bar-none"),
        "aria-label": `Open ${describe(row, metric)}`,
        onMouseEnter: () => setPointed(row.traceId),
        onFocus: () => setPointed(row.traceId),
        onBlur: () => setPointed(null),
        onClick: () => onOpen(row)
      },
      /* @__PURE__ */ React52.createElement("span", { className: "ho-pane-bar-fill", style: { height: v == null || !max ? void 0 : `${Math.max(4, v / max * 100)}%` } })
    );
  })), /* @__PURE__ */ React52.createElement("div", { className: "ho-pane-chart-caption", "aria-live": "polite" }, caption));
}

// src/desktop/surfaces/session/live.tsx
import * as React53 from "react";
var LIVE_POLL_MS = 1e3;
function useElapsedMs(startNs, running) {
  const [, tick] = React53.useReducer((n) => n + 1, 0);
  React53.useEffect(() => {
    if (!running) return;
    const id = setInterval(tick, 1e3);
    return () => clearInterval(id);
  }, [running]);
  return Math.max(0, Date.now() - startNs / 1e6);
}
function LiveTurn({ row }) {
  const q = useTraceDetail(LOCAL, row.traceId, row, LIVE_POLL_MS);
  const { detail, loading, error, refetch } = q;
  const running = loading ? row.partial : q.running;
  const elapsedMs = useElapsedMs(row.startNs, running);
  const open = () => revealTrace(row.traceId, LOCAL);
  const stage = () => {
    watch(row.traceId, !running);
    openPage();
  };
  const state = running ? "running" : turnState(row);
  const spans = detail?.all.length ?? 0;
  return /* @__PURE__ */ React53.createElement("section", { className: "ho-pane-live", "aria-label": "The newest turn, live" }, /* @__PURE__ */ React53.createElement("div", { className: "ho-pane-live-head" }, /* @__PURE__ */ React53.createElement(StateDot, { state, label: running ? "in progress" : state === "error" ? "failed" : "finished" }), /* @__PURE__ */ React53.createElement("span", { className: "ho-pane-live-title" }, running ? "Turn in progress" : state === "error" ? "Last turn, failed" : "Last turn"), /* @__PURE__ */ React53.createElement("span", { className: "ho-num ho-muted" }, fmtDurationMs(running ? elapsedMs : row.durationMs)), /* @__PURE__ */ React53.createElement("span", { className: "ho-num ho-muted" }, fmtInt(spans), " span", spans === 1 ? "" : "s"), /* @__PURE__ */ React53.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React53.createElement(IconButton, { codicon: "play-circle", label: running ? "Watch this turn in the theater" : "Replay this turn in the theater", onClick: stage }), /* @__PURE__ */ React53.createElement(IconButton, { codicon: "link-external", label: "Open this turn on the OpenTelemetry page", onClick: open })), error ? /* @__PURE__ */ React53.createElement(Fault, { error, onRetry: () => void refetch() }) : null, !detail || detail.all.length === 0 ? loading ? /* @__PURE__ */ React53.createElement(Busy, { label: "Loading spans" }) : error ? null : /* @__PURE__ */ React53.createElement(Blank, { title: "No spans yet" }, "The turn's first span has not finished.") : /* @__PURE__ */ React53.createElement(Waterfall, { roots: detail.roots, all: detail.all, selectedId: null, onSelect: open, running, compact: true, live: true }), /* @__PURE__ */ React53.createElement("p", { className: "ho-pane-foot" }, running ? "A span appears when it finishes; the pulsing bar is the step still running. " : "A new turn shows here once its first span finishes. ", "Select a span to open the turn on the OpenTelemetry page."));
}

// src/desktop/surfaces/session/summary.tsx
import * as React54 from "react";
function sessionState(rows) {
  if (rows.some((r) => r.partial)) return { state: "running", label: "a turn is in progress" };
  const newest = rows.reduce((n, r) => !n || r.startNs > n.startNs ? r : n, null);
  if (newest && turnState(newest) === "error") return { state: "error", label: "the last turn failed" };
  return { state: "idle", label: "idle" };
}
function PaneHeader({ session, rows }) {
  const { state, label } = sessionState(rows);
  return /* @__PURE__ */ React54.createElement("header", { className: "ho-pane-head" }, /* @__PURE__ */ React54.createElement(StateDot, { state, label }), /* @__PURE__ */ React54.createElement(Id, { value: session, chars: 14, label: "Copy session id" }), /* @__PURE__ */ React54.createElement("span", { className: "ho-pane-head-state" }, state === "idle" ? null : label), /* @__PURE__ */ React54.createElement("span", { className: "ho-spacer" }), /* @__PURE__ */ React54.createElement(IconButton, { codicon: "link-external", label: "Open this session on the OpenTelemetry page", onClick: () => revealSession(session) }), /* @__PURE__ */ React54.createElement(IconButton, { codicon: "output", label: "Open this session's logs", onClick: () => revealLogs(session) }));
}
function Figure({ label, value: value2, sub, bad }) {
  return /* @__PURE__ */ React54.createElement("div", { className: "ho-pane-figure" }, /* @__PURE__ */ React54.createElement("dt", null, label), /* @__PURE__ */ React54.createElement("dd", { className: bad ? "ho-tone-bad" : void 0 }, value2 ?? "\u2014"), sub ? /* @__PURE__ */ React54.createElement("dd", { className: "ho-pane-figure-sub" }, sub) : null);
}
function SessionTotals({ rows, session }) {
  const stats = deriveStats(rows);
  const durations = rows.map((r) => r.durationMs);
  const total = durations.reduce((sum, d) => sum + d, 0);
  const subTokens = session?.subagentTokens ? fmtTokens(session.subagentTokens) : null;
  return /* @__PURE__ */ React54.createElement("dl", { className: "ho-pane-figures" }, /* @__PURE__ */ React54.createElement(Figure, { label: "Turns", value: fmtInt(stats.turns) }), /* @__PURE__ */ React54.createElement(
    Figure,
    {
      label: "Tokens",
      value: stats.tokens != null ? fmtInt(stats.tokens) : null,
      sub: subTokens ? `incl. ${subTokens} subagent` : stats.tokens == null ? "not recorded" : null
    }
  ), /* @__PURE__ */ React54.createElement(Figure, { label: "Cost", value: stats.cost != null ? fmtCost(stats.cost) : null, sub: stats.cost == null ? "no pricing data" : null }), /* @__PURE__ */ React54.createElement(Figure, { label: "Tool calls", value: session?.toolCalls != null ? fmtInt(session.toolCalls) : null }), /* @__PURE__ */ React54.createElement(Figure, { label: "Errors", value: fmtInt(stats.errors), sub: stats.errors ? `turn${stats.errors === 1 ? "" : "s"} failed` : null, bad: stats.errors > 0 }), /* @__PURE__ */ React54.createElement(Figure, { label: "Time", value: fmtDurationMs(total), sub: `${fmtDurationMs(total / rows.length)} per turn` }));
}

// src/desktop/surfaces/pane.tsx
var LOOKBACK_HOURS = 168;
var TURNS = 200;
var SESSIONS = 50;
var absent2 = atom5(null);
function useFocusedSession() {
  return useValue21(host6.state?.focusedStoredSessionId ?? absent2);
}
function useSessionTurns2(session, enabled) {
  const scope = useScope();
  return useQuery10({
    queryKey: [...scope, "pane-turns", session, LOOKBACK_HOURS, TURNS],
    queryFn: async () => {
      const traces = await client.liveSessionTurns({ ...DEFAULT_FILTERS, lookback: LOOKBACK_HOURS }, session, TURNS);
      return traces.map(rowFromLive).sort((a, b) => b.startNs - a.startNs);
    },
    enabled: enabled && !!session,
    refetchInterval: usePollMs(),
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous
  });
}
function useSessionRow(session, enabled) {
  const scope = useScope();
  const pollMs = usePollMs();
  const q = useQuery10({
    queryKey: [...scope, "pane-sessions", LOOKBACK_HOURS, SESSIONS],
    queryFn: () => client.liveSessions(LOOKBACK_HOURS, SESSIONS),
    enabled: enabled && !!session,
    refetchInterval: pollMs && Math.max(pollMs, 1e4),
    staleTime: 0,
    retry: 1,
    placeholderData: (previous) => previous
  });
  const rows = q.data?.sessions || [];
  return rows.find((r) => r.session === session) || null;
}
function pickLiveRow(rows, watchedId) {
  return rows.find((r) => r.partial) || rows.find((r) => r.traceId === watchedId) || rows[0];
}
function SessionPane() {
  const session = useFocusedSession();
  const status2 = useLiveStatus();
  const storeOn = status2.data?.live === true;
  const turns = useSessionTurns2(session, storeOn);
  const sessionRow = useSessionRow(session, storeOn);
  const mcpPrefs = useValue21($prefs);
  const { paneView = "summary" } = mcpPrefs;
  const watched = React55.useRef({ session: null, traceId: null });
  const liveRow = (rows) => {
    if (watched.current.session !== session) watched.current = { session, traceId: null };
    const row = pickLiveRow(rows, watched.current.traceId);
    if (row.partial) watched.current.traceId = row.traceId;
    return row;
  };
  return /* @__PURE__ */ React55.createElement("div", { className: "ho-pane" }, body());
  function body() {
    if (status2.isError) {
      return /* @__PURE__ */ React55.createElement(Blank, { title: "The OpenTelemetry plugin API is not reachable" }, "The Desktop half is loaded but the Python half is not answering. List ", /* @__PURE__ */ React55.createElement("span", { className: "ho-mono" }, "hermes_otel"), " under", " ", /* @__PURE__ */ React55.createElement("span", { className: "ho-mono" }, "plugins.enabled"), " in config.yaml, then restart the gateway.");
    }
    if (status2.data?.live === false) {
      return /* @__PURE__ */ React55.createElement(Blank, { title: "The local store is off" }, status2.data.reason || "Set local_store.enabled: true in hermes_otel.yaml (it is on by default), then run a turn.");
    }
    if (!session) return /* @__PURE__ */ React55.createElement(Blank, { title: "No turns yet" }, "Send a message: this chat's turns will appear here.");
    if (status2.isLoading || turns.isLoading) return /* @__PURE__ */ React55.createElement(Busy, null);
    const error = fault(turns.error);
    const all = turns.data || [];
    const rows = all.filter((t) => !hidesMcp(mcpPrefs, t.rootName, t.error));
    const open = (row) => revealTrace(row.traceId, LOCAL);
    return /* @__PURE__ */ React55.createElement(React55.Fragment, null, /* @__PURE__ */ React55.createElement(PaneHeader, { session, rows }), /* @__PURE__ */ React55.createElement("div", { className: "ho-pane-switch" }, /* @__PURE__ */ React55.createElement(
      SegmentedControl12,
      {
        options: [
          { id: "summary", label: "Summary" },
          { id: "live", label: "Live trace" }
        ],
        value: paneView,
        onChange: (id) => setPref("paneView", id),
        sizing: "content",
        "aria-label": "What the pane shows"
      }
    )), error ? /* @__PURE__ */ React55.createElement(Fault, { error, onRetry: () => void turns.refetch() }) : null, rows.length === 0 ? error ? null : /* @__PURE__ */ React55.createElement(Blank, { title: "No turns yet" }, "Send a message: this chat's turns will appear here.") : paneView === "live" ? /* @__PURE__ */ React55.createElement(LiveTurn, { key: liveRow(rows).traceId, row: liveRow(rows) }) : /* @__PURE__ */ React55.createElement(React55.Fragment, null, /* @__PURE__ */ React55.createElement(SessionTotals, { rows, session: sessionRow }), /* @__PURE__ */ React55.createElement(TurnChart, { rows, onOpen: open }), /* @__PURE__ */ React55.createElement("div", { className: "ho-pane-label ho-pane-turns-label" }, "Turns, newest first"), /* @__PURE__ */ React55.createElement("div", { className: "ho-rows" }, rows.map((row) => /* @__PURE__ */ React55.createElement(TurnRow, { key: row.traceId, row, compact: true, onOpen: open }))), /* @__PURE__ */ React55.createElement("div", { className: "ho-pane-foot" }, all.length >= TURNS ? `The newest ${TURNS} turns of the last 7 days. ` : "The last 7 days. ", "Turns from before a context compression carry the chat's earlier id and are not listed.")));
  }
}

// src/desktop/surfaces/chat-link.tsx
import * as React56 from "react";
import { Codicon as Codicon10, useValue as useValue22 } from "@hermes/plugin-sdk";
var LINK_DIRECTIVE = "otel";
var LINK_VIEWS = ["live", "traces", "sessions", "metrics", "logs"];
var clean = (v, max = 160) => typeof v === "string" ? v.trim().slice(0, max) : "";
function parseRange(value2) {
  const m = /^(\d+(?:\.\d+)?)\s*([mhd]?)$/i.exec(clean(value2, 12));
  if (!m) return null;
  const hours = Number(m[1]) * { m: 1 / 60, h: 1, d: 24 }[m[2].toLowerCase() || "h"];
  return hours >= MIN_RANGE_HOURS && hours <= MAX_RANGE_HOURS ? hours : null;
}
function parseLink(attrs) {
  const trace = /^[0-9a-f]{16,64}$/i.test(clean(attrs.trace)) ? clean(attrs.trace).toLowerCase() : "";
  const session = clean(attrs.session);
  const asked = clean(attrs.view).toLowerCase();
  const view = LINK_VIEWS.includes(asked) ? asked : session && !trace ? "sessions" : "traces";
  const status2 = clean(attrs.status).toLowerCase();
  const level = clean(attrs.level).toLowerCase();
  return {
    view,
    hours: parseRange(attrs.range),
    status: status2 === "ok" || status2 === "error" ? status2 : "",
    tool: clean(attrs.tool, 80),
    model: clean(attrs.model, 80),
    text: clean(attrs.text, 120),
    session,
    trace,
    level: level && LOG_LEVELS.find((l) => l.label.toLowerCase().startsWith(level.slice(0, 4)))?.value || "",
    full: /^(true|1|yes)$/i.test(clean(attrs.full)),
    label: clean(attrs.label, 80)
  };
}
function describeLink(link) {
  if (link.trace) return `Trace ${link.trace.slice(0, 8)}${link.full ? " \xB7 full screen" : ""}`;
  const parts2 = [VIEWS.find((v) => v.id === link.view).label];
  const filtered = link.view === "traces" || link.view === "logs";
  if (link.view === "traces" && link.status) parts2.push(link.status === "error" ? "errors" : "ok only");
  if (link.view === "traces" && link.tool) parts2.push(`tool ${link.tool}`);
  if (link.view === "traces" && link.model) parts2.push(`model ${link.model}`);
  if (link.view === "logs" && link.level) parts2.push(LOG_LEVELS.find((l) => l.value === link.level).label.split(" ")[0]);
  if (filtered && link.text) parts2.push(`"${link.text}"`);
  if (link.session) parts2.push(`session ${link.session.slice(0, 12)}`);
  if (link.hours != null) parts2.push(`last ${lookbackLabel(link.hours)}`);
  return parts2.join(" \xB7 ");
}
function openLink(link) {
  followChat();
  if (link.hours != null) setRange(link.hours);
  const lookback = $range.get();
  if (link.trace) {
    revealTrace(link.trace);
    $fullScreen.set(link.full);
    return;
  }
  if (link.view === "sessions" && link.session) return revealSession(link.session);
  if (link.view === "traces") {
    $traceFilters.set({ ...DEFAULT_FILTERS, lookback, status: link.status, tool: link.tool, model: link.model, text: link.text, session: link.session });
  }
  if (link.view === "logs") {
    $logFilters.set({ ...DEFAULT_LOG_FILTERS, lookback, minLevel: link.level || DEFAULT_LOG_FILTERS.minLevel, text: link.text, session: link.session });
  }
  showView(link.view);
  openPage();
}
function ChatLinkButton({ attrs, source }) {
  const { chatLinks } = useValue22($prefs);
  const link = parseLink(attrs || {});
  if (!chatLinks) return /* @__PURE__ */ React56.createElement("span", { className: "ho-chat-link-off" }, source);
  const what = describeLink(link);
  return /* @__PURE__ */ React56.createElement("button", { type: "button", className: "ho-chat-link", title: `Open OpenTelemetry: ${what}`, onClick: () => openLink(link) }, /* @__PURE__ */ React56.createElement(Codicon10, { name: "broadcast" }), /* @__PURE__ */ React56.createElement("span", { className: "ho-chat-link-label" }, link.label || what), link.label ? /* @__PURE__ */ React56.createElement("span", { className: "ho-chat-link-what" }, what) : null, /* @__PURE__ */ React56.createElement(Codicon10, { name: "arrow-right" }));
}

// src/desktop/surfaces/settings.tsx
import * as React58 from "react";
import { Button as Button13, KEYBINDS_AREA as KEYBINDS_AREA2, KbdGroup, ListRow, PALETTE_AREA as PALETTE_AREA2, SegmentedControl as SegmentedControl13, ToggleRow, useValue as useValue24 } from "@hermes/plugin-sdk";

// src/desktop/surfaces/parts-map.tsx
import * as React57 from "react";
import { Codicon as Codicon11, Switch as Switch7, cn as cn25, useValue as useValue23 } from "@hermes/plugin-sdk";
var PARTS = [
  { id: "nav", name: "Sidebar entry", what: "Opens the page. Desktop's own sidebar settings can hide or move it." },
  {
    id: "link",
    name: "Buttons in chat",
    what: "The agent can put a button in its answer that opens the page on a view with filters applied.",
    pref: "chatLinks"
  },
  { id: "pane", name: "Telemetry pane", what: "The turns of the chat beside it.", pref: "chatPane" },
  { id: "status", name: "Status-bar item", what: "Turns and failures in the last hour.", pref: "statusItem" },
  {
    id: "agent",
    name: "Agent menu",
    what: "Off: the page names the agent of the chat in focus. On: the name is a menu, so the page can be pinned to any agent. It uses parts of Desktop that plugins have no official access to yet, so a Desktop update may break it.",
    pref: "agentPicker"
  }
];
function PartsMap() {
  const prefs = useValue23($prefs);
  const [active, setActive] = React57.useState(null);
  const isOn = (p) => p.pref ? prefs[p.pref] !== false : true;
  const toggle = (p) => p.pref && setPref(p.pref, !isOn(p));
  const part = (id, className, children) => {
    const p = PARTS.find((x) => x.id === id);
    return /* @__PURE__ */ React57.createElement(
      "button",
      {
        type: "button",
        className: cn25("ho-map-part", className, isOn(p) ? "ho-map-on" : "ho-map-off", active === id && "ho-map-active"),
        "aria-label": `${p.name}: ${isOn(p) ? "on" : "off"}`,
        "aria-pressed": isOn(p),
        disabled: !p.pref,
        title: p.name,
        onMouseEnter: () => setActive(id),
        onMouseLeave: () => setActive(null),
        onFocus: () => setActive(id),
        onBlur: () => setActive(null),
        onClick: () => toggle(p)
      },
      children
    );
  };
  const sidebar = /* @__PURE__ */ React57.createElement("div", { className: "ho-map-side" }, /* @__PURE__ */ React57.createElement("i", null), /* @__PURE__ */ React57.createElement("i", null), /* @__PURE__ */ React57.createElement("i", null), part("nav", "ho-map-nav"));
  return /* @__PURE__ */ React57.createElement("div", { className: "ho-map" }, /* @__PURE__ */ React57.createElement("div", { className: "ho-map-windows", "aria-label": "Where the plugin's parts are in Hermes Desktop" }, /* @__PURE__ */ React57.createElement("figure", { className: "ho-map-window" }, /* @__PURE__ */ React57.createElement("div", { className: "ho-map-frame" }, sidebar, /* @__PURE__ */ React57.createElement("div", { className: "ho-map-main" }, /* @__PURE__ */ React57.createElement("i", { className: "ho-map-line ho-map-user" }), /* @__PURE__ */ React57.createElement("i", { className: "ho-map-line" }), /* @__PURE__ */ React57.createElement("i", { className: "ho-map-line ho-map-short" }), part("link", "ho-map-link", /* @__PURE__ */ React57.createElement(Codicon11, { name: "broadcast" }))), part("pane", "ho-map-pane"), /* @__PURE__ */ React57.createElement("div", { className: "ho-map-bar" }, part("status", "ho-map-status"))), /* @__PURE__ */ React57.createElement("figcaption", null, "In a chat")), /* @__PURE__ */ React57.createElement("figure", { className: "ho-map-window" }, /* @__PURE__ */ React57.createElement("div", { className: "ho-map-frame" }, sidebar, /* @__PURE__ */ React57.createElement("div", { className: "ho-map-main" }, /* @__PURE__ */ React57.createElement("div", { className: "ho-map-head" }, /* @__PURE__ */ React57.createElement("i", { className: "ho-map-title" }), part("agent", "ho-map-agent")), /* @__PURE__ */ React57.createElement("i", { className: "ho-map-tabs" }), /* @__PURE__ */ React57.createElement("i", { className: "ho-map-line" }), /* @__PURE__ */ React57.createElement("i", { className: "ho-map-line" }), /* @__PURE__ */ React57.createElement("i", { className: "ho-map-line ho-map-short" })), /* @__PURE__ */ React57.createElement("div", { className: "ho-map-bar" }, part("status", "ho-map-status"))), /* @__PURE__ */ React57.createElement("figcaption", null, "On the OpenTelemetry page"))), /* @__PURE__ */ React57.createElement("ul", { className: "ho-map-list" }, PARTS.map((p) => /* @__PURE__ */ React57.createElement(
    "li",
    {
      key: p.id,
      className: cn25("ho-map-row", active === p.id && "ho-map-active"),
      onMouseEnter: () => setActive(p.id),
      onMouseLeave: () => setActive(null)
    },
    /* @__PURE__ */ React57.createElement("span", { className: cn25("ho-map-key", isOn(p) ? "ho-map-on" : "ho-map-off"), "aria-hidden": "true" }),
    /* @__PURE__ */ React57.createElement("span", { className: "ho-map-text" }, /* @__PURE__ */ React57.createElement("span", { className: "ho-map-name" }, p.name), /* @__PURE__ */ React57.createElement("span", { className: "ho-map-what" }, p.what)),
    p.pref ? /* @__PURE__ */ React57.createElement(Switch7, { checked: isOn(p), onCheckedChange: (on) => setPref(p.pref, on), "aria-label": p.name }) : /* @__PURE__ */ React57.createElement("span", { className: "ho-map-always" }, "always on")
  ))));
}

// src/desktop/surfaces/settings.tsx
var MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
var KEY_NAMES = MAC ? { mod: "\u2318", alt: "\u2325", shift: "\u21E7", ctrl: "\u2303" } : { mod: "Ctrl", alt: "Alt", shift: "Shift", ctrl: "Ctrl" };
function comboKeys(combo) {
  return combo.split("+").map((k) => KEY_NAMES[k] ?? k.toUpperCase());
}
function shortcutsOf() {
  const all = commands();
  const key = all.find((c) => c.area === KEYBINDS_AREA2)?.data;
  const palette = all.filter((c) => c.area === PALETTE_AREA2).map((c) => c.data);
  return { key, palette };
}
var START_OPTIONS = [{ value: "last", label: "The last view shown" }, ...VIEWS.map((v) => ({ value: v.id, label: v.label }))];
function Preferences() {
  const prefs = useValue24($prefs);
  const { key, palette } = shortcutsOf();
  const isDefault = Object.keys(DEFAULT_PREFS).every((k) => prefs[k] === DEFAULT_PREFS[k]);
  return /* @__PURE__ */ React58.createElement("div", { className: "ho-settings" }, /* @__PURE__ */ React58.createElement(Section, { title: "Where the plugin shows up" }, /* @__PURE__ */ React58.createElement(PartsMap, null), prefs.agentPicker ? /* @__PURE__ */ React58.createElement(
    ListRow,
    {
      title: "Pinned agent label",
      description: "What the page header shows beside the agent's name while the page is pinned to an agent.",
      action: /* @__PURE__ */ React58.createElement(
        SegmentedControl13,
        {
          options: [
            { id: "name", label: "Name only" },
            { id: "icon", label: "Pin icon" },
            { id: "words", label: "Words" }
          ],
          value: prefs.agentLabel,
          onChange: (id) => setPref("agentLabel", id),
          sizing: "content"
        }
      )
    }
  ) : null), /* @__PURE__ */ React58.createElement(Section, { title: "Views" }, /* @__PURE__ */ React58.createElement(
    ListRow,
    {
      title: "Refresh every",
      description: "How often the live views ask for new data. Pausing from the page header stops it.",
      action: /* @__PURE__ */ React58.createElement(
        SegmentedControl13,
        {
          options: POLL_CHOICES.map((n) => ({ id: String(n), label: `${n} s` })),
          value: String(prefs.pollSeconds),
          onChange: (id) => setPref("pollSeconds", Number(id)),
          sizing: "content"
        }
      )
    }
  ), /* @__PURE__ */ React58.createElement(
    ListRow,
    {
      title: "Open on",
      description: "The view the page shows when it opens.",
      action: /* @__PURE__ */ React58.createElement(Pick, { value: prefs.startView, onChange: (v) => setPref("startView", v), options: START_OPTIONS, label: "Open on", width: 180 })
    }
  ), /* @__PURE__ */ React58.createElement(
    ListRow,
    {
      title: "Span rows",
      description: "Dense rows are shorter, so more of a long trace fits without scrolling. A trace with many spans also offers this above its rows.",
      action: /* @__PURE__ */ React58.createElement(
        SegmentedControl13,
        {
          options: [
            { id: "regular", label: "Regular" },
            { id: "dense", label: "Dense" }
          ],
          value: prefs.rowDensity ?? "regular",
          onChange: (id) => setPref("rowDensity", id),
          sizing: "content"
        }
      )
    }
  ), /* @__PURE__ */ React58.createElement(
    ListRow,
    {
      title: "Context chart",
      description: "A light line down a trace's spans that shows the context growing through the turn: further right is larger, on the axis along the bottom.",
      action: /* @__PURE__ */ React58.createElement(
        SegmentedControl13,
        {
          options: [
            { id: "k", label: "Thousands" },
            { id: "tokens", label: "Exact tokens" },
            { id: "off", label: "Off" }
          ],
          value: prefs.contextChart,
          onChange: (id) => setPref("contextChart", id),
          sizing: "content"
        }
      )
    }
  ), /* @__PURE__ */ React58.createElement(
    ToggleRow,
    {
      label: "Show MCP connection traffic",
      description: "Between turns Hermes pings its MCP servers, repeats the handshake when it reconnects and lists their tools. These are hidden from the turn lists unless this is on.",
      checked: prefs.showPings,
      onChange: (on) => setPref("showPings", on)
    }
  ), /* @__PURE__ */ React58.createElement(
    ToggleRow,
    {
      label: "Hide failed MCP connection traffic too",
      description: "A server that does not speak the newer MCP protocol fails one handshake step on every reconnect, so failures can fill the lists. On: no MCP connection traffic is listed at all. Off: a failed one stays in the lists.",
      checked: prefs.hideFailedMcp ?? true,
      onChange: (on) => setPref("hideFailedMcp", on)
    }
  )), /* @__PURE__ */ React58.createElement(Section, { title: "Shortcut and commands" }, key ? /* @__PURE__ */ React58.createElement(ListRow, { title: key.label, description: "Default shortcut.", action: /* @__PURE__ */ React58.createElement(KbdGroup, { keys: comboKeys(key.defaults[0]), size: "sm" }) }) : null, /* @__PURE__ */ React58.createElement("ul", { className: "ho-settings-commands" }, palette.map((c) => /* @__PURE__ */ React58.createElement("li", { key: c.id }, c.label)))), /* @__PURE__ */ React58.createElement("div", { className: "ho-settings-actions" }, /* @__PURE__ */ React58.createElement(Button13, { variant: "default", size: "sm", onClick: openPage }, "Open OpenTelemetry"), /* @__PURE__ */ React58.createElement(Button13, { variant: "outline", size: "sm", disabled: isDefault, onClick: () => $prefs.set(DEFAULT_PREFS) }, "Reset to defaults")));
}
function BackendsPage() {
  const { report, loading, error, refetch } = useSettingsReport(false);
  const info = useSourceInfo();
  const backends = reportBackends(report);
  return /* @__PURE__ */ React58.createElement("div", { className: "ho-settings" }, loading ? /* @__PURE__ */ React58.createElement(Busy, null) : null, error ? /* @__PURE__ */ React58.createElement(Fault, { error, onRetry: () => void refetch(), compact: true }) : null, report && !backends.length ? /* @__PURE__ */ React58.createElement(Blank, { title: "No backends configured" }, "Telemetry stays in the local store on this machine.") : null, backends.length ? /* @__PURE__ */ React58.createElement(BackendList2, { backends, infos: info.backends, source: info.source, onUse: info.setSource, compact: true }) : null, /* @__PURE__ */ React58.createElement("div", { className: "ho-settings-actions" }, /* @__PURE__ */ React58.createElement(Button13, { variant: "outline", size: "sm", onClick: () => goTo("setup") }, "Open the Setup view")));
}
function AboutPage() {
  const { report, error } = useSettingsReport(false);
  return /* @__PURE__ */ React58.createElement("div", { className: "ho-settings" }, /* @__PURE__ */ React58.createElement("p", { className: "ho-setup-para" }, "hermes-otel is an OpenTelemetry plugin for Hermes Agent: it exports traces, metrics and logs of every turn to the backends you configure. This part of it shows that telemetry inside Hermes Desktop, from the plugin's local store or a backend it can query."), error ? /* @__PURE__ */ React58.createElement(Fault, { error, compact: true }) : null, report ? /* @__PURE__ */ React58.createElement(
    Facts,
    {
      items: [
        { label: "Version", value: report.process.plugin_version ? `hermes-otel ${report.process.plugin_version}` : null },
        { label: "Config file", value: /* @__PURE__ */ React58.createElement(Copyable, { value: editablePath(report.config), label: "Copy the config file path" }) }
      ]
    }
  ) : null, /* @__PURE__ */ React58.createElement("div", { className: "ho-settings-actions" }, /* @__PURE__ */ React58.createElement(ExternalLink, { href: `${DOCS_BASE}/` }, "Documentation"), /* @__PURE__ */ React58.createElement(ExternalLink, { href: REPO_URL }, "GitHub repository")));
}
function registerSettings(ctx2) {
  ctx2.registerSettingsPage?.({
    id: "settings",
    title: "OpenTelemetry",
    icon: "broadcast",
    order: 60,
    render: () => /* @__PURE__ */ React58.createElement(Preferences, null),
    children: [
      { id: "backends", title: "Backends", render: () => /* @__PURE__ */ React58.createElement(BackendsPage, null) },
      { id: "about", title: "About", render: () => /* @__PURE__ */ React58.createElement(AboutPage, null) }
    ]
  });
}

// src/desktop/surfaces/statusbar.tsx
import * as React59 from "react";
import { Tip as Tip9, useValue as useValue25 } from "@hermes/plugin-sdk";
function StatusItem() {
  const { statusItem } = useValue25($prefs);
  return statusItem ? /* @__PURE__ */ React59.createElement(StatusChip, null) : null;
}
function StatusTip({
  stats,
  count: count2,
  capped,
  running,
  spans
}) {
  const tokens = fmtTokens(stats.tokens);
  return /* @__PURE__ */ React59.createElement("div", { className: "ho-status-tip" }, /* @__PURE__ */ React59.createElement("div", null, "Last hour: ", count2, " turn", stats.turns === 1 && !capped ? "" : "s", capped ? ` (figures over the newest ${RECENT_TURNS})` : ""), /* @__PURE__ */ React59.createElement("div", null, fmtInt(stats.errors), " failed \xB7 ", tokens ? `${tokens} tokens` : "tokens not recorded", " \xB7 ", stats.cost != null ? fmtCost(stats.cost) : "no pricing data"), spans != null ? /* @__PURE__ */ React59.createElement("div", null, fmtInt(spans), " spans in the local store") : null, /* @__PURE__ */ React59.createElement("div", null, running ? "A turn is running. " : "", "Click to open OpenTelemetry."));
}
function StatusChip() {
  const status2 = useLiveStatus();
  const storeOn = status2.data?.live === true;
  const turns = useRecentTurns(storeOn);
  const mcpPrefs = useValue25($prefs);
  if (!storeOn || status2.isError || !turns.data) return null;
  const all = turns.data;
  const rows = all.filter((t) => !hidesMcp(mcpPrefs, t.rootName, t.error));
  const stats = deriveStats(rows);
  const running = rows.some((r) => r.partial);
  const capped = all.length >= RECENT_TURNS;
  const count2 = `${fmtInt(stats.turns)}${capped ? "+" : ""}`;
  return /* @__PURE__ */ React59.createElement(Tip9, { label: /* @__PURE__ */ React59.createElement(StatusTip, { stats, count: count2, capped, running, spans: status2.data.spans ?? null }) }, /* @__PURE__ */ React59.createElement(
    "button",
    {
      type: "button",
      className: "ho-status",
      "aria-label": running ? "OpenTelemetry: a turn is running" : `OpenTelemetry: ${count2} turns in the last hour, ${stats.errors} failed`,
      onClick: openPage
    },
    /* @__PURE__ */ React59.createElement(StateDot, { state: running ? "running" : stats.errors ? "error" : "ok" }),
    running ? /* @__PURE__ */ React59.createElement("span", null, "running") : /* @__PURE__ */ React59.createElement(React59.Fragment, null, /* @__PURE__ */ React59.createElement("span", { className: "ho-num" }, count2, " turn", stats.turns === 1 && !capped ? "" : "s"), stats.errors ? /* @__PURE__ */ React59.createElement("span", { className: "ho-num ho-status-bad" }, fmtInt(stats.errors), " failed") : null)
  ));
}

// src/desktop/plugin.tsx
function injectStyles(ctx2) {
  document.getElementById(STYLE_ID)?.remove();
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
  ctx2.onDispose?.(() => style.remove());
}
var PANE_PLACEMENT = { placement: "right", minWidth: "21rem", dock: { pane: "portal-overview", pos: "center" } };
var plugin_default = {
  id: PLUGIN_ID,
  name: "OpenTelemetry",
  description: "Traces, sessions, metrics and logs of your Hermes agents, from the hermes-otel plugin.",
  register(ctx2) {
    bind(ctx2);
    injectStyles(ctx2);
    ctx2.registerMany([
      { id: "page", area: ROUTES_AREA, title: "OpenTelemetry", data: { path: ROUTE }, render: () => /* @__PURE__ */ React60.createElement(Page, null) },
      { id: "nav", area: SIDEBAR_NAV_AREA, order: 60, data: { path: ROUTE, label: "OpenTelemetry", codicon: "broadcast" } },
      { id: "status", area: STATUSBAR_AREAS.right, order: 85, render: () => /* @__PURE__ */ React60.createElement(StatusItem, null) },
      ...commands()
    ]);
    if (TRANSCRIPT_DIRECTIVE_AREA && typeof ctx2.register === "function") {
      ctx2.register({
        id: "chat-link",
        area: TRANSCRIPT_DIRECTIVE_AREA,
        data: { name: LINK_DIRECTIVE, render: (props) => /* @__PURE__ */ React60.createElement(ChatLinkButton, { attrs: props.attrs, source: props.source }) }
      });
    }
    if (typeof ctx2.register === "function") {
      managePane(() => ctx2.register({ id: PANE_ID, area: PANES_AREA, title: "Telemetry", data: PANE_PLACEMENT, render: () => /* @__PURE__ */ React60.createElement(SessionPane, null) }));
      const stop = $prefs.subscribe((p) => setPaneWanted(p.chatPane !== false));
      ctx2.onDispose?.(() => {
        stop?.();
        resetPane();
      });
    } else {
      ctx2.registerMany([{ id: PANE_ID, area: PANES_AREA, title: "Telemetry", data: PANE_PLACEMENT, render: () => /* @__PURE__ */ React60.createElement(SessionPane, null) }]);
    }
    registerSettings(ctx2);
  }
};
export {
  plugin_default as default
};
