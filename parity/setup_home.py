"""Build (or refresh) the scratch Hermes home for a parity run.

    python3 parity/setup_home.py [--dir DIR] [--env-file FILE] [--no-events]
                                 [--trace-scope turn|session] [--variant session|chunks|redaction]

One home, both instrumentations on, so every turn is recorded twice:

- hermes-otel (this checkout's ``hermes_otel/``, symlinked into the home)
  -> Phoenix project ``parity-hermes-otel``, OpenObserve stream ``parity_hermesotel``
- NeMo Relay (Hermes's core runtime) -> Phoenix project ``parity-nemo-relay``
  (OpenInference projection), OpenObserve stream ``parity_nemorelay`` (GenAI
  projection), stream ``parity_nemorelay_full`` (full projection), service
  ``nemo-relay-arm``, plus Relay's own ATOF file. The ``redaction`` variant
  adds Relay export-only PII redaction for the fake API-key and password
  canaries (#754); the default run leaves Relay as it ships.

DIR defaults to ``$PARITY_DIR`` or ``.parity/`` in the repo root (gitignored). The
home is ``DIR/home``. Running it again rewrites the config files and keeps the
home's state (sessions, the runtime venv Hermes builds on first use).

The model is NVIDIA-hosted (``nvidia/nemotron-3.5-lightning-30b-a3b``). Only the
``NVIDIA_API_KEY`` line of ``--env-file`` (default ``~/.hermes/profiles/minimal/.env``,
read only) is copied into the scratch home's ``.env``; nothing secret is printed.
The OpenObserve login is the local compose stack's published development
default, read from ``docker-compose/openobserve/docker-compose.yaml``.

``DIR/parity_meta.json`` records the config variants the run uses; the report
reads it to decide which variant-only checks apply.

Changes from ``experiments/nemo-relay/setup_home.py`` (2026-12-13): structured
log events are on by default and written as the mapping ``events: {enabled: true}``
(a bare ``events: true`` is ignored by hermes-otel 1.x, issue #736); a
``service_name`` is set so the export shows whether it is honoured (#739);
Phoenix projects and OpenObserve streams are parity-specific.

Standard library only.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"
PROVIDER = "nvidia"
SERVICE_NAME = "hermes-otel-parity"
PROJECTS = {"hermesotel": "parity-hermes-otel", "nemorelay": "parity-nemo-relay"}
STREAMS = {
    "hermesotel": "parity_hermesotel",
    "nemorelay": "parity_nemorelay",
    "nemorelay_full": "parity_nemorelay_full",
}
RELAY_SERVICE = "nemo-relay-arm"
RELAY_FULL_SERVICE = "nemo-relay-arm-full"
MCP_COMMAND = json.dumps(Path(sys.executable).as_posix())
MCP_SERVER = json.dumps((REPO / "parity" / "mcp_server.py").as_posix())

CONFIG = f"""\
model:
  default: {MODEL}
  provider: {PROVIDER}
toolsets:
  - terminal
  - file
  - web
  - skills
  - delegation
  - todo
mcp_servers:
  parity:
    command: {MCP_COMMAND}
    args: [{MCP_SERVER}]
    cwd: {{work}}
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
  # Hermes gives each plugin 10 s to load; on a loaded host the gateway
  # dropped hermes_otel for 13 scenarios of a full run (2026-12-14).
  load_timeout_seconds: 60
telemetry:
  shared_metrics:
    enabled: false
    send: false
    offer_version: 2
"""

HERMES_OTEL = """\
project_name: {project}
service_name: {service_name}
trace_scope: {trace_scope}
query_backend: openobserve-local
# The parity MCP server is connected in every scenario; its handshake and tool
# listing happen outside any turn and Relay records none of them.
suppress_mcp_traffic_spans: true
content_capture: "full"
logs:
  capture: true
  level: INFO
  events:
    enabled: {events}
    stream_chunks: {stream_chunks}
backends:
  - type: phoenix
    name: phoenix-local
    endpoint: http://localhost:6006/v1/traces
  - type: openobserve
    name: openobserve-local
    endpoint: http://localhost:5080/api/default/v1/traces
    user: root@example.com
    password_env: OPENOBSERVE_PASSWORD
    stream_name: {stream}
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
service_name = "{service}"
promote_metadata_prefixes = ["hermes."]

[components.config.opentelemetry.endpoints.resource_attributes]
"openinference.project.name" = "{project}"

# OpenObserve: GenAI semconv projection
[[components.config.opentelemetry.endpoints]]
type = "gen_ai"
endpoint = "http://localhost:5080/api/default/v1/traces"
transport = "http_binary"
service_name = "{service}"
promote_metadata_prefixes = ["hermes."]

[components.config.opentelemetry.endpoints.header_env]
"Authorization" = "OO_BASIC"

[components.config.opentelemetry.endpoints.headers]
"stream-name" = "{stream}"

# Full Relay projection: a separate stream and service. The query string keeps
# Relay's destination-collision check from conflating it with the GenAI endpoint;
# OpenObserve still routes by the stream-name header.
[[components.config.opentelemetry.endpoints]]
type = "full"
endpoint = "http://localhost:5080/api/default/v1/traces?projection=full"
transport = "http_binary"
service_name = "{full_service}"
promote_metadata_prefixes = ["hermes."]

[components.config.opentelemetry.endpoints.header_env]
"Authorization" = "OO_BASIC"

[components.config.opentelemetry.endpoints.headers]
"stream-name" = "{full_stream}"

[components.config.opentelemetry.logs]
enabled = true

[[components.config.opentelemetry.logs.endpoints]]
endpoint = "http://localhost:5080/api/default/v1/logs"
transport = "http_binary"
service_name = "{service}"

[components.config.opentelemetry.logs.endpoints.header_env]
"Authorization" = "OO_BASIC"

[components.config.opentelemetry.logs.endpoints.headers]
"stream-name" = "{stream}"

[components.config.opentelemetry.metrics]
enabled = true
temporality = "cumulative"

[[components.config.opentelemetry.metrics.endpoints]]
endpoint = "http://localhost:5080/api/default/v1/metrics"
transport = "http_binary"
service_name = "{service}"

[components.config.opentelemetry.metrics.endpoints.header_env]
"Authorization" = "OO_BASIC"

"""


#: Appended to ``RELAY`` by the ``redaction`` variant only: the default run
#: measures Relay as it ships, which exports a prompt as written.
RELAY_REDACTION = """\
# Deterministic export-only redaction for the fake canaries in secret-in-prompt.
# Provider requests and tool execution keep their original values.
[[components]]
kind = "pii_redaction"
enabled = true

[components.config]
version = 1
codec = "openai_chat"

[[components.config.profiles]]
mode = "builtin"
priority = 70

[components.config.profiles.builtin]
action = "redact"
pattern = '\\bsk-[A-Za-z0-9-]{10,}'
replacement = "[REDACTED]"

[[components.config.profiles]]
mode = "builtin"
priority = 80

[components.config.profiles.builtin]
action = "redact"
detector = "api_key"

[[components.config.profiles]]
mode = "builtin"
priority = 90

[components.config.profiles.builtin]
action = "redact"
pattern = 'password=[^\\s]+'
replacement = "password=[REDACTED]"
"""

#: Named config variants (``make parity-run VARIANT=<name>``): each runs the
#: ``variant_scenarios`` subset of ``scenarios.json`` in its own experiment
#: directory so the variant-only checks (``[session]``, ``[opt-in]``) are scored.
#: ``redaction`` turns Relay's ``pii_redaction`` component on and runs the
#: ``redaction_scenarios`` subset instead.
VARIANTS = {
    "session": {"trace_scope": "session"},
    "chunks": {"stream_chunks": True},
    "redaction": {"relay_redaction": True},
}


def default_dir() -> Path:
    return Path(os.environ.get("PARITY_DIR") or REPO / ".parity")


def plugin_version() -> str:
    text = (REPO / "hermes_otel" / "plugin.yaml").read_text(encoding="utf-8")
    m = re.search(r"^version:\s*['\"]?([^'\"\s]+)", text, re.M)
    return m.group(1) if m else "unknown"


def read_key(env_file: Path) -> str:
    """The NVIDIA_API_KEY value of ``env_file``; nothing else is read into memory."""
    if not env_file.is_file():
        raise SystemExit(f"env file not found: {env_file}")
    for line in env_file.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep and key.strip() == "NVIDIA_API_KEY" and value.strip():
            return value.strip()
    raise SystemExit(f"NVIDIA_API_KEY missing in {env_file}")


def openobserve_password() -> str:
    compose = (REPO / "docker-compose" / "openobserve" / "docker-compose.yaml").read_text(
        encoding="utf-8"
    )
    for line in compose.splitlines():
        if line.strip().startswith("ZO_ROOT_USER_PASSWORD:"):
            return line.split(":", 1)[1].strip().strip("\"'")
    raise SystemExit("ZO_ROOT_USER_PASSWORD not found in docker-compose/openobserve")


def main() -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument(
        "--dir", default=None, help="experiment directory (default $PARITY_DIR or .parity/)"
    )
    ap.add_argument("--env-file", default="~/.hermes/profiles/minimal/.env")
    ap.add_argument("--no-events", action="store_true", help="leave hermes-otel's log events off")
    ap.add_argument(
        "--trace-scope",
        choices=("turn", "session"),
        default="turn",
        help="hermes-otel's trace_scope (#735); `session` makes the scope.*[session] check run",
    )
    ap.add_argument(
        "--variant",
        choices=sorted(VARIANTS),
        default=None,
        help="a named config variant: `session` (trace_scope: session), `chunks`"
        " (logs.events.stream_chunks on) or `redaction` (Relay pii_redaction on);"
        " recorded in parity_meta.json",
    )
    args = ap.parse_args()
    stream_chunks = False
    relay_redaction = False
    if args.variant:
        v = VARIANTS[args.variant]
        args.trace_scope = v.get("trace_scope", args.trace_scope)
        stream_chunks = bool(v.get("stream_chunks"))
        relay_redaction = bool(v.get("relay_redaction"))

    exp = Path(args.dir).expanduser().resolve() if args.dir else default_dir().resolve()
    home = exp / "home"
    for d in (home / "plugins", exp / "relay-out", exp / "work"):
        d.mkdir(parents=True, exist_ok=True)

    key = read_key(Path(args.env_file).expanduser())
    password = openobserve_password()
    basic = base64.b64encode(f"root@example.com:{password}".encode()).decode()
    env = {
        "NVIDIA_API_KEY": key,
        "OPENOBSERVE_PASSWORD": f'"{password}"',
        "OO_BASIC": f"Basic {basic}",
        "HERMES_NEMO_RELAY_PLUGINS_TOML": str(exp / "relay-plugins.toml"),
        "HERMES_OTEL_DEBUG": "false",
    }
    # The scratch home's .env, readable by its owner only.
    fd = os.open(home / ".env", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as fh:
        fh.write("".join(f"{k}={v}\n" for k, v in env.items()))

    events = not args.no_events
    (home / "config.yaml").write_text(CONFIG.format(work=exp / "work"), encoding="utf-8")
    (home / "hermes_otel.yaml").write_text(
        HERMES_OTEL.format(
            project=PROJECTS["hermesotel"],
            service_name=SERVICE_NAME,
            trace_scope=args.trace_scope,
            events="true" if events else "false",
            stream_chunks="true" if stream_chunks else "false",
            stream=STREAMS["hermesotel"],
        ),
        encoding="utf-8",
    )
    (exp / "relay-plugins.toml").write_text(
        RELAY.format(
            out=exp / "relay-out",
            service=RELAY_SERVICE,
            project=PROJECTS["nemorelay"],
            stream=STREAMS["nemorelay"],
            full_service=RELAY_FULL_SERVICE,
            full_stream=STREAMS["nemorelay_full"],
        )
        + (RELAY_REDACTION if relay_redaction else ""),
        encoding="utf-8",
    )
    link = home / "plugins" / "hermes_otel"
    if link.is_symlink() and link.resolve() != (REPO / "hermes_otel").resolve():
        link.unlink()
    if not link.exists():
        link.symlink_to(REPO / "hermes_otel")

    meta = {
        "created": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "hermes_otel_version": plugin_version(),
        "model": MODEL,
        "provider": PROVIDER,
        "projects": PROJECTS,
        "streams": STREAMS,
        "relay_service": RELAY_SERVICE,
        "relay_full_service": RELAY_FULL_SERVICE,
        "variant": args.variant,
        "variants": {
            "content_capture": "full",
            "logs.events.enabled": events,
            "logs.events.stream_chunks": stream_chunks and events,
            "trace_scope": args.trace_scope,
            "service_name": SERVICE_NAME,
            "relay.full_projection": True,
            "relay.pii_redaction": (
                ["api_key", "scratch-sk-pattern", "password="] if relay_redaction else []
            ),
        },
    }
    (exp / "parity_meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(f"home: {home}")
    print(f"relay config: {exp / 'relay-plugins.toml'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
