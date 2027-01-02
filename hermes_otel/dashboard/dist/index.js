/* hermes-otel dashboard — built from dashboard-ui/src (esbuild). Edit the TSX, not this file. */
"use strict";
(() => {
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
  var TIME_FMT = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  };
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
  function localTimezone() {
    try {
      return Intl.DateTimeFormat(void 0, TIME_FMT).resolvedOptions().timeZone || "";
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
    const num = Number(n);
    if (num >= 1e4) return `${(num / 1e3).toFixed(num >= 1e5 ? 0 : 1)}k`;
    return num.toLocaleString("en-US");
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
    const str = (typeof s2 === "string" ? s2 : String(s2)).replace(/\s+/g, " ").trim();
    if (!str) return null;
    return str.length <= max ? str : str.slice(0, max - 1) + "\u2026";
  }
  function kindOf(name, attrs) {
    var _a;
    const a = attrs || {};
    const override = a[KIND_OVERRIDE_ATTR];
    if (typeof override === "string" && KIND_OVERRIDES.includes(override)) return override;
    const n = (name || "").toLowerCase();
    for (const rule of KIND_RULES) {
      if (rule.exact.includes(n) || rule.prefixes.some((p) => n.startsWith(p))) return rule.kind;
    }
    const oi = String((_a = a[OPENINFERENCE_KIND_ATTR]) != null ? _a : "").toUpperCase();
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
    const priority = (s2) => {
      var _a;
      return (_a = order[kindOf(s2.name || "")]) != null ? _a : 3;
    };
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
  var isHelperCall = (s2) => {
    var _a;
    return String((_a = s2._attrs["hermes.call_role"]) != null ? _a : "").startsWith("auxiliary");
  };
  function betweenAttempts(kids) {
    var _a;
    const retried = kids.filter((k) => k.name === SPAN_LOGICAL_CALL && k.children.filter((c) => kindOf(c.name, c._attrs) === "api").length > 1);
    if (!retried.length) return kids;
    const home = /* @__PURE__ */ new Map();
    const rest = [];
    for (const k of kids) {
      const into = isHelperCall(k) ? retried.find((r) => {
        const attempts = r.children.filter((c) => kindOf(c.name, c._attrs) === "api");
        return attempts.some((a, i) => i + 1 < attempts.length && k.startNs >= a.endNs && k.endNs > 0 && k.endNs <= attempts[i + 1].startNs);
      }) : void 0;
      if (into) home.set(into, [...(_a = home.get(into)) != null ? _a : [], k]);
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
    var _a;
    if (!status2) return null;
    const code = (_a = status2.code) != null ? _a : status2.statusCode;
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
  function findRoot(spans) {
    const ids = new Set(spans.map((s2) => {
      var _a;
      return (_a = s2.span_id) != null ? _a : s2.spanId;
    }));
    return spans.find((s2) => {
      var _a, _b;
      return !((_a = s2.parent_span_id) != null ? _a : s2.parentSpanId) || !ids.has((_b = s2.parent_span_id) != null ? _b : s2.parentSpanId);
    }) || null;
  }
  function rowFromLive(t) {
    var _a;
    return {
      traceId: String(t.traceId),
      rootName: t.rootName,
      rootKind: t.rootKind || kindOf(t.rootName),
      service: t.service || null,
      startNs: t.startNs,
      endNs: t.endNs || t.startNs,
      durationMs: t.durationMs,
      spanCount: (_a = t.spanCount) != null ? _a : null,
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
      const row = by[sid] || (by[sid] = {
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
      });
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
      (groups[prefix] || (groups[prefix] = { prefix, entries: [] })).entries.push({ key, value: attrs[key], aliases: alias[key] || [] });
    }
    const order = ["hermes", "gen_ai", "llm", "tool", "input", "output", "session", "openinference"];
    return Object.values(groups).sort((a, b) => {
      const ia = order.indexOf(a.prefix);
      const ib = order.indexOf(b.prefix);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.prefix.localeCompare(b.prefix);
    });
  }
  function headerFacts(root, spans = []) {
    var _a;
    const a = root || {};
    const num = (...keys) => attrNum(a, ...keys);
    let totalTokens = rollup(num("gen_ai.usage.total_tokens", "llm.token_count.total"));
    let inputTokens = rollup(num("gen_ai.usage.input_tokens", "llm.token_count.prompt"));
    let outputTokens = rollup(num("gen_ai.usage.output_tokens", "llm.token_count.completion"));
    if (totalTokens == null) {
      const t = sumApiSpans(spans, "gen_ai.usage.total_tokens", "llm.token_count.total");
      if (t != null) {
        totalTokens = t;
        inputTokens = inputTokens != null ? inputTokens : sumApiSpans(spans, "gen_ai.usage.input_tokens", "llm.token_count.prompt");
        outputTokens = outputTokens != null ? outputTokens : sumApiSpans(spans, "gen_ai.usage.output_tokens", "llm.token_count.completion");
      } else {
        totalTokens = num("gen_ai.usage.total_tokens", "llm.token_count.total");
      }
    }
    const costUnknown = a["hermes.cost.status"] != null && num("hermes.cost.usage") == null;
    const cost = costUnknown ? null : (_a = num("hermes.cost.usage")) != null ? _a : sumApiSpans(spans, "hermes.cost.usage");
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
      reasoningTokens: num("gen_ai.usage.reasoning.output_tokens", "llm.token_count.completion_details.reasoning"),
      cacheReadTokens: num("gen_ai.usage.cache_read.input_tokens", "gen_ai.usage.cache_read_input_tokens", "llm.token_count.prompt_details.cache_read"),
      totalTokens,
      cost,
      costUnknown,
      tools,
      exitReason: a["hermes.turn.exit_reason"] || null,
      finalStatus: a["hermes.turn.final_status"] || null,
      session: a["hermes.session_id"] || a["session.id"] || a["session_id"] || null,
      turn: num("hermes.turn.number"),
      platform: a["hermes.platform"] || null,
      images: num("hermes.turn.image_count")
    };
  }
  function topLevelSubagents(spans) {
    const subs = spans.filter((s2) => kindOf(s2.name || "", s2.attributes) === "subagent");
    const children = new Set(
      subs.map((s2) => {
        var _a;
        return (_a = s2.attributes) == null ? void 0 : _a["hermes.subagent.child_session_id"];
      }).filter((v) => v != null && v !== "").map(String)
    );
    return subs.filter((s2) => {
      var _a, _b;
      return !children.has(String((_b = (_a = s2.attributes) == null ? void 0 : _a["hermes.subagent.parent_session_id"]) != null ? _b : ""));
    });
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
    var _a, _b;
    return String((_b = (_a = l.id) != null ? _a : l.seq) != null ? _b : `${l.time_unix_nano || 0}:${l.logger || ""}:${index}`);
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
    const lo = startNs != null ? startNs : times.length ? Math.min(...times) : 0;
    const hi = endNs != null ? endNs : times.length ? Math.max(...times) : 0;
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
    var _a;
    const a = attrs || {};
    const file = a["code.file.path"] || a["code.filepath"];
    if (!file) return null;
    const line = (_a = a["code.line.number"]) != null ? _a : a["code.lineno"];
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
  function traceFiltersFromNav(nav) {
    const lookback = Number(nav.lookback);
    const status2 = nav.status === "ok" || nav.status === "error" ? nav.status : "";
    return {
      lookback: lookback > 0 ? lookback : nav.session || nav.trace ? 168 : DEFAULT_FILTERS.lookback,
      status: status2,
      kind: nav.kind && KINDS.includes(nav.kind) ? nav.kind : "",
      tool: nav.tool || "",
      model: nav.model || "",
      session: nav.session || "",
      minDurationMs: nav.mindur && /^\d+$/.test(nav.mindur) ? nav.mindur : "",
      text: nav.text || "",
      traceId: "",
      q: nav.q || "",
      service: nav.service || "",
      rootsOnly: nav.roots !== "0"
    };
  }
  function navFromTraceFilters(f) {
    return {
      status: f.status,
      kind: f.kind,
      tool: f.tool.trim(),
      model: f.model.trim(),
      session: f.session.trim(),
      mindur: Number(f.minDurationMs) > 0 ? String(Math.floor(Number(f.minDurationMs))) : "",
      text: f.text.trim(),
      q: f.q.trim(),
      service: f.service.trim(),
      roots: f.rootsOnly ? "" : "0",
      lookback: f.lookback !== DEFAULT_FILTERS.lookback ? String(f.lookback) : ""
    };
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
    var _a;
    if (!support) return "unknown";
    const key = FILTER_FIELD_OF[field];
    const v = support[key];
    if (field === "status" && v === void 0) return (_a = support["status_ok"]) != null ? _a : "unknown";
    return v != null ? v : "unknown";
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
  function logFiltersFromNav(nav) {
    const lookback = Number(nav.lookback);
    return {
      minLevel: nav.level && /^\d+$/.test(nav.level) ? nav.level : DEFAULT_LOG_FILTERS.minLevel,
      logger: nav.logger || "",
      session: nav.session || "",
      traceId: nav.trace || "",
      text: nav.text || "",
      lookback: lookback > 0 ? lookback : DEFAULT_LOG_FILTERS.lookback,
      eventsOnly: nav.events === "1",
      eventName: nav.event || "",
      centerNs: nav.center && /^\d+$/.test(nav.center) ? nav.center : "",
      windowS: nav.win && /^\d+$/.test(nav.win) && Number(nav.win) > 0 ? Number(nav.win) : DEFAULT_LOG_FILTERS.windowS
    };
  }
  function navFromLogFilters(f) {
    return {
      level: Number(f.minLevel) > 0 ? f.minLevel : "",
      logger: f.logger.trim(),
      session: f.session.trim(),
      trace: f.traceId.trim(),
      text: f.text.trim(),
      lookback: f.lookback !== DEFAULT_LOG_FILTERS.lookback ? String(f.lookback) : "",
      events: f.eventsOnly ? "1" : "",
      event: f.eventName.trim(),
      center: f.centerNs || "",
      win: f.centerNs && f.windowS !== DEFAULT_LOG_FILTERS.windowS ? String(f.windowS) : ""
    };
  }
  function logPageSizeFromNav(size) {
    const n = Number(size);
    return LOG_PAGE_SIZES.includes(n) ? n : DEFAULT_LOG_PAGE;
  }
  function cursorsFromNav(before) {
    if (!before) return [];
    return before.split(",").filter((c) => /^\d+$/.test(c));
  }
  function navFromCursors(cursors) {
    return cursors.join(",");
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
  function explorerFromNav(nav) {
    const range = RANGES.find((r) => String(r.hours) === nav.range) || RANGES[1];
    return { range, instrument: nav.inst || "", groupBy: nav.group || "", agg: nav.agg && AGGS.includes(nav.agg) ? nav.agg : "sum" };
  }
  function navFromExplorer(s2) {
    return {
      range: s2.range.hours !== RANGES[1].hours ? String(s2.range.hours) : "",
      inst: s2.instrument,
      group: s2.groupBy,
      agg: s2.agg !== "sum" ? s2.agg : ""
    };
  }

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
  var EMPTY_PAGE = { rows: [], total: null, hasMore: false, nextBefore: null, ignored: [] };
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

  // src/sdk.ts
  var SDK = window.__HERMES_PLUGIN_SDK__ || {};
  var PLUGINS = window.__HERMES_PLUGINS__ || {};
  var React = SDK.React;
  var hooks = SDK.hooks || {};
  var useState = hooks.useState;
  var useEffect = hooks.useEffect;
  var useCallback = hooks.useCallback;
  var useMemo = hooks.useMemo;
  var useRef = hooks.useRef;
  var useContext = hooks.useContext || SDK.React && SDK.React.useContext;
  var createContext = hooks.createContext || SDK.React && SDK.React.createContext;
  var useTheme = SDK.useTheme;
  var C = SDK.components || {};
  var { Card, CardHeader, CardContent, Badge, Button, Input, Label, SelectOption, Checkbox } = C;
  var HostSelect = C.Select;
  function Select({ "aria-label": ariaLabel, ...props }) {
    const el = React.createElement(HostSelect, props);
    if (!ariaLabel) return el;
    return React.createElement("label", { className: "otel-select-label" }, React.createElement("span", { className: "otel-sr-only" }, ariaLabel), el);
  }
  var API = "/api/plugins/hermes_otel";
  function pageProfile() {
    try {
      return new URLSearchParams(window.location.search).get("profile") || "";
    } catch {
      return "";
    }
  }
  function withProfile(url) {
    const p = pageProfile();
    if (!p || /[?&]profile=/.test(url)) return url;
    return `${url}${url.includes("?") ? "&" : "?"}profile=${encodeURIComponent(p)}`;
  }
  var hostFetch = SDK.fetchJSON;
  var fetchJSON = hostFetch ? (url, opts) => hostFetch(withProfile(url), opts) : async () => {
    throw new Error("0: dashboard SDK unavailable");
  };
  function api(path, params) {
    return fetchJSON(`${API}${path}${queryString(params)}`);
  }
  var client = createClient(api);
  var cn = SDK.utils && SDK.utils.cn || ((...a) => a.filter(Boolean).join(" "));
  function register(name, component) {
    if (PLUGINS && typeof PLUGINS.register === "function") {
      PLUGINS.register(name, component);
    } else {
      console.error("[hermes_otel] dashboard plugin registry unavailable");
    }
  }
  var sdkOk = Boolean(SDK && SDK.React && PLUGINS && PLUGINS.register);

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
    var _a, _b;
    const msg = String((_b = (_a = e == null ? void 0 : e.message) != null ? _a : e) != null ? _b : "").trim();
    const status2 = e == null ? void 0 : e.status;
    const body = e == null ? void 0 : e.body;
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
        const parsed = JSON.parse(body != null ? body : "");
        if (parsed && typeof parsed === "object") {
          if (typeof parsed.detail === "string") detail = parsed.detail;
          else if (Array.isArray(parsed.detail)) detail = parsed.detail.map((d) => (d == null ? void 0 : d.msg) || JSON.stringify(d)).join("; ");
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

  // src/icons.tsx
  function svg(size, className, children) {
    return /* @__PURE__ */ React.createElement(
      "svg",
      {
        width: size || 16,
        height: size || 16,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        className: className || "",
        "aria-hidden": true
      },
      children
    );
  }
  var IconZap = (p) => svg(p.size, p.className, /* @__PURE__ */ React.createElement("polygon", { points: "13 2 3 14 12 14 11 22 21 10 12 10 13 2" }));
  var IconWrench = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement("path", { d: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" })
  );
  var IconTerminal = (p) => svg(p.size, p.className, [/* @__PURE__ */ React.createElement("polyline", { key: "a", points: "4 17 10 11 4 5" }), /* @__PURE__ */ React.createElement("line", { key: "b", x1: 12, x2: 20, y1: 19, y2: 19 })]);
  var IconClock = (p) => svg(p.size, p.className, [/* @__PURE__ */ React.createElement("circle", { key: "a", cx: 12, cy: 12, r: 10 }), /* @__PURE__ */ React.createElement("polyline", { key: "b", points: "12 6 12 12 16 14" })]);
  var IconActivity = (p) => svg(p.size, p.className, /* @__PURE__ */ React.createElement("polyline", { points: "22 12 18 12 15 21 9 3 6 12 2 12" }));
  var IconChevronRight = (p) => svg(p.size, p.className, /* @__PURE__ */ React.createElement("path", { d: "m9 18 6-6-6-6" }));
  var IconSparkles = (p) => svg(p.size, p.className, /* @__PURE__ */ React.createElement("path", { d: "M9.94 14.06 7 21l-2.94-6.94L-.94 12 7 9.06 9.94 3l2.94 6.06L19.94 12zM18 5l1 2.5L21.5 8 19 9l-1 2.5L17 9l-2.5-1L17 7z" }));
  var IconShield = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement("path", { d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" })
  );
  var IconUsers = (p) => svg(p.size, p.className, [
    /* @__PURE__ */ React.createElement("path", { key: "a", d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" }),
    /* @__PURE__ */ React.createElement("circle", { key: "b", cx: 9, cy: 7, r: 4 }),
    /* @__PURE__ */ React.createElement("path", { key: "c", d: "M22 21v-2a4 4 0 0 0-3-3.87" }),
    /* @__PURE__ */ React.createElement("path", { key: "d", d: "M16 3.13a4 4 0 0 1 0 7.75" })
  ]);
  var IconChart = (p) => svg(p.size, p.className, [/* @__PURE__ */ React.createElement("path", { key: "a", d: "M3 3v16a2 2 0 0 0 2 2h16" }), /* @__PURE__ */ React.createElement("path", { key: "b", d: "m19 9-5 5-4-4-3 3" })]);
  var IconList = (p) => svg(p.size, p.className, [
    /* @__PURE__ */ React.createElement("line", { key: "a", x1: 8, x2: 21, y1: 6, y2: 6 }),
    /* @__PURE__ */ React.createElement("line", { key: "b", x1: 8, x2: 21, y1: 12, y2: 12 }),
    /* @__PURE__ */ React.createElement("line", { key: "c", x1: 8, x2: 21, y1: 18, y2: 18 }),
    /* @__PURE__ */ React.createElement("line", { key: "d", x1: 3, x2: 3.01, y1: 6, y2: 6 }),
    /* @__PURE__ */ React.createElement("line", { key: "e", x1: 3, x2: 3.01, y1: 12, y2: 12 }),
    /* @__PURE__ */ React.createElement("line", { key: "f", x1: 3, x2: 3.01, y1: 18, y2: 18 })
  ]);
  var CATEGORY = {
    llm: { Icon: IconZap, color: "otel-c-llm", label: "llm" },
    tool: { Icon: IconWrench, color: "otel-c-tool", label: "tool" },
    agent: { Icon: IconTerminal, color: "otel-c-agent", label: "agent" },
    cron: { Icon: IconClock, color: "otel-c-cron", label: "cron" },
    skill: { Icon: IconSparkles, color: "otel-c-skill", label: "skill" },
    approval: { Icon: IconShield, color: "otel-c-approval", label: "approval" },
    subagent: { Icon: IconUsers, color: "otel-c-subagent", label: "subagent" },
    other: { Icon: IconActivity, color: "text-muted-foreground", label: null }
  };
  function kindIcon(kind) {
    return (CATEGORY[kind] || CATEGORY.other).Icon;
  }
  var IconSettings = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }), /* @__PURE__ */ React.createElement("circle", { cx: "12", cy: "12", r: "3" }))
  );
  var IconRefresh = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" }), /* @__PURE__ */ React.createElement("path", { d: "M21 3v5h-5" }), /* @__PURE__ */ React.createElement("path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" }), /* @__PURE__ */ React.createElement("path", { d: "M8 16H3v5" }))
  );
  var IconCopy = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2" }), /* @__PURE__ */ React.createElement("path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" }))
  );
  var IconCheck = (p) => svg(p.size, p.className, /* @__PURE__ */ React.createElement("path", { d: "M20 6 9 17l-5-5" }));
  var IconExternal = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("path", { d: "M15 3h6v6" }), /* @__PURE__ */ React.createElement("path", { d: "M10 14 21 3" }), /* @__PURE__ */ React.createElement("path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" }))
  );
  var IconDatabase = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("ellipse", { cx: "12", cy: "5", rx: "9", ry: "3" }), /* @__PURE__ */ React.createElement("path", { d: "M3 5v14a9 3 0 0 0 18 0V5" }), /* @__PURE__ */ React.createElement("path", { d: "M3 12a9 3 0 0 0 18 0" }))
  );
  var IconPause = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("rect", { x: "6", y: "4", width: "4", height: "16" }), /* @__PURE__ */ React.createElement("rect", { x: "14", y: "4", width: "4", height: "16" }))
  );
  var IconPlay = (p) => svg(p.size, p.className, /* @__PURE__ */ React.createElement("polygon", { points: "6 3 20 12 6 21 6 3" }));
  var IconSkipBack = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("polygon", { points: "19 20 9 12 19 4 19 20" }), /* @__PURE__ */ React.createElement("line", { x1: "5", x2: "5", y1: "19", y2: "5" }))
  );
  var IconArrowLeft = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("path", { d: "m12 19-7-7 7-7" }), /* @__PURE__ */ React.createElement("path", { d: "M19 12H5" }))
  );
  var IconArrowRight = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("path", { d: "M5 12h14" }), /* @__PURE__ */ React.createElement("path", { d: "m12 5 7 7-7 7" }))
  );
  var IconAlert = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("path", { d: "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" }), /* @__PURE__ */ React.createElement("path", { d: "M12 9v4" }), /* @__PURE__ */ React.createElement("path", { d: "M12 17h.01" }))
  );
  var IconScrollText = (p) => svg(
    p.size,
    p.className,
    /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("path", { d: "M15 12h-5" }), /* @__PURE__ */ React.createElement("path", { d: "M15 8h-5" }), /* @__PURE__ */ React.createElement("path", { d: "M19 17V5a2 2 0 0 0-2-2H4" }), /* @__PURE__ */ React.createElement("path", { d: "M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" }))
  );
  var IconInfo = (p) => svg(p.size, p.className, [/* @__PURE__ */ React.createElement("circle", { key: "a", cx: 12, cy: 12, r: 10 }), /* @__PURE__ */ React.createElement("path", { key: "b", d: "M12 16v-4" }), /* @__PURE__ */ React.createElement("path", { key: "c", d: "M12 8h.01" })]);

  // src/atoms.tsx
  function MiniLabel(props) {
    return /* @__PURE__ */ React.createElement("span", { className: "text-[11px] font-medium uppercase tracking-wide text-muted-foreground" }, props.children);
  }
  function ErrorBanner({ error, prefix }) {
    const e = typeof error === "object" && error && "kind" in error && "detail" in error ? error : describeError(error);
    return /* @__PURE__ */ React.createElement("div", { role: "alert", className: "otel-error-banner" }, /* @__PURE__ */ React.createElement(IconAlert, { size: 14, className: "shrink-0" }), /* @__PURE__ */ React.createElement("div", { className: "min-w-0" }, /* @__PURE__ */ React.createElement("div", null, prefix ? `${prefix}: ` : "", e.text, e.status ? /* @__PURE__ */ React.createElement("span", { className: "otel-error-status" }, " ", e.status) : null), e.detail && e.detail !== e.text ? /* @__PURE__ */ React.createElement("div", { className: "otel-error-detail" }, e.detail) : null, e.hint ? /* @__PURE__ */ React.createElement("div", { className: "otel-error-hint" }, e.hint) : null));
  }
  function Clickable({
    onActivate,
    className,
    children,
    label,
    as = "div",
    toggle,
    open,
    ...rest
  }) {
    const Tag = as;
    if (toggle) {
      const { "aria-expanded": _ignored, ...plain } = rest;
      return /* @__PURE__ */ React.createElement(Tag, { className, onClick: onActivate, ...plain }, /* @__PURE__ */ React.createElement(
        "button",
        {
          type: "button",
          className: "otel-row-toggle",
          "aria-expanded": !!open,
          "aria-label": label,
          onClick: (e) => {
            e.stopPropagation();
            onActivate();
          }
        },
        open ? "\u25BE" : "\u25B8"
      ), children);
    }
    return /* @__PURE__ */ React.createElement(
      Tag,
      {
        role: "button",
        tabIndex: 0,
        "aria-label": label,
        className,
        onClick: onActivate,
        onKeyDown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onActivate();
          }
        },
        ...rest
      },
      children
    );
  }
  function CopyButton({ text, label, className }) {
    const [done, setDone] = useState(false);
    return /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: cn("otel-link inline-flex items-center gap-1 text-[10px] text-muted-foreground", className),
        title: `copy ${label || "to clipboard"}`,
        onClick: (e) => {
          var _a;
          e.stopPropagation();
          const p = (_a = navigator.clipboard) == null ? void 0 : _a.writeText(text);
          if (p && typeof p.then === "function") p.catch(() => void 0);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        }
      },
      done ? /* @__PURE__ */ React.createElement(IconCheck, { size: 11 }) : /* @__PURE__ */ React.createElement(IconCopy, { size: 11 }),
      done ? "copied" : label || "copy"
    );
  }
  function Stat({
    label,
    value: value2,
    sub,
    accent,
    unknownText
  }) {
    const unknown = value2 == null;
    const valColor = unknown ? "text-muted-foreground" : accent === "cost" ? "otel-c-cost" : accent === "error" ? "text-destructive" : "text-foreground";
    return /* @__PURE__ */ React.createElement("div", { className: "otel-card-bg border border-border px-3 py-2.5" }, /* @__PURE__ */ React.createElement("div", { className: cn("text-xl font-semibold tabular-nums tracking-tight", valColor) }, unknown ? "\u2014" : value2), /* @__PURE__ */ React.createElement("div", { className: "text-[11px] uppercase tracking-wide text-muted-foreground" }, label), unknown && unknownText ? /* @__PURE__ */ React.createElement("div", { className: "mt-0.5 text-[11px] text-muted-foreground" }, unknownText) : sub != null ? /* @__PURE__ */ React.createElement("div", { className: "mt-0.5 text-[11px] text-muted-foreground" }, sub) : null);
  }
  function Pulse({ active }) {
    return /* @__PURE__ */ React.createElement("span", { className: cn("inline-block h-2.5 w-2.5 rounded-full", active ? "otel-pulse-dot otel-pulse" : "bg-muted-foreground/40"), "aria-hidden": true });
  }
  function Sparkline({ values, height = 30, color, label }) {
    const share = shares(values);
    const w = values.length || 1;
    const bw = 100 / w;
    const fill = color || "var(--otel-kind-agent)";
    return /* @__PURE__ */ React.createElement("svg", { viewBox: `0 0 100 ${height}`, preserveAspectRatio: "none", style: { width: "100%", height }, role: "img", "aria-label": label || "activity over time" }, share.map((f, i) => {
      const h = f * (height - 2);
      return /* @__PURE__ */ React.createElement("rect", { key: i, x: i * bw + 0.25, y: height - h, width: Math.max(0.5, bw - 0.5), height: h || 0.5, fill, opacity: 0.3 + 0.7 * (i / w) });
    }));
  }
  function LineChart({
    series,
    height = 120,
    labels,
    fmt,
    bucketLabels
  }) {
    var _a;
    const [hover, setHover] = useState(null);
    const box = useRef(null);
    const n = Math.max(1, ...series.map((s2) => s2.points.length));
    const { ticks, max } = yScale(series.map((s2) => s2.points));
    const fmtY = fmt || fmtAxis;
    const W = 100;
    const PAD = 3;
    const x = (i) => i / Math.max(1, n - 1) * W;
    const y = (v) => height - v / max * (height - 2 * PAD) - PAD;
    const onMove = (e) => {
      var _a2, _b;
      const r = (_b = (_a2 = box.current) == null ? void 0 : _a2.getBoundingClientRect) == null ? void 0 : _b.call(_a2);
      if (!r || !r.width) return;
      setHover(nearestIndex((e.clientX - r.left) / r.width, n));
    };
    return /* @__PURE__ */ React.createElement("div", { className: "otel-chart" }, /* @__PURE__ */ React.createElement("div", { className: "otel-chart-y", "aria-hidden": true }, ticks.slice().reverse().map((t) => /* @__PURE__ */ React.createElement("span", { key: t, style: { top: `${(max - t) / max * 100}%` } }, fmtY(t)))), /* @__PURE__ */ React.createElement("div", { className: "otel-chart-plot", ref: box, onMouseMove: onMove, onMouseLeave: () => setHover(null) }, /* @__PURE__ */ React.createElement(
      "svg",
      {
        viewBox: `0 0 ${W} ${height}`,
        preserveAspectRatio: "none",
        style: { width: "100%", height },
        role: "img",
        "aria-label": `${series.map((s2) => s2.label).join(", ")} over time`
      },
      ticks.map((t) => /* @__PURE__ */ React.createElement("line", { key: t, x1: 0, x2: W, y1: y(t), y2: y(t), stroke: "var(--color-border)", strokeWidth: 0.3, vectorEffect: "non-scaling-stroke" })),
      series.map((s2) => /* @__PURE__ */ React.createElement("path", { key: s2.label, d: linePath(s2.points, x, y), fill: "none", stroke: s2.color, strokeWidth: 1.2, vectorEffect: "non-scaling-stroke" })),
      series.map(
        (s2) => isolatedPoints(s2.points).map((i) => /* @__PURE__ */ React.createElement("circle", { key: `${s2.label}-${i}`, cx: x(i), cy: y(s2.points[i]), r: 1.2, fill: s2.color }))
      ),
      hover != null ? /* @__PURE__ */ React.createElement(
        "line",
        {
          x1: x(hover),
          x2: x(hover),
          y1: 0,
          y2: height,
          stroke: "var(--color-foreground)",
          strokeWidth: 0.6,
          opacity: 0.5,
          vectorEffect: "non-scaling-stroke"
        }
      ) : null,
      hover != null ? series.map(
        (s2) => s2.points[hover] != null ? /* @__PURE__ */ React.createElement("circle", { key: s2.label, cx: x(hover), cy: y(s2.points[hover]), r: 1.4, fill: s2.color }) : null
      ) : null
    ), hover != null ? /* @__PURE__ */ React.createElement("div", { className: "otel-chart-tip", style: { left: `${hover / Math.max(1, n - 1) * 100}%` } }, /* @__PURE__ */ React.createElement("div", { className: "text-muted-foreground" }, (_a = bucketLabels == null ? void 0 : bucketLabels[hover]) != null ? _a : `bucket ${hover + 1}`), series.map((s2) => /* @__PURE__ */ React.createElement("div", { key: s2.label, className: "flex items-center gap-1.5" }, /* @__PURE__ */ React.createElement("span", { className: "otel-w-2 inline-block h-2 rounded-full", style: { background: s2.color } }), /* @__PURE__ */ React.createElement("span", { className: "truncate" }, s2.label), /* @__PURE__ */ React.createElement("span", { className: "ml-auto tabular-nums" }, s2.points[hover] == null ? "no data" : fmtY(s2.points[hover]))))) : null), /* @__PURE__ */ React.createElement("div", { className: "otel-chart-x" }, labels && labels.length ? labels.map((l, i) => /* @__PURE__ */ React.createElement("span", { key: i }, l)) : null), /* @__PURE__ */ React.createElement("div", { className: "mt-1 flex flex-wrap items-center gap-3" }, series.map((s2) => /* @__PURE__ */ React.createElement("span", { key: s2.label, className: "inline-flex items-center gap-1.5 text-[11px] text-muted-foreground" }, /* @__PURE__ */ React.createElement("span", { className: "otel-w-2 inline-block h-2 rounded-full", style: { background: s2.color } }), s2.label))));
  }
  function Pager({
    page,
    hasMore,
    onNewest,
    onNewer,
    onOlder,
    range
  }) {
    const first2 = page <= 1;
    return /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground" }, /* @__PURE__ */ React.createElement("span", null, range || ""), /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2" }, /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, "page ", page), /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-btn", onClick: onNewest, disabled: first2, title: "newest page" }, /* @__PURE__ */ React.createElement(IconSkipBack, { size: 12 }), " Newest"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-btn", onClick: onNewer, disabled: first2, title: "newer page" }, /* @__PURE__ */ React.createElement(IconArrowLeft, { size: 12 }), " Newer"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-btn", onClick: onOlder, disabled: !hasMore, title: hasMore ? "older page" : "no older rows" }, "Older ", /* @__PURE__ */ React.createElement(IconArrowRight, { size: 12 }))));
  }
  function Segmented({
    value: value2,
    options,
    onChange,
    label
  }) {
    return /* @__PURE__ */ React.createElement("div", { className: "otel-card-bg inline-flex border border-border p-0.5", role: "group", "aria-label": label }, options.map((o) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: o.id,
        type: "button",
        "aria-pressed": value2 === o.id,
        onClick: () => onChange(o.id),
        className: cn(
          "otel-toggle px-3 py-1 text-xs font-medium transition-colors",
          value2 === o.id ? "otel-toggle-active text-foreground" : "text-muted-foreground hover:text-foreground"
        )
      },
      o.label
    )));
  }
  function Empty({ title, children, className }) {
    return /* @__PURE__ */ React.createElement("div", { className: cn("border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground", className) }, /* @__PURE__ */ React.createElement("div", { className: "mb-1 text-base font-medium text-foreground" }, title), children);
  }
  function Toggle({
    checked,
    onChange,
    label,
    title,
    Switch
  }) {
    const id = useRef(`otel-sw-${Math.random().toString(36).slice(2, 8)}`);
    return /* @__PURE__ */ React.createElement("span", { className: "inline-flex items-center gap-1.5 text-[11px] text-muted-foreground", title }, Switch ? /* @__PURE__ */ React.createElement(Switch, { checked, onCheckedChange: onChange, id: id.current }) : /* @__PURE__ */ React.createElement("input", { id: id.current, type: "checkbox", checked, onChange: (e) => onChange(e.target.checked) }), /* @__PURE__ */ React.createElement("label", { htmlFor: id.current, className: "cursor-pointer" }, label));
  }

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
    const str = () => {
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
          const k = str();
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
      if (c === '"') return str();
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
    var _a, _b;
    const v = parseJsonish(raw);
    if (typeof v !== "string") return v;
    return (_b = (_a = parseCutJson(v)) == null ? void 0 : _a.value) != null ? _b : v;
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
    var _a, _b, _c, _d, _e;
    if (!tc || typeof tc !== "object") return null;
    const fn = tc.function && typeof tc.function === "object" ? tc.function : tc;
    const name = (_a = fn.name) != null ? _a : tc.name;
    if (typeof name !== "string" || !name) return null;
    let args = (_e = (_d = (_c = (_b = fn.arguments) != null ? _b : tc.arguments) != null ? _c : tc.args) != null ? _d : tc.input) != null ? _e : null;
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
    var _a;
    if (!p || typeof p !== "object") return null;
    let src = null;
    if (p.type === "uri" && p.modality === "image") src = p.uri;
    else if (p.type === "image_url" || p.type === "input_image") src = typeof p.image_url === "string" ? p.image_url : (_a = p.image_url) == null ? void 0 : _a.url;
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
    var _a, _b, _c, _d;
    const v = parseJsonish(raw);
    const list2 = Array.isArray(v) ? v : v && typeof v === "object" && (v.role || v["message.role"]) ? [v] : null;
    if (!list2 || !list2.length) return null;
    const out = [];
    for (const m of list2) {
      if (!m || typeof m !== "object") return null;
      const role = (_a = m.role) != null ? _a : m["message.role"];
      if (typeof role !== "string") return null;
      const parts2 = partsOfContent((_c = (_b = m.content) != null ? _b : m["message.content"]) != null ? _c : m.parts);
      const response = Array.isArray(m.parts) ? m.parts.find((p) => p && p.type === "tool_call_response") : null;
      const tcs = (_d = m.tool_calls) != null ? _d : m["message.tool_calls"];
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
    const num = typeof raw === "number" ? raw : /^-?\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : null;
    if (num != null && Number.isFinite(num)) {
      if (/(_ms|\.ms|duration_ms|latency_ms)$/.test(k)) return { kind: "duration", value: num, text };
      if (/duration_s$/.test(k)) return { kind: "duration", value: num * 1e3, text };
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
  function pretty(raw) {
    if (raw == null) return "";
    const v = parseLoose(raw);
    return typeof v === "string" ? v : JSON.stringify(v, null, 2);
  }
  function fmtCount(n) {
    return Number.isInteger(n) ? n.toLocaleString("en-US") : String(n);
  }
  function splitToolResult(raw) {
    var _a, _b, _c, _d;
    const v = parseLoose(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return { output: typeof v === "string" ? v : null, rest: null, error: null };
    const out = (_d = (_c = (_b = (_a = v.output) != null ? _a : v.result) != null ? _b : v.content) != null ? _c : v.stdout) != null ? _d : null;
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
    const text = String(v != null ? v : "");
    return { t: "text", text, markdown: looksLikeMarkdown(text) && !looksLikeCode(text) };
  }
  var MODE_KEY = "hermes_otel.attr_view";
  function readViewMode() {
    try {
      return localStorage.getItem(MODE_KEY) === "raw" ? "raw" : "structured";
    } catch {
      return "structured";
    }
  }
  function writeViewMode(m) {
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
    }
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
    return list(v).map((i) => {
      var _a, _b, _c, _d;
      return { text: (_c = (_b = (_a = s(i == null ? void 0 : i.content)) != null ? _a : s(i == null ? void 0 : i.text)) != null ? _b : s(i == null ? void 0 : i.title)) != null ? _c : "", state: (_d = i == null ? void 0 : i.status) != null ? _d : "pending" };
    }).filter((i) => i.text);
  }
  var pathOf = (a) => {
    var _a, _b;
    return (_b = (_a = s(a.path)) != null ? _a : s(a.file_path)) != null ? _b : s(a.filename);
  };
  var isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  var READERS = {
    terminal(a, r, text) {
      var _a, _b, _c, _d;
      const command = (_b = (_a = s(a.command)) != null ? _a : s(a.cmd)) != null ? _b : "";
      const exit = typeof (r == null ? void 0 : r.exit_code) === "number" ? r.exit_code : null;
      const output = (_d = (_c = s(r == null ? void 0 : r.output)) != null ? _c : s(r == null ? void 0 : r.stdout)) != null ? _d : text;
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
      var _a, _b, _c;
      const code = (_a = s(a.code)) != null ? _a : "";
      const output = (_c = (_b = s(r == null ? void 0 : r.output)) != null ? _b : s(r == null ? void 0 : r.stdout)) != null ? _c : text;
      return {
        doing: "Running",
        did: "Ran",
        object: "Python code",
        screen: output != null ? { t: "terminal", command: code.trim(), output: stripAnsi(output).replace(/\s+$/, ""), exit: null } : code ? codeScreen(code, null) : null
      };
    },
    process_manage(a, r) {
      var _a, _b, _c, _d;
      const action = (_a = s(a.action)) != null ? _a : "check";
      const output = (_b = s(r == null ? void 0 : r.output)) != null ? _b : s(r == null ? void 0 : r.output_preview);
      const words = {
        wait: ["Waiting for", "Waited for"],
        poll: ["Checking", "Checked"],
        log: ["Reading the log of", "Read the log of"],
        kill: ["Stopping", "Stopped"],
        write: ["Typing into", "Typed into"],
        submit: ["Typing into", "Typed into"],
        list: ["Listing", "Listed"]
      };
      const [doing, did] = (_c = words[action]) != null ? _c : ["Checking", "Checked"];
      return {
        doing,
        did,
        object: action === "list" ? "background processes" : "a background process",
        outcome: s(r == null ? void 0 : r.status),
        screen: output ? {
          t: "terminal",
          command: (_d = s(r == null ? void 0 : r.command)) != null ? _d : "",
          output: stripAnsi(output).replace(/\s+$/, ""),
          exit: typeof (r == null ? void 0 : r.exit_code) === "number" ? r.exit_code : null
        } : null
      };
    },
    read_file(a, r, text) {
      var _a;
      const path = pathOf(a);
      const content = (_a = s(r == null ? void 0 : r.content)) != null ? _a : text;
      return {
        doing: "Reading",
        did: "Read",
        object: path && shortPath(path),
        mono: true,
        outcome: typeof (r == null ? void 0 : r.total_lines) === "number" && content ? count(r.total_lines, "line") : null,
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
      var _a, _b;
      const path = (_a = pathOf(a)) != null ? _a : s(list(r == null ? void 0 : r.files_modified)[0]);
      const diff = (_b = s(r == null ? void 0 : r.diff)) != null ? _b : s(a.patch);
      const screen = diff && diffScreen(diff, path) || editScreen(path, s(a.old_string), s(a.new_string));
      return {
        doing: "Editing",
        did: "Edited",
        object: path && shortPath(path),
        mono: true,
        outcome: r && (screen == null ? void 0 : screen.t) === "diff" ? `+${screen.added} \u2212${screen.removed}` : null,
        counted: true,
        screen
      };
    },
    search_files(a, r) {
      var _a;
      const pattern = (_a = s(a.pattern)) != null ? _a : s(a.query);
      const names = a.target === "files";
      const matches = list(r == null ? void 0 : r.matches);
      const files = list(r == null ? void 0 : r.files);
      const items = matches.length ? matches.map((m) => {
        var _a2, _b, _c, _d, _e, _f;
        return {
          title: (_d = clip((_c = (_b = (_a2 = s(m == null ? void 0 : m.content)) != null ? _a2 : s(m == null ? void 0 : m.text)) != null ? _b : s(m == null ? void 0 : m.line)) != null ? _c : "", 240)) != null ? _d : "",
          detail: (m == null ? void 0 : m.path) ? `${shortPath(String(m.path))}${((_e = m.line_number) != null ? _e : m.line) ? `:${(_f = m.line_number) != null ? _f : m.line}` : ""}` : null,
          url: null
        };
      }) : files.map((f) => {
        var _a2;
        return { title: shortPath(String((_a2 = f == null ? void 0 : f.path) != null ? _a2 : f)), detail: null, url: null };
      });
      const total = typeof (r == null ? void 0 : r.total_count) === "number" ? r.total_count : r ? items.length : null;
      return {
        doing: names ? "Looking for files like" : "Searching for",
        did: names ? "Looked for files like" : "Searched for",
        object: pattern,
        mono: true,
        outcome: total == null ? null : total === 0 ? "nothing found" : count(total, names ? "file" : "match", names ? "files" : "matches"),
        counted: typeof (r == null ? void 0 : r.total_count) !== "number",
        screen: items.length ? { t: "list", items } : null
      };
    },
    web_search(a, r) {
      var _a, _b, _c;
      const hits = list((_c = (_b = (_a = r == null ? void 0 : r.data) == null ? void 0 : _a.web) != null ? _b : r == null ? void 0 : r.results) != null ? _c : r == null ? void 0 : r.web);
      return {
        doing: "Searching the web for",
        did: "Searched the web for",
        object: s(a.query),
        outcome: r ? count(hits.length, "result") : null,
        counted: true,
        screen: hits.length ? {
          t: "list",
          items: hits.map((h) => {
            var _a2, _b2, _c2, _d;
            return {
              title: (_c2 = clip((_b2 = (_a2 = s(h == null ? void 0 : h.title)) != null ? _a2 : s(h == null ? void 0 : h.url)) != null ? _b2 : "", 160)) != null ? _c2 : "",
              detail: clip((_d = s(h == null ? void 0 : h.description)) != null ? _d : s(h == null ? void 0 : h.snippet), 280),
              url: s(h == null ? void 0 : h.url)
            };
          })
        } : null
      };
    },
    web_extract(a, r) {
      var _a;
      const urls = list(a.urls).map(String);
      const pages = list(r == null ? void 0 : r.results);
      const only = pages.length === 1 ? s((_a = pages[0]) == null ? void 0 : _a.content) : null;
      return {
        doing: "Reading",
        did: "Read",
        object: urls.length === 1 ? hostOf(urls[0]) : urls.length ? count(urls.length, "web page") : "a web page",
        outcome: r && pages.length > 1 ? count(pages.length, "page") : null,
        counted: true,
        screen: only ? { t: "prose", text: only } : pages.length || urls.length ? {
          t: "list",
          items: pages.length ? pages.map((p) => {
            var _a2, _b, _c, _d;
            return {
              title: (_c = clip((_b = (_a2 = s(p == null ? void 0 : p.title)) != null ? _a2 : s(p == null ? void 0 : p.url)) != null ? _b : "", 160)) != null ? _c : "",
              detail: clip((_d = s(p == null ? void 0 : p.content)) != null ? _d : s(p == null ? void 0 : p.error), 240),
              url: s(p == null ? void 0 : p.url)
            };
          }) : urls.map((u) => ({ title: hostOf(u), detail: null, url: u }))
        } : null
      };
    },
    todo_list(a, r) {
      var _a;
      const written = Array.isArray(a.todos);
      const items = checks((_a = r == null ? void 0 : r.todos) != null ? _a : a.todos);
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
      const results = list(r == null ? void 0 : r.results);
      const items = tasks.map((t, i) => {
        var _a, _b, _c, _d;
        const done = (_a = results.find((x) => (x == null ? void 0 : x.task_index) === i)) != null ? _a : tasks.length === 1 ? results[0] : void 0;
        return { goal: (_c = (_b = s(t == null ? void 0 : t.goal)) != null ? _b : s(t)) != null ? _c : "", status: s(done == null ? void 0 : done.status), summary: (_d = s(done == null ? void 0 : done.summary)) != null ? _d : s(done == null ? void 0 : done.error) };
      });
      const one = items.length === 1;
      const object = items.length ? count(items.length, "subagent") : "a subagent";
      if (s(r == null ? void 0 : r.error) && !results.length)
        return { doing: "Working with", did: "Could not start", object, bad: true, screen: { t: "prose", text: s(r.error) } };
      return {
        doing: "Working with",
        did: "Delegated to",
        object,
        outcome: results.length < items.length || !results.length ? null : results.every((x) => (x == null ? void 0 : x.status) === "completed") ? one ? "finished" : "all finished" : "not all finished",
        bad: !!r && results.some((x) => (x == null ? void 0 : x.status) && x.status !== "completed"),
        screen: items.length ? { t: "agents", items } : null
      };
    },
    skills_list(_a, r) {
      const skills = list(r == null ? void 0 : r.skills);
      return {
        doing: "Looking through",
        did: "Looked through",
        object: "its skills",
        outcome: r ? count(typeof r.count === "number" ? r.count : skills.length, "skill") : null,
        counted: typeof (r == null ? void 0 : r.count) !== "number",
        screen: skills.length ? { t: "list", items: skills.map((k) => {
          var _a2;
          return { title: String((_a2 = k == null ? void 0 : k.name) != null ? _a2 : ""), detail: clip(s(k == null ? void 0 : k.description), 200), url: null };
        }) } : null
      };
    },
    skill_view(a, r) {
      const text = s(r == null ? void 0 : r.content);
      return {
        doing: "Opening the skill",
        did: "Opened the skill",
        object: s(a.name),
        mono: true,
        screen: text ? { t: "prose", text: text.replace(/^---\n[\s\S]*?\n---\n/, "") } : null
      };
    },
    skill_manage(a) {
      var _a, _b, _c, _d;
      const op = (_a = list(a.operations)[0]) != null ? _a : a;
      const text = (_c = (_b = s(op == null ? void 0 : op.content)) != null ? _b : s(op == null ? void 0 : op.file_content)) != null ? _c : s(op == null ? void 0 : op.new_string);
      return { doing: "Changing the skill", did: "Changed the skill", object: (_d = s(op == null ? void 0 : op.name)) != null ? _d : s(a.name), mono: true, screen: text ? { t: "prose", text } : null };
    },
    memory(a) {
      const ops = list(a.operations).length ? list(a.operations) : [a];
      const removing = ops.every((o) => (o == null ? void 0 : o.action) === "remove");
      const items = ops.map((o) => {
        var _a;
        return (_a = s(o == null ? void 0 : o.content)) != null ? _a : s(o == null ? void 0 : o.old_text);
      }).filter((t) => !!t);
      return {
        doing: removing ? "Forgetting" : "Remembering",
        did: removing ? "Forgot" : "Remembered",
        object: items.length === 1 ? clip(items[0], 120) : items.length ? count(items.length, "thing") : null,
        screen: items.length ? { t: "list", items: items.map((t) => ({ title: t, detail: null, url: null })) } : null
      };
    },
    session_search(a, r) {
      var _a, _b;
      const hits = list((_a = r == null ? void 0 : r.results) != null ? _a : r == null ? void 0 : r.sessions);
      return {
        doing: "Looking back for",
        did: "Looked back for",
        object: (_b = s(a.query)) != null ? _b : "earlier chats",
        outcome: r ? count(hits.length, "chat") : null,
        counted: true
      };
    },
    clarify(a, r) {
      var _a, _b, _c, _d, _e, _f, _g, _h;
      const qs = list(a.questions).length ? list(a.questions) : [a];
      const q = (_a = qs[0]) != null ? _a : {};
      const question = (_c = (_b = s(q.question)) != null ? _b : s(q)) != null ? _c : "a question";
      const answer = (_h = (_f = (_d = s(r == null ? void 0 : r.user_response)) != null ? _d : s(r == null ? void 0 : r.answer)) != null ? _f : s((_e = list(r == null ? void 0 : r.answers)[0]) == null ? void 0 : _e.answer)) != null ? _h : s((_g = list(r == null ? void 0 : r.responses)[0]) == null ? void 0 : _g.user_response);
      return {
        doing: "Asking:",
        did: "Asked:",
        object: clip(question, 160),
        outcome: answer && clip(answer, 80),
        screen: {
          t: "ask",
          question,
          command: null,
          choices: list(q.choices).map((c) => {
            var _a2, _b2;
            return (_b2 = (_a2 = s(c)) != null ? _a2 : s(c == null ? void 0 : c.label)) != null ? _b2 : "";
          }).filter(Boolean)
        }
      };
    },
    vision_analyze(a, r, text) {
      var _a;
      const answer = (_a = s(r == null ? void 0 : r.analysis)) != null ? _a : text;
      return {
        doing: "Looking at",
        did: "Looked at",
        object: "an image",
        screen: answer ? { t: "prose", text: answer } : s(a.question) ? { t: "prose", text: a.question } : null
      };
    },
    image_generate: (a) => {
      var _a;
      return { doing: "Drawing", did: "Drew", object: (_a = clip(s(a.prompt), 140)) != null ? _a : "an image" };
    },
    text_to_speech: (a) => ({ doing: "Speaking", did: "Spoke", object: clip(s(a.text), 140) }),
    cronjob_manage: (a) => {
      var _a, _b;
      return { doing: "Scheduling", did: "Scheduled", object: (_b = (_a = s(a.name)) != null ? _a : s(a.schedule)) != null ? _b : "a job" };
    },
    tool_describe: (a) => ({ doing: "Looking up", did: "Looked up", object: list(a.names).join(", ") || "a tool", mono: true }),
    tool_search: (a) => {
      var _a;
      return { doing: "Looking for a tool for", did: "Looked for a tool for", object: (_a = s(a.query)) != null ? _a : list(a.queries).join(", ") };
    },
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
    var _a, _b, _c, _d;
    const key = NAMING.find((k) => s(a[k]));
    const words = (_a = mcpWords(name)) != null ? _a : name.replace(/_/g, " ");
    const body = (_d = (_c = (_b = s(r == null ? void 0 : r.output)) != null ? _b : s(r == null ? void 0 : r.result)) != null ? _c : s(r == null ? void 0 : r.content)) != null ? _d : text;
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
    var _a, _b, _c;
    const a = parseLoose(args);
    const parsed = result == null ? null : parseLoose(result);
    const r = parsed && typeof parsed === "object" ? parsed : null;
    const text = typeof parsed === "string" ? unquote(parsed) : null;
    const argsMap = isMap(a) ? a : {};
    const read = READERS[(_a = ALIASES[name]) != null ? _a : name];
    const { counted, ...parts2 } = read ? read(argsMap, r, text) : unknownTool(name, argsMap, r, text);
    if (counted && (isPart(args) || isPart(result))) parts2.outcome = null;
    const message = error != null ? error : s(r == null ? void 0 : r.error);
    const bad = failed || !!parts2.bad || !!s(r == null ? void 0 : r.error) || (r == null ? void 0 : r.success) === false;
    const outcome = bad && message && !/^exit \d/.test((_b = parts2.outcome) != null ? _b : "") ? clip(shortenPaths(firstLine(message)), 140) : (_c = parts2.outcome) != null ? _c : bad ? "failed" : null;
    const stopped = refused(r, message);
    if (stopped) return { object: null, mono: false, screen: null, ...parts2, did: `Was not allowed: ${parts2.doing.toLowerCase()}`, outcome: null, bad: true };
    const did = bad && message && !/^exit \d/.test(outcome != null ? outcome : "") && !parts2.bad ? `Failed ${parts2.doing.toLowerCase()}` : parts2.did;
    return { object: null, mono: false, screen: null, ...parts2, did, outcome, bad };
  }
  var refused = (r, message) => (r == null ? void 0 : r.status) === "blocked" || (r == null ? void 0 : r.status) === "denied" || /^\s*(BLOCKED|DENIED)\b/i.test(message != null ? message : "");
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
    var _a, _b, _c, _d, _e, _f, _g;
    const a = span.attributes;
    const args = (_a = a["gen_ai.tool.call.arguments"]) != null ? _a : a["input.value"];
    const result = (_c = (_b = a["gen_ai.tool.call.result"]) != null ? _b : a["output.value"]) != null ? _c : null;
    const outcome = String((_d = a["hermes.tool.outcome"]) != null ? _d : "");
    const act = describeTool(toolOf(span), args, result, s(a["error.message"]), span.status === "ERROR" || OUTCOMES_BAD.has(outcome));
    const code = a["hermes.terminal.returncode"];
    if (((_e = act.screen) == null ? void 0 : _e.t) === "terminal" && act.screen.exit == null && typeof code === "number") {
      act.screen = { ...act.screen, exit: code };
      (_f = act.outcome) != null ? _f : act.outcome = `exit ${code}`;
      act.bad || (act.bad = code !== 0);
    }
    if (args == null) {
      if (result == null) act.screen = null;
      const named = (_g = s(a["hermes.tool.command"])) != null ? _g : s(a["hermes.tool.target"]);
      if (named && (!act.object || !act.mono)) return { ...act, object: a["hermes.tool.command"] ? shortCommand(named) : shortPath(named), mono: true };
    }
    return act;
  }
  function approvalActivity(span) {
    var _a;
    const a = span.attributes;
    const command = (_a = s(a["hermes.approval.command"])) != null ? _a : s(a["input.value"]);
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
    var _a, _b, _c;
    const a = span.attributes;
    const question = (_a = s(a["hermes.human_input.prompt"])) != null ? _a : s(a["input.value"]);
    const outcome = s(a["hermes.human_input.outcome"]);
    const kind = ((_b = s(a["hermes.human_input.kind"])) != null ? _b : span.name.replace(/^human_input\./, "")).replace(/_/g, " ");
    return {
      doing: "Waiting for an answer",
      did: "Asked:",
      object: (_c = clip(question, 160)) != null ? _c : kind,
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
    var _a;
    const kind = kindOf(span.name, span.attributes);
    const act = kind === "tool" ? toolActivity(span) : kind === "approval" ? approvalActivity(span) : kind === "human_input" ? humanInputActivity(span) : null;
    if (act) return act.object;
    if (kind === "api" || kind === "llm") {
      const image = imageCall(span.attributes);
      if (image) return image.helper ? `looks at ${image.object}` : `sent ${image.object}`;
    }
    if (kind === "subagent") return clip((_a = s(span.attributes["hermes.subagent.goal"])) != null ? _a : s(span.attributes["input.value"]), 160);
    return null;
  }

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

  // src/markdown.tsx
  function Inlines({ nodes }) {
    return /* @__PURE__ */ React.createElement(React.Fragment, null, nodes.map((n, i) => {
      if (n.t === "text") return /* @__PURE__ */ React.createElement(React.Fragment, { key: i }, n.v);
      if (n.t === "code")
        return /* @__PURE__ */ React.createElement("code", { key: i, className: "otel-code" }, n.v);
      if (n.t === "strong")
        return /* @__PURE__ */ React.createElement("strong", { key: i }, /* @__PURE__ */ React.createElement(Inlines, { nodes: n.children }));
      if (n.t === "em")
        return /* @__PURE__ */ React.createElement("em", { key: i }, /* @__PURE__ */ React.createElement(Inlines, { nodes: n.children }));
      return /* @__PURE__ */ React.createElement("a", { key: i, className: "otel-link", href: n.href, target: "_blank", rel: "noreferrer noopener" }, /* @__PURE__ */ React.createElement(Inlines, { nodes: n.children }));
    }));
  }
  function BlockView({ b }) {
    switch (b.t) {
      case "heading": {
        const Tag = `h${Math.min(6, b.level)}`;
        return /* @__PURE__ */ React.createElement(Tag, { className: `otel-md-h otel-md-h${Math.min(4, b.level)}` }, /* @__PURE__ */ React.createElement(Inlines, { nodes: b.children }));
      }
      case "paragraph":
        return /* @__PURE__ */ React.createElement("p", { className: "otel-md-p" }, /* @__PURE__ */ React.createElement(Inlines, { nodes: b.children }));
      case "code":
        return /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-md-code", "data-lang": b.lang || void 0 }, b.text);
      case "list": {
        const Tag = b.ordered ? "ol" : "ul";
        return /* @__PURE__ */ React.createElement(Tag, { className: b.ordered ? "otel-md-ol" : "otel-md-ul" }, b.items.map((it, i) => /* @__PURE__ */ React.createElement("li", { key: i }, /* @__PURE__ */ React.createElement(Inlines, { nodes: it }))));
      }
      case "quote":
        return /* @__PURE__ */ React.createElement("blockquote", { className: "otel-md-quote" }, /* @__PURE__ */ React.createElement(Inlines, { nodes: b.children }));
      case "table":
        return /* @__PURE__ */ React.createElement("div", { className: "otel-md-tablewrap" }, /* @__PURE__ */ React.createElement("table", { className: "otel-md-table" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, b.header.map((c, i) => /* @__PURE__ */ React.createElement("th", { key: i }, /* @__PURE__ */ React.createElement(Inlines, { nodes: c }))))), /* @__PURE__ */ React.createElement("tbody", null, b.rows.map((r, i) => /* @__PURE__ */ React.createElement("tr", { key: i }, r.map((c, j) => /* @__PURE__ */ React.createElement("td", { key: j }, /* @__PURE__ */ React.createElement(Inlines, { nodes: c }))))))));
      default:
        return /* @__PURE__ */ React.createElement("hr", { className: "otel-md-rule" });
    }
  }
  function Markdown({ text }) {
    const blocks = parseBlocks(text || "");
    return /* @__PURE__ */ React.createElement("div", { className: "otel-md" }, blocks.map((b, i) => /* @__PURE__ */ React.createElement(BlockView, { key: i, b })));
  }

  // src/render.tsx
  var ViewModeContext = createContext ? createContext(null) : null;
  function useViewMode() {
    const ctx = ViewModeContext && useContext ? useContext(ViewModeContext) : null;
    const own = useState(readViewMode());
    if (ctx) return ctx;
    return [
      own[0],
      (m) => {
        writeViewMode(m);
        own[1](m);
      }
    ];
  }
  function LongText({ text, mono, markdown }) {
    const [open, setOpen] = useState(false);
    const long = text.length > CLAMP_CHARS;
    const huge = text.length > HUGE_CHARS;
    const shown = long && !open ? text.slice(0, CLAMP_CHARS) : text;
    return /* @__PURE__ */ React.createElement("div", { className: "otel-longtext" }, markdown ? /* @__PURE__ */ React.createElement(Markdown, { text: shown }) : /* @__PURE__ */ React.createElement("pre", { className: cn("otel-pre", mono ? "" : "otel-prose") }, shown), long ? /* @__PURE__ */ React.createElement("span", { className: "otel-more inline-flex items-center gap-2" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-link", onClick: () => setOpen((o) => !o) }, open ? "show less" : `show all (${fmtCount(text.length)} chars${huge ? ", large" : ""})`)) : null);
  }
  function Scalar({ v }) {
    const mono = typeof v !== "string";
    return /* @__PURE__ */ React.createElement("span", { className: mono ? "font-mono" : "" }, String(v));
  }
  function KvTable({ value: value2 }) {
    const entries = Object.entries(value2 || {});
    if (!entries.length) return /* @__PURE__ */ React.createElement("span", { className: "otel-unset" }, "empty");
    return /* @__PURE__ */ React.createElement("dl", { className: "otel-attr-table otel-kv-table text-xs" }, entries.map(([k, v]) => /* @__PURE__ */ React.createElement(React.Fragment, { key: k }, /* @__PURE__ */ React.createElement("dt", { className: "text-muted-foreground" }, k), /* @__PURE__ */ React.createElement("dd", { className: "min-w-0 break-words" }, v && typeof v === "object" ? /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-pre-inline" }, JSON.stringify(v, null, 2)) : typeof v === "string" && v.includes("\n") ? /* @__PURE__ */ React.createElement(LongText, { text: v, mono: true }) : /* @__PURE__ */ React.createElement(Scalar, { v })))));
  }
  function Chips({ items, mono }) {
    return /* @__PURE__ */ React.createElement("span", { className: "otel-chips" }, items.map((s2, i) => /* @__PURE__ */ React.createElement("span", { key: i, className: cn("otel-chip", mono ? "font-mono" : "") }, s2)));
  }
  function ToolCallCard({ call: call2 }) {
    const args = call2.args;
    return /* @__PURE__ */ React.createElement("div", { className: "otel-toolcall" }, /* @__PURE__ */ React.createElement("div", { className: "otel-toolcall-head" }, /* @__PURE__ */ React.createElement("span", { className: "otel-chip otel-chip-tool font-mono" }, call2.name), call2.id ? /* @__PURE__ */ React.createElement("span", { className: "font-mono text-[10px] text-muted-foreground", title: "tool call id" }, call2.id) : null), args && typeof args === "object" && !Array.isArray(args) ? /* @__PURE__ */ React.createElement(KvTable, { value: args }) : args != null ? /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-pre-inline" }, typeof args === "string" ? args : JSON.stringify(args, null, 2)) : null);
  }
  function ToolCalls({ calls }) {
    return /* @__PURE__ */ React.createElement("div", { className: "otel-toolcalls" }, calls.map((c, i) => /* @__PURE__ */ React.createElement(ToolCallCard, { key: c.id || i, call: c })));
  }
  function Chat({ messages }) {
    const [openSystem, setOpenSystem] = useState(false);
    return /* @__PURE__ */ React.createElement("div", { className: "otel-chat" }, messages.map((m, i) => {
      const role = m.role.toLowerCase();
      const text = messageText(m);
      const isSystem = role === "system" || role === "developer";
      const collapsed = isSystem && !openSystem && text.length > SYSTEM_CLAMP_CHARS;
      return /* @__PURE__ */ React.createElement("div", { key: i, className: cn("otel-msg", `otel-msg-${role}`) }, /* @__PURE__ */ React.createElement("div", { className: "otel-msg-head" }, /* @__PURE__ */ React.createElement("span", { className: cn("otel-role", `otel-role-${role}`) }, roleLabel(role)), m.name ? /* @__PURE__ */ React.createElement("span", { className: "font-mono text-[10px] text-muted-foreground" }, m.name) : null, m.toolCallId ? /* @__PURE__ */ React.createElement("span", { className: "font-mono text-[10px] text-muted-foreground", title: "answers this tool call" }, "\u21B3 ", m.toolCallId) : null, collapsed ? /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-link text-[10px]", onClick: () => setOpenSystem(true) }, "show all (", fmtCount(text.length), " chars)") : null), m.parts.map((p, j) => {
        if (p.type === "text") {
          const body = collapsed ? p.text.slice(0, SYSTEM_CLAMP_CHARS) + " \u2026" : p.text;
          const view = messageTextView(role, body);
          if (view === "tool_result") return /* @__PURE__ */ React.createElement(ToolResultBody, { key: j, raw: body });
          return view === "markdown" ? /* @__PURE__ */ React.createElement(Markdown, { key: j, text: body }) : /* @__PURE__ */ React.createElement("pre", { key: j, className: "otel-pre otel-prose" }, body);
        }
        if (p.type === "tool_call") return /* @__PURE__ */ React.createElement(ToolCallCard, { key: j, call: p });
        if (p.type === "image") {
          const image = imageView(p.src);
          return /* @__PURE__ */ React.createElement("figure", { key: j, className: "text-[11px] text-muted-foreground" }, image.src ? /* @__PURE__ */ React.createElement("img", { src: image.src, alt: "What the model was sent", style: { maxWidth: "100%", maxHeight: 280 } }) : null, /* @__PURE__ */ React.createElement("figcaption", null, image.note));
        }
        return /* @__PURE__ */ React.createElement("div", { key: j, className: "text-[11px] text-muted-foreground" }, /* @__PURE__ */ React.createElement("span", { className: "otel-chip" }, p.label), /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-pre-inline" }, JSON.stringify(p.value, null, 2)));
      }));
    }));
  }
  function ToolResultBody({ raw }) {
    const v = toolResultView(raw);
    if (v.t === "list") return /* @__PURE__ */ React.createElement("pre", { className: "otel-pre" }, JSON.stringify(v.value, null, 2));
    if (v.t === "fields") {
      return /* @__PURE__ */ React.createElement("div", { className: "otel-toolresult" }, v.output != null ? /* @__PURE__ */ React.createElement(LongText, { text: v.output, mono: !v.markdown, markdown: v.markdown }) : null, v.rest ? /* @__PURE__ */ React.createElement(KvTable, { value: v.rest }) : null);
    }
    return /* @__PURE__ */ React.createElement(LongText, { text: v.text, mono: !v.markdown, markdown: v.markdown });
  }
  function ModeToggle({ mode, onChange }) {
    const Btn = ({ id, label }) => /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        "aria-pressed": mode === id,
        onClick: () => onChange(id),
        className: cn("otel-toggle otel-mode-btn", mode === id ? "otel-toggle-active text-foreground" : "text-muted-foreground hover:text-foreground")
      },
      label
    );
    return /* @__PURE__ */ React.createElement("span", { className: "otel-mode", role: "group", "aria-label": "structured or raw" }, /* @__PURE__ */ React.createElement(Btn, { id: "structured", label: "structured" }), /* @__PURE__ */ React.createElement(Btn, { id: "raw", label: "raw" }));
  }
  function ValueView({ attrKey, value: value2, label, onSessionClick }) {
    const [mode, change] = useViewMode();
    const c = classify(attrKey, value2);
    const rich = isRich(c.kind);
    const head = label || rich ? /* @__PURE__ */ React.createElement("div", { className: "otel-value-head" }, label ? /* @__PURE__ */ React.createElement("span", { className: "text-[11px] font-medium uppercase tracking-wide text-muted-foreground" }, label) : null, rich ? /* @__PURE__ */ React.createElement(ModeToggle, { mode, onChange: change }) : null) : null;
    let body;
    if (rich && mode === "raw") body = /* @__PURE__ */ React.createElement(LongText, { text: pretty(value2), mono: true });
    else
      switch (c.kind) {
        case "empty":
          body = /* @__PURE__ */ React.createElement("span", { className: "otel-unset" }, "unset");
          break;
        case "messages":
          body = /* @__PURE__ */ React.createElement(Chat, { messages: c.value });
          break;
        case "tool_calls":
          body = /* @__PURE__ */ React.createElement(ToolCalls, { calls: c.value });
          break;
        case "json":
          body = Array.isArray(c.value) ? /* @__PURE__ */ React.createElement("pre", { className: "otel-pre" }, JSON.stringify(c.value, null, 2)) : /* @__PURE__ */ React.createElement(KvTable, { value: c.value });
          break;
        case "markdown":
          body = /* @__PURE__ */ React.createElement(LongText, { text: c.value, markdown: true });
          break;
        case "code":
          body = /* @__PURE__ */ React.createElement(LongText, { text: c.value, mono: true });
          break;
        case "command":
          body = /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-cmd" }, "$ ", c.value);
          break;
        case "list":
          body = /* @__PURE__ */ React.createElement(Chips, { items: c.value, mono: attrKey.includes("command") || attrKey.includes("target") });
          break;
        case "path":
          body = /* @__PURE__ */ React.createElement("span", { className: "font-mono break-all" }, c.value);
          break;
        case "url":
          body = /* @__PURE__ */ React.createElement("a", { className: "otel-link font-mono break-all", href: c.value, target: "_blank", rel: "noreferrer noopener" }, c.value);
          break;
        case "duration":
          body = /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, fmtDurationMs(c.value));
          break;
        case "count":
          body = /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, fmtCount(c.value));
          break;
        case "bool":
          body = /* @__PURE__ */ React.createElement("span", { className: cn("otel-chip", c.value ? "otel-chip-yes" : "otel-chip-no") }, c.value ? "yes" : "no");
          break;
        case "id":
          body = onSessionClick && /session|conversation|thread/.test(attrKey) ? /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-link font-mono", title: "show this session's turns", onClick: () => onSessionClick(c.value) }, c.value) : /* @__PURE__ */ React.createElement("span", { className: "font-mono break-all" }, c.value);
          break;
        default:
          body = c.text.length > 200 || c.text.includes("\n") ? /* @__PURE__ */ React.createElement(LongText, { text: c.text }) : /* @__PURE__ */ React.createElement("span", { className: "break-words" }, c.text);
      }
    const errorish = attrKey === "error.message";
    return /* @__PURE__ */ React.createElement("div", { className: cn("otel-value", errorish ? "otel-value-error" : "") }, head, body);
  }
  function Facts({ items }) {
    const shown = items.filter((f) => f.value != null && f.value !== "" && f.value !== false);
    if (!shown.length) return null;
    return /* @__PURE__ */ React.createElement("div", { className: "otel-factrow" }, shown.map((f, i) => /* @__PURE__ */ React.createElement("span", { key: i, className: "otel-fact" }, /* @__PURE__ */ React.createElement("span", { className: "otel-fact-label" }, f.label), /* @__PURE__ */ React.createElement("span", { className: cn("otel-fact-value", f.mono ? "font-mono" : "", f.tone ? `otel-tone-${f.tone}` : "") }, String(f.value)))));
  }
  function StatusBadge({ value: value2 }) {
    if (value2 == null || value2 === "") return null;
    const bad = isBadStatus(value2);
    return /* @__PURE__ */ React.createElement(Badge, { variant: bad ? "destructive" : "secondary", className: "text-[10px]" }, String(value2));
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
    var _a;
    const err = (_a = a["error.message"]) != null ? _a : a["exception.message"];
    if (!err) return null;
    const stack = a["exception.stacktrace"];
    return {
      t: "error",
      label: a["error.type"] ? `error \xB7 ${a["error.type"]}` : "error",
      key: "error.message",
      value: err,
      view: classify("error.message", err),
      stack: present(stack) ? String(stack) : null
    };
  }
  var ms = (v) => v != null ? fmtDurationMs(Number(v)) : null;
  var pair = (avg, peak) => avg != null ? `${avg} / ${peak != null ? peak : "?"}` : null;
  function turnTokensText(f) {
    var _a, _b;
    if (f.totalTokens == null) return null;
    if (f.inputTokens == null && f.outputTokens == null) return `${fmtTokens(f.totalTokens)}`;
    const parts2 = [`in ${fmtTokens((_a = f.inputTokens) != null ? _a : 0)}`, `out ${fmtTokens((_b = f.outputTokens) != null ? _b : 0)}`];
    if (f.reasoningTokens) parts2.push(`reasoning ${fmtTokens(f.reasoningTokens)}`);
    if (f.cacheReadTokens) parts2.push(`cache read ${fmtTokens(f.cacheReadTokens)}`);
    return `${fmtTokens(f.totalTokens)} (${parts2.join(" \xB7 ")})`;
  }
  function callTokensText(f) {
    var _a;
    if (f.totalTokens == null) return null;
    if (f.inputTokens == null) return `${fmtTokens(f.totalTokens)}`;
    const parts2 = [`in ${fmtTokens(f.inputTokens)}`, `out ${fmtTokens((_a = f.outputTokens) != null ? _a : 0)}`];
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
  var generic = (a, span) => {
    var _a, _b;
    return [
      facts([
        { label: "span", value: span.name, mono: true },
        { label: "duration", value: fmtDurationMs(span.durationMs) },
        { label: "status", value: ((_a = span.status) == null ? void 0 : _a.code) === 2 ? "error" : ((_b = span.status) == null ? void 0 : _b.code) === 1 ? "ok" : null },
        { label: "kind", value: a["openinference.span.kind"] || a["hermes.span_kind"] || null },
        { label: "role", value: a["hermes.call_role"], mono: true },
        { label: "surface", value: a["hermes.execution_surface"] }
      ]),
      errorBlock(a),
      value(a, "input", ["input.value"]),
      value(a, "output", ["output.value"])
    ];
  };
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

  // src/nav.ts
  var SHARED_KEYS = ["tab", "source", "trace", "session"];
  var TAB_KEYS = {
    live: [],
    traces: ["view", "status", "kind", "tool", "model", "mindur", "text", "q", "service", "roots", "lookback", "before"],
    logs: ["level", "logger", "text", "lookback", "events", "event", "center", "win", "size", "before"],
    metrics: ["range", "inst", "group", "agg"],
    settings: [],
    about: []
  };
  var NAV_KEYS = Array.from(/* @__PURE__ */ new Set([...SHARED_KEYS, ...Object.values(TAB_KEYS).flat()]));
  var NAV_EVENT = "hermes_otel:navigate";
  function readNav(search) {
    const q = new URLSearchParams(search != null ? search : typeof window !== "undefined" ? window.location.search : "");
    const out = {};
    for (const k of NAV_KEYS) {
      const v = q.get(k);
      if (v) out[k] = v;
    }
    return out;
  }
  function navSearch(state, base2) {
    const q = new URLSearchParams(base2 != null ? base2 : typeof window !== "undefined" ? window.location.search : "");
    for (const k of NAV_KEYS) {
      if (!(k in state)) continue;
      const v = state[k];
      if (v) q.set(k, v);
      else q.delete(k);
    }
    const s2 = q.toString();
    return s2 ? `?${s2}` : "";
  }
  function clearOtherTabs(tab) {
    const out = {};
    for (const [t, keys] of Object.entries(TAB_KEYS)) {
      if (t === tab) continue;
      for (const k of keys) if (!(TAB_KEYS[tab] || []).includes(k)) out[k] = "";
    }
    return out;
  }
  function writeNav(patch) {
    var _a;
    if (typeof window === "undefined" || !((_a = window.history) == null ? void 0 : _a.replaceState)) return;
    try {
      const url = `${window.location.pathname}${navSearch(patch)}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", url);
    } catch {
    }
  }
  function navigate(state) {
    const patch = state.tab ? { ...clearOtherTabs(state.tab), ...state } : state;
    writeNav(patch);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: patch }));
  }

  // src/poll.ts
  function usePolling(fn, ms2, enabled) {
    useEffect(() => {
      if (!enabled) return;
      const tick = () => {
        if (!document.hidden) fn();
      };
      const id = setInterval(tick, ms2);
      const onVisible = () => {
        if (!document.hidden) fn();
      };
      document.addEventListener("visibilitychange", onVisible);
      return () => {
        clearInterval(id);
        document.removeEventListener("visibilitychange", onVisible);
      };
    }, [fn, ms2, enabled]);
  }

  // src/core/sources.ts
  function backendUsable(b, need) {
    if (!b.supported) return false;
    if (need === "metrics") return b.metrics;
    if (need === "logs") return b.logs;
    return b.traces !== false;
  }
  function unusableReason(b, need) {
    var _a;
    if (!b.supported) return `no dashboard adapter for type ${b.type}`;
    const mode = (_a = b.modes) == null ? void 0 : _a[need];
    if (mode === "write_only" || mode === "off") return `${need} are ${mode.replace("_", " ")} here`;
    if (need === "traces" && b.traces === false) return "traces are not read from it";
    if (need === "metrics" && !b.metrics) return "does not serve metrics to the tab";
    if (need === "logs" && !b.logs) return "does not serve logs to the tab";
    return null;
  }
  function localReadable(status2) {
    var _a;
    return ((_a = status2 == null ? void 0 : status2.local_store) == null ? void 0 : _a.readable) !== false;
  }
  function readableSources(status2, need) {
    const all = (status2 == null ? void 0 : status2.available) || [];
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
    const entry = ((status2 == null ? void 0 : status2.available) || []).find((b) => b.name === source) || null;
    return !!((entry == null ? void 0 : entry.logs) || (status2 == null ? void 0 : status2.active) === source && (status2 == null ? void 0 : status2.logs));
  }
  function logSources(status2) {
    return ((status2 == null ? void 0 : status2.available) || []).filter((b) => b.logs).map((b) => b.name);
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

  // src/source.ts
  var KEY = "hermes_otel.source";
  function readSource(search) {
    const fromUrl = readNav(search).source;
    if (fromUrl) return normalizeSource(fromUrl);
    try {
      return normalizeSource(localStorage.getItem(KEY));
    } catch {
      return LOCAL;
    }
  }
  function writeSource(v) {
    try {
      localStorage.setItem(KEY, v);
    } catch {
    }
    writeNav({ source: v === LOCAL ? "" : v });
  }
  var SourceContext = createContext ? createContext(null) : null;
  function useSourceState(enabled = true) {
    var _a;
    const [source, setSourceState] = useState(readSource());
    const [status2, setStatus] = useState(null);
    const refresh = useCallback(() => {
      client.status(source).then((st) => {
        setStatus(st);
        if (source !== LOCAL && !(st.available || []).some((b) => b.name === source)) {
          setSourceState(LOCAL);
          writeSource(LOCAL);
        } else if (source === LOCAL && !localReadable(st)) {
          const first2 = (st.available || []).find((b) => backendUsable(b, "traces"));
          if (first2) {
            setSourceState(first2.name);
            writeSource(first2.name);
          }
        }
      }).catch(() => {
        setStatus({ configured: false, active: null, available: [], reason: "status unavailable" });
        if (source !== LOCAL) {
          setSourceState(LOCAL);
          writeSource(LOCAL);
        }
      });
    }, [source]);
    useEffect(() => {
      if (enabled) refresh();
    }, [refresh, enabled]);
    const setSource = useCallback((s2) => {
      writeSource(s2);
      setSourceState(s2);
    }, []);
    const isLocal = source === LOCAL;
    const entry = ((_a = status2 == null ? void 0 : status2.available) == null ? void 0 : _a.find((b) => b.name === source)) || null;
    const filters = isLocal ? LOCAL_FILTERS : (entry == null ? void 0 : entry.filters) || (status2 == null ? void 0 : status2.filters) || null;
    return { source, setSource, status: status2, refresh, isLocal, filters };
  }
  function SourceProvider({ children }) {
    const value2 = useSourceState();
    if (!SourceContext) return children;
    return React.createElement(SourceContext.Provider, { value: value2 }, children);
  }
  function useSource() {
    const ctx = SourceContext && useContext ? useContext(SourceContext) : null;
    const own = useSourceState(!ctx);
    return ctx || own;
  }

  // src/sourceselect.tsx
  function SourceSelect({
    source,
    onChange,
    status: status2,
    need,
    className
  }) {
    const { local, usable, unusable } = readableSources(status2, need);
    const isLocal = source === LOCAL;
    return /* @__PURE__ */ React.createElement("div", { className: cn("inline-flex flex-wrap items-center gap-2", className) }, /* @__PURE__ */ React.createElement("label", { className: "inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground", htmlFor: "otel-source" }, isLocal ? /* @__PURE__ */ React.createElement(IconZap, { size: 12, className: "otel-c-agent" }) : /* @__PURE__ */ React.createElement(IconDatabase, { size: 12 }), "source"), /* @__PURE__ */ React.createElement(Select, { id: "otel-source", value: source, onValueChange: onChange, className: "otel-w-56 h-8", "aria-label": "source" }, local || isLocal ? /* @__PURE__ */ React.createElement(SelectOption, { value: LOCAL }, local ? "Local store" : "Local store (not readable)") : null, usable.map((b) => /* @__PURE__ */ React.createElement(SelectOption, { key: b.name, value: b.name }, sourceLabel(b)))), unusable.length ? /* @__PURE__ */ React.createElement("span", { className: "text-[11px] text-muted-foreground", title: unusable.map((b) => `${b.name}: ${unusableReason(b, need)}`).join("\n") }, unusable.length, " backend", unusable.length === 1 ? "" : "s", " cannot serve this tab") : null);
  }

  // src/logs.tsx
  var POLL_MS = 3e3;
  var LEVEL_CLASS = {
    ERROR: "otel-level-error",
    WARN: "otel-level-warn",
    INFO: "otel-level-info",
    DEBUG: "otel-level-debug",
    OTHER: "text-muted-foreground"
  };
  function LogRow({
    l,
    absolute,
    wrap = true,
    expanded,
    onToggle,
    actions
  }) {
    const lvl = levelName(l.level) || "INFO";
    const sev = severityOf(lvl);
    const ts = l.time_unix_nano || 0;
    const attrs = l.attributes || {};
    const hint = attributionHint(attrs);
    const edge = sev === "ERROR" ? "otel-row-error" : sev === "WARN" ? "otel-row-warn" : "";
    return /* @__PURE__ */ React.createElement("div", { className: cn("border-b border-border/60 last:border-b-0", expanded ? "bg-muted/30" : "otel-hoverable", edge) }, /* @__PURE__ */ React.createElement(
      Clickable,
      {
        onActivate: () => onToggle == null ? void 0 : onToggle(),
        toggle: true,
        open: !!expanded,
        label: `${expanded ? "collapse" : "expand"} log line`,
        className: "otel-row flex cursor-pointer items-start gap-2 px-3 py-1",
        title: expanded ? "collapse" : "expand attributes"
      },
      /* @__PURE__ */ React.createElement("span", { className: cn("shrink-0 text-muted-foreground/70", absolute ? "otel-w-40" : "otel-w-14"), title: ts ? fmtAbsTime(ts) : "" }, ts ? absolute ? fmtAbsTime(ts) : fmtTimeAgo(ts) : ""),
      /* @__PURE__ */ React.createElement("span", { className: cn("otel-w-12 shrink-0 font-semibold", LEVEL_CLASS[sev]) }, lvl),
      l.event_name ? /* @__PURE__ */ React.createElement(
        "button",
        {
          type: "button",
          className: "shrink-0 rounded border border-border px-1 font-mono text-[10px] text-muted-foreground",
          title: "structured event \u2014 click to filter to this event",
          onClick: (e) => {
            var _a;
            e.stopPropagation();
            (_a = actions == null ? void 0 : actions.onEvent) == null ? void 0 : _a.call(actions, String(l.event_name));
          }
        },
        l.event_name
      ) : null,
      l.logger && !l.event_name ? /* @__PURE__ */ React.createElement("span", { className: "otel-w-40 shrink-0 truncate text-muted-foreground", title: l.logger }, l.logger) : null,
      /* @__PURE__ */ React.createElement("span", { className: cn("min-w-0 flex-1 text-foreground/90", wrap ? "whitespace-pre-wrap break-words" : "truncate") }, l.body || /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, emptyBodySummary(l))),
      hint ? /* @__PURE__ */ React.createElement("span", { className: "shrink-0 text-[10px] text-muted-foreground/70", title: `attributed by ${hint.title}` }, hint.text) : null,
      l.trace_id ? /* @__PURE__ */ React.createElement(
        "button",
        {
          type: "button",
          className: "otel-link shrink-0 font-mono text-[10px] text-muted-foreground/70",
          title: `open trace ${l.trace_id}`,
          onClick: (e) => {
            var _a;
            e.stopPropagation();
            (_a = actions == null ? void 0 : actions.onTrace) == null ? void 0 : _a.call(actions, String(l.trace_id));
          }
        },
        String(l.trace_id).slice(0, 8)
      ) : null
    ), expanded ? /* @__PURE__ */ React.createElement(LogDetail, { l, actions }) : null);
  }
  function LogDetail({ l, actions }) {
    const attrs = l.attributes || {};
    const { groups, stacktrace } = groupLogAttributes(attrs);
    const where = codeLocation(attrs);
    const ts = l.time_unix_nano || 0;
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-2 border-t border-border/60 px-3 py-2 font-mono text-[11px]" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground" }, /* @__PURE__ */ React.createElement("span", null, ts ? fmtAbsTime(ts) : ""), l.logger ? /* @__PURE__ */ React.createElement("span", { title: "logger / instrumentation scope" }, l.logger) : null, l.severity_number != null ? /* @__PURE__ */ React.createElement("span", { title: "OTel severity number" }, "sev ", l.severity_number) : null, where ? /* @__PURE__ */ React.createElement("span", { title: "code location" }, where) : null, l.session_id ? /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-link", title: "show this session's log lines", onClick: () => {
      var _a;
      return (_a = actions == null ? void 0 : actions.onSession) == null ? void 0 : _a.call(actions, String(l.session_id));
    } }, "session ", String(l.session_id)) : null, l.trace_id ? /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-link", title: "open the trace", onClick: () => {
      var _a;
      return (_a = actions == null ? void 0 : actions.onTrace) == null ? void 0 : _a.call(actions, String(l.trace_id));
    } }, "trace ", String(l.trace_id)) : null, l.span_id ? /* @__PURE__ */ React.createElement("span", { title: "span id" }, "span ", l.span_id) : null, /* @__PURE__ */ React.createElement("span", { className: "ml-auto flex items-center gap-2" }, ts && (actions == null ? void 0 : actions.onContext) ? /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-link", title: "show every line within 30 s of this one", onClick: () => {
      var _a;
      return (_a = actions.onContext) == null ? void 0 : _a.call(actions, l);
    } }, "\xB130 s around this line") : null, /* @__PURE__ */ React.createElement(CopyButton, { text: JSON.stringify(l, null, 2), label: "copy JSON" }))), l.body ? /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-raw whitespace-pre-wrap break-words" }, l.body) : null, groups.length ? /* @__PURE__ */ React.createElement("div", { className: "grid gap-x-4 gap-y-1 sm:grid-cols-2" }, groups.map((g) => /* @__PURE__ */ React.createElement("div", { key: g.label, className: "min-w-0" }, /* @__PURE__ */ React.createElement("div", { className: "mb-1 text-muted-foreground" }, g.label), /* @__PURE__ */ React.createElement("table", { className: "otel-kv-table w-full" }, /* @__PURE__ */ React.createElement("tbody", null, g.entries.map(([k, v]) => /* @__PURE__ */ React.createElement("tr", { key: k }, /* @__PURE__ */ React.createElement("td", { className: "otel-kv text-muted-foreground" }, k), /* @__PURE__ */ React.createElement("td", { className: "break-all text-foreground/90" }, isRichLogValue(k, v) ? /* @__PURE__ */ React.createElement(ValueView, { attrKey: k, value: v }) : typeof v === "string" ? v : JSON.stringify(v))))))))) : /* @__PURE__ */ React.createElement("div", { className: "text-muted-foreground" }, "No attributes on this record."), stacktrace ? /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-raw max-h-80 overflow-auto whitespace-pre-wrap break-words" }, stacktrace) : null);
  }
  function SeveritySummary({ rows, buckets }) {
    const c = severityCounts(rows);
    const max = Math.max(1, ...buckets.map((b) => b.total));
    const w = 160;
    const h = 24;
    const bw = buckets.length ? w / buckets.length : w;
    return /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" }, /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, c.total, " shown", c.events ? ` \xB7 ${c.events} event${c.events === 1 ? "" : "s"}` : ""), /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, /* @__PURE__ */ React.createElement("span", { className: c.bySeverity.ERROR ? "otel-level-error" : "" }, c.bySeverity.ERROR, " error"), " \xB7 ", /* @__PURE__ */ React.createElement("span", { className: c.bySeverity.WARN ? "otel-level-warn" : "" }, c.bySeverity.WARN, " warn"), " \xB7 ", c.bySeverity.INFO, " info", c.bySeverity.DEBUG ? ` \xB7 ${c.bySeverity.DEBUG} debug` : ""), buckets.length > 1 ? /* @__PURE__ */ React.createElement("svg", { width: w, height: h, role: "img", "aria-label": "lines per time bucket, oldest left", className: "shrink-0" }, /* @__PURE__ */ React.createElement("rect", { x: "0", y: h - 1, width: w, height: "1", className: "text-muted-foreground", fill: "currentColor", opacity: "0.3" }), buckets.map((b, i) => {
      const total = b.total / max * (h - 2);
      const bad = (b.errors + b.warns) / max * (h - 2);
      return /* @__PURE__ */ React.createElement("g", { key: i }, /* @__PURE__ */ React.createElement("title", null, `${b.total} line${b.total === 1 ? "" : "s"}${b.errors ? `, ${b.errors} error` : ""}${b.warns ? `, ${b.warns} warn` : ""}`), /* @__PURE__ */ React.createElement(
        "rect",
        {
          x: i * bw + 0.5,
          y: h - 1 - total,
          width: Math.max(1, bw - 1),
          height: total,
          className: "text-muted-foreground",
          fill: "currentColor",
          opacity: "0.35"
        }
      ), bad > 0 ? /* @__PURE__ */ React.createElement(
        "rect",
        {
          x: i * bw + 0.5,
          y: h - 1 - bad,
          width: Math.max(1, bw - 1),
          height: bad,
          fill: b.errors ? "var(--otel-level-error)" : "var(--otel-level-warn)"
        }
      ) : null);
    })) : null);
  }
  function LogsPage() {
    const { source, setSource, status: status2, isLocal } = useSource();
    const active = useActive();
    const initialNav = readNav();
    const [filters, setFilters] = useState(() => logFiltersFromNav(initialNav));
    const [applied, setApplied] = useState(() => logFiltersFromNav(initialNav));
    const [pageSize, setPageSize] = useState(() => logPageSizeFromNav(initialNav.size));
    const [cursors, setCursors] = useState(() => cursorsFromNav(initialNav.before));
    const [logs, setLogs] = useState([]);
    const [nextBefore, setNextBefore] = useState(null);
    const [hasMore, setHasMore] = useState(false);
    const [loggers, setLoggers] = useState([]);
    const [absolute, setAbsolute] = useState(false);
    const [paused, setPaused] = useState(false);
    const [follow, setFollow] = useState(false);
    const [wrap, setWrap] = useState(true);
    const [expanded, setExpanded] = useState(null);
    const listEnd = useRef(null);
    const listBox = useRef(null);
    const [tailing, setTailing] = useState(true);
    const [error, setError] = useState(null);
    const [loaded, setLoaded] = useState(false);
    const [live, setLive] = useState(null);
    const inflight = useRef(false);
    const before = cursors.length ? cursors[cursors.length - 1] : null;
    const onNewestPage = cursors.length === 0;
    const canQuery = servesLogs(status2, source, isLocal);
    useEffect(() => {
      if (active) writeNav({ ...navFromLogFilters(applied), size: pageSize !== 200 ? String(pageSize) : "", before: navFromCursors(cursors) });
    }, [applied, pageSize, cursors, active]);
    useEffect(() => {
      const onNav = (e) => {
        const d = e.detail || {};
        if (d.tab !== "logs") return;
        if (d.source) setSource(d.source);
        const f = logFiltersFromNav({ ...readNav(), ...d });
        setFilters(f);
        setApplied(f);
        setCursors([]);
      };
      window.addEventListener("hermes_otel:navigate", onNav);
      return () => window.removeEventListener("hermes_otel:navigate", onNav);
    }, [setSource]);
    const load = useCallback(async () => {
      if (!canQuery || inflight.current) return;
      inflight.current = true;
      try {
        if (isLocal) {
          const st = await client.liveStatus();
          setLive(st && st.live !== false);
          if (!st || st.live === false) return;
        }
        const r = await client.logs(source, applied, pageSize, before);
        setLogs(r.logs);
        setNextBefore(r.nextBefore);
        setHasMore(r.hasMore);
        setError(null);
      } catch (e) {
        setError(e);
      } finally {
        inflight.current = false;
        setLoaded(true);
      }
    }, [applied, before, canQuery, isLocal, pageSize, source]);
    useEffect(() => {
      load();
    }, [load]);
    usePolling(load, POLL_MS, active && !paused && canQuery && onNewestPage);
    useEffect(() => {
      if (!canQuery) return;
      client.loggers(source, applied.lookback).then(setLoggers).catch(() => setLoggers([]));
    }, [canQuery, source, applied.lookback]);
    const set = (k, v) => setFilters({ ...filters, [k]: v });
    const apply = (f) => {
      setApplied(f);
      setCursors([]);
    };
    const older = () => {
      if (nextBefore) setCursors((c) => [...c, nextBefore]);
    };
    const newer = () => setCursors((c) => c.slice(0, -1));
    const newest = () => setCursors([]);
    const openTrace = (id) => navigate({ tab: "traces", source, trace: id, view: "turns" });
    const showSession = (id) => {
      const f = logFiltersForSession(id, applied.lookback);
      setFilters(f);
      apply(f);
    };
    const showContext = (l) => {
      const f = logFiltersAround(l.time_unix_nano, applied.lookback, 30);
      setFilters(f);
      apply(f);
    };
    const showEvent = (name) => {
      const f = logFiltersForEvent(filters, name);
      setFilters(f);
      apply(f);
    };
    const actions = { onTrace: openTrace, onSession: showSession, onContext: showContext, onEvent: showEvent };
    const ordered = useMemo(() => follow ? [...logs].reverse() : logs, [logs, follow]);
    const buckets = useMemo(() => timeBuckets(logs, 24), [logs]);
    useEffect(() => {
      var _a, _b;
      if (follow && onNewestPage && !paused && tailing) (_b = (_a = listEnd.current) == null ? void 0 : _a.scrollIntoView) == null ? void 0 : _b.call(_a, { block: "nearest" });
    }, [logs, follow, onNewestPage, paused, tailing]);
    useEffect(() => {
      if (!follow) return;
      const onScroll = () => {
        const el = document.scrollingElement || document.documentElement;
        const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        setTailing(atEnd);
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      return () => window.removeEventListener("scroll", onScroll);
    }, [follow]);
    const permalink = typeof window !== "undefined" ? window.location.href : "";
    const span = logsSpan(logs);
    const header = /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center justify-between gap-2" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-3" }, /* @__PURE__ */ React.createElement(SourceSelect, { source, onChange: setSource, status: status2, need: "logs" }), /* @__PURE__ */ React.createElement("span", { className: "text-xs text-muted-foreground" }, logs.length, " line", logs.length === 1 ? "" : "s", ` \xB7 ${logPageNote(cursors.length + 1, paused)}`)), /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-3" }, /* @__PURE__ */ React.createElement(Toggle, { checked: absolute, onChange: setAbsolute, label: "absolute times", Switch: Checkbox }), /* @__PURE__ */ React.createElement(
      Toggle,
      {
        checked: follow,
        onChange: setFollow,
        label: "follow",
        title: "oldest first, newest at the bottom; scrolls with new lines until you scroll up",
        Switch: Checkbox
      }
    ), /* @__PURE__ */ React.createElement(Toggle, { checked: wrap, onChange: setWrap, label: "wrap", title: "wrap long lines", Switch: Checkbox }), /* @__PURE__ */ React.createElement(CopyButton, { text: permalink, label: "copy link" }), /* @__PURE__ */ React.createElement(
      Select,
      {
        value: String(pageSize),
        onValueChange: (v) => {
          setPageSize(Number(v));
          setCursors([]);
        },
        className: "h-8",
        "aria-label": "page size"
      },
      LOG_PAGE_SIZES.map((n) => /* @__PURE__ */ React.createElement(SelectOption, { key: n, value: String(n) }, `${n} / page`))
    ), /* @__PURE__ */ React.createElement(
      Button,
      {
        variant: "outline",
        size: "sm",
        onClick: () => setPaused((p) => !p),
        disabled: !onNewestPage,
        title: onNewestPage ? paused ? "resume following" : "stop following" : "an older page does not follow"
      },
      paused ? /* @__PURE__ */ React.createElement(IconPlay, { size: 12 }) : /* @__PURE__ */ React.createElement(IconPause, { size: 12 }),
      /* @__PURE__ */ React.createElement("span", { className: "ml-1" }, paused ? "Resume" : "Pause")
    )));
    const availableSources = logSources(status2);
    if (!canQuery)
      return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, header, /* @__PURE__ */ React.createElement(Empty, { title: "This source does not serve logs" }, "Pick the Local store source", availableSources.length ? ` or one of: ${availableSources.join(", ")}` : ", or configure a backend whose adapter serves logs", "."));
    const pager = /* @__PURE__ */ React.createElement(
      Pager,
      {
        page: cursors.length + 1,
        hasMore: !!hasMore && !!nextBefore,
        onNewest: newest,
        onNewer: newer,
        onOlder: older,
        range: span ? `${fmtAbsTime(span.oldestNs)} \u2192 ${fmtAbsTime(span.newestNs)}` : ""
      }
    );
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, header, /* @__PURE__ */ React.createElement(
      "form",
      {
        className: "otel-search-grid",
        onSubmit: (e) => {
          e.preventDefault();
          apply(filters);
        }
      },
      /* @__PURE__ */ React.createElement(Select, { value: filters.minLevel, onValueChange: (v) => set("minLevel", v), className: "h-8", "aria-label": "minimum level" }, LOG_LEVELS.map((l) => /* @__PURE__ */ React.createElement(SelectOption, { key: l.value, value: l.value }, l.label))),
      /* @__PURE__ */ React.createElement(Select, { value: filters.logger, onValueChange: (v) => set("logger", v), className: "h-8", "aria-label": "logger" }, /* @__PURE__ */ React.createElement(SelectOption, { value: "" }, "Any logger"), filters.logger && !loggers.some((l) => l.logger === filters.logger) ? /* @__PURE__ */ React.createElement(SelectOption, { value: filters.logger }, filters.logger) : null, loggers.map((l) => /* @__PURE__ */ React.createElement(SelectOption, { key: l.logger, value: l.logger }, `${l.logger} (${l.count})`))),
      /* @__PURE__ */ React.createElement(Input, { className: "h-8", placeholder: "session id", value: filters.session, onChange: (e) => set("session", e.target.value), "aria-label": "session id" }),
      /* @__PURE__ */ React.createElement(Input, { className: "h-8", placeholder: "trace id", value: filters.traceId, onChange: (e) => set("traceId", e.target.value), "aria-label": "trace id" }),
      /* @__PURE__ */ React.createElement(Input, { className: "h-8", placeholder: "text\u2026", value: filters.text, onChange: (e) => set("text", e.target.value), "aria-label": "text" }),
      /* @__PURE__ */ React.createElement(
        "label",
        {
          className: "inline-flex h-8 cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground",
          title: "only hermes.* / GenAI events (logs.events.enabled)"
        },
        /* @__PURE__ */ React.createElement(
          "input",
          {
            type: "checkbox",
            checked: filters.eventsOnly || !!filters.eventName,
            onChange: (e) => setFilters({ ...filters, eventsOnly: e.target.checked, eventName: e.target.checked ? filters.eventName : "" })
          }
        ),
        "events only"
      ),
      /* @__PURE__ */ React.createElement(
        Input,
        {
          className: "h-8 font-mono",
          placeholder: "event name\u2026",
          value: filters.eventName,
          onChange: (e) => set("eventName", e.target.value),
          title: "one structured event, e.g. hermes.tool.call",
          "aria-label": "event name"
        }
      ),
      /* @__PURE__ */ React.createElement(Select, { value: String(filters.lookback), onValueChange: (v) => set("lookback", Number(v)), className: "h-8", "aria-label": "lookback" }, LOOKBACKS.map((l) => /* @__PURE__ */ React.createElement(SelectOption, { key: l.hours, value: String(l.hours) }, l.label))),
      /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2" }, /* @__PURE__ */ React.createElement(Button, { type: "submit", size: "sm" }, "Search"), /* @__PURE__ */ React.createElement(
        Button,
        {
          type: "button",
          variant: "outline",
          size: "sm",
          onClick: () => {
            setFilters(DEFAULT_LOG_FILTERS);
            apply(DEFAULT_LOG_FILTERS);
          }
        },
        "Clear"
      ))
    ), error ? /* @__PURE__ */ React.createElement(ErrorBanner, { error, prefix: "Logs" }) : null, isLocal && live === false ? /* @__PURE__ */ React.createElement(Empty, { title: "Local store unavailable" }, "Set ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, "local_store.enabled: true"), " and ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, "logs.capture: true"), " (or", " ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, "logs.events.enabled: true"), "), then run a turn.") : logs.length === 0 && loaded && !error ? /* @__PURE__ */ React.createElement(Empty, { title: onNewestPage ? "No log lines" : "No older lines" }, !onNewestPage ? /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: newer }, "\u2190 Back to the newer page") : isLocal ? /* @__PURE__ */ React.createElement(React.Fragment, null, "Set ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, "logs.capture: true"), " or ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, "logs.events.enabled: true"), " in the plugin config and run a turn \u2014 the agent's log lines and events stream here. Lines written while a turn is in flight carry its trace and session id; click a line for its attributes.") : "Nothing matched in this window.") : logs.length === 0 && error ? null : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center justify-between gap-2" }, /* @__PURE__ */ React.createElement(SeveritySummary, { rows: logs, buckets }), applied.centerNs ? /* @__PURE__ */ React.createElement("span", { className: "text-xs text-muted-foreground" }, "\xB1", applied.windowS, " s around ", fmtAbsTime(Number(applied.centerNs)), " ", /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: "otel-link",
        onClick: () => {
          const f = withoutLogContext(applied);
          setFilters(f);
          apply(f);
        }
      },
      "clear"
    )) : null), pager, /* @__PURE__ */ React.createElement("div", { className: "otel-card-bg overflow-hidden border border-border font-mono text-xs", ref: listBox }, ordered.map((l, i) => {
      const k = logKey(l, i);
      return /* @__PURE__ */ React.createElement(
        LogRow,
        {
          key: k,
          l,
          absolute,
          wrap,
          expanded: expanded === k,
          onToggle: () => setExpanded(expanded === k ? null : k),
          actions
        }
      );
    }), /* @__PURE__ */ React.createElement("div", { ref: listEnd })), follow && !tailing && onNewestPage ? /* @__PURE__ */ React.createElement("div", { className: "flex justify-center" }, /* @__PURE__ */ React.createElement(
      Button,
      {
        variant: "outline",
        size: "sm",
        onClick: () => {
          var _a, _b;
          setTailing(true);
          (_b = (_a = listEnd.current) == null ? void 0 : _a.scrollIntoView) == null ? void 0 : _b.call(_a, { block: "nearest" });
        }
      },
      "\u2193 Jump to newest"
    )) : null, pager));
  }

  // src/detail.tsx
  function Fact({ label, children }) {
    if (children == null || children === "" || children === false) return null;
    return /* @__PURE__ */ React.createElement("div", { className: "min-w-0" }, /* @__PURE__ */ React.createElement("div", { className: "text-[10px] uppercase tracking-wide text-muted-foreground" }, label), /* @__PURE__ */ React.createElement("div", { className: "truncate text-sm text-foreground" }, children));
  }
  function AgentBreakdownTable({ b }) {
    const cost = (v) => v != null ? /* @__PURE__ */ React.createElement("span", { className: "otel-c-cost" }, fmtCostExact(v)) : /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, "\u2014");
    const num = (v, fmt) => v != null ? fmt(v) : /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, "\u2014");
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-1", "data-testid": "agent-breakdown" }, /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "text-[10px] uppercase tracking-wide text-muted-foreground",
        title: "the turn's own calls, then each delegation's whole subtree (a nested orchestrator's children are inside its row)"
      },
      "by agent"
    ), /* @__PURE__ */ React.createElement("table", { className: "otel-md-table" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "agent"), /* @__PURE__ */ React.createElement("th", null, "model"), /* @__PURE__ */ React.createElement("th", null, "tokens"), /* @__PURE__ */ React.createElement("th", null, "API calls"), /* @__PURE__ */ React.createElement("th", null, "cost"))), /* @__PURE__ */ React.createElement("tbody", null, b.rows.map((r, i) => /* @__PURE__ */ React.createElement("tr", { key: i }, /* @__PURE__ */ React.createElement("td", { className: r.error ? "otel-tone-bad" : "" }, r.main ? "main" : /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, r.label)), /* @__PURE__ */ React.createElement("td", { className: "font-mono" }, r.model || /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, "\u2014")), /* @__PURE__ */ React.createElement("td", { className: "tabular-nums" }, num(r.tokens, fmtTokens)), /* @__PURE__ */ React.createElement("td", { className: "tabular-nums" }, num(r.calls, fmtInt)), /* @__PURE__ */ React.createElement("td", { className: "tabular-nums" }, cost(r.cost)))), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", null, "whole run"), /* @__PURE__ */ React.createElement("td", null), /* @__PURE__ */ React.createElement("td", { className: "tabular-nums" }, num(b.total.tokens, fmtTokens)), /* @__PURE__ */ React.createElement("td", { className: "tabular-nums" }, num(b.total.calls, fmtInt)), /* @__PURE__ */ React.createElement("td", { className: "tabular-nums", title: b.total.cost == null ? "an amount only when every row is priced" : void 0 }, cost(b.total.cost))))));
  }
  function TraceHeader({
    title,
    traceId,
    service,
    durationMs,
    rootAttrs,
    spans,
    error,
    partial,
    truncated,
    spanCount,
    uiUrl,
    uiLabel,
    source,
    onBack
  }) {
    const f = headerFacts(rootAttrs, spans || []);
    const breakdown2 = useMemo(() => agentBreakdown(rootAttrs, spans || []), [rootAttrs, spans]);
    const tokens = turnTokensText(f);
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-start justify-between gap-3" }, /* @__PURE__ */ React.createElement("div", { className: "min-w-0 space-y-1" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement("span", { className: "text-lg font-semibold uppercase tracking-tight" }, title), error ? /* @__PURE__ */ React.createElement(Badge, { variant: "destructive", className: "text-[10px]" }, "error") : null, partial ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "text-[10px]", title: "the root span has not finished yet; totals are provisional" }, "in progress") : null, truncated ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "text-[10px]", title: `the backend returned the first spans only${spanCount ? ` of ${spanCount}` : ""}` }, "truncated") : null, f.platform ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "text-[10px]" }, f.platform) : null, f.turn != null ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "text-[10px]" }, "turn ", f.turn) : null), /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-2 text-xs text-muted-foreground" }, service ? /* @__PURE__ */ React.createElement("span", null, service) : null, /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, traceId), /* @__PURE__ */ React.createElement(CopyButton, { text: traceId, label: "copy id" }), uiUrl ? /* @__PURE__ */ React.createElement("a", { className: "otel-link", href: uiUrl, target: "_blank", rel: "noreferrer" }, "open in ", uiLabel || "backend", " \u2197") : null)), /* @__PURE__ */ React.createElement(Button, { variant: "ghost", size: "sm", onClick: onBack }, "\u2190 Back")), /* @__PURE__ */ React.createElement("div", { className: "otel-facts-grid" }, /* @__PURE__ */ React.createElement(Fact, { label: "duration" }, fmtDurationMs(durationMs)), /* @__PURE__ */ React.createElement(Fact, { label: "model" }, f.requestModel ? /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, f.requestModel) : null, f.responseModel ? /* @__PURE__ */ React.createElement("span", { className: "ml-1 text-xs text-muted-foreground", title: "the model named in the response, when it differs from the request" }, "(served: ", f.responseModel, ")") : null), /* @__PURE__ */ React.createElement(Fact, { label: breakdown2 ? "tokens (main)" : "tokens" }, tokens), /* @__PURE__ */ React.createElement(Fact, { label: breakdown2 ? "cost (main)" : "cost" }, f.cost != null ? /* @__PURE__ */ React.createElement("span", { className: "otel-c-cost" }, fmtCostExact(f.cost)) : /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, "no pricing data")), /* @__PURE__ */ React.createElement(Fact, { label: "tools" }, f.tools.length ? f.tools.join(", ") : null), /* @__PURE__ */ React.createElement(Fact, { label: "outcome" }, outcomeText(f)), /* @__PURE__ */ React.createElement(Fact, { label: "session" }, f.session ? /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: "otel-link font-mono",
        title: "show this session's turns",
        onClick: () => navigate({ tab: "traces", source, view: "sessions", session: String(f.session), trace: "" })
      },
      f.session
    ) : null)), breakdown2 ? /* @__PURE__ */ React.createElement(AgentBreakdownTable, { b: breakdown2 }) : null);
  }
  function Block2({ label, children }) {
    if (children == null) return null;
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-1" }, /* @__PURE__ */ React.createElement(MiniLabel, null, label), children);
  }
  var sessionLink = (source) => (id) => navigate({ tab: "traces", source, view: "sessions", session: id, trace: "" });
  function SummaryBlockView({ b, source }) {
    switch (b.t) {
      case "badges":
        return /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-2 text-xs" }, b.items.map(
          (x, i) => x.note ? /* @__PURE__ */ React.createElement("span", { key: i, className: "text-muted-foreground" }, x.text) : /* @__PURE__ */ React.createElement(Badge, { key: i, variant: x.tone === "bad" ? "destructive" : "secondary", className: cn(x.mono && "font-mono", "text-[10px]"), title: x.hint }, x.text)
        ));
      case "facts":
        return /* @__PURE__ */ React.createElement(Facts, { items: b.items });
      case "error":
        return /* @__PURE__ */ React.createElement(ValueView, { attrKey: b.key, value: b.value, label: b.label });
      case "value":
        return /* @__PURE__ */ React.createElement(ValueView, { attrKey: b.key, value: b.value, label: b.label, onSessionClick: b.links && source ? sessionLink(source) : void 0 });
      case "tools": {
        const tools = b.tools;
        return /* @__PURE__ */ React.createElement(Block2, { label: b.label }, /* @__PURE__ */ React.createElement("dl", { className: "otel-attr-table otel-kv-table text-xs" }, tools.tools.length ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("dt", null, "used"), /* @__PURE__ */ React.createElement("dd", { className: "min-w-0 break-words" }, /* @__PURE__ */ React.createElement(Chips, { items: tools.tools, mono: true }))) : null, tools.outcomes.length ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("dt", null, "outcomes"), /* @__PURE__ */ React.createElement("dd", { className: "flex min-w-0 flex-wrap gap-1" }, tools.outcomes.map((o) => /* @__PURE__ */ React.createElement(StatusBadge, { key: o, value: o })))) : null, tools.commands.map((c, i) => /* @__PURE__ */ React.createElement(React.Fragment, { key: `c${i}` }, /* @__PURE__ */ React.createElement("dt", null, "command"), /* @__PURE__ */ React.createElement("dd", { className: "min-w-0 break-words" }, /* @__PURE__ */ React.createElement("code", { className: "otel-code" }, c)))), tools.targets.map((t, i) => /* @__PURE__ */ React.createElement(React.Fragment, { key: `t${i}` }, /* @__PURE__ */ React.createElement("dt", null, "target"), /* @__PURE__ */ React.createElement("dd", { className: "min-w-0 break-words font-mono text-muted-foreground" }, t)))));
      }
      case "chips":
        return /* @__PURE__ */ React.createElement(Block2, { label: b.label }, /* @__PURE__ */ React.createElement(Chips, { items: b.items, mono: b.mono }));
    }
  }
  function SpanSummary({ span, source }) {
    const { blocks } = spanSummary(span);
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-2" }, blocks.map((b, i) => /* @__PURE__ */ React.createElement(SummaryBlockView, { key: i, b, source })));
  }
  function AttrGroups({ attrs, source }) {
    const groups = groupAttrs(attrs || {});
    if (!groups.length) return /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, "(no attributes)");
    const onSession = source ? sessionLink(source) : void 0;
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, groups.map((g) => /* @__PURE__ */ React.createElement("div", { key: g.prefix }, /* @__PURE__ */ React.createElement(MiniLabel, null, g.prefix), /* @__PURE__ */ React.createElement("dl", { className: "otel-attr-table text-xs" }, g.entries.map((e) => /* @__PURE__ */ React.createElement(React.Fragment, { key: e.key }, /* @__PURE__ */ React.createElement("dt", { className: "text-muted-foreground", title: e.aliases.length ? `also: ${e.aliases.join(", ")}` : "" }, e.key, e.aliases.length ? /* @__PURE__ */ React.createElement("span", { className: "ml-1 text-[10px] text-muted-foreground/60" }, "+", e.aliases.length) : null), /* @__PURE__ */ React.createElement("dd", { className: "min-w-0 break-words text-foreground" }, SUMMARY_CONTENT_KEYS.has(e.key) ? /* @__PURE__ */ React.createElement("details", { className: "otel-details" }, /* @__PURE__ */ React.createElement("summary", { className: "cursor-pointer text-[11px] text-muted-foreground" }, fmtCount(String(e.value).length), " chars"), /* @__PURE__ */ React.createElement("div", { className: "mt-1" }, /* @__PURE__ */ React.createElement(ValueView, { attrKey: e.key, value: e.value }))) : /* @__PURE__ */ React.createElement(ValueView, { attrKey: e.key, value: e.value, onSessionClick: onSession }))))))));
  }
  function TraceTabs({
    traceId,
    source,
    logsAvailable,
    spans,
    raw,
    windowNs
  }) {
    const [tab, setTab] = useState("spans");
    const [logs, setLogs] = useState(null);
    const [openLog, setOpenLog] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
      if (tab !== "logs" || logs !== null) return;
      client.traceLogs(source, traceId, windowNs).then(setLogs).catch((e) => {
        setError(e);
        setLogs([]);
      });
    }, [tab, logs, source, traceId, windowNs]);
    const rawText = useMemo(() => tab === "raw" ? JSON.stringify(raw, null, 2) : "", [raw, tab]);
    const actions = {
      onTrace: () => void 0,
      onSession: (id) => navigate({ tab: "logs", source, session: id, trace: "", lookback: "168" }),
      onEvent: (name) => navigate({ tab: "logs", source, trace: traceId, session: "", event: name, events: "1", lookback: "720" }),
      onContext: (l) => navigate({ tab: "logs", source, trace: "", session: "", center: String(l.time_unix_nano || ""), lookback: "720" })
    };
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, /* @__PURE__ */ React.createElement(
      Segmented,
      {
        value: tab,
        onChange: setTab,
        label: "trace detail view",
        options: [{ id: "spans", label: "Spans" }, ...logsAvailable ? [{ id: "logs", label: "Logs" }] : [], { id: "raw", label: "Raw" }]
      }
    ), tab === "spans" ? spans : null, tab === "logs" ? error ? /* @__PURE__ */ React.createElement(ErrorBanner, { error, prefix: "Logs" }) : logs === null ? /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, "Loading\u2026") : logs.length === 0 ? /* @__PURE__ */ React.createElement("div", { className: "border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground" }, "No log lines carry this trace id.") : /* @__PURE__ */ React.createElement("div", { className: "space-y-2" }, /* @__PURE__ */ React.createElement("div", { className: "flex items-center justify-between text-xs text-muted-foreground" }, /* @__PURE__ */ React.createElement("span", null, logs.length, " line", logs.length === 1 ? "" : "s", " carry this trace id \xB7 click a line for its attributes"), /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: "otel-link",
        title: "open the Logs tab filtered to this trace",
        onClick: () => navigate({ tab: "logs", source, trace: traceId, session: "", lookback: "720" })
      },
      "open in Logs tab \u2192"
    )), /* @__PURE__ */ React.createElement("div", { className: "otel-card-bg overflow-hidden border border-border font-mono text-xs" }, logs.map((l, i) => {
      var _a;
      const k = String((_a = l.seq) != null ? _a : i);
      return /* @__PURE__ */ React.createElement(LogRow, { key: k, l, absolute: true, expanded: openLog === k, onToggle: () => setOpenLog(openLog === k ? null : k), actions });
    }))) : null, tab === "raw" ? /* @__PURE__ */ React.createElement("div", { className: "space-y-1" }, /* @__PURE__ */ React.createElement("div", { className: "flex justify-end" }, /* @__PURE__ */ React.createElement(CopyButton, { text: rawText, label: "copy JSON" })), /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-raw" }, rawText)) : null);
  }

  // src/spantree.tsx
  function SpanSection({
    span,
    depth,
    open,
    onToggle,
    startMs,
    offsetPct,
    durPct,
    hasKids,
    source
  }) {
    const kind = kindOf(span.name, span._attrs);
    const hex = KIND_COLOR[kind];
    const image = (kind === "api" || kind === "llm") && imageCall(span._attrs) ? spanLabel({ name: span.name, attributes: span._attrs, status: "OK" }) : null;
    const isErr = statusCode(span.status) === "error";
    const cost = span._attrs["hermes.cost.usage"];
    const tokens = span._attrs["gen_ai.usage.total_tokens"] || span._attrs["llm.token_count.total"];
    const approval2 = span._attrs["hermes.approval.choice"];
    const width = Math.min(100 - offsetPct, Math.max(0.8, durPct));
    return /* @__PURE__ */ React.createElement("div", { className: cn("otel-card-bg otel-hoverable overflow-hidden border transition-colors", isErr ? "border-destructive/40" : "border-border") }, /* @__PURE__ */ React.createElement("div", { className: "otel-track relative h-1.5 w-full", title: `+${fmtDurationMs(startMs)} \xB7 ${fmtDurationMs(span.durationMs)}` }, /* @__PURE__ */ React.createElement("div", { className: "absolute inset-y-0", style: { left: `${offsetPct}%`, width: `${width}%`, minWidth: 2, background: spanColor(span.name, span._attrs) } })), /* @__PURE__ */ React.createElement(
      Clickable,
      {
        onActivate: onToggle,
        label: `${open ? "collapse" : "expand"} span ${span.name}`,
        "aria-expanded": open,
        className: "otel-row flex items-center gap-2 px-3 py-2",
        style: { paddingLeft: 12 + depth * 20 }
      },
      /* @__PURE__ */ React.createElement("span", { className: "w-3 shrink-0 text-xs text-muted-foreground", "aria-hidden": true }, open ? "\u25BE" : "\u25B8"),
      /* @__PURE__ */ React.createElement("span", { className: "otel-w-2 inline-block h-2 shrink-0 rounded-full", style: { background: hex }, "aria-hidden": true }),
      /* @__PURE__ */ React.createElement("span", { className: "truncate font-mono text-sm", title: span.name }, span.name),
      image ? /* @__PURE__ */ React.createElement("span", { className: "otel-c-image shrink-0 text-[11px]" }, image) : null,
      span.note ? /* @__PURE__ */ React.createElement(
        "span",
        {
          className: "shrink-0 font-mono text-[10px] text-muted-foreground",
          title: span.collapsedFrom ? "the logical call's one attempt, shown as one row" : void 0
        },
        span.note
      ) : null,
      hasKids ? /* @__PURE__ */ React.createElement("span", { className: "text-[10px] text-muted-foreground", title: "direct child spans" }, span.children.length, " child", span.children.length === 1 ? "" : "ren") : null,
      isErr ? /* @__PURE__ */ React.createElement(Badge, { variant: "destructive", className: "shrink-0 text-[10px]" }, "error") : null,
      approval2 ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "shrink-0 text-[10px]" }, "approval: ", approval2) : null,
      /* @__PURE__ */ React.createElement("div", { className: "ml-auto flex shrink-0 items-center gap-3 text-[11px] text-muted-foreground" }, tokens ? /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, fmtTokens(tokens), " tok") : null, cost != null ? /* @__PURE__ */ React.createElement("span", { className: "tabular-nums otel-c-cost" }, fmtCostExact(Number(cost))) : null, startMs > 0.5 ? /* @__PURE__ */ React.createElement("span", { className: "tabular-nums", title: "start offset from trace begin" }, "+", fmtDurationMs(startMs)) : null, /* @__PURE__ */ React.createElement("span", { className: "otel-w-14 text-right font-medium tabular-nums text-foreground" }, fmtDurationMs(span.durationMs)))
    ), open ? /* @__PURE__ */ React.createElement("div", { className: "space-y-3 border-t border-border/60 bg-muted/20 px-3 py-3" }, /* @__PURE__ */ React.createElement(SpanSummary, { span, source }), /* @__PURE__ */ React.createElement("details", { className: "otel-details" }, /* @__PURE__ */ React.createElement("summary", { className: "cursor-pointer text-[11px] font-medium uppercase tracking-wide text-muted-foreground" }, "all attributes"), /* @__PURE__ */ React.createElement("div", { className: "mt-2" }, /* @__PURE__ */ React.createElement(AttrGroups, { attrs: span._attrs, source })))) : null);
  }
  function SpanTreeView({ roots, defaultOpen, source }) {
    const flat = useMemo(() => flatten(collapseSingleAttempts(roots)), [roots]);
    const spanCount = useMemo(() => flatten(roots).length, [roots]);
    const [openIds, setOpenIds] = useState(() => defaultOpen ? Object.fromEntries(flat.map((n) => [n.span.spanId, true])) : {});
    const [allOpen, setAllOpen] = useState(!!defaultOpen);
    useEffect(() => {
      if (allOpen) setOpenIds((p) => ({ ...Object.fromEntries(flat.map((n) => [n.span.spanId, true])), ...p }));
    }, [flat, allOpen]);
    if (!flat.length) return /* @__PURE__ */ React.createElement("div", { className: "py-6 text-center text-sm text-muted-foreground" }, "No spans.");
    const t0 = Math.min(...flat.map((n) => n.span.startNs));
    const total = Math.max(...flat.map((n) => n.span.endNs)) - t0 || 1;
    const toggle = (id) => setOpenIds((p) => ({ ...p, [id]: !p[id] }));
    const expandAll = () => {
      setAllOpen(true);
      setOpenIds(Object.fromEntries(flat.map((n) => [n.span.spanId, true])));
    };
    const collapseAll = () => {
      setAllOpen(false);
      setOpenIds({});
    };
    const ticks = axisTicks(total / 1e6);
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-2" }, /* @__PURE__ */ React.createElement("div", { className: "flex items-center justify-between" }, /* @__PURE__ */ React.createElement("span", { className: "text-[11px] text-muted-foreground" }, spanCount, " span", spanCount === 1 ? "" : "s", " \xB7 ", fmtDurationMs(total / 1e6), " total \xB7 ", roots.length > 1 ? `${roots.length} roots` : "1 root"), /* @__PURE__ */ React.createElement("div", { className: "flex gap-2" }, /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: expandAll }, "Expand all"), /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: collapseAll }, "Collapse"))), /* @__PURE__ */ React.createElement("div", { className: "otel-axis", "aria-hidden": true }, ticks.map((t) => /* @__PURE__ */ React.createElement(React.Fragment, { key: t.pct }, /* @__PURE__ */ React.createElement("i", { style: { left: `${t.pct}%` } }), /* @__PURE__ */ React.createElement("span", { style: { left: `${t.pct}%` } }, t.label)))), /* @__PURE__ */ React.createElement("div", { className: "flex flex-col gap-1.5" }, flat.map((n) => /* @__PURE__ */ React.createElement(
      SpanSection,
      {
        key: n.span.spanId,
        span: n.span,
        depth: n.depth,
        open: !!openIds[n.span.spanId],
        onToggle: () => toggle(n.span.spanId),
        startMs: (n.span.startNs - t0) / 1e6,
        offsetPct: (n.span.startNs - t0) / total * 100,
        durPct: n.span.durationMs * 1e6 * 100 / total,
        hasKids: n.span.children.length > 0,
        source
      }
    ))));
  }
  function SubagentChip({ s: s2 }) {
    const parts2 = [
      s2.tokens != null ? `+${fmtTokens(s2.tokens)} tok` : null,
      s2.cost != null ? `+${fmtCostExact(s2.cost)}` : null,
      `${s2.count} sub-agent${s2.count === 1 ? "" : "s"}`
    ].filter(Boolean);
    return /* @__PURE__ */ React.createElement("span", { className: "tabular-nums", title: "the turn's top-level delegations, on top of its own tokens and cost (each delegation's whole subtree)" }, parts2.join(" \xB7 "));
  }
  function TraceCard({ row, onSelect }) {
    const Icon = kindIcon(row.rootKind);
    return /* @__PURE__ */ React.createElement(
      Clickable,
      {
        onActivate: () => onSelect(row),
        label: `open trace ${row.rootName}`,
        className: cn(
          "otel-card-bg otel-hover-parent flex cursor-pointer items-start gap-3 border p-3 transition-colors hover:bg-secondary/30",
          row.error ? "otel-error-bg border-destructive/30" : "border-border"
        ),
        title: row.traceId
      },
      /* @__PURE__ */ React.createElement("div", { className: "shrink-0 pt-0.5", style: { color: KIND_COLOR[row.rootKind] }, "aria-hidden": true }, /* @__PURE__ */ React.createElement(Icon, { size: 16 })),
      /* @__PURE__ */ React.createElement("div", { className: "min-w-0 flex-1 space-y-1" }, /* @__PURE__ */ React.createElement("div", { className: "flex min-w-0 items-center gap-2" }, /* @__PURE__ */ React.createElement("span", { className: "truncate font-mono text-sm" }, row.rootName), row.rootKind !== "other" ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "shrink-0 text-[10px]" }, row.rootKind) : null, row.error ? /* @__PURE__ */ React.createElement(Badge, { variant: "destructive", className: "shrink-0 text-[10px]" }, "error") : null, row.partial ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "shrink-0 text-[10px]", title: "the root span has not finished: name, kind and totals are provisional" }, "in progress") : null, row.toolName ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "shrink-0 font-mono text-[10px]" }, row.toolName) : null), row.inPreview || row.outPreview ? /* @__PURE__ */ React.createElement("div", { className: "otel-pl-2 space-y-0.5 border-l-2 border-border/60 text-xs" }, row.inPreview ? /* @__PURE__ */ React.createElement("div", { className: "truncate text-foreground/80" }, /* @__PURE__ */ React.createElement("span", { className: "otel-mr-2 text-[10px] text-muted-foreground" }, "in"), row.inPreview) : null, row.outPreview ? /* @__PURE__ */ React.createElement("div", { className: "truncate text-foreground/80" }, /* @__PURE__ */ React.createElement("span", { className: "otel-mr-2 text-[10px] text-muted-foreground" }, "out"), row.outPreview) : null) : null, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground" }, row.model ? /* @__PURE__ */ React.createElement("span", { className: "font-mono text-foreground/80" }, row.model) : null, row.service && row.service !== "hermes" ? /* @__PURE__ */ React.createElement("span", null, row.service) : null, /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, row.spanCount != null ? `${row.spanCount} span${row.spanCount === 1 ? "" : "s"}` : "spans ?"), /* @__PURE__ */ React.createElement("span", { className: "text-border", "aria-hidden": true }, "\xB7"), /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, fmtDurationMs(row.durationMs)), row.tokens != null ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("span", { className: "text-border", "aria-hidden": true }, "\xB7"), /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, fmtTokens(row.tokens), " tok")) : null, row.cost != null ? /* @__PURE__ */ React.createElement("span", { className: "tabular-nums otel-c-cost" }, fmtCostExact(row.cost)) : null, row.subagents ? /* @__PURE__ */ React.createElement(SubagentChip, { s: row.subagents }) : null, /* @__PURE__ */ React.createElement("span", { className: "text-border", "aria-hidden": true }, "\xB7"), /* @__PURE__ */ React.createElement("span", { title: fmtAbsTime(row.startNs) }, fmtTimeAgo(row.endNs || row.startNs)))),
      /* @__PURE__ */ React.createElement("div", { className: "otel-self-center otel-reveal shrink-0 text-muted-foreground transition-opacity", "aria-hidden": true }, /* @__PURE__ */ React.createElement(IconChevronRight, { size: 16 }))
    );
  }
  function LiveTraceDetail({
    trace,
    roots,
    onBack,
    source = LOCAL,
    loading
  }) {
    const spans = trace.spans || [];
    const root = findRoot(spans) || spans[0];
    const startNs = spans.length ? Math.min(...spans.map((s2) => s2.start_time_unix_nano || 0)) : trace.startNs;
    const endNs = spans.length ? Math.max(...spans.map((s2) => s2.end_time_unix_nano || s2.start_time_unix_nano || 0)) : trace.endNs;
    return /* @__PURE__ */ React.createElement(Card, null, /* @__PURE__ */ React.createElement(CardHeader, { className: "otel-space-y-0" }, /* @__PURE__ */ React.createElement(
      TraceHeader,
      {
        title: trace.rootName,
        traceId: String(trace.traceId),
        service: trace.service,
        durationMs: trace.durationMs,
        rootAttrs: (root == null ? void 0 : root.attributes) || {},
        spans: spans.map((s2) => ({ name: s2.name, attributes: s2.attributes || {} })),
        error: trace.error,
        partial: !!trace.partial || spans.length > 0 && !findRoot(spans),
        source,
        onBack
      }
    )), /* @__PURE__ */ React.createElement(CardContent, null, loading ? /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, "Loading spans\u2026") : null, /* @__PURE__ */ React.createElement(
      TraceTabs,
      {
        traceId: String(trace.traceId),
        source,
        logsAvailable: true,
        spans: /* @__PURE__ */ React.createElement(SpanTreeView, { roots, source }),
        raw: spans,
        windowNs: [startNs, endNs]
      }
    )));
  }

  // src/core/live-stats.ts
  var BUCKETS = 50;
  var BUCKET_S = 2;
  function deriveStats(rows) {
    var _a, _b;
    let cost = null;
    let tokens = null;
    let errors = 0;
    let spans = 0;
    let spansKnown = true;
    const byKind = {};
    for (const t of rows) {
      if (t.cost != null) cost = (cost || 0) + t.cost;
      if (t.tokens != null) tokens = (tokens || 0) + t.tokens;
      if (((_a = t.subagents) == null ? void 0 : _a.cost) != null) cost = (cost || 0) + t.subagents.cost;
      if (((_b = t.subagents) == null ? void 0 : _b.tokens) != null) tokens = (tokens || 0) + t.subagents.tokens;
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

  // src/live.tsx
  var POLL_MS2 = 2e3;
  var WINDOW_H = 1;
  var PAGE = 50;
  function LivePage() {
    const active = useActive();
    const [rows, setRows] = useState([]);
    const [status2, setStatus] = useState(null);
    const [error, setError] = useState(null);
    const [paused, setPaused] = useState(false);
    const [selected, setSelected] = useState(null);
    const [detailSpans, setDetailSpans] = useState(null);
    const [showPings, setShowPings] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const inflight = useRef(false);
    const poll = useCallback(async () => {
      if (inflight.current) return;
      inflight.current = true;
      try {
        const st = await client.liveStatus();
        setStatus(st);
        if (!st || st.live === false) return;
        setRows(await client.liveRecent(WINDOW_H, PAGE));
        setError(null);
      } catch (e) {
        setError(e);
      } finally {
        inflight.current = false;
        setLoaded(true);
      }
    }, []);
    useEffect(() => {
      poll();
    }, [poll]);
    usePolling(poll, POLL_MS2, active && !paused && !selected);
    const loadDetail = useCallback(async (id) => client.liveTrace(id), []);
    useEffect(() => {
      if (!selected) return;
      setDetailSpans(null);
      loadDetail(selected.traceId).then((r) => {
        setDetailSpans(r.spans || []);
        if (r.trace) setSelected((s2) => s2 && s2.traceId === selected.traceId ? { ...s2, ...r.trace } : s2);
      }).catch(() => setDetailSpans([]));
    }, [selected == null ? void 0 : selected.traceId, loadDetail]);
    const refreshDetail = useCallback(() => {
      if (!selected) return;
      loadDetail(selected.traceId).then((r) => setDetailSpans(r.spans || [])).catch(() => void 0);
    }, [selected == null ? void 0 : selected.traceId, loadDetail]);
    usePolling(refreshDetail, POLL_MS2, active && !!selected && (!!selected.partial || detailSpans != null && !findRoot(detailSpans)));
    useEffect(() => {
      const t = readNav().trace;
      if (!t || readNav().tab !== "live") return;
      loadDetail(t).then((r) => {
        if (r.trace) setSelected({ ...r.trace, spans: r.spans });
      }).catch(() => void 0);
    }, [loadDetail]);
    useEffect(() => {
      if (!active) return;
      writeNav({ trace: selected ? String(selected.traceId) : "" });
    }, [selected, active]);
    const allRows = rows;
    const shown = showPings ? allRows : allRows.filter((t) => !isMcpTraffic(t.rootName, t.error));
    const hiddenPings = allRows.length - shown.length;
    const stats = deriveStats(shown);
    const buckets = activityBuckets(shown);
    const lastSession = shown.length ? shown[0].session : null;
    if (status2 && status2.live === false) {
      return /* @__PURE__ */ React.createElement(Empty, { title: "Local store unavailable" }, status2.reason || "Set local_store.enabled: true in the plugin config (it's on by default), then run a turn.", status2.path ? /* @__PURE__ */ React.createElement("div", { className: "mt-1 font-mono text-xs" }, status2.path) : null);
    }
    if (selected) {
      const spans = detailSpans || [];
      const { roots } = liveTreeFromSpans(spans);
      return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, /* @__PURE__ */ React.createElement(LiveTraceDetail, { trace: { ...selected, spans }, roots, loading: detailSpans === null, onBack: () => setSelected(null) }));
    }
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, /* @__PURE__ */ React.createElement("div", { className: "flex items-center justify-between" }, /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2.5" }, /* @__PURE__ */ React.createElement(Pulse, { active: !paused && ((status2 == null ? void 0 : status2.spans) || 0) > 0 }), /* @__PURE__ */ React.createElement("span", { className: "text-base font-semibold tracking-tight" }, "Live agent activity"), /* @__PURE__ */ React.createElement("span", { className: "text-xs text-muted-foreground" }, fmtInt(status2 == null ? void 0 : status2.spans), " spans buffered", lastSession ? /* @__PURE__ */ React.createElement(React.Fragment, null, " ", "\xB7 session ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, String(lastSession).slice(0, 12))) : null)), /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: () => setPaused((p) => !p), title: paused ? "resume following" : "stop following" }, paused ? /* @__PURE__ */ React.createElement(IconPlay, { size: 12 }) : /* @__PURE__ */ React.createElement(IconPause, { size: 12 }), /* @__PURE__ */ React.createElement("span", { className: "ml-1" }, paused ? "Resume" : "Pause"))), error ? /* @__PURE__ */ React.createElement(ErrorBanner, { error }) : null, (status2 == null ? void 0 : status2.write_error) ? /* @__PURE__ */ React.createElement(ErrorBanner, { error: `0: ${status2.write_error}`, prefix: "Local store write failed" }) : null, /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2" }, /* @__PURE__ */ React.createElement(MiniLabel, null, "last ", WINDOW_H, "h \xB7 up to ", PAGE, " newest turns")), /* @__PURE__ */ React.createElement("div", { className: "otel-kpi-grid" }, /* @__PURE__ */ React.createElement(Stat, { label: "Cost", value: stats.cost != null ? fmtCost(stats.cost) : null, accent: "cost", unknownText: "no pricing data" }), /* @__PURE__ */ React.createElement(Stat, { label: "Tokens", value: stats.tokens != null ? fmtInt(stats.tokens) : null, unknownText: "not recorded" }), /* @__PURE__ */ React.createElement(Stat, { label: "Turns", value: fmtInt(stats.turns) }), /* @__PURE__ */ React.createElement(Stat, { label: "Spans", value: stats.spans != null ? fmtInt(stats.spans) : null, unknownText: "unknown" }), /* @__PURE__ */ React.createElement(Stat, { label: "Errors", value: fmtInt(stats.errors), accent: stats.errors ? "error" : void 0 })), /* @__PURE__ */ React.createElement("div", { className: "otel-card-bg flex items-center gap-4 border border-border px-3 py-2" }, /* @__PURE__ */ React.createElement(MiniLabel, null, "activity \xB7 spans per ", BUCKET_S, " s \xB7 last ", BUCKETS * BUCKET_S, " s"), /* @__PURE__ */ React.createElement("div", { className: "otel-w-44" }, /* @__PURE__ */ React.createElement(Sparkline, { values: buckets, label: `spans finished per ${BUCKET_S} seconds over the last ${BUCKETS * BUCKET_S} seconds` })), /* @__PURE__ */ React.createElement("div", { className: "ml-auto flex flex-wrap gap-3" }, Object.keys(stats.byKind).sort((a, b) => (stats.byKind[b] || 0) - (stats.byKind[a] || 0)).slice(0, 7).map((k) => /* @__PURE__ */ React.createElement(
      "span",
      {
        key: k,
        className: "inline-flex items-center gap-1.5 text-[11px] text-muted-foreground",
        title: `${stats.byKind[k]} turn${stats.byKind[k] === 1 ? "" : "s"} rooted in a ${k} span`
      },
      /* @__PURE__ */ React.createElement("span", { className: "otel-w-2 inline-block h-2 rounded-full", style: { background: KIND_COLOR[k] }, "aria-hidden": true }),
      k,
      " ",
      stats.byKind[k]
    )))), /* @__PURE__ */ React.createElement("div", { className: "flex items-center justify-between pt-1" }, /* @__PURE__ */ React.createElement(MiniLabel, null, "recent turns"), /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-3 text-[11px] text-muted-foreground" }, /* @__PURE__ */ React.createElement(
      Toggle,
      {
        checked: showPings,
        onChange: setShowPings,
        label: `show MCP pings and handshakes${hiddenPings ? ` (${hiddenPings} hidden)` : ""}`,
        Switch: Checkbox
      }
    ), /* @__PURE__ */ React.createElement("span", null, "open a turn to see its span waterfall"))), /* @__PURE__ */ React.createElement("div", { className: "flex flex-col gap-2" }, shown.length === 0 && loaded ? /* @__PURE__ */ React.createElement(Empty, { title: "Waiting for activity\u2026" }, "Run a Hermes turn (CLI, Telegram, anything). Each turn appears here as a card \u2014 open it to see every span, timing and attribute. No backend required.") : shown.map((t) => /* @__PURE__ */ React.createElement(TraceCard, { key: t.traceId, row: t, onSelect: (r) => setSelected(r.raw) }))));
  }

  // src/filters.tsx
  var SUPPORT_NOTE = {
    client: "applied after the backend answers: a page can come back short",
    none: "this source ignores this field"
  };
  function Field({
    label,
    children,
    className,
    support
  }) {
    const note = support && SUPPORT_NOTE[support];
    const off = support === "none";
    return /* @__PURE__ */ React.createElement("div", { className: cn("space-y-1", off ? "otel-field-off" : "", className), title: note || void 0 }, /* @__PURE__ */ React.createElement(Label, { className: "text-[10px] uppercase tracking-wide text-muted-foreground" }, label, support === "client" ? /* @__PURE__ */ React.createElement("span", { className: "otel-field-note" }, " \xB7 after fetch") : support === "none" ? /* @__PURE__ */ React.createElement("span", { className: "otel-field-note" }, " \xB7 ignored") : null), children);
  }
  function FilterBar({
    filters,
    onChange,
    onSubmit,
    backend,
    status: status2,
    busy,
    support,
    hide
  }) {
    const set = (k, v) => onChange({ ...filters, [k]: v });
    const sup = (k) => fieldSupport(support, k);
    const show = (k) => !hide || !hide.includes(k);
    const input = (k, placeholder, type = "text") => {
      var _a;
      return /* @__PURE__ */ React.createElement(
        Input,
        {
          className: "h-8",
          type,
          placeholder,
          value: String((_a = filters[k]) != null ? _a : ""),
          onChange: (e) => set(k, e.target.value),
          "aria-label": String(k),
          min: type === "number" ? 0 : void 0
        }
      );
    };
    const lang = (status2 == null ? void 0 : status2.query_lang_label) || "";
    const rawLabel = !lang ? "native query" : /filter$/i.test(lang.trim()) ? lang : `${lang} query`;
    return /* @__PURE__ */ React.createElement(
      "form",
      {
        className: "space-y-2",
        onSubmit: (e) => {
          e.preventDefault();
          onSubmit();
        }
      },
      /* @__PURE__ */ React.createElement("div", { className: "otel-search-grid" }, show("status") ? /* @__PURE__ */ React.createElement(Field, { label: "status", support: sup("status") }, /* @__PURE__ */ React.createElement(Select, { value: filters.status, onValueChange: (v) => set("status", v), className: "h-8", "aria-label": "status" }, /* @__PURE__ */ React.createElement(SelectOption, { value: "" }, "any"), /* @__PURE__ */ React.createElement(SelectOption, { value: "ok" }, "ok"), /* @__PURE__ */ React.createElement(SelectOption, { value: "error" }, "error"))) : null, show("kind") ? /* @__PURE__ */ React.createElement(Field, { label: "kind", support: sup("kind") }, /* @__PURE__ */ React.createElement(Select, { value: filters.kind, onValueChange: (v) => set("kind", v), className: "h-8", "aria-label": "kind" }, /* @__PURE__ */ React.createElement(SelectOption, { value: "" }, "any"), KINDS.map((k) => /* @__PURE__ */ React.createElement(SelectOption, { key: k, value: k }, k)))) : null, show("tool") ? /* @__PURE__ */ React.createElement(Field, { label: "tool", support: sup("tool") }, input("tool", "terminal")) : null, show("model") ? /* @__PURE__ */ React.createElement(Field, { label: "model", support: sup("model") }, input("model", backend ? "exact model name" : "substring")) : null, show("session") ? /* @__PURE__ */ React.createElement(Field, { label: "session id", support: sup("session") }, input("session", "20260920_0814\u2026")) : null, show("minDurationMs") ? /* @__PURE__ */ React.createElement(Field, { label: "min duration (ms)", support: sup("minDurationMs") }, input("minDurationMs", "0", "number")) : null, show("text") ? /* @__PURE__ */ React.createElement(Field, { label: "text", support: sup("text") }, input("text", backend ? "in the prompt" : "anywhere in attributes")) : null, show("traceId") ? /* @__PURE__ */ React.createElement(Field, { label: "trace id", support: sup("traceId") }, input("traceId", "trace id")) : null, /* @__PURE__ */ React.createElement(Field, { label: "lookback" }, /* @__PURE__ */ React.createElement(Select, { value: String(filters.lookback), onValueChange: (v) => set("lookback", Number(v)), className: "h-8", "aria-label": "lookback" }, LOOKBACKS.map((l) => /* @__PURE__ */ React.createElement(SelectOption, { key: l.hours, value: String(l.hours) }, l.label))))),
      backend && (show("q") || show("service")) ? /* @__PURE__ */ React.createElement("div", { className: "otel-search-grid" }, show("q") ? /* @__PURE__ */ React.createElement(Field, { label: rawLabel, className: "otel-span-2", support: sup("q") }, input("q", (status2 == null ? void 0 : status2.raw_placeholder) || "")) : null, show("service") ? /* @__PURE__ */ React.createElement(Field, { label: "service", support: sup("service") }, input("service", "any")) : null, show("rootsOnly") ? /* @__PURE__ */ React.createElement(
        "label",
        {
          className: "otel-self-end inline-flex cursor-pointer items-center gap-1.5 pb-2 text-xs text-muted-foreground",
          title: sup("rootsOnly") === "client" ? SUPPORT_NOTE.client : "list whole turns, not every matching span"
        },
        /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: filters.rootsOnly, onChange: (e) => set("rootsOnly", e.target.checked) }),
        "roots only",
        sup("rootsOnly") === "client" ? " \xB7 after fetch" : ""
      ) : null) : null,
      /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2" }, /* @__PURE__ */ React.createElement(Button, { type: "submit", size: "sm", disabled: !!busy }, busy ? "Searching\u2026" : "Search"), /* @__PURE__ */ React.createElement(
        Button,
        {
          type: "button",
          variant: "outline",
          size: "sm",
          title: "clear every field; keeps the lookback and roots-only",
          onClick: () => onChange(clearedFilters(filters))
        },
        "Clear"
      ))
    );
  }

  // src/sessions.tsx
  var POLL_MS3 = 1e4;
  var PAGE2 = 50;
  function SessionCard({ row, open, onToggle, children, partial }) {
    const lookback = sessionLookback(row.startNs);
    return /* @__PURE__ */ React.createElement("div", { className: row.errors ? "otel-card-bg border border-destructive/30" : "otel-card-bg border border-border" }, /* @__PURE__ */ React.createElement(
      Clickable,
      {
        onActivate: onToggle,
        toggle: true,
        open,
        label: `${open ? "collapse" : "expand"} session ${row.session}`,
        className: "otel-row flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
      },
      /* @__PURE__ */ React.createElement("span", { className: "font-mono text-sm", title: row.session }, row.session),
      row.platform ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "text-[10px]" }, row.platform) : null,
      row.errors ? /* @__PURE__ */ React.createElement(Badge, { variant: "destructive", className: "text-[10px]" }, row.errors, " error", row.errors === 1 ? "" : "s") : null,
      partial ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "text-[10px]", title: "grouped from the traces on this page of results, not the whole session" }, "this page only") : null,
      /* @__PURE__ */ React.createElement("span", { className: "ml-auto flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground" }, row.model ? /* @__PURE__ */ React.createElement("span", { className: "font-mono text-foreground/80" }, row.model) : null, /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, row.turns, " turn", row.turns === 1 ? "" : "s"), row.spans != null ? /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, row.spans, " spans") : null, row.toolCalls != null ? /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, row.toolCalls, " tool call", row.toolCalls === 1 ? "" : "s") : null, row.tokens != null ? /* @__PURE__ */ React.createElement("span", { className: "tabular-nums" }, fmtTokens(row.tokens), " tok") : null, row.subagentTokens ? /* @__PURE__ */ React.createElement("span", { className: "tabular-nums", title: "tokens of the turns' top-level delegations, on top of the turns' own" }, "+", fmtTokens(row.subagentTokens), " sub-agents") : null, row.cost != null ? /* @__PURE__ */ React.createElement("span", { className: "tabular-nums otel-c-cost" }, fmtCostExact(row.cost)) : null, /* @__PURE__ */ React.createElement("span", { className: "tabular-nums", title: "wall time from the first turn's start to the last turn's end" }, fmtDurationMs((row.endNs - row.startNs) / 1e6), " wall"), /* @__PURE__ */ React.createElement(
        "button",
        {
          type: "button",
          className: "otel-link text-[11px]",
          title: "this session's log lines and events",
          onClick: (e) => {
            e.stopPropagation();
            navigate({ tab: "logs", session: row.session, trace: "", lookback: String(lookback) });
          }
        },
        "logs"
      ), /* @__PURE__ */ React.createElement("span", { title: `${fmtAbsTime(row.startNs)} \u2192 ${fmtAbsTime(row.endNs)}` }, fmtTimeAgo(row.endNs)))
    ), open ? /* @__PURE__ */ React.createElement("div", { className: "border-t border-border/60 px-3 py-2" }, children) : null);
  }
  function LiveSessions({
    filters,
    wantedSession,
    onSelectTrace,
    active
  }) {
    const [rows, setRows] = useState([]);
    const [hasMore, setHasMore] = useState(false);
    const [limit, setLimit] = useState(PAGE2);
    const [error, setError] = useState(null);
    const [open, setOpen] = useState(wantedSession || null);
    const [turns, setTurns] = useState({});
    const [loaded, setLoaded] = useState(false);
    const load = useCallback(async () => {
      try {
        const r = await client.liveSessions(filters.lookback, limit);
        setRows(r.sessions || []);
        setHasMore(!!r.has_more);
        setError(null);
      } catch (e) {
        setError(e);
      } finally {
        setLoaded(true);
      }
    }, [filters.lookback, limit]);
    useEffect(() => {
      load();
    }, [load]);
    usePolling(load, POLL_MS3, active);
    const loadTurns = useCallback(
      async (sid) => {
        try {
          const traces = await client.liveSessionTurns(filters, sid, 200);
          setTurns((prev) => ({ ...prev, [sid]: traces }));
        } catch {
          setTurns((prev) => ({ ...prev, [sid]: [] }));
        }
      },
      [filters]
    );
    useEffect(() => {
      if (open) loadTurns(open);
    }, [open, loadTurns, rows]);
    const toggle = (sid) => setOpen((o) => o === sid ? null : sid);
    if (error) return /* @__PURE__ */ React.createElement(ErrorBanner, { error, prefix: "Sessions" });
    const shown = wantedSession ? rows.filter((r) => r.session === wantedSession) : rows;
    if (loaded && !shown.length)
      return /* @__PURE__ */ React.createElement(
        Empty,
        {
          title: wantedSession ? `Session ${wantedSession} is not in the last ${lookbackLabel(filters.lookback)}` : `No sessions in the last ${lookbackLabel(filters.lookback)}`
        },
        "Turns carry ",
        /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, "hermes.session_id"),
        "; sessions group them.",
        wantedSession ? /* @__PURE__ */ React.createElement("div", { className: "mt-2" }, /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: () => navigate({ tab: "traces", view: "sessions", session: "", trace: "" }) }, "show every session")) : null
      );
    return /* @__PURE__ */ React.createElement("div", { className: "flex flex-col gap-2" }, /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, wantedSession ? /* @__PURE__ */ React.createElement(React.Fragment, null, "one session \xB7", " ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-link", onClick: () => navigate({ tab: "traces", view: "sessions", session: "", trace: "" }) }, "show every session")) : `${rows.length} session${rows.length === 1 ? "" : "s"} \xB7 click one to see its turns in order`), shown.map((row) => /* @__PURE__ */ React.createElement(SessionCard, { key: row.session, row, open: open === row.session, onToggle: () => toggle(row.session) }, turns[row.session] ? turns[row.session].length ? /* @__PURE__ */ React.createElement("div", { className: "flex flex-col gap-1.5" }, turns[row.session].slice().sort((a, b) => a.startNs - b.startNs).map((t) => /* @__PURE__ */ React.createElement(TraceCard, { key: t.traceId, row: { ...rowFromLive(t) }, onSelect: () => onSelectTrace(t) })), turns[row.session].length >= 200 ? /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, "Showing the first 200 turns of this session.") : null) : /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, "No turns in this window.") : /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, "Loading\u2026"))), hasMore && !wantedSession ? /* @__PURE__ */ React.createElement("div", { className: "flex justify-center" }, /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: () => setLimit((n) => n + PAGE2) }, "Show more sessions")) : null);
  }
  function BackendSessions({ rows, wantedSession, renderTrace }) {
    const [open, setOpen] = useState(wantedSession || null);
    const grouped = groupBySession(rows.map((r) => r.raw));
    const fromTrace = grouped.filter((r) => r.fromTrace).length;
    if (!rows.length) return null;
    const byId = {};
    for (const t of rows) byId[t.traceId] = t;
    const shown = wantedSession ? grouped.filter((r) => r.session === wantedSession) : grouped;
    return /* @__PURE__ */ React.createElement("div", { className: "flex flex-col gap-2" }, /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, shown.length, " session", shown.length === 1 ? "" : "s", " grouped from the ", rows.length, " results on this page", fromTrace ? ` \xB7 ${fromTrace} without a session id, each shown as its own session (named by its trace id)` : "", wantedSession ? /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-link", onClick: () => navigate({ tab: "traces", view: "sessions", session: "", trace: "" }) }, "show every session")) : null), shown.map((row) => /* @__PURE__ */ React.createElement(SessionCard, { key: row.session, row, open: open === row.session, partial: true, onToggle: () => setOpen(open === row.session ? null : row.session) }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-col gap-1.5" }, row.traceIds.map((id) => byId[id]).filter(Boolean).sort((a, b) => a.startNs - b.startNs).map((t) => renderTrace(t))))));
  }

  // src/traces.tsx
  var POLL_MS4 = 3e3;
  var PAGE3 = 50;
  var VIEW_KEY = "hermes_otel.tracesView";
  function readView() {
    try {
      return localStorage.getItem(VIEW_KEY) === "sessions" ? "sessions" : "turns";
    } catch {
      return "turns";
    }
  }
  function useTracePaging(initialNav) {
    const [filters, setFilters] = useState(() => traceFiltersFromNav(initialNav));
    const [applied, setApplied] = useState(() => traceFiltersFromNav(initialNav));
    const [cursors, setCursors] = useState(() => cursorsFromNav(initialNav.before));
    const before = cursorOf(cursors);
    useEffect(() => {
      writeNav({ ...navFromTraceFilters(applied), before: navFromCursors(cursors) });
    }, [applied, cursors]);
    const submit = () => {
      setApplied(filters);
      setCursors([]);
    };
    const older = (next) => setCursors((c) => olderCursors(c, next));
    const newer = () => setCursors(newerCursors);
    const newest = () => setCursors([]);
    return { filters, setFilters, applied, submit, cursors, before, older, newer, newest, page: cursors.length + 1 };
  }
  function LiveTraces({ view, wanted, active }) {
    const paging = useTracePaging(wanted);
    const { applied, before } = paging;
    const [page, setPage] = useState(EMPTY_PAGE);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [selected, setSelected] = useState(null);
    const [detailSpans, setDetailSpans] = useState(null);
    const [showPings, setShowPings] = useState(false);
    const [paused, setPaused] = useState(false);
    const inflight = useRef(false);
    const load = useCallback(async () => {
      if (inflight.current) return;
      inflight.current = true;
      try {
        setPage(await client.liveTraces(applied, PAGE3, before));
        setError(null);
      } catch (e) {
        setError(e);
      } finally {
        inflight.current = false;
        setLoading(false);
      }
    }, [applied, before]);
    useEffect(() => {
      setLoading(true);
      load();
    }, [load]);
    usePolling(load, POLL_MS4, active && !paused && !selected && view === "turns" && !before);
    const loadDetail = useCallback(async (id) => {
      return client.liveTrace(id);
    }, []);
    useEffect(() => {
      if (!selected) return;
      setDetailSpans(null);
      loadDetail(selected.traceId).then((r) => {
        setDetailSpans(r.spans || []);
        if (r.trace) setSelected((s2) => s2 && s2.traceId === selected.traceId ? { ...s2, ...r.trace } : s2);
      }).catch(() => setDetailSpans([]));
    }, [selected == null ? void 0 : selected.traceId, loadDetail]);
    const refreshDetail = useCallback(() => {
      if (!selected) return;
      loadDetail(selected.traceId).then((r) => setDetailSpans(r.spans || [])).catch(() => void 0);
    }, [selected == null ? void 0 : selected.traceId, loadDetail]);
    usePolling(refreshDetail, POLL_MS4, active && !!selected && (!!selected.partial || detailSpans != null && !findRoot(detailSpans)));
    useEffect(() => {
      if (!wanted.trace) return;
      loadDetail(wanted.trace).then((r) => {
        if (r.trace) setSelected({ ...r.trace, spans: r.spans });
      }).catch((e) => setError(e));
    }, [wanted.trace, loadDetail]);
    useEffect(() => {
      if (selected) writeNav({ trace: String(selected.traceId) });
      else if (!wanted.trace) writeNav({ trace: "" });
    }, [selected, wanted.trace]);
    if (selected) {
      const spans = detailSpans || [];
      const { roots } = liveTreeFromSpans(spans);
      const trace = { ...selected, spans };
      return /* @__PURE__ */ React.createElement("div", { className: "space-y-2" }, /* @__PURE__ */ React.createElement(
        LiveTraceDetail,
        {
          trace,
          roots,
          loading: detailSpans === null,
          onBack: () => {
            setSelected(null);
            writeNav({ trace: "" });
          }
        }
      ));
    }
    const pingCount = page.rows.filter((t) => isMcpTraffic(t.rootName, t.error)).length;
    const shown = showPings ? page.rows : page.rows.filter((t) => !isMcpTraffic(t.rootName, t.error));
    const oldest = shown.length ? shown[shown.length - 1] : null;
    const newestRow = shown.length ? shown[0] : null;
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, /* @__PURE__ */ React.createElement(Card, null, /* @__PURE__ */ React.createElement(CardContent, { className: "space-y-3 pt-4" }, /* @__PURE__ */ React.createElement(
      FilterBar,
      {
        filters: paging.filters,
        onChange: paging.setFilters,
        onSubmit: paging.submit,
        backend: false,
        busy: loading,
        support: null,
        hide: view === "sessions" ? ["status", "kind", "tool", "model", "minDurationMs", "text", "traceId", "q", "service", "rootsOnly"] : void 0
      }
    ))), error ? /* @__PURE__ */ React.createElement(ErrorBanner, { error }) : null, view === "sessions" ? /* @__PURE__ */ React.createElement(LiveSessions, { filters: applied, wantedSession: wanted.session || "", onSelectTrace: setSelected, active }) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-3 text-xs text-muted-foreground" }, /* @__PURE__ */ React.createElement("span", null, shown.length, page.total != null ? ` of ${page.total}` : "", " trace", page.total === 1 ? "" : "s", isDefaultFilters({ ...applied, lookback: DEFAULT_FILTERS.lookback }) ? "" : " matching", " in the last ", lookbackLabel(applied.lookback), before ? " \xB7 older page, not following" : paused ? " \xB7 paused" : " \xB7 following"), /* @__PURE__ */ React.createElement(
      Toggle,
      {
        checked: showPings,
        onChange: setShowPings,
        label: `show MCP pings and handshakes${pingCount ? ` (${pingCount})` : ""}`,
        Switch: Checkbox
      }
    ), /* @__PURE__ */ React.createElement(
      Button,
      {
        variant: "outline",
        size: "sm",
        className: "ml-auto",
        onClick: () => setPaused((p) => !p),
        disabled: !!before,
        title: before ? "an older page does not follow" : paused ? "resume following new turns" : "stop following new turns"
      },
      paused ? /* @__PURE__ */ React.createElement(IconPlay, { size: 12 }) : /* @__PURE__ */ React.createElement(IconPause, { size: 12 }),
      /* @__PURE__ */ React.createElement("span", { className: "ml-1" }, paused ? "Resume" : "Pause")
    )), shown.length === 0 && !loading ? /* @__PURE__ */ React.createElement(Empty, { title: page.total ? "Nothing matched" : before ? "No older traces" : "No traces yet" }, page.total ? "Widen the lookback or clear a filter." : before ? /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: paging.newer }, "\u2190 Back to the newer page") : "Run a Hermes turn \u2014 each turn appears here as a trace you can open into a span waterfall. No backend needed.") : /* @__PURE__ */ React.createElement("div", { className: "flex flex-col gap-2" }, shown.map((t) => /* @__PURE__ */ React.createElement(TraceCard, { key: t.traceId, row: t, onSelect: (r) => setSelected(r.raw) }))), shown.length || before ? /* @__PURE__ */ React.createElement(
      Pager,
      {
        page: paging.page,
        hasMore: page.hasMore,
        onNewest: paging.newest,
        onNewer: paging.newer,
        onOlder: () => paging.older(page.nextBefore),
        range: oldest && newestRow ? `${new Date(oldest.startNs / 1e6).toLocaleTimeString()} \u2192 ${new Date(newestRow.startNs / 1e6).toLocaleTimeString()}` : ""
      }
    ) : null));
  }
  function StatusBar({ status: status2, onRefresh }) {
    if (!status2) return null;
    const configured = status2.configured;
    const entry = (status2.available || []).find((b) => b.name === status2.active) || null;
    const caps = [configured ? "traces" : null, (entry == null ? void 0 : entry.metrics) || status2.metrics ? "metrics" : null, (entry == null ? void 0 : entry.logs) || status2.logs ? "logs" : null].filter(Boolean);
    return /* @__PURE__ */ React.createElement("div", { className: "flex items-start justify-between gap-3" }, /* @__PURE__ */ React.createElement("div", { className: "min-w-0 flex-1 space-y-1.5" }, /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2" }, /* @__PURE__ */ React.createElement("span", { className: cn("h-2.5 w-2.5 rounded-full", configured ? "otel-pulse-dot" : "bg-muted-foreground/40"), "aria-hidden": true }), /* @__PURE__ */ React.createElement("span", { className: "text-base font-semibold tracking-tight" }, configured ? status2.name || status2.type : "Not configured"), configured && status2.type && status2.type !== status2.name ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "text-[10px] uppercase" }, status2.type) : null, caps.map((c) => /* @__PURE__ */ React.createElement(Badge, { key: c, variant: "secondary", className: "text-[10px]" }, c)), status2.query_backend_pin && status2.query_backend_pin === status2.active ? /* @__PURE__ */ React.createElement("span", { className: "text-[10px] text-muted-foreground" }, "default (query_backend)") : null, status2.default_service ? /* @__PURE__ */ React.createElement("span", { className: "text-[10px] text-muted-foreground", title: "service the adapter searches when the service field is empty" }, "service ", status2.default_service) : null), configured && status2.query_url ? /* @__PURE__ */ React.createElement("div", { className: "truncate font-mono text-xs text-muted-foreground" }, status2.query_url) : null), /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: onRefresh }, "Refresh"));
  }
  function BackendTraceDetail({
    row,
    detail,
    loading,
    error,
    onBack,
    source,
    status: status2
  }) {
    var _a;
    const tree = useMemo(() => detail ? buildSpanTree(detail.batches || detail.trace && detail.trace.batches) : { roots: [], all: [] }, [detail]);
    const rootSpan = tree.roots[0] || null;
    const rootAttrs = rootSpan ? rootSpan._attrs : traceAttrs(row.raw);
    const durationMs = rootSpan ? rootSpan.durationMs : row.durationMs;
    const isError = tree.all.some((s2) => {
      var _a2, _b, _c;
      return ((_c = (_a2 = s2.status) == null ? void 0 : _a2.code) != null ? _c : (_b = s2.status) == null ? void 0 : _b.statusCode) === 2;
    }) || row.error;
    const startNs = tree.all.length ? Math.min(...tree.all.map((s2) => s2.startNs)) : row.startNs;
    const endNs = tree.all.length ? Math.max(...tree.all.map((s2) => s2.endNs)) : row.endNs;
    return /* @__PURE__ */ React.createElement(Card, null, /* @__PURE__ */ React.createElement(CardHeader, { className: "otel-space-y-0" }, /* @__PURE__ */ React.createElement(
      TraceHeader,
      {
        title: (rootSpan == null ? void 0 : rootSpan.name) || row.rootName || "\u2014",
        traceId: row.traceId,
        service: row.service,
        durationMs,
        rootAttrs,
        spans: tree.all.map((s2) => ({ name: s2.name, attributes: s2._attrs })),
        error: isError,
        truncated: !!(detail == null ? void 0 : detail.truncated),
        spanCount: (_a = detail == null ? void 0 : detail.span_count) != null ? _a : row.spanCount,
        uiUrl: (detail == null ? void 0 : detail.ui_url) || null,
        uiLabel: (status2 == null ? void 0 : status2.name) || (status2 == null ? void 0 : status2.type) || null,
        source,
        onBack
      }
    )), /* @__PURE__ */ React.createElement(CardContent, null, loading ? /* @__PURE__ */ React.createElement("div", { className: "py-8 text-center text-sm text-muted-foreground" }, "Loading trace\u2026") : null, error ? /* @__PURE__ */ React.createElement(ErrorBanner, { error, prefix: "Trace" }) : null, !loading && !error ? /* @__PURE__ */ React.createElement(
      TraceTabs,
      {
        traceId: row.traceId,
        source,
        logsAvailable: !!(status2 == null ? void 0 : status2.logs),
        spans: /* @__PURE__ */ React.createElement(SpanTreeView, { roots: tree.roots, source }),
        raw: detail,
        windowNs: [startNs, endNs]
      }
    ) : null));
  }
  function BackendTraces({
    status: status2,
    onRefresh,
    source,
    view,
    wanted,
    support,
    active
  }) {
    const paging = useTracePaging(wanted);
    const { applied, before } = paging;
    const [page, setPage] = useState(null);
    const [showPings, setShowPings] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [selected, setSelected] = useState(null);
    const [detail, setDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState(null);
    const inflight = useRef(false);
    const byId = (id) => ({
      traceId: id,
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
      raw: { traceID: id },
      subagents: null
    });
    const search = useCallback(async () => {
      if (!(status2 == null ? void 0 : status2.configured) || inflight.current) return;
      const id = applied.traceId.trim();
      if (id) {
        setSelected(byId(id));
        return;
      }
      inflight.current = true;
      setLoading(true);
      setError(null);
      try {
        setPage(await client.searchTraces(applied, source, PAGE3, before));
      } catch (e) {
        setError(e);
        setPage(EMPTY_PAGE);
      } finally {
        inflight.current = false;
        setLoading(false);
      }
    }, [applied, before, status2 == null ? void 0 : status2.configured, source]);
    useEffect(() => {
      setSelected(null);
      search();
    }, [search]);
    usePolling(search, POLL_MS4 * 5, active && view === "turns" && !selected && !before && !!(status2 == null ? void 0 : status2.configured));
    useEffect(() => {
      if (wanted.trace && (status2 == null ? void 0 : status2.configured)) setSelected(byId(wanted.trace));
    }, [wanted.trace, status2 == null ? void 0 : status2.configured]);
    useEffect(() => {
      if (selected) writeNav({ trace: selected.traceId });
      else if (!wanted.trace) writeNav({ trace: "" });
    }, [selected, wanted.trace]);
    useEffect(() => {
      if (!selected) return;
      setDetail(null);
      setDetailError(null);
      setDetailLoading(true);
      client.backendTrace(source, selected.traceId).then(setDetail).catch((e) => setDetailError(e)).finally(() => setDetailLoading(false));
    }, [selected, source]);
    if (!(status2 == null ? void 0 : status2.configured))
      return /* @__PURE__ */ React.createElement(Card, null, /* @__PURE__ */ React.createElement(CardContent, { className: "space-y-2 pt-4 text-sm text-muted-foreground" }, /* @__PURE__ */ React.createElement("p", null, (status2 == null ? void 0 : status2.reason) || "No queryable trace backend configured."), /* @__PURE__ */ React.createElement("p", { className: "text-xs" }, "That's fine \u2014 the ", /* @__PURE__ */ React.createElement("span", { className: "font-medium text-foreground" }, "Live"), " source needs no backend. Add a backend of a queryable type to browse historical traces here: ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, ((status2 == null ? void 0 : status2.queryable_types) || []).join(", ") || "none available"), ".")));
    if (selected)
      return /* @__PURE__ */ React.createElement(
        BackendTraceDetail,
        {
          row: selected,
          detail,
          loading: detailLoading,
          error: detailError,
          onBack: () => {
            setSelected(null);
            writeNav({ trace: "" });
          },
          source,
          status: status2
        }
      );
    const rows = (page == null ? void 0 : page.rows) || [];
    const pingCount = rows.filter((t) => isMcpTraffic(t.rootName, t.error)).length;
    const shown = showPings ? rows : rows.filter((t) => !isMcpTraffic(t.rootName, t.error));
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, /* @__PURE__ */ React.createElement(Card, null, /* @__PURE__ */ React.createElement(CardContent, { className: "space-y-3 pt-4" }, /* @__PURE__ */ React.createElement(StatusBar, { status: status2, onRefresh }), /* @__PURE__ */ React.createElement(
      FilterBar,
      {
        filters: paging.filters,
        onChange: paging.setFilters,
        onSubmit: paging.submit,
        backend: true,
        status: status2,
        busy: loading,
        support,
        hide: view === "sessions" ? ["traceId"] : void 0
      }
    ), /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center justify-between gap-3" }, /* @__PURE__ */ React.createElement("span", { className: "text-xs text-muted-foreground" }, page == null ? "Searching\u2026" : `${shown.length} trace${shown.length === 1 ? "" : "s"} on this page`, (page == null ? void 0 : page.ignored.length) ? /* @__PURE__ */ React.createElement("span", { title: "fields this backend's adapter does not honour" }, " \xB7 ignored: ", page.ignored.join(", ")) : null), /* @__PURE__ */ React.createElement(
      Toggle,
      {
        checked: showPings,
        onChange: setShowPings,
        label: `show MCP pings and handshakes${pingCount ? ` (${pingCount})` : ""}`,
        Switch: Checkbox
      }
    )))), error ? /* @__PURE__ */ React.createElement(ErrorBanner, { error, prefix: "Search" }) : null, page && shown.length > 0 ? view === "sessions" ? /* @__PURE__ */ React.createElement(
      BackendSessions,
      {
        rows: shown,
        wantedSession: wanted.session || "",
        renderTrace: (t) => /* @__PURE__ */ React.createElement(TraceCard, { key: t.traceId, row: t, onSelect: setSelected })
      }
    ) : /* @__PURE__ */ React.createElement("div", { className: "flex flex-col gap-2" }, shown.map((t) => /* @__PURE__ */ React.createElement(TraceCard, { key: t.traceId, row: t, onSelect: setSelected }))) : page && shown.length === 0 && !error ? /* @__PURE__ */ React.createElement(Empty, { title: before ? "No older traces" : "No traces matched" }, pingCount ? `Only MCP pings and handshakes matched (${pingCount} hidden): show them with the switch above.` : before ? /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: paging.newer }, "\u2190 Back to the newer page") : "Widen the lookback or run a turn.") : null, page && (shown.length || before) ? /* @__PURE__ */ React.createElement(Pager, { page: paging.page, hasMore: page.hasMore, onNewest: paging.newest, onNewer: paging.newer, onOlder: () => paging.older(page.nextBefore) }) : null);
  }
  function TracesPage() {
    const { source, setSource, status: status2, refresh, isLocal, filters } = useSource();
    const active = useActive();
    const [nav, setNav] = useState(() => readNav());
    const [view, setViewState] = useState(nav.view || readView());
    const setView = (v) => {
      try {
        localStorage.setItem(VIEW_KEY, v);
      } catch {
      }
      setViewState(v);
      writeNav({ view: v });
    };
    useEffect(() => {
      const onNav = (e) => {
        const d = e.detail || {};
        if (d.tab && d.tab !== "traces") return;
        if (d.source) setSource(d.source);
        if (d.view) setViewState(d.view);
        setNav({ ...readNav(), ...d });
      };
      window.addEventListener(NAV_EVENT, onNav);
      return () => window.removeEventListener(NAV_EVENT, onNav);
    }, [setSource]);
    useEffect(() => {
      if (active) writeNav({ tab: "traces", source: source === LOCAL ? "" : source, view });
    }, [source, view, active]);
    const key = `${source}:${nav.trace || ""}:${nav.session || ""}`;
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center justify-between gap-2" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-3" }, /* @__PURE__ */ React.createElement(SourceSelect, { source, onChange: setSource, status: status2, need: "traces" }), /* @__PURE__ */ React.createElement(
      Segmented,
      {
        value: view,
        onChange: setView,
        label: "turns or sessions",
        options: [
          { id: "turns", label: "Turns" },
          { id: "sessions", label: "Sessions" }
        ]
      }
    )), isLocal ? /* @__PURE__ */ React.createElement(MiniLabel, null, "queried from the in-process store") : null), isLocal ? /* @__PURE__ */ React.createElement(LiveTraces, { key, view, wanted: nav, active }) : /* @__PURE__ */ React.createElement(BackendTraces, { key, status: status2, onRefresh: refresh, source, view, wanted: nav, support: filters, active }));
  }

  // src/core/metrics-lib.ts
  var UNITS = {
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
    return UNITS[name] || UNITS[metricOtlpName(name)] || "";
  }
  function metricsQueryable(status2, source, isLocal) {
    if (isLocal) return true;
    const entry = ((status2 == null ? void 0 : status2.available) || []).find((b) => b.name === source) || null;
    return !!((entry == null ? void 0 : entry.metrics) || (status2 == null ? void 0 : status2.active) === source && (status2 == null ? void 0 : status2.metrics));
  }
  function metricSources(status2) {
    return ((status2 == null ? void 0 : status2.available) || []).filter((b) => b.metrics).map((b) => b.name);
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
  function overviewHeadlines(panels, isLocal) {
    var _a, _b, _c, _d, _e, _f;
    const tokens = panels.tokens || null;
    const cost = panels.cost || null;
    const calls = panels.calls || null;
    const tools = panels.tools || null;
    const toolCallsB = panels.toolcalls || null;
    const toolCalls = isLocal ? tools ? fmtInt(tools.points) : null : toolCallsB ? fmtInt(Math.round(seriesTotal(toolCallsB))) : null;
    const totalCost = cost && cost.points ? seriesTotal(cost) : null;
    const tokenRows = totalsByLabel(tokens);
    const cacheRows = totalsByLabel(panels.cache || null);
    const cacheRead = (_d = (_c = (_a = tokenRows.find((r) => /cache/i.test(r.label))) == null ? void 0 : _a.value) != null ? _c : (_b = cacheRows.find((r) => /read|hit/i.test(r.label))) == null ? void 0 : _b.value) != null ? _d : null;
    const cacheAll = (_f = (_e = tokenRows.find((r) => r.label === "input")) == null ? void 0 : _e.value) != null ? _f : cacheRows.reduce((a, r) => a + r.value, 0);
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

  // src/metrics.tsx
  var POLL_MS5 = 3e4;
  var PALETTE = [
    "var(--otel-chart-1)",
    "var(--otel-chart-2)",
    "var(--otel-chart-3)",
    "var(--otel-chart-4)",
    "var(--otel-chart-5)",
    "var(--otel-chart-6)",
    "var(--otel-chart-7)",
    "var(--otel-chart-8)"
  ];
  function BarList({ rows, fmt, color }) {
    if (!rows.length) return /* @__PURE__ */ React.createElement("div", { className: "py-3 text-xs text-muted-foreground" }, "No data in this range.");
    const max = Math.max(1e-9, ...rows.map((r) => r.value));
    const top = rows.slice(0, 10);
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-1.5" }, top.map((r) => /* @__PURE__ */ React.createElement("div", { key: r.label, className: "flex items-center gap-2", title: `${labelName(r.label)}: ${fmt ? fmt(r.value) : fmtInt(Math.round(r.value))}` }, /* @__PURE__ */ React.createElement("span", { className: "otel-w-28 shrink-0 truncate font-mono text-[11px] text-muted-foreground" }, labelName(r.label)), /* @__PURE__ */ React.createElement("div", { className: "relative h-4 flex-1 bg-muted/30", role: "img", "aria-label": `${r.label}: ${fmt ? fmt(r.value) : fmtInt(Math.round(r.value))}` }, /* @__PURE__ */ React.createElement("div", { className: "absolute inset-y-0 left-0", style: { width: `${r.value / max * 100}%`, background: color || "var(--otel-chart-2)" } })), /* @__PURE__ */ React.createElement("span", { className: "otel-w-16 shrink-0 text-right tabular-nums text-xs" }, fmt ? fmt(r.value) : fmtInt(Math.round(r.value))))), rows.length > top.length ? /* @__PURE__ */ React.createElement("div", { className: "text-[10px] text-muted-foreground" }, "+", rows.length - top.length, " more series") : null);
  }
  function Panel({ title, sub, children }) {
    return /* @__PURE__ */ React.createElement("div", { className: "otel-card-bg border border-border p-3" }, /* @__PURE__ */ React.createElement("div", { className: "flex items-baseline justify-between gap-2" }, /* @__PURE__ */ React.createElement(MiniLabel, null, title), sub ? /* @__PURE__ */ React.createElement("span", { className: "text-[10px] text-muted-foreground" }, sub) : null), /* @__PURE__ */ React.createElement("div", { className: "mt-2" }, children));
  }
  function Chart({ b, fmt, error }) {
    if (error) return /* @__PURE__ */ React.createElement(ErrorBanner, { error });
    if (!b || !Object.keys(b.series).length) return /* @__PURE__ */ React.createElement("div", { className: "py-3 text-xs text-muted-foreground" }, (b == null ? void 0 : b.note) || "No data in this range.");
    const { series: shown, total } = chartSeries(b);
    const series = shown.map((s2, i) => ({ ...s2, color: PALETTE[i % PALETTE.length] }));
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement(LineChart, { series, labels: bucketAxisLabels(b), fmt, bucketLabels: bucketTimes(b) }), total > series.length ? /* @__PURE__ */ React.createElement("div", { className: "text-[10px] text-muted-foreground" }, "showing ", series.length, " of ", total, " series") : null);
  }
  function MetricsPage() {
    const { source, setSource, status: status2, isLocal } = useSource();
    const active = useActive();
    const [ex, setEx] = useState(() => explorerFromNav(readNav()));
    const range = ex.range;
    const [names, setNames] = useState([]);
    const [error, setError] = useState(null);
    const [panels, setPanels] = useState({});
    const [panelErrors, setPanelErrors] = useState({});
    const [loaded, setLoaded] = useState(false);
    const [customGroup, setCustomGroup] = useState("");
    const [explore, setExplore] = useState(null);
    const [exploreError, setExploreError] = useState(null);
    const [exploring, setExploring] = useState(false);
    const canQuery = metricsQueryable(status2, source, isLocal);
    useEffect(() => {
      if (active) writeNav(navFromExplorer(ex));
    }, [ex, active]);
    const query = useCallback(
      async (name, group, aggregate) => {
        return client.metricQuery(source, { name, agg: aggregate, groupBy: group, lookbackHours: range.hours, bucketS: range.bucket });
      },
      [range, source]
    );
    const load = useCallback(async () => {
      if (!canQuery) return;
      try {
        const list2 = await client.metricNames(source, range.hours);
        setNames(list2);
        setError(null);
        const out = {};
        const errs = {};
        await Promise.all(
          PANEL_QUERIES.map(async (def) => {
            const req = panelRequest(list2, def, isLocal);
            if (!req) {
              out[def.key] = null;
              return;
            }
            try {
              out[def.key] = await query(req.name, req.groupBy, req.agg);
            } catch (e) {
              out[def.key] = null;
              errs[def.key] = e;
            }
          })
        );
        setPanels(out);
        setPanelErrors(errs);
      } catch (e) {
        setError(e);
      } finally {
        setLoaded(true);
      }
    }, [canQuery, isLocal, query, range.hours, source]);
    useEffect(() => {
      setLoaded(false);
      load();
    }, [load]);
    usePolling(load, POLL_MS5, active && canQuery);
    const runExplore = useCallback(async () => {
      if (!ex.instrument) return;
      setExploring(true);
      setExploreError(null);
      try {
        setExplore(await query(ex.instrument, ex.groupBy, ex.agg));
      } catch (e) {
        setExploreError(e);
        setExplore(null);
      } finally {
        setExploring(false);
      }
    }, [ex.agg, ex.groupBy, ex.instrument, query]);
    const ranOnce = useState({ done: false })[0];
    useEffect(() => {
      if (ex.instrument && !ranOnce.done && names.length) {
        ranOnce.done = true;
        runExplore();
      }
    }, [ex.instrument, names.length, runExplore, ranOnce]);
    const headlines = overviewHeadlines(panels, isLocal);
    const availableSources = metricSources(status2);
    const header = /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center justify-between gap-2" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-3" }, /* @__PURE__ */ React.createElement(SourceSelect, { source, onChange: setSource, status: status2, need: "metrics" }), /* @__PURE__ */ React.createElement(
      Select,
      {
        value: String(range.hours),
        onValueChange: (v) => setEx((s2) => ({ ...s2, range: RANGES.find((r) => String(r.hours) === v) || RANGES[1] })),
        className: "otel-w-56 h-8",
        "aria-label": "range"
      },
      RANGES.map((r) => /* @__PURE__ */ React.createElement(SelectOption, { key: r.label, value: String(r.hours) }, rangeLabel(r)))
    )), /* @__PURE__ */ React.createElement("span", { className: "text-xs text-muted-foreground" }, names.length, " instrument", names.length === 1 ? "" : "s", isLocal ? " in the store" : " in this range"));
    if (!canQuery)
      return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, header, /* @__PURE__ */ React.createElement(Empty, { title: "This source does not serve metrics" }, "Pick the Local store source", availableSources.length ? ` or one of: ${availableSources.join(", ")}` : ", or configure a backend whose adapter serves metrics", "."));
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, header, error ? /* @__PURE__ */ React.createElement(ErrorBanner, { error, prefix: "Metrics" }) : null, loaded && names.length === 0 && !error ? /* @__PURE__ */ React.createElement(Empty, { title: "No metrics in this range" }, "Run a Hermes turn, or widen the range. Token usage, cost, tool durations and approvals appear here.") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "otel-kpi-grid" }, headlines.map((h) => /* @__PURE__ */ React.createElement(Stat, { key: h.label, label: h.label, value: h.value, unknownText: h.unknown, sub: h.sub, accent: h.accent }))), /* @__PURE__ */ React.createElement("div", { className: "grid gap-3 lg:grid-cols-2" }, OVERVIEW_PANELS.map((p) => {
      var _a;
      const b = panels[p.query] || null;
      if (p.onlyWithData && !b) return null;
      return /* @__PURE__ */ React.createElement(Panel, { key: p.id, title: p.title(isLocal), sub: (_a = p.sub) == null ? void 0 : _a.call(p, isLocal, b, range.bucket) }, p.chart === "line" ? /* @__PURE__ */ React.createElement(Chart, { b, fmt: p.fmt, error: panelErrors[p.query] }) : /* @__PURE__ */ React.createElement(BarList, { rows: breakdown(b, p.rows(isLocal)), fmt: p.fmt, color: `var(--otel-chart-${p.color || 2})` }));
    })), /* @__PURE__ */ React.createElement(Panel, { title: "Explore any instrument", sub: "server-side buckets; group by an attribute" }, /* @__PURE__ */ React.createElement(
      "form",
      {
        className: "otel-search-grid",
        onSubmit: (e) => {
          e.preventDefault();
          setEx((s2) => ({ ...s2, groupBy: customGroup.trim() || s2.groupBy }));
          runExplore();
        }
      },
      /* @__PURE__ */ React.createElement(Select, { value: ex.instrument, onValueChange: (v) => setEx((s2) => ({ ...s2, instrument: v })), className: "h-8", "aria-label": "instrument" }, /* @__PURE__ */ React.createElement(SelectOption, { value: "" }, "pick an instrument\u2026"), names.map((n) => /* @__PURE__ */ React.createElement(SelectOption, { key: n.name, value: n.name }, instrumentLabel(n)))),
      /* @__PURE__ */ React.createElement(
        Select,
        {
          value: GROUP_KEYS.includes(ex.groupBy) ? ex.groupBy : "",
          onValueChange: (v) => setEx((s2) => ({ ...s2, groupBy: v })),
          className: "h-8",
          "aria-label": "group by"
        },
        GROUP_KEYS.map((k) => /* @__PURE__ */ React.createElement(SelectOption, { key: k, value: k }, k ? `group by ${k}` : "no grouping"))
      ),
      /* @__PURE__ */ React.createElement(
        Input,
        {
          className: "h-8",
          placeholder: "or any attribute",
          value: customGroup,
          onChange: (e) => setCustomGroup(e.target.value),
          "aria-label": "custom group by"
        }
      ),
      /* @__PURE__ */ React.createElement(Select, { value: ex.agg, onValueChange: (v) => setEx((s2) => ({ ...s2, agg: v })), className: "h-8", "aria-label": "aggregation" }, AGGS.map((a) => /* @__PURE__ */ React.createElement(SelectOption, { key: a, value: a }, a))),
      /* @__PURE__ */ React.createElement(Button, { type: "submit", size: "sm", disabled: !ex.instrument || exploring }, exploring ? "Querying\u2026" : "Query")
    ), ex.instrument ? /* @__PURE__ */ React.createElement("div", { className: "mt-3 space-y-3" }, /* @__PURE__ */ React.createElement(Chart, { b: explore, error: exploreError }), /* @__PURE__ */ React.createElement("div", { className: "text-[11px] text-muted-foreground" }, explore ? explorerSummary(explore, ex.instrument) : exploreError ? "" : "press Query"), /* @__PURE__ */ React.createElement(BarList, { rows: breakdown(explore, ex.agg === "avg" ? "mean" : "total") })) : null)));
  }

  // src/core/settings-lib.ts
  var SIGNALS = ["traces", "metrics", "logs"];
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
  function queryCapabilityLine(q, typeName) {
    if (!q) return null;
    if (!q.supported) {
      return {
        text: "not queryable from this dashboard",
        title: `no query adapter for ${typeName}; the Traces, Metrics and Logs tabs use the Local store source or another backend`
      };
    }
    const what = ["traces", ...q.metrics ? ["metrics"] : [], ...q.logs ? ["logs"] : []];
    return {
      text: `dashboard queries ${what.join(", ")}`,
      title: `the Traces${q.metrics ? ", Metrics" : ""}${q.logs ? ", Logs" : ""} tab${what.length > 1 ? "s" : ""} can read from this backend`
    };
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
    var _a;
    if (!f.changed || f.kind === "backends" || f.kind === "map") return null;
    return `default ${(_a = displayValue({ kind: f.kind, value: f.default })) != null ? _a : "unset"}`;
  }
  function reportBackends(r) {
    var _a;
    return ((_a = r == null ? void 0 : r.fields.find((f) => f.key === "backends")) == null ? void 0 : _a.value) || [];
  }
  function queryCapabilities(available) {
    const out = {};
    for (const a of available || []) out[a.name] = { supported: a.supported, metrics: a.metrics, logs: a.logs };
    return out;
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

  // src/settings.tsx
  var VIEWS = [
    { id: "structured", label: "Structured" },
    { id: "raw", label: "Raw YAML" },
    { id: "env", label: "Environment" }
  ];
  function Description({ text }) {
    return /* @__PURE__ */ React.createElement("span", null, renderDescription(text).map(
      (tok, i) => tok.t === "code" ? /* @__PURE__ */ React.createElement("code", { key: i, className: "otel-code" }, tok.v) : tok.t === "link" ? /* @__PURE__ */ React.createElement("a", { key: i, className: "otel-link", href: tok.href, target: "_blank", rel: "noreferrer" }, tok.v) : /* @__PURE__ */ React.createElement("span", { key: i }, tok.v)
    ));
  }
  function SourceBadge({ source }) {
    return /* @__PURE__ */ React.createElement("span", { className: cn("otel-src", `otel-src-${source}`), title: SOURCE_TITLES[source] }, source);
  }
  function Value({ f }) {
    const v = f.value;
    if (v == null) return /* @__PURE__ */ React.createElement("span", { className: "otel-unset" }, "unset");
    if (f.kind === "bool") return /* @__PURE__ */ React.createElement("span", { className: cn("otel-pill", v ? "otel-pill-on" : "otel-pill-off") }, displayValue(f));
    if (f.kind === "map")
      return /* @__PURE__ */ React.createElement("div", { className: "otel-kv" }, Object.entries(v).map(([k, x]) => /* @__PURE__ */ React.createElement("div", { key: k, className: "font-mono text-xs" }, /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, k, ":"), " ", String(x))));
    if (f.kind === "backends") return /* @__PURE__ */ React.createElement("span", { className: "font-mono text-xs" }, displayValue(f));
    return /* @__PURE__ */ React.createElement("span", { className: "font-mono text-xs break-all" }, displayValue(f));
  }
  function DefaultHint({ f }) {
    const hint = defaultHint(f);
    return hint ? /* @__PURE__ */ React.createElement("span", { className: "text-[11px] text-muted-foreground" }, hint) : null;
  }
  function FieldRow({ f }) {
    const note = sourceNote(f);
    const warn = f.env_invalid || f.file_invalid;
    return /* @__PURE__ */ React.createElement("div", { className: cn("otel-settings-row", f.changed && "otel-changed") }, /* @__PURE__ */ React.createElement("div", { className: "min-w-0" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement("span", { className: "font-mono text-xs text-foreground" }, f.key), f.env_var ? /* @__PURE__ */ React.createElement("span", { className: "font-mono text-[10px] text-muted-foreground/70", title: "environment variable that overrides this setting" }, f.env_var) : /* @__PURE__ */ React.createElement("span", { className: "text-[10px] text-muted-foreground/70" }, "yaml only")), /* @__PURE__ */ React.createElement("div", { className: "mt-0.5 text-[11px] leading-snug text-muted-foreground" }, /* @__PURE__ */ React.createElement(Description, { text: f.description }))), /* @__PURE__ */ React.createElement("div", { className: "min-w-0" }, /* @__PURE__ */ React.createElement(Value, { f }), /* @__PURE__ */ React.createElement("div", { className: "mt-0.5 flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement(DefaultHint, { f }), note ? /* @__PURE__ */ React.createElement("span", { className: cn("text-[11px]", warn ? "otel-warn" : "text-muted-foreground") }, note) : null)), /* @__PURE__ */ React.createElement("div", { className: "otel-self-center" }, /* @__PURE__ */ React.createElement(SourceBadge, { source: f.source })));
  }
  function Row({ k, children, title }) {
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground", title }, k), /* @__PURE__ */ React.createElement("span", { className: "min-w-0 break-all" }, children));
  }
  function BackendCard({ b, q }) {
    var _a;
    const href = b.ui.url;
    const query = queryCapabilityLine(q, b.display_type);
    const metricsOn = (_a = b.signals.metrics) == null ? void 0 : _a.exported;
    return /* @__PURE__ */ React.createElement("div", { className: "otel-card-bg border border-border px-3 py-2.5" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-2" }, href ? /* @__PURE__ */ React.createElement("a", { className: "otel-backend-name", href, target: "_blank", rel: "noreferrer noopener", title: `${b.ui.note} \xB7 opens ${href} in a new window` }, b.name, /* @__PURE__ */ React.createElement(IconExternal, { size: 12, className: "otel-backend-ext" })) : /* @__PURE__ */ React.createElement("span", { className: "text-sm font-medium", title: b.ui.note }, b.name), showTypeBadge(b) ? /* @__PURE__ */ React.createElement(Badge, { variant: "secondary", className: "text-[10px] uppercase" }, b.display_type) : null, b.docs_path ? /* @__PURE__ */ React.createElement(
      "a",
      {
        className: "otel-link text-[11px] text-muted-foreground",
        href: DOCS_BASE + b.docs_path,
        target: "_blank",
        rel: "noreferrer",
        title: `${b.display_type} backend docs`
      },
      "docs"
    ) : null, /* @__PURE__ */ React.createElement("span", { className: "ml-auto flex flex-wrap items-center gap-1", title: "what the plugin exports to this backend" }, /* @__PURE__ */ React.createElement("span", { className: "text-[10px] uppercase tracking-wide text-muted-foreground" }, "export"), SIGNALS.map((sig) => {
      const st = b.signals[sig];
      if (!st) return null;
      const pill = signalPill(sig, st, b.display_type);
      return /* @__PURE__ */ React.createElement("span", { key: sig, className: cn("otel-pill", `otel-pill-${pill.cls}`), title: pill.title }, pill.label);
    }))), query ? /* @__PURE__ */ React.createElement("div", { className: "mt-1 text-[11px] text-muted-foreground", title: query.title }, /* @__PURE__ */ React.createElement("span", { className: "text-[10px] uppercase tracking-wide" }, "query"), " \xB7 ", query.text) : null, /* @__PURE__ */ React.createElement("div", { className: "otel-attr-table mt-2 text-xs" }, Object.entries(b.fields).map(([k, v]) => /* @__PURE__ */ React.createElement(Row, { key: k, k }, /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, String(v)))), /* @__PURE__ */ React.createElement(Row, { k: "ui", title: "the link the name opens; set ui_url on the entry to override" }, href ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("a", { className: "otel-link font-mono", href, target: "_blank", rel: "noreferrer noopener" }, href), /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, " \xB7 ", b.ui.source === "file" ? "ui_url" : "derived")) : /* @__PURE__ */ React.createElement("span", { className: "otel-unset" }, b.ui.note)), metricsOn ? /* @__PURE__ */ React.createElement(Row, { k: "temporality", title: "aggregation temporality of this backend's metric reader" }, /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, b.metrics_temporality.value), /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, " \xB7 ", b.metrics_temporality.source)) : null, Object.entries(b.query_fields || {}).map(([k, v]) => /* @__PURE__ */ React.createElement(Row, { key: `q-${k}`, k, title: "read by the dashboard's query adapter, not by the exporter" }, /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, String(v)), /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, " \xB7 query"))), b.headers ? Object.entries(b.headers).map(([k, v]) => /* @__PURE__ */ React.createElement(Row, { key: `h-${k}`, k: `header ${k}` }, /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, String(v)))) : null, b.credentials.map((c) => {
      var _a2;
      return /* @__PURE__ */ React.createElement(Row, { key: c.field, k: c.field }, c.set ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, (_a2 = c.value) != null ? _a2 : "set"), /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, " \xB7 ", c.source)) : /* @__PURE__ */ React.createElement("span", { className: "otel-warn" }, c.source || "not set"));
    })));
  }
  function ConfigFileLine({ r }) {
    const c = r.config;
    return /* @__PURE__ */ React.createElement("div", { className: "otel-card-bg border border-border px-3 py-2 text-xs" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-x-3 gap-y-1" }, /* @__PURE__ */ React.createElement(MiniLabel, null, "config file"), c.path ? /* @__PURE__ */ React.createElement("span", { className: "font-mono break-all" }, c.path) : /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground" }, "none found"), /* @__PURE__ */ React.createElement("span", { className: "otel-pill", title: "how the file was chosen: HERMES_OTEL_CONFIG, then $HERMES_HOME/hermes_otel.yaml, then the plugin directory" }, pathSourceLabel(c.path_source)), c.exists && c.mtime ? /* @__PURE__ */ React.createElement("span", { className: "text-muted-foreground", title: fmtAbsTime(c.mtime * 1e9) }, "edited ", fmtTimeAgo(c.mtime * 1e9)) : null, configFileWarnings(c).map((w) => /* @__PURE__ */ React.createElement("span", { key: w, className: "otel-warn" }, w))), !c.path ? /* @__PURE__ */ React.createElement("div", { className: "mt-1 text-muted-foreground" }, "Create ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, c.durable_path), " to change settings; see the", " ", /* @__PURE__ */ React.createElement("a", { className: "otel-link", href: `${DOCS_BASE}/configuration/overview`, target: "_blank", rel: "noreferrer" }, "configuration guide"), ".") : null, c.unknown_keys.length ? /* @__PURE__ */ React.createElement("div", { className: "mt-1 text-muted-foreground" }, "Also in the file:", " ", c.unknown_keys.map((u, i) => /* @__PURE__ */ React.createElement("span", { key: u.key }, i ? ", " : "", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, u.key), u.note ? /* @__PURE__ */ React.createElement(React.Fragment, null, " ", "(", /* @__PURE__ */ React.createElement(Description, { text: u.note }), ")") : /* @__PURE__ */ React.createElement("span", { className: "otel-warn" }, " (not a known setting)")))) : null, c.deprecated_keys && c.deprecated_keys.length ? /* @__PURE__ */ React.createElement("div", { className: "mt-1 text-muted-foreground" }, /* @__PURE__ */ React.createElement("span", { className: "otel-warn" }, "deprecated spelling:"), " ", c.deprecated_keys.map((u, i) => /* @__PURE__ */ React.createElement("span", { key: u.key }, i ? ", " : "", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, u.key))), " ", "(the ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, "logs:"), " block is the preferred form; see the", " ", /* @__PURE__ */ React.createElement("a", { className: "otel-link", href: `${DOCS_BASE}/configuration/logs#configuration`, target: "_blank", rel: "noreferrer" }, "logs configuration"), ")") : null);
  }
  function SettingsPage() {
    var _a;
    const { status: status2 } = useSource();
    const [report, setReport] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);
    const [view, setView] = useState("structured");
    const [reveal, setReveal] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [query, setQuery] = useState("");
    const [changedOnly, setChangedOnly] = useState(false);
    const [rawMode, setRawMode] = useState("file");
    const [showUnset, setShowUnset] = useState(false);
    const load = useCallback(async () => {
      setLoading(true);
      try {
        const r = await client.settings(reveal);
        setReport(r);
        setError(null);
      } catch (e) {
        setError(e);
      } finally {
        setLoading(false);
      }
    }, [reveal]);
    useEffect(() => {
      load();
    }, [load]);
    const fields = (report == null ? void 0 : report.fields) || [];
    const shown = useMemo(() => filterFields(fields, { query, changedOnly }), [fields, query, changedOnly]);
    const groups = useMemo(() => groupFields(shown, (report == null ? void 0 : report.groups) || []), [shown, report]);
    const backends = reportBackends(report);
    const invalidEnv = useMemo(() => invalidEnvNotes(fields), [fields]);
    const cap = report == null ? void 0 : report.capture_summary;
    const queryCaps = useMemo(() => queryCapabilities(status2 == null ? void 0 : status2.available), [status2]);
    const q = query.trim().toLowerCase();
    const rawText = rawMode === "file" ? (report == null ? void 0 : report.config.raw) || "" : (report == null ? void 0 : report.effective_yaml) || "";
    const rawMatches = matchingLineCount(rawText, q);
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement("span", { className: "text-base font-semibold tracking-tight" }, "Settings"), report ? /* @__PURE__ */ React.createElement("span", { className: "text-xs text-muted-foreground" }, "hermes-otel ", report.process.plugin_version || "?", report.config.fingerprint ? /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 config ", /* @__PURE__ */ React.createElement(
      "span",
      {
        className: "font-mono",
        title: "Fingerprint of the resolved configuration (secrets hashed). The plugin logs the same value when it builds its pipeline; a match means this is the configuration the gateway runs."
      },
      report.config.fingerprint
    )) : null, " \xB7 resolved ", fmtTimeAgo(report.resolved_at * 1e9)) : null, /* @__PURE__ */ React.createElement("div", { className: "ml-auto flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement(Segmented, { value: view, onChange: setView, label: "settings view", options: VIEWS }), reveal ? /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: () => setReveal(false), title: "mask credential values again" }, "hide secrets") : confirming ? /* @__PURE__ */ React.createElement("span", { className: "inline-flex items-center gap-2 text-[11px] text-muted-foreground" }, "credential values will be shown on this page", /* @__PURE__ */ React.createElement(
      Button,
      {
        variant: "outline",
        size: "sm",
        onClick: () => {
          setConfirming(false);
          setReveal(true);
        }
      },
      "show them"
    ), /* @__PURE__ */ React.createElement(Button, { variant: "ghost", size: "sm", onClick: () => setConfirming(false) }, "keep masked")) : /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: () => setConfirming(true), title: "credential values are masked unless you ask" }, "show secrets\u2026"), /* @__PURE__ */ React.createElement(Button, { variant: "outline", size: "sm", onClick: load, disabled: loading, title: "re-read the file and environment" }, /* @__PURE__ */ React.createElement(IconRefresh, { size: 13, className: loading ? "otel-spin" : "" }), /* @__PURE__ */ React.createElement("span", { className: "ml-1" }, "reload")))), error ? /* @__PURE__ */ React.createElement(ErrorBanner, { error, prefix: "Settings" }) : null, !report && !error ? /* @__PURE__ */ React.createElement("div", { className: "text-sm text-muted-foreground" }, "Loading settings\u2026") : null, report ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(ConfigFileLine, { r: report }), /* @__PURE__ */ React.createElement("div", { className: "otel-kpi-grid" }, /* @__PURE__ */ React.createElement(Stat, { label: "Settings", value: report.fields.length, sub: `${report.counts.changed} changed from default` }), /* @__PURE__ */ React.createElement(Stat, { label: "From file", value: report.counts.file, sub: report.config.exists ? "in the config file" : "no file" }), /* @__PURE__ */ React.createElement(Stat, { label: "From env", value: report.counts.env, sub: "HERMES_OTEL_* variables" }), /* @__PURE__ */ React.createElement(Stat, { label: "Backends", value: backends.length, sub: backends.map((b) => b.name).join(", ") || "local store only" }), /* @__PURE__ */ React.createElement(Stat, { label: "Content", value: cap ? cap.mode : "?", sub: cap ? cap.detail : "", accent: (cap == null ? void 0 : cap.mode) === "full" ? "cost" : void 0 })), /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-3" }, /* @__PURE__ */ React.createElement(
      Input,
      {
        value: query,
        onChange: (e) => setQuery(e.target.value),
        placeholder: view === "structured" ? "filter by name, value, description\u2026" : view === "raw" ? "find in the YAML\u2026" : "filter variables\u2026",
        className: "otel-w-56 h-8 text-xs",
        "aria-label": "filter"
      }
    ), view === "structured" ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("label", { className: "inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: changedOnly, onChange: (e) => setChangedOnly(e.target.checked) }), "changed from default only"), /* @__PURE__ */ React.createElement("span", { className: "ml-auto text-[11px] text-muted-foreground" }, shown.length, " of ", fields.length, " \xB7 precedence: ", /* @__PURE__ */ React.createElement("span", { className: "otel-src otel-src-env" }, "env"), " over", " ", /* @__PURE__ */ React.createElement("span", { className: "otel-src otel-src-file" }, "file"), " over ", /* @__PURE__ */ React.createElement("span", { className: "otel-src otel-src-default" }, "default"))) : view === "raw" && q ? /* @__PURE__ */ React.createElement("span", { className: "text-[11px] text-muted-foreground" }, rawMatches, " line", rawMatches === 1 ? "" : "s", " match") : null), view === "structured" ? /* @__PURE__ */ React.createElement(React.Fragment, null, groups.length === 0 ? /* @__PURE__ */ React.createElement("div", { className: "border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground" }, "No setting matches.") : null, groups.map((g) => /* @__PURE__ */ React.createElement("div", { key: g.group, className: "space-y-1" }, /* @__PURE__ */ React.createElement("div", { className: "flex items-center gap-2 pt-1" }, /* @__PURE__ */ React.createElement(MiniLabel, null, g.group), /* @__PURE__ */ React.createElement("span", { className: "text-[11px] text-muted-foreground/70" }, g.fields.length)), g.group === "Backends" ? /* @__PURE__ */ React.createElement("div", { className: "space-y-2" }, g.fields.map((f) => /* @__PURE__ */ React.createElement(FieldRow, { key: f.key, f })), backends.length ? /* @__PURE__ */ React.createElement("div", { className: "otel-backend-grid" }, backends.map((b, i) => /* @__PURE__ */ React.createElement(BackendCard, { key: `${b.name}-${i}`, b, q: queryCaps[b.name] }))) : /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, "No ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, "backends:"), " entry. Telemetry stays in the local store on this machine; single-backend environment variables, if any, are listed under Environment.")) : /* @__PURE__ */ React.createElement("div", { className: "otel-settings-list" }, g.fields.map((f) => /* @__PURE__ */ React.createElement(FieldRow, { key: f.key, f })))))) : null, view === "raw" ? /* @__PURE__ */ React.createElement("div", { className: "space-y-2" }, /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement(
      Segmented,
      {
        value: rawMode,
        onChange: setRawMode,
        label: "raw view",
        options: [
          { id: "file", label: "File as written" },
          { id: "effective", label: "Effective config" }
        ]
      }
    ), /* @__PURE__ */ React.createElement("span", { className: "min-w-0 flex-1 truncate text-[11px] text-muted-foreground", title: rawMode === "file" ? report.config.path || "" : "" }, rawMode === "file" ? report.config.exists ? `${report.config.path}${reveal ? "" : " \xB7 secrets masked"}` : "no config file to show" : "every setting after env, file and defaults are applied; each key notes its source"), /* @__PURE__ */ React.createElement("span", { className: "shrink-0" }, /* @__PURE__ */ React.createElement(CopyButton, { text: rawText, label: "copy" }))), rawMode === "file" ? report.config.raw != null ? /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-raw" }, q ? highlightLines(report.config.raw, q) : report.config.raw) : /* @__PURE__ */ React.createElement("div", { className: "border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground" }, /* @__PURE__ */ React.createElement("div", { className: "mb-1 text-base font-medium text-foreground" }, "No config file"), report.config.raw_error ? report.config.raw_error : /* @__PURE__ */ React.createElement(React.Fragment, null, "Create ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, report.config.durable_path), ". The Effective config view is a starting point you can paste in.")) : /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-raw" }, q ? highlightLines(report.effective_yaml, q) : report.effective_yaml)) : null, view === "env" ? /* @__PURE__ */ React.createElement("div", { className: "space-y-3" }, ((_a = report.env_notices) != null ? _a : []).map((n) => /* @__PURE__ */ React.createElement("div", { key: n, className: "border border-dashed border-border px-3 py-2 text-[11px] text-muted-foreground", role: "status" }, n)), /* @__PURE__ */ React.createElement("div", { className: "flex flex-wrap items-center gap-3" }, /* @__PURE__ */ React.createElement("span", { className: "text-[11px] text-muted-foreground" }, envCounts(report.env).set, " set of ", envCounts(report.env).known, " the plugin reads, as seen by the process that answered (pid", " ", report.process.pid, "); the gateway may differ"), /* @__PURE__ */ React.createElement("label", { className: "ml-auto inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: showUnset, onChange: (e) => setShowUnset(e.target.checked) }), "show unset variables")), groupEnv(report.env, showUnset, q).length === 0 ? /* @__PURE__ */ React.createElement("div", { className: "border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground" }, /* @__PURE__ */ React.createElement("div", { className: "mb-1 text-base font-medium text-foreground" }, q ? "No variable matches" : "No plugin environment variables set"), q ? "" : 'Every setting comes from the file or its default. Tick "show unset variables" to see every variable the plugin would read.') : null, groupEnv(report.env, showUnset, q).map((g) => /* @__PURE__ */ React.createElement("div", { key: g.group, className: "space-y-1" }, /* @__PURE__ */ React.createElement(MiniLabel, null, g.label), /* @__PURE__ */ React.createElement("div", { className: "otel-settings-list" }, g.entries.map((e) => /* @__PURE__ */ React.createElement("div", { key: e.name, className: cn("otel-env-row", e.set && "otel-changed") }, /* @__PURE__ */ React.createElement("div", { className: "min-w-0" }, /* @__PURE__ */ React.createElement("div", { className: "font-mono text-xs break-all" }, e.name), e.maps_to ? /* @__PURE__ */ React.createElement("div", { className: "text-[10px] text-muted-foreground/70" }, "sets ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, e.maps_to)) : null), /* @__PURE__ */ React.createElement("div", { className: "min-w-0" }, e.set ? /* @__PURE__ */ React.createElement("span", { className: "font-mono text-xs break-all" }, e.value) : /* @__PURE__ */ React.createElement("span", { className: "otel-unset" }, "unset"), invalidEnv[e.name] ? /* @__PURE__ */ React.createElement("div", { className: "otel-warn text-[11px]" }, invalidEnv[e.name]) : null), /* @__PURE__ */ React.createElement("div", { className: "text-[11px] leading-snug text-muted-foreground" }, /* @__PURE__ */ React.createElement(Description, { text: e.description })))))))) : null, /* @__PURE__ */ React.createElement("div", { className: "text-[11px] text-muted-foreground" }, report.process.note)) : null);
  }
  function highlightLines(text, q) {
    const needle = q.toLowerCase();
    return text.split("\n").map((line, i) => /* @__PURE__ */ React.createElement(React.Fragment, { key: i }, line.toLowerCase().includes(needle) ? /* @__PURE__ */ React.createElement("mark", { className: "otel-mark" }, line) : line, "\n"));
  }

  // src/core/about.ts
  var SIGNALS2 = ["traces", "metrics", "logs"];
  function writtenText(d) {
    const s2 = SIGNALS2.filter((x) => {
      var _a;
      return (_a = d.signals[x]) == null ? void 0 : _a.written;
    });
    return s2.length ? s2.join(", ") : "nothing";
  }
  function readableText(d) {
    const s2 = SIGNALS2.filter((x) => {
      var _a;
      return (_a = d.signals[x]) == null ? void 0 : _a.readable;
    });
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
    var _a, _b;
    if (!d.rows || d.rows.traces == null) return null;
    return `${d.rows.traces} spans, ${(_a = d.rows.metrics) != null ? _a : 0} metrics, ${(_b = d.rows.logs) != null ? _b : 0} logs`;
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

  // src/about.tsx
  function AboutPage() {
    const [r, setR] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
      client.about().then((x) => setR(x)).catch((e) => setError(e));
    }, []);
    if (error) return /* @__PURE__ */ React.createElement(ErrorBanner, { error, prefix: "About" });
    if (!r) return /* @__PURE__ */ React.createElement("div", { className: "text-sm text-muted-foreground" }, "Loading\u2026");
    return /* @__PURE__ */ React.createElement("div", { className: "space-y-4" }, /* @__PURE__ */ React.createElement(Card, null, /* @__PURE__ */ React.createElement(CardHeader, { className: "text-sm font-medium" }, "Versions"), /* @__PURE__ */ React.createElement(CardContent, null, /* @__PURE__ */ React.createElement("table", { className: "text-sm" }, /* @__PURE__ */ React.createElement("tbody", null, versionRows(r).map((v) => {
      var _a;
      return /* @__PURE__ */ React.createElement("tr", { key: v.label }, /* @__PURE__ */ React.createElement("td", { className: "pr-4 text-muted-foreground" }, v.label), /* @__PURE__ */ React.createElement("td", { className: "font-mono" }, (_a = v.value) != null ? _a : "not reported"));
    }))))), /* @__PURE__ */ React.createElement(Card, null, /* @__PURE__ */ React.createElement(CardHeader, { className: "text-sm font-medium" }, "Destinations (mode: ", modeText(r.mode), ")"), /* @__PURE__ */ React.createElement(CardContent, null, /* @__PURE__ */ React.createElement("table", { className: "w-full text-sm" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", { className: "text-left text-muted-foreground" }, /* @__PURE__ */ React.createElement("th", { className: "pr-4" }, "Destination"), /* @__PURE__ */ React.createElement("th", { className: "pr-4" }, "Mode"), /* @__PURE__ */ React.createElement("th", { className: "pr-4" }, "Written"), /* @__PURE__ */ React.createElement("th", { className: "pr-4" }, "Read"), /* @__PURE__ */ React.createElement("th", null, "Path or endpoint"))), /* @__PURE__ */ React.createElement("tbody", null, r.destinations.map((d, i) => /* @__PURE__ */ React.createElement("tr", { key: i }, /* @__PURE__ */ React.createElement("td", { className: "pr-4" }, d.name || d.type, /* @__PURE__ */ React.createElement("div", { className: "text-xs text-muted-foreground" }, d.kind === "local_store" ? "this machine" : d.type, d.origin === "relay" ? " \xB7 from NeMo Relay" : "")), /* @__PURE__ */ React.createElement("td", { className: "pr-4" }, d.enabled ? modeText(d.mode) : "off"), /* @__PURE__ */ React.createElement("td", { className: "pr-4" }, writtenText(d)), /* @__PURE__ */ React.createElement("td", { className: "pr-4" }, readableText(d)), /* @__PURE__ */ React.createElement("td", { className: "font-mono text-xs" }, d.path || "none", [rowsText(d), sizeText(d.size_bytes)].filter(Boolean).length ? /* @__PURE__ */ React.createElement("div", { className: "text-muted-foreground" }, [rowsText(d), sizeText(d.size_bytes)].filter(Boolean).join(" \xB7 ")) : null, d.note || d.error ? /* @__PURE__ */ React.createElement("div", { className: "otel-level-warn" }, d.note || d.error) : null))))))), /* @__PURE__ */ React.createElement(Card, null, /* @__PURE__ */ React.createElement(CardHeader, { className: "text-sm font-medium" }, "Configuration"), /* @__PURE__ */ React.createElement(CardContent, null, /* @__PURE__ */ React.createElement("div", { className: "text-sm" }, "Config file: ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, r.config.path || "none"), " (", r.config.path_source, r.config.exists ? "" : ", missing", "), fingerprint ", /* @__PURE__ */ React.createElement("span", { className: "font-mono" }, r.config.fingerprint)), /* @__PURE__ */ React.createElement("ul", { className: "mt-2 text-sm" }, r.links.map((l) => /* @__PURE__ */ React.createElement("li", { key: l.url }, /* @__PURE__ */ React.createElement("a", { className: "otel-link", href: l.url, target: "_blank", rel: "noreferrer" }, l.label)))))));
  }

  // src/index.tsx
  var TABS = [
    { id: "live", label: "Live", Icon: IconActivity, Page: LivePage },
    { id: "traces", label: "Traces", Icon: IconList, Page: TracesPage },
    { id: "metrics", label: "Metrics", Icon: IconChart, Page: MetricsPage },
    { id: "logs", label: "Logs", Icon: IconScrollText, Page: LogsPage },
    { id: "settings", label: "Settings", Icon: IconSettings, Page: SettingsPage },
    { id: "about", label: "About", Icon: IconInfo, Page: AboutPage }
  ];
  var ActiveContext = createContext ? createContext(true) : null;
  function useActive() {
    if (!ActiveContext || !useContext) return true;
    const v = useContext(ActiveContext);
    return v == null ? true : v;
  }
  var PageBoundaryImpl = class extends React.Component {
    constructor() {
      super(...arguments);
      this.state = { error: null };
    }
    static getDerivedStateFromError(error) {
      return { error };
    }
    componentDidCatch(error) {
      console.error("[hermes_otel] page crashed", error);
    }
    render() {
      const { error } = this.state;
      const { name, children } = this.props;
      if (!error) return children;
      return /* @__PURE__ */ React.createElement("div", { role: "alert", className: "otel-error-banner" }, /* @__PURE__ */ React.createElement(IconAlert, { size: 14, className: "shrink-0" }), /* @__PURE__ */ React.createElement("div", { className: "min-w-0 space-y-1" }, /* @__PURE__ */ React.createElement("div", null, "The ", name, " tab hit an error while rendering."), /* @__PURE__ */ React.createElement("pre", { className: "otel-pre otel-error-detail" }, String((error == null ? void 0 : error.stack) || error)), /* @__PURE__ */ React.createElement("button", { type: "button", className: "otel-btn", onClick: () => this.setState({ error: null }) }, "Try again")));
    }
  };
  var PageBoundary = PageBoundaryImpl;
  function schemeOf(background) {
    const m = /^#?([0-9a-f]{6})$/i.exec(background.trim()) || null;
    let rgb = null;
    if (m) rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    else {
      const n = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(background);
      const c = /color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i.exec(background);
      if (n) rgb = [Number(n[1]), Number(n[2]), Number(n[3])];
      else if (c) rgb = [Number(c[1]) * 255, Number(c[2]) * 255, Number(c[3]) * 255];
      else {
        const o = /oklch\(\s*([\d.]+%?)/i.exec(background);
        if (o) {
          const l = o[1].endsWith("%") ? Number(o[1].slice(0, -1)) / 100 : Number(o[1]);
          return l > 0.6 ? "light" : "dark";
        }
        const h = /hsla?\(\s*[\d.]+[,\s]+[\d.]+%?[,\s]+([\d.]+)%/i.exec(background);
        if (h) return Number(h[1]) > 60 ? "light" : "dark";
      }
    }
    if (!rgb) return "dark";
    const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
    return lum > 0.6 ? "light" : "dark";
  }
  function useScheme() {
    const theme = useTheme ? useTheme() : void 0;
    const name = (theme == null ? void 0 : theme.themeName) || "";
    return useMemo(() => {
      try {
        const painted = getComputedStyle(document.body).backgroundColor;
        if (painted && !/rgba\(\s*0,\s*0,\s*0,\s*0\)|transparent/i.test(painted)) return schemeOf(painted);
        const probe = document.createElement("div");
        probe.style.background = "var(--background, var(--color-background))";
        probe.style.display = "none";
        document.body.appendChild(probe);
        const bg = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return schemeOf(bg);
      } catch {
        return "dark";
      }
    }, [name]);
  }
  function OtelDashboard() {
    const [tab, setTabState] = useState(() => {
      const t = readNav().tab;
      return TABS.some((x) => x.id === t) ? t : "live";
    });
    const setTab = (id) => {
      setTabState(id);
      writeNav({ tab: id, ...clearOtherTabs(id) });
    };
    useEffect(() => {
      const onNav = (e) => {
        const d = e.detail || {};
        if (d.tab && TABS.some((t) => t.id === d.tab)) setTabState(d.tab);
      };
      window.addEventListener(NAV_EVENT, onNav);
      return () => window.removeEventListener(NAV_EVENT, onNav);
    }, []);
    const [visited, setVisited] = useState(() => ({ [tab]: true }));
    useEffect(() => {
      setVisited((v) => v[tab] ? v : { ...v, [tab]: true });
    }, [tab]);
    const scheme = useScheme();
    const tz = useMemo(() => localTimezone(), []);
    const onKey = (e, i) => {
      var _a, _b, _c;
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      const j = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : (i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
      setTab(TABS[j].id);
      (_c = (_b = (_a = e.currentTarget.parentElement) == null ? void 0 : _a.children[j]) == null ? void 0 : _b.focus) == null ? void 0 : _c.call(_b);
    };
    return /* @__PURE__ */ React.createElement("div", { className: "otel-root space-y-4", "data-otel-scheme": scheme }, /* @__PURE__ */ React.createElement("div", { className: "otel-tabs flex items-center gap-1 border-b border-border", role: "tablist", "aria-label": "OTel views" }, TABS.map((t, i) => {
      const on = t.id === tab;
      const Icon = t.Icon;
      return /* @__PURE__ */ React.createElement(
        "button",
        {
          key: t.id,
          role: "tab",
          id: `otel-tab-${t.id}`,
          "aria-selected": on,
          "aria-controls": `otel-panel-${t.id}`,
          tabIndex: on ? 0 : -1,
          onClick: () => setTab(t.id),
          onKeyDown: (e) => onKey(e, i),
          className: cn(
            "otel-tab inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors",
            on ? "otel-tab-active text-foreground" : "text-muted-foreground hover:text-foreground"
          )
        },
        /* @__PURE__ */ React.createElement(Icon, { size: 15 }),
        t.label
      );
    }), /* @__PURE__ */ React.createElement("span", { className: "ml-auto pr-1 font-mono text-[11px] text-muted-foreground", title: "absolute times are shown in this timezone" }, tz ? `${tz} \xB7 ` : "", "hermes-otel")), /* @__PURE__ */ React.createElement(SourceProvider, null, TABS.map((t) => {
      const on = t.id === tab;
      const Page = t.Page;
      const body = /* @__PURE__ */ React.createElement(PageBoundary, { name: t.label }, /* @__PURE__ */ React.createElement(Page, null));
      return /* @__PURE__ */ React.createElement("div", { key: t.id, role: "tabpanel", id: `otel-panel-${t.id}`, "aria-labelledby": `otel-tab-${t.id}`, hidden: !on }, !visited[t.id] && !on ? null : ActiveContext ? /* @__PURE__ */ React.createElement(ActiveContext.Provider, { value: on }, body) : body);
    })));
  }
  if (sdkOk) {
    register("hermes_otel", OtelDashboard);
  } else {
    console.error("[hermes_otel] dashboard SDK unavailable \u2014 not registering");
  }
})();
