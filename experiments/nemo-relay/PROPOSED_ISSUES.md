# Proposed milestone: NeMo Relay parity and compatibility

Draft only. Nothing here has been filed on GitHub. Each item names the evidence from the
2026-12-13 experiment (`results.json`, `research.md`, `screenshots/`).

Goal: hermes-otel's export is at least as standard as Relay's where Relay is ahead, the
Dashboard and Desktop pages read Relay-written data properly, and the docs say how the two
relate.

Suggested order: group A first (small, each stands alone), then B (one adapter change unlocks
most of it), then C.

## A. Where Relay's export is ahead of ours

### A1. Model-call spans should have span kind CLIENT  (`feat`, needs a decision)
All 268 hermes-otel spans were `INTERNAL`. Relay sets `CLIENT` on its 108 model-call spans, which
is what the GenAI conventions ask for on inference spans, and what service maps and
"external calls" views in APM backends key on.
Done when: `api.*` spans are `CLIENT`; the rest stay `INTERNAL`; goldens updated; one backend
checked live. Decision needed: this changes how existing dashboards classify the spans.

### A2. Opt-in GenAI span names  (`feat`, needs a decision)
Ours: `agent`, `llm.<model>`, `api.<model>`, `tool.<name>`. Relay's GenAI endpoint:
`invoke_agent hermes.session`, `chat <model>`, `execute_tool <tool>`, the names the GenAI
conventions define.
Proposal: a `span_naming: hermes | gen_ai` setting (default `hermes`), applied in one place.
Done when: the setting exists, is documented, and both adapters and the UI accept either naming.

### A3. Send `gen_ai.tool.definitions`, `gen_ai.request.max_tokens`, time to first chunk on the span
Relay's model-call span carries all three; ours carries none of them (time to first chunk is a
metric only). Tool definitions are large, so gate them behind `content_capture`.
Done when: the three attributes are on `api.*` spans when Hermes reports the values, and
`span-attributes.md` lists them.

### A4. Auxiliary calls outside a turn become one-span traces  (`fix`)
Three compression calls arrived as separate single-span traces with no parent
(`api.<model>`, 0 µs to 107 µs, status ERROR in the Desktop list). Relay nests the same calls
under the turn with `hermes.call_role=auxiliary:compression`.
Done when: an auxiliary call made while a turn is open is a child of that turn, and one made
with no turn open is labelled so the UI can hide or group it.

### A5. Redact `password=`-style values  (`fix`)
The made-up API key was redacted in every export; `password=hunter2-cmp-fake` was not (24
occurrences in the Phoenix data, 4 in OpenObserve).
Done when: key/value secrets (`password=`, `passwd:`, `secret=`, `token=`) are redacted by the
same pass, with tests, and the privacy page says what is and is not covered.

### A6. A direct `service_name` setting
There is only `service_name_from_profile`. Running two exporters side by side needs a way to
name the service; I had to tell the two apart by stream instead.
Done when: `service_name` in `hermes_otel.yaml` (and `HERMES_OTEL_SERVICE_NAME`) sets
`service.name`, and `OTEL_SERVICE_NAME` still wins if set.

### A7. `chat -q` turns are labelled `trigger=oneshot`
27 interactive `chat -q` turns carried `hermes.turn.trigger=oneshot`, the same as `-z` runs.
Relay calls both `cli`. Decide whether the label should separate them.

### A8. `logs.events: true` is ignored without a clear error
`logs.events` must be a mapping. `true` logs "must be a mapping; ignoring" once per process and
events stay off. Accept a bare boolean as `{enabled: <bool>}`.

## B. Reading Relay-written data in the Dashboard and Desktop pages

Seen with an OpenObserve stream and a Phoenix project that hold only Relay spans.

### B1. Trace list: totals, model and prompt preview from child spans
Every Relay row shows `0 tok`, no model and no prompt, because the list reads roll-up
attributes from the root and Relay does not write them. `otel.py stats` reports
`turns 0 · sessions 0 · tokens 0` for 40 traces.
Done when: with no roll-up on the root, the adapters sum `gen_ai.usage.*` over model-call
spans, take the model from them and the prompt from the first one.

### B2. Recognise Relay's span names and kinds
Every Relay span shows kind `other` (grey) and the inspector has no input/output panes.
Map `invoke_agent *` / `hermes.session` → agent, `hermes.turn` → turn, `chat *` /
`openai.chat_completions` → model call, `execute_tool *` → tool; read `gen_ai.input.messages` /
`gen_ai.output.messages` and OpenInference `input.value` / `output.value`.

### B3. Sessions view for data with no session id
Relay spans carry no `session.id`. The Sessions tab is empty ("None of the 40 results carries a
session id"). Fall back to Relay's session root: one `hermes.session` trace is one session.

### B4. OpenObserve metrics view is not scoped to a service  (`fix`)
With the Relay source selected the Metrics tab showed hermes-otel's figures (2,145,495 tokens,
124 model calls), because metric streams are read org-wide. Add a `service_name` filter to the
OpenObserve metrics adapter (and check the other adapters).

### B5. Log rows with no body show a blank message
Relay's `llm.chunk` records render as rows with a time, level and trace id and nothing else.
Show the event name when the body is empty.

### B6. `logs_stream` should default to `stream_name`
A backend entry with `stream_name: nemorelay` read logs from `default` until `logs_stream` was
set too. The Logs tab said "No log lines" with no hint.

## C. Docs and follow-up investigation

### C1. Publish the comparison page  (`docs`)
`website/docs/guides/nemo-relay.md` is drafted on `docs/nemo-relay-comparison` with four
screenshots; link it from the README and the backends overview.

### C2. Document running both, and the environment-variable traps
`OTEL_EXPORTER_OTLP_*ENDPOINT` makes Relay add an exporter of its own;
`OTEL_EXPORTER_OTLP_*HEADERS` makes it skip its configured endpoints; one Relay config applies
to every profile in a process. Partly covered by C1; also belongs in `limitations.md`.

### C3. Relay loses spans on the way to Phoenix  (investigate, likely upstream)
11 of 34 Relay traces had fewer spans in Phoenix than in OpenObserve (4 vs 11, 6 vs 16, 10 vs
21), sometimes without the root. hermes-otel's counts were equal on both. Find out whether it
is Relay's exporter, Phoenix, or the `openinference` projection, and report it upstream if so.

### C4. Relay misses sub-agent model calls  (report upstream)
One sub-agent: 7 calls / 54,230 input tokens in hermes-otel, 4 / 32,825 in Relay. Two
sub-agents: 6 / 44,641 against 2 / 16,383. Relay has the child session and turn spans but not
their model calls. Not ours to fix; worth an upstream report with the trace pair.

### C5. Second pass on what the experiment did not reach
Compaction never completed and no turn reached an approval prompt; MCP tools, kanban, Relay's
`full` endpoint and `pii_redaction` were not run. Re-run those scenarios once the compaction settings are confirmed on Hermes 1.0.3.

### C6. Keep the experiment runnable
`experiments/nemo-relay/` holds the setup, runner, export and analysis scripts. Decide whether
it moves under `scripts/` with a `make` target, or stays as a one-off record.
