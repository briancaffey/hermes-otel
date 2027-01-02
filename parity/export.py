"""Pull what both instrumentations recorded during a parity run into ``DIR/data/``.

    python3 parity/export.py [--dir DIR]

DIR defaults to ``$PARITY_DIR`` or ``.parity/``. Sources, per arm (``hermesotel`` =
the hermes-otel plugin, ``nemorelay`` = NeMo Relay), named in ``DIR/parity_meta.json``:

- OpenObserve: traces and logs from the arm's stream, metrics by service
- Phoenix: the arm's project's spans that started inside the run's window
- hermes-otel's local store (the plugin's own record) and Relay's ATOF file

The window is the run manifest's first turn minus 15 seconds to now. Exporters
batch and OpenObserve ingests with a lag: on the first quick run Relay's last
spans and its metric points were not queryable until about a minute after the
last turn, so the export waits until ``--settle`` seconds (default 90) have
passed since the last turn ended. Phoenix
projects keep every earlier run, so its spans are filtered to that window too.
Writes ``data/oo_traces_<arm>.json``, ``oo_logs_<arm>.json``,
``oo_metrics_<arm>.json``, ``phoenix_<arm>.json``, Relay's separate
``oo_traces_nemorelay_full.json`` / ``oo_logs_nemorelay_full.json`` (#754),
``export_summary.json`` and a copy of ``parity_meta.json``. Credentials come
from the scratch home's ``.env``.

Changes from ``experiments/nemo-relay/export_data.py``: the window filter on
Phoenix (that script took a project's whole history), metrics by the configured
``service_name`` as well as the default ``hermes-agent``, and parity-specific
projects and streams.

Standard library only.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import shutil
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
OO = "http://localhost:5080"
PHOENIX = "http://localhost:6006"
DEFAULT_PROJECTS = {"hermesotel": "parity-hermes-otel", "nemorelay": "parity-nemo-relay"}
DEFAULT_STREAMS = {
    "hermesotel": "parity_hermesotel",
    "nemorelay": "parity_nemorelay",
    "nemorelay_full": "parity_nemorelay_full",
}
WINDOW_MARGIN_S = 15


def _env(path: Path) -> dict:
    out = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep:
            out[key] = value
    return out


def _post(url: str, body: dict, headers: dict) -> dict:
    req = urllib.request.Request(
        url, json.dumps(body).encode(), {"content-type": "application/json", **headers}
    )
    return json.load(urllib.request.urlopen(req, timeout=120))


def _get(url: str, headers: dict) -> dict:
    return json.load(urllib.request.urlopen(urllib.request.Request(url, None, headers), timeout=60))


def oo_search(kind: str, sql: str, start_us: int, end_us: int, auth: dict) -> list:
    rows, offset, page = [], 0, 1000
    while True:
        body = {
            "query": {
                "sql": sql,
                "start_time": start_us,
                "end_time": end_us,
                "from": offset,
                "size": page,
            }
        }
        try:
            hits = _post(f"{OO}/api/default/_search?type={kind}", body, auth)["hits"]
        except urllib.error.HTTPError as exc:
            if exc.code in (400, 404):  # the stream does not exist (nothing was sent)
                return rows
            raise
        rows.extend(hits)
        if len(hits) < page:
            return rows
        offset += page


def _iso_to_us(text: str) -> int:
    t = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    return int(t.timestamp() * 1e6)


def phoenix_spans(project: str, start_us: int) -> list:
    spans, cursor = [], None
    query = """
    query($after: String) { projects(first: 200) { edges { node { name
      spans(first: 200, after: $after) { pageInfo { hasNextPage endCursor }
        edges { node { name spanKind statusCode startTime endTime parentId spanId
          trace { traceId } tokenCountTotal tokenCountPrompt tokenCountCompletion
          input { value } output { value } attributes } } } } } } }
    """
    while True:
        data = _post(f"{PHOENIX}/graphql", {"query": query, "variables": {"after": cursor}}, {})
        node = next(
            (e["node"] for e in data["data"]["projects"]["edges"] if e["node"]["name"] == project),
            None,
        )
        if node is None:
            return spans
        for edge in node["spans"]["edges"]:
            span = edge["node"]
            if span.get("startTime") and _iso_to_us(span["startTime"]) < start_us:
                continue
            span["attributes"] = json.loads(span["attributes"] or "{}")
            spans.append(span)
        info = node["spans"]["pageInfo"]
        if not info["hasNextPage"]:
            return spans
        cursor = info["endCursor"]


def main() -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--dir", "--exp", dest="exp", default=None)
    ap.add_argument("--settle", type=float, default=90.0, help="seconds after the last turn")
    args = ap.parse_args()
    exp = Path(args.exp or os.environ.get("PARITY_DIR") or REPO / ".parity")
    manifest_path = exp / "manifest.json"
    if not manifest_path.exists():
        sys.exit(f"no run manifest at {manifest_path}; run parity/run.py first")
    data = exp / "data"
    data.mkdir(exist_ok=True)
    meta = (
        json.loads((exp / "parity_meta.json").read_text(encoding="utf-8"))
        if (exp / "parity_meta.json").exists()
        else {}
    )
    projects = meta.get("projects") or DEFAULT_PROJECTS
    streams = meta.get("streams") or DEFAULT_STREAMS
    auth = {"Authorization": _env(exp / "home" / ".env")["OO_BASIC"]}
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    records = manifest["turns"] if isinstance(manifest, dict) else manifest
    if not records:
        sys.exit("the manifest has no turns")
    wait = max(r.get("end_unix") or 0 for r in records) + args.settle - time.time()
    if wait > 0:
        print(f"waiting {wait:.0f} s for the exporters and ingest to settle", file=sys.stderr)
        time.sleep(wait)
    # Every turn's start is taken before its process starts, so a small margin
    # is enough; two minutes let an earlier run's last log records (another
    # directory, the same streams) into this export.
    start_us = int((min(r["start_unix"] for r in records) - WINDOW_MARGIN_S) * 1e6)
    end_us = int((time.time() + 60) * 1e6)
    summary = {"window": [start_us, end_us], "token": manifest.get("token")}

    for arm in ("hermesotel", "nemorelay"):
        stream = streams[arm]
        traces = oo_search("traces", f'SELECT * FROM "{stream}"', start_us, end_us, auth)
        logs = oo_search("logs", f'SELECT * FROM "{stream}"', start_us, end_us, auth)
        (data / f"oo_traces_{arm}.json").write_text(json.dumps(traces), encoding="utf-8")
        (data / f"oo_logs_{arm}.json").write_text(json.dumps(logs), encoding="utf-8")
        px = phoenix_spans(projects[arm], start_us)
        (data / f"phoenix_{arm}.json").write_text(json.dumps(px), encoding="utf-8")
        summary[arm] = {"oo_spans": len(traces), "oo_logs": len(logs), "phoenix_spans": len(px)}

    # Relay's `full` projection has its own stream and service (#754). Older
    # experiment metadata has no full stream, so those exports remain readable.
    full_stream = streams.get("nemorelay_full")
    if full_stream:
        full_traces = oo_search("traces", f'SELECT * FROM "{full_stream}"', start_us, end_us, auth)
        full_logs = oo_search("logs", f'SELECT * FROM "{full_stream}"', start_us, end_us, auth)
        (data / "oo_traces_nemorelay_full.json").write_text(
            json.dumps(full_traces), encoding="utf-8"
        )
        (data / "oo_logs_nemorelay_full.json").write_text(json.dumps(full_logs), encoding="utf-8")
        summary["nemorelay"]["full_oo_spans"] = len(full_traces)
        summary["nemorelay"]["full_oo_logs"] = len(full_logs)

    # Metrics: OpenObserve keeps one stream per metric; split by service.name.
    ours_services = [
        s for s in ((meta.get("variants") or {}).get("service_name"), "hermes-agent") if s
    ]
    services = {
        "hermesotel": ours_services,
        "nemorelay": [meta.get("relay_service") or "nemo-relay-arm"],
    }
    names = [s["name"] for s in _get(f"{OO}/api/default/streams?type=metrics", auth)["list"]]
    metrics = {arm: {} for arm in services}
    for name in names:
        for arm, svc in services.items():
            in_list = ", ".join(f"'{s}'" for s in svc)
            sql = f'SELECT * FROM "{name}" WHERE service_name IN ({in_list})'
            try:
                rows = oo_search("metrics", sql, start_us, end_us, auth)
            except (urllib.error.URLError, ValueError, KeyError):
                continue
            if rows:
                metrics[arm][name] = rows
    for arm in services:
        (data / f"oo_metrics_{arm}.json").write_text(json.dumps(metrics[arm]), encoding="utf-8")
        summary[arm]["metric_streams"] = len(metrics[arm])

    # The two local records.
    atof = exp / "relay-out" / "events.jsonl"
    if atof.exists():
        shutil.copy(atof, data / "relay_atof.jsonl")
        summary["nemorelay"]["atof_events"] = sum(1 for _ in atof.open(encoding="utf-8"))
    db = exp / "home" / "hermes_otel_local.db"
    if db.exists():
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
        con.row_factory = sqlite3.Row
        try:
            rows = [dict(r) for r in con.execute("select * from events")]
        except sqlite3.Error:
            rows = []
        finally:
            con.close()
        for row in rows:
            try:
                row["data"] = json.loads(row["data"])
            except (TypeError, ValueError, KeyError):
                pass
        (data / "local_store_events.json").write_text(
            json.dumps(rows, default=str), encoding="utf-8"
        )
        summary["hermesotel"]["local_store_events"] = len(rows)
    if meta:
        (data / "parity_meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    (data / "export_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
