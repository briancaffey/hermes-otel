---
sidebar_position: 12
title: "Short-lived credentials"
description: "headers_helper: a command that mints the OTLP headers for a backend entry, re-run once and the batch retried once when the backend answers 401/403. For Google Cloud access tokens, vault-issued OIDC tokens, rotated API keys."
---

# Short-lived credentials (`headers_helper`)

Static headers (`headers:`, the `*_env` credential fields) are read once, when the exporters are built. A token that expires cannot live there. Use `headers_helper:` instead: a command that prints the headers.

```yaml
backends:
  - type: otlp
    name: cloud-trace
    endpoint: https://telemetry.googleapis.com/v1/traces
    headers_helper: /home/me/.hermes/mint-gcp-headers.sh
    headers_helper_timeout_ms: 5000        # default
```

The plugin runs the command when it builds the entry's exporters. It sends the printed headers on every signal of that backend. When the backend answers **401 or 403**, the plugin runs the helper once more and retries **the same batch once**. A second refusal drops the batch, like any failed export. The next batch uses the headers the helper printed last.

## The contract

| | |
|---|---|
| **Command** | An argv string, split with POSIX `shlex` rules (`"a b"` is one argument), run with **no shell**. On Windows a backslash is a path separator, so `C:\tools\mint.exe --aud x` works as written; quote a path with spaces. Put pipes, `$(...)` and redirections inside the script. `${VAR}` is expanded when the config loads. |
| **Environment** | The Hermes process's environment and user, so `gcloud`, `aws` and `vault` find their config. |
| **Timeout** | `headers_helper_timeout_ms`, default 5000. A slower run counts as failed. |
| **stdout** | One JSON object (`{"Authorization": "Bearer …"}`) or one `Name=value` per line. Blank lines and `#` comments are skipped. Values may contain `=`. |
| **Exit code** | Non-zero is a failure. The error carries the code and the first lines of stderr (redacted). |
| **Precedence** | Minted headers win over the entry's static `headers:` and over headers the type builds (OpenObserve's `Authorization: Basic …`, Honeycomb's `x-honeycomb-team`). Print the full set every run: a header the helper stops printing is removed. |
| **Static credential** | Optional when a helper is set. Types that otherwise require a credential (OpenObserve `user`/`password`, Langfuse `public_key`/`secret_key`, Uptrace `dsn`, the `api_key` of Honeycomb, LangSmith, Laminar, LangWatch, Latitude, Weave, Agenta, Parseable and ClickStack) accept a helper instead. Other required fields (Latitude's `project`) stay required. With neither, the entry is skipped at startup. |
| **Transport** | OTLP/HTTP only. `protocol: grpc` with a helper is refused at startup (`headers_helper needs protocol: http/protobuf; gRPC cannot refresh it`). |
| **Signals** | One helper serves the entry's traces, metrics and logs exporters. A refresh is shared: exporters refused at the same moment wait for one run. A rotation costs one helper run and one refused batch per entry. |

## Failures

- **At startup:** the entry is skipped and the startup log shows the error (`✗ cloud-trace traces init failed: headers_helper … exited 1`). Other entries proceed.
- **During a refresh:** the old headers stay, the refused batch is dropped, and the next batch tries again.
- The agent never waits: exports run on the batch processors' threads.

To debug, set `HERMES_OTEL_DEBUG=true`. `debug.log` records each run with header **names** and masked values:

```
headers_helper cloud-trace: run 1 (412 ms) -> Authorization=••••••, x-goog-user-project=my-project
401 from the backend; re-ran the helper and retrying the batch once with …
```

`another exporter already re-ran the helper` means a concurrent refusal used that run's headers. See [Privacy](/configuration/privacy) for what is masked.

The Settings view shows the command and timeout as the source of the entry's headers, never the printed values. When the type requires a credential and the entry sets none, the `credential` row says `minted by headers_helper (in place of user / password)`.

## Example: Google Cloud access token

Cloud Trace, Monitoring and Logging take OTLP/HTTP at `telemetry.googleapis.com` with an OAuth access token and the quota project in `x-goog-user-project`. Save the helper outside the plugin directory so an upgrade keeps it:

```bash
#!/bin/sh
# ~/.hermes/mint-gcp-headers.sh — chmod +x
set -eu
printf 'Authorization=Bearer %s\n' "$(gcloud auth print-access-token)"
printf 'x-goog-user-project=%s\n' "${GOOGLE_CLOUD_PROJECT:?set GOOGLE_CLOUD_PROJECT}"
```

```yaml
backends:
  - type: otlp
    name: google-cloud
    endpoint: https://telemetry.googleapis.com/v1/traces   # /v1/metrics and /v1/logs are derived
    headers_helper: /home/me/.hermes/mint-gcp-headers.sh
    metrics: true
    logs: true
logs:
  capture: true
```

Not yet run against a Google Cloud project. Any issuer with a command line works the same way (`vault read -field=token …`, `op read`).

## Example: a rotated password (OpenObserve)

```bash
#!/bin/sh
# ~/.hermes/mint-oo-headers.sh
set -eu
auth=$(printf '%s:%s' "$OPENOBSERVE_USER" "$(cat "$HOME/.hermes/oo-password")" | base64 | tr -d '\n')
printf 'Authorization=Basic %s\n' "$auth"
```

```yaml
backends:
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    headers_helper: /home/me/.hermes/mint-oo-headers.sh
logs:
  capture: true
```

The entry needs no `user` / `password`. After a password change, write the new one to the file; the next batch gets a 401, one helper run and a retry that lands.

## Reads in Hermes Desktop and the web dashboard

Reads use the same helper. It runs on the first read, not when the page loads. A read refused with 401 or 403 re-runs the helper and is sent once more. If that is refused too, the view shows the backend's refusal. The helper then does not run again for 10 seconds, however often the page polls. A failed helper (non-zero exit, timeout, bad output) shows as a configuration error and is also kept for 10 seconds.

Uptrace and SigNoz read with a different credential than they ingest with: a user token (`Authorization: Bearer ...`) instead of the DSN, an API key (`SIGNOZ-API-KEY`) instead of the ingestion key. A helper that prints only the ingest header does not replace `user_token` / `api_key` for reads. Keep that key on the entry, or have the helper print the query header too. Until one is there, the view names the missing key.

## When to use the Collector instead

A helper cannot sign a request body. AWS SigV4 (X-Ray, CloudWatch) needs the [Collector](/backends/collector), as do temporality conversion, tail sampling and extra redaction.

## Reference

| Field | Type | Default | Description |
|---|---|---|---|
| `headers_helper` | string | *(unset)* | The command (argv string, no shell). Its stdout is merged over the entry's static headers on every signal; re-run once and the batch retried once on a 401/403 |
| `headers_helper_timeout_ms` | int | `5000` | How long one run may take |

Both are per backend entry; there is no top-level form. See the [config schema](/reference/config-schema#backends-entries).
