#!/usr/bin/env python3
"""What the local store costs the thread that ends a span (the hook path).

Ends N spans (default 10 000) on one TracerProvider per case and times each
``span.end()``, which runs every span processor's ``on_end`` on the calling
thread. The cases:

* ``none``: no processor (the SDK's own cost of ending a span);
* ``local_store``: the local store's processor, as the pipeline attaches it
  (behind the MCP ping filter), writing to a temporary SQLite file;
* ``otlp_batch``: one ``BatchSpanProcessor`` whose exporter discards the batch
  (the enqueue a real OTLP backend costs the hook);
* ``both``: the local store and the batch processor, as a default install with
  one backend runs.

Also times ``LocalStore.add_metric`` (what ``record_metric`` adds per point).
Prints median and p99 in microseconds per call, and how many span rows the
store holds afterwards (the work moved to the writer thread still happens).

    uv run python scripts/bench_local_store.py [--spans 10000]
"""

from __future__ import annotations

import argparse
import os
import statistics
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from opentelemetry.sdk.trace import TracerProvider  # noqa: E402
from opentelemetry.sdk.trace.export import (  # noqa: E402
    BatchSpanProcessor,
    SpanExporter,
    SpanExportResult,
)

from hermes_otel import pipeline as P  # noqa: E402
from hermes_otel.local_store import LocalStore  # noqa: E402


class _Discard(SpanExporter):
    def export(self, spans):  # noqa: D401
        return SpanExportResult.SUCCESS

    def shutdown(self):
        return None


# What a model-call span carries in preview mode, roughly: ids, model, usage,
# a few hundred characters of content.
ATTRS = {
    "hermes.session_id": "20261213_120000_abcdef",
    "gen_ai.conversation.id": "20261213_120000_abcdef",
    "gen_ai.operation.name": "chat",
    "gen_ai.request.model": "nvidia/nemotron-3-nano",
    "gen_ai.provider.name": "nvidia",
    "gen_ai.usage.input_tokens": 1234,
    "gen_ai.usage.output_tokens": 321,
    "llm.token_count.prompt": 1234,
    "llm.token_count.completion": 321,
    "openinference.span.kind": "LLM",
    "hermes.turn.number": 3,
    "gen_ai.response.finish_reasons": ("stop",),
    "input.value": "x" * 400,
    "output.value": "y" * 400,
}


def _provider(case: str, store) -> TracerProvider:
    provider = TracerProvider()
    if case in ("local_store", "both"):
        provider.add_span_processor(
            P._MCPPingFilterProcessor(P._LocalStoreSpanProcessor(store, frozenset()))
        )
    if case in ("otlp_batch", "both"):
        provider.add_span_processor(P._MCPPingFilterProcessor(BatchSpanProcessor(_Discard())))
    return provider


def _pct(values, q):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(q * len(ordered)))]


def run_case(case: str, n: int, store) -> dict:
    provider = _provider(case, store)
    tracer = provider.get_tracer("bench")
    parent = tracer.start_span("hermes.turn")  # keep every measured span a child
    from opentelemetry.trace import set_span_in_context

    ctx = set_span_in_context(parent)
    # Warm-up: imports, the writer thread, SQLite page cache.
    for _ in range(200):
        tracer.start_span("chat warm", context=ctx, attributes=ATTRS).end()
    samples = []
    for i in range(n):
        span = tracer.start_span("chat nvidia/nemotron-3-nano", context=ctx, attributes=ATTRS)
        t0 = time.perf_counter_ns()
        span.end()
        samples.append((time.perf_counter_ns() - t0) / 1000.0)
    parent.end()
    provider.shutdown()
    return {
        "case": case,
        "median_us": statistics.median(samples),
        "p99_us": _pct(samples, 0.99),
        "mean_us": statistics.fmean(samples),
    }


def run_metric(n: int, store) -> dict:
    attrs = {"profile": "default", "model": "nvidia/nemotron-3-nano", "token_type": "input"}
    samples = []
    for _ in range(n):
        t0 = time.perf_counter_ns()
        store.add_metric("hermes.token.usage", 1234, attrs, time.time_ns())
        samples.append((time.perf_counter_ns() - t0) / 1000.0)
    return {
        "case": "local_store add_metric",
        "median_us": statistics.median(samples),
        "p99_us": _pct(samples, 0.99),
        "mean_us": statistics.fmean(samples),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--spans", type=int, default=10_000)
    args = ap.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        store = LocalStore(db_path=os.path.join(tmp, "bench.db"), max_rows=1000)
        rows = [
            run_case(c, args.spans, store) for c in ("none", "local_store", "otlp_batch", "both")
        ]
        rows.append(run_metric(args.spans, store))
        store.flush()
        held = store.stats()["spans"]
        store.close()
    print(f"{'case':28} {'median µs':>10} {'p99 µs':>10} {'mean µs':>10}   ({args.spans} calls)")
    for r in rows:
        print(f"{r['case']:28} {r['median_us']:10.1f} {r['p99_us']:10.1f} {r['mean_us']:10.1f}")
    print(f"span rows in the store afterwards: {held} (max_rows 1000)")
    print(f"python {sys.version.split()[0]} on {sys.platform}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
