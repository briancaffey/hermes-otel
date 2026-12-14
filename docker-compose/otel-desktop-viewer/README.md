# otel-desktop-viewer (and otel-tui)

Two single-binary OTLP viewers for looking at a Hermes turn with nothing to set
up. Both are plain OTLP/HTTP receivers without auth, so the plugin uses
`type: otlp`.

| | [otel-desktop-viewer](https://github.com/CtrlSpice/otel-desktop-viewer) | [otel-tui](https://github.com/ymtdzzz/otel-tui) |
|---|---|---|
| What | browser UI on an embedded DuckDB, JSON-RPC read API | terminal UI, in memory, no read API |
| In this folder | `docker-compose.yaml` (one container) | a `docker run` line below; needs a terminal attached |
| Image | `ghcr.io/ctrlspice/otel-desktop-viewer:v0.9.1` | `ymtdzzz/otel-tui:v0.7.5` (144 MB, ~30 MB resident) |
| Verified | v0.9.1 (2026-12-14) | 0.7.5 (2026-09-12) |
| Signals | traces, metrics, logs | traces, metrics, logs |
| Licence | Apache-2.0 | Apache-2.0 |

## otel-desktop-viewer

### Start / stop
```bash
docker compose -f docker-compose/otel-desktop-viewer/docker-compose.yaml up -d
docker compose -f docker-compose/otel-desktop-viewer/docker-compose.yaml down      # data stays in the volume
docker compose -f docker-compose/otel-desktop-viewer/docker-compose.yaml down -v   # and wipe it
```
UI: http://localhost:3070 (no login), ready about a second after start. The
image has no shell or curl; check from the host:
`curl -s -o /dev/null -w '%{http_code}' http://localhost:3070/` → `200`.

Ports (host side; `ODV_PORT` / `ODV_OTLP_PORT` change them): **3070** UI and
`POST /rpc` (upstream 8000), **4428** OTLP/HTTP (upstream 4318). The compose
file passes `--db` so the DuckDB file lives in a named volume and survives
restarts (the image's own CMD is in memory); `--db-max-size` is the upstream
default, 2 GB.

### Point hermes-otel at it
```yaml
backends:
  - type: otlp
    name: otel-desktop-viewer
    endpoint: http://localhost:4428/v1/traces
    metrics: true
    logs: true
logs:
  capture: true   # send Python log lines as OTel logs too
```
Give the full `/v1/traces` URL; the plugin derives `/v1/metrics` and
`/v1/logs`. The startup banner reads
`✓ otel-desktop-viewer at http://localhost:4428/v1/traces`; with
`HERMES_OTEL_DEBUG=true` the plugin's `debug.log` shows
`export otel-desktop-viewer: N span(s) -> SUCCESS`, and the same for logs.

### Verify (JSON-RPC 2.0 at `POST /rpc`)
`getStats` counts everything; `query` runs read-only DuckDB SQL:
```bash
curl -s -X POST http://localhost:3070/rpc -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getStats","params":{}}'
curl -s -X POST http://localhost:3070/rpc -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"query","params":{"sql":"select name, kind, status_code from spans limit 20","limit":20}}'
```
`rpc.discover` lists every method (`searchTraceSummaries`, `getTraceView`, …).
In SQL, `trace_id` is a UUID and span ids are integers
(`printf('%016x', span_id)` gives the hex id); read attributes with
`variant_extract(attributes, '<key>')`.

Verified 2026-12-14 (v0.9.1, hermes-otel 2.0 unreleased branch): four turns on
two models stored 4 traces of 28 spans, 148 log records (43 with a trace id)
and 17 metric names (241 data points); the 2.0 span tree, kinds, status and
chat-span tokens read back over `query` equal the plugin's local record.

### Caveats
- **v0.9 replaced the v0.5 read API.** `searchTraces` and `searchSpans` are
  gone (`method not found`, or named parameters refused); use `query` or
  `searchTraceSummaries` / `getTraceView`.
- Logs emitted outside a turn (plugin start-up, shutdown) carry no trace id.
- The on-disk schema changes between releases: wipe the volume (`down -v`)
  when you change the image tag.
- Ports 3070 and 4428 collide with nothing else in this directory.

## otel-tui (no compose file)

otel-tui is a terminal program. In Docker it needs a TTY **and** an open stdin,
and you watch it with `docker attach`, so this folder gives a `docker run`
line instead of a compose service. The image has no ENTRYPOINT; the binary is
`/otel-tui`, default `--host 0.0.0.0 --http 4318 --grpc 4317`.
```bash
docker run -d -i -t --name hermes-otel-otel-tui -p 4438:4318 ymtdzzz/otel-tui:v0.7.5
docker attach --sig-proxy=false hermes-otel-otel-tui      # detach: Ctrl-p Ctrl-q
docker rm -f hermes-otel-otel-tui
```
Or natively: `brew install ymtdzzz/tap/otel-tui`, then `otel-tui` (ports 4317
and 4318, so stop Jaeger, LGTM or anything else on 4318 first; `--http 4438`
moves it). Point the plugin at `http://localhost:4438/v1/traces` with
`type: otlp`, `metrics: true`, `logs: true` as above.

The Traces tab lists one row per trace with the root span's name; Enter opens
the timeline with every span and the selected span's attributes (`gen_ai.*`,
`hermes.*`). Captured on 2026-10-11 with 0.7.5 and hermes-otel 1.x, so the
span names are the 1.x ones (`agent`, `llm.<model>`, `api.<model>`,
`tool.<name>`); a 2.0 trace shows `invoke_agent hermes.session` at the root:
```
│┌──────────────────────────────┬──────────────────────────────────────────────────────┐│
││            Spans             │0──────586ms──────1s──────1s──────2s────────────────  ││
│├──────────────────────────────┼──────────────────────────────────────────────────────┤│
││▼agent 2.933087s              │▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒││
││└▼llm.nvidia/nemotron-3-super-│▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒ ││
││ └ api.nvidia/nemotron-3-super│▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒                              ││
││ └ tool.terminal 880.474ms    │                        ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒             ││
││ └ api.nvidia/nemotron-3-super│                                         ▒▒▒▒▒▒▒▒▒▒▒▒ ││
```

Caveats:
- Memory only, with fixed caps (1000 spans per service, 1000 logs, 3000
  metrics); everything is gone when the container stops.
- The Metrics tab shows **one row per metric per export batch**, not per
  series: after one 1.x turn the 13 metric names appeared three times.
- Log records from outside a turn show `N/A` as the trace id.
- A trace with an error span is marked `[!]` in the list.
- Optional bearer auth: set `AUTH_TOKEN` in the container and the same value
  under `headers: {Authorization: Bearer …}` on the plugin entry.
- Only one process owns the pseudo-terminal: run it once, `attach` from any
  terminal. Export to a stopped otel-tui fails with `ConnectionError` in
  `debug.log`; the other backends keep receiving.
