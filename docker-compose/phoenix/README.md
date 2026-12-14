# Phoenix

[Arize Phoenix](https://github.com/Arize-ai/phoenix) (Elastic License 2.0) is
the quickest way to look at a Hermes trace: one container,
`arizephoenix/phoenix:23.0.0`, no login, and a UI built around OpenInference
span kinds (`llm`, `tool`, `agent`), which the plugin emits next to the GenAI
attributes. Plugin type: `phoenix`.

## Why pick it
- One container, starts in seconds, nothing to configure.
- LLM trace view: prompts, completions, token counts and tool calls as panels.
- The plugin's `project_name` becomes a Phoenix project.

## Start / stop
```bash
docker compose -f docker-compose/phoenix/docker-compose.yaml up -d
docker compose -f docker-compose/phoenix/docker-compose.yaml down        # keep data
docker compose -f docker-compose/phoenix/docker-compose.yaml down -v     # delete data
```
UI and OTLP/HTTP: http://localhost:6006 (no login).

## Point hermes-otel at it
```yaml
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
```

## Verify
Open the project in the UI, or query GraphQL:
```bash
curl -s http://localhost:6006/graphql -H 'content-type: application/json' \
  -d '{"query":"{ projects(first:10){ edges { node { name spans(first:5){ edges { node { name spanKind } } } } } } }"}'
```

## Caveats
- Traces only. `/v1/metrics` and `/v1/logs` answer 405; the `phoenix` type
  turns both off.
- The UI changes often; Dependabot bumps the pin.
- Data lives in the container's SQLite unless you add a volume; `down -v` or
  recreating the container loses it.
