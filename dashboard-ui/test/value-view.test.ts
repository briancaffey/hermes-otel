// How a value is drawn, decided once for both UIs (core/values.ts): tool
// results, message parts, failure statuses, role names.
import { describe, expect, it } from "vitest";

import { isBadStatus, isRich, messageText, messageTextView, roleLabel, toolResultView } from "../src/core/values";

describe("value view helpers", () => {
  it("splits a tool result into its output and the other fields", () => {
    expect(toolResultView('{"output":"# Done\\n- a","exit_code":0}')).toEqual({ t: "fields", output: "# Done\n- a", markdown: true, rest: { exit_code: 0 } });
    expect(toolResultView("[1,2]")).toEqual({ t: "list", value: [1, 2] });
    expect(toolResultView("plain words")).toEqual({ t: "text", text: "plain words", markdown: false });
    expect(toolResultView('{"truncated": "previ')).toEqual({ t: "fields", output: null, markdown: false, rest: { truncated: "previ…" } });
    expect(toolResultView('{"broken" here')).toEqual({ t: "text", text: '{"broken" here', markdown: false });
  });

  it("reads a message part as a tool result, markdown or prose", () => {
    expect(messageTextView("tool", "x")).toBe("tool_result");
    expect(messageTextView("assistant", "plain")).toBe("markdown");
    expect(messageTextView("user", "**bold**")).toBe("markdown");
    expect(messageTextView("user", "plain")).toBe("prose");
    expect(
      messageText({
        role: "user",
        parts: [
          { type: "text", text: "a" },
          { type: "other", label: "img", value: 1 },
          { type: "text", text: "b" },
        ],
        toolCallId: null,
        name: null,
      })
    ).toBe("a\nb");
  });

  it("names roles and failure statuses", () => {
    expect(roleLabel("tool")).toBe("tool result");
    expect(roleLabel("critic")).toBe("critic");
    expect(["error", "FAILED", "denied", "timed_out", "timeout", "cancelled"].every(isBadStatus)).toBe(true);
    expect(["completed", "ok", "granted"].some(isBadStatus)).toBe(false);
    expect(isRich("json") && isRich("messages") && !isRich("text")).toBe(true);
  });
});
