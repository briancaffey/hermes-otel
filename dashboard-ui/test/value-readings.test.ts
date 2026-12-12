// The three readings of a rich value (core/values.ts): what a string inside a
// structured value holds, pretty JSON as coloured pieces, the raw text, and
// the few words standing for a folded node.
import { describe, expect, it } from "vitest";

import { classify, isCutJson, isJsonValue, jsonTokens, nodePreview, parseCutJson, pretty, rawText, textView, toolResultView } from "../src/core/values";

describe("textView", () => {
  it("opens JSON carried inside a string", () => {
    expect(textView('{"a": [1, 2]}')).toEqual({ t: "json", value: { a: [1, 2] } });
  });

  it("reads a unified diff line by line", () => {
    const v = textView("--- a/fib.py\n+++ b/fib.py\n@@ -1,2 +1,2 @@\n a = 0\n-print(a)\n+print(a, b)");
    expect(v.t).toBe("diff");
    expect(v.t === "diff" && v.lines.map((l) => l.sign).join("")).toBe("hh@ -+");
  });

  it("splits numbered file content into line numbers and text", () => {
    const v = textView("76|# Traces\n77|\n78|A span is one step.");
    expect(v).toEqual({
      t: "numbered",
      lines: [
        { n: "76", text: "# Traces" },
        { n: "77", text: "" },
        { n: "78", text: "A span is one step." },
      ],
    });
  });

  it("knows markdown, a lone web address and plain text", () => {
    expect(textView("# Traces\n\n**Traces** give us the big picture.").t).toBe("markdown");
    expect(textView(" https://opentelemetry.io/docs/ ").t).toBe("url");
    expect(textView("strawberry")).toEqual({ t: "text", block: false });
    expect(textView("STDOUT:\nSTDERR: Traceback")).toEqual({ t: "text", block: true });
  });

  it("keeps a truncated JSON preview as text, not markdown", () => {
    expect(textView('{"content": "# Title\\n- one').t).toBe("text");
  });
});

describe("jsonTokens", () => {
  it("tells keys from strings and keeps every character", () => {
    const text = JSON.stringify({ name: "a: b", n: -1.5e3, ok: true, none: null, list: ["x"] }, null, 2);
    const tokens = jsonTokens(text);
    expect(tokens.map((t) => t.v).join("")).toBe(text);
    expect(tokens.filter((t) => t.t === "key").map((t) => t.v)).toEqual(['"name"', '"n"', '"ok"', '"none"', '"list"']);
    expect(tokens.filter((t) => t.t === "str").map((t) => t.v)).toEqual(['"a: b"', '"x"']);
    expect(tokens.find((t) => t.t === "num")?.v).toBe("-1500");
    expect(tokens.find((t) => t.t === "lit")?.v).toBe("true");
    expect(tokens.find((t) => t.t === "null")?.v).toBe("null");
  });

  it("survives text that is not JSON", () => {
    const text = 'not json: {"a": tru';
    expect(
      jsonTokens(text)
        .map((t) => t.v)
        .join("")
    ).toBe(text);
  });
});

describe("rawText, isJsonValue and nodePreview", () => {
  it("leaves a recorded string alone and compacts anything else", () => {
    expect(rawText('{ "a":  1 }')).toBe('{ "a":  1 }');
    expect(rawText({ a: 1 })).toBe('{"a":1}');
    expect(rawText(null)).toBe("");
  });

  it("says whether a pretty-printed reading exists", () => {
    expect(isJsonValue('{"a": 1}')).toBe(true);
    expect(isJsonValue([1])).toBe(true);
    expect(isJsonValue("# heading")).toBe(false);
  });

  it("names a folded node by its naming field, else by its size", () => {
    expect(nodePreview({ url: "https://x.test", title: "Traces" })).toBe("Traces");
    expect(nodePreview({ a: 1, b: 2 })).toBe("2 fields");
    expect(nodePreview([1])).toBe("1 item");
  });
});

describe("JSON cut off part-way", () => {
  const whole = JSON.stringify({
    success: true,
    data: { web: [{ url: "https://x.test", title: "Traces", description: "# Traces\n## Spans" }, { url: "https://y.test" }] },
    n: 12,
  });

  it("keeps everything before the cut, wherever it falls", () => {
    for (let n = 2; n < whole.length; n++) {
      const got = parseCutJson(whole.slice(0, n));
      expect(got, `cut at ${n}`).not.toBeNull();
      expect(got!.cut, `cut at ${n}`).toBe(true);
    }
    expect(parseCutJson(whole)).toEqual({ value: JSON.parse(whole), cut: false });
  });

  it("closes the open string with an ellipsis and drops what never started", () => {
    const at = whole.indexOf("## Spans") + 4;
    expect(parseCutJson(whole.slice(0, at))!.value).toEqual({
      success: true,
      data: { web: [{ url: "https://x.test", title: "Traces", description: "# Traces\n## S…" }] },
    });
    expect(parseCutJson('{"a": 1, "b": tru')!.value).toEqual({ a: 1 });
    expect(parseCutJson('{"a": "x\\')!.value).toEqual({ a: "x…" });
  });

  it("refuses text that is broken rather than cut, or is not JSON at all", () => {
    expect(parseCutJson('{"a" 1}')).toBeNull();
    expect(parseCutJson('{"a": 1} trailing')).toBeNull();
    expect(parseCutJson("[link](https://x.test) and prose")).toBeNull();
    expect(parseCutJson("plain text")).toBeNull();
  });

  it("gives a cut-off result its structured and JSON readings", () => {
    const cutText = whole.slice(0, whole.indexOf("## Spans") + 4);
    expect(isCutJson(cutText)).toBe(true);
    expect(isCutJson(whole)).toBe(false);
    expect(classify("output.value", cutText).kind).toBe("json");
    expect(isJsonValue(cutText)).toBe(true);
    expect(JSON.parse(pretty(cutText)).data.web[0].title).toBe("Traces");
    expect(toolResultView('{"output": "line one\\nline tw').t).toBe("fields");
  });
});
