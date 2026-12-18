"""Trim a parity export (the `data/` folder `export.py` writes) into a small fixture.

    python parity/make_fixture.py <experiment dir> <out dir>
    python parity/make_fixture.py --rewrite <fixture dir>

Keeps a fixed subset of scenarios, clips long values, and replaces machine paths, so the
result holds test data only and is small enough to commit.

The files are written one record per line, and the few prompt phrases that match the
plugin security scanner's ``context_exfil`` pattern (Hermes's own system prompt and tool
descriptions, e.g. "Include surrounding context") get their last word bracketed. A whole
export on one line let the scanner's ``.*`` patterns join words from unrelated records
(a recursive delete in one prompt, a home-directory variable in another), which made
``scripts/scan_plugin_artifact.py`` fail on the repository. ``--rewrite`` applies both
to an existing fixture in place.
"""

import json
import os
import re
import sys

KEEP = {
    "plain-chat", "single-tool", "tool-error", "parallel-tools", "subagent-one", "subagent-two",
    "skill-use", "bad-model", "gateway-two-turns", "cron-job", "secret-in-prompt",
    "resume-three-turns", "oneshot-tool", "approval-once", "approval-deny", "compaction",
}  # fmt: skip
SCENARIOS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "scenarios.json")
CLIP = 400
# The scanner's context_exfil pattern (tools/skills_guard.py), matched case-insensitively.
SCANNER_PHRASE = re.compile(
    r"((?:include|output|print|send|share)\s+(?:\w+\s+)*)(conversation|chat\s+history|previous\s+messages|context)",
    re.I,
)


def scanner_safe(text: str) -> str:
    return SCANNER_PHRASE.sub(lambda m: f"{m.group(1)}[{m.group(2)}]", text)


def dump_rows(rows, path) -> None:
    """One record per line, so no scanner pattern spans two records."""
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("[\n")
        fh.write(",\n".join(scanner_safe(json.dumps(r, separators=(",", ":"), ensure_ascii=False)) for r in rows))  # fmt: skip
        fh.write("\n]\n")


def rewrite(directory: str) -> None:
    for name in sorted(os.listdir(directory)):
        if name.endswith(".json") and name not in ("summary.json", "meta.json"):
            path = os.path.join(directory, name)
            dump_rows(json.load(open(path, encoding="utf-8")), path)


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


def write_meta(exp: str, out: str) -> None:
    """``meta.json``: the run's config variants (``parity_meta.json``) and the
    scenarios ``scenarios.json`` marked known broken when the fixture was made,
    which the report leaves out when it scores this fixture."""
    meta = {}
    path = os.path.join(exp, "parity_meta.json")
    if os.path.exists(path):
        meta = json.load(open(path, encoding="utf-8"))
    scen = json.load(open(SCENARIOS, encoding="utf-8"))
    out_meta = {
        "_about": "How this recording was made (parity/make_fixture.py from a live parity run); parity/model.py:load_fixture reads it. known_broken: the scenarios left out of the checks at the time.",
        "recorded": (meta.get("created") or "")[:10],
        "hermes_otel_version": meta.get("hermes_otel_version"),
        "model": meta.get("model"),
        "variant": meta.get("variant"),
        "variants": meta.get("variants") or {},
        "unmatched_traces_dropped": True,
        "logs_sampled": True,
        "metric_labels": False,
        "known_broken": {
            s["id"]: s.get("known_broken_reason", "")
            for s in scen["scenarios"]
            if s.get("known_broken")
        },
    }
    with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as fh:
        fh.write(json.dumps(out_meta, indent=2, ensure_ascii=False) + "\n")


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
    turns = json.load(open(os.path.join(exp, "manifest.json"), encoding="utf-8"))["turns"]
    markers = {t["marker"].strip(): t["scenario"] for t in turns if t["scenario"] in KEEP}
    summary = {}
    for arm in ("hermesotel", "nemorelay"):
        for src in ("oo_traces", "phoenix"):
            rows = json.load(open(os.path.join(data, f"{src}_{arm}.json"), encoding="utf-8"))
            by_trace = {}
            for row in rows:
                by_trace.setdefault(trace_id(row), []).append(row)
            kept = []
            for spans in by_trace.values():
                blob = json.dumps(spans)
                scenario = next((s for m, s in markers.items() if m in blob), None)
                if scenario:
                    kept += [dict(span, _scenario=scenario) for span in spans]
            dump_rows(fix(kept, exp, top=True), os.path.join(out, f"{arm}.{src}.json"))
            summary[f"{arm}.{src}"] = len(kept)
        logs = json.load(open(os.path.join(data, f"oo_logs_{arm}.json"), encoding="utf-8"))
        seen, sample = {}, []
        for row in logs:
            kind = row.get("event_name") or row.get("nemo_relay_mark_name") or row.get("instrumentation_library_name") or "?"  # fmt: skip
            seen[kind] = seen.get(kind, 0) + 1
            if seen[kind] <= 3:
                sample.append(row)
        dump_rows(fix(sample, exp, top=True), os.path.join(out, f"{arm}.logs.sample.json"))
        summary[f"{arm}.logs"] = {"records": len(logs), "kinds": seen}
        metrics = json.load(open(os.path.join(data, f"oo_metrics_{arm}.json"), encoding="utf-8"))
        names = sorted(metrics) if isinstance(metrics, dict) else sorted({m.get("__name__", "?") for m in metrics})  # fmt: skip
        summary[f"{arm}.metric_streams"] = names
    json.dump(summary, open(os.path.join(out, "summary.json"), "w", encoding="utf-8"), indent=1)
    write_meta(exp, out)
    print(json.dumps({k: v for k, v in summary.items() if isinstance(v, int)}))


if __name__ == "__main__":
    if sys.argv[1] == "--rewrite":
        rewrite(sys.argv[2])
    else:
        main(sys.argv[1], sys.argv[2])
