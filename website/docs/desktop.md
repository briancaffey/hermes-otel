---
sidebar_position: 5
title: "Hermes Desktop"
description: "The OpenTelemetry page in the Hermes Desktop app, the documented UI of hermes-otel: live turns, trace search with a waterfall inspector, sessions, metrics, logs and the resolved configuration, plus a telemetry pane beside each chat and a status-bar item."
---

# Hermes Desktop

The plugin ships a page for the **Hermes Desktop app**, and it is the plugin's documented UI. It reads the plugin's local store or a configured backend through the plugin API, follows the app's theme, lives in the app's navigation, and adds a telemetry pane beside each chat. Hermes has deprecated its web dashboard; the plugin's [dashboard tab](/dashboard) still works where that dashboard runs.

![The Traces list in Hermes Desktop](/img/desktop/traces-list.png)

## Turn it on

The Desktop UI is installed with the plugin (`hermes_otel/desktop/plugin.js`); there is nothing extra to download. Hermes Desktop loads a plugin's Desktop part only after you switch it on:

1. Install and enable the plugin as usual ([Installation](/getting-started/installation)), and restart the gateway so the plugin's API routes are mounted.
2. In Hermes Desktop open **Settings → Plugins**, find **OpenTelemetry** and switch it on. If the plugin was installed while the app was open, press **Rescan** first (or run **Reload desktop plugins** from the command palette).

An **OpenTelemetry** entry appears in the app's navigation. The shortcut <kbd>Cmd/Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>O</kbd> opens it from anywhere, and you can rebind it in the app's keyboard settings.

Nothing else needs configuring. With no backend configured the page reads the plugin's [local store](/configuration/local-store), the local SQLite file the gateway writes as turns happen.

## The page

The page has seven views. The header carries the source picker (the local store, or any configured backend whose type has a [query adapter](/reference/query-api#which-backends-can-the-views-query) and whose [mode](/configuration/read-write-modes) lets the views read it; one that is not `read_write` has a mode badge), a pause button that stops every view from refreshing, a refresh button, and a link to the plugin's settings.

| View | What it shows |
|---|---|
| **Live** | Totals for the last hour (cost, tokens, turns, spans, errors), activity over time, spans by kind, and the newest turns. A turn in flight is listed while it runs. |
| **Traces** | Turn search with filters for status, kind, tool, model, session, minimum duration and free text; on a backend, also its raw query language, service and roots only. Filters apply as you type and show as removable chips. Pages are keyset-paged, so a new turn never shifts the page you are reading. |
| **Sessions** | One row per session with turns, tool calls, tokens, cost, wall time and errors. Opening a session lists its turns, oldest first, with links to its traces and logs. |
| **Metrics** | A dashboard of the plugin's instruments (tokens, cost, model calls, tool durations, approvals and more) over a range from 15 minutes to 30 days, and an explorer for any single instrument with grouping by attribute. |
| **Logs** | Log lines and events with filters for level, logger, session, trace and text, a follow mode, and a context window around any line. A line opens to its full record, with links to its trace and session. |
| **Setup** | Every setting in force and where it came from (file, environment variable or default), each backend with the signals it receives and what the views can read back from it, the config file, and the plugin's environment variables. Read-only. |
| **About** | The plugin, Hermes, OpenTelemetry SDK and semantic-conventions versions read from the running process, the active mode, every destination (the local store and each backend) with its mode and the signals written to it and read from it, the config file in use, and links to the docs, the repository, the NeMo Relay guide, the 2.0 migration guide and the changelog. |

**Source picker.** The picker lists `Local store` and every configured backend the view can read. Here `phoenix` is `read_write` and `relay-phoenix` is a `read_only` entry that reads the NeMo Relay project, so it carries a badge.

![The source picker with the local store, a read-write Phoenix and a read-only Phoenix entry](/img/desktop/source-picker.png)

**Live.** The last hour at a glance: cost, tokens, turns, spans and errors, activity over time, spans by kind, and the newest turns, including a turn still running.

![The Live view in Hermes Desktop](/img/desktop/live.png)

**Traces.** One row per turn with its model, span count, tokens and age. A delegating turn adds its sub-agents' count and tokens. The row with a red dot failed. The list is pictured at the top of this page.

**Sessions.** One row per session. A session opens to its turns, oldest first, with links to their traces and logs.

![The Sessions view in Hermes Desktop](/img/desktop/sessions.png)

**Metrics.** The dashboard over the last 15 minutes of a run on several NVIDIA models: tokens by type, calls by model, average tool duration. The cost tiles are empty because Hermes has no price for these models, and no approval was asked in that window.

![The Metrics view at 15 minutes](/img/desktop/metrics.png)

**Logs.** Log lines and events with level counts and a histogram. One line is open to its full record: time, logger, severity, source location, session, trace and span, with buttons to open the trace or the session.

![The Logs view with one line opened](/img/desktop/logs.png)

**Setup.** Every setting in force and where it came from, each backend with what it receives and what the views can read back.

![The Setup view in Hermes Desktop](/img/desktop/setup.png)

**About.** Versions read from the running process, each destination with its mode and the signals written to and read from it, and the config file in use.

![The About view in Hermes Desktop](/img/desktop/about.png)

### The trace inspector

Opening a turn in Live, Traces or Sessions shows it beside the list:

- **Header**: one line with the model, tokens and outcome. **Turn details** opens the rest: model, tokens with the input, output, reasoning and cache split, cost, tools used, outcome, and links to the session and to the trace's log lines. When the turn delegated, a table breaks the totals down per agent.
- **Waterfall**: the span tree against a timeline, coloured by span kind, with errors marked. Filter spans by name, show only errors, fold subtrees, and move with the arrow keys.
- **Selected span**: a summary written for the span's kind (the conversation of a model call, the arguments and result of a tool call, the outcome of an approval), every attribute grouped by namespace, the log lines recorded during the span, and the raw record.

Arguments, results and other rich values have three readings, chosen from a switch on the value and remembered for every value:

- **Structured**: the value broken into fields that fold. Each field is drawn by what it holds: Markdown as Markdown, a diff with its added and removed lines, file content with its line numbers, a web address as a link, and JSON carried inside a string opened into fields of its own.
- **JSON**: the value pretty-printed and coloured.
- **Raw**: the text exactly as the plugin recorded it.

A long tool result is recorded as a preview of its first characters (see [content capture](/configuration/privacy)), so it can stop in the middle of its JSON. The page still reads what was recorded, ends the cut-off field with `…`, and says the value was cut.

A tool call shows its command, its arguments and its result:

![A terminal tool call selected in the inspector](/img/desktop/trace-tool.png)

A model call shows the model, the token split, the finish reason, the call role and the prompt, message by message:

![A chat span selected in the inspector](/img/desktop/trace-chat.png)

A turn Hermes ran on its own, such as the background memory and skill review after a chat, is labelled **background** in the lists and in the inspector. It has no prompt of yours to show.

When a turn starts a sub-agent in the background, the sub-agent's spans run on after the turn's own span has ended. The waterfall marks where the turn ended with a dashed line and says how much longer the background work ran.

The selected span gets most of the room. The waterfall is only as tall as its spans, and the lines between the list, the waterfall and the span drag to resize them (double-click a line to reset it). The arrow in the header puts the list away; the chevron on the span puts the waterfall away, leaving the span's path from the root and previous/next buttons. The layout is remembered.

**Full screen.** The full-screen button in the inspector's header gives the trace the whole window: it covers the app's sidebar and side pane, the page's header, tabs and list step aside, and Escape or the button brings everything back. Whenever the inspector is wide enough (full screen, or with the list put away in a wide window) the waterfall and the selected span sit side by side, each the full height, with the line between them to drag.

The trace below is one turn on `nemotron-3.5-lightning` that delegated two tasks in one batch: 53 spans. The 2.0 tree reads `invoke_agent hermes.session` → `hermes.turn` → the model calls and `execute_tool` spans; each sub-agent is its own `invoke_agent hermes.session` with its own `hermes.turn` underneath. A logical model call with a single attempt is drawn as that attempt, a `chat <model>` row with the call role beside it.

![A 53-span trace open full screen, with a sub-agent session selected](/img/desktop/trace-fullscreen.png)

The page follows the app's light theme too:

![A tool call in the light theme](/img/desktop/trace-tool-light.png)

![The Metrics view in the light theme](/img/desktop/metrics-light.png)

## Beside the chat

**Telemetry pane.** While a chat is open, the **Telemetry** pane shows that chat's session: turns, tokens, cost, tool calls, errors and time, a small per-turn chart, and its turns, newest first. A turn opens in the inspector on the page. The pane docks on the right; if it is closed, the command **OpenTelemetry: Show the Telemetry pane beside the chat** brings it back.

**Status-bar item.** A small item in the status bar counts the turns of the last hour and how many of them failed, and shows a running turn while it runs. Clicking it opens the page. It can be switched off in the plugin's settings.

**Command palette.** Commands open the page or one of its views, show the session of the chat you are in, pause or resume live updates, refresh, and open the plugin's settings.

![The Telemetry pane beside a chat](/img/desktop/chat-pane.png)

## Cost and tokens per agent

A turn's root span carries only the parent agent's own calls; each sub-agent session span carries its child's whole subtree (`hermes.subagent.usage.*`, `hermes.subagent.api_call_count`, `hermes.subagent.cost.*`, see [sub-agents](/architecture/span-hierarchy)). The page therefore reports a delegating turn as the root's figures plus its **top-level** delegations, never the root plus every span. A delegation another delegation made (a nested orchestrator's children) is already inside its parent's row.

- **Trace detail** (every source, from the trace's spans): the header's tokens and cost read *(main)*, and a **by agent** table lists `main` (the parent's model, tokens, API calls and cost), one row per top-level delegation (its role, the child's model, tokens, calls, cost; a failed or stalled child in red), and the **whole run**. The run's cost is an amount only when every row has one, by the same rule as a turn root.
- **Live and Traces cards, Live totals, Sessions** (local store): the row carries the delegations as `subagents`, the card adds `+tokens · +cost · N sub-agents`, the Live view's tokens and cost tiles include them, and a session row shows `+tokens sub-agents`. A backend's search results are root spans only, so backend cards show the turn's own figures; open the turn for the table.
- **No split** for a turn still in flight or a run whose root has no totals of its own (a kanban run rooted at `kanban.claim`): those totals are already the sum of every `chat` span, the children's included.

## Settings

**Settings → Plugins → OpenTelemetry** holds the UI's own preferences. They are stored by the Desktop app, per machine, and change nothing about what the plugin records or exports.

| Setting | Default | Meaning |
|---|---|---|
| Refresh every | 3 s | How often the views ask the local store for new data. Metrics refresh every 30 seconds whatever this is set to. |
| Open on | the last view | Which view the page opens on. |
| MCP keep-alive pings | hidden | Whether the keep-alive pings of MCP servers are listed as turns. |
| Status-bar item | on | Show the item described above. |

The same page has a **Backends** list (what is configured and what the views can read from each) and an **About** page with the plugin version and the config file's path. What the plugin records, and where it sends it, is configured as before in `hermes_otel.yaml`: see [Configuration](/configuration/overview).

## How it differs from the dashboard tab

Both UIs call the same routes under `/api/plugins/hermes_otel/` ([Query API](/reference/query-api)), so a number in one matches the other. The differences come from the host:

- The dashboard tab keeps its state in the URL, so a view can be shared as a link. The Desktop page has no URL; it remembers the view, the source and the UI preferences between restarts.
- Desktop filters apply as you type, with no Search button.
- The Telemetry pane, the status-bar item, the palette commands and the shortcut exist only in Desktop.
- Desktop follows the app's theme, light or dark, and its typography.

## Limits

- The page talks to the Hermes backend the Desktop app is connected to. If that backend runs without the plugin enabled, or was not restarted after installing it, the views report that the plugin's API is not available.
- The Telemetry pane matches a chat to its telemetry by session id. After a context compression that starts a new session id, the chat's earlier turns are listed under the earlier id and not in the pane.
- A Desktop release older than the plugin SDK does not load the Desktop part; the dashboard tab is unaffected.
