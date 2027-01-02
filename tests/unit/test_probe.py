"""#481: the reachability probe: URL parsing, one connect per host:port, a line per backend."""

from __future__ import annotations

import shutil
import socket
import subprocess
import sys
import threading

import pytest

from hermes_otel import probe
from hermes_otel.backends import _ResolvedBackend
from hermes_otel.probe import (
    NO_TLS,
    ProbeResult,
    backend_endpoints,
    backend_targets,
    parse_host_port,
    parse_http_endpoint,
    probe_backends,
    probe_endpoint,
    probe_request,
    probe_tcp,
    tls_options,
)


@pytest.fixture
def listener():
    """A listening socket on an ephemeral port that accepts and closes."""
    srv = socket.socket()
    srv.bind(("127.0.0.1", 0))
    srv.listen(1)
    stop = threading.Event()

    def accept():
        srv.settimeout(0.2)
        while not stop.is_set():
            try:
                conn, _ = srv.accept()
                conn.close()
            except socket.timeout:
                continue

    t = threading.Thread(target=accept, daemon=True)
    t.start()
    yield srv.getsockname()[1]
    stop.set()
    # Join before closing: closing under a blocked accept() raises EBADF in the
    # thread (a PytestUnhandledThreadExceptionWarning on CI).
    t.join()
    srv.close()


@pytest.fixture
def closed_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


class TestParse:
    @pytest.mark.parametrize(
        "url,expected",
        [
            ("http://localhost:4318/v1/traces", ("localhost", 4318)),
            ("https://api.honeycomb.io/v1/traces", ("api.honeycomb.io", 443)),
            ("http://collector/v1/traces", ("collector", 80)),
            ("grpc://otel:4317", ("otel", 4317)),
            ("http://[::1]:4318/v1/traces", ("::1", 4318)),
            ("  http://x:1/  ", ("x", 1)),
            # A gRPC target is a bare host:port (#469).
            ("localhost:4317", ("localhost", 4317)),
            ("telemetry.example:443", ("telemetry.example", 443)),
            ("[::1]:4317", ("::1", 4317)),
        ],
    )
    def test_host_and_port(self, url, expected):
        assert parse_host_port(url) == expected

    @pytest.mark.parametrize(
        "url", ["", None, "nonsense", "http://", "http://host:notaport/", "host:notaport"]
    )
    def test_no_host_is_none(self, url):
        assert parse_host_port(url) is None


class TestProbeTcp:
    def test_listening_port_is_reachable(self, listener):
        ok, ms, error = probe_tcp("127.0.0.1", listener, 1.0)
        assert ok and error == "" and ms >= 0

    def test_closed_port_is_refused(self, closed_port):
        # Windows retries a refused loopback connect for about two seconds
        # before it reports the refusal.
        timeout_s = 5.0 if sys.platform == "win32" else 1.0
        ok, _ms, error = probe_tcp("127.0.0.1", closed_port, timeout_s)
        assert not ok and "refused" in error.lower()

    def test_unknown_host_does_not_resolve(self, monkeypatch):
        # Patched, not a real lookup: on macOS a resolver call in the pytest
        # process makes a later subprocess fork crash (the refactor-check
        # tests run `git archive` after this file).
        def no_such(*_a, **_k):
            raise socket.gaierror(8, "nodename nor servname provided")

        monkeypatch.setattr(probe.socket, "getaddrinfo", no_such)
        ok, _ms, error = probe_tcp("no-such-host.invalid", 80, 1.0)
        assert not ok and error == "name does not resolve"

    def test_timeout_is_reported(self, monkeypatch):
        class Slow:
            def __init__(self, *_a, **_k):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *_a):
                return False

            def settimeout(self, _t):
                pass

            def connect(self, _addr):
                raise socket.timeout()

        monkeypatch.setattr(probe.socket, "socket", Slow)
        ok, _ms, error = probe_tcp("127.0.0.1", 4318, 0.25)
        assert not ok and error == "timed out after 0.25 s"


def _b(name, endpoint, **kw):
    return _ResolvedBackend(type="otlp", endpoint=endpoint, display_name=name, **kw)


class TestTargets:
    def test_signals_on_one_host_port_are_one_target(self):
        b = _b(
            "oo",
            "http://oo:5080/api/default/v1/traces",
            metrics_endpoint="http://oo:5080/api/default/v1/metrics",
            logs_endpoint="http://oo:5080/api/default/v1/logs",
            supports_logs=True,
        )
        assert backend_targets([b]) == [("oo", "oo", 5080)]

    def test_a_metrics_store_on_another_port_is_its_own_target(self):
        b = _b("g", "http://g:4000/v1/traces", metrics_endpoint="http://g:4001/v1/metrics")
        assert backend_targets([b]) == [("g", "g", 4000), ("g", "g", 4001)]

    def test_unsupported_signal_endpoints_are_skipped(self):
        b = _b(
            "t",
            "http://t:1/v1/traces",
            metrics_endpoint="http://t:2/v1/metrics",
            supports_metrics=False,
            logs_endpoint="http://t:3/v1/logs",
            supports_logs=False,
        )
        assert backend_targets([b]) == [("t", "t", 1)]

    def test_unparseable_endpoint_is_skipped(self):
        assert backend_targets([_b("x", "nonsense")]) == []

    def test_two_backends_on_one_host_port_connect_once_and_each_get_a_line(self, monkeypatch):
        calls = []

        def fake(address, host, port, scheme, path, timeout_s, tls=None):
            calls.append((address[1], path))
            return True, 1.0, 401, ""

        monkeypatch.setattr(probe, "resolve", lambda h, p: ((2, (h, p)), ""))
        monkeypatch.setattr(probe, "http_probe", fake)
        results = probe_backends([_b("a", "http://h:1/v1/traces"), _b("b", "http://h:1/v1/traces")])
        assert calls == [(("h", 1), "/v1/traces")]
        assert [(r.backend, r.ok) for r in results] == [("a", True), ("b", True)]

    def test_grpc_targets_on_one_host_port_connect_once(self, monkeypatch):
        calls = []

        def fake(address, timeout_s):
            calls.append(address[1])
            return True, 1.0, ""

        monkeypatch.setattr(probe, "resolve", lambda h, p: ((2, (h, p)), ""))
        monkeypatch.setattr(probe, "connect", fake)
        results = probe_backends([_b("a", "h:4317"), _b("b", "h:4317")])
        assert calls == [("h", 4317)]
        assert [(r.backend, r.ok, r.status) for r in results] == [("a", True, 0), ("b", True, 0)]


class TestResultLine:
    def test_reachable_and_unreachable_lines(self):
        ok = ProbeResult("jaeger", "localhost", 4318, True, 2.6)
        assert ok.line() == "[hermes-otel] ✓ jaeger reachable at localhost:4318 (3 ms)"
        bad = ProbeResult("lgtm", "localhost", 4318, False, 1.0, "Connection refused")
        assert bad.line().startswith(
            "[hermes-otel] ⚠ lgtm unreachable at localhost:4318 (Connection refused)"
        )


class TestStartProbe:
    def test_runs_off_thread_and_reports(self, http_status_server, listener):
        got = []
        done = threading.Event()

        def on_done(results):
            got.extend(results)
            done.set()

        t = probe._real_start_probe(
            [
                _b("l", f"http://127.0.0.1:{http_status_server['port']}/v1/traces"),
                _b("g", f"127.0.0.1:{listener}"),
            ],
            on_done,
            2.0,
        )
        assert t is not None and t.daemon
        assert done.wait(5.0)
        assert [(r.backend, r.ok, r.status) for r in got] == [("l", True, 401), ("g", True, 0)]

    def test_nothing_to_probe(self):
        assert probe._real_start_probe([], lambda r: None) is None
        assert probe._real_start_probe([_b("x", "nonsense")], lambda r: None) is None

    def test_unresolvable_host_is_reported_without_a_connect(self, monkeypatch):
        monkeypatch.setattr(probe, "resolve", lambda h, p: (None, "name does not resolve"))
        monkeypatch.setattr(probe, "connect", lambda *a, **k: (_ for _ in ()).throw(AssertionError))
        got = []
        done = threading.Event()
        t = probe._real_start_probe(
            [_b("x", "http://no-such-host.invalid:1/v1/traces")],
            lambda r: (got.extend(r), done.set()),
            1.0,
        )
        assert t is not None and done.wait(5.0)
        assert [(r.ok, r.error) for r in got] == [(False, "name does not resolve")]


@pytest.fixture
def http_status_server():
    """A local HTTP server that answers every POST with the status it is given."""
    from http.server import BaseHTTPRequestHandler, HTTPServer

    state = {"status": 401, "requests": []}
    srv = HTTPServer(("127.0.0.1", 0), None)
    HTTPServer_ = srv

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):  # noqa: N802 - http.server's spelling
            state["requests"].append(
                (self.path, self.headers.get("Content-Length"), self.headers.get("Content-Type"))
            )
            length = int(self.headers.get("Content-Length") or 0)
            if length:
                self.rfile.read(length)
            self.send_response(state["status"])
            if state.get("location"):
                self.send_header("Location", state["location"])
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *_a):
            pass

    HTTPServer_.RequestHandlerClass = Handler
    thread = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
    thread.start()
    state["port"] = srv.server_address[1]
    yield state
    srv.shutdown()
    thread.join(5.0)
    srv.server_close()


class TestParseHttp:
    @pytest.mark.parametrize(
        "url,expected",
        [
            ("http://localhost:4318/v1/traces", ("http", "localhost", 4318, "/v1/traces")),
            (
                "https://api.honeycomb.io/v1/traces",
                ("https", "api.honeycomb.io", 443, "/v1/traces"),
            ),
            ("http://collector/v1/metrics?x=1", ("http", "collector", 80, "/v1/metrics?x=1")),
            ("https://otel.example", ("https", "otel.example", 443, "/")),
            # A gRPC target is a bare host:port, so it stays a TCP-only probe.
            ("localhost:4317", None),
            ("grpc://otel:4317", None),
            ("nonsense", None),
            ("", None),
            (None, None),
            ("http://", None),
        ],
    )
    def test_http_endpoint_fields(self, url, expected):
        assert parse_http_endpoint(url) == expected


class TestHttpProbe:
    def test_empty_post_goes_to_the_otlp_path_without_credentials(self, http_status_server):
        port = http_status_server["port"]
        endpoint = f"http://127.0.0.1:{port}/api/default/v1/traces"
        result = probe_endpoint(endpoint, 2.0, backend="oo")
        assert result.ok and result.status == 401 and result.error == ""
        assert (result.scheme, result.path) == ("http", "/api/default/v1/traces")
        assert http_status_server["requests"] == [
            ("/api/default/v1/traces", "0", "application/x-protobuf")
        ]

    @pytest.mark.parametrize("status", [200, 400, 401, 403, 415, 500])
    def test_any_answer_but_404_405_is_reachable(self, http_status_server, status):
        http_status_server["status"] = status
        port = http_status_server["port"]
        result = probe_endpoint(f"http://127.0.0.1:{port}/v1/traces", 2.0)
        assert result.ok and not result.misconfigured and result.status == status

    @pytest.mark.parametrize("status", [404, 405])
    def test_404_and_405_are_misconfigured_not_reachable(self, http_status_server, status):
        http_status_server["status"] = status
        port = http_status_server["port"]
        result = probe_endpoint(f"http://127.0.0.1:{port}/v1/traces", 2.0)
        assert not result.ok and result.misconfigured and result.status == status
        line = result.line()
        assert "answered HTTP" in line and "check the endpoint path" in line
        assert "✓" not in line

    def test_a_closed_port_is_unreachable(self, closed_port):
        result = probe_endpoint(f"http://127.0.0.1:{closed_port}/v1/traces", 2.0)
        assert not result.ok and result.status == 0 and not result.misconfigured
        assert result.error

    def test_a_bare_grpc_target_is_a_tcp_connect(self, listener):
        result = probe_endpoint(f"127.0.0.1:{listener}", 1.0)
        assert result.ok and result.status == 0 and result.scheme == ""
        assert result.line().startswith("[hermes-otel] ✓  reachable at 127.0.0.1:")

    def test_an_endpoint_without_a_host_is_not_ok(self):
        result = probe_endpoint("nonsense")
        assert not result.ok and result.error == "no host in endpoint"

    def test_tls_handshake_failure_is_reported(self, http_status_server):
        port = http_status_server["port"]
        # The plain-HTTP server cannot answer a TLS ClientHello.
        result = probe_endpoint(f"https://127.0.0.1:{port}/v1/traces", 2.0)
        assert not result.ok and result.status == 0 and result.error

    def test_probe_request_names_the_path_and_the_host(self):
        req = probe_request("otel.example", 4318, "http", "/v1/logs").decode()
        assert req.startswith("POST /v1/logs HTTP/1.1\r\n")
        assert "Host: otel.example:4318\r\n" in req
        assert "Authorization" not in req and "api-key" not in req
        default_port = probe_request("otel.example", 443, "https", "/v1/traces").decode()
        assert "Host: otel.example\r\n" in default_port


class TestEndpointDedupe:
    def test_each_endpoint_is_probed_once_and_both_backends_get_a_line(self, monkeypatch):
        probed = []

        def fake(address, host, port, scheme, path, timeout_s, tls=None):
            probed.append(path)
            return True, 1.0, 401, ""

        monkeypatch.setattr(probe, "resolve", lambda h, p: ((2, (h, p)), ""))
        monkeypatch.setattr(probe, "http_probe", fake)
        results = probe_backends(
            [
                _b("a", "http://h:4318/v1/traces"),
                _b("b", "http://h:4318/v1/traces"),
                _b("c", "http://h:4318/v1/metrics"),
            ]
        )
        assert probed == ["/v1/traces", "/v1/metrics"]
        assert [(r.backend, r.ok, r.path) for r in results] == [
            ("a", True, "/v1/traces"),
            ("b", True, "/v1/traces"),
            ("c", True, "/v1/metrics"),
        ]

    def test_endpoints_keep_config_order_and_skip_unsupported_signals(self):
        b = _b(
            "t",
            "http://t:1/v1/traces",
            metrics_endpoint="http://t:2/v1/metrics",
            supports_metrics=False,
            logs_endpoint="http://t:3/v1/logs",
            supports_logs=True,
        )
        assert backend_endpoints([b]) == [
            ("t", "http://t:1/v1/traces", NO_TLS),
            ("t", "http://t:3/v1/logs", NO_TLS),
        ]


class TestResultLinesForPaths:
    def test_http_reachable_line_carries_status_and_path(self):
        ok = ProbeResult(
            "phoenix", "localhost", 6006, True, 2.4, scheme="http", path="/v1/traces", status=401
        )
        assert ok.line() == (
            "[hermes-otel] ✓ phoenix reachable at localhost:6006/v1/traces (HTTP 401, 2 ms)"
        )

    def test_misconfigured_line_says_every_export_will_be_rejected(self):
        bad = ProbeResult(
            "jaeger",
            "localhost",
            16686,
            False,
            1.0,
            "HTTP 404",
            scheme="http",
            path="/v1/traces",
            status=404,
        )
        assert bad.line() == (
            "[hermes-otel] ⚠ jaeger localhost:16686/v1/traces answered HTTP 404 (HTTP 404); "
            "check the endpoint path, every export to it will be rejected"
        )


class TestRedirect:
    """An export is a POST and does not survive a redirect, so a 3xx answer is
    a wrong endpoint, not a reachable one."""

    @pytest.mark.parametrize("status", [301, 302, 307, 308])
    def test_a_redirect_is_misconfigured_and_names_the_location(self, http_status_server, status):
        http_status_server["status"] = status
        http_status_server["location"] = "https://otlp.example.test/v1/traces"
        result = probe_endpoint(f"http://127.0.0.1:{http_status_server['port']}/v1/traces", 2.0)
        assert not result.ok and result.status == status
        assert result.redirected and result.misconfigured
        assert result.location == "https://otlp.example.test/v1/traces"
        line = ProbeResult(
            "Collector",
            result.host,
            result.port,
            False,
            1.0,
            result.error,
            scheme="http",
            path="/v1/traces",
            status=status,
            location=result.location,
        ).line()
        assert f"HTTP {status}" in line
        assert "a redirect to https://otlp.example.test/v1/traces" in line
        assert "does not follow a redirect" in line

    def test_a_redirect_without_a_location(self, http_status_server):
        http_status_server["status"] = 302
        result = probe_endpoint(f"http://127.0.0.1:{http_status_server['port']}/v1/traces", 2.0)
        assert result.redirected and result.location == ""
        assert (
            "(a redirect);"
            in ProbeResult(
                "x", "h", 1, False, 1.0, result.error, scheme="http", path="/p", status=302
            ).line()
        )


class TestTlsOptions:
    def test_entry_files_win_over_the_sdk_variables(self, monkeypatch):
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_CERTIFICATE", "/env/global.pem")
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE", "/env/metrics.pem")
        b = _b("x", "https://h/v1/traces", certificate_file="/entry/ca.pem")
        assert tls_options(b, "traces") == ("/entry/ca.pem", None, None)
        assert tls_options(b, "metrics") == ("/entry/ca.pem", None, None)

    def test_signal_variable_then_global_variable(self, monkeypatch):
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_CERTIFICATE", "/env/global.pem")
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE", "/env/metrics.pem")
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE", "/env/client.pem")
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_CLIENT_KEY", "/env/client.key")
        b = _b("x", "https://h/v1/traces")
        assert tls_options(b, "traces") == ("/env/global.pem", "/env/client.pem", "/env/client.key")
        assert tls_options(b, "metrics")[0] == "/env/metrics.pem"

    def test_nothing_set_is_the_default_trust(self, monkeypatch):
        for name in ("CERTIFICATE", "CLIENT_CERTIFICATE", "CLIENT_KEY"):
            monkeypatch.delenv(f"OTEL_EXPORTER_OTLP_{name}", raising=False)
            monkeypatch.delenv(f"OTEL_EXPORTER_OTLP_TRACES_{name}", raising=False)
        assert tls_options(_b("x", "https://h/v1/traces")) == NO_TLS

    def test_an_https_entry_carries_its_files_and_an_http_entry_none(self, monkeypatch):
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_CERTIFICATE", "/env/global.pem")
        secure = _b("s", "https://h/v1/traces", certificate_file="/entry/ca.pem")
        plain = _b("p", "http://h:4318/v1/traces")
        assert backend_endpoints([secure, plain]) == [
            ("s", "https://h/v1/traces", ("/entry/ca.pem", None, None)),
            ("p", "http://h:4318/v1/traces", NO_TLS),
        ]

    def test_an_unreadable_ca_file_is_an_error_not_a_crash(self, closed_port, tmp_path, listener):
        result = probe_endpoint(
            f"https://127.0.0.1:{listener}/v1/traces",
            2.0,
            tls=(str(tmp_path / "nope.pem"), None, None),
        )
        assert not result.ok and result.status == 0 and result.error


OPENSSL = shutil.which("openssl")


@pytest.fixture(scope="module")
def private_ca_server(tmp_path_factory):
    """An HTTPS server on localhost whose certificate only a private CA file vouches for."""
    import ssl
    from http.server import BaseHTTPRequestHandler, HTTPServer

    root = tmp_path_factory.mktemp("probe-tls")
    cert, key = root / "server.pem", root / "server.key"
    subprocess.run(
        [
            OPENSSL,
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "1",
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=DNS:localhost,IP:127.0.0.1",
            "-addext",
            "basicConstraints=critical,CA:TRUE",
            "-keyout",
            str(key),
            "-out",
            str(cert),
        ],
        check=True,
        capture_output=True,
    )

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):  # noqa: N802 - http.server's spelling
            self.send_response(401)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *_a):
            pass

    srv = HTTPServer(("127.0.0.1", 0), Handler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(str(cert), str(key))
    srv.socket = context.wrap_socket(srv.socket, server_side=True)
    thread = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
    thread.start()
    yield {"port": srv.server_address[1], "ca": str(cert)}
    srv.shutdown()
    thread.join(5.0)
    srv.server_close()


@pytest.mark.skipif(OPENSSL is None, reason="needs the openssl program")
class TestPrivateCa:
    """A backend behind a private CA exports fine with ``certificate_file``;
    the probe must say reachable for it, not "TLS handshake failed"."""

    def test_the_entrys_ca_file_is_trusted(self, private_ca_server):
        url = f"https://127.0.0.1:{private_ca_server['port']}/v1/traces"
        result = probe_endpoint(url, 5.0, tls=(private_ca_server["ca"], None, None))
        assert result.ok and result.status == 401, result.error

    def test_without_it_the_certificate_is_not_trusted(self, private_ca_server, monkeypatch):
        monkeypatch.delenv("REQUESTS_CA_BUNDLE", raising=False)
        monkeypatch.delenv("CURL_CA_BUNDLE", raising=False)
        url = f"https://127.0.0.1:{private_ca_server['port']}/v1/traces"
        result = probe_endpoint(url, 5.0)
        assert not result.ok and result.status == 0
        assert result.error.startswith("TLS certificate not trusted")

    def test_requests_ca_bundle_is_honoured_like_the_exporter(self, private_ca_server, monkeypatch):
        monkeypatch.setenv("REQUESTS_CA_BUNDLE", private_ca_server["ca"])
        url = f"https://127.0.0.1:{private_ca_server['port']}/v1/traces"
        assert probe_endpoint(url, 5.0).ok

    def test_a_backend_entry_with_certificate_file_is_reachable(self, private_ca_server):
        url = f"https://127.0.0.1:{private_ca_server['port']}/v1/traces"
        b = _b("Private", url, certificate_file=private_ca_server["ca"])
        (result,) = probe_backends([b], 5.0)
        assert result.ok and result.status == 401, result.error
        assert "✓ Private reachable" in result.line()
