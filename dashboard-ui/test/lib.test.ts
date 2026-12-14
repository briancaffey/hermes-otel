// Unit tests for the pure helpers in src/lib.ts (#189). The fixture is a real
// turn captured from the local store on 2026-09-20: three API calls
// (13989 + 14268 + 14381 = 42,638 tokens), two tool calls, one llm span and
// the agent root that carries the turn total.
import { describe, expect, it } from "vitest";
import { groupLiveTraces, traceTotals, traceSpanCount, LiveSpan, metricOtlpName } from "../src/core/lib";

const T = "daaf7828a1b2c3d4e5f60718293a4b5c";
function span(name: string, id: string, parent: string | null, attrs: Record<string, any> = {}, start = 0, end = 1): LiveSpan {
  return {
    trace_id: T,
    span_id: id,
    parent_span_id: parent,
    name,
    start_time_unix_nano: 1_000_000 + start,
    end_time_unix_nano: 1_000_000 + end,
    duration_ms: (end - start) / 1e6,
    status: "OK",
    attributes: attrs,
    seq: 0,
  };
}
const MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning-nvfp4";
const turn: LiveSpan[] = [
  span(`chat ${MODEL}`, "a1", "l1", { "gen_ai.usage.total_tokens": 13989, "llm.token_count.total": 13989, "gen_ai.request.model": MODEL }),
  span("execute_tool write_file", "t1", "l1"),
  span(`chat ${MODEL}`, "a2", "l1", { "gen_ai.usage.total_tokens": 14268, "llm.token_count.total": 14268 }),
  span("execute_tool read_file", "t2", "l1"),
  span(`chat ${MODEL}`, "a3", "l1", { "gen_ai.usage.total_tokens": 14381, "llm.token_count.total": 14381 }),
  span("hermes.logical_llm_call", "l1", "root", { "gen_ai.request.model": MODEL }),
  span("hermes.turn", "root", null, { "gen_ai.usage.total_tokens": 42638, "llm.token_count.total": 42638, "gen_ai.request.model": MODEL }, 0, 64_240_000_000),
];

describe("traceTotals (#178)", () => {
  it("counts a turn once: the root's total, not root + api spans", () => {
    expect(traceTotals(turn)).toEqual({ tokens: 42638, cost: null });
  });
  it("sums the model calls only when the root carries no total", () => {
    const noRootTotal = turn.map((s) => (s.name === "hermes.turn" ? { ...s, attributes: {} } : s));
    expect(traceTotals(noRootTotal).tokens).toBe(42638);
  });
  it("never counts the logical calls, which wrap the model calls", () => {
    const withLlmTotals = turn.map((s) =>
      s.name === "hermes.logical_llm_call"
        ? { ...s, attributes: { ...s.attributes, "gen_ai.usage.total_tokens": 42638 } }
        : s.name === "hermes.turn"
          ? { ...s, attributes: {} }
          : s
    );
    expect(traceTotals(withLlmTotals).tokens).toBe(42638);
  });
  it("reports no cost rather than $0 when nothing carries a cost", () => {
    expect(traceTotals(turn).cost).toBeNull();
  });
  it("takes cost from the root when present, else the model calls", () => {
    const withCost = turn.map((s) => (s.name.startsWith("chat ") ? { ...s, attributes: { ...s.attributes, "hermes.cost.usage": 0.01 } } : s));
    expect(traceTotals(withCost).cost).toBeCloseTo(0.03);
  });
  it("leaves auxiliary model calls out of the turn's subtotal (#389)", () => {
    const withAux = [
      ...turn.map((s) => (s.name === "hermes.turn" ? { ...s, attributes: {} } : s)),
      span("chat gpt-4o-mini", "x1", "root", { "gen_ai.usage.total_tokens": 999, "hermes.query_source": "auxiliary" }),
    ];
    expect(traceTotals(withAux).tokens).toBe(42638);
  });
  it("reads a zero root total as no roll-up and sums the calls (NeMo Relay, #742)", () => {
    const zeroRoot = turn.map((s) => (s.name === "hermes.turn" ? { ...s, attributes: { "gen_ai.usage.total_tokens": 0 } } : s));
    expect(traceTotals(zeroRoot).tokens).toBe(42638);
  });
  it("counts OpenInference model calls by their kind (NeMo Relay on Phoenix, #743)", () => {
    const oi = [
      span("hermes.session", "s", null, { "openinference.span.kind": "AGENT", "llm.token_count.total": 0 }),
      span("openai.chat_completions", "c", "s", { "openinference.span.kind": "LLM", "llm.token_count.total": 70 }),
    ];
    expect(traceTotals(oi).tokens).toBe(70);
  });
  it("shows no total for a root whose cost status carries no amount (#252)", () => {
    const partial = turn.map((s) =>
      s.name.startsWith("chat ")
        ? { ...s, attributes: { ...s.attributes, "hermes.cost.usage": 0.01 } }
        : s.name === "hermes.turn"
          ? { ...s, attributes: { ...s.attributes, "hermes.cost.status": "partial" } }
          : s
    );
    expect(traceTotals(partial).cost).toBeNull();
  });
});

describe("groupLiveTraces", () => {
  it("builds one trace with the corrected totals and the span count", () => {
    const [t] = groupLiveTraces(turn);
    expect(t.traceId).toBe(T);
    expect(t.rootName).toBe("hermes.turn");
    expect(t.spanCount).toBe(7);
    expect(t.tokens).toBe(42638);
    expect(t.cost).toBeNull();
    expect(t.model).toBe(MODEL);
  });
});

describe("traceSpanCount (#179)", () => {
  it("uses the adapter's spanCount", () => {
    expect(traceSpanCount({ spanCount: 5, spanSets: [{ spans: [{}] }] })).toBe(5);
  });
  it("uses Tempo's per-service stats", () => {
    expect(traceSpanCount({ serviceStats: { a: { spanCount: 2 }, b: { spanCount: 3 } } })).toBe(5);
  });
  it("shows nothing rather than the matched-span count", () => {
    expect(traceSpanCount({ spanSets: [{ spans: [{}], matched: 1 }] })).toBeNull();
  });
});

describe("metricOtlpName", () => {
  it("maps Prometheus-style names back to the OTLP name", () => {
    expect(metricOtlpName("hermes_token_usage")).toBe("hermes.token.usage");
    expect(metricOtlpName("gen_ai_execute_tool_duration_seconds_sum")).toBe("gen_ai.execute_tool.duration");
    expect(metricOtlpName("hermes_api_time_to_first_chunk_seconds_count")).toBe("hermes.api.time_to_first_chunk");
    expect(metricOtlpName("hermes_subagent_run_duration_seconds_bucket")).toBe("hermes.subagent.run.duration");
    expect(metricOtlpName("hermes_prompt_cache_tokens")).toBe("hermes.prompt_cache.tokens");
    expect(metricOtlpName("hermes.session.count")).toBe("hermes.session.count");
    expect(metricOtlpName("process.cpu.utilization")).toBe("process.cpu.utilization");
  });
});
