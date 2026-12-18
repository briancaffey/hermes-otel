#!/usr/bin/env python3
"""Print the installed OpenTelemetry package versions.

    python scripts/otel_versions.py                     # the versions
    python scripts/otel_versions.py --not-older-than-lock   # exit 1 if the SDK is older than uv.lock's

The ``test-otel-newest`` job (``make ci-newest``) runs the suite in a venv
that ignores ``uv.lock``. ``--not-older-than-lock`` is its guard: if that venv
ever resolves to something older than the lock, the job is not testing the
newest release, so it fails. Equal is fine and is said out loud: the lock
already holds the newest release (it does since Python 3.9 was dropped, which
had held the lock's first entry back), and the job runs ahead of the lock
again as soon as upstream releases.
"""

from __future__ import annotations

import argparse
import re
import sys
from importlib import metadata
from pathlib import Path

PACKAGES = (
    "opentelemetry-api",
    "opentelemetry-sdk",
    "opentelemetry-exporter-otlp-proto-http",
    "opentelemetry-exporter-otlp-proto-grpc",
    "opentelemetry-instrumentation-logging",
)


def locked_version(package: str, lock: Path) -> str:
    """The version ``uv.lock`` holds for ``package``."""
    match = re.search(
        rf'^name = "{re.escape(package)}"\nversion = "([^"]+)"', lock.read_text("utf-8"), re.M
    )
    if match is None:
        raise SystemExit(f"{package} is not in {lock}")
    return match.group(1)


def release(version: str) -> tuple:
    """``1.46.1`` -> ``(1, 46, 1)``; enough for final releases, which is all the pins admit."""
    return tuple(int(part) for part in re.findall(r"\d+", version)[:3])


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--not-older-than-lock", action="store_true")
    args = ap.parse_args()

    for package in PACKAGES:
        print(f"{package}=={metadata.version(package)}")
    if not args.not_older_than_lock:
        return 0

    installed = metadata.version("opentelemetry-sdk")
    locked = locked_version("opentelemetry-sdk", Path(__file__).resolve().parent.parent / "uv.lock")
    if release(installed) < release(locked):
        print(
            f"opentelemetry-sdk {installed} is older than uv.lock's {locked}: "
            "this run is not testing the newest release",
            file=sys.stderr,
        )
        return 1
    if release(installed) == release(locked):
        print(f"opentelemetry-sdk {installed} is the version uv.lock holds: the lock is current")
    else:
        print(f"opentelemetry-sdk {installed} is newer than uv.lock's {locked}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
