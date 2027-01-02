// What an attribute value is, and the per-key rules (src/values.ts).
import { describe, expect, it } from "vitest";
import {
  classify,
  fmtCount,
  imageView,
  looksLikeMarkdown,
  parseChat,
  parsePyRepr,
  parseToolCalls,
  splitList,
  splitToolResult,
  turnTools,
} from "../src/core/values";

const MESSAGES = JSON.stringify([
  { role: "system", content: "You are Hermes." },
  { role: "user", content: "Run `ls`." },
  {
    role: "assistant",
    content: null,
    tool_calls: [{ id: "call-1", type: "function", function: { name: "terminal", arguments: '{"command": "ls"}' } }],
  },
  { role: "tool", tool_call_id: "call-1", content: '{"output": "a\\nb", "exit_code": 0}' },
]);

describe("images in a message", () => {
  const PNG = "data:image/png;base64,AAAA";
  const partOf = (part: any) => parseChat([{ role: "user", parts: [part] }])![0].parts[0];

  it("reads the GenAI, OpenAI and Anthropic shapes", () => {
    for (const part of [
      { type: "uri", modality: "image", uri: PNG },
      { type: "image_url", image_url: { url: PNG } },
      { type: "input_image", image_url: PNG },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
    ])
      expect(partOf(part)).toEqual({ type: "image", src: PNG });
    expect(partOf({ type: "uri", modality: "audio", uri: "x" })).toMatchObject({ type: "other" });
  });

  it("draws recorded bytes, and never fetches the address a prompt named", () => {
    expect(imageView(PNG)).toEqual({ src: PNG, note: "PNG image, 3 bytes" });
    expect(imageView("https://example.test/a.png")).toEqual({ src: null, note: "Image at https://example.test/a.png" });
    expect(imageView("data:image/png;base64,AAAA… 9,000 characters left out …AAAA")).toMatchObject({ src: null });
    expect(imageView("data:text/html;base64,AAAA").src).toBeNull();
  });
});

describe("parseChat", () => {
  it("reads the OTel GenAI parts schema (#647)", () => {
    const msgs = parseChat(
      JSON.stringify([
        { role: "user", parts: [{ type: "text", content: "list files" }] },
        { role: "assistant", parts: [{ type: "tool_call", id: "c1", name: "terminal", arguments: { command: "ls" } }] },
        { role: "tool", parts: [{ type: "tool_call_response", id: "c1", response: "a.txt" }] },
        { role: "assistant", parts: [{ type: "text", content: "One file." }], finish_reason: "stop" },
      ])
    )!;
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(msgs[0].parts).toEqual([{ type: "text", text: "list files" }]);
    expect(msgs[1].parts).toEqual([{ type: "tool_call", id: "c1", name: "terminal", args: { command: "ls" } }]);
    expect(msgs[2].parts).toEqual([{ type: "text", text: "a.txt" }]);
    expect(msgs[2].toolCallId).toBe("c1");
    expect(msgs[3].parts).toEqual([{ type: "text", text: "One file." }]);
  });

  it("renders gen_ai.system_instructions text parts as prose", () => {
    const c = classify("gen_ai.system_instructions", JSON.stringify([{ type: "text", content: "You are Hermes." }]));
    expect(c.kind).toBe("markdown");
    expect(c.value).toBe("You are Hermes.");
  });

  it("reads OpenAI-style messages with tool calls and tool results", () => {
    const msgs = parseChat(MESSAGES)!;
    expect(msgs.map((m) => m.role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(msgs[2].parts).toEqual([{ type: "tool_call", id: "call-1", name: "terminal", args: { command: "ls" } }]);
    expect(msgs[3].toolCallId).toBe("call-1");
  });

  it("reads the flattened Hermes tool-call shape and content parts", () => {
    const msgs = parseChat([
      { role: "assistant", tool_calls: [{ id: "c", name: "read_file", arguments: { path: "/x" } }] },
      {
        role: "user",
        content: [
          { type: "text", text: "hi" },
          { type: "image_url", image_url: { url: "data:..." } },
        ],
      },
    ])!;
    expect(msgs[0].parts[0]).toMatchObject({ type: "tool_call", name: "read_file", args: { path: "/x" } });
    expect(msgs[1].parts[0]).toEqual({ type: "text", text: "hi" });
    expect(msgs[1].parts[1]).toMatchObject({ type: "image" });
  });

  it("is null for anything that is not a message list", () => {
    expect(parseChat("plain text")).toBeNull();
    expect(parseChat('{"name": "x"}')).toBeNull();
    expect(parseChat([{ id: "c", name: "terminal", arguments: {} }])).toBeNull();
  });
});

describe("parseToolCalls", () => {
  it("accepts the api span's output shape (flattened calls without roles)", () => {
    const calls = parseToolCalls('[{"id": "c1", "name": "terminal", "arguments": {"command": "ls"}, "provider_data": null}]')!;
    expect(calls).toEqual([{ id: "c1", name: "terminal", args: { command: "ls" } }]);
  });
  it("is null for text or objects", () => {
    expect(parseToolCalls("# heading")).toBeNull();
    expect(parseToolCalls('{"output": 1}')).toBeNull();
  });
});

describe("classify", () => {
  it("names each kind the detail view renders", () => {
    expect(classify("input.value", MESSAGES).kind).toBe("messages");
    expect(classify("output.value", '[{"id":"c","name":"t","arguments":{}}]').kind).toBe("tool_calls");
    expect(classify("gen_ai.tool.call.arguments", '{"path": "/x"}').kind).toBe("json");
    expect(classify("output.value", "# Title\n\nbody").kind).toBe("markdown");
    expect(classify("gen_ai.system_instructions", "You are Hermes.").kind).toBe("markdown");
    expect(classify("hermes.tool.command", "ls -la").kind).toBe("command");
    expect(classify("hermes.turn.tools", "read_file,write_file")).toMatchObject({ kind: "list", value: ["read_file", "write_file"] });
    expect(classify("hermes.turn.tool_commands", "echo a|echo b")).toMatchObject({ kind: "list", value: ["echo a", "echo b"] });
    expect(classify("gen_ai.response.finish_reasons", "['tool_calls']")).toMatchObject({ kind: "list", value: ["tool_calls"] });
    expect(classify("hermes.skill.path", "/a/b/SKILL.md").kind).toBe("path");
    expect(classify("hermes.link", "https://phoenix.lan/t/1").kind).toBe("url");
    expect(classify("llm.response.duration_ms", "10251.8")).toMatchObject({ kind: "duration", value: 10251.8 });
    expect(classify("hermes.session.duration_s", "16.3")).toMatchObject({ kind: "duration", value: 16300 });
    expect(classify("gen_ai.usage.total_tokens", "12163")).toMatchObject({ kind: "count", value: 12163 });
    expect(classify("hermes.session.completed", "True")).toMatchObject({ kind: "bool", value: true });
    expect(classify("hermes.session_id", "20260926_185558_9bb336").kind).toBe("id");
    expect(classify("hermes.platform", "cli").kind).toBe("text");
    // a truncated JSON preview is not valid JSON and must not be read as markdown
    // A preview cut off part-way still reads as JSON: what was recorded, with the open string closed.
    const cut = classify("output.value", '{"success": true, "content": "# Title\\n\\n**bold**');
    expect(cut.kind).toBe("json");
    expect(cut.value).toEqual({ success: true, content: "# Title\n\n**bold**…" });
    expect(classify("output.value", '{"success" true').kind).toBe("code");
    expect(classify("x", "").kind).toBe("empty");
  });
});

describe("lists, python reprs, tool results, turn tools", () => {
  it("splits the plugin's delimited lists and python reprs", () => {
    expect(splitList("hermes.turn.tool_outcomes", "completed")).toEqual(["completed"]);
    expect(parsePyRepr("['a', 'b']")).toEqual(["a", "b"]);
    expect(parsePyRepr("{'ok': True}")).toEqual({ ok: true });
    expect(parsePyRepr("plain")).toBe("plain");
  });
  it("separates a tool result's output from its other fields", () => {
    expect(splitToolResult('{"output": "hello", "exit_code": 1, "success": false}')).toEqual({
      output: "hello",
      rest: { exit_code: 1, success: false },
      error: "failed",
    });
    expect(splitToolResult("just text")).toEqual({ output: "just text", rest: null, error: null });
  });
  it("splits tool targets on the plugin's | separator (#612)", () => {
    expect(splitList("hermes.turn.tool_targets", "/tmp/a,b.txt|https://x.test/?q=1,2")).toEqual(["/tmp/a,b.txt", "https://x.test/?q=1,2"]);
    expect(classify("hermes.turn.tool_targets", "/a|/b")).toMatchObject({ kind: "list", value: ["/a", "/b"] });
  });
  it("keeps the turn's tool sets apart instead of pairing them by position (#612)", () => {
    // Two calls: terminal "echo a" completed, read_file /etc/x errored. The plugin
    // sorts the distinct outcomes, so index 0 of outcomes is not the first call's.
    const t = turnTools({
      "hermes.turn.tools": "read_file,terminal",
      "hermes.turn.tool_count": "2",
      "hermes.turn.tool_outcomes": "completed,error",
      "hermes.turn.tool_commands": "echo a",
      "hermes.turn.tool_targets": "/etc/x|/tmp/y",
    });
    expect(t).toEqual({
      tools: ["read_file", "terminal"],
      outcomes: ["completed", "error"],
      commands: ["echo a"],
      targets: ["/etc/x", "/tmp/y"],
    });
    expect(turnTools({})).toEqual({ tools: [], outcomes: [], commands: [], targets: [] });
  });
  it("formats counts and spots markdown", () => {
    expect(fmtCount(1234567)).toBe("1,234,567");
    expect(looksLikeMarkdown("- a\n- b")).toBe(true);
    expect(looksLikeMarkdown("plain sentence.")).toBe(false);
  });
});
