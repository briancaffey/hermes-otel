# Parity harness (hermes-otel against NeMo Relay)

hermes-otel 2.0 changes its span tree so that it is a superset of what NVIDIA NeMo
Relay 0.11 exports for Hermes. This folder is how that is measured: a fixed set of
scenarios run once through one Hermes with both instrumentations on, both exports
pulled back from the backends, and a set of named checks scored pass / fail /
skipped with the numbers behind each. Issue #727; the checks come from #728 to #740.

Development material only: nothing here is installed with the plugin.

## Running it

```bash
make parity-report FIXTURE=parity/fixtures/2026-12-13   # score the committed recording, no model
make parity-run QUICK=1        # eight scenarios through a live Hermes, a few minutes
make parity-run                # all 30 scenarios, about 15 minutes of model calls
make parity-report             # score the live export in .parity/
make parity                    # parity-run then parity-report
make parity-run VARIANT=session && make parity-report VARIANT=session   # trace_scope: session
make parity-run VARIANT=chunks && make parity-report VARIANT=chunks     # stream-chunk log events
make parity-run VARIANT=redaction && make parity-report VARIANT=redaction   # Relay pii_redaction on
make parity-docs               # regenerate the guide's tables from the newest report
```

A `VARIANT` run uses its own directory, `.parity-<variant>/`, and only the four
`variant_scenarios` of `scenarios.json` (gateway-two-turns, resume-three-turns,
plain-chat, single-tool), so the checks marked `[session]` and `[opt-in]` are scored
live. `VARIANT=redaction` turns on Relay's `pii_redaction` component and runs the
three `redaction_scenarios` instead (secret-in-prompt, plain-chat, single-tool); the
default run leaves Relay as it ships, so its export still shows the probes as written.
A variant's report is named `<date>-<sha>-<variant>`. Run variants one at a time, never
next to another run: the export reads the backends by time window.

`parity-report` writes `parity/reports/<date>-<short sha>.json` and `.md` and prints
the Markdown table, then a "Measured" section (spans, traces, deepest tree, span names,
OpenInference kinds, provider calls, tokens, log records, metric families, Relay's
`full` projection counts, and secret-canary counts per side, plus spans / depth /
tokens per scenario) and the "Documented differences" listed in `differences.json`.
`STRICT=1` makes it exit 1 when a check that ran failed. Without `make`: `uv run --extra dev python -m parity.report [--fixture DIR | --exp DIR]
[--name STEM] [--out DIR] [--no-write] [--strict]`.

Two hand-written files sit beside the generated ones: `reports/CONSISTENCY.md`, the audit
of 1.x span names left in the repository after the 2.0 sweep (#755), and `upstream/`, the
drafts of reports for NeMo Relay and Hermes Agent that the runs turned up (#753; none
filed).

A live run needs:

- the local Phoenix (`docker-compose/phoenix`, :6006) and OpenObserve
  (`docker-compose/openobserve`, :5080) compose stacks up;
- an NVIDIA API key: the `NVIDIA_API_KEY` line of `PARITY_ENV` (default
  `~/.hermes/profiles/minimal/.env`) is copied into the scratch home's `.env`. The
  file is only read, no other line is used, and the key is never printed;
- `hermes` on `PATH`. The scratch home builds its own runtime venv on first use
  (one to two minutes).

The experiment directory is `$PARITY_DIR`, default `.parity/` in the repo root
(gitignored). `make parity-run` runs three scripts, each usable on its own:

| Script | What it does |
|---|---|
| `setup_home.py` | Builds or refreshes `DIR/home`: model `nvidia/nemotron-3.5-lightning-30b-a3b` on provider `nvidia`, this checkout's `hermes_otel/` symlinked in, the standard-library `parity/mcp_server.py` MCP server, NeMo Relay's `relay-plugins.toml` (GenAI, OpenInference and `full` projections plus export-only PII redaction), and `DIR/parity_meta.json` (the config variants of the run). |
| `run.py` | Runs the scenarios in series (`--quick`, `--only a,b`, `--subset NAME`, `--force`, `--fresh`). Each prompt gets a marker `[CMP-<id>-<token>]`; one record per turn goes to `DIR/manifest.json`. Scenarios already recorded under the current token are skipped, so an interrupted run resumes. `--fresh` (make: `FRESH=1`) starts a new token. The kanban scenario uses a board and workspace private to that scenario. |
| `export.py` | Pulls both sides' traces, logs and metrics from OpenObserve and Phoenix for the run's time window into `DIR/data/`, including Relay's separate `parity_nemorelay_full` trace and log streams. |

Where things go: hermes-otel to Phoenix project `parity-hermes-otel` and OpenObserve
stream `parity_hermesotel`; Relay to Phoenix project `parity-nemo-relay`
(OpenInference projection), stream `parity_nemorelay` (GenAI projection, logs
and metrics too), and stream `parity_nemorelay_full` (the `full` projection).
In the `redaction` variant only, Relay's export-only redaction uses its built-in
`api_key` detector, a scratch-only `sk-…` pattern for the fake canary, and a
`password=` pattern; provider requests and tool execution keep the original values.
hermes-otel's `suppress_mcp_traffic_spans` is on, so the parity MCP server's
handshake and tool listing (sent outside any turn) stay out of the comparison.

`make parity-docs` (`docs_tables.py`) renders the tables of
`website/docs/guides/nemo-relay.md` between its `[//]: # (generated:parity-*)` markers
from the newest full-run report (`<date>-<sha>.json`), its `-session` and `-chunks`
variants, the 1.35 baseline and the 2.0 fixture; `tests/unit/test_parity_docs_tables.py`
fails when the page has drifted. Re-run it after committing a new report.

## How a report is scored

1. `model.py` loads both sides into one shape, `Export`: spans (name, parent, OTel
   kind, status, attributes with dotted keys, scenario, trace id), the OpenInference
   view (`oi_spans`, from Phoenix), Relay's separate `full` projection (`full_spans`
   and `full_logs`), log records, metric names with label keys and `meta`. Three
   loaders: a fixture directory, a live export directory, and finished OTel SDK spans
   (for unit tests). Traces are tied to a scenario by the marker in the prompt; a
   trace with no marker (an orphan) is kept with no scenario.
2. Scenarios marked `known_broken` in `scenarios.json` are dropped from both sides (a
   fixture is scored against the list in its own `meta.json`, as it was when recorded).
3. Every check in `checks.py` runs on `(ours, relay)`.

Span names are compared with the model, tool, skill and pattern parts replaced by
placeholders (`chat <model>`, `execute_tool <tool>`). Attribute keys are compared
with dots and underscores equal, because OpenObserve stores them with underscores.
Both trees are read through roles, so a check works on the 1.x names as well as on
the 2.0 ones:

| Role | 2.0 and Relay | hermes-otel 1.x |
|---|---|---|
| session | `invoke_agent hermes.session` | none |
| turn | `hermes.turn` | `agent`, `cron` |
| logical call | `hermes.logical_llm_call` | `llm.<model>` |
| provider call | `chat <model>` | `api.<model>` |
| tool | `execute_tool <tool>` | `tool.<name>` |
| hermes-otel only | `hermes.skill …`, `hermes.approval …` | `skill.*`, `approval.*`, `subagent.*` |

A check that cannot be evaluated from the export it was given reports `skipped` and
why, never `pass`. Checks marked `[session]` or `[opt-in]` need a config variant and
are skipped unless `meta["variants"]` says it was on. A few checks are about the
repository rather than a run (`source: repo` in the report): they probe the working
tree the report runs from.

## The checks

| Check | Issue | Passes when |
|---|---|---|
| `harness.baseline_recorded` | #727 | A report named `*baseline*` in `parity/reports/` covers every check (repo) |
| `harness.fixture_mode` | #727 | A committed fixture loads with spans on both sides (repo) |
| `tree.names_match` | #728 | Every (span, parent) name edge in Relay's export appears in ours; extra spans of ours are fine |
| `tree.depth_match` | #728 | In scenarios where we have no hermes-otel-only spans, the deepest span is as deep as Relay's |
| `tree.span_count_per_turn` | #728 | In those scenarios, spans per turn are at least Relay's |
| `tree.tools_under_turn` | #728 | Every tool span's parent is named `hermes.turn` |
| `kind.client_on_provider_calls` | #729 | Every provider-call span is `CLIENT` and no other span is |
| `kind.openinference_kinds_match` | #729 | `openinference.span.kind` per role is Relay's (AGENT, CHAIN, CHAIN, LLM, TOOL) |
| `status.never_unset` | #729 | No span of ours has status UNSET |
| `tool.name_match` | #730 | Each scenario's `execute_tool <tool>` names in Relay's export are in ours |
| `tool.parent_is_turn` | #730 | Every tool span's parent is the turn (any turn name) |
| `tool.error_marked` | #730 | In `tool-error`, the failing tool span is ERROR |
| `tool.parallel_siblings` | #730 | In `parallel-tools`, the tool spans share one parent, the turn |
| `attrs.call_role_values` | #731 | Every `hermes.call_role` value Relay sent is in ours, and every logical call has one |
| `attrs.execution_surface_values` | #731 | Per scenario, Relay's `hermes.execution_surface` values are in ours |
| `attrs.provider_present` | #731 | Every provider-call span has `hermes.provider` |
| `attrs.session_agent_name` | #728 | Top-level session spans carry the agent's real `gen_ai.agent.name`; Relay's `hermes.session` (the span name) is not copied, on purpose |
| `attrs.chat_keys_superset` | #732 | Our provider-call spans carry every attribute key of Relay's `chat` spans (Relay-internal `hermes.relay.*`, `nemo_relay.*` ignored) |
| `attrs.tool_definitions` | #732 | Per scenario, as many provider calls with `gen_ai.tool.definitions` as Relay (skipped unless `content_capture: full`) |
| `attrs.max_tokens` | #732 | The same for `gen_ai.request.max_tokens` |
| `attrs.ttfc_on_span` | #732 | The same for `gen_ai.response.time_to_first_chunk` |
| `aux.no_orphan_traces` | #733 | No trace of ours is rooted at a model call (skipped when the export dropped unmatched traces, as the fixture did) |
| `aux.call_role_set` | #733 | Every auxiliary call has `hermes.call_role = auxiliary:<task>` |
| `tokens.per_scenario_ge_relay` | #754 | In every scenario both sides recorded, our provider-call tokens (input + output) are at least Relay's |
| `coverage.approval_compared` | #754 | Both approval scenarios reached a prompt: each has our `hermes.approval` span and both sides recorded the turn |
| `coverage.compaction_compared` | #754 | The compaction scenario compacted: our export has its `auxiliary:compression` call and both sides recorded the turn |
| `coverage.mcp_compared` | #754 | The `mcp-tool` scenario's `parity_receipt` call is recorded by both sides (skipped only when neither side ran it; fails when either side lacks the turn or tool span) |
| `subagent.child_session_span` | #734 | Per sub-agent scenario, at least as many child `invoke_agent hermes.session` spans (surface `subagent`, under a turn of the parent's trace) as Relay |
| `subagent.model_calls_complete` | #734 | Every sub-agent has its model calls under it |
| `subagent.tokens_ge_relay` | #734 | Tokens in sub-agent scenarios are at least Relay's |
| `scope.gateway_two_turns_one_trace[session]` | #735 | With `trace_scope: session`, the two gateway turns share one trace |
| `scope.turn_default_unchanged` | #735 | With the default scope, each gateway turn is its own trace |
| `logs.chunk_records[opt-in]` | #736 | With `logs.events.stream_chunks`, `llm.chunk` records exist and carry a trace id |
| `logs.mark_names_match` | #736 | Relay's marks other than `llm.chunk` (`compaction`, `skill.load`) are among our event names |
| `logs.events_bool_accepted` | #736 | `logs: {events: true}` turns events on (repo) |
| `logs.trace_correlated` | #736 | Our events and session-attributed log records all carry a trace id |
| `metrics.relay_set_is_subset` | #737 | Every metric Relay sends is one of ours |
| `metrics.ttfc_labels_match` | #737 | Our time-to-first-chunk histogram has Relay's label keys (skipped when the export has no labels) |
| `redaction.api_key_absent` | #738 | The made-up API key from `secret-in-prompt` appears nowhere in our export |
| `redaction.password_absent` | #738 | The `password=` value from it appears nowhere in our export |
| `resource.service_name_configurable` | #739 | The exported `service.name` is the configured `service_name`; without that variant, the config loader honours `service_name` and `HERMES_OTEL_SERVICE_NAME` (repo) |
| `sink.documented_or_built` | #740 | A `file_sink` setting exists, or `guides/nemo-relay.md` documents the Collector's file exporter (repo) |
| `ui.relay_trace_tokens_nonzero` | #742 | Every Relay trace row from the OpenObserve and Phoenix adapters (the trace list) shows a token total above 0 when its model calls carry tokens |
| `ui.relay_trace_model_present` | #742 | Those rows name a model |
| `ui.relay_prompt_preview` | #742 | Those rows have a prompt preview, never Relay's `{"cwd": ...}` scope input |
| `cli.stats_counts_relay_turns` | #742 | `otel.py stats` over the adapters counts Relay's turns, sessions (one per trace) and tokens, not zeros |
| `ui.relay_span_kinds_classified` | #743 | The plugin's kind map classifies every Relay span (GenAI and OpenInference names), none as `other` |
| `ui.relay_io_panes_filled` | #743 | Every Relay model-call and tool span, as the adapter returns it, has the keys the inspector's input and output panes read |
| `live.tokens_match_chat_spans` | #744 | The local store's trace total equals the sum of its main-loop model calls (2.0 exports only) |
| `live.turn_cards_match_backend` | #744 | The OpenObserve adapter's trace rows match the local store's summary of the same trace (2.0 exports only) |
| `docs.parity_page_matches_report` | #750 | Every generated block of `guides/nemo-relay.md` matches the newest committed report (repo) |
| `docs.migration_names_complete` | #751 | `guides/migrating-to-2.md` maps every 1.x span name to its 2.0 counterpart on one line (repo) |
| `docs.no_v1_names_outside_migration` | #752 | No page, README, manifest or skill names a 1.x span family as current; the migration guide and passages that say they describe 1.x may (repo) |
| `docs.site_builds` | #752 | `cd website && npm run build` exits 0; skipped when `website/node_modules` is not installed (repo) |
| `ui.relay_sessions_listed` | #745 | Relay rows group into sessions, each trace its own session marked as such when no span carries a session id |
| `ui.metrics_scoped_to_service` | #746 | An OpenObserve source charts only its configured service's metric samples (repo, fake backend) |
| `ui.relay_log_rows_have_text` | #747 | Every Relay log row has a message or an event name to show |
| `ui.logs_stream_default` | #747 | An OpenObserve source with only `stream_name` reads its logs from that stream (repo, fake backend) |
| `tools.otel_py_tree_renders` | #748 | `otel.py trace` renders each trace (ours and Relay's, from both backends) with call tokens and the total |
| `tools.dashboard_verify_pass` | #748 | The dashboard-verify harness has no 1.x span-name literals (repo; the live run is separate) |
| `ui.compat_table_all_pass` | #749 | Every row of the UI compatibility table (the checks above from `ui.relay_trace_tokens_nonzero` to `tools.otel_py_tree_renders`) that ran passes |

The 1.35.0 baseline on the 2026-12-13 recording is
`reports/2026-12-13-baseline-1.35.0.md`. `tests/unit/test_parity_checks.py` pins it
and shows each check can pass on a synthetic 2.0 tree.

The `ui.*`, `cli.*`, `live.*` and `tools.*` checks (#742 to #749) score the plugin's
readers rather than its exporter: they feed an export through the OpenObserve and
Phoenix adapters (`fake_backends.py` serves the export's rows as those backends
would), the local store's trace arithmetic and `otel.py`, with the same checks on
hermes-otel's data and on Relay's. They follow the working tree, not the recording;
the baseline report records them as the code stood before milestone B.

## The 2026-12-13 fixture

`fixtures/2026-12-13/` is a trimmed copy of the first run (`make_fixture.py` built
it from `experiments/nemo-relay/`): 14 of the 28 scenarios, long values clipped,
machine paths replaced. Limits that make some checks skip: traces without a marker
were dropped (orphans are invisible), logs are a sample of three per kind (full
counts in `summary.json`), and metrics are names only (no labels). `meta.json`
records the run's config variants: content capture `full`, log events off, turn
scope, no `service_name`.

## Adding a scenario

Add an entry to `scenarios.json`: `id`, `mode` (`cli`, `oneshot`, `resume`,
`gateway`, `cron`, `kanban`), `covers`, and `prompt` (or `prompts` for several turns). Optional:
`extra_args` (passed to `hermes chat`), `config_overlay` (appended to `config.yaml`
for that scenario; a run killed inside one leaves `config.yaml.parity-orig`, which the
next overlay puts back first), `expect_compaction` (record the state db's evidence and
retry with `fallback_overlay` when nothing compacted), `turn_timeout` (seconds, default
300), `expect_failure`, `sessions` / `concurrency` / `approval` for the gateway.
The scratch home always configures the read-only `parity` MCP server in
`mcp_server.py`; an MCP scenario asks the model to call its `parity_receipt` tool, which answers
with a code derived from a file's bytes that no built-in tool can produce. A
`kanban` scenario creates one card assigned to `default` and dispatches it on a
scenario-private board. The approval scenarios set `approvals.mode: manual`: Hermes's default `smart` mode lets
the guardian model approve a harmless delete before anyone is asked. Add it to `quick` only if it is cheap and covers something the others do not (the quick set is eight: the six
single-turn basics, `gateway-two-turns` for the gateway, a second turn and an
auxiliary call, and `secret-in-prompt` for redaction).
A scenario that does not do what it is meant to (a model that never calls the tool,
an approval that is never asked) gets `"known_broken": true` and a
`known_broken_reason`; it keeps running and the report leaves it out. A scenario that
works but not every time gets a `note` saying how often and why (the compaction
scenario depends on a slow summarizer; see its note).

## Adding a check

Write a function in `checks.py` that takes `(ours, relay)` and returns `passed(...)`,
`failed(...)` or `skipped(...)` with a one-line reason and the numbers as keyword
arguments, and register it:

```python
@check("tool.something", 730, "One line: what passing means")
def tool_something(ours: Export, relay: Export) -> Outcome:
    tools = [s for s in ours.spans if role(s) == "tool"]
    if not tools:
        return skipped("no tool spans in our export")
    ...
```

Then add its expected baseline row to `BASELINE` in
`tests/unit/test_parity_checks.py`, make the synthetic 2.0 tree in that file pass
it, add a row to the table above, and re-record the baseline report:
`uv run --extra dev python -m parity.report --fixture parity/fixtures/2026-12-13 --name 2026-12-13-baseline-1.35.0`.
That command scores a check that reads the working tree (`source="repo"`) on today's tree,
which is not what 1.35 scored. For such a check, keep the report as recorded and append
only the new row, scored on the `hermes-otel-v1.35.0` tree (`git archive` it and point
`checks.REPO` there), and say so on the report's first line, as the `docs.*` rows do.

## Known gaps

- `tree.names_match` requires Relay's edge `invoke_agent hermes.session <- hermes.turn`
  (Relay parents a sub-agent's session on the parent turn). Issue #734 proposes
  `execute_tool delegate_task -> invoke_agent hermes.session` instead; that tree
  would pass `subagent.child_session_span` and fail this edge. Settle it in #734.
- The redaction probes count occurrences in what the export holds; on the fixture
  the logs are a sample.
- `resource.service_name_configurable`, `logs.events_bool_accepted`,
  `sink.documented_or_built` and the two `harness.*` checks read the working tree
  through the plugin's config loader and `build_resource`; if those move, the probes
  move with them.
- The four `docs.*` checks read the working tree too: `docs.no_v1_names_outside_migration`
  scans with `V1_SPAN_TOKEN` (the wildcard and placeholder spellings of the 1.x span
  families; attribute namespaces such as `llm.model_name` and the OpenInference `llm.*`
  prefix are not span names) and allows a hit when the 12 lines above it say 1.x
  (`1.x`, `hermes-otel 1.`, `before 2.0`, ...). Screenshots are not scanned.
