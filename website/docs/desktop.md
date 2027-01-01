---
sidebar_position: 2
title: "Hermes Desktop"
description: "The OpenTelemetry page in Hermes Desktop: live turns, a theater for watching a turn as it runs, trace search with a waterfall inspector, sessions, metrics, logs, setup and versions, plus a telemetry pane beside each chat."
---

# Hermes Desktop

Hermes Desktop is the main UI of hermes-otel. The plugin adds an **OpenTelemetry** page to the app. The page reads the [local store](/configuration/local-store) or a configured backend, follows the app's theme, and adds a telemetry pane beside each chat. Hermes has deprecated its web dashboard; the plugin's [web dashboard tab](/dashboard) still works where that dashboard runs.

![The Traces list in Hermes Desktop](/img/desktop/traces-list.png)

## Turn it on

The Desktop part ships inside the plugin (`hermes_otel/desktop/plugin.js`). There is nothing extra to download.

1. [Install and enable the plugin](/getting-started/installation), then restart the gateway so the plugin's API routes are mounted.
2. In Hermes Desktop open **Settings → Plugins**, find **OpenTelemetry** and switch it on. If you installed the plugin while the app was open, press **Rescan** first, or run **Reload desktop plugins** from the command palette.

An **OpenTelemetry** entry appears in the app's navigation. <kbd>Cmd/Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>O</kbd> opens it from anywhere; you can rebind it in the app's keyboard settings.

Nothing else needs configuring. With no backend configured, the page reads the local store.

## The views

The header holds the source picker, a pause button that stops all refreshing, a refresh button and a link to the plugin settings.

**Agent label.** Next to the title the header names the agent whose telemetry the page shows, with its avatar: `This device · Hermes`, or `hermes.lan · director` for an agent on a connected machine. Like every Desktop plugin, the page reads from the agent of the chat in focus, so the label changes when you open a chat of another agent. See [Choosing the agent](#choosing-the-agent) to keep the page on one agent.

**Time range.** One button at the right end of the view tabs (`Last 1h` at first) sets the range. Its menu lists the usual windows by unit, from 5 minutes to 90 days, and takes any other length as an amount and a unit (`90 minutes`, `10 days`, up to a year). The magnifiers either side of the button step to the next narrower or wider window, and the menu says when the window starts. The choice applies to Live, Traces, Sessions, Metrics and Logs. It stays the same as you move between views and across restarts. Metrics also shows the bucket size that goes with the range. A link that needs a wider range, such as the log lines of an older session, widens it for the whole page.

**Source picker.** It lists `Local store` and every configured backend that has a [query adapter](/reference/query-api#which-backends-can-the-views-query) and whose [mode](/configuration/read-write-modes) allows reading. A destination that is not `read_write` carries a mode badge. Here `relay-phoenix` is a `read_only` entry that reads NeMo Relay's Phoenix project.

![The source picker with the local store, a read-write Phoenix and a read-only Phoenix entry](/img/desktop/source-picker.png)

| View | What it shows |
|---|---|
| **Live** | The last hour: cost, tokens, turns, spans, errors, activity over time, spans by kind, and the newest turns. Turns running now are listed at the top with what each is doing. |
| **Theater** | One turn on the whole page, as it runs or replayed. See [The theater](#the-theater). |
| **Traces** | One row per turn with model, span count, tokens and age. Filters: status, kind, tool, model, session, minimum duration, free text; on a backend also its query language, service and roots only. Filters apply as you type. A new turn never shifts the page you are reading. |
| **Sessions** | One row per session with turns, tool calls, tokens, cost, wall time and errors. A session opens to its turns, oldest first. |
| **Metrics** | A dashboard of the plugin's instruments from 15 minutes to 30 days, and an explorer for one instrument grouped by any attribute. |
| **Logs** | Log lines and events, filtered by level, logger, session, trace and text, with a follow mode and context around a line. A line opens to its full record with links to its trace and session. |
| **Setup** | Every setting in force and where it came from (file, environment variable or default), and each backend with what it receives and what the views can read back. Read only. |
| **About** | Plugin, Hermes, OpenTelemetry SDK and semantic-conventions versions from the running process; the mode; every destination with its mode and the signals written and read; the config file in use; links to the docs. |

![The Live view](/img/desktop/live.png)

![The Sessions view](/img/desktop/sessions.png)

![The Metrics view at 15 minutes](/img/desktop/metrics.png)

![The Logs view with one line opened](/img/desktop/logs.png)

![The Setup view](/img/desktop/setup.png)

![The About view](/img/desktop/about.png)

## The theater

The theater shows one turn large enough to read from across a room: what the agent is doing now, what it is working on, and how the turn has gone so far. It is meant for watching a turn together, live or afterwards.

![A turn in the theater: the edit the agent just made, the steps before it and the time line](/img/desktop/theater.png)

- **The sentence** says what is happening in words: `Running python3 test_stats.py`, then `Ran python3 test_stats.py exit 1`. While the model thinks, the last result stays on screen. The agent's own words about the step stand under it.
- **The screen** shows the thing itself: a command with its output, an edit as a diff, a file with line numbers, search results, a plan with its ticks, a question to a person, or the answer.
- **The steps** list everything done so far. Press one to go back to it.
- **The figures** count time, model calls, tool calls, errors, tokens, context and cost, and show where the time went.
- **The time line** has a lane for the model, the tools, the person who was asked, and each subagent. Press it to go to that moment.

Open it from the **Theater** tab, with **Watch** on a running turn in Live, from the play button of an open trace, or from the Telemetry pane beside a chat.

**Which turn.** Opened from the tab, the theater follows the agent: it stays with a turn while it runs, leaves the ending up for a few seconds, and goes to the next one. When several turns run at once they are listed at the top; press one to watch it. A turn you chose yourself pins the theater to its chat (**This chat only**); press that label to follow all turns again.

**Replay.** Every recorded turn in the local store can be played again at 1, 2, 4 or 8 times speed. What you see at a moment of a replay is what was known at that moment.

| Key | Does |
|---|---|
| <kbd>Space</kbd> | Play or pause |
| <kbd>←</kbd> <kbd>→</kbd> | The step before or after |
| <kbd>L</kbd> | Back to now |
| <kbd>F</kbd> | Full screen |
| <kbd>Esc</kbd> | Close the theater |

Good to know:

- It reads the [local store](/configuration/local-store) only, because a backend receives a span when it ends and cannot say what is running.
- It runs about a second behind, so that short steps are seen to start and end.
- A running command shows its output when it returns, not line by line.
- It shows what [content capture](/configuration/conversation-capture) recorded. Long tool results are cut at `tool_output_preview_max_chars` (or `preview_max_chars`); raise it to see more of them. A count is left out when the value it would come from was cut. With content capture off, the steps are named and nothing more.
- If the process that runs a turn goes away, the theater says **Stopped reporting** within about 20 seconds.
- Everyone who can see the screen sees the prompts, files and commands. Redaction applies as everywhere else.

## The trace inspector

Opening a turn shows it beside the list in three parts:

- **Header**: model, tokens and outcome. **Turn details** adds the token split (input, output, reasoning, cache), cost, tools used, and links to the session and the trace's log lines. A delegating turn adds a table per agent (see [Cost and tokens per agent](#cost-and-tokens-per-agent)).
- **Waterfall**: the span tree on a timeline, coloured by span kind, with errors marked. You can filter by name, show only errors, fold subtrees and move with the arrow keys.
- **Model call phases**: a model call that reports reasoning tokens has its bar in three parts. The thin line is the wait for the first streamed chunk, which is measured. The hatched part is thinking and the solid part is the answer; those two are an estimate, the rest of the call divided by reasoning tokens against the other output tokens. Hover the bar for the figures. A call that reports no reasoning tokens keeps a plain bar. The legend above the spans adds the time in each state, summed over the calls that are divided.
- **Context**: a light line over the spans shows the context growing through the turn. It runs down the rows, which are in time order, and across in tokens: further right is a larger context, read off the token axis under the rows. On a model call's row the line steps to the call's input tokens and slopes to its input plus output (thinking and answer); between calls it drops straight down. Only the agent's own calls are on its line: a helper call (a chat title, an image description, the summary a compaction writes) is sent a prompt of its own, and a delegated task has a context of its own, drawn as a separate dashed line. When the context is compacted the line steps back to the left, dashed, on the row of the summary that was written, to the size the next call is sent, and is named there, for example `compacted 64.0k → 45.8k` (hover it for the details). A context that shrinks with no compaction in the trace is named `context shrank` instead. A call's reasoning tokens are not sent back, so the next input can be a little under the last input plus output. A helper call made between two attempts of a retried model call (the summary written after a context-overflow error is the usual one) is listed inside that call, between the attempts, so the rows read in the order things happened.
- **Selected span**: a summary for the span's kind (the messages of a model call, the arguments and result of a tool call, the outcome of an approval), every attribute grouped by namespace, the log lines recorded during the span, and the raw record.

A rich value has three readings, chosen with a switch and remembered: **Structured** (fields that fold; Markdown, diffs, file content, links and JSON inside strings are drawn as such), **JSON**, and **Raw**. A long value may be recorded as a preview (see [content capture](/configuration/conversation-capture)); the inspector ends the cut field with `…` and says that the value was cut.

![A terminal tool call selected in the inspector](/img/desktop/trace-tool.png)

![A chat span selected in the inspector](/img/desktop/trace-chat.png)

- A turn that Hermes ran on its own, such as the background memory and skill review, is labelled **background**.
- A sub-agent started in the background can run after its turn has ended. The waterfall marks the end of the turn with a dashed line.
- The full-screen button gives the trace the whole window. Escape brings the layout back. Panel sizes are remembered.

The trace below is one turn that delegated two tasks: 35 spans, two of them failed tool calls. Each sub-agent is its own `invoke_agent hermes.session` with its own `hermes.turn`. See [the span tree](/architecture/span-hierarchy).

![A 35-span trace open full screen, with a sub-agent session selected](/img/desktop/trace-fullscreen.png)

The page follows the app's light theme too.

![A tool call in the light theme](/img/desktop/trace-tool-light.png)

## Beside the chat

- **Telemetry pane.** While a chat is open, the pane shows that chat's session: turns, tokens, cost, tool calls, errors, time, and its turns. If you close it, the command **OpenTelemetry: Show the Telemetry pane beside the chat** brings it back.
  - **Live trace.** The pane's **Live trace** tab draws the chat's running turn as a waterfall while it runs. A span appears when it finishes ([the theater](#the-theater), which the button above the tab opens, also shows running ones), the time axis stretches with the clock, and a striped bar marks the step still running, which has no span until it ends. The spans are asked for once a second. When the turn ends it stays on screen until the next one runs. A new turn shows once its first span has finished. Select a span to open the turn on the page.
- **Status-bar item.** Counts the turns of the last hour and the failed ones, and shows a running turn. Clicking it opens the page.
- **Buttons in chat.** The agent can end an answer with a button that opens the page on what it found: a view, a time range, trace or log filters, one session, or one trace (full screen if asked). The plugin's bundled skill tells the agent how; you can ask for one ("give me a button to the failed turns this week"). The agent writes `::otel{view="traces" status="error" range="7d"}` as its own paragraph and Desktop draws the button in its place. Other surfaces show that text as written.
- **Command palette.** Opens the page or a view, shows the current chat's session, pauses or resumes updates, refreshes, and opens the settings.

![The Telemetry pane beside a chat](/img/desktop/chat-pane.png)

## Cost and tokens per agent

A turn's root span counts only the parent agent's own calls. Each sub-agent's session span counts its whole subtree (`hermes.subagent.usage.*`, `hermes.subagent.api_call_count`, `hermes.subagent.cost.*`). So the page reports a delegating turn as the root's figures plus its **top-level** delegations. A nested delegation is already inside its parent's row.

| Where | What you see |
|---|---|
| Trace detail (every source) | Tokens and cost read *(main)*. A **by agent** table lists `main`, one row per top-level delegation (role, model, tokens, calls, cost; a failed child in red), and the **whole run**. The run's cost is shown only when every row has one. |
| Live, Traces and Sessions (local store) | Rows add `+tokens · +cost · N sub-agents`, and the Live tiles include sub-agents. Backend search returns root spans only, so backend rows show the turn's own figures; open the turn for the table. |
| No split | A turn still running, or a run whose root has no totals of its own (a kanban run rooted at `kanban.claim`). Those totals already sum every `chat` span. |

## Settings

**Settings → Plugins → OpenTelemetry** holds the page's own preferences. The app stores them per machine. They do not change what the plugin records or exports; that is set in `hermes_otel.yaml` ([Configuration](/configuration/overview)).

| Setting | Default | Meaning |
|---|---|---|
| Refresh every | 3 s | How often the views read new data. Metrics refresh every 30 seconds. |
| Open on | the last view | The view the page opens on. |
| Context chart | Thousands | The unit of the context line's axis under a trace's spans: thousands of tokens, exact tokens, or off. |
| Span rows | Regular | The height of a waterfall's rows. Dense rows are shorter, so more of a long trace fits without scrolling. A trace with more than 12 spans also offers Regular and Dense above its rows. |
| MCP connection traffic | hidden | Whether the requests Hermes sends its MCP servers between turns (pings, the handshake on every reconnect, tool listings) are listed as turns. |
| Hide failed MCP traffic too | on | While the traffic is hidden, hide the requests that failed as well, so no MCP connection traffic is listed at all. A server that does not speak the newer MCP protocol fails one handshake step on every reconnect. Off: a failed one stays in the lists. To keep the traffic out of the store and the backends too, set [`suppress_mcp_traffic_spans`](/configuration/yaml). |
| Buttons in chat | on | Draw the buttons the agent puts in its answers. Off: the text the agent wrote stays. |
| Telemetry pane | on | Show the pane beside a chat. |
| Status-bar item | on | Show the status-bar item. |
| Agent menu | off | Turn the header's agent label into a menu. See below. |
| Pinned agent label | Pin icon | What the header shows beside a pinned agent's name: nothing, a pin, or the word `pinned`. Shown when the agent menu is on. |

The last five are under **Where the plugin shows up**: a drawing of the Desktop window with a chat open and with the page open, each part of the plugin in its place. A part that is on is filled; pointing at a part or at its row lights both, and a click on either turns it on or off.

### Choosing the agent

With **Agent menu** on, the agent label opens a menu laid out like the chat list: each machine with its agents, then the agents you have hidden from the chat list in a folded **Hidden agents** section. Each row shows that agent's turns and failures over the page's time range, read from its own local store; a dash means hermes-otel did not answer there. Pick one and the page stays on that agent while you chat with any other: it is pinned, and the label shows a pin. **Follow the chat in focus** in the menu, or the **×** beside the label, unpins it.

- The pin applies while the page is open. The Telemetry pane beside a chat always shows that chat's agent. The status-bar item counts the turns of the agent the page shows while the page is open.
- Opening a trace, a session or its log lines from a chat, or pressing a button in a chat, unpins the page, because they belong to that chat's agent.
- The agent you pick needs hermes-otel enabled as well. If it is not, the header says that hermes-otel does not answer on that agent.
- The setting is off by default because it depends on parts of Hermes Desktop that are not in the plugin SDK: a request to an agent other than the one in focus, and the list of hidden agents. A Desktop update can change either. With the setting off the page uses the SDK only.

## Limits

- The page talks to the Hermes backend that the app is connected to. If the plugin is not enabled there, or the gateway was not restarted after the install, the views say that the plugin's API is not available.
- The Telemetry pane matches a chat by session id. After a context compression that starts a new session id, earlier turns stay under the earlier id.
- A Desktop release older than the plugin SDK does not load the page. The web dashboard tab is not affected.
- Both UIs call the same [Query API](/reference/query-api), so their numbers match. Only the web dashboard keeps its state in the URL.
