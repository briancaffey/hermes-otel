"""Pull everything both instrumentations recorded for the run into JSON files.

Sources, per arm (``hermesotel`` = the hermes-otel plugin, ``nemorelay`` = NeMo Relay):

- OpenObserve: traces and logs from the arm's stream, metrics by service
- Phoenix: every span of the arm's project, with its raw attributes
- hermes-otel's live store (the plugin's own record) and Relay's ATOF file

Usage: python export_data.py --exp <experiment dir>
Writes <experiment dir>/data/*.json. Reads credentials from the scratch home's .env.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import time
import urllib.request
from pathlib import Path

OO = "http://localhost:5080"
PHOENIX = "http://localhost:6006"
ARMS = {
    "hermesotel": {"stream": "hermesotel", "project": "cmp-hermes-otel"},
    "nemorelay": {"stream": "nemorelay", "project": "cmp-nemo-relay"},
}


def _env(path: Path) -> dict:
    out = {}
    for line in path.read_text().splitlines():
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
        hits = _post(f"{OO}/api/default/_search?type={kind}", body, auth)["hits"]
        rows.extend(hits)
        if len(hits) < page:
            return rows
        offset += page


def phoenix_spans(project: str) -> list:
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
            span["attributes"] = json.loads(span["attributes"] or "{}")
            spans.append(span)
        info = node["spans"]["pageInfo"]
        if not info["hasNextPage"]:
            return spans
        cursor = info["endCursor"]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--exp", required=True)
    args = ap.parse_args()
    exp = Path(args.exp)
    data = exp / "data"
    data.mkdir(exist_ok=True)
    auth = {"Authorization": _env(exp / "home" / ".env")["OO_BASIC"]}
    manifest = json.loads((exp / "manifest.json").read_text())
    records = manifest["turns"] if isinstance(manifest, dict) else manifest
    start_us = int((min(r["start_unix"] for r in records) - 120) * 1e6)
    end_us = int((time.time() + 60) * 1e6)
    summary = {"window": [start_us, end_us]}

    for arm, cfg in ARMS.items():
        stream = cfg["stream"]
        traces = oo_search("traces", f'SELECT * FROM "{stream}"', start_us, end_us, auth)
        logs = oo_search("logs", f'SELECT * FROM "{stream}"', start_us, end_us, auth)
        (data / f"oo_traces_{arm}.json").write_text(json.dumps(traces))
        (data / f"oo_logs_{arm}.json").write_text(json.dumps(logs))
        px = phoenix_spans(cfg["project"])
        (data / f"phoenix_{arm}.json").write_text(json.dumps(px))
        summary[arm] = {"oo_spans": len(traces), "oo_logs": len(logs), "phoenix_spans": len(px)}

    # Metrics: OpenObserve keeps one stream per metric; split by service.name.
    services = {"hermesotel": "hermes-agent", "nemorelay": "nemo-relay-arm"}
    names = [s["name"] for s in _get(f"{OO}/api/default/streams?type=metrics", auth)["list"]]
    metrics = {arm: {} for arm in ARMS}
    for name in names:
        for arm, service in services.items():
            sql = f"SELECT * FROM \"{name}\" WHERE service_name = '{service}'"
            try:
                rows = oo_search("metrics", sql, start_us, end_us, auth)
            except Exception:
                continue
            if rows:
                metrics[arm][name] = rows
    for arm in ARMS:
        (data / f"oo_metrics_{arm}.json").write_text(json.dumps(metrics[arm]))
        summary[arm]["metric_streams"] = len(metrics[arm])

    # The two local records.
    atof = exp / "relay-out" / "events.jsonl"
    if atof.exists():
        shutil.copy(atof, data / "relay_atof.jsonl")
        summary["nemorelay"]["atof_events"] = sum(1 for _ in atof.open())
    db = exp / "home" / "hermes_otel_live.db"
    if db.exists():
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
        con.row_factory = sqlite3.Row
        rows = [dict(r) for r in con.execute("select * from events")]
        for row in rows:
            try:
                row["data"] = json.loads(row["data"])
            except Exception:
                pass
        (data / "live_store_events.json").write_text(json.dumps(rows, default=str))
        summary["hermesotel"]["live_store_events"] = len(rows)
    (data / "export_summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
