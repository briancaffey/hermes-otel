---
sidebar_position: 4
title: "Read and write modes"
description: "Export to a destination, read from it, or both: the mode key at the top level, per backend, per signal and for the local store."
---

# Read and write modes

Each destination has a **mode**. A destination is the [local store](/configuration/local-store) or one entry in `backends:`.

| Mode | The plugin exports to it | The Desktop page, the dashboard tab, `otel.py` and the MCP query config read from it |
|---|---|---|
| `read_write` (default) | yes | yes, where a read adapter exists |
| `write_only` | yes | no |
| `read_only` | no | yes, where a read adapter exists |
| `off` | no | no |

"Write" means the plugin exports that signal to that destination. "Read" means a reader may list and query it. Only types with a query adapter can be read; see [which backends the views can query](/reference/query-api#which-backends-can-the-views-query) for the signals each one serves.

In Desktop the source picker lists only readable destinations, and an entry that is not `read_write` carries its mode:

![The source picker: the local store, a read-write Phoenix and a read-only Phoenix entry](/img/desktop/source-picker.png)

## Where to set it

```yaml
mode: read_write              # the default for every destination (HERMES_OTEL_MODE)

local_store:
  mode: read_only             # open the existing file for the UI, write nothing

backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
    mode: write_only          # this entry's own mode
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    traces: read_only         # per signal: read_write, write_only, read_only or off
    metrics: write_only
    logs: off                 # or false: neither exported nor read
```

Precedence, highest first: an entry's per-signal value, the entry's `mode`, the top-level `mode`. `signals: {traces: read_only, metrics: write_only}` is the same per-signal switch written as one mapping.

Booleans read the way they look, wherever a mode is accepted (the top level, `local_store.mode`, an entry's `mode`, a signal key). `false`, and YAML's bare `off`, is `off`: neither exported nor read. `true`, and bare `on`, keeps the mode that would apply anyway (at the top level, `read_write`). So `traces: false` no longer means a query-only entry as it did in 1.x; write `mode: read_only` (or `traces: read_only`) for that. A signal the backend type does not accept by default (`logs` on most types) is exported only when the entry names it with `true` or a writing mode.

## When nothing is written

When every destination is `read_only` or `off`, the plugin builds no export pipeline and registers no hooks: no spans, no metric instruments, no log handler. The Dashboard, the Desktop page and the query CLI still read. The startup log says `nothing to write (every destination is read_only or off)`.

## Three configurations

**The plugin writes and reads** (the default; nothing to set):

```yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
```

**NeMo Relay writes, the plugin reads.** Hermes' native telemetry exports the traces; hermes-otel is installed only for its Dashboard and Desktop pages. Name the service Relay writes under, so the reader finds its traces:

```yaml
mode: read_only
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
    project_name: cmp-nemo-relay     # Relay's openinference.project.name
    service_name: nemo-relay-arm     # Relay's service_name
```

Relay puts no model, token total, prompt or answer on its root span: the root's input and output are scope JSON (`{"cwd": …}`, `{}`). The reader takes all four from the trace's model calls (`llm.model_name`, `llm.token_count.*`, their `input.value` and `output.value`), so a Relay trace lists like one hermes-otel wrote:

![Relay-written traces in a read-only Phoenix entry, read through the plugin in Hermes Desktop](/img/desktop/relay-read.png)

`relay_config: true` adds Relay's own exporters as `read_only` entries instead; see [Relay and hermes-otel side by side](/guides/nemo-relay#configuring-backends-relay-and-hermes-otel-side-by-side).

**The plugin writes only**, with no reading at all (for a host without the Dashboard):

```yaml
mode: write_only
backends:
  - type: otlp
    endpoint: http://collector:4318/v1/traces
```
