"""Build the scratch Hermes home for the hermes-otel vs NeMo Relay comparison.

One home, both instrumentations on, so every turn is recorded twice:

- hermes-otel (hook plugin)  -> Phoenix project ``cmp-hermes-otel``,
  OpenObserve stream ``hermesotel``, service ``hermes-agent``
- NeMo Relay (core runtime)  -> Phoenix project ``cmp-nemo-relay``
  (OpenInference projection), OpenObserve stream ``nemorelay`` (GenAI
  projection), service ``nemo-relay-arm``, plus Relay's own ATOF file

Usage: python setup_home.py <experiment dir> <env file with NVIDIA_API_KEY> [--events]

--events turns on hermes-otel's structured log events (off by default, as shipped).

OpenObserve is the local compose stack (docker-compose/openobserve); its
seeded development login is read from that compose file.

Secrets are copied into the scratch home's .env only; nothing is printed.
"""

from __future__ import annotations

import base64
import os
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]

CONFIG = """\
model:
  default: nvidia/nemotron-3.5-lightning-30b-a3b
  provider: nvidia
toolsets:
  - terminal
  - file
  - web
  - skills
  - delegation
  - todo
agent:
  disabled_toolsets:
    - browser
    - browser-use
    - memory
    - code_execution
    - tts
    - vision
    - clarify
    - session_search
    - connections
skills:
  external_dirs: []
  template_vars: true
plugins:
  enabled:
    - hermes_otel
  disabled: []
telemetry:
  shared_metrics:
    enabled: false
    send: false
    offer_version: 2
"""

HERMES_OTEL = """\
project_name: cmp-hermes-otel
query_backend: openobserve-local
content_capture: "full"
logs:
  capture: true
  level: INFO
  events:
    enabled: {events}
backends:
  - type: phoenix
    name: phoenix-local
    endpoint: http://localhost:6006/v1/traces
  - type: openobserve
    name: openobserve-local
    endpoint: http://localhost:5080/api/default/v1/traces
    user: root@example.com
    password_env: OPENOBSERVE_PASSWORD
    stream_name: hermesotel
"""

RELAY = """\
version = 1

[[components]]
kind = "observability"
enabled = true

[components.config]
version = 4
enable_full_payloads = true

[components.config.atof]
enabled = true

[[components.config.atof.sinks]]
type = "file"
output_directory = "{out}"
filename = "events.jsonl"
mode = "append"

[components.config.opentelemetry]
enabled = true

# Phoenix: OpenInference projection
[[components.config.opentelemetry.endpoints]]
type = "openinference"
endpoint = "http://localhost:6006/v1/traces"
transport = "http_binary"
service_name = "nemo-relay-arm"
promote_metadata_prefixes = ["hermes."]

[components.config.opentelemetry.endpoints.resource_attributes]
"openinference.project.name" = "cmp-nemo-relay"

# OpenObserve: GenAI semconv projection
[[components.config.opentelemetry.endpoints]]
type = "gen_ai"
endpoint = "http://localhost:5080/api/default/v1/traces"
transport = "http_binary"
service_name = "nemo-relay-arm"
promote_metadata_prefixes = ["hermes."]

[components.config.opentelemetry.endpoints.header_env]
"Authorization" = "OO_BASIC"

[components.config.opentelemetry.endpoints.headers]
"stream-name" = "nemorelay"

[components.config.opentelemetry.logs]
enabled = true

[[components.config.opentelemetry.logs.endpoints]]
endpoint = "http://localhost:5080/api/default/v1/logs"
transport = "http_binary"
service_name = "nemo-relay-arm"

[components.config.opentelemetry.logs.endpoints.header_env]
"Authorization" = "OO_BASIC"

[components.config.opentelemetry.logs.endpoints.headers]
"stream-name" = "nemorelay"

[components.config.opentelemetry.metrics]
enabled = true
temporality = "cumulative"

[[components.config.opentelemetry.metrics.endpoints]]
endpoint = "http://localhost:5080/api/default/v1/metrics"
transport = "http_binary"
service_name = "nemo-relay-arm"

[components.config.opentelemetry.metrics.endpoints.header_env]
"Authorization" = "OO_BASIC"
"""


def main() -> None:
    exp = Path(sys.argv[1]).resolve()
    source_env = Path(sys.argv[2]).expanduser()
    home = exp / "home"
    for d in (home / "plugins", exp / "relay-out", exp / "work"):
        d.mkdir(parents=True, exist_ok=True)

    wanted = {}
    for line in source_env.read_text().splitlines():
        key, sep, value = line.partition("=")
        if sep and key == "NVIDIA_API_KEY":
            wanted[key] = value
    if "NVIDIA_API_KEY" not in wanted:
        raise SystemExit(f"NVIDIA_API_KEY missing in {source_env}")
    compose = (REPO / "docker-compose" / "openobserve" / "docker-compose.yaml").read_text()
    password = next(
        line.split(":", 1)[1].strip().strip("\"'")
        for line in compose.splitlines()
        if line.strip().startswith("ZO_ROOT_USER_PASSWORD:")
    )
    wanted["OPENOBSERVE_PASSWORD"] = f'"{password}"'
    basic = base64.b64encode(f"root@example.com:{password}".encode()).decode()
    env = dict(wanted)
    env["OO_BASIC"] = f"Basic {basic}"
    env["HERMES_NEMO_RELAY_PLUGINS_TOML"] = str(exp / "relay-plugins.toml")
    env["HERMES_OTEL_DEBUG"] = "false"
    # A scratch home's .env, readable by its owner only. The OpenObserve value is the
    # compose file's published development default, not a real credential.
    env_path = home / ".env"
    fd = os.open(env_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as fh:
        fh.write("".join(f"{k}={v}\n" for k, v in env.items()))

    (home / "config.yaml").write_text(CONFIG)
    events = "true" if len(sys.argv) > 3 and sys.argv[3] == "--events" else "false"
    (home / "hermes_otel.yaml").write_text(HERMES_OTEL.replace("{events}", events))
    (exp / "relay-plugins.toml").write_text(RELAY.format(out=exp / "relay-out"))
    link = home / "plugins" / "hermes_otel"
    if not link.exists():
        link.symlink_to(REPO / "hermes_otel")
    print(f"home: {home}")
    print(f"relay config: {exp / 'relay-plugins.toml'}")


if __name__ == "__main__":
    main()
