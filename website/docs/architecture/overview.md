---
sidebar_position: 6
title: "Overview"
description: "How the plugin is wired up end to end — hook registration, tracer init, span lifecycle, span export."
---

# Architecture overview

What happens from Hermes start-up to a span arriving at a destination. This page is for contributors.

## 1. Registration

Hermes loads the plugin and calls `register(ctx)` in `hermes_otel/__init__.py`:

```python
# hermes_otel/__init__.py (simplified)
def register(ctx):
    from . import hooks
    from .debug_utils import debug_log
    from .tracer import get_tracer

    tracer = get_tracer()
    tracer.init()                 # reads config, resolves backends, builds the pipeline
    if not tracer.is_enabled:
        return                     # enabled: false → register nothing

    for hook_name, callback in hooks.HOOKS:
        try:
            ctx.register_hook(hook_name, callback)
        except Exception:
            debug_log(f"{hook_name} hook unavailable")
```

`hooks.HOOKS` lists every hook that `plugin.yaml` declares. A hook the running Hermes does not know is skipped; the others still register.

## 2. Tracer init

`tracer.init()` reads [`hermes_otel.yaml`](/configuration/yaml) and the `HERMES_OTEL_*` variables, resolves the backends (`backends.py`) and calls `pipeline.build_pipeline()`:

```text
for each backend:
  SpanExporter (OTLP/HTTP, or OTLP/gRPC with protocol: grpc)
  → BatchSpanProcessor (bounded queue + worker thread)
all processors → one TracerProvider
```

Each backend has its own processor, so one slow backend does not delay the others. The local store is one more processor. After the build, a background thread probes every backend endpoint and logs whether it is reachable (`probe_backends`, on by default): an `http(s)` endpoint gets one empty unauthenticated `POST` to its OTLP path, so a server that answers only 404/405 on that path is reported as misconfigured rather than reachable; a gRPC target (`host:port`) gets one TCP connect. The probe never delays an export.

## 3. Hooks to spans

| Hook | What happens |
|---|---|
| `on_session_start` | Start the `invoke_agent hermes.session` root and `hermes.turn` under it |
| `pre_llm_call` | Set the user message on `hermes.turn` (on a later turn, start the session span and turn first) |
| `pre_api_request` | For a new `api_request_id`, end the open `hermes.logical_llm_call` and start the next; then start `chat <model>` under it |
| `post_api_request` | Set token counts on `chat` and end it |
| `pre_tool_call` | End the idle logical call; start `execute_tool <name>` under the turn |
| `post_tool_call` | Set result and outcome; end the `execute_tool` span |
| `post_llm_call` | Set the final answer on `hermes.turn` |
| `on_session_end` | Set the turn summary and usage; end the logical call, the turn and the session span; flush |

`tracer.py` starts and ends spans. `SpanTracker` (`span_tracker.py`) holds the open spans and a parent stack per session, so hooks from several sessions can interleave. The other hooks are on the [span hierarchy](/architecture/span-hierarchy) page.

## 4. Export

`span.end()` only puts the span on each processor's queue. Each worker thread wakes every `span_batch_schedule_delay_ms` (default 1000) and sends a batch to its endpoint. A slow backend fills only its own queue; the agent does not wait.

## 5. Shutdown

- **Normal turn end.** With `force_flush_on_session_end: true` (default), a background thread flushes each span queue (500 ms per backend), then metrics and logs. The turn waits up to `force_flush_wait_ms` (default 1500). An exit handler flushes what is left when the process exits.
- **Hard crash.** No flush runs. Spans still in the queues are lost, up to `span_batch_schedule_delay_ms` worth.

## File map

Paths are relative to `hermes_otel/`.

| File | Role |
|---|---|
| `__init__.py` | `register(ctx)`: starts the tracer and registers `hooks.HOOKS` |
| `plugin.yaml`, `requirements.txt`, `after-install.md` | Hermes manifest, runtime dependencies, post-install note |
| `tracer.py` | One tracer per Hermes home: `init()`, the `Pipeline`, `record_metric`, `get_tracer()` |
| `pipeline.py` | `build_pipeline()`: Resource, span processors, metric readers, logs pipeline; `force_flush()`, `shutdown()` |
| `pipeline_env.py` | OTLP endpoint and header environment, host platform, token-usage attribute filter |
| `otlp_transport.py` | OTLP exporters (HTTP or gRPC) and TLS / mTLS files |
| `flush.py` | `Flusher`: the background turn-end flush |
| `probe.py` | The reachability probe |
| `plugin_config.py` | Every config field with its default, env var, bounds and doc |
| `backend_config.py` | The `backends:` list: one `BackendConfig` per destination |
| `backend_specs.py` | One `BackendSpec` per backend type: signals, presets, env opt-in, adapter |
| `backends.py` | Resolves configs or env vars into endpoints and headers |
| `modes.py` | The read and write mode rules |
| `relay_config.py` | Reads NeMo Relay's endpoints as read-only destinations (`relay_config`) |
| `settings_report.py` | The Settings and About reports: effective values and their sources |
| `headers_helper.py` | Runs a command that prints headers for short-lived tokens |
| `mcp_config.py` | Builds an `opentelemetry-mcp` config from the backends |
| `span_names.py` | The span names |
| `hooks/` | One module per hook family; `HOOKS` in `__init__.py` |
| `span_tracker.py` | Open spans, parent stacks, orphan sweep, `end_all` |
| `session_state.py` | State kept between hooks for each session: token and cost totals, first input, last output, the tools and model calls of the turn |
| `semconv.py` | Every attribute name and event name; source of the reference tables |
| `redaction.py` | `redact_text`: Hermes' redactor inside Hermes, a built-in set otherwise |
| `instruments.py` | The metric instrument table, Views, temporality |
| `host_bridge.py`, `host_metrics.py`, `gpu_probe.py` | Host CPU and GPU sampling |
| `log_handler.py` | The logs pipeline: Python `logging` → OTel log records |
| `log_events.py` | The structured events the hooks emit |
| `severity.py` | Log levels and OTel severity numbers |
| `local_store.py`, `local_store_registry.py` | The [local store](/configuration/local-store) (SQLite) and which one a process uses |
| `local_summary.py` | Trace totals over stored spans |
| `buckets.py` | Time-bucket aggregation |
| `query_cli.py`, `query_sources.py`, `query_render.py` | The query CLI behind the `observability` skill |
| `skills/observability/` | The skill: `SKILL.md` and `scripts/otel.py` |
| `dashboard/` | FastAPI routes (`plugin_api.py`, `local_api.py`) and the built UI bundle |
| `dashboard/backends/` | One read adapter per backend type and shared helpers |
| `desktop/` | The built Hermes Desktop bundle |
| `helpers.py`, `coerce.py` | Text and value helpers |
| `hermes_home.py` | Which Hermes home and profile this plugin instance serves |
| `debug_utils.py` | The debug log `$HERMES_HOME/plugins/hermes_otel/debug.log` |
| `testing.py` | Test helpers: `reset_state`, `build_inmemory_plugin`, … |
