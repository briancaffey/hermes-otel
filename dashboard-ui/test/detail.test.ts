// Detail helpers, URL state and log parameters (#185, #186).
import { describe, expect, it } from "vitest";
import { groupAttrs, headerFacts } from "../src/core/lib";
import { readNav, navSearch } from "../src/nav";
import { logParams, DEFAULT_LOG_FILTERS } from "../src/core/params";

describe("groupAttrs", () => {
  it("groups by prefix and folds duplicate conventions", () => {
    const g = groupAttrs({
      "gen_ai.request.model": "m",
      "llm.model_name": "m",
      "gen_ai.usage.total_tokens": 5,
      "llm.token_count.total": 5,
      "hermes.session_id": "s",
      "session.id": "s",
      session_id: "s",
      "tool.name": "t",
      other: 1,
    });
    expect(g.map((x) => x.prefix)).toEqual(["hermes", "gen_ai", "tool", "other"]);
    const genai = g.find((x) => x.prefix === "gen_ai")!;
    expect(genai.entries.map((e) => e.key)).toEqual(["gen_ai.request.model", "gen_ai.usage.total_tokens"]);
    expect(genai.entries[0].aliases).toEqual(["llm.model_name"]);
    expect(g.find((x) => x.prefix === "hermes")!.entries[0].aliases).toEqual(["session.id", "session_id"]);
    expect(g.find((x) => x.prefix === "llm")).toBeUndefined();
  });
});

describe("headerFacts", () => {
  const root = {
    "gen_ai.request.model": "nano",
    "gen_ai.response.model": "ultra:free",
    "gen_ai.usage.total_tokens": 42638,
    "gen_ai.usage.input_tokens": 42000,
    "gen_ai.usage.output_tokens": 638,
    "gen_ai.usage.reasoning.output_tokens": 100,
    "gen_ai.usage.cache_read.input_tokens": 8640,
    "hermes.turn.tools": '["write_file","read_file"]',
    "hermes.turn.exit_reason": "text_response",
    "hermes.turn.final_status": "completed",
    "hermes.session_id": "s-1",
    "hermes.turn.number": "1",
    "hermes.platform": "cli",
  };
  it("reads the turn's facts from the root span", () => {
    const f = headerFacts(root);
    expect(f.requestModel).toBe("nano");
    expect(f.responseModel).toBe("ultra:free");
    expect(f.totalTokens).toBe(42638);
    expect(f.reasoningTokens).toBe(100);
    expect(f.cacheReadTokens).toBe(8640);
    expect(f.cost).toBeNull();
    expect(f.tools).toEqual(["write_file", "read_file"]);
    expect(f.exitReason).toBe("text_response");
    expect(f.session).toBe("s-1");
    expect(f.turn).toBe(1);
    expect(f.platform).toBe("cli");
  });
  it("hides the served model when it equals the request and sums the model calls when the root has no total", () => {
    const f = headerFacts({ "gen_ai.request.model": "m", "gen_ai.response.model": "m" }, [
      { name: "chat m", attributes: { "gen_ai.usage.total_tokens": 10, "gen_ai.usage.input_tokens": 8, "gen_ai.usage.output_tokens": 2 } },
      { name: "hermes.logical_llm_call", attributes: { "gen_ai.usage.total_tokens": 10, "gen_ai.usage.input_tokens": 8, "gen_ai.usage.output_tokens": 2 } },
      { name: "chat m", attributes: { "gen_ai.usage.total_tokens": 5 } },
    ]);
    expect(f.responseModel).toBeNull();
    // model calls only: the logical call wrapping them is never added (#283)
    expect(f.totalTokens).toBe(15);
    expect(f.inputTokens).toBe(8);
  });
  it("names the first model call's model when the root names none (#742)", () => {
    const f = headerFacts({}, [
      { name: "hermes.turn", attributes: {} },
      { name: "openai.chat_completions", attributes: { "openinference.span.kind": "LLM", "llm.model_name": "m2" } },
    ]);
    expect(f.requestModel).toBe("m2");
    expect(headerFacts({ "gen_ai.request.model": "root" }, [{ name: "chat x", attributes: { "gen_ai.request.model": "x" } }]).requestModel).toBe("root");
  });
  it("reads NeMo Relay's zero root total as none (#742)", () => {
    const f = headerFacts({ "gen_ai.usage.total_tokens": 0 }, [{ name: "chat m", attributes: { "gen_ai.usage.total_tokens": 7 } }]);
    expect(f.totalTokens).toBe(7);
    expect(headerFacts({ "gen_ai.usage.total_tokens": 0 }, []).totalTokens).toBe(0);
  });
});

describe("nav", () => {
  it("round-trips the state through the query string", () => {
    expect(readNav("?tab=traces&source=local&trace=abc&junk=1")).toEqual({ tab: "traces", source: "local", trace: "abc" });
    expect(navSearch({ tab: "logs", trace: "" }, "?tab=traces&trace=abc&view=turns")).toBe("?tab=logs&view=turns");
    expect(navSearch({}, "")).toBe("");
  });
});

describe("logParams", () => {
  it("maps the filters onto the search route with the backend", () => {
    const p = Object.fromEntries(logParams({ ...DEFAULT_LOG_FILTERS, minLevel: "30", logger: "agent", traceId: "t", text: "x", lookback: 6 }, "oo", 200));
    expect(p).toEqual({ lookback_hours: "6", limit: "200", min_level: "30", logger: "agent", trace_id: "t", text: "x", backend: "oo" });
    expect(Object.fromEntries(logParams(DEFAULT_LOG_FILTERS, "local", 50))).toEqual({ lookback_hours: "1", limit: "50" });
  });
});
