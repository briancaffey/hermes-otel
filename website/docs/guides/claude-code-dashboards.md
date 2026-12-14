---
sidebar_position: 2
title: Claude Code dashboards
description: "Show Hermes on a Grafana dashboard built for Claude Code's telemetry: the metric_name_compat switch, the dashboard the LGTM stack ships, Claude Code and Hermes side by side on one Grafana, and what each panel can and cannot show for Hermes."
---

# Claude Code dashboards

Claude Code exports metrics such as `claude_code.session.count`, `claude_code.token.usage` and `claude_code.cost.usage`. Many teams have Grafana dashboards built on those names. Hermes measures four of the same things under `hermes.*` names. The `metric_name_compat` switch exports those four under Claude Code's names, units and labels. A Claude Code dashboard then shows Hermes as one more agent.

## 1. The switch

```yaml
# hermes_otel.yaml
metric_name_compat: claude_code        # or: both
metric_name_compat_session_id: true    # optional: Claude Code's per-session panels need it

backends:
  - type: lgtm
    endpoint: http://localhost:4318/v1/traces
```

| Value | Exported for the four shared instruments |
|---|---|
| `off` (default) | `hermes.session.count`, `hermes.token.usage`, `hermes.cost.usage`, `hermes.active_time.total` |
| `claude_code` | `claude_code.session.count`, `claude_code.token.usage`, `claude_code.cost.usage`, `claude_code.active_time.total` **instead**: no duplicate series |
| `both` | both families: two series for these four |

Every other metric is unchanged in every mode. Hermes Desktop keeps reading the `hermes.*` names from the local store. The env var is `HERMES_OTEL_METRIC_NAME_COMPAT`. The name-by-name table, with the two translations (Claude Code's `input` is the uncached prompt; `reasoning` is not a `type`), is in the [metrics reference](/reference/metrics#claude-code-metric-name-compatibility).

## 2. The community dashboard

```bash
docker compose -f docker-compose/lgtm/docker-compose.yaml up -d
```

Grafana starts with a folder **hermes-otel** holding **Claude Code Metrics (Prometheus)**: [grafana.com dashboard 25255](https://grafana.com/grafana/dashboards/25255-claude-code-metrics-prometheus/) (MIT, Rock Martel-Langlois). It is unchanged except that its datasource is the stack's Prometheus. It queries all eight Claude Code metrics, including `active_time` and the `query_source` label. A team with its own Grafana imports the same ID, `25255`.

Open http://localhost:3000 (admin / admin) → Dashboards → hermes-otel → Claude Code Metrics (Prometheus). Run a few Hermes turns with the switch on:

![Hermes and Claude Code on the Claude Code Metrics (Prometheus) dashboard](/img/claude-code-dashboard-hermes.png)

| Panel | Hermes | Why |
|---|---|---|
| Sessions, Top Sessions by Cost, Sessions by Terminal | one row per session with `metric_name_compat_session_id: true`; otherwise one row for all of Hermes | the plugin puts an id on a metric only when you opt in |
| Total Cost, Cost Over Time, Cost by Model, Cost by query_source | Hermes's own price per call, by model and by `main` / `subagent` / `auxiliary` | same label name and values in both tools |
| Total Tokens, Tokens by Type, Token Usage by Type / Model, Cache hit ratio | `input` (uncached) + `output` + `cacheRead` + `cacheCreation`; cache ratio `cacheRead / (cacheRead + cacheCreation + input)` | the twin derives Claude Code's `input` from Hermes's whole-prompt count |
| Active Time | `cli` only: the turn's wall-clock | Hermes has no keyboard-time signal for `user` |
| Users, Top Users, Cost by effort | empty or one unlabelled row | `user.email`, `user.id`, `organization.id` and `effort` are Claude Code account attributes |
| Commits, Pull Requests, Lines Added / Removed, Tool Decisions, Edit Decisions by Language | empty | no Hermes counterpart. Hermes counts commits as `hermes.commit.count`, which the switch does not rename |

Leave the `organization` and `user` variables on *All*; Hermes does not send those labels.

:::info One-shot runs and `increase()`
Claude Code dashboards read counters with `increase()` or `rate()`, which need two samples of a series. A one-shot Hermes run (`hermes -z`, `hermes chat -q`) exports each series once and exits, so those panels read 0. The LGTM stack therefore starts Prometheus with `--enable-feature=created-timestamp-zero-ingestion`, which writes a 0 sample at each series' start. On another Prometheus (2.50+), enable the same flag. For Mimir, VictoriaMetrics or a hosted store, look for created-timestamp (zero-sample) ingestion. Or run Hermes as a long-lived process (the gateway, `hermes chat`), which exports every `flush_interval_ms` (60 s). `increase()` extrapolates, so a one-shot token count can read slightly above the exact value.
:::

## 3. A dashboard for two agents

The LGTM stack ships a second dashboard, **Agents: Hermes and Claude Code**, generated from `scripts/grafana/agents_dashboard.py`. The community dashboard cannot split by agent, and a third of its tiles are Claude Code-only.

![Agents: Hermes and Claude Code](/img/agents-hermes-claude-code.png)

It reads only the four shared metrics and the `service_name` label. Hermes is always blue and Claude Code always orange. Headline numbers are stat tiles; comparisons are tables. Time panels show the amount in each 5-minute bucket, not a rate. The `Agent` and `Model` variables scope every panel. Its cache-hit-ratio query is adapted from dashboard 25255.

## 4. Claude Code on the same Grafana

Point Claude Code at the LGTM collector. Its series carry `service_name="claude-code"`, Hermes's `service_name="hermes-agent"`:

```bash
CLAUDE_CODE_ENABLE_TELEMETRY=1 \
OTEL_METRICS_EXPORTER=otlp OTEL_LOGS_EXPORTER=otlp \
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf \
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
OTEL_METRIC_EXPORT_INTERVAL=10000 \
claude
```

Or put the same keys under `"env"` in Claude Code's user-level settings file; it ignores exporter variables in a project's settings. The collector also accepts gRPC on `4317`. No temporality setting is needed.

To check: Explore → Prometheus → `sum by (service_name, type) (claude_code_token_usage_tokens_total)` lists both agents with the same `type` values.

## 5. Other Claude Code dashboards

Anything built on Claude Code's metric names reads the compat instruments: [Anthropic's monitoring guide](https://github.com/anthropics/claude-code-monitoring-guide), the [ColeMurray/claude-code-otel](https://github.com/ColeMurray/claude-code-otel) dashboard (it pins `job="otel-collector"`: drop that matcher or set `service.name` to match), the Grafana Cloud *Claude Code* integration, and Datadog or Honeycomb boards on the dotted names. Dashboards that read Claude Code's **events** (`claude_code.api_request`, …) from Loki do not work: Hermes's log events keep their own names ([log events](/reference/log-events)).

The Prometheus names (`claude_code_token_usage_tokens_total`, …) are in the [metrics reference](/reference/metrics#claude-code-metric-name-compatibility).
