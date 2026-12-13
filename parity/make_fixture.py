"""Trim a parity export (the `data/` folder `export_data.py` writes) into a small fixture.

    python parity/make_fixture.py <experiment dir> <out dir>

Keeps a fixed subset of scenarios, clips long values, and replaces machine paths, so the
result holds test data only and is small enough to commit.
"""

import json
import os
import re
import sys

KEEP = {
    "plain-chat", "single-tool", "tool-error", "parallel-tools", "subagent-one", "subagent-two",
    "skill-use", "bad-model", "gateway-two-turns", "cron-job", "secret-in-prompt",
    "resume-three-turns", "oneshot-tool", "approval-once",
}  # fmt: skip
CLIP = 400


def scrub(text: str, exp: str) -> str:
    text = text.replace(exp, "/scratch/exp")
    return re.sub(r"/(Users|home)/[^/\s\"']+", "/home/user", text)


def fix(value, exp, top=False):
    if isinstance(value, str):
        value = scrub(value, exp)
        if value[:1] in "[{" and len(value) > CLIP:
            try:
                return json.dumps(fix(json.loads(value), exp), ensure_ascii=False)[:3000]
            except ValueError:
                pass
        return value if len(value) <= CLIP else value[:CLIP] + "…[clipped]"
    if isinstance(value, dict):
        return {k: fix(v, exp) for k, v in value.items()}
    if isinstance(value, list):
        return [fix(v, exp) for v in (value if top else value[:40])]
    return value


def trace_id(row):
    return (
        row.get("trace_id")
        or (row.get("trace") or {}).get("traceId")
        or (row.get("context") or {}).get("trace_id")
    )


def main(exp: str, out: str) -> None:
    exp = os.path.realpath(exp)
    data = os.path.join(exp, "data")
    os.makedirs(out, exist_ok=True)
    turns = json.load(open(os.path.join(exp, "manifest.json")))["turns"]
    markers = {t["marker"].strip(): t["scenario"] for t in turns if t["scenario"] in KEEP}
    summary = {}
    for arm in ("hermesotel", "nemorelay"):
        for src in ("oo_traces", "phoenix"):
            rows = json.load(open(os.path.join(data, f"{src}_{arm}.json")))
            by_trace = {}
            for row in rows:
                by_trace.setdefault(trace_id(row), []).append(row)
            kept = []
            for spans in by_trace.values():
                blob = json.dumps(spans)
                scenario = next((s for m, s in markers.items() if m in blob), None)
                if scenario:
                    kept += [dict(span, _scenario=scenario) for span in spans]
            path = os.path.join(out, f"{arm}.{src}.json")
            json.dump(fix(kept, exp, top=True), open(path, "w"), separators=(",", ":"), ensure_ascii=False)  # fmt: skip
            summary[f"{arm}.{src}"] = len(kept)
        logs = json.load(open(os.path.join(data, f"oo_logs_{arm}.json")))
        seen, sample = {}, []
        for row in logs:
            kind = row.get("event_name") or row.get("nemo_relay_mark_name") or row.get("instrumentation_library_name") or "?"  # fmt: skip
            seen[kind] = seen.get(kind, 0) + 1
            if seen[kind] <= 3:
                sample.append(row)
        json.dump(fix(sample, exp, top=True), open(os.path.join(out, f"{arm}.logs.sample.json"), "w"), separators=(",", ":"), ensure_ascii=False)  # fmt: skip
        summary[f"{arm}.logs"] = {"records": len(logs), "kinds": seen}
        metrics = json.load(open(os.path.join(data, f"oo_metrics_{arm}.json")))
        names = sorted(metrics) if isinstance(metrics, dict) else sorted({m.get("__name__", "?") for m in metrics})  # fmt: skip
        summary[f"{arm}.metric_streams"] = names
    json.dump(summary, open(os.path.join(out, "summary.json"), "w"), indent=1)
    print(json.dumps({k: v for k, v in summary.items() if isinstance(v, int)}))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
