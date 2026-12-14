---
sidebar_position: 4
title: "Read and write modes"
description: "Export to a destination, read from it, or both: the mode key at the top level, per backend, per signal and for the local store."
---

# Read and write modes

Each destination has a **mode**. A destination is the [local store](/configuration/local-store) or one entry in `backends:`. "Write" means the plugin exports a signal there. "Read" means Hermes Desktop, the web dashboard (deprecated by Hermes), `otel.py` and the MCP query config may read it.

| Mode | Written | Read |
|---|---|---|
| `read_write` (default) | yes | yes, if a read adapter exists |
| `write_only` | yes | no |
| `read_only` | no | yes, if a read adapter exists |
| `off` | no | no |

Only backend types with a query adapter can be read. See [which backends the views can query](/reference/query-api#which-backends-can-the-views-query).

The Desktop source picker lists only readable destinations. An entry that is not `read_write` shows its mode:

![The source picker: the local store, a read-write Phoenix and a read-only Phoenix entry](/img/desktop/source-picker.png)

## Where to set it

```yaml
mode: read_write              # default for every destination (HERMES_OTEL_MODE)

local_store:
  mode: read_only             # read the existing file, write nothing

backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
    mode: write_only          # this entry's mode
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    traces: read_only         # per signal: read_write, write_only, read_only or off
    metrics: write_only
    logs: off                 # or false: neither written nor read
```

The most specific value wins: an entry's per-signal value, then the entry's `mode`, then the top-level `mode`. `signals: {traces: read_only, metrics: write_only}` is the same per-signal switch as one mapping.

### Booleans

A boolean works wherever a mode is accepted: the top level, `local_store.mode`, an entry's `mode`, a signal key.

| Value | Means |
|---|---|
| `false`, or bare `off` in YAML | `off`: neither written nor read |
| `true`, or bare `on` in YAML | Keep the mode that applies anyway (`read_write` at the top level) |

So `traces: false` turns traces off. For a query-only entry, write `mode: read_only` or `traces: read_only`.

A signal the backend type does not accept by default (`logs` on most types) is written only when the entry names it with `true` or a writing mode.

## When nothing is written

When every destination is `read_only` or `off`, the plugin builds no export pipeline and registers no hooks. It creates no spans, no metric instruments and no log handler. The readers still work. The startup log says `nothing to write (every destination is read_only or off)`.

## Three common setups

**The plugin writes and reads.** This is the default:

```yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
```

**NeMo Relay writes, the plugin reads.** Relay exports the traces. hermes-otel is installed only to read them in Hermes Desktop. Name the project and service Relay writes under:

```yaml
mode: read_only
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
    project_name: cmp-nemo-relay     # Relay's openinference.project.name
    service_name: nemo-relay-arm     # Relay's service_name
```

Relay's root span has no model, token total, prompt or answer. The reader takes them from the trace's model calls (`llm.model_name`, `llm.token_count.*`, `input.value`, `output.value`). A Relay trace then lists like one hermes-otel wrote:

![Relay-written traces in a read-only Phoenix entry, read through the plugin in Hermes Desktop](/img/desktop/relay-read.png)

To add Relay's own exporters as `read_only` entries automatically, set `relay_config: true`. See [Relay and hermes-otel side by side](/guides/nemo-relay#configuring-backends-relay-and-hermes-otel-side-by-side).

**The plugin writes only.** Use this on a host with no reader:

```yaml
mode: write_only
backends:
  - type: otlp
    endpoint: http://collector:4318/v1/traces
```
