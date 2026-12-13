"""Compare what hermes-otel and NeMo Relay recorded for the same turns.

Reads the files export_data.py wrote and the run manifest, pairs each
scenario's traces across the two arms by the marker in the prompt, and writes
<exp>/data/analysis.json plus a text summary.

Trace facts come from Phoenix (it returns raw attribute names; both arms send
it their OpenInference view) and from OpenObserve (hermes-otel sends the same
spans; Relay sends its GenAI projection there). Logs and metrics come from
OpenObserve, which flattens dots to underscores.

Usage: python analyze.py --exp <experiment dir>
"""

from __future__ import annotations

import argparse
import collections
import json
import re
from pathlib import Path

ARMS = ("hermesotel", "nemorelay")
SECRETS = ("sk-test-CMPFAKE1234567890abcdefghijklmnop", "hunter2-cmp-fake")
MODEL = re.compile(r"nvidia/[\w.\-]+")
OO_INTERNAL = {
    "_timestamp", "_o2_ingest_ts", "duration", "end_time", "start_time", "events", "flags",
    "links", "span_id", "trace_id", "span_kind", "span_status", "status_code", "operation_name",
    "reference_parent_span_id", "reference_parent_trace_id", "reference_ref_type",
    "status_message",
}  # fmt: skip


def flatten(obj, prefix=""):
    out = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            out.update(flatten(v, f"{prefix}{k}."))
    else:
        out[prefix[:-1]] = obj
    return out


def norm_name(name: str) -> str:
    return MODEL.sub("<model>", name)


def family(key: str) -> str:
    for prefix in (
        "gen_ai", "llm", "openinference", "nemo_relay", "hermes", "input", "output", "tool_call",
        "tool", "session", "user", "metadata", "traceloop", "wandb", "weave", "error",
        "exception",
    ):  # fmt: skip
        if key == prefix or key.startswith(prefix + ".") or key.startswith(prefix + "_"):
            return prefix
    return "other"


def load(data: Path, name: str):
    path = data / name
    return json.loads(path.read_text()) if path.exists() else []


def marker_of(text: str, markers: list) -> str | None:
    for m in markers:  # longest first, so -t2 wins over the bare scenario marker
        if m in text:
            return m
    return None


def phoenix_traces(spans: list) -> dict:
    traces = collections.defaultdict(list)
    for s in spans:
        s["flat"] = flatten(s["attributes"])
        traces[s["trace"]["traceId"]].append(s)
    return traces


def depth_of(spans: list) -> int:
    parent = {s["spanId"]: s.get("parentId") for s in spans}

    def d(sid, seen=()):
        p = parent.get(sid)
        return 1 if not p or p not in parent or p in seen else 1 + d(p, seen + (sid,))

    return max((d(s["spanId"]) for s in spans), default=0)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--exp", required=True)
    args = ap.parse_args()
    exp = Path(args.exp)
    data = exp / "data"
    manifest = json.loads((exp / "manifest.json").read_text())
    turns = manifest["turns"]
    token = manifest.get("token") or turns[0]["marker"].rsplit("-", 1)[-1].rstrip("]")
    markers = sorted({t["marker"].strip(" []") for t in turns}, key=len, reverse=True)
    scenario_of = {}
    for t in turns:
        scenario_of[t["marker"].strip(" []")] = t["scenario"]

    out = {"token": token, "arms": {}, "scenarios": {}}

    for arm in ARMS:
        px = phoenix_traces(load(data, f"phoenix_{arm}.json"))
        oo = load(data, f"oo_traces_{arm}.json")
        logs = load(data, f"oo_logs_{arm}.json")
        metrics = json.loads((data / f"oo_metrics_{arm}.json").read_text())

        # ── traces, per scenario ────────────────────────────────────────
        per_scenario = collections.defaultdict(
            lambda: {
                "traces": 0, "spans": 0, "names": collections.Counter(),
                "kinds": collections.Counter(), "depth": 0, "error_spans": 0,
                "llm_spans": 0, "tool_spans": 0, "prompt_tokens": 0, "completion_tokens": 0,
                "attr_bytes": 0, "root_names": collections.Counter(),
            }  # fmt: skip
        )
        unmatched = 0
        name_census = collections.Counter()
        kind_census = collections.Counter()
        keys_by_kind = collections.defaultdict(collections.Counter)
        spans_by_kind = collections.Counter()
        family_bytes = collections.Counter()
        identity = collections.Counter()
        status_census = collections.Counter()
        for trace_id, spans in px.items():
            blob = json.dumps([s["attributes"] for s in spans])
            mk = marker_of(blob, markers)
            if mk is None:
                unmatched += 1
                continue
            sc = per_scenario[scenario_of[mk]]
            sc["traces"] += 1
            sc["spans"] += len(spans)
            sc["depth"] = max(sc["depth"], depth_of(spans))
            sc["attr_bytes"] += len(blob)
            for s in spans:
                name = norm_name(s["name"])
                kind = s["spanKind"]
                sc["names"][name] += 1
                sc["kinds"][kind] += 1
                name_census[name] += 1
                kind_census[kind] += 1
                spans_by_kind[kind] += 1
                status_census[s["statusCode"]] += 1
                if not s.get("parentId"):
                    sc["root_names"][name] += 1
                if s["statusCode"] == "ERROR":
                    sc["error_spans"] += 1
                if kind == "llm":
                    sc["llm_spans"] += 1
                if kind == "tool":
                    sc["tool_spans"] += 1
                for k, v in s["flat"].items():
                    keys_by_kind[kind][k] += 1
                    family_bytes[family(k)] += len(str(v))
                for ident in ("session.id", "user.id", "gen_ai.conversation.id", "metadata"):
                    if ident in s["flat"] or any(k.startswith(ident + ".") for k in s["flat"]):
                        identity[ident] += 1
            # token totals from leaf model-call spans only (no double counting of roll-ups)
            leaf = "api.<model>" if arm == "hermesotel" else "openai.chat_completions"
            for s in spans:
                if norm_name(s["name"]) == leaf or (arm == "nemorelay" and s["spanKind"] == "llm"):
                    sc["prompt_tokens"] += int(s.get("tokenCountPrompt") or 0)
                    sc["completion_tokens"] += int(s.get("tokenCountCompletion") or 0)

        # ── per scenario, from OpenObserve (the complete set for both arms) ─
        oo_by_trace = collections.defaultdict(list)
        for r in oo:
            oo_by_trace[r["trace_id"]].append(r)
        oo_scen = collections.defaultdict(
            lambda: {"traces": 0, "spans": 0, "depth": 0, "error_spans": 0, "model_calls": 0,
                     "tool_spans": 0, "input_tokens": 0, "output_tokens": 0, "bytes": 0,
                     "names": collections.Counter(), "roots": collections.Counter()}  # fmt: skip
        )
        oo_unmatched = 0
        px_counts = {t: len(v) for t, v in px.items()}
        missing_in_phoenix = []
        for trace_id, rows in oo_by_trace.items():
            mk = marker_of(json.dumps(rows, default=str), markers)
            if px_counts.get(trace_id, 0) != len(rows):
                missing_in_phoenix.append(
                    {"trace": trace_id[:12], "openobserve": len(rows),
                     "phoenix": px_counts.get(trace_id, 0),
                     "scenario": scenario_of.get(mk) if mk else None}  # fmt: skip
                )
            if mk is None:
                oo_unmatched += 1
                continue
            sc = oo_scen[scenario_of[mk]]
            sc["traces"] += 1
            sc["spans"] += len(rows)
            sc["bytes"] += len(json.dumps(rows, default=str))
            parent = {r["span_id"]: r.get("reference_parent_span_id") for r in rows}

            def depth(sid, hops=0):
                p = parent.get(sid)
                return 1 if not p or p not in parent or hops > 30 else 1 + depth(p, hops + 1)

            sc["depth"] = max(sc["depth"], max(depth(r["span_id"]) for r in rows))
            for r in rows:
                name = norm_name(r["operation_name"])
                sc["names"][name] += 1
                if not r.get("reference_parent_span_id"):
                    sc["roots"][name] += 1
                if r.get("span_status") == "ERROR":
                    sc["error_spans"] += 1
                if name in ("api.<model>", "chat <model>"):
                    sc["model_calls"] += 1
                    sc["input_tokens"] += int(float(r.get("gen_ai_usage_input_tokens") or 0))
                    sc["output_tokens"] += int(float(r.get("gen_ai_usage_output_tokens") or 0))
                if name.startswith(("tool.", "execute_tool ")):
                    sc["tool_spans"] += 1

        # ── OpenObserve view (GenAI projection for Relay) ───────────────
        oo_names = collections.Counter(norm_name(r["operation_name"]) for r in oo)
        oo_kinds = collections.Counter(str(r.get("span_kind")) for r in oo)
        oo_keys = collections.defaultdict(collections.Counter)
        for r in oo:
            base = norm_name(r["operation_name"]).split(" ")[0]
            for k, v in r.items():
                if k not in OO_INTERNAL and not k.startswith("service_") and v not in (None, ""):
                    oo_keys[base][k] += 1
        oo_status = collections.Counter(str(r.get("span_status")) for r in oo)

        # ── secrets ─────────────────────────────────────────────────────
        secret_hits = {}
        for label, rows in (("phoenix", list(px.values())), ("oo_traces", oo), ("oo_logs", logs)):
            text = json.dumps(rows, default=str)
            secret_hits[label] = {s[:12] + "…": text.count(s) for s in SECRETS}

        # ── logs ────────────────────────────────────────────────────────
        log_kinds = collections.Counter()
        log_sev = collections.Counter()
        correlated = 0
        log_bytes = 0
        for r in logs:
            kind = (
                r.get("event_name")
                or r.get("nemo_relay_mark_name")
                or ("python:" + str(r.get("instrumentation_library_name")))
            )
            log_kinds[kind] += 1
            log_sev[str(r.get("severity"))] += 1
            correlated += 1 if r.get("trace_id") else 0
            log_bytes += len(json.dumps(r, default=str))
        log_keys = collections.Counter(k for r in logs for k in r if r[k] not in (None, ""))

        # ── metrics ─────────────────────────────────────────────────────
        base_metrics = collections.defaultdict(
            lambda: {"points": 0, "labels": set(), "kind": set()}
        )
        skip = {"_timestamp", "value", "__hash__", "__name__", "__type__", "exemplars", "le",
                "flag", "is_monotonic", "aggregation_temporality", "start_time", "unit"}  # fmt: skip
        for stream, rows in metrics.items():
            base = re.sub(r"_(bucket|count|sum|min|max)$", "", stream)
            m = base_metrics[base]
            m["points"] += len(rows)
            for r in rows[:200]:
                m["kind"].add(str(r.get("__type__")))
                m["labels"].update(
                    k for k in r
                    if k not in skip and not k.startswith(("service_", "telemetry_", "host_",
                    "os_", "process_", "openinference_", "hermes_profile"))
                )  # fmt: skip
        metric_table = {
            k: {"points": v["points"], "labels": sorted(v["labels"]), "kind": sorted(v["kind"])}
            for k, v in sorted(base_metrics.items())
        }

        for sid, sc in oo_scen.items():
            out["scenarios"].setdefault(sid, {})[arm + "_oo"] = {
                **{k: v for k, v in sc.items() if not isinstance(v, collections.Counter)},
                "names": dict(sc["names"]),
                "roots": dict(sc["roots"]),
            }
        out["arms"][arm] = {
            "oo_unmatched_traces": oo_unmatched,
            "oo_traces": len(oo_by_trace),
            "spans_missing_in_phoenix": missing_in_phoenix,
            "phoenix_traces": len(px),
            "unmatched_traces": unmatched,
            "span_names": name_census.most_common(),
            "span_kinds_openinference": kind_census.most_common(),
            "status": status_census.most_common(),
            "keys_by_kind": {
                kind: {"spans": spans_by_kind[kind], "keys": c.most_common()}
                for kind, c in keys_by_kind.items()
            },
            "family_bytes": family_bytes.most_common(),
            "identity_spans": dict(identity),
            "total_spans": sum(spans_by_kind.values()),
            "oo_span_names": oo_names.most_common(),
            "oo_span_kinds": oo_kinds.most_common(),
            "oo_status": oo_status.most_common(),
            "oo_keys": {k: c.most_common() for k, c in oo_keys.items()},
            "secret_hits": secret_hits,
            "logs": {
                "records": len(logs),
                "bytes": log_bytes,
                "trace_correlated": correlated,
                "kinds": log_kinds.most_common(40),
                "severity": log_sev.most_common(),
                "keys": log_keys.most_common(60),
            },
            "metrics": metric_table,
        }
        for sid, sc in per_scenario.items():
            row = out["scenarios"].setdefault(sid, {})
            row[arm] = {
                **{k: v for k, v in sc.items() if not isinstance(v, collections.Counter)},
                "names": dict(sc["names"]),
                "kinds": dict(sc["kinds"]),
                "root_names": dict(sc["root_names"]),
            }

    for t in turns:
        row = out["scenarios"].setdefault(t["scenario"], {})
        row.setdefault("mode", t["mode"])
        row.setdefault("covers", t["covers"])
        row["turns"] = row.get("turns", 0) + 1
        row["wall_s"] = round(row.get("wall_s", 0) + t["wall_s"], 1)

    (data / "analysis.json").write_text(json.dumps(out, indent=1, default=list))

    # ── text summary ────────────────────────────────────────────────────
    print(
        f"{'scenario':20} {'mode':8} | hermes-otel: tr  sp dep err api tool  in_tok | relay: tr  sp dep err chat tool  in_tok"
    )
    for sid, row in out["scenarios"].items():
        cells = []
        for arm in ARMS:
            a = row.get(arm + "_oo") or {}
            cells.append(
                f"{a.get('traces', 0):2} {a.get('spans', 0):3} {a.get('depth', 0):2} "
                f"{a.get('error_spans', 0):2} {a.get('model_calls', 0):3} {a.get('tool_spans', 0):3} "
                f"{a.get('input_tokens', 0):7}"
            )
        print(f"{sid:20} {row.get('mode', ''):8} | {cells[0]} | {cells[1]}")
    for arm in ARMS:
        a = out["arms"][arm]
        print(
            f"\n== {arm}: {a['total_spans']} matched spans, {a['unmatched_traces']} unmatched traces"
        )
        print(" names:", a["span_names"][:14])
        print(" kinds:", a["span_kinds_openinference"], "status:", a["status"])
        print(" OTel kinds (OpenObserve):", a["oo_span_kinds"], a["oo_status"])
        print(" OO names:", a["oo_span_names"][:12])
        print(" identity:", a["identity_spans"])
        print(" family bytes:", a["family_bytes"][:10])
        probe_total = sum(n for per in a["secret_hits"].values() for n in per.values())
        print(" occurrences of the test credentials in the export:", probe_total)
        print(" OO traces:", a["oo_traces"], "unmatched:", a["oo_unmatched_traces"],
              "traces with fewer spans in Phoenix:", len(a["spans_missing_in_phoenix"]))  # fmt: skip
        print(" logs:", a["logs"]["records"], "records,", a["logs"]["bytes"], "bytes,",
              a["logs"]["trace_correlated"], "with trace id;", a["logs"]["kinds"][:12])  # fmt: skip
        print(" metrics:", len(a["metrics"]), list(a["metrics"])[:60])


if __name__ == "__main__":
    main()
