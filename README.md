<p align="center">
  <a href="https://briancaffey.github.io/hermes-otel/">
    <img src="docs/catalog-banner.png" alt="hermes-otel — OpenTelemetry for Hermes Agent: every turn becomes one trace" width="100%">
  </a>
</p>

<p align="center">
  <a href="https://github.com/briancaffey/hermes-otel/actions/workflows/test.yml"><img src="https://github.com/briancaffey/hermes-otel/actions/workflows/test.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/briancaffey/hermes-otel/actions/workflows/deploy-site.yml"><img src="https://github.com/briancaffey/hermes-otel/actions/workflows/deploy-site.yml/badge.svg" alt="Docs site"></a>
  <a href="https://github.com/briancaffey/hermes-otel/releases"><img src="https://img.shields.io/badge/dynamic/toml?url=https%3A%2F%2Fraw.githubusercontent.com%2Fbriancaffey%2Fhermes-otel%2Fmain%2Fpyproject.toml&amp;query=%24.project.version&amp;prefix=v&amp;label=version&amp;color=3fb950" alt="Version"></a>
  <a href="pyproject.toml"><img src="https://img.shields.io/badge/python-3.9%E2%80%933.13-3776AB?logo=python&amp;logoColor=white" alt="Python 3.9 to 3.13"></a>
  <a href="https://opentelemetry.io/docs/specs/otlp/"><img src="https://img.shields.io/badge/OpenTelemetry-OTLP%20HTTP%20%7C%20gRPC-425cc7?logo=opentelemetry&amp;logoColor=white" alt="OpenTelemetry OTLP over HTTP or gRPC"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/briancaffey/hermes-otel?color=58a6ff" alt="License: Apache-2.0"></a>
</p>

<p align="center">
  <b>OpenTelemetry plugin for <a href="https://github.com/nousresearch/hermes-agent">Hermes Agent</a>.</b><br>
  Every Hermes turn — model calls, API requests, tool calls, skill loads, approvals, delegated sub-agents — becomes one OTel trace,
  with token, cost and latency metrics and (optionally) logs and structured events, exported to any OTLP backend over HTTP or gRPC.
</p>

<p align="center">
  <a href="https://briancaffey.github.io/hermes-otel/"><b>Documentation</b></a>
  &nbsp;·&nbsp;
  <a href="https://briancaffey.github.io/hermes-otel/getting-started/quickstart">Quickstart</a>
  &nbsp;·&nbsp;
  <a href="https://briancaffey.github.io/hermes-otel/backends/overview">Backends</a>
  &nbsp;·&nbsp;
  <a href="https://briancaffey.github.io/hermes-otel/configuration/overview">Configuration</a>
  &nbsp;·&nbsp;
  <a href="https://briancaffey.github.io/hermes-otel/reference/span-attributes">Reference</a>
  &nbsp;·&nbsp;
  <a href="CHANGELOG.md">Changelog</a>
</p>

<br>

## What a turn looks like

```text
invoke_agent hermes.session           ← the trace root, one per turn; usage and cost roll-up
└── hermes.turn                       ← the turn; input, output and the turn summary at the end
    ├── hermes.skill {name}           ← a loaded skill; spans load → turn end
    ├── hermes.logical_llm_call       ← one model step (retries and fallbacks inside)
    │   └── chat {model}              ← one HTTP round-trip; tokens, cost, finish reason (CLIENT)
    ├── execute_tool {name}           ← each tool call; args, result, outcome
    ├── hermes.approval {pattern}     ← human / smart-guardian approval wait
    ├── execute_tool delegate_task    ← the call that delegates …
    ├── invoke_agent hermes.session   ← … and the sub-agent, its own turn and calls nested under it
    │   └── hermes.turn → hermes.logical_llm_call → chat, execute_tool …
    └── hermes.logical_llm_call → chat {model}   ← final response
```

Since 2.0 the names, nesting and span kinds are those NVIDIA NeMo Relay exports for Hermes, and the plugin's export is a measured superset of Relay's: [hermes-otel 2.0 and NeMo Relay](https://briancaffey.github.io/hermes-otel/guides/nemo-relay). Coming from 1.x (`agent` → `llm.*` → `api.*`)? See [Migrating to 2.0](https://briancaffey.github.io/hermes-otel/guides/migrating-to-2).

| Span | Kind | Carries |
|---|---|---|
| `invoke_agent hermes.session` | AGENT | Session id, where the agent ran (`hermes.execution_surface`), the agent's name, the turn's usage and cost roll-up; with `trace_scope: session`, one span for every turn of a session |
| `hermes.turn` | CHAIN | Session kind and id, user message (input), assistant response (output), completion / interruption status, the per-turn summary (tools, targets, commands, outcomes, skills, API call count, final status); `hermes.span_kind=cron` on a cron run |
| `hermes.skill {name}` | GENERAL | A skill that loaded successfully — name, source (`skill_view` / path read), path; open until the turn ends |
| `hermes.logical_llm_call` | CHAIN | One model step: model, provider, `hermes.call_role` (`primary` or `auxiliary:<task>`); its `chat` attempts under it |
| `chat {model}` | LLM | Token counts in both conventions (incl. cache and reasoning buckets), duration, time to first chunk, finish reason, request parameters. On failure: `ERROR` + exception + retry metadata. `hermes.query_source` says whether the call is the agent loop's own (`main`), a delegated child's (`subagent`) or one Hermes made on the agent's behalf (`auxiliary`: titling, compression, Mixture-of-Agents references and aggregator, vision, …), the last tagged with `hermes.auxiliary.task` |
| `execute_tool {name}` | TOOL | Args, result, `hermes.tool.outcome` (`completed` / `error` / `timeout` / `blocked` / `cancelled`), inferred target / command, `hermes.tool.git_commit` on a successful `git commit` (also counted as `hermes.commit.count` and a `commit` event), CPU/GPU utilization with host metrics |
| `hermes.approval {pattern}` | GENERAL | Decision wait time, choice (`once` / `session` / `always` / `deny` / `timeout` / `smart_approve` / `smart_deny` / `smart_escalate`), who decided |
| sub-agent `invoke_agent hermes.session` | AGENT | Role, goal, status, duration, summary, the child's model and what its whole subtree cost; the child run is nested so a multi-agent run is one connected trace |

Every span ends `OK` or `ERROR`.

Running several agents (delegated children, kanban workers on other profiles and models, a swarm, Mixture-of-Agents, cron)? [Observing a fleet](https://briancaffey.github.io/hermes-otel/guides/observing-a-fleet) shows what each looks like in a backend and how to ask what each one cost. A kanban card's run is one trace from the dispatcher's claim through the worker's turn.

Attributes are emitted in **both** conventions — OpenInference (`llm.*`, `input.value`) for Phoenix and OTel GenAI (`gen_ai.*`) for Langfuse, Weave and generic dashboards — so no backend needs custom mapping. Full lists: [span attributes](https://briancaffey.github.io/hermes-otel/reference/span-attributes) · [metrics](https://briancaffey.github.io/hermes-otel/reference/metrics) · [hooks](https://briancaffey.github.io/hermes-otel/reference/hooks).

## Backends

Tested with: [Phoenix](https://briancaffey.github.io/hermes-otel/backends/phoenix) · [Langfuse](https://briancaffey.github.io/hermes-otel/backends/langfuse) · [LangSmith](https://briancaffey.github.io/hermes-otel/backends/langsmith) · [SigNoz](https://briancaffey.github.io/hermes-otel/backends/signoz) · [Jaeger](https://briancaffey.github.io/hermes-otel/backends/jaeger) · [Zipkin](https://briancaffey.github.io/hermes-otel/backends/zipkin) · [GreptimeDB](https://briancaffey.github.io/hermes-otel/backends/greptime) · [ClickStack](https://briancaffey.github.io/hermes-otel/backends/clickstack) · [VictoriaMetrics family](https://briancaffey.github.io/hermes-otel/backends/victoria) · [Aspire Dashboard](https://briancaffey.github.io/hermes-otel/backends/aspire) · [Gigapipe](https://briancaffey.github.io/hermes-otel/backends/gigapipe) · [Agenta](https://briancaffey.github.io/hermes-otel/backends/agenta) · [Grafana Tempo](https://briancaffey.github.io/hermes-otel/backends/tempo) · [Grafana LGTM](https://briancaffey.github.io/hermes-otel/backends/lgtm) · [Uptrace](https://briancaffey.github.io/hermes-otel/backends/uptrace) · [OpenObserve](https://briancaffey.github.io/hermes-otel/backends/openobserve) · [Parseable](https://briancaffey.github.io/hermes-otel/backends/parseable) · [Honeycomb](https://briancaffey.github.io/hermes-otel/backends/honeycomb) · [W&B Weave](https://briancaffey.github.io/hermes-otel/backends/weave) · [Elastic](https://briancaffey.github.io/hermes-otel/backends/elastic) · [OpenLIT](https://briancaffey.github.io/hermes-otel/backends/openlit) · [MLflow](https://briancaffey.github.io/hermes-otel/backends/mlflow) · [Comet Opik](https://briancaffey.github.io/hermes-otel/backends/opik) · [Laminar](https://briancaffey.github.io/hermes-otel/backends/laminar) · [LangWatch](https://briancaffey.github.io/hermes-otel/backends/langwatch) · [Latitude](https://briancaffey.github.io/hermes-otel/backends/latitude).

Any other OTLP endpoint works as `type: otlp`. It sends HTTP/protobuf by default; set `protocol: grpc` for gRPC. Both transports support TLS and client certificates (mTLS); see [gRPC and TLS](https://briancaffey.github.io/hermes-otel/backends/otlp#grpc-and-tls). You can send to several backends at once, and each gets its own export queue.

Not every backend takes every signal. Phoenix, Langfuse, LangSmith, Jaeger, Zipkin, Tempo, W&B Weave, MLflow, Opik, Latitude and Agenta take traces only; Laminar takes traces and logs; the rest take traces, metrics and logs. The [backends overview](https://briancaffey.github.io/hermes-otel/backends/overview) has the full table. Every self-hostable backend, plus the candidates tracked in [#232](https://github.com/briancaffey/hermes-otel/issues/232), has a ready-made Compose stack under [`docker-compose/`](docker-compose/), one folder per backend; [`docker-compose/README.md`](docker-compose/README.md) has the comparison table and the port map.

## Install

```bash
hermes plugins install hermes_otel        # from the Hermes plugin catalog
hermes plugins enable hermes_otel         # the manifest name; installing does not enable
```

Hermes 0.21+ installs the plugin's Python dependencies (the OTel API, SDK, and HTTP/gRPC exporters) into its own virtualenv automatically and re-applies them after every `hermes update`. Restart the gateway afterwards if one is running. `hermes plugins update hermes_otel` moves a catalog install to the newest reviewed commit.

**What leaves your machine.** Span data goes only to the OTLP backends you configure. By default (`content_capture: full`) that includes the complete prompt and response of every model call, unclipped, plus previews of tool arguments and output clipped to 1200 characters. With none configured the plugin keeps a local SQLite store under `$HERMES_HOME` for the Desktop page and sends nothing. `content_capture: preview` keeps only the clipped previews and `content_capture: off` drops content entirely while keeping the structure, and `capture_tool_command` / `capture_tool_target` / `capture_error_message: false` also leave out command lines, paths, URLs and error text; see [Conversation capture](https://briancaffey.github.io/hermes-otel/configuration/conversation-capture) and [Privacy mode](https://briancaffey.github.io/hermes-otel/configuration/privacy). The Desktop page's **Setup** view shows every setting in force, where each came from (file, environment variable or default) and the config file itself.

To run the newest code before it reaches the catalog pin, install from this repository instead (same plugin, newest `main`, not catalog-reviewed):

```bash
hermes plugins install briancaffey/hermes-otel/hermes_otel --enable
```

The trailing `/hermes_otel` is the plugin package inside this repo; Hermes installs just that directory to `~/.hermes/plugins/hermes_otel/`. If you installed with `--no-deps`, set `security.allow_lazy_installs: false`, or run a Hermes older than 0.21, install the dependencies yourself: `<hermes venv>/bin/pip install -r ~/.hermes/plugins/hermes_otel/requirements.txt`. Details, upgrades and troubleshooting: [Installation](https://briancaffey.github.io/hermes-otel/getting-started/installation).

## Configure

One backend needs nothing but an environment variable, e.g. `OTEL_PHOENIX_ENDPOINT=http://localhost:6006/v1/traces`. For anything more, create `~/.hermes/hermes_otel.yaml`:

```yaml
project_name: hermes-agent
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces          # traces
  - type: lgtm
    endpoint: http://localhost:4318/v1/traces          # traces + metrics + logs
    metrics: true
  - type: honeycomb
    api_key: ${HONEYCOMB_API_KEY}                      # ${VAR} is expanded at load
capture_logs: true
```

Each Hermes profile has its own install, settings and telemetry; a multiplexed gateway traces every profile it serves under its own name ([profiles](https://briancaffey.github.io/hermes-otel/configuration/profiles)). [`config.yaml.example`](config.yaml.example) in this repository documents every knob; every scalar knob is also a `HERMES_OTEL_*` environment variable. See the [config schema](https://briancaffey.github.io/hermes-otel/reference/config-schema), the [env var reference](https://briancaffey.github.io/hermes-otel/reference/env-vars), and the guides on [privacy](https://briancaffey.github.io/hermes-otel/configuration/privacy), [short-lived credentials](https://briancaffey.github.io/hermes-otel/configuration/short-lived-credentials), [sampling](https://briancaffey.github.io/hermes-otel/configuration/sampling), [logs and events](https://briancaffey.github.io/hermes-otel/configuration/logs) and [host & GPU metrics](https://briancaffey.github.io/hermes-otel/configuration/host-metrics).

Not seeing data? `HERMES_OTEL_DEBUG=true` writes a per-span log — see [debug logging](https://briancaffey.github.io/hermes-otel/development/debug-logging).

## See it inside Hermes

The plugin also shows what it recorded, with no backend needed, from a local store the gateway writes as turns happen:

- **Hermes Desktop.** An **OpenTelemetry** page in the Desktop app, with a telemetry pane beside each chat and a status-bar item. Switch it on under Settings → Plugins: [docs](https://briancaffey.github.io/hermes-otel/desktop).
- **Dashboard tab (legacy).** Hermes has deprecated its web dashboard. The plugin's **OTel** tab still works where `hermes dashboard` runs: [docs](https://briancaffey.github.io/hermes-otel/dashboard).

![A 53-span trace in Hermes Desktop: a turn that delegated to two sub-agents](website/static/img/desktop/trace-fullscreen.png)

Both show live turns, trace search with a span waterfall, sessions, metrics, logs, the settings in force and an About view (versions, the active mode, every destination), and both can read back from a configured backend that has an adapter.

Each destination has a mode: `read_write` (default), `write_only` or `read_only`, so a backend that another exporter fills (NeMo Relay, for one) can be read without exporting to it, and `relay_config: true` reads Relay's own backend list. See [the local store](https://briancaffey.github.io/hermes-otel/configuration/local-store) and [read and write modes](https://briancaffey.github.io/hermes-otel/configuration/read-write-modes).

## Ask the agent

The plugin ships a Hermes skill, `hermes_otel:observability`, with a terminal query tool the agent runs from the chat. Ask "why was my last turn slow?", "what did this session cost?" or "how often was the deployer skill loaded this week?" and it lists turns, draws one as the span tree above, totals tokens and cost per model, tool or session, and reads metrics and logs, from the local store (no backend needed) or from any configured backend with a dashboard adapter.

```text
$ python3 ~/.hermes/plugins/hermes_otel/skills/observability/scripts/otel.py trace d5ba5e2ade5a
trace d5ba5e2ade5a1593732337450ea61f82 · source local · 2026-12-14 01:35:26 UTC · session local-cb214ab0b219ebe03bc4c3845047db0efddaea08af17033ff5cbc35ac102d86d · model nvidia/nemotron-3.5-lightning-30b-a3b

invoke_agent hermes.session                              4.33 s  ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇
    ↳ turn 1 · 25,626 tok · cli
└── hermes.turn                                          4.33 s  ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇
        ↳ turn 1 · 2 tools · 3 api calls · completed · cli
    ├── hermes.logical_llm_call                          868 ms  ▇▇▇               nvidia
    │   └── chat nvidia/nemotron-3.5-lightning-30b-…     824 ms  ▇▇▇
                ↳ 8,115 → 90 tok · 61 reasoning · 6,336 cached · tool_calls · 1 tool calls
    ├── execute_tool skill_view                          105 ms     ▇              completed
    ├── hermes.skill cmp-inventory-report                3.30 s     ▇▇▇▇▇▇▇▇▇▇▇▇
            ↳ skill_view · completed
    ├── hermes.logical_llm_call                          1.38 s     ▇▇▇▇▇          nvidia
    │   └── chat nvidia/nemotron-3.5-lightning-30b-…     1.34 s     ▇▇▇▇▇
                ↳ 8,488 → 171 tok · 69 reasoning · 6,336 cached · tool_calls · 2 tool calls
    ├── execute_tool terminal                            1.18 s           ▇▇▇▇
            ↳ completed · wc -l < orders.csv
    ├── execute_tool terminal                             89 ms               ▇
            ↳ completed · head -1 orders.csv
    └── hermes.logical_llm_call                          561 ms               ▇▇   nvidia
        └── chat nvidia/nemotron-3.5-lightning-30b-…     529 ms               ▇▇
                ↳ 8,719 → 43 tok · 33 reasoning · 8,448 cached · stop
── 12 spans · 4.33 s · 25,626 tokens
```

The commands are `status`, `traces`, `trace`, `span`, `sessions`, `stats`, `metrics`, `logs`, read-only `sql` and `mcp-config`. Most take `--json`, a time window (`--since`, `--until`) and `--source <backend>`; see [The observability skill](https://briancaffey.github.io/hermes-otel/skill). Traces on Jaeger or Tempo can also be searched from Claude Code, Cursor or Hermes itself through Traceloop's `opentelemetry-mcp` server: [Query your traces over MCP](https://briancaffey.github.io/hermes-otel/configuration/mcp-query-server).

## How it works

Hermes fires lifecycle hooks; the plugin maps them onto spans, metrics and logs through one `TracerProvider` fanned out to every configured backend, and never blocks the agent: span end is a non-blocking enqueue, exporters run on their own threads, hooks fail open. The turn summary, tool identity inference, orphan sweep and batch export are described under [Architecture](https://briancaffey.github.io/hermes-otel/architecture/overview); known gaps under [Limitations](https://briancaffey.github.io/hermes-otel/reference/limitations). Linking MCP-server spans into the agent's trace is implemented on the plugin side but waits on Hermes, see [MCP trace propagation](https://briancaffey.github.io/hermes-otel/configuration/mcp-trace-propagation).

## How this relates to Hermes' built-in telemetry

Hermes ships two observability surfaces of its own. hermes-otel is the third, run-level one, and runs alongside both (core's exporter builds private provider objects and never touches the global tracer provider this plugin installs).

| | Hermes gateway monitoring (core) | Bundled Langfuse plugin | hermes-otel |
|---|---|---|---|
| Scope | Gateway and cron health, content-free by design: no prompts, tool calls, tokens or per-run traces | Per-run traces | Per-run traces (session → turn → model step → provider call, tools, sub-agents, approvals), GenAI/OpenInference attributes, metrics and logs |
| Backends | Any OTLP receiver (`monitoring.export.otlp`) | Langfuse only | 26 backend types plus generic OTLP, fanned out in parallel |
| Coexists with hermes-otel | Yes | Yes | |

Docs for the core surfaces: [Gateway Monitoring](https://hermes-agent.nousresearch.com/docs/developer-guide/gateway-monitoring) and the `plugins/observability/langfuse` directory in hermes-agent.

## Repository layout

| Path | Role |
|---|---|
| `hermes_otel/` | The plugin — the only directory Hermes installs (runtime modules, `plugin.yaml`, the bundled skill, the dashboard and Desktop bundles) |
| `website/` | The Docusaurus docs site |
| `tests/` | Unit, integration and the credential-free `e2e_ci/` tier run in CI; `e2e/` and `smoke/` need real backends |
| `docker-compose/` | Backend stacks for local development |
| `dashboard-ui/` | TSX sources for both UIs, the dashboard tab and the Hermes Desktop page, over one shared core; `npm run build` writes `hermes_otel/dashboard/dist/` and `hermes_otel/desktop/plugin.js` |
| `scripts/` | Tools CI runs (the plugin security scanner, the docs and vocabulary generators, the coverage floors, the catalog-entry renderer) and live-check harnesses (`scenarios/`, `dashboard_verify/`, `kanban_demo/`, `refactor_check/`) |
| `docs/` | Assets fetched from outside the repo at a pinned commit: the plugin-catalog banner and its HTML source (`make banner` re-renders it) |
| `marketing/`, `archive/` | Launch video and article; historical design notes |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) — the exact CI gate to run locally, the hook / span conventions, and how docs count as acceptance criteria. Releases are cut by release-please from conventional commits ([releasing](https://briancaffey.github.io/hermes-otel/development/releasing)).

## License

Apache-2.0 — see [LICENSE](LICENSE).
