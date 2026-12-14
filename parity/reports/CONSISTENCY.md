# Consistency audit: 1.x span names after the 2.0 sweep (#755)

Written 2026-12-13 on the `v2` branch. The question: after the span tree changed in 2.0
(#727–#736), does any page, comment, test docstring or tool still describe the 1.x tree as
the current one? 1.x named a turn `agent` (or `cron`) → `llm.<model>` → `api.<model>`,
with `tool.<name>`, `skill.<name>`, `approval.<pattern>` and `subagent.<role>`. 2.0 names it
`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`,
with `execute_tool <tool>`, `hermes.skill <name>`, `hermes.approval <pattern>` and a
sub-agent's own `invoke_agent hermes.session`.

## Method

`git grep -E` over tracked `*.md`, `*.mdx`, `*.py`, `*.ts`, `*.tsx`, `*.yaml`, `*.yml` and
`*.json` files (the sharp pattern also `*.example`, without `*.json`), leaving out
`CHANGELOG.md` (generated), the built bundles (`hermes_otel/dashboard/dist/`,
`hermes_otel/desktop/plugin.js`) and `package-lock.json`. Counts are matching lines.

| Name | Pattern | What it catches |
|---|---|---|
| brief | `\b(llm\|api\|tool\|subagent\|skill\|approval)\.<` · `` `agent` (span\|root) `` · `api\.[a-z]+/` · `tool\.[a-z_]+\b` | the grep the issue asked for; also matches attribute keys such as `tool.name` and `hermes.tool.outcome` |
| span-family | `` `(llm\|api\|tool\|skill\|approval\|subagent)\.(\{\|<\|\*) `` | a 1.x span family: `` `api.*` ``, `` `tool.{name}` `` |
| named-span | `` `(api\|llm\|tool\|skill\|approval\|subagent)\.[a-z0-9_-]+` `` | one named 1.x span, but also attribute keys (`` `llm.provider` ``, `` `tool.name` ``) |
| old-tree | tree glyphs before `agent` / `llm.` / `api.` / `tool.` …, and `agent / cron` | drawn 1.x trees |
| agent-root | `` `agent` span/root `` / `` `cron` root ``, `name == "agent"` | the 1.x root by name |
| three-levels | `three levels` / `3 levels` | the 1.x "three levels" description |
| compaction-attempt | `compaction\.attempt` | the event name renamed within 2.0 (689f762) |
| relay-broken | the symptoms of Relay data in the 1.x Dashboard (`0 tok` on every row, empty Sessions, kind `other`) | descriptions of bugs milestone B fixed |
| sharp | span families and named 1.x spans with model or tool names (`` `api.nvidia `` …, `` `tool.terminal `` …), `` `skill.< ``, the 1.x root by name, drawn 1.x trees, `agent → llm`, `api.* span` / `llm.* span` / `tool.* span` | this audit's own pattern, written to skip attribute keys; it still matches `` `llm.model_name` `` |

## Counts

| Pattern | 674949c (start of milestone C) | 05d7c79 (before the sweep) | after the sweep |
|---|---|---|---|
| brief | 230 in 88 files | 239 in 96 | 209 in 79 |
| span-family | 278 in 90 | 294 in 90 | 140 in 57 |
| named-span | 212 in 80 | 242 in 84 | 233 in 78 |
| old-tree | 67 in 11 | 74 in 11 | 23 in 5 |
| agent-root | 76 in 50 | 83 in 51 | 42 in 27 |
| three-levels | 0 | 0 | 0 |
| compaction-attempt | 28 in 21 | 35 in 27 | 37 in 28 |
| relay-broken | 4 in 2 | 1 in 1 | 1 in 1 |
| sharp | 433 in 122 | 452 in 122 | 212 in 80 |

"After the sweep" is the branch after `d2ec89d` and the YAML page edit that follows it. The rise from
674949c to 05d7c79 is the migration guide, which names every 1.x span on purpose.
`named-span` and `brief` barely fall because most of their remaining hits are attribute
keys, which did not change in 2.0 (`tool.name`, `llm.model_name`, `llm.provider`,
`llm.token_count.*`, `hermes.tool.*`).

## What was changed

Every hit that described the 1.x tree as current was rewritten to the 2.0 names, parents
and roll-up locations, in these groups (commits on `v2` with `Refs #752` / `#755`):

- README; docs home; quickstart; concepts; hooks reference (every span operation and the
  hook-to-span map); architecture overview, orphan sweep, turn summary, attribute
  conventions, tool identity; dashboard; limitations; metrics; logs.
- Guides: observing a fleet (delegation and kanban trees, recipes, TraceQL); MCP query
  server (labelled as a 1.x measurement, see below).
- Configuration: conversation capture, privacy, profiles, host metrics, sampling, YAML page
  (a table of what each `disable_spans` family name switches off in 2.0), installation.
- Every backend page and every `docker-compose/*/README.md`; `docker-compose/README.md`;
  both quirks pages.
- Development: scenarios, testing, kanban demo; `scripts/scenarios/README.md` and the
  checker's docstring; the repo skills; CONTRIBUTING.
- Code: field descriptions in `plugin_config.py` (and the generated config reference),
  `config.yaml.example` comments, `semconv.py` (and the generated span-attribute tables),
  docstrings and comments in the hooks, the tracer, two adapters and the package init.
- Tests: `tests/e2e_ci/test_hermes_turns.py` asserted the 1.x tree against a real Hermes
  and would have failed on 2.0; it now asserts the 2.0 tree. Docstrings in five other tests.
- The catalog banner and the site's social card (see the milestone report).

## Remaining hits, and why each stays

The 212 lines the sharp pattern still matches, sorted by a script into these groups:

| Group | Lines | Where | Why it stays |
|---|---|---|---|
| Measured on 1.x | 98 | both quirks pages, `configuration/mcp-query-server.md`, the "Verified" blocks of the agenta, aspire, clickstack, gigapipe, greptime, laminar, openlit, opik, victoria and zipkin pages, `azure-monitor.md`, `viewers.md`, the compose READMEs' span lists | Dated measurements, kept as recorded; each page or line now says it carries 1.x span names. Re-measuring on 2.0 needs each backend stack. |
| Attribute keys | 40 | `llm.model_name`, `llm.provider`, `llm.*` (the OpenInference convention), `tool.name` | Not span names; unchanged in 2.0. |
| Name maps | 26 | `hermes_otel/span_names.py`, `architecture/span-hierarchy.md`, `reference/hooks.md` ("1.x opened …"), the role tables in `parity/README.md` and `parity/checks.py`, README / docs home / concepts ("Coming from 1.x", "1.x named the same spans …"), `hooks/subagent.py`, `tracer.py` (the swept-span metric keeps its 1.x `span_kind` labels), two test docstrings | Each sets a 1.x name beside its 2.0 name. |
| Migration guide | 20 | `website/docs/guides/migrating-to-2.md` | Maps every 1.x name to its 2.0 name. |
| Historical records | 18 | `experiments/nemo-relay/` (header note added), `archive/design-docs/`, `marketing/`, `parity/reports/`, `parity/fixtures/`, `parity/upstream/` | Records of what was. |
| Cross-version tool | 5 | `scripts/refactor_check/refactor_check.py` | Compares a base and a branch and accepts both names. |
| Test input | 4 | `test_dashboard_tempo.py`, `test_dashboard_agenta.py`, `test_inmemory_pipeline.py`, `test_span_hierarchy.py` | Adapter tests are name-agnostic; the docstrings say what moved. |
| False positive | 1 | `.claude/skills/hermes-otel-dashboard-verify/SKILL.md` ("sub-agent / cron / gateway") | Not a span name. |

`compaction.attempt` (37 lines): every hit is NeMo Relay's mark name (parity checks and
differences, the parity guide, the log-events and logs pages, an upstream draft, recorded
reports) or a docstring that quotes it; the plugin emits `compaction`. `relay-broken`
(1 line): `experiments/nemo-relay/PROPOSED_ISSUES.md`, a record.

## Links

- `cd website && npm run build` with `onBrokenLinks: 'throw'` and
  `onBrokenMarkdownLinks: 'throw'`: exit 0, no broken links, no anchor warnings.
- Relative links in every tracked Markdown file outside `website/` (and outside
  `CHANGELOG.md`): all resolve to existing files.

## Config: example, reference and dataclass

Compared every field of `HermesOtelConfig` (72) with `config.yaml.example` and the
configuration pages:

- The field tables in `reference/config-schema.md` and `env-vars.md` are generated from the
  dataclass (`scripts/gen_config_docs.py`) and checked by `tests/unit/test_config_surface.py`;
  regenerated, no drift.
- `config.yaml.example`: every field appears; `log_events_stream_chunks` appears under its
  YAML spelling `logs.events.stream_chunks`. The values shown differ from the dataclass
  default only where the example shows a sample value for an unset field (`project_name`,
  `service_name`, `metrics_temporality`, `capture_logs` on backend entries) or where the
  comparison mis-read a comment (`capture_previews`, `metric_name_compat: off`).
- `configuration/yaml.md` did not mention `tool_definitions`; added.
- One disagreement in code: the dashboard's default search service
  (`default_service_name`) skipped the top-level `service_name` setting and
  `OTEL_SERVICE_NAME`, which the exporter uses (#739), so with `service_name` set a Jaeger,
  Zipkin or Aspire search looked for `hermes-agent`. Fixed in `d2ec89d` with tests; the
  config reference, dashboard and backend pages now give the same order as the pipeline.

## Not covered

- Screenshots: images can't be grepped. The ones known to show 1.x names are listed in the
  milestone report (Desktop page screenshots, the Azure trace screenshots).
- `CHANGELOG.md` is generated and keeps its history.
- No 2.0 re-measurement of the backend "Verified" blocks or the MCP query server page.

## 2026-12-14: after the docs edit for 2.0

Second audit, after the local-store rename, read and write modes, the About view and the
docs edit. Same `git grep` method; excluded as above plus `scripts/dashboard_verify/out/`
(recorded runs).

| Question | Result |
|---|---|
| "live store" as the current name | 0 lines in `website/docs` outside the backend pages; the migration guide names it once as the 1.x term. Still in `website/docs/backends/{aspire,gigapipe,langsmith,latitude,mlflow,opik,victoria,quirks}.md`, `docker-compose/QUIRKS.md:295,551` and two comments in `scripts/dashboard_verify/verify_dashboard.py` (the harness still calls its oracle "live"). |
| `dashboard_live*` / `HERMES_OTEL_DASHBOARD_LIVE*` | Only in the rename tables (migration guide, env-var reference, local-store page, README banner), `plugin_config.py` (the rename map) and tests. |
| Web dashboard as the main UI | Fixed in the docs, README, `config.yaml.example` and the `local_store_enabled` field text. Hermes Desktop is the main UI; the dashboard page is titled "deprecated by Hermes". |
| `latest` image tags | None in the pages outside `website/docs/backends/`. In the backend paths: `viewers.md:74` and `docker-compose/otel-desktop-viewer/README.md:86` (`otel-tui:latest`, a `docker run` line); dated records in `agenta.md:80`, `azure-monitor.md:122`, `phoenix.md:71`, `quirks.md:553`, `docker-compose/QUIRKS.md:549`. |
| 1.x span names in backend pages | 46 lines in `website/docs/backends/*.md` and 30 in `docker-compose/**` still quote 1.x names (mostly the dated "Verified" blocks); left to the backend agent. |
| Counts | Hooks: 35 everywhere (`plugin.yaml` `provides_hooks`). Backend types: 26 plus generic OTLP (`backend_specs.SPECS` = 27 with `otlp`). Parity checks: 57 (`parity.checks.REGISTRY`). Metric instruments: 41, 37 recorded by default, plus 5 host metrics (`instruments._INSTRUMENTS`, `InstrumentSpec.recorded`); the parity run's "30 metric families" is what one export held, and the metrics page says so. Query adapters: 14 classes (`dashboard.backends._ADAPTERS`). |
| Deprecated ms histograms | Docs and `instruments.py:411` said "removed in 2.0"; they are still exported (`deprecated=True` at `instruments.py:243,293,408`). Fixed in the docs and the comment. |
| `OTEL_SERVICE_NAME` | The env-var reference said "No effect"; `pipeline.py:556-563` uses it first. Fixed. |

Checks: `cd website && npm run build` exit 0; generators (`gen_config_docs.py`,
`gen_semconv.py --check`, `parity.docs_tables --check`) report no drift.
