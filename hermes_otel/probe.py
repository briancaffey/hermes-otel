"""Backend reachability probe (#481, #595): one check per endpoint at init.

A backend that is down used to show up 30 s later as a failed export inside
the batch processor's worker thread, in a log line most users never see.
Now ``init()`` probes every endpoint the configured backends export to
(traces, metrics and logs endpoints) and logs one line per backend:
reachable, or unreachable with the error. Names are resolved on the init
thread (milliseconds); the connects, which can wait out a timeout, run on a
background thread so startup latency is unchanged.

An ``http://`` or ``https://`` endpoint is probed on its OTLP path (#595):
an empty, unauthenticated ``POST`` to that path, and the HTTP status decides.

- answers anything but 404 or 405: the path exists; reachable, with the
  status in the line (401/403 means the path is right and credentials are
  checked later, 400/415 means the body was refused as expected).
- answers 404 Not Found or 405 Method Not Allowed: the path is not the OTLP
  path of this server (wrong path prefix, the UI port instead of the OTLP
  port). Reported as misconfigured rather than reachable, since every export
  to it will be rejected.
- no answer: unreachable, with the error.

A bare ``host:port`` (gRPC, #469) or a ``grpc://`` target speaks HTTP/2, so it
is still a bare TCP connect and the line says TCP. The probe sends no
credentials and no telemetry; it runs once and nothing polls afterwards.
Exports are never gated on the result. ``probe_backends: false`` skips it.

Only the standard library is imported here.
"""

from __future__ import annotations

import re
import socket
import ssl
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple
from urllib.parse import urlsplit

DEFAULT_TIMEOUT_S = 2.0

#: HTTP statuses that mean the path is not an OTLP endpoint.
MISCONFIGURED_STATUSES = frozenset({404, 405})

_STATUS_LINE = re.compile(rb"^HTTP/\d(?:\.\d)?\s+(\d{3})")


@dataclass(frozen=True)
class ProbeResult:
    backend: str  # display name
    host: str
    port: int
    ok: bool
    ms: float  # time until the answer, or until the error
    error: str = ""  # empty when ok
    scheme: str = ""  # "http" / "https" for a path probe, "" for TCP only
    path: str = ""  # the path probed, "" for TCP only
    status: int = 0  # HTTP status observed, 0 for TCP only or no answer

    @property
    def target(self) -> str:
        return f"{self.host}:{self.port}"

    @property
    def misconfigured(self) -> bool:
        """The host answered, but not on this path (#595)."""
        return not self.ok and self.status in MISCONFIGURED_STATUSES

    def line(self) -> str:
        """The one startup-log line for this backend."""
        if self.ok and self.scheme:
            return (
                f"[hermes-otel] ✓ {self.backend} reachable at {self.target}{self.path} "
                f"(HTTP {self.status}, {self.ms:.0f} ms)"
            )
        if self.ok:
            return f"[hermes-otel] ✓ {self.backend} reachable at {self.target} ({self.ms:.0f} ms)"
        if self.misconfigured:
            return (
                f"[hermes-otel] ⚠ {self.backend} {self.target}{self.path} answered "
                f"HTTP {self.status} ({self.error}); check the endpoint path, "
                "every export to it will be rejected"
            )
        return (
            f"[hermes-otel] ⚠ {self.backend} unreachable at {self.target} ({self.error}); "
            "exports will be retried and dropped when the queue fills"
        )


def parse_host_port(endpoint: Any) -> Optional[Tuple[str, int]]:
    """``(host, port)`` from an OTLP endpoint URL, or None when it has no host.

    The default port is 80 for ``http``, 443 for ``https``, else 4318. A
    bare ``host:port`` (a gRPC target, #469) is read as that host and port.
    """
    text = str(endpoint or "").strip()
    try:
        parts = urlsplit(text if "://" in text else "//" + text)
        if "://" not in text and parts.port is None:
            return None
    except ValueError:
        return None
    if not parts.hostname:
        return None
    try:
        port = parts.port
    except ValueError:
        return None
    if port is None:
        port = {"http": 80, "https": 443}.get(parts.scheme, 4318)
    return parts.hostname, int(port)


def parse_http_endpoint(endpoint: Any) -> Optional[Tuple[str, str, int, str]]:
    """``(scheme, host, port, path)`` for an ``http://`` or ``https://`` OTLP
    endpoint, or None for a gRPC target or anything without a host."""
    text = str(endpoint or "").strip()
    if "://" not in text:
        return None
    try:
        parts = urlsplit(text)
    except ValueError:
        return None
    scheme = parts.scheme.lower()
    if scheme not in ("http", "https"):
        return None
    hp = parse_host_port(text)
    if hp is None:
        return None
    path = parts.path or "/"
    if parts.query:
        path = f"{path}?{parts.query}"
    return scheme, hp[0], hp[1], path


def resolve(host: str, port: int) -> Tuple[Optional[Tuple[int, Any]], str]:
    """``((family, sockaddr), "")`` for the first stream address of ``host``,
    or ``(None, error)``. Runs on the caller's thread: name resolution is
    kept off background threads on purpose, since a ``fork()`` while another
    thread is inside the resolver can crash the child on macOS, and Hermes
    spawns tool subprocesses right after init."""
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror:
        return None, "name does not resolve"
    except OSError as e:
        return None, e.strerror or e.__class__.__name__
    if not infos:
        return None, "name does not resolve"
    family, _type, _proto, _canon, sockaddr = infos[0]
    return (family, sockaddr), ""


def connect(
    address: Tuple[int, Any], timeout_s: float = DEFAULT_TIMEOUT_S
) -> Tuple[bool, float, str]:
    """``(ok, ms, error)`` for one TCP connect to a resolved address; never raises."""
    family, sockaddr = address
    start = time.perf_counter()
    try:
        with socket.socket(family, socket.SOCK_STREAM) as sock:
            sock.settimeout(timeout_s)
            sock.connect(sockaddr)
        return True, (time.perf_counter() - start) * 1000.0, ""
    except socket.timeout:
        return False, (time.perf_counter() - start) * 1000.0, f"timed out after {timeout_s:g} s"
    except OSError as e:
        return False, (time.perf_counter() - start) * 1000.0, e.strerror or e.__class__.__name__
    except Exception as e:  # pragma: no cover - defensive
        return False, (time.perf_counter() - start) * 1000.0, e.__class__.__name__


def probe_request(host: str, port: int, scheme: str, path: str) -> bytes:
    """The empty OTLP POST the path probe sends: no body, no credentials."""
    default_port = 443 if scheme == "https" else 80
    host_header = host if port == default_port else f"{host}:{port}"
    return (
        f"POST {path} HTTP/1.1\r\n"
        f"Host: {host_header}\r\n"
        "Content-Type: application/x-protobuf\r\n"
        "Content-Length: 0\r\n"
        "User-Agent: hermes-otel-probe\r\n"
        "Connection: close\r\n"
        "\r\n"
    ).encode("ascii", "replace")


def _read_status(sock: socket.socket) -> int:
    """The HTTP status code on the response's first line, or 0."""
    data = b""
    while b"\n" not in data and len(data) < 4096:
        chunk = sock.recv(4096)
        if not chunk:
            break
        data += chunk
    match = _STATUS_LINE.match(data)
    return int(match.group(1)) if match else 0


def http_probe(
    address: Tuple[int, Any],
    host: str,
    port: int,
    scheme: str,
    path: str,
    timeout_s: float = DEFAULT_TIMEOUT_S,
) -> Tuple[bool, float, int, str]:
    """``(ok, ms, status, error)`` for one empty POST to ``scheme://host:port/path``
    over a resolved address (#595); never raises.

    ``ok`` is True when the server answered any status except 404 and 405;
    ``status`` is the status it answered (0 when it did not answer).
    """
    family, sockaddr = address
    start = time.perf_counter()

    def elapsed() -> float:
        return (time.perf_counter() - start) * 1000.0

    sock: Optional[socket.socket] = None
    try:
        sock = socket.socket(family, socket.SOCK_STREAM)
        sock.settimeout(timeout_s)
        sock.connect(sockaddr)
        if scheme == "https":
            sock = ssl.create_default_context().wrap_socket(sock, server_hostname=host)
        sock.sendall(probe_request(host, port, scheme, path))
        status = _read_status(sock)
        ms = elapsed()
        if status == 0:
            return False, ms, 0, "no HTTP response"
        if status in MISCONFIGURED_STATUSES:
            return False, ms, status, f"HTTP {status}"
        return True, ms, status, ""
    except socket.timeout:
        return False, elapsed(), 0, f"timed out after {timeout_s:g} s"
    except ssl.SSLError as e:
        return False, elapsed(), 0, f"TLS handshake failed: {e.reason or e.__class__.__name__}"
    except OSError as e:
        return False, elapsed(), 0, e.strerror or e.__class__.__name__
    except Exception as e:  # pragma: no cover - defensive
        return False, elapsed(), 0, e.__class__.__name__
    finally:
        if sock is not None:
            try:
                sock.close()
            except OSError:  # pragma: no cover - defensive
                pass


def probe_tcp(
    host: str, port: int, timeout_s: float = DEFAULT_TIMEOUT_S
) -> Tuple[bool, float, str]:
    """``(ok, ms, error)`` for one resolve + connect on the calling thread; never raises."""
    address, error = resolve(host, port)
    if address is None:
        return False, 0.0, error
    return connect(address, timeout_s)


def _unreachable(backend: str, host: str, port: int, error: str, **kw: Any) -> ProbeResult:
    return ProbeResult(backend, host, port, False, 0.0, error, **kw)


def probe_endpoint(
    endpoint: Any, timeout_s: float = DEFAULT_TIMEOUT_S, backend: str = ""
) -> ProbeResult:
    """Resolve and probe one endpoint on the calling thread; never raises.

    An HTTP(S) endpoint is probed on its path (#595); a gRPC target is one
    TCP connect.
    """
    http = parse_http_endpoint(endpoint)
    parsed = parse_host_port(endpoint)
    if parsed is None:
        return _unreachable(backend, "", 0, "no host in endpoint")
    host, port = parsed
    address, error = resolve(host, port)
    if http is None:
        if address is None:
            return _unreachable(backend, host, port, error)
        ok, ms, err = connect(address, timeout_s)
        return ProbeResult(backend, host, port, ok, ms, err)
    scheme, _, _, path = http
    if address is None:
        return _unreachable(backend, host, port, error, scheme=scheme, path=path)
    ok, ms, status, err = http_probe(address, host, port, scheme, path, timeout_s)
    return ProbeResult(backend, host, port, ok, ms, err, scheme=scheme, path=path, status=status)


def backend_targets(backends: Iterable[Any]) -> List[Tuple[str, str, int]]:
    """``(display name, host, port)`` for every distinct host:port a backend
    exports to, in config order; a backend whose signals share one host:port
    is probed once, and two backends on the same host:port each get a line
    from the same connect."""
    out: List[Tuple[str, str, int]] = []
    for b in backends:
        name = str(getattr(b, "display_name", None) or getattr(b, "type", None) or "backend")
        endpoints = [getattr(b, "endpoint", None)]
        for attr, flag in (
            ("metrics_endpoint", "supports_metrics"),
            ("logs_endpoint", "supports_logs"),
        ):
            if getattr(b, flag, False) and getattr(b, attr, None):
                endpoints.append(getattr(b, attr))
        for ep in endpoints:
            parsed = parse_host_port(ep)
            if parsed is None:
                continue
            entry = (name, parsed[0], parsed[1])
            if entry not in out:
                out.append(entry)
    return out


def backend_endpoints(backends: Iterable[Any]) -> List[Tuple[str, str]]:
    """``(display name, endpoint)`` for every signal endpoint of every backend
    that has a host, in config order, without duplicates (#595): each endpoint
    is probed once, and two backends on the same endpoint each get a line from
    that one probe."""
    out: List[Tuple[str, str]] = []
    for b in backends:
        name = str(getattr(b, "display_name", None) or getattr(b, "type", None) or "backend")
        endpoints = [getattr(b, "endpoint", None)]
        for attr, flag in (
            ("metrics_endpoint", "supports_metrics"),
            ("logs_endpoint", "supports_logs"),
        ):
            if getattr(b, flag, False) and getattr(b, attr, None):
                endpoints.append(getattr(b, attr))
        for ep in endpoints:
            if parse_host_port(ep) is None:
                continue
            entry = (name, str(ep).strip())
            if entry not in out:
                out.append(entry)
    return out


def probe_backends(
    backends: Iterable[Any], timeout_s: float = DEFAULT_TIMEOUT_S
) -> List[ProbeResult]:
    """Resolve and probe every distinct endpoint once, on the calling thread;
    results in config order."""
    targets = backend_endpoints(backends)
    return _probe_all(targets, _resolve_all(targets), timeout_s)


def _resolve_all(
    targets: List[Tuple[str, str]],
) -> Dict[Tuple[str, int], Tuple[Optional[Tuple[int, Any]], str]]:
    keys = []
    for _n, endpoint in targets:
        hp = parse_host_port(endpoint)
        if hp is not None and hp not in keys:
            keys.append(hp)
    return {hp: resolve(hp[0], hp[1]) for hp in keys}


def _probe_all(
    targets: List[Tuple[str, str]],
    resolved: Dict[Tuple[str, int], Tuple[Optional[Tuple[int, Any]], str]],
    timeout_s: float,
) -> List[ProbeResult]:
    cache: Dict[Tuple[Any, ...], ProbeResult] = {}
    results: List[ProbeResult] = []
    for name, endpoint in targets:
        http = parse_http_endpoint(endpoint)
        host, port = parse_host_port(endpoint) or ("", 0)
        if http is not None:
            scheme, _, _, path = http
            key: Tuple[Any, ...] = ("http", scheme, host, port, path)
        else:
            scheme, path = "", ""
            key = ("tcp", host, port)
        if key not in cache:
            address, error = resolved[(host, port)]
            if address is None:
                cache[key] = _unreachable("", host, port, error, scheme=scheme, path=path)
            elif http is None:
                ok, ms, err = connect(address, timeout_s)
                cache[key] = ProbeResult("", host, port, ok, ms, err)
            else:
                ok, ms, status, err = http_probe(address, host, port, scheme, path, timeout_s)
                cache[key] = ProbeResult(
                    "", host, port, ok, ms, err, scheme=scheme, path=path, status=status
                )
        cached = cache[key]
        results.append(
            ProbeResult(
                name,
                cached.host,
                cached.port,
                cached.ok,
                cached.ms,
                cached.error,
                scheme=cached.scheme,
                path=cached.path,
                status=cached.status,
            )
        )
    return results


def start_probe(
    backends: Iterable[Any],
    on_done: Callable[[List[ProbeResult]], None],
    timeout_s: float = DEFAULT_TIMEOUT_S,
) -> Optional[threading.Thread]:
    """Resolve every target now (milliseconds, on this thread), then probe
    on a daemon thread and hand the results to ``on_done``; returns the
    thread (None when there is nothing to probe)."""
    targets = backend_endpoints(list(backends))
    if not targets:
        return None
    resolved = _resolve_all(targets)

    def run() -> None:
        try:
            on_done(_probe_all(targets, resolved, timeout_s))
        except Exception:  # pragma: no cover - the probe may never break init
            pass

    thread = threading.Thread(target=run, name="hermes-otel-probe", daemon=True)
    thread.start()
    return thread


# The unpatched function, for tests that restore it after the suite-wide no-op.
_real_start_probe = start_probe
