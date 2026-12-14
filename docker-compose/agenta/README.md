# Agenta (OSS)

[Agenta](https://github.com/Agenta-AI/agenta) (MIT outside `ee/`) is an
open-source LLMOps platform with OTLP trace ingest. It reads the
OpenInference, OpenLLMetry and OTel GenAI conventions server-side. Traces only.
Plugin type: `agenta`. Pinned: `agenta-api` and `agenta-web-mobile` v0.133.3.

## Why pick it
- Sessions, span types, token roll-ups and cost (when the model is priced) for
  Hermes turns, open source.
- Both conventions the plugin emits work without mapping.
- The plugin's read adapter reads it back (traces and filters).

## Start / stop
```bash
docker compose -f docker-compose/agenta/docker-compose.yaml up -d     # healthy in ~1-2 min
export OTEL_AGENTA_API_KEY="$(docker-compose/agenta/mint-api-key.sh)"
docker compose -f docker-compose/agenta/docker-compose.yaml down -v
```
UI: http://localhost:3060. Sign-ups are open. `mint-api-key.sh` registers
`hermes@example.com` / `HermesOtel-local-1` (override with `AGENTA_EMAIL` /
`AGENTA_PASSWORD`), mints a key for the default project with `POST /api/keys`
and prints it. Run it again to sign in and mint another key. Eleven
containers, about 2 GB resident (the API alone ~900 MB).

## Point hermes-otel at it
```yaml
backends:
  - type: agenta
    endpoint: http://localhost:3060            # the type appends /api/otlp/v1/traces
    api_key_env: OTEL_AGENTA_API_KEY           # Authorization: ApiKey <key>
```
The banner reads `✓ Agenta at http://localhost:3060/api/otlp/v1/traces (traces only)`.
Without a key the entry is skipped at startup (every batch would be a 401).

## Verify
```bash
AUTH="Authorization: ApiKey $OTEL_AGENTA_API_KEY"
curl -s -X POST http://localhost:3060/api/spans/query -H "$AUTH" \
  -H 'content-type: application/json' \
  -d '{"formatting":{"focus":"span","format":"agenta"},"windowing":{"limit":20,"order":"descending"}}' | head -c 600
```
Last checked on 2.0: 2026-12-14 (v0.133.3). Results are on the
[Agenta page](https://briancaffey.github.io/hermes-otel/backends/agenta).

## Caveats
- **Protobuf only**: `POST /api/otlp/v1/traces` refuses OTLP/JSON (400). The
  plugin sends protobuf. Batches over 10 MB are 413.
- **Async ingest**: spans go through a Redis stream and appear a few seconds
  after the export. The plugin's 200 means "accepted", not "stored".
- **Trimmed stack**: the runner (needs `SYS_ADMIN` + `/dev/fuse`), playground
  services, cron, Composio and Traefik are dropped; nginx is the front door.
  Playground and agent runs do not work here; tracing does.
- **Local secrets**: `AGENTA_AUTH_KEY`, `AGENTA_CRYPT_KEY`, the store keys and
  the Postgres login are laptop defaults (override with the env vars in the
  compose header). PostHog telemetry is off.
- **Resource attributes are not stored**, so `service.name` is lost. The read
  adapter labels traces with the entry's `service_name`.
- The query API has no duration field; the read adapter applies the minimum
  duration to the fetched rows. The observability page is
  `/w/<workspace>/p/<project>/observability`, ids the plugin cannot know, so
  there is no "open in" link unless `ui_url` names that page.
- Port 3060 (upstream 80). Images: api 740 MB, web 900 MB, plus Postgres 17,
  two Redis 8, SeaweedFS, SuperTokens and nginx (~4 GB in all).
