# Local backends for hermes-otel

Start any OTLP backend the plugin supports, send a real Hermes turn into it,
look at the result, tear it down. One self-contained folder per backend:

```
docker-compose/
├── README.md                 ← this manual
├── QUIRKS.md                 ← what each backend does differently, and the treatment
├── all.sh                    ← up / down / nuke / status / list across folders
└── <backend>/
    ├── docker-compose.yaml   ← the stack; header comment = usage + ports + plugin snippet
    ├── README.md             ← why pick it, start/stop, login, verify, caveats
    └── …                     ← vendored upstream config files, unchanged
```

Compose names the project after the folder, so no `-p` flag is needed:

```bash
docker compose -f docker-compose/<backend>/docker-compose.yaml up -d
docker compose -f docker-compose/<backend>/docker-compose.yaml down        # stop, keep data
docker compose -f docker-compose/<backend>/docker-compose.yaml down -v     # stop, delete data
docker-compose/all.sh up phoenix openobserve        # several at once
docker-compose/all.sh status                        # what is running
```

## Which backend?

What each backend takes, what the plugin can read back (what `mode: read_only`
can use), and when it was last checked on 2.0. The per-backend pages and the
full comparison are on the [docs site overview](https://briancaffey.github.io/hermes-otel/backends/overview).
Pinned image versions are in each folder's README and compose file. `otlp`
means the generic type, with the headers shown in the folder README.

| Backend | Containers | UI | Signals accepted | Read back | `type:` | Checked on 2.0 |
|---|---|---|---|---|---|---|
| [Phoenix](phoenix/) | 1 | :6006 | traces | traces | `phoenix` | 2026-12-14 |
| [OpenObserve](openobserve/) | 1 | :5080 | traces, metrics, logs | traces, metrics, logs | `openobserve` | 2026-12-14 |
| [Grafana LGTM](lgtm/) | 1 | :3000 | traces, metrics, logs | traces, metrics, logs | `lgtm` | 2026-12-14 |
| [Jaeger v1](jaeger/) | 1 | :16686 | traces | traces | `jaeger` | 2026-12-14 |
| [Jaeger v2](jaeger-v2/) | 1 | :16696 | traces | traces | `jaeger` | 2026-12-14 |
| [Zipkin](zipkin/) | 1 | :9411 | traces | traces | `zipkin` | 2026-12-14 |
| [Tempo](tempo/) | 2 | :3020 | traces | traces (metrics and logs with `prometheus_url` / `loki_url`) | `tempo` | 2026-12-14 |
| [Aspire Dashboard](aspire/) | 1 | :18888 | traces, metrics, logs | traces, logs | `aspire` | 2026-12-14 |
| [VictoriaMetrics family](victoria/) | 3 | :10428 / :9428 / :8428 (vmui) | traces; metrics and logs when their endpoints are set | traces; metrics and logs when the entry names those stores | `victoria` | 2026-12-14 |
| [GreptimeDB](greptime/) | 1 | :4398 | traces, metrics, logs | traces, metrics, logs | `greptime` | 2026-12-14 |
| [ClickStack](clickstack/) | 1 | :3050 | traces, metrics, logs | traces, metrics, logs | `clickstack` | 2026-12-14 |
| [Gigapipe](gigapipe/) | 2 | :3110 | traces, metrics (cumulative only), logs | traces, metrics, logs | `gigapipe` | 2026-12-14 |
| [Agenta](agenta/) | 11 | :3060 | traces | traces | `agenta` | 2026-12-14 |
| [Langfuse](langfuse/) 3 / 4 | 6 | :3000 | traces | traces | `langfuse` | 2026-12-14 (v3; v4 not yet) |
| [SigNoz](signoz/) | 4 (+2 one-shot jobs) | :3301 | traces, metrics, logs | traces, metrics, logs | `signoz` | 2026-12-14 |
| [Uptrace](uptrace/) | 4 | :14318 | traces, metrics, logs | traces, metrics, logs | `uptrace` | 2026-12-14 |
| [Elastic](elastic/) | 3 | :15602 | traces, metrics, logs | no | `elastic` | not yet |
| [Parseable OSS](parseable/) | 2 | :8010 | traces, metrics, logs | no | `otlp` into its Collector (`parseable` is for Cloud) | 2026-12-14 |
| [OpenLIT](openlit/) | 2 | :3010 | traces, metrics, logs | no | `openlit` | 2026-12-14 |
| [MLflow](mlflow/) | 1 | :5001 | traces | no | `mlflow` | 2026-12-14 |
| [Comet Opik](opik/) | 7 | :5173 | traces | no | `opik` | 2026-12-14 |
| [Laminar](laminar/) | 5 | :5667 | traces, logs | no | `laminar` | not yet |
| [LangWatch](langwatch/) | 5 | :5560 | traces, metrics, logs | no | `langwatch` | tried 2026-12-14, nothing read back (key script broken on 3.35.0) |
| [Latitude](latitude/) | 13 | :3000 | traces | no | `latitude` | not yet (~15 GB of images) |
| [Langtrace](langtrace/) | 3 | :3040 | traces (string and int attributes only) | no | `otlp` | not yet |
| [Sigiro](sigiro/) | 1 | SQL :9999 | traces, metrics, logs | no | `otlp` | 2026-12-14 |
| [Maple Local](maple/) | 1 | :4388 | traces, metrics, logs | no | `otlp` | 2026-12-14 |
| [OpenTelemetry Collector](collector/) | 1 | logs / :13133 | traces, metrics, logs | no | `otlp` | 2026-12-14 |
| [otel-desktop-viewer](otel-desktop-viewer/) | 1 | :3070 | traces, metrics, logs | no | `otlp` | 2026-12-14 (otel-tui not yet) |

Quick picks: Phoenix to see an LLM trace in 10 seconds; OpenObserve for all
three signals in one container with no port conflicts; LGTM for Grafana;
the Collector when the destination needs signed auth (Azure Monitor, AWS,
Google Cloud) or to print the raw export. Sigiro is a closed-source binary,
Maple is source-available (FSL-1.1), Langtrace is AGPL and unmaintained.

Not here: **AgentOps** builds from source, needs the Supabase CLI and a JWT
exchange the plugin cannot do; **Monocle** is an SDK, not a server;
**Helicone / Lunary** have no OTLP ingest. Logfire, New Relic, Datadog, Azure
Monitor, Honeycomb, W&B Weave, LangSmith and telemetry.dev are SaaS.

## The loop: start, send a turn, look, tear down

1. **Start** the stack and wait for its health. The folder README says how long
   (10 s for Phoenix, about 1 min for Opik, about 5 min for LangWatch).
2. **Point the plugin at it.** Copy the folder README's `backends:` snippet
   into `$HERMES_HOME/hermes_otel.yaml`. Use a distinct `project_name` per
   experiment. Several backends can be listed; each gets its own export queue.
3. **Run a turn.** `hermes chat -Q --yolo -q "list the files here, then read README.md"`
   produces the `invoke_agent hermes.session` root, `hermes.turn`, a
   `hermes.logical_llm_call` and a `chat` span per model step, and two
   `execute_tool` spans. Use a fast, cheap model. `hermes -z` (one-shot) works
   too, logs included.
4. **Read the plugin's debug log first.** With `HERMES_OTEL_DEBUG=true` in the
   home's `.env`, `$HERMES_HOME/plugins/hermes_otel/debug.log` has one line per
   export: `export <name>: 3 span(s) -> SUCCESS` / `-> FAILURE (…)`. Metric
   export failures show as `[sdk] … Exception while exporting metrics`.
5. **Query the backend** with the `Verify` command in its README. Lags: Tempo
   search 20-30 s, Langfuse 10-20 s; Prometheus-style stores go stale 5 min
   after the process exits.
6. **Tear down** with `down -v`, and `docker rmi` the images when you are done
   with that backend (see *Disk and memory*).

Use a scratch `HERMES_HOME`: copy your `.env`, symlink `plugins/hermes_otel` to
the repo checkout, write a minimal `config.yaml` with a fast model, and run
`hermes plugins enable hermes_otel` once. The first turn in a fresh home builds
its own venv (1-2 min).

## Ports

Every published host port. Rules for a new stack: OTLP/HTTP on `43x8` (gRPC
on `43x7`), UIs that upstream puts on 3000 move to `30x0`, everything else
keeps upstream's port unless it collides. Stacks that share 4318 or 3000
cannot run together.

| Port | Folder | What |
|---|---|---|
| 3000 | langfuse, lgtm, latitude | Langfuse UI / Grafana / Latitude web — one at a time |
| 3001, 3002 | latitude | API, OTLP ingest |
| 3010 | openlit | UI |
| 3020 | tempo | Grafana |
| 3040 | langtrace | UI + `/api/trace` ingest |
| 3050 | clickstack | HyperDX UI (upstream 8080) |
| 3060 | agenta | nginx front door: UI, `/api`, OTLP at `/api/otlp/v1/traces` (upstream 80) |
| 3070 | otel-desktop-viewer | UI + JSON-RPC `POST /rpc` (upstream 8000) |
| 3100, 3200 | lgtm | Loki, Tempo |
| 3110 | gigapipe | OTLP + Tempo/Prometheus/Loki APIs + UI (upstream 3100) |
| 3210 | tempo | Tempo API |
| 3301 | signoz | UI |
| 4317 | lgtm | OTLP gRPC |
| 4318 | lgtm, jaeger | OTLP HTTP — one at a time |
| 4327, 4328 | signoz | OTLP gRPC / HTTP |
| 4337, 4338 | openlit | OTLP gRPC / HTTP |
| 4348 | parseable | collector OTLP/HTTP |
| 4358 | tempo | OTLP/HTTP |
| 4368 | jaeger-v2 | OTLP/HTTP |
| 4377, 4378 | sigiro | OTLP gRPC / HTTP |
| 4388 | maple | UI + OTLP/HTTP |
| 4398 | greptime | HTTP: OTLP (/v1/otlp), SQL, PromQL, Jaeger API, dashboard (upstream 4000) |
| 4407, 4408 | clickstack | OTLP gRPC / HTTP (upstream 4317 / 4318) |
| 4418 | aspire | OTLP/HTTP (upstream 18890) |
| 4428 | otel-desktop-viewer | OTLP/HTTP |
| 4438 | otel-tui | OTLP/HTTP (`docker run`, no compose file) |
| 4448 | collector | OTLP/HTTP into the generic Collector (`COLLECTOR_TARGET`) |
| 5001 | mlflow | UI + OTLP/HTTP |
| 5080, 5081 | openobserve | UI + OTLP/HTTP, OTLP/gRPC |
| 5173 | opik | UI + API |
| 5432 | uptrace | Postgres |
| 5560 | langwatch | UI + API |
| 5667 | laminar | UI |
| 6006 | phoenix | UI + OTLP/HTTP |
| 8010 | parseable | UI + API |
| 8025 | latitude | Mailpit |
| 8100, 8101 | laminar | app-server HTTP / gRPC |
| 8123, 9000 | uptrace | ClickHouse |
| 8124 | clickstack | ClickHouse HTTP (upstream 8123; user api/api from the host) |
| 8428 | victoria | VictoriaMetrics: OTLP, Prometheus API, vmui |
| 9428 | victoria | VictoriaLogs: OTLP, LogsQL, vmui |
| 10428 | victoria | VictoriaTraces: OTLP, Jaeger API, vmui |
| 9090 | lgtm | Prometheus |
| 9411 | zipkin | UI + API v2 + OTLP/HTTP (one port) |
| 13133 | collector | `health_check` extension |
| 9999 | sigiro | SQL query API |
| 14317, 14318 | uptrace | OTLP gRPC / UI + OTLP HTTP |
| 14319 | elastic | EDOT Collector OTLP/HTTP |
| 15602 | elastic | Kibana |
| 16686, 16696 | jaeger, jaeger-v2 | UI |
| 18888 | aspire | UI + read API |
| 19201 | elastic | Elasticsearch API |

When a stack refuses to bind: `lsof -nP -iTCP:<port> -sTCP:LISTEN`.

## Disk and memory

- **Images are big.** Agenta about 4 GB across seven images, ClickStack 2.6 GB,
  Langtrace's app image 4.5 GB, Langfuse v4 3.6 GB, LangWatch 2.8 GB, Elastic
  5.8 GB across three images, Latitude about 3 GB *per service*. A full Docker
  Desktop VM disk shows up as a Postgres that dies with "No space left on
  device" or a pull that fails mid-layer. Check with
  `docker run --rm alpine df -h /` and `docker rmi` what you are done with.
- **Memory.** Idle footprints after one turn: Phoenix / Jaeger / Sigiro
  < 100 MB; Tempo+Grafana 260 MB; Maple 340 MB; OpenLIT 560 MB; Laminar
  600 MB; Langtrace 780 MB; MLflow 1.2 GB; Elastic 1.6 GB (Elasticsearch
  900 MB + Kibana 630 MB); LangWatch 1.9 GB; Opik 2.1 GB; Langfuse 3 GB. On a
  6 GB Docker Desktop run one heavy stack at a time.
- **CPU.** ClickHouse-based stacks (SigNoz, Uptrace, Langfuse, Opik, LangWatch,
  Laminar, Langtrace, OpenLIT) and Elasticsearch spin the fans. A starved
  single Elasticsearch node goes `red` and indexes nothing while the collector
  drops batches (see `elastic/README.md`).

## Caveats you will hit

[`QUIRKS.md`](QUIRKS.md) has the full per-category comparison (ingest paths,
auth, routing, signals, temporality, token maths, attribute limits, read APIs,
footprint). The first ones you meet:

- **Signals a backend silently drops.** Laminar answers 200 on `/v1/metrics`
  and stores nothing; the `laminar` type keeps metrics off. MLflow, Opik and
  Latitude have no metrics or logs routes (404). Their types keep both off;
  through the generic `otlp` type (both on by default) turn them off per entry.
- **Trace token totals in Opik and LangWatch.** Both sum usage over every span,
  and the session span and `hermes.turn` carry the turn's roll-up. The `opik`
  and `langwatch` types send them without it (`root_usage: false` preset); set
  `root_usage: true` on the entry to keep it.
- **Attribute truncation.** Tempo cuts attribute values at 2048 bytes by
  default (`tempo/tempo.yaml` raises it). Langtrace drops bool and double
  attributes.
- **API keys.** Laminar, LangWatch, Langtrace and Latitude refuse spans
  without a project key. Laminar: `laminar/mint-api-key.sh`. Langtrace: the
  curl recipe in its README. LangWatch and Latitude: the UI.
- **Read APIs differ from write APIs.** Jaeger v2 serves `/api/v3` only;
  Langfuse v4 removed `/api/public/traces` (use `/api/public/v2/observations`);
  Parseable OSS needs the collector because it refuses protobuf and has no API
  keys. The Jaeger and Langfuse read adapters probe for the newer APIs.
- **Released images that need help.** Laminar's published frontend skips
  creating its Quickwit indexes; Langtrace's upstream ClickHouse healthcheck
  never passes (`localhost` → `::1`). Each folder carries the fix.
- **Anonymous telemetry** is off in every file where upstream has a knob
  (OpenLIT, Opik, Laminar, Langtrace, Tempo, Grafana, Parseable; ClickStack's
  Next.js telemetry is off in the image).
- **Secrets are local defaults** (admin/admin, example keys). Change them
  before anything else can reach the ports.

## Adding a backend

1. Create `docker-compose/<name>/` with `docker-compose.yaml`, a `README.md`
   with the same sections as the others (why pick it, start/stop, login,
   plugin snippet, verify, caveats), and any upstream config files **vendored
   unchanged**, saying which tag they came from.
2. Trim upstream's compose to what ingest and the UI need, and list what you
   dropped in the header comment. Inline upstream's `.env` values rather than
   shipping dotfiles.
3. Container names `hermes-otel-<name>[-<service>]`, named volumes
   `<name>_<service>`, pinned image tags, host ports from the map above,
   telemetry knobs off.
4. Header comment: what it is, upstream source, usage, ports with their
   override env vars, conflicts, the `backends:` snippet, a pointer to the
   README.
5. Run one real Hermes turn through it, read the debug log, query the store,
   and write down what landed (spans, logs, metric rows) and what did not.
   Record resident memory and time to healthy.
6. Add the row to the table above and the ports to the map, and mention the
   folder on the backend's page under `website/docs/backends/`.
