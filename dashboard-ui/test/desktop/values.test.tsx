// A span value in the inspector: its Structured / JSON / Raw readings, and how
// the structured one draws what a tool sent back (markdown, a diff, numbered
// file content, JSON inside a string).
import React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { ValueBlock } from "../../src/desktop/inspector/values";
import { $valueView } from "../../src/desktop/state";
import { click, mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  $valueView.set("structured");
});

const RESULT = JSON.stringify({
  success: true,
  results: [{ url: "https://opentelemetry.io/docs/", title: "Traces", content: "# Traces\n\n**Traces** give us the big picture." }],
  diff: "--- a/fib.py\n+++ b/fib.py\n@@ -1 +1 @@\n-print(a)\n+print(a, b)",
  file: "1|import os\n2|print(os.getcwd())",
  inner: '{"exit_code": 0, "stdout": "ok"}',
});

const block = (value: unknown = RESULT) => <ValueBlock label="Result" attrKey="output.value" value={value} />;

describe("ValueBlock readings", () => {
  it("draws each field of a structured result by what it holds", async () => {
    view = await mount(block());
    const el = view.el;
    expect(el.querySelector(".ho-v-md [role=heading]")?.textContent).toBe("Traces");
    expect(el.querySelector(".ho-v-md strong")?.textContent).toBe("Traces");
    expect(el.querySelector(".ho-diff-add")?.textContent).toBe("+print(a, b)");
    expect(el.querySelector(".ho-diff-del")?.textContent).toBe("-print(a)");
    expect([...el.querySelectorAll(".ho-v-lineno")].map((n) => n.textContent)).toEqual(["1", "2"]);
    // JSON inside a string is opened into fields of its own.
    expect(el.textContent).toContain("JSON in text");
    expect(el.textContent).toContain("exit_code");
    // A folded list item is named by its title, and counted from 1.
    expect([...el.querySelectorAll(".ho-json-toggle")].some((b) => (b.textContent || "").startsWith("1Traces"))).toBe(true);
    expect(el.querySelector(".ho-json-code")).toBeNull();
  });

  it("switches to pretty-printed JSON and to the text as recorded, for every value", async () => {
    view = await mount(block());
    await click(view, "JSON");
    expect($valueView.get()).toBe("json");
    const code = view.el.querySelector(".ho-json-code")!;
    expect(code.textContent).toBe(JSON.stringify(JSON.parse(RESULT), null, 2));
    expect(code.querySelector(".ho-json-key-c")?.textContent).toBe('"success"');
    await click(view, "Raw");
    expect(view.el.querySelector(".ho-v-pre")?.textContent).toBe(RESULT);
    expect(view.el.querySelector(".ho-json-code")).toBeNull();
  });

  it("offers markdown as Structured or Raw, and shows its source when JSON is the choice", async () => {
    $valueView.set("json");
    view = await mount(block("# Answer\n\nA **span** is one step."));
    expect([...view.el.querySelectorAll(".ho-v-tools button")].map((b) => b.textContent).filter(Boolean)).not.toContain("JSON");
    expect(view.el.querySelector(".ho-v-pre")?.textContent).toBe("# Answer\n\nA **span** is one step.");
    await click(view, "Structured");
    expect(view.el.querySelector("[role=heading]")?.textContent).toBe("Answer");
  });

  it("reads a result that was cut off part-way, and says it was cut", async () => {
    view = await mount(block(RESULT.slice(0, RESULT.indexOf("give us") + 4)));
    expect(view.el.querySelector(".ho-v-note")?.textContent).toContain("Only the start of this value was recorded");
    expect(view.el.querySelector(".ho-v-md [role=heading]")?.textContent).toBe("Traces");
    await click(view, "Raw");
    expect(view.el.querySelector(".ho-v-note")).toBeNull();
  });

  it("gives plain text no switch", async () => {
    view = await mount(block("strawberry"));
    expect(view.el.querySelector(".ho-v-tools")).toBeNull();
    expect(view.text()).toContain("strawberry");
  });
});
