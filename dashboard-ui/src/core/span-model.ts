// What a span's summary shows, as data (tested in test/span-model.test.ts).
// For each kind of span the plugin emits (tool, LLM / API call, turn, skill,
// approval, subagent, cron) this decides which facts, labels and values a
// person wants first, in which order and under which label; anything else
// gets the generic reading (name, duration, status, error). Both UIs draw the
// same list of blocks with their own components, so what a summary says is
// decided once, here. Pure: no React, no host.
import { fmtCostExact, fmtDurationMs, fmtTokens, headerFacts, kindOf, type HeaderFacts, type Kind, type TreeSpan } from "./lib";
import { classify, fmtCount, isBadStatus, splitList, turnTools, type Classified, type TurnTools } from "./values";

export type Tone = "ok" | "bad" | "warn";

/** A label and its value, already formatted. */
export type SummaryFact = { label: string; value: string; mono?: boolean; tone?: Tone };

/** A short label in the span's badge row; `note` is quiet text rather than a badge. */
export type SummaryBadge = { text: string; tone?: "bad"; mono?: boolean; hint?: string; note?: boolean };

export type SummaryBlock =
  /** The span's labels (tool name, outcome, flags). May be empty: the dashboard keeps the row. */
  | { t: "badges"; items: SummaryBadge[] }
  | { t: "facts"; items: SummaryFact[] }
  /** The span's error message; `stack` when the exception carried one. */
  | { t: "error"; label: string; key: string; value: any; view: Classified; stack: string | null }
  /** One attribute value, drawn by what it is (`view.kind`: messages, tool_calls, json, markdown, ...). */
  | { t: "value"; label: string; key: string; value: any; view: Classified; links?: boolean }
  /** A turn's tool sets (#612): names, outcomes, commands and targets, never zipped. */
  | { t: "tools"; label: string; tools: TurnTools }
  | { t: "chips"; label: string; items: string[]; mono?: boolean };

export type SpanSummaryModel = { kind: Kind; blocks: SummaryBlock[] };

/** What the summary reads from a span. */
export type SummarySpan = Pick<TreeSpan, "name" | "_attrs" | "durationMs" | "status">;

// Keys a summary shows in full; an attribute table shows them collapsed.
export const SUMMARY_CONTENT_KEYS: ReadonlySet<string> = new Set([
  "input.value",
  "output.value",
  "gen_ai.input.messages",
  "gen_ai.output.messages",
  "llm.input_messages",
  "llm.output.content",
  "gen_ai.tool.call.arguments",
  "gen_ai.tool.call.result",
  "gen_ai.system_instructions",
  "hermes.conversation.history",
]);

const present = (v: any) => v != null && v !== "";
const isTrue = (v: any) => String(v) === "true";

function first(a: Record<string, any>, ...keys: string[]): any {
  for (const k of keys) if (present(a[k])) return a[k];
  return null;
}

/** Facts with a value, stringified; a missing, empty or false value is left out. */
function facts(items: { label: string; value: any; mono?: boolean; tone?: Tone }[]): SummaryBlock | null {
  const shown = items.filter((f) => f.value != null && f.value !== "" && f.value !== false).map((f) => ({ ...f, value: String(f.value) }));
  return shown.length ? { t: "facts", items: shown } : null;
}

function badge(text: any, extra: Omit<SummaryBadge, "text"> = {}): SummaryBadge {
  return { text: String(text), ...extra };
}

/** An outcome or status as a badge, red when it reads as a failure. */
function status(value: any): SummaryBadge | null {
  return present(value) ? badge(value, isBadStatus(value) ? { tone: "bad" } : {}) : null;
}

function badges(items: (SummaryBadge | null | false)[]): SummaryBlock {
  return { t: "badges", items: items.filter((b): b is SummaryBadge => !!b) };
}

/** The first of `keys` that has a value, as a value block. */
function value(a: Record<string, any>, label: string, keys: string[], links?: boolean): SummaryBlock | null {
  const key = keys.find((k) => present(a[k]));
  if (!key) return null;
  return { t: "value", label, key, value: a[key], view: classify(key, a[key]), ...(links ? { links } : {}) };
}

function errorBlock(a: Record<string, any>): SummaryBlock | null {
  const err = a["error.message"] ?? a["exception.message"];
  if (!err) return null;
  const stack = a["exception.stacktrace"];
  return {
    t: "error",
    label: a["error.type"] ? `error · ${a["error.type"]}` : "error",
    key: "error.message",
    value: err,
    view: classify("error.message", err),
    stack: present(stack) ? String(stack) : null,
  };
}

const ms = (v: any) => (v != null ? fmtDurationMs(Number(v)) : null);
const pair = (avg: any, peak: any) => (avg != null ? `${avg} / ${peak ?? "?"}` : null);

/** A turn's tokens: the total, then in / out / reasoning / cache read when known. */
export function turnTokensText(f: HeaderFacts): string | null {
  if (f.totalTokens == null) return null;
  if (f.inputTokens == null && f.outputTokens == null) return `${fmtTokens(f.totalTokens)}`;
  const parts = [`in ${fmtTokens(f.inputTokens ?? 0)}`, `out ${fmtTokens(f.outputTokens ?? 0)}`];
  if (f.reasoningTokens) parts.push(`reasoning ${fmtTokens(f.reasoningTokens)}`);
  if (f.cacheReadTokens) parts.push(`cache read ${fmtTokens(f.cacheReadTokens)}`);
  return `${fmtTokens(f.totalTokens)} (${parts.join(" · ")})`;
}

/** One call's tokens: the total, then in / out / reasoning / cache when the input count is known. */
function callTokensText(f: HeaderFacts): string | null {
  if (f.totalTokens == null) return null;
  if (f.inputTokens == null) return `${fmtTokens(f.totalTokens)}`;
  const parts = [`in ${fmtTokens(f.inputTokens)}`, `out ${fmtTokens(f.outputTokens ?? 0)}`];
  if (f.reasoningTokens) parts.push(`reasoning ${fmtTokens(f.reasoningTokens)}`);
  if (f.cacheReadTokens) parts.push(`cache ${fmtTokens(f.cacheReadTokens)}`);
  return `${fmtTokens(f.totalTokens)} (${parts.join(" · ")})`;
}

/** "completed · max_iterations": the turn's final status and exit reason, whichever are known. */
export function outcomeText(f: HeaderFacts): string | null {
  const parts = [f.finalStatus, f.exitReason].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

type Builder = (a: Record<string, any>, span: SummarySpan) => (SummaryBlock | null)[];

const tool: Builder = (a) => {
  const truncated = isTrue(a["hermes.preview.output.truncated"]);
  const origChars = Number(a["hermes.preview.output.original_chars"]);
  const name = first(a, "tool.name", "gen_ai.tool.name");
  return [
    badges([
      !!name && badge(name, { mono: true }),
      status(a["hermes.tool.outcome"] || a["status"]),
      !!a["hermes.tool.blocked_by"] && badge(`blocked by ${a["hermes.tool.blocked_by"]}`, { tone: "bad" }),
      !!a["hermes.tool.decided_by"] && badge(`decided by ${a["hermes.tool.decided_by"]}`, { note: true }),
    ]),
    facts([
      { label: "target", value: a["hermes.tool.target"], mono: true },
      { label: "call id", value: a["gen_ai.tool.call.id"], mono: true },
      { label: "cpu avg / peak", value: pair(a["hermes.tool.cpu.utilization.avg"], a["hermes.tool.cpu.utilization.peak"]) },
      { label: "gpu avg / peak", value: pair(a["hermes.tool.gpu.utilization.avg"], a["hermes.tool.gpu.utilization.peak"]) },
    ]),
    errorBlock(a),
    value(a, "command", ["hermes.tool.command"]),
    value(a, "arguments", ["input.value", "gen_ai.tool.call.arguments"]),
    value(a, truncated ? `result · preview of ${Number.isFinite(origChars) ? fmtCount(origChars) : "?"} chars` : "result", [
      "output.value",
      "gen_ai.tool.call.result",
    ]),
  ];
};

const call =
  (kind: "llm" | "api"): Builder =>
  (a) => {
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
        { label: "http", value: http, tone: http != null && Number(http) >= 400 ? "bad" : undefined },
        { label: "retries", value: retries != null ? `${retries}${a["hermes.max_retries"] != null ? ` of ${a["hermes.max_retries"]}` : ""}` : null },
        { label: "role", value: a["hermes.call_role"], mono: true },
      ]),
      errorBlock(a),
      value(a, kind === "llm" ? "input" : "prompt", ["llm.input_messages", "input.value", "gen_ai.input.messages"]),
      value(a, "response", ["llm.output.content", "output.value", "gen_ai.output.messages"]),
      a["gen_ai.system_instructions"] && !a["input.value"] ? value(a, "system instructions", ["gen_ai.system_instructions"]) : null,
    ];
  };

/** A JSON object where a prompt or an answer is expected: NeMo Relay's scope
 *  input / output (`{"cwd": ...}`, `{"outcome": "success"}`) on its session
 *  and turn spans (#743). Mirrors local_summary.looks_like_scope_value. */
export function looksLikeScopeValue(v: any): boolean {
  return (v != null && typeof v === "object" && !Array.isArray(v)) || (typeof v === "string" && v.trim().startsWith("{"));
}

const turn: Builder = (a) => {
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
      isTrue(a["hermes.session.synthesized"]) && badge("synthesized", { hint: "root recreated by the plugin after a restart" }),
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
      { label: "previous session", value: a["hermes.session.previous_id"], mono: true },
    ]),
    errorBlock(a),
    value(a, "user message", scopeIn ? ["gen_ai.input.messages"] : ["input.value", "gen_ai.input.messages"], true),
    value(a, "final response", scopeOut ? ["gen_ai.output.messages"] : ["output.value", "gen_ai.output.messages"]),
    scopeIn ? value(a, "scope input", ["input.value"]) : null,
    scopeOut ? value(a, "scope output", ["output.value"]) : null,
    tools.tools.length || tools.commands.length || tools.targets.length
      ? { t: "tools", label: tools.tools.length ? `tools · ${tools.tools.length}` : "tools", tools }
      : null,
    skills && skills.length ? { t: "chips", label: "skills", items: skills, mono: true } : null,
  ];
};

const skill: Builder = (a) => {
  const name = first(a, "hermes.skill.name", "gen_ai.skill.name");
  return [
    badges([
      !!name && badge(name, { mono: true }),
      status(a["hermes.skill.result_status"]),
      !!a["hermes.skill.source"] && badge(`loaded via ${a["hermes.skill.source"]}`, { note: true }),
    ]),
    facts([{ label: "path", value: a["hermes.skill.path"], mono: true }]),
    errorBlock(a),
  ];
};

const approval: Builder = (a) => {
  const granted = a["hermes.approval.granted"];
  return [
    badges([
      !!a["hermes.approval.choice"] && badge(`choice: ${a["hermes.approval.choice"]}`),
      granted != null && (isTrue(granted) ? badge("granted") : badge("denied", { tone: "bad" })),
      isTrue(a["hermes.approval.timed_out"]) && badge("timed out", { tone: "bad" }),
    ]),
    facts([
      { label: "decided by", value: a["hermes.approval.decided_by"] },
      { label: "surface", value: a["hermes.approval.surface"] },
      { label: "waited", value: ms(a["hermes.approval.duration_ms"]) },
      { label: "pattern", value: first(a, "hermes.approval.pattern_key", "hermes.approval.pattern_keys"), mono: true },
    ]),
    value(a, "command", ["hermes.approval.command"]),
    value(a, "description", ["hermes.approval.description"]),
  ];
};

const subagent: Builder = (a) => [
  badges([!!a["hermes.subagent.role"] && badge(a["hermes.subagent.role"]), status(a["hermes.subagent.status"])]),
  facts([
    { label: "duration", value: ms(a["hermes.subagent.duration_ms"]) },
    { label: "child session", value: first(a, "hermes.subagent.child_session_id", "hermes.subagent.child_id"), mono: true },
    { label: "parent session", value: first(a, "hermes.subagent.parent_session_id", "hermes.subagent.parent_id"), mono: true },
  ]),
  errorBlock(a),
  value(a, "goal", ["hermes.subagent.goal", "input.value"]),
  value(a, "summary", ["hermes.subagent.summary", "output.value"]),
];

const cron: Builder = (a) => [
  facts([{ label: "job", value: a["hermes.cron.job_id"], mono: true }]),
  errorBlock(a),
  value(a, "input", ["input.value"]),
  value(a, "output", ["output.value"]),
];

// Spans the plugin did not name (#283).
const generic: Builder = (a, span) => [
  facts([
    { label: "span", value: span.name, mono: true },
    { label: "duration", value: fmtDurationMs(span.durationMs) },
    { label: "status", value: span.status?.code === 2 ? "error" : span.status?.code === 1 ? "ok" : null },
    { label: "kind", value: a["openinference.span.kind"] || a["hermes.span_kind"] || null },
    { label: "role", value: a["hermes.call_role"], mono: true },
    { label: "surface", value: a["hermes.execution_surface"] },
  ]),
  errorBlock(a),
  value(a, "input", ["input.value"]),
  value(a, "output", ["output.value"]),
];

const BUILDERS: Partial<Record<Kind, Builder>> = {
  tool,
  llm: call("llm"),
  api: call("api"),
  agent: turn,
  session: turn,
  skill,
  approval,
  subagent,
  cron,
};

/** The summary of one span: its kind and the blocks to draw, in order. */
export function spanSummary(span: SummarySpan): SpanSummaryModel {
  const a = span._attrs || {};
  const kind = kindOf(span.name, a);
  const build = BUILDERS[kind] || generic;
  return { kind, blocks: build(a, span).filter((b): b is SummaryBlock => b !== null) };
}
