---
sidebar_position: 11
title: "Profiles, multiplexed gateways and A2A"
description: "Running hermes-otel across Hermes profiles: per-profile install and settings, what a multiplexed gateway does with each profile's telemetry, the hermes.profile attribute and label, and how A2A turns forwarded to another profile get their configuration."
---

# Profiles, multiplexed gateways and A2A

A Hermes **profile** is an agent with its own home under `~/.hermes/profiles/<name>`: its own config, skills, plugins and history. The default profile is `~/.hermes` itself. A **multiplexed gateway** serves every profile from one process.

## Install the plugin per profile

Hermes finds plugins in each profile's home. A profile without the plugin installed and enabled has no telemetry, and nothing warns you.

```bash
hermes -p <name> plugins install hermes_otel        # from the catalog, or briancaffey/hermes-otel/hermes_otel
hermes -p <name> plugins enable hermes_otel
```

`hermes -p <name> plugins list` shows what a profile has. Without `-p`, `hermes plugins …` acts on the default profile.

## Settings are per profile

The plugin reads its configuration from its profile's home: `HERMES_OTEL_CONFIG`, then `<home>/hermes_otel.yaml`, then the legacy copy in the plugin directory. Environment variables come from that profile's `.env`.

- Put a `hermes_otel.yaml` (or the `OTEL_*` variables in `.env`) in each profile's home. Without either, a profile exports nothing and keeps only its local store.
- When profiles share a backend, give each its own `project_name`. The `hermes.profile` attribute also separates them.
- The [local store](/configuration/local-store) and the debug log live in the profile's home: `<home>/hermes_otel_local.db`, `<home>/plugins/hermes_otel/debug.log`.

The [skill's `otel.py`](/skill) reads the same home. `otel.py status` prints the home and profile it resolved; `--db` points it at another profile's store.

## Multiplexed gateways

With `gateway.multiplex_profiles` on, Hermes registers the plugin once **per profile** in the one gateway process. A turn's hooks go to the registration of the profile the message was routed to. Each profile gets its own tracer:

- its own `hermes_otel.yaml`, local store, debug log and backends, and its own `service.name` when [`service_name_from_profile`](#one-service-per-profile) is on;
- the profile's name on every session span, `hermes.turn`, turn summary and metric;
- no shared tracer, queue or store. One profile's export failure does not affect another.

With one gateway per profile (`multiplex_profiles: false`, or `hermes -p <name> gateway run`), each profile is a separate process and is isolated anyway.

## The `hermes.profile` attribute and label

| Where | Key | Value |
|---|---|---|
| Session span and `hermes.turn`, at start and end | `hermes.profile` | `default`, the profile's id (`coder`, `research-2`), or `custom` for a home outside `~/.hermes/profiles/` |
| Resource (every span, metric and log) | `hermes.profile` | same |
| Every metric | `profile` label | same |

The name is the one `hermes profile list` shows (`hermes_cli.profiles.get_active_profile_name`). It has one value per plugin instance, so it adds no cardinality.

Filter on it: `hermes.profile = "coder"` on spans in Phoenix; `profile="coder"` on metrics in Prometheus-style backends. `otel.py traces --text coder` matches it in the local store.

## One service per profile {#one-service-per-profile}

By default every profile exports as `service.name = hermes-agent`, so a service map shows one node for a whole fleet. To show each named profile as its own service, set this in each profile's `hermes_otel.yaml` (or `HERMES_OTEL_SERVICE_NAME_FROM_PROFILE=true`):

```yaml
service_name_from_profile: true
```

| Profile | `service.name` | `service.namespace` |
|---|---|---|
| Off (default), any profile | `hermes-agent` | not set |
| On, a named profile (`coder`) | `coder` | `hermes-agent` |
| On, `default` or `custom` | `hermes-agent` | not set |

- `service.name` is the first that is set: `resource_attributes.service.name`, then `OTEL_SERVICE_NAME`, then `service_name` / `HERMES_OTEL_SERVICE_NAME`, then the profile name, then `hermes-agent`. With `OTEL_SERVICE_NAME` or `service_name` set, no namespace is set. With `resource_attributes`, the namespace stays `hermes-agent` unless set there too.
- `service.instance.id` stays one per process.
- The namespace is set only in this mode. Prometheus-style backends fold it into the `job` label (`hermes-agent/coder`), so setting it always would rename existing series.
- Hermes Desktop and the web dashboard query backends for the service of the profile you view (`?profile=coder` queries `coder`). Set the option for that profile too. A backend entry's own `service_name` still pins one service.
- Saved queries that filter on `service.name = "hermes-agent"` need the profile's name, or `service.namespace = "hermes-agent"` for the whole fleet.

Separately, the turn root's `gen_ai.agent.name` is the active named profile (`coder`) instead of `hermes-agent`, so GenAI agent views (Weave's Agents tab, Azure's Agents view) tell agents apart. The default and custom profiles keep `hermes-agent`. A host that passes `agent_name` wins.

## A2A: turns forwarded to another profile

The [A2A platform](https://github.com/NousResearch/hermes-agent/tree/main/plugins/platforms/a2a) can route an inbound task to a named profile. Hermes runs that turn as a **new process** under the target profile's home (`hermes chat --source a2a`).

- The target profile's plugin traces the turn with the target's settings. Variables only in the default profile's `.env` do not carry over.
- The trace is a new one. Linking it to the caller's `execute_tool a2a_call` span needs a `traceparent` on the call, which Hermes does not expose to plugins yet. Correlate by time and `hermes.profile`.

Tasks the default profile handles in the running gateway are traced as usual, with `hermes.platform = a2a`.

## Checking a profile

```bash
hermes -p <name> plugins list                       # plugin present and enabled?
hermes -p <name> -z "say hi"                        # one turn
python3 ~/.hermes/profiles/<name>/plugins/hermes_otel/skills/observability/scripts/otel.py status
python3 ~/.hermes/profiles/<name>/plugins/hermes_otel/skills/observability/scripts/otel.py trace last --attrs | grep hermes.profile
```

`status` names the resolved home, profile and backends. `trace last --attrs` shows `hermes.profile` on the root span.
