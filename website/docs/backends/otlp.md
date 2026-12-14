---
sidebar_position: 17
title: "Generic OTLP"
description: "Send Hermes traces, metrics and logs to any OTLP/HTTP or OTLP/gRPC endpoint, with optional TLS and mutual TLS."
---

# Generic OTLP

Use `type: otlp` for any receiver that accepts OTLP over HTTP or gRPC: a company Collector or Grafana Alloy, a vendor's OTLP ingest (New Relic, Datadog), or a sink you are prototyping. HTTP/protobuf is the default; gRPC is opt-in per destination.

| `type:` | `otlp` |
|---|---|
| Signals accepted | traces, metrics, logs (turn off what the receiver rejects) |
| Read back (`mode: read_only`) | no (no read adapter) |
| Compose stack | any stack; `docker-compose/collector/` to test |
| Checked on 2.0 | not applicable |

## Configuration

```yaml
backends:
  - type: otlp
    name: my-collector           # shown in log output only
    endpoint: http://collector:4318/v1/traces
    headers:
      X-Auth: secret
      X-Tenant: acme
    metrics: true                # default true; false for a traces-only receiver
    logs: true                   # default true; false if the receiver rejects /v1/logs
```

The banner reads `[hermes-otel] ✓ my-collector at http://collector:4318/v1/traces`. `endpoint` is the full traces URL. The metrics and logs URLs replace `/v1/traces` with `/v1/metrics` and `/v1/logs`. An endpoint that does not end in `/v1/traces` is used unchanged for every signal.

### Metrics at a separate endpoint

When the derived URL is wrong for your receiver, set the full URL with `metrics_endpoint:` (and `logs_endpoint:` for logs) on the entry.

## gRPC and TLS

Set `protocol: grpc` on a `type: otlp` entry. All three signals use one gRPC target (`host:port`, or an `http(s)://host:port` origin). A target with a path is rejected, because `/v1/traces` and the like are HTTP paths. For a different metrics or logs target, set `metrics_endpoint` or `logs_endpoint` (a bare `host:port` or origin).

```yaml
content_capture: off
backends:
  - type: otlp
    name: secure-telemetry
    protocol: grpc
    endpoint: https://telemetry.example.com:443
    # Optional private CA; omit to use system roots:
    certificate_file: ~/certs/telemetry-ca.pem
    # Optional mTLS identity (both files are required for gRPC):
    client_certificate_file: ~/certs/hermes-client.pem
    client_key_file: ~/certs/hermes-client.key
    headers:
      Authorization: Bearer ${TELEMETRY_TOKEN}
```

- TLS verifies the server certificate and hostname. `https://host:port` and bare `host:port` targets default to TLS.
- For a plaintext local receiver, use `http://localhost:4317`, or `insecure: true` with a bare target. `insecure: false` forces TLS even on an `http://` target.
- Rejected: `insecure: true` with an HTTPS target, and TLS files on a plaintext connection. `insecure` selects plaintext transport; it never turns off verification.
- `insecure` is gRPC-only. On an `http/protobuf` entry it is rejected: HTTP picks TLS from the `https://` scheme and always verifies.
- Only the generic `otlp` type takes `protocol: grpc`; named vendor types keep their HTTP URLs. One `backends:` list can mix HTTP and gRPC entries, each with its own export queue.
- Header names are lowercased for gRPC metadata. Values and precedence are unchanged.

The TLS file settings also work with HTTPS/protobuf entries. HTTP also accepts a combined certificate + key PEM in `client_certificate_file` without `client_key_file`. Never put private-key contents in YAML, and restrict the files' permissions. Paths accept `~` and `${VAR_NAME}`.

When an entry sets no TLS file, a TLS destination (`https://`, or gRPC without `insecure`) uses the standard SDK variable. A plaintext entry ignores them, as the SDK does, so a global CA for one HTTPS collector leaves `http://` entries working:

| Setting | Global environment variable |
|---|---|
| `certificate_file` | `OTEL_EXPORTER_OTLP_CERTIFICATE` |
| `client_certificate_file` | `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` |
| `client_key_file` | `OTEL_EXPORTER_OTLP_CLIENT_KEY` |
| `insecure` (gRPC only) | `OTEL_EXPORTER_OTLP_INSECURE` |

Signal-specific variants (`OTEL_EXPORTER_OTLP_TRACES_CERTIFICATE`, `OTEL_EXPORTER_OTLP_LOGS_CLIENT_KEY`, …) override the global ones; settings on the entry override both. `protocol` comes from YAML only, not from `OTEL_EXPORTER_OTLP_PROTOCOL`.

A missing, empty or unreadable file, or an incomplete gRPC client identity, fails that destination's exporter at startup. It never falls back to plaintext or ignores the CA. Other destinations keep exporting. Certificates load at startup: restart Hermes after rotating them.

A `headers_helper` needs `protocol: http/protobuf`. Its re-mint on 401/403 uses the HTTP exporter's session, which gRPC lacks, so a gRPC entry with a helper is refused at startup.

### gRPC on macOS

On macOS, grpcio 1.78.1 and later are not fork-safe: once loaded, a child created with `fork()` can die with `SIGSEGV` inside Apple's Network framework before it runs. The plugin imports grpcio only when an entry sets `protocol: grpc`, and runs its own `headers_helper` through `posix_spawn`, which is safe. Other subprocesses Hermes starts (the terminal tool, git, browsers) can fail intermittently. `GRPC_ENABLE_FORK_SUPPORT=false` does not prevent it. Linux is not affected. On a Mac, use the default `http/protobuf` unless the receiver accepts only gRPC.

## Examples

### Honeycomb

```yaml
backends:
  - type: otlp
    name: honeycomb
    endpoint: https://api.honeycomb.io/v1/traces
    headers:
      x-honeycomb-team: ${HONEYCOMB_API_KEY}
      x-honeycomb-dataset: hermes-agent
```

Honeycomb also has its own [`type: honeycomb`](/backends/honeycomb).

### telemetry.dev

```yaml
backends:
  - type: otlp
    name: telemetry-dev
    endpoint: https://ingest.telemetry.dev/v1/traces
    headers:
      Authorization: Bearer ${TELEMETRY_DEV_API_KEY}
```

See [telemetry.dev](/backends/telemetry).

### New Relic (OTLP endpoint)

```yaml
backends:
  - type: otlp
    name: new-relic
    endpoint: https://otlp.nr-data.net/v1/traces
    headers:
      api-key: ${NEW_RELIC_LICENSE_KEY}
```

### Datadog (via the Datadog Agent's OTLP ingest)

```yaml
backends:
  - type: otlp
    name: datadog
    endpoint: http://datadog-agent:4318/v1/traces
    # the local agent needs no auth header
```

### A central OTel Collector

```yaml
backends:
  - type: otlp
    name: central
    endpoint: http://otel-collector.internal:4318/v1/traces
```

For destinations that need more than a static header ([Azure Monitor](/backends/azure-monitor), AWS, Google Cloud), or to print the raw export, use the repo's [OpenTelemetry Collector](/backends/collector).

## Env var auth

Keep secrets out of YAML: interpolate them with `${VAR_NAME}`. Top-level `headers` go to every backend; an entry's `headers` are merged over them, and the entry wins on the same name:

```yaml
headers:
  X-Company-Auth: ${SHARED_SECRET}

backends:
  - type: otlp
    endpoint: https://api.honeycomb.io/v1/traces
    headers:
      x-honeycomb-team: ${HONEYCOMB_API_KEY}
```

## Troubleshooting

**Which attribute convention does my backend use?** The plugin emits both `gen_ai.*` and OpenInference `llm.*` on every span, so either works.

**Traces show up; metrics don't**

- The receiver may not accept OTLP metrics. Set `metrics: false` to silence the metrics exporter.
- The derived metrics URL may be wrong. See [Metrics at a separate endpoint](#metrics-at-a-separate-endpoint).

**TLS handshake errors**

- Set `certificate_file` to the PEM CA that signed the receiver's certificate, or omit it for system trust. For mTLS, set the client certificate and key too.
- Check the hostname against the certificate and the certificates' expiry. Do not turn off verification to get past a handshake failure.
