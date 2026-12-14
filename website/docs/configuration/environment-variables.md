---
sidebar_position: 3
title: "Environment variables"
description: "Where to set environment variables and how they combine with the config file."
---

# Environment variables

There are two kinds:

- **`HERMES_OTEL_<FIELD>`** overrides one field of `hermes_otel.yaml`. For example, `HERMES_OTEL_SAMPLE_RATE` overrides `sample_rate`.
- **Backend variables** (`OTEL_PHOENIX_ENDPOINT`, `OTEL_LANGSMITH_API_KEY`, …) select one backend. They count only when the file has no `backends:` list.

A vendor's own variable, such as `LANGSMITH_API_KEY`, selects nothing on its own. It is only a fallback value for a backend you already selected with its `OTEL_*` variable or a `backends:` entry.

Every variable is listed in the [env var reference](/reference/env-vars).

## Precedence

For every field: `HERMES_OTEL_<FIELD>` → value in `hermes_otel.yaml` → built-in default.

| Rule | Detail |
|---|---|
| File only | Maps (`headers`, `global_tags`, `resource_attributes`, `common_attributes`, `log_logger_levels`) and `backends` have no env var. |
| Lists | Comma-separated: `HERMES_OTEL_DISABLE_SPANS=approval,skill`. |
| Booleans | `true` / `1` / `yes` / `on` and `false` / `0` / `no` / `off`, any case. |
| Empty value | Counts as unset. |
| Bad value | Logs a warning and is ignored. The file value or the default applies. |

## Where to set them

Use `~/.hermes/.env` (or `<profile home>/.env` for a named profile). Hermes loads it at startup:

```
OTEL_PHOENIX_ENDPOINT=http://localhost:6006/v1/traces
OTEL_PROJECT_NAME=hermes-agent
HERMES_OTEL_CONTENT_CAPTURE=preview
HERMES_OTEL_SAMPLE_RATE=0.25
```

Hermes loads `.env` **over** the shell. A variable set in both takes the `.env` value. To try a value from the shell, first remove its line from `.env`.
