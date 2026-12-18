# Elastic

Single-node Elasticsearch + Kibana + EDOT Collector (Elastic Distribution of
the OpenTelemetry Collector), all pinned 9.6.0. Every port is bound to
127.0.0.1 and clear of the other stacks. Plugin type: `elastic` (see the
[Elastic page](https://briancaffey.github.io/hermes-otel/backends/elastic)).

| Service | Host port | Purpose |
|---|---|---|
| EDOT Collector | 14319 | OTLP/HTTP ingest: `http://127.0.0.1:14319` is the plugin's `endpoint` |
| Elasticsearch | 19201 | REST API, security off (`curl :19201/_cluster/health`) |
| Kibana | 15602 | UI, no login |

```bash
docker compose -f docker-compose/elastic/docker-compose.yaml up -d
uv run --extra dev python scripts/verify_elastic.py      # export + verify per signal
./scripts/import_elastic_dashboard.sh                    # optional hermes-otel dashboard
docker compose -f docker-compose/elastic/docker-compose.yaml down -v
```

Plugin entry (`$HERMES_HOME/hermes_otel.yaml`):

```yaml
backends:
  - type: elastic
    endpoint: http://127.0.0.1:14319
    dataset: hermes_otel        # -> traces-hermes_otel.otel-<namespace> etc.
    namespace: default
```

Not yet checked on 2.0 (last verified with hermes-otel 1.21.0 on 2026-10-07).

Notes:

- Wait for `curl :19201/_cluster/health` to report `yellow` or `green` before
  the first export. The first bulk request creates the index templates and
  data streams; `otel.yaml` gives the exporter a 90 s timeout, retries and a
  queue so a slow start does not drop the batch.
- The compose file disables Elasticsearch's disk watermark. Otherwise a Docker
  VM above 90 % full leaves every shard unassigned (`red`, nothing indexes)
  with no error on the plugin side.
- Images total about 5.8 GB (Elasticsearch 2.0, Kibana 2.6, collector 1.2;
  measured before the 9.6.0 bump).
- `dashboards.ndjson` is a Kibana saved-objects export (two data views and a
  five-panel dashboard); `dashboard.png` shows it.

## Quirks
- `Authorization: ApiKey <key>`, not Bearer, and only on Elastic Cloud. The
  local EDOT Collector takes none, so the plugin omits the header when no key
  resolves. A key alone never opts in (there is no default host).
- Routing is by **resource attribute** (`data_stream.dataset` /
  `data_stream.namespace`, `[a-z0-9_.]` only, `.otel` appended by the
  collector). It reaches every configured backend, so two `elastic` entries
  with different values conflict at init.
- Metrics are sent as **delta** (type preset): Elasticsearch does not handle
  cumulative histograms.
- Silent failure: the exporter reports `SUCCESS` while a red cluster indexes
  nothing. Watch `_cluster/health` and the collector's `bulk indexer flush
  error` lines.
- No read adapter; Kibana is the UI.

The cross-backend comparison is in [`../QUIRKS.md`](../QUIRKS.md).
