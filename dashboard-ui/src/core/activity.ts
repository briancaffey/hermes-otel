// What a span did, in words a person reads: "Ran pytest -q, exit 1" rather
// than `execute_tool terminal {"command": ...}`. One function turns a tool's
// name, arguments and result into a sentence and, where it has one, into the
// thing worth looking at: the terminal, the diff, the file, the checklist.
// The theater, the live lists and the waterfall all read spans through it.
//
// Everything here comes from what was recorded. A tool this file does not know
// is named as it is; nothing is guessed about what it did.
import { IMAGE_COLOR, KIND_COLOR, clip, kindOf, type LiveSpan } from "./lib";
import { isCutJson, parseJsonish, parseLoose, textView, type DiffLine } from "./values";

export type CheckState = "pending" | "in_progress" | "completed" | "cancelled";
export type AgentItem = { goal: string; status: string | null; summary: string | null };
/** Something to look at, in the shape it is drawn. */
export type Screen =
  | { t: "terminal"; command: string; output: string | null; exit: number | null }
  | { t: "code"; path: string | null; lines: { n: string; text: string }[] }
  | { t: "diff"; path: string | null; lines: DiffLine[]; added: number; removed: number }
  | { t: "list"; items: { title: string; detail: string | null; url: string | null }[] }
  | { t: "checks"; items: { text: string; state: CheckState }[] }
  | { t: "agents"; items: AgentItem[] }
  | { t: "ask"; question: string; command: string | null; choices: string[] }
  | { t: "prose"; text: string };

export type Activity = {
  /** While it runs: "Running". */
  doing: string;
  /** Once it ended: "Ran". */
  did: string;
  /** What it is done to: a command, a path, a query. Null when the verb says it all. */
  object: string | null;
  /** The object is code (a command, a path), not prose. */
  mono: boolean;
  /** How it came out, in a few words: "exit 1", "5 results". */
  outcome: string | null;
  bad: boolean;
  screen: Screen | null;
};

const s = (v: any): string | null => (typeof v === "string" && v.trim() ? v : null);
const list = (v: any): any[] => (Array.isArray(v) ? v : []);
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const firstLine = (t: string) => t.trim().split("\n")[0].trim();

// Escape codes for colour and cursor movement, which a terminal acts on and a page prints.
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]|\u001b\][^\u0007]*\u0007/g;
export const stripAnsi = (t: string) => t.replace(ANSI, "");

/** The last two parts of a path: enough to know the file, short enough to read. */
export function shortPath(path: string): string {
  const parts = path
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .filter(Boolean);
  return parts.length <= 2 ? path : parts.slice(-2).join("/");
}

/** The host of an address, without `www.`; the text itself when it is not one. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Long absolute paths inside a line of text, cut to their last two parts: `…/demo/stats.py`. */
export function shortenPaths(text: string): string {
  return text.replace(/(^|[\s"'=(:])((?:~|[A-Za-z]:)?(?:[\\/][\w.@+-]+){4,})/g, (_m, before, path) => `${before}…/${shortPath(path)}`);
}

/** A command without the `cd somewhere &&` that only says where it runs. */
export function shortCommand(command: string): string {
  const bare = command.trim().replace(/^cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*/, "");
  return shortenPaths(firstLine(bare || command)) + (bare.trim().includes("\n") ? " …" : "");
}

function diffScreen(text: string, path: string | null): Screen | null {
  const view = textView(text);
  let lines: DiffLine[];
  if (view.t === "diff") lines = view.lines.filter((l) => l.sign !== "h");
  else {
    lines = text.split("\n").map((l) => ({ sign: l.startsWith("@@") ? "@" : l.startsWith("+") ? "+" : l.startsWith("-") ? "-" : " ", text: l }) as DiffLine);
    lines = lines.filter((l) => !/^\*\*\* |^(---|\+\+\+) /.test(l.text));
  }
  while (lines.length && !lines[lines.length - 1].text.trim()) lines.pop();
  const added = lines.filter((l) => l.sign === "+").length;
  const removed = lines.filter((l) => l.sign === "-").length;
  return added || removed ? { t: "diff", path, lines, added, removed } : null;
}

/** The replaced text over the new text, for an edit whose result has no diff yet. */
function editScreen(path: string | null, before: string | null, after: string | null): Screen | null {
  // Lines both texts share at either end are context, as a diff would show them.
  if (before != null && after != null) {
    const a = before.split("\n");
    const b = after.split("\n");
    let head = 0;
    while (head < Math.min(a.length, b.length) && a[head] === b[head]) head++;
    let tail = 0;
    while (tail < Math.min(a.length, b.length) - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
    const as = (sign: DiffLine["sign"], lines: string[]): DiffLine[] => lines.map((l) => ({ sign, text: sign + l }));
    const minus = as("-", a.slice(head, a.length - tail));
    const plus = as("+", b.slice(head, b.length - tail));
    if (!minus.length && !plus.length) return null;
    return {
      t: "diff",
      path,
      lines: [...as(" ", a.slice(0, head)), ...minus, ...plus, ...as(" ", a.slice(a.length - tail))],
      added: plus.length,
      removed: minus.length,
    };
  }
  const side = (sign: "+" | "-", text: string | null): DiffLine[] => (text == null ? [] : text.split("\n").map((l) => ({ sign, text: sign + l })));
  const lines = [...side("-", before), ...side("+", after)];
  if (!lines.length) return null;
  return { t: "diff", path, lines, added: side("+", after).length, removed: side("-", before).length };
}

function codeScreen(text: string, path: string | null): Screen {
  const view = textView(text);
  if (view.t === "numbered") return { t: "code", path, lines: view.lines };
  return {
    t: "code",
    path,
    lines: text
      .replace(/\n$/, "")
      .split("\n")
      .map((l, i) => ({ n: String(i + 1), text: l })),
  };
}

function checks(v: any): { text: string; state: CheckState }[] {
  return list(v)
    .map((i) => ({ text: s(i?.content) ?? s(i?.text) ?? s(i?.title) ?? "", state: (i?.status ?? "pending") as CheckState }))
    .filter((i) => i.text);
}

type Args = Record<string, any>;
/** `counted`: the outcome was counted here from the recorded value, so it holds only when that value is whole. */
type Parts = Partial<Activity> & Pick<Activity, "doing" | "did"> & { counted?: boolean };
/** `r` is the parsed result (null while the tool runs), `text` its plain text when it has no fields. */
type Reader = (a: Args, r: any, text: string | null) => Parts;

const pathOf = (a: Args) => s(a.path) ?? s(a.file_path) ?? s(a.filename);
const isMap = (v: any): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

const READERS: Record<string, Reader> = {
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
      screen: { t: "terminal", command: command.trim(), output: output == null ? (r ? "" : null) : stripAnsi(output).replace(/\s+$/, ""), exit },
    };
  },
  execute_code(a, r, text) {
    const code = s(a.code) ?? "";
    const output = s(r?.output) ?? s(r?.stdout) ?? text;
    return {
      doing: "Running",
      did: "Ran",
      object: "Python code",
      screen:
        output != null
          ? { t: "terminal", command: code.trim(), output: stripAnsi(output).replace(/\s+$/, ""), exit: null }
          : code
            ? codeScreen(code, null)
            : null,
    };
  },
  process_manage(a, r) {
    const action = s(a.action) ?? "check";
    const output = s(r?.output) ?? s(r?.output_preview);
    const words: Record<string, [string, string]> = {
      wait: ["Waiting for", "Waited for"],
      poll: ["Checking", "Checked"],
      log: ["Reading the log of", "Read the log of"],
      kill: ["Stopping", "Stopped"],
      write: ["Typing into", "Typed into"],
      submit: ["Typing into", "Typed into"],
      list: ["Listing", "Listed"],
    };
    const [doing, did] = words[action] ?? ["Checking", "Checked"];
    return {
      doing,
      did,
      object: action === "list" ? "background processes" : "a background process",
      outcome: s(r?.status),
      screen: output
        ? {
            t: "terminal",
            command: s(r?.command) ?? "",
            output: stripAnsi(output).replace(/\s+$/, ""),
            exit: typeof r?.exit_code === "number" ? r.exit_code : null,
          }
        : null,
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
      screen: content ? codeScreen(content, path) : null,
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
      screen: content ? codeScreen(content, path) : null,
    };
  },
  patch(a, r) {
    const path = pathOf(a) ?? s(list(r?.files_modified)[0]);
    const diff = s(r?.diff) ?? s(a.patch);
    const screen = (diff && diffScreen(diff, path)) || editScreen(path, s(a.old_string), s(a.new_string));
    return {
      doing: "Editing",
      did: "Edited",
      object: path && shortPath(path),
      mono: true,
      outcome: r && screen?.t === "diff" ? `+${screen.added} −${screen.removed}` : null,
      counted: true,
      screen,
    };
  },
  search_files(a, r) {
    const pattern = s(a.pattern) ?? s(a.query);
    const names = a.target === "files";
    const matches = list(r?.matches);
    const files = list(r?.files);
    const items = matches.length
      ? matches.map((m) => ({
          title: clip(s(m?.content) ?? s(m?.text) ?? s(m?.line) ?? "", 240) ?? "",
          detail: m?.path ? `${shortPath(String(m.path))}${(m.line_number ?? m.line) ? `:${m.line_number ?? m.line}` : ""}` : null,
          url: null,
        }))
      : files.map((f) => ({ title: shortPath(String(f?.path ?? f)), detail: null, url: null }));
    const total = typeof r?.total_count === "number" ? r.total_count : r ? items.length : null;
    return {
      doing: names ? "Looking for files like" : "Searching for",
      did: names ? "Looked for files like" : "Searched for",
      object: pattern,
      mono: true,
      outcome: total == null ? null : total === 0 ? "nothing found" : count(total, names ? "file" : "match", names ? "files" : "matches"),
      counted: typeof r?.total_count !== "number",
      screen: items.length ? { t: "list", items } : null,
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
      screen: hits.length
        ? {
            t: "list",
            items: hits.map((h) => ({
              title: clip(s(h?.title) ?? s(h?.url) ?? "", 160) ?? "",
              detail: clip(s(h?.description) ?? s(h?.snippet), 280),
              url: s(h?.url),
            })),
          }
        : null,
    };
  },
  web_extract(a, r) {
    const urls = list(a.urls).map(String);
    const pages = list(r?.results);
    const only = pages.length === 1 ? s(pages[0]?.content) : null;
    return {
      doing: "Reading",
      did: "Read",
      object: urls.length === 1 ? hostOf(urls[0]) : urls.length ? count(urls.length, "web page") : "a web page",
      outcome: r && pages.length > 1 ? count(pages.length, "page") : null,
      counted: true,
      screen: only
        ? { t: "prose", text: only }
        : pages.length || urls.length
          ? {
              t: "list",
              items: pages.length
                ? pages.map((p) => ({
                    title: clip(s(p?.title) ?? s(p?.url) ?? "", 160) ?? "",
                    detail: clip(s(p?.content) ?? s(p?.error), 240),
                    url: s(p?.url),
                  }))
                : urls.map((u) => ({ title: hostOf(u), detail: null, url: u })),
            }
          : null,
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
      screen: items.length ? { t: "checks", items } : null,
    };
  },
  delegate_task(a, r) {
    const tasks = list(a.tasks).length ? list(a.tasks) : s(a.goal) ? [a] : [];
    const results = list(r?.results);
    const items: AgentItem[] = tasks.map((t, i) => {
      const done = results.find((x) => x?.task_index === i) ?? (tasks.length === 1 ? results[0] : undefined);
      return { goal: s(t?.goal) ?? s(t) ?? "", status: s(done?.status), summary: s(done?.summary) ?? s(done?.error) };
    });
    const one = items.length === 1;
    const object = items.length ? count(items.length, "subagent") : "a subagent";
    // Hermes can turn the whole call down (too many at once): then nobody is at work.
    if (s(r?.error) && !results.length)
      return { doing: "Working with", did: "Could not start", object, bad: true, screen: { t: "prose", text: s(r.error) as string } };
    return {
      doing: "Working with",
      did: "Delegated to",
      object,
      outcome:
        results.length < items.length || !results.length
          ? null
          : results.every((x) => x?.status === "completed")
            ? one
              ? "finished"
              : "all finished"
            : "not all finished",
      bad: !!r && results.some((x) => x?.status && x.status !== "completed"),
      screen: items.length ? { t: "agents", items } : null,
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
      screen: skills.length
        ? { t: "list", items: skills.map((k) => ({ title: String(k?.name ?? ""), detail: clip(s(k?.description), 200), url: null })) }
        : null,
    };
  },
  skill_view(a, r) {
    const text = s(r?.content);
    return {
      doing: "Opening the skill",
      did: "Opened the skill",
      object: s(a.name),
      mono: true,
      screen: text ? { t: "prose", text: text.replace(/^---\n[\s\S]*?\n---\n/, "") } : null,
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
    const items = ops.map((o) => s(o?.content) ?? s(o?.old_text)).filter((t): t is string => !!t);
    return {
      doing: removing ? "Forgetting" : "Remembering",
      did: removing ? "Forgot" : "Remembered",
      object: items.length === 1 ? clip(items[0], 120) : items.length ? count(items.length, "thing") : null,
      screen: items.length ? { t: "list", items: items.map((t) => ({ title: t, detail: null, url: null })) } : null,
    };
  },
  session_search(a, r) {
    const hits = list(r?.results ?? r?.sessions);
    return {
      doing: "Looking back for",
      did: "Looked back for",
      object: s(a.query) ?? "earlier chats",
      outcome: r ? count(hits.length, "chat") : null,
      counted: true,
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
        choices: list(q.choices)
          .map((c) => s(c) ?? s(c?.label) ?? "")
          .filter(Boolean),
      },
    };
  },
  vision_analyze(a, r, text) {
    const answer = s(r?.analysis) ?? text;
    return {
      doing: "Looking at",
      did: "Looked at",
      object: "an image",
      screen: answer ? { t: "prose", text: answer } : s(a.question) ? { t: "prose", text: a.question } : null,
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
  browser_scroll: () => ({ doing: "Scrolling", did: "Scrolled", object: "the page" }),
};
// Names other Hermes versions use for the same tools.
const ALIASES: Record<string, string> = { todo: "todo_list", process: "process_manage", cronjob: "cronjob_manage", shell: "terminal", bash: "terminal" };

const NAMING = ["command", "path", "file_path", "url", "query", "pattern", "name", "title", "goal", "prompt", "text"];

/** An MCP tool's server and name: `mcp_github_create_issue` → "create issue" on "github". */
function mcpWords(name: string): string | null {
  const m = /^mcp_+([^_]+)_+(.+)$/.exec(name);
  return m ? `${m[2].replace(/_+/g, " ")} (${m[1]})` : null;
}

function unknownTool(name: string, a: Args, r: any, text: string | null): Parts {
  const key = NAMING.find((k) => s(a[k]));
  const words = mcpWords(name) ?? name.replace(/_/g, " ");
  const body = s(r?.output) ?? s(r?.result) ?? s(r?.content) ?? text;
  return {
    doing: "Using",
    did: "Used",
    object: key ? `${words}: ${clip(a[key], 100)}` : words,
    screen: body ? { t: "prose", text: stripAnsi(body) } : null,
  };
}

/** The plugin's own note inside a text it shortened for the theater (dashboard/theater.py). */
const SHORTENED = /… [\d,]+ characters left out …/;
/** The recorded value is not all of it: clipped at the preview limit, or shortened on its way here. */
const isPart = (v: any) => isCutJson(v) || (typeof v === "string" && SHORTENED.test(v));

/** A tool call in words. `result` is null while it runs; `error` is the recorded failure text. */
export function describeTool(name: string, args: any, result: any, error: string | null = null, failed = false): Activity {
  const a = parseLoose(args);
  const parsed = result == null ? null : parseLoose(result);
  const r: any = parsed && typeof parsed === "object" ? parsed : null;
  const text = typeof parsed === "string" ? unquote(parsed) : null;
  const argsMap = isMap(a) ? a : {};
  const read = READERS[ALIASES[name] ?? name];
  const { counted, ...parts }: Parts = read ? read(argsMap, r, text) : unknownTool(name, argsMap, r, text);
  // A count of what was recorded is not a count of what there was.
  if (counted && (isPart(args) || isPart(result))) parts.outcome = null;
  const message = error ?? s(r?.error);
  const bad = failed || !!parts.bad || !!s(r?.error) || r?.success === false;
  const outcome =
    bad && message && !/^exit \d/.test(parts.outcome ?? "") ? clip(shortenPaths(firstLine(message)), 140) : (parts.outcome ?? (bad ? "failed" : null));
  // Hermes' own guard stopped it before it ran.
  const stopped = refused(r, message);
  if (stopped) return { object: null, mono: false, screen: null, ...parts, did: `Was not allowed: ${parts.doing.toLowerCase()}`, outcome: null, bad: true };
  // "Edited" is not true of an edit that failed. A command that ran and failed did run.
  const did = bad && message && !/^exit \d/.test(outcome ?? "") && !parts.bad ? `Failed ${parts.doing.toLowerCase()}` : parts.did;
  return { object: null, mono: false, screen: null, ...parts, did, outcome, bad };
}

const refused = (r: any, message: string | null) => r?.status === "blocked" || r?.status === "denied" || /^\s*(BLOCKED|DENIED)\b/i.test(message ?? "");

/** A JSON string literal (a plain-text result is recorded as one), read back as its text. */
function unquote(t: string): string {
  const v = t.startsWith('"') ? safeParse(t) : t;
  return typeof v === "string" ? v : t;
}
function safeParse(t: string): any {
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

const OUTCOMES_BAD = new Set(["error", "timeout", "blocked", "denied", "failed"]);

/** The tool name of a tool span. */
export const toolOf = (span: Pick<LiveSpan, "name" | "attributes">): string =>
  String(span.attributes["gen_ai.tool.name"] || span.attributes["tool.name"] || span.name.replace(/^(execute_tool |tool\.)/, ""));

/** A tool span in words. */
export function toolActivity(span: Pick<LiveSpan, "name" | "attributes" | "status">): Activity {
  const a = span.attributes;
  const args = a["gen_ai.tool.call.arguments"] ?? a["input.value"];
  const result = a["gen_ai.tool.call.result"] ?? a["output.value"] ?? null;
  const outcome = String(a["hermes.tool.outcome"] ?? "");
  const act = describeTool(toolOf(span), args, result, s(a["error.message"]), span.status === "ERROR" || OUTCOMES_BAD.has(outcome));
  // The exit code sits at the end of a long result, past where a preview is cut; the span has it too.
  const code = a["hermes.terminal.returncode"];
  if (act.screen?.t === "terminal" && act.screen.exit == null && typeof code === "number") {
    act.screen = { ...act.screen, exit: code };
    act.outcome ??= `exit ${code}`;
    act.bad ||= code !== 0;
  }
  // Content capture is off: the plugin still names the command or the path the tool was given.
  // There is nothing to put on a screen then.
  if (args == null) {
    if (result == null) act.screen = null;
    const named = s(a["hermes.tool.command"]) ?? s(a["hermes.tool.target"]);
    if (named && (!act.object || !act.mono)) return { ...act, object: a["hermes.tool.command"] ? shortCommand(named) : shortPath(named), mono: true };
  }
  return act;
}

/** What the person decided, or that they still have to. */
export function approvalActivity(span: Pick<LiveSpan, "attributes">): Activity {
  const a = span.attributes;
  const command = s(a["hermes.approval.command"]) ?? s(a["input.value"]);
  const why = s(a["hermes.approval.description"]);
  const choice = s(a["hermes.approval.choice"]);
  const granted = a["hermes.approval.granted"];
  const timedOut = a["hermes.approval.timed_out"] === true;
  const refused = granted === false || timedOut;
  return {
    doing: "Waiting for approval of",
    did: timedOut ? "No answer about" : refused ? "Refused" : "Approved",
    object: command && shortCommand(command),
    mono: true,
    outcome: timedOut ? "timed out" : choice,
    bad: refused,
    screen: { t: "ask", question: why ? `Flagged: ${why}` : "May the agent do this?", command, choices: [] },
  };
}

/** A question the agent is stopped on (admin password, secret, clarification): only that it asks, as recorded. */
export function humanInputActivity(span: Pick<LiveSpan, "name" | "attributes">): Activity {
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
    screen: question ? { t: "ask", question, command: null, choices: [] } : null,
  };
}

/**
 * What a model call does with images, or null when it carries none. The helper
 * that describes an image for a model that cannot read one is told from a chat
 * call that was sent the image itself.
 */
export function imageCall(attributes: Record<string, any>): { object: string; helper: boolean; before: boolean } | null {
  const n = Number(attributes["hermes.request.image_count"]);
  const helper = attributes["hermes.auxiliary.task"] === "vision";
  if (!helper && !(n > 0)) return null;
  const count = n > 1 ? `${n} images` : "an image";
  const before = attributes["hermes.span.before_turn"] === true || attributes["hermes.span.before_turn"] === "true";
  return { object: before ? `${count} sent with the message` : count, helper, before };
}

/**
 * The colour of a span's bar. A model call that carries an image has one of its
 * own; its kind is still that of every model call, so its dot keeps that colour.
 */
export function spanColor(name: string, attributes: Record<string, any>): string {
  const kind = kindOf(name, attributes);
  return (kind === "api" || kind === "llm") && imageCall(attributes) ? IMAGE_COLOR : KIND_COLOR[kind];
}

/** One line for a list or a waterfall row: the object of a step, or null when the name already says it. */
export function spanLabel(span: Pick<LiveSpan, "name" | "attributes" | "status">): string | null {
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

// ── what the model wrote ────────────────────────────────────────────────

export type Said = { text: string | null; thought: string | null; calls: string[] };

/** The words, the reasoning and the tool calls of one model answer. */
export function saidBy(span: Pick<LiveSpan, "attributes">): Said {
  const v = parseLoose(span.attributes["gen_ai.output.messages"]);
  const messages = Array.isArray(v) ? v : [];
  const text: string[] = [];
  const thought: string[] = [];
  const calls: string[] = [];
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
