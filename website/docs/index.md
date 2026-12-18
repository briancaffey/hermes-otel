---
slug: /
sidebar_position: 1
title: "hermes-otel"
description: "OpenTelemetry plugin for Hermes Agent — automatically export LLM traces, tool calls, token metrics and logs to Phoenix, Langfuse, LangSmith, SigNoz, Jaeger, Zipkin, GreptimeDB, ClickStack, the VictoriaMetrics family, the Aspire Dashboard, Gigapipe, Agenta, Grafana Tempo and LGTM, Uptrace, OpenObserve, Parseable, Honeycomb, W&B Weave, Elastic, OpenLIT, MLflow, Comet Opik, Laminar, LangWatch, Latitude, or any OTLP collector."
hide_table_of_contents: true
displayed_sidebar: docs
---

import Link from '@docusaurus/Link';

<div className="hero--otel">
  <div className="container">
    <h1 className="hero__title--otel">OpenTelemetry for Hermes Agent</h1>
    <p className="hero__subtitle--otel">
      A Hermes Agent plugin that records every turn as OpenTelemetry traces, metrics and logs. It keeps them in a local store for Hermes Desktop and sends them to any of 26 backend types or any OTLP collector.
    </p>
    <div className="hero__ctas">
      <Link className="hero__cta hero__cta--primary" to="/getting-started/quickstart">Quickstart →</Link>
      <Link className="hero__cta hero__cta--secondary" to="/backends/overview">Browse backends</Link>
    </div>
    <div className="hero__code-block">
      <span className="prompt">$ </span><span className="cmd">hermes plugins install hermes_otel</span>
    </div>
  </div>
</div>

## See it in Hermes Desktop

The plugin adds an **OpenTelemetry** page to Hermes Desktop: live turns, trace search with a span waterfall, sessions, metrics, logs and the settings in force. It reads the local store, so no backend is needed. See [Hermes Desktop](/desktop).

![A 35-span trace in Hermes Desktop: a turn that delegated to two sub-agents](/img/desktop/trace-fullscreen.png)

## What it does

- **One span tree per turn.** Every Hermes lifecycle hook becomes a span in a tree that matches NVIDIA NeMo Relay's export for Hermes, so the plugin and Relay can run together ([the span tree](/architecture/span-hierarchy), [NeMo Relay](/guides/nemo-relay)).
- **Attributes for every backend.** Each span carries both the OTel GenAI names (`gen_ai.*`) and the OpenInference names (`llm.*`), so Langfuse, Phoenix and generic OTel tools all read it ([attributes](/architecture/attributes)).
- **A turn summary.** The turn span holds tool count, tool names, skills, API calls, tokens and final status, so a dashboard needs no join ([turn summary](/architecture/turn-summary)).
- **Several destinations.** The local store and any number of backends receive the same data, each with its own queue. Each destination has a [mode](/configuration/read-write-modes): read, write or both.
- **No blocking.** Ending a span is a queue push. A slow backend never delays the agent ([batch export](/configuration/batch-export)).
- **You choose the content.** `content_capture` is `full`, `preview` or `off`. Secrets are redacted before export ([privacy](/configuration/privacy)).
- **Metrics and logs.** Token, cost, tool, session and error metrics ([metrics](/reference/metrics)), Hermes's own log lines and structured events ([logs](/configuration/logs)).

## Supported backends

<div className="backend-grid">
  <Link className="backend-card" to="/backends/phoenix">
    <div className="backend-card__name">Phoenix</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/langfuse">
    <div className="backend-card__name">Langfuse</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/langsmith">
    <div className="backend-card__name">LangSmith</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/signoz">
    <div className="backend-card__name">SigNoz</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/jaeger">
    <div className="backend-card__name">Jaeger</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/zipkin">
    <div className="backend-card__name">Zipkin</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/greptime">
    <div className="backend-card__name">GreptimeDB</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/clickstack">
    <div className="backend-card__name">ClickStack</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/victoria">
    <div className="backend-card__name">VictoriaMetrics family</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/aspire">
    <div className="backend-card__name">Aspire Dashboard</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/gigapipe">
    <div className="backend-card__name">Gigapipe (qryn)</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/agenta">
    <div className="backend-card__name">Agenta</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/tempo">
    <div className="backend-card__name">Grafana Tempo</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/lgtm">
    <div className="backend-card__name">Grafana LGTM</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/uptrace">
    <div className="backend-card__name">Uptrace</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/openobserve">
    <div className="backend-card__name">OpenObserve</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/parseable">
    <div className="backend-card__name">Parseable</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/honeycomb">
    <div className="backend-card__name">Honeycomb</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/weave">
    <div className="backend-card__name">W&amp;B Weave</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/elastic">
    <div className="backend-card__name">Elastic</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/openlit">
    <div className="backend-card__name">OpenLIT</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/mlflow">
    <div className="backend-card__name">MLflow</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/opik">
    <div className="backend-card__name">Comet Opik</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/laminar">
    <div className="backend-card__name">Laminar</div>
    <div className="backend-card__desc">Traces, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/langwatch">
    <div className="backend-card__name">LangWatch</div>
    <div className="backend-card__desc">Traces, metrics, logs.</div>
  </Link>
  <Link className="backend-card" to="/backends/latitude">
    <div className="backend-card__name">Latitude</div>
    <div className="backend-card__desc">Traces.</div>
  </Link>
  <Link className="backend-card" to="/backends/otlp">
    <div className="backend-card__name">Generic OTLP</div>
    <div className="backend-card__desc">Any OTLP collector, HTTP or gRPC.</div>
  </Link>
  <Link className="backend-card" to="/backends/multi-backend">
    <div className="backend-card__name">Multi-backend</div>
    <div className="backend-card__desc">Several backends at once.</div>
  </Link>
</div>

## Hermes's own telemetry

Hermes core exports content-free [gateway monitoring](https://hermes-agent.nousresearch.com/docs/developer-guide/gateway-monitoring) over OTLP and bundles a Langfuse-only plugin. hermes-otel works beside both.

| | Gateway monitoring (core) | Bundled Langfuse plugin | hermes-otel |
|---|---|---|---|
| Scope | Gateway and cron health, no content | Per-run traces | Per-run traces, metrics and logs |
| Backends | Any OTLP receiver | Langfuse | 26 backend types plus generic OTLP, several at once |

## Where to go next

| | |
|---|---|
| [Quickstart](/getting-started/quickstart) | First trace in Hermes Desktop, then in Phoenix |
| [Installation](/getting-started/installation) | Catalog, repository and pip installs; upgrades |
| [The span tree](/architecture/span-hierarchy) | What each span is and what it carries |
| [Local store](/configuration/local-store) and [modes](/configuration/read-write-modes) | Where the data goes and what is read back |
| [Backends](/backends/overview) | Pick a backend |
| [NeMo Relay](/guides/nemo-relay) and [Migrating to 2.0](/guides/migrating-to-2) | Relay parity and the 1.x to 2.0 changes |
| [Configuration](/configuration/overview) and [Reference](/reference/config-schema) | Every setting, variable, attribute and metric |
