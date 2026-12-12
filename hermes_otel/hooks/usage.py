"""Token usage: normalization, dual-convention attributes and the usage metrics."""

from __future__ import annotations

from typing import Any, Dict, Optional

from ..coerce import to_int
from ..helpers import truncate_string
from ..instruments import claude_code_token_types
from ..session_state import PRICED_COST_STATUSES
from ._common import as_dict
from .attributes import _ID_MAX


def normalize_usage(usage: dict) -> Dict[str, int]:
    """Parse a raw hermes ``usage`` dict into canonical token totals.

    Hermes exposes ``output_tokens``; some providers use ``completion_tokens``.
    Similarly ``input_tokens`` vs ``prompt_tokens``. Total is derived from
    the reported value or sum(prompt, completion) when absent. ``reasoning_tokens``
    is a *subset* of ``completion_tokens`` (the thinking portion of the output),
    not an additive bucket, so it is never folded into ``total_tokens``. Returns
    all canonical fields, zero-filled.
    """
    if not isinstance(usage, dict):
        usage = as_dict(usage)
    completion = to_int(usage.get("output_tokens") or usage.get("completion_tokens", 0))
    prompt = to_int(usage.get("prompt_tokens") or usage.get("input_tokens", 0))
    total = to_int(usage.get("total_tokens", 0)) or (prompt + completion)
    return {
        "prompt_tokens": prompt,
        "completion_tokens": completion,
        "total_tokens": total,
        "cache_read_tokens": to_int(usage.get("cache_read_tokens")),
        "cache_write_tokens": to_int(usage.get("cache_write_tokens")),
        "reasoning_tokens": to_int(usage.get("reasoning_tokens")),
    }


def usage_attributes(totals: Dict[str, int]) -> Dict[str, Any]:
    """Build dual-convention OTel attributes from canonical token totals.

    Emits both the OTel GenAI convention (``gen_ai.usage.*`` — recognised
    by Langfuse) and the OpenInference convention (``llm.token_count.*``
    — recognised by Phoenix). Cache attrs are included only when non-zero
    so low-traffic spans don't get cluttered with zero fields.
    """
    prompt = totals["prompt_tokens"]
    completion = totals["completion_tokens"]
    total = totals["total_tokens"]
    cache_read = totals["cache_read_tokens"]
    cache_write = totals["cache_write_tokens"]
    reasoning = totals.get("reasoning_tokens", 0)

    attrs: Dict[str, Any] = {
        # OpenInference (Phoenix)
        "llm.token_count.prompt": prompt,
        "llm.token_count.completion": completion,
        "llm.token_count.total": total,
        # OTel GenAI (Langfuse)
        "gen_ai.usage.input_tokens": prompt,
        "gen_ai.usage.output_tokens": completion,
        "gen_ai.usage.total_tokens": total,
    }
    if cache_read:
        attrs["llm.token_count.prompt_details.cache_read"] = cache_read
        # Current OTel GenAI spelling, plus the pre-existing alias for
        # backwards compatibility with dashboards created before this change.
        attrs["gen_ai.usage.cache_read.input_tokens"] = cache_read
        attrs["gen_ai.usage.cache_read_input_tokens"] = cache_read
    if cache_write:
        attrs["llm.token_count.prompt_details.cache_write"] = cache_write
        attrs["gen_ai.usage.cache_creation.input_tokens"] = cache_write
        attrs["gen_ai.usage.cache_creation_input_tokens"] = cache_write
    if reasoning:
        # Reasoning ("thinking") tokens are a subset of the output/completion
        # count, surfaced as a breakdown. OpenInference (Phoenix) reads
        # ``completion_details.reasoning``; OTel GenAI uses
        # ``gen_ai.usage.reasoning.output_tokens``.
        attrs["llm.token_count.completion_details.reasoning"] = reasoning
        attrs["gen_ai.usage.reasoning.output_tokens"] = reasoning
    return attrs


_USAGE_METRIC_LABELS = (
    ("prompt_tokens", "input"),
    ("completion_tokens", "output"),
    ("cache_read_tokens", "cacheRead"),
    ("cache_write_tokens", "cacheCreation"),
    ("reasoning_tokens", "reasoning"),
)


def _record_usage_metrics(tracer, totals: Dict[str, int], base_attrs: Dict[str, Any]) -> None:
    """Record one ``token_usage`` metric per non-zero canonical field, and
    the Claude Code twin (#485) with Claude Code's ``type`` values: the
    uncached prompt as ``input``, no ``reasoning`` subset. ``record_metric``
    drops the twin unless ``metric_name_compat`` switches it on."""
    for key, label in _USAGE_METRIC_LABELS:
        v = totals.get(key, 0)
        if v:
            tracer.record_metric("token_usage", v, {**base_attrs, "token_type": label})
    for label, v in claude_code_token_types(totals).items():
        if v:
            tracer.record_metric("claude_code.token.usage", v, {**base_attrs, "type": label})


def _cache_write_dict(value: Any) -> Dict[str, int]:
    """``cache_write_by_ttl`` as the dict core pricing reads it.

    Hermes's ``asdict(CanonicalUsage)`` gives the tuple ``(("1h", 4096),)``, and
    ``()`` when the response named no cache tier. Core pricing calls ``dict(...)``
    on the field, so an int raises ``TypeError`` in ``_cache_write_buckets`` and the
    whole estimate is lost — ``to_int`` on a tuple yields exactly that int, so this
    field must never go through it. Normalize every shape to a dict; anything that is
    not a bucket list is no tier.
    """
    if isinstance(value, dict):
        return value
    if isinstance(value, (tuple, list)):
        try:
            return dict(value)
        except (TypeError, ValueError):
            return {}
    return {}


def _endpoint_api_key(base_url: str) -> str:
    """The config provider key behind this endpoint, for the endpoint's own price list.

    ``post_api_request`` carries ``base_url`` and no key. A gateway's ``/v1/models``
    price list answers only to an authenticated request, so with no key the endpoint's
    published rates are invisible and the call prices as ``unknown`` even when Hermes
    knows the price. Recover the config provider entry behind the endpoint by origin
    (the same boundary a bearer secret is allowed to cross) and ask Hermes for the
    secret its ``key_env`` names.

    The plugin never reads a provider credential from the process environment. The
    value comes from ``agent.secret_scope.get_secret``, Hermes's own credential read:
    in a gateway serving several profiles it answers with the serving profile's key,
    never the launch profile's, and raises when no profile scope is bound. The
    provider row comes from the public ``hermes_cli.config.load_config_readonly``.
    Empty when any of that is missing or raises (an older Hermes, an unscoped read),
    so pricing then behaves as it does for an endpoint with no key.
    """
    try:
        from agent.secret_scope import get_secret  # type: ignore[import-not-found]
        from hermes_cli.config import load_config_readonly  # type: ignore[import-not-found]
        from utils import base_url_origin  # type: ignore[import-not-found]

        origin = base_url_origin((base_url or "").strip())
        if not origin[1]:
            return ""
        config = load_config_readonly()
        entries = config.get("providers") if isinstance(config, dict) else None
        if not isinstance(entries, dict):
            return ""
        for row in entries.values():
            if isinstance(row, dict) and base_url_origin(str(row.get("base_url") or "")) == origin:
                key_env = str(row.get("key_env") or row.get("api_key_env") or "").strip()
                return str(get_secret(key_env) or "").strip() if key_env else ""
    except Exception:
        return ""
    return ""


def _estimate_cost(
    model: str, provider: str, base_url: str, usage: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    """Price one API call with Hermes's own ``estimate_usage_cost`` (#252).

    Hermes's ``post_api_request`` usage is ``asdict(CanonicalUsage)`` and
    carries no ``cost`` field; Hermes prices the same buckets itself for
    ``state.db`` and ``/usage``, so the plugin asks the same function rather
    than keeping a price table. Returns ``{"status", "source", "usd"}`` with
    ``usd`` set only for an ``actual``/``estimated`` result, or None when this
    Hermes has no pricing module (older build, tests) or it raised.
    """
    try:
        from dataclasses import fields

        from agent.usage_pricing import CanonicalUsage, estimate_usage_cost  # type: ignore
    except Exception:
        return None
    try:
        names = {f.name for f in fields(CanonicalUsage) if f.name != "raw_usage"}
        canonical = CanonicalUsage(
            **{
                k: (
                    _cache_write_dict(v)
                    if k == "cache_write_by_ttl"
                    else (v if isinstance(v, (dict, list)) else to_int(v))
                )
                for k, v in usage.items()
                if k in names and v is not None
            }
        )
        result = estimate_usage_cost(
            model or "",
            canonical,
            provider=provider or None,
            base_url=base_url or None,
            api_key=_endpoint_api_key(base_url),
        )
        status = str(getattr(result, "status", "") or "unknown")
        amount = getattr(result, "amount_usd", None)
        usd = float(amount) if amount is not None and status in PRICED_COST_STATUSES else None
        return {"status": status, "source": str(getattr(result, "source", "") or ""), "usd": usd}
    except Exception:
        return None


def _record_prompt_cache_metrics(
    tracer,
    totals: Dict[str, int],
    available_fields: Any,
    base_attrs: Dict[str, Any],
) -> None:
    """Record cache hit/miss token counters when the provider reported cache usage.

    Hermes' ``prompt_tokens`` is the *whole* prompt — uncached input + cache
    reads + cache writes (``CanonicalUsage.prompt_tokens`` in
    ``agent/usage_pricing.py``). Hits are the cache reads; misses are the rest
    of the prompt (uncached input and cache writes), so ``hit + miss ==
    prompt_tokens`` and the weighted token hit rate is ``hit / (hit + miss)``.

    A provider that reports *any* cache accounting (a read or a write) is
    treated as supporting it, so a cold request that only wrote to the cache is
    an observed miss rather than "unknown". A request with neither is skipped —
    Hermes collapses "field absent" and "explicit zero" to ``0`` — unless the
    forward-compatible ``usage.available_fields`` side channel (proposed in
    NousResearch/hermes-agent#108249, not yet shipped) says the provider
    reported ``cache_read_tokens``.
    """
    cache_read = totals["cache_read_tokens"]
    cache_write = totals["cache_write_tokens"]
    cache_read_available = isinstance(available_fields, dict) and bool(
        available_fields.get("cache_read_tokens")
    )
    if not (cache_read or cache_write or cache_read_available):
        return

    cache_miss = max(0, totals["prompt_tokens"] - cache_read)
    if cache_read:
        tracer.record_metric(
            "prompt_cache_tokens", cache_read, {**base_attrs, "cache_result": "hit"}
        )
    if cache_miss:
        tracer.record_metric(
            "prompt_cache_tokens", cache_miss, {**base_attrs, "cache_result": "miss"}
        )
    tracer.record_metric(
        "prompt_cache_observations",
        1,
        {**base_attrs, "cache_result": "hit" if cache_read else "miss"},
    )


def genai_metric_dims(
    model: Any,
    provider: Any,
    response_model: Any = None,
    operation: str = "chat",
) -> Dict[str, Any]:
    """Low-cardinality dimension set for the OTel GenAI spec metrics.

    Only stable, bounded dimensions (operation, provider, model names) — never
    per-call IDs like session_id — so the spec metrics stay aggregatable and
    match generic OTel-GenAI dashboards.
    """
    dims: Dict[str, Any] = {"gen_ai.operation.name": operation}
    prov = truncate_string(provider, 120) if provider else ""
    if prov:
        dims["gen_ai.provider.name"] = prov
    if model:
        dims["gen_ai.request.model"] = truncate_string(model, _ID_MAX)
    if response_model:
        dims["gen_ai.response.model"] = truncate_string(response_model, _ID_MAX)
    return dims


# Canonical-field -> OTel GenAI token.type value. The spec enumerates only
# ``input`` and ``output``; cache/reasoning buckets are subsets already counted
# in those, so they are intentionally not split into the spec metric.
_GENAI_TOKEN_TYPES = (
    ("prompt_tokens", "input"),
    ("completion_tokens", "output"),
)


def _record_genai_token_usage(
    tracer, metric_name: str, totals: Dict[str, int], dims: Dict[str, Any]
) -> None:
    """Record a GenAI-spec token-usage histogram point per non-zero type."""
    for key, token_type in _GENAI_TOKEN_TYPES:
        v = totals.get(key, 0)
        if v:
            tracer.record_metric(metric_name, v, {**dims, "gen_ai.token.type": token_type})
