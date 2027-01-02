// What a span did, in words (core/activity.ts). The payloads are the shapes
// Hermes v1.1.3 recorded in real turns.
import { describe, expect, it } from "vitest";

import { approvalActivity, describeTool, saidBy, shortCommand, shortenPaths, shortPath, spanColor, spanLabel, toolActivity } from "../src/core/activity";

const call = (name: string, args: any, result: any = null) => describeTool(name, JSON.stringify(args), result == null ? null : JSON.stringify(result));
const line = (a: ReturnType<typeof call>, running = false) => [running ? a.doing : a.did, a.object, a.outcome].filter(Boolean).join(" | ");

describe("describeTool", () => {
  it("says what a command did and how it ended", () => {
    const a = call("terminal", { command: "cd /work && python3 test.py" }, { output: "\u001b[31mFAILED\u001b[0m\n", exit_code: 1, error: null });
    expect(line(a)).toBe("Ran | python3 test.py | exit 1");
    expect(a.bad).toBe(true);
    expect(a.screen).toEqual({ t: "terminal", command: "cd /work && python3 test.py", output: "FAILED", exit: 1 });
  });

  it("speaks in the present while a tool runs", () => {
    const a = call("terminal", { command: "sleep 4" });
    expect(line(a, true)).toBe("Running | sleep 4");
    expect(a.screen).toMatchObject({ output: null, exit: null });
  });

  it("says when Hermes did not let a command run", () => {
    const a = call("terminal", { command: "rm -rf x" }, { output: "", exit_code: -1, error: "BLOCKED: Command flagged as dangerous", status: "blocked" });
    expect(line(a)).toBe("Was not allowed: running | rm -rf x");
    expect(a.bad).toBe(true);
  });

  it("reads a file, an edit, a new file and a missing one", () => {
    const read = call("read_file", { path: "/a/b/stats.py" }, { content: "1|def f():\n2|    return 1", total_lines: 2 });
    expect(line(read)).toBe("Read | b/stats.py | 2 lines");
    expect(read.screen).toMatchObject({ t: "code", lines: [{ n: "1" }, { n: "2", text: "    return 1" }] });
    const diff = "--- a/x.py\n+++ b/x.py\n@@ -1,2 +1,3 @@\n def f():\n-    return 1\n+    x = 1\n+    return x\n";
    const patch = call("patch", { path: "x.py", old_string: "a", new_string: "b" }, { success: true, diff });
    expect(line(patch)).toBe("Edited | x.py | +2 −1");
    expect(call("patch", { path: "x.py", old_string: "a", new_string: "b" }).screen).toMatchObject({ t: "diff", added: 1, removed: 1 });
    expect(line(call("write_file", { path: "h.txt", content: "one\ntwo\n" }, { bytes_written: 8 }))).toBe("Wrote | h.txt | 2 lines");
    const missing = call("read_file", { path: "no.txt" }, { content: "", error: "File not found: /private/tmp/a/b/c/no.txt" });
    expect(line(missing)).toBe("Failed reading | no.txt | File not found: …/c/no.txt");
    expect(missing.bad).toBe(true);
  });

  it("lists searches, plans and delegations", () => {
    expect(line(call("search_files", { pattern: "def " }, { total_count: 4, matches: [{ path: "/a/b/c.py", line: 1, content: "def f" }] }))).toBe(
      "Searched for | def  | 4 matches"
    );
    expect(line(call("search_files", { pattern: "*.py", target: "files" }, { total_count: 1, files: ["/a/b/c.py"] }))).toBe(
      "Looked for files like | *.py | 1 file"
    );
    expect(line(call("search_files", { pattern: "x" }, { total_count: 0 }))).toBe("Searched for | x | nothing found");
    const plan = call("todo_list", {
      todos: [
        { content: "a", status: "completed" },
        { content: "b", status: "in_progress" },
      ],
    });
    expect(line(plan, true)).toBe("Updating | the plan | 1 of 2 done");
    const sent = call(
      "delegate_task",
      { tasks: [{ goal: "one" }, { goal: "two" }] },
      {
        results: [
          { task_index: 1, status: "completed", summary: "ok" },
          { task_index: 0, status: "failed" },
        ],
      }
    );
    expect(line(sent)).toBe("Delegated to | 2 subagents | not all finished");
    expect(sent.screen).toMatchObject({
      t: "agents",
      items: [
        { goal: "one", status: "failed" },
        { goal: "two", summary: "ok" },
      ],
    });
  });

  it("does not claim what did not happen", () => {
    expect(line(call("patch", { path: "x.py", old_string: "a", new_string: "b" }, { success: false, error: "old_string not found" }))).toBe(
      "Failed editing | x.py | old_string not found"
    );
    const none = call(
      "delegate_task",
      { tasks: [{ goal: "a" }, { goal: "b" }, { goal: "c" }] },
      { error: "This batch exceeds the budget. No subagents started." }
    );
    expect(line(none)).toMatch(/^Could not start \| 3 subagents \| This batch exceeds/);
    expect(none.screen).toMatchObject({ t: "prose" });
  });

  it("never counts what was cut off", () => {
    const whole = JSON.stringify({ success: true, skills: Array.from({ length: 43 }, (_, i) => ({ name: `s${i}`, description: "d" })), count: 43 });
    expect(describeTool("skills_list", "{}", whole).outcome).toBe("43 skills");
    const cut = describeTool("skills_list", "{}", `${whole.slice(0, 300)}...`);
    expect(cut.outcome).toBeNull();
    expect(cut.screen).toMatchObject({ t: "list" });
    const shortened = { path: "a.py", content: "x\n… 9,000 characters left out …\ny" };
    expect(call("write_file", shortened, { bytes_written: 1 }).outcome).toBeNull();
    const both = JSON.stringify({
      results: [
        { task_index: 0, status: "completed", summary: "s" },
        { task_index: 1, status: "failed" },
      ],
    });
    expect(describeTool("delegate_task", JSON.stringify({ tasks: [{ goal: "a" }, { goal: "b" }] }), both.slice(0, 60)).outcome).toBeNull();
  });

  it("names a tool it does not know as it is, and shows its text", () => {
    expect(line(call("mcp_github_create_issue", { title: "Bug" }, { result: "ok" }))).toBe("Used | create issue (github): Bug");
    expect(describeTool("odd_tool", "not json", '"plain words"').screen).toEqual({ t: "prose", text: "plain words" });
    expect(() => describeTool("terminal", null, "{broken")).not.toThrow();
    expect(() => describeTool("web_search", "[1,2]", "[]")).not.toThrow();
  });
});

describe("spans in words", () => {
  it("takes the exit code from the span when the result was cut before it", () => {
    const a = toolActivity({
      name: "execute_tool terminal",
      status: "OK",
      attributes: { "gen_ai.tool.call.arguments": '{"command":"ls"}', "gen_ai.tool.call.result": '{"output": "a\\nb...', "hermes.terminal.returncode": 2 },
    });
    expect(a).toMatchObject({ outcome: "exit 2", bad: true });
  });

  it("names the command with content capture off", () => {
    const a = toolActivity({ name: "execute_tool terminal", status: "OK", attributes: { "hermes.tool.command": "make test" } });
    expect(a).toMatchObject({ object: "make test", mono: true, screen: null });
    const ended = toolActivity({
      name: "execute_tool terminal",
      status: "OK",
      attributes: { "hermes.tool.command": "make test", "hermes.terminal.returncode": 2 },
    });
    expect(ended).toMatchObject({ object: "make test", outcome: "exit 2", bad: true, screen: null });
  });

  it("tells an approval that is waited for from one that was given, refused or ran out", () => {
    const at = { "hermes.approval.command": "rm -rf build", "hermes.approval.description": "recursive delete" };
    expect(approvalActivity({ attributes: at })).toMatchObject({
      doing: "Waiting for approval of",
      object: "rm -rf build",
      bad: false,
      screen: { t: "ask", question: "Flagged: recursive delete" },
    });
    expect(approvalActivity({ attributes: { ...at, "hermes.approval.granted": true, "hermes.approval.choice": "once" } })).toMatchObject({
      did: "Approved",
      bad: false,
    });
    expect(approvalActivity({ attributes: { ...at, "hermes.approval.granted": false } })).toMatchObject({ did: "Refused", bad: true });
    expect(approvalActivity({ attributes: { ...at, "hermes.approval.granted": false, "hermes.approval.timed_out": true } })).toMatchObject({
      outcome: "timed out",
      bad: true,
    });
  });

  it("labels a waterfall row only where the name does not say it", () => {
    expect(spanLabel({ name: "execute_tool terminal", status: "OK", attributes: { "gen_ai.tool.call.arguments": '{"command":"ls /root"}' } })).toBe("ls /root");
    expect(spanLabel({ name: "chat gpt", status: "OK", attributes: {} })).toBeNull();
  });

  it("tells a model call that looks at an image from one that only talks", () => {
    const label = (attributes: Record<string, any>) => spanLabel({ name: "chat m", status: "OK", attributes });
    expect(label({ "hermes.auxiliary.task": "vision", "hermes.request.image_count": 1, "hermes.span.before_turn": true })).toBe(
      "looks at an image sent with the message"
    );
    expect(label({ "hermes.auxiliary.task": "vision" })).toBe("looks at an image");
    expect(label({ "hermes.request.image_count": 2 })).toBe("sent 2 images");
    expect(label({ "hermes.auxiliary.task": "title_generation" })).toBeNull();
  });

  it("gives a model call that carries an image a colour of its own", () => {
    const text = spanColor("chat m", {});
    expect(spanColor("chat m", { "hermes.request.image_count": 1 })).not.toBe(text);
    expect(spanColor("chat m", { "hermes.auxiliary.task": "vision" })).not.toBe(text);
    expect(spanColor("chat m", { "hermes.auxiliary.task": "title_generation" })).toBe(text);
    // The tool that opens the image is still a tool.
    expect(spanColor("execute_tool vision_analyze", { "hermes.request.image_count": 1 })).toBe(spanColor("execute_tool terminal", {}));
  });

  it("separates what the model said, thought and called", () => {
    const parts = [
      { type: "reasoning", content: "hmm" },
      { type: "text", content: "Found it." },
      { type: "tool_call", name: "patch", arguments: {} },
    ];
    expect(saidBy({ attributes: { "gen_ai.output.messages": JSON.stringify([{ role: "assistant", parts }]) } })).toEqual({
      text: "Found it.",
      thought: "hmm",
      calls: ["patch"],
    });
    expect(saidBy({ attributes: {} })).toEqual({ text: null, thought: null, calls: [] });
  });

  it("shortens paths and commands", () => {
    expect(shortPath("/a/b/c/d.py")).toBe("c/d.py");
    expect(shortPath("d.py")).toBe("d.py");
    expect(shortenPaths("wc -l /a/b/c/d/e.py and /a/b")).toBe("wc -l …/d/e.py and /a/b");
    expect(shortCommand("cd '/x y' && make\nmake test")).toBe("make …");
  });
});
