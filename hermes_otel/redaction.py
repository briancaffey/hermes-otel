"""Secret redaction for telemetry that leaves the machine.

Hermes formats every file log through ``agent.redact.RedactingFormatter``, so
a credential that appears in a log line never reaches ``agent.log``. The
plugin's exported records and local-store rows must be at least as careful,
so :func:`redact_text` applies Hermes's own redactor when the plugin runs
inside Hermes (lazy import; it honours ``security.redact_secrets`` /
``HERMES_REDACT_SECRETS``, including per-profile overrides) and falls back to
a small built-in pattern set otherwise (tests, a copy of the plugin loaded
outside Hermes). The fallback covers the shapes that matter most for an
agent's logs: provider key prefixes, bearer and basic auth, ``Authorization``
and ``x-api-key`` style headers, ``key=value`` credential assignments and URL
userinfo. It is a floor, not a replacement: Hermes's redactor is far more
thorough.

Masking mirrors Hermes: a short token is replaced entirely, a long one keeps
its first six and last four characters so a leak can still be identified.

The second half of the module is the name-based engine the settings report
uses: a value is a secret because of the key, header or env var that holds it
(``is_secret_name``, ``is_header_secret_name``, ``mask_header_pairs``), and is
shown as :data:`REPORT_MASK` whole. Both engines live here so there is one
place that decides what counts as a credential.
"""

from __future__ import annotations

import base64
import json
import os
import re
import sys
import threading
from typing import Any, Callable, List, Mapping, MutableMapping, Optional

from .helpers import clip_joined, clip_preview, flatten_text, strip_ansi, truncate_string

_MASK = "***"
# What the settings report shows in place of a secret value (whole, never partial).
REPORT_MASK = "••••••"
_SHORT = 18  # tokens shorter than this are masked whole, like Hermes

_hermes_lock = threading.Lock()
_hermes_resolved = False
_hermes_redactor: Optional[Callable[[str], str]] = None


def _resolve_hermes_redactor() -> Optional[Callable[[str], str]]:
    """``agent.redact.redact_sensitive_text`` when Hermes is importable, else None (cached)."""
    global _hermes_resolved, _hermes_redactor
    if _hermes_resolved:
        return _hermes_redactor
    with _hermes_lock:
        if _hermes_resolved:
            return _hermes_redactor
        try:
            from agent.redact import redact_sensitive_text  # type: ignore[import-not-found]

            _hermes_redactor = redact_sensitive_text
        except Exception:
            _hermes_redactor = None
        _hermes_resolved = True
    return _hermes_redactor


def _reset_cache() -> None:
    """Forget the resolved redactor (tests only)."""
    global _hermes_resolved, _hermes_redactor
    with _hermes_lock:
        _hermes_resolved = False
        _hermes_redactor = None


def _fallback_enabled() -> bool:
    """The built-in set follows the same switch Hermes reads at launch."""
    return os.getenv("HERMES_REDACT_SECRETS", "true").strip().lower() in {"1", "true", "yes", "on"}


def mask(token: str) -> str:
    """Hermes-style mask: short tokens vanish, long ones keep a head and tail."""
    if len(token) < _SHORT:
        return _MASK
    return f"{token[:6]}{_MASK}{token[-4:]}"


# Credential shapes with a fixed prefix. Every pattern starts with a literal so the
# scan is cheap and never catastrophic.
_PREFIXED = re.compile(
    r"(?<![A-Za-z0-9_-])("
    r"sk-ant-[A-Za-z0-9_\-]{16,}"
    r"|sk-(?:proj-|or-v1-|lf-)?[A-Za-z0-9_\-]{16,}"
    r"|pk-lf-[A-Za-z0-9_\-]{8,}"
    r"|gh[pousr]_[A-Za-z0-9]{20,}"
    r"|github_pat_[A-Za-z0-9_]{20,}"
    r"|glpat-[A-Za-z0-9_\-]{10,}"
    r"|xox[abprs]-[A-Za-z0-9\-]{10,}"
    r"|AKIA[0-9A-Z]{16}"
    r"|AIza[0-9A-Za-z_\-]{30,}"
    r"|hcaik_[A-Za-z0-9]{10,}"
    r"|lsv2_[a-z]{2}_[A-Za-z0-9_]{20,}"
    r")(?![A-Za-z0-9_-])"
)
# ``Bearer <token>`` / ``Basic <b64>``: keep the scheme, mask the credential.
_AUTH_SCHEME = re.compile(r"(?i)\b(bearer|basic)\s+([A-Za-z0-9._~+/=\-]{8,})")
# ``scheme://user:password@host`` — mask the password only.
_URL_USERINFO = re.compile(r"(://[^/\s:@]+:)([^@/\s]+)(@)")


def _fallback(text: str) -> str:
    if not _fallback_enabled():
        return text
    out = _PREFIXED.sub(lambda m: mask(m.group(1)), text)
    out = _AUTH_SCHEME.sub(lambda m: f"{m.group(1)} {mask(m.group(2))}", out)
    out = _URL_USERINFO.sub(lambda m: f"{m.group(1)}{_MASK}{m.group(3)}", out)
    return out


# ── key/value secrets in free text (#738) ─────────────────────────────────
# ``password=hunter2``, ``api_key: sk…``, ``client_secret = "…"`` written in a
# prompt, a tool argument or a tool result. Hermes's redactor masks such a pair
# in a config-file or env-var context but deliberately leaves a bare
# ``password=…`` in prose alone, so a credential a user pastes into a message
# reached the export (the parity run's ``secret-in-prompt``). This pass runs
# after either redactor. The key must be a whole word (``db_password`` counts,
# ``max_tokens`` / ``token_count`` / ``keyboard`` do not); the value is judged
# by its shape so code and prose survive (see :func:`_is_secret_value`).
_KV_SECRET = re.compile(
    r"(?i)(?<![A-Za-z0-9])"
    r"(password|passwd|passphrase|pwd|secret|token|api[_\-]?key|access[_\-]?key"
    r"|private[_\-]?key|client[_\-]?secret|auth[_\-]?token|authorization|x-api-key"
    r"|x-honeycomb-team)"
    r"((?:[_\-](?:key|token|value))?[\"']?)"
    r"([ \t]*[:=][ \t]*)"
    r"([\"']?)"
    r"([^\s\"'`,;&]+)"
)
_PASSWORD_WORDS = ("pass", "pwd")
# Values that are syntax, configuration or a placeholder rather than a credential.
_NOT_SECRET_LITERALS = frozenset(
    {
        "true", "false", "yes", "no", "on", "off", "null", "none", "nil", "undefined",
        "required", "optional", "str", "string", "int", "bool", "boolean", "bytes",
        "number", "any", "object", "secret", "password", "token", "redacted", "hidden",
    }
)  # fmt: skip
_DOTTED_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+")
_LOWER_NAME = re.compile(r"[a-z_]+")


def _is_secret_value(key: str, sep: str, quote: str, value: str) -> bool:
    """Whether *value*, written as ``key<sep>value``, is a credential to mask.

    Not masked: an earlier mask (``***``), a literal or type name
    (``true``, ``null``, ``str``), a reference or expression (``$VAR``,
    ``${X}``, ``os.environ[...]``, ``get_token()``, ``self.password``,
    ``<your token>``, ``{{secret}}``), and, when the separator is spaced
    (``key = value``, ``Password: value``: code and prose shapes) an
    unquoted lower-case word (``password = password_input``, ``Password:
    required``). A password-class key masks anything else; ``token`` /
    ``secret`` / ``*key`` mask only an opaque-looking value (eight or more
    characters mixing letters with digits or case), so ``token: abc`` and
    ``secret: tomorrow`` stay.
    """
    v = value.rstrip(".)]}>")
    if len(v) < 4 or "***" in v or v.startswith("«redacted"):
        return False
    if v.lower() in _NOT_SECRET_LITERALS:
        return False
    if v[0] in "$%{<[(" or any(c in v for c in "()[]{}<>"):
        return False
    if _DOTTED_NAME.fullmatch(v):
        return False
    spaced = sep.strip() != sep
    if spaced and not quote and _LOWER_NAME.fullmatch(v):
        return False
    if any(w in key.lower() for w in _PASSWORD_WORDS):
        return True
    classes = sum(bool(re.search(p, v)) for p in ("[a-z]", "[A-Z]", "[0-9]"))
    return len(v) >= 8 and classes >= 2


def _kv_sub(m: "re.Match[str]") -> str:
    key, suffix, sep, quote, value = m.groups()
    if not _is_secret_value(key + suffix, sep, quote, value):
        return m.group(0)
    return f"{key}{suffix}{sep}{quote}{mask(value)}"


def redact_key_values(text: str) -> str:
    """Mask the values of credential-named ``key=value`` / ``key: value`` pairs."""
    return _KV_SECRET.sub(_kv_sub, text)


# ── Bearer / Basic credentials in free text ───────────────────────────────
# Hermes's redactor masks these in an ``Authorization`` header only, so
# ``use Bearer <token>`` in a prompt or a tool result passed. This pass runs
# after either redactor; the value is judged by its shape so prose survives.
# The second lookbehind is the ``\\n`` of JSON that was cut and no longer parses.
_AUTH_VALUE = re.compile(
    r"(?i)(?:(?<![A-Za-z0-9_])|(?<=\\[nrt]))(bearer|basic)"
    r"([\"']?[ \t]*:[ \t]*[\"']?|[ \t]+[\"']?)"
    r"([A-Za-z0-9._~+/=\-]{8,})"
)
# What Hermes leaves of a masked token: ``sk-ant...ghij``.
_HERMES_MASKED = re.compile(r"[^.]{1,8}\.{3}[^.]{4}")
_TOKEN_SEPARATORS = re.compile(r"[._~+/=\-]+")
_OPAQUE_WORD = 20  # an unbroken run this long is a token even without a digit


def _is_auth_token(scheme: str, value: str) -> bool:
    """Whether the word after ``Bearer`` / ``Basic`` is a credential.

    A Basic one is base64 of ``user:password``. A Bearer one mixes letters and
    digits, or holds an unbroken run of 20 characters, so ``Bearer
    authentication`` and ``Bearer my-access-token`` stay.
    """
    if _HERMES_MASKED.fullmatch(value):
        return False
    if scheme.lower() == "basic":
        body = value.rstrip("=.")
        try:
            decoded = base64.b64decode(body + "=" * (-len(body) % 4), validate=True).decode("utf-8")
        except ValueError:
            return False
        return ":" in decoded and decoded.isprintable()
    if any(c.isdigit() for c in value) and any(c.isalpha() for c in value):
        return True
    return any(len(run) >= _OPAQUE_WORD for run in _TOKEN_SEPARATORS.split(value))


def _auth_sub(m: "re.Match[str]") -> str:
    scheme, sep, value = m.groups()
    return f"{scheme}{sep}{mask(value)}" if _is_auth_token(scheme, value) else m.group(0)


def redact_auth_values(text: str) -> str:
    """Mask the token of ``Bearer <token>`` / ``Basic <base64>`` written anywhere."""
    return _AUTH_VALUE.sub(_auth_sub, text)


def _redaction_enabled() -> bool:
    """Hermes's effective switch (per profile) when Hermes is loaded, else the env var."""
    try:
        from agent.redact import _redact_enabled  # type: ignore[import-not-found]

        return bool(_redact_enabled())
    except Exception:
        return _fallback_enabled()


# A picture written as base64: in a ``data:`` URL anywhere, or as the whole text
# (Anthropic's ``source.data``). The first characters are the file's own magic
# number (PNG, JPEG, GIF, WebP), so nothing else passes for one.
_PICTURE_BYTES = r"(?:iVBORw0KGgo|/9j/|R0lGOD|UklGR)[A-Za-z0-9+/]+={0,2}"
_PICTURE_URL = re.compile(rf"(data:image/[\w.+*-]+;base64,{_PICTURE_BYTES})(?![\w+/=-])", re.ASCII)
_PICTURE = re.compile(_PICTURE_BYTES)


def redact_text(text: Any) -> Any:
    """:func:`_redact_plain` around the pictures in *text*.

    A picture's bytes are noise that now and then spells a credential
    (``eyJ…``), and one masked stretch leaves a picture nothing can open.
    """
    if not isinstance(text, str) or "data:image/" not in text:
        return text if isinstance(text, str) and _PICTURE.fullmatch(text) else _redact_plain(text)
    parts = _PICTURE_URL.split(text)
    parts[::2] = [_redact_plain(part) for part in parts[::2]]
    return "".join(parts)


def _redact_plain(text: Any) -> Any:
    """Redact secrets from *text*; non-strings and empty strings pass through unchanged.

    Hermes's redactor (or the built-in fallback), then the ``Bearer`` / ``Basic``
    pass (:func:`redact_auth_values`) and the key/value pass
    (:func:`redact_key_values`), all off when redaction is switched off.
    Never raises: a redactor failure returns the original text, the same
    choice Hermes makes for its own log formatter.
    """
    if not isinstance(text, str) or not text:
        return text
    redactor = _resolve_hermes_redactor()
    try:
        out = redactor(text) if redactor is not None else _fallback(text)
        auth = _AUTH_VALUE.search(out) is not None
        pairs = ":" in out or "=" in out
        if auth or pairs:
            enabled = _redaction_enabled() if redactor is not None else _fallback_enabled()
            if enabled and auth:
                out = redact_auth_values(out)
            if enabled and pairs:
                out = redact_key_values(out)
        return out
    except Exception:
        return text


# JSON keys whose value is a secret because of the key (``{"password": "…"}``).
# Only a candidate filter: the redactor still decides, with the key in view.
_JSON_SECRET_KEY = re.compile(
    r"(key|secret|token|pass|pwd|\bpw\b|auth|credential|cookie|dsn|signature|session|bearer)", re.I
)
_NOT_JSON = object()


def _redact_json_leaf(key: Optional[str], value: str) -> str:
    """One string of a parsed JSON document, redacted.

    A value under a credential-shaped key is redacted as a one-entry object so
    key-based rules see the key; if that object no longer parses, or the key is
    an ordinary one, the bare value is redacted.
    """
    if key is not None and _JSON_SECRET_KEY.search(key):
        try:
            # A one-entry object stays one entry; a quoted value stays a string.
            (out,) = json.loads(redact_text(json.dumps({key: value}, ensure_ascii=False))).values()
            return out
        except ValueError:
            pass
    return redact_text(value)


def _redact_json_tree(node: Any, key: Optional[str], changed: list) -> Any:
    if isinstance(node, str):
        out = _redact_json_leaf(key, node)
        if out != node:
            changed[0] = True
        return out
    if isinstance(node, list):
        return [_redact_json_tree(item, key, changed) for item in node]
    if isinstance(node, dict):
        return {k: _redact_json_tree(v, k, changed) for k, v in node.items()}
    return node


# A JSON string, the last one possibly cut off, and the colon that makes it a key.
_JSON_STRING = re.compile(r'"((?:[^"\\]|\\.)*)(?:"(\s*:)?|\\?\Z)', re.S)
_CUT_ESCAPE = re.compile(r"\\u[0-9a-fA-F]{0,3}\Z")


def _redact_json_strings(text: str) -> str:
    """Redact the strings of a JSON text that may be cut off anywhere.

    A cut document does not parse, and as raw text its escapes hide secrets:
    in ``\\nsk-...`` the ``n`` reads as part of the credential's word. So each
    string is decoded, redacted under its key and encoded again. The rest of
    the text, and every string with nothing to mask, stays as it was.
    """
    key: Optional[str] = None
    end = 0

    def replace(m: "re.Match[str]") -> str:
        nonlocal key, end
        if "}" in text[end : m.start()]:
            key = None
        end = m.end()
        body = _CUT_ESCAPE.sub("", m.group(1)) if m.end() == len(text) else m.group(1)
        try:
            value = json.loads(f'"{body}"', strict=False)
        except ValueError:
            return m.group(0)
        if m.group(2):
            key = value
            return m.group(0)
        out = _redact_json_leaf(key, value)
        return m.group(0) if out == value else json.dumps(out, ensure_ascii=False)

    return _JSON_STRING.sub(replace, text)


def redact_content(text: Any) -> Any:
    """:func:`redact_text` that keeps a JSON document valid JSON.

    Content attributes are often JSON (``input.value`` with
    ``application/json``, ``gen_ai.*.messages``, a tool result). Redacting the
    serialised text can break it: Hermes's ``KEY=\\S+`` rule runs through an
    escaped newline and the closing quote. A JSON object, array or string is
    therefore parsed and redacted string by string, then serialised again, and
    only when a string changed, so a document with nothing to mask comes back
    as the same text. Values under credential-shaped keys keep their key in
    view. Text that only starts like JSON (a clipped document, JSON lines) has
    its strings redacted, then the whole. Anything else is redacted as text.
    Never raises.
    """
    if not isinstance(text, str) or not text:
        return text
    if text.lstrip()[:1] in ("{", "[", '"'):
        try:
            parsed = json.loads(text)
        except ValueError:
            parsed = _NOT_JSON
        if parsed is not _NOT_JSON:
            changed = [False]
            out = _redact_json_tree(parsed, None, changed)
            return json.dumps(out, ensure_ascii=False) if changed[0] else text
        text = _redact_json_strings(text)
    return redact_text(text)


# ── Clipping (a cut must not hide a secret from the redactor) ─────────────
# How far past the cut the text is redacted, so a secret that starts before the
# cut is seen whole. Longer than an RSA-4096 private key in PEM form.
_CLIP_MARGIN = 4096
# Masking can shorten the text; how often the window may grow to make up for it.
_CLIP_ROUNDS = 3


def _masked_prefix(text: str, keep: int) -> str:
    """The first *keep* characters of *text*, longer than that, with its secrets masked.

    The text is redacted up to a margin past the cut, so the cost follows
    *keep*, not the size of the text. The margin itself is never shown: a
    secret may be cut off at its end.
    """
    size = keep
    for _ in range(_CLIP_ROUNDS):
        window = text[: size + _CLIP_MARGIN]
        masked = redact_content(window)
        safe = len(masked) - (_CLIP_MARGIN if len(window) < len(text) else 0)
        if safe >= keep or len(window) == len(text):
            break
        size += keep - safe  # masking shortened the text: take in as much more
    return masked[: max(0, min(keep, safe))]


def clip_redacted(value: Any, max_chars: int, layout: bool = False) -> Optional[str]:
    """:func:`helpers.clip_preview` for content: secrets are masked before the cut.

    Text that fits is returned as :func:`clip_preview` returns it; the export
    pass redacts it. ``layout`` keeps the line breaks and the indentation, for
    a value that is read as code or as a document rather than on one line.
    """
    text = strip_ansi(value) if layout else flatten_text(value)
    if text is None or max_chars <= 3 or len(text) <= max_chars:
        return text if layout and text and max_chars > 3 else clip_preview(text, max_chars)
    return f"{_masked_prefix(text, max_chars - 3)}..."


def truncate_redacted(value: Any, max_len: int) -> str:
    """:func:`helpers.truncate_string` for free text (a command, a path, an
    error): secrets are masked before the cut. Text that fits is unchanged."""
    text = truncate_string(value, sys.maxsize)
    return text if len(text) <= max_len else f"{_masked_prefix(text, max_len)}..."


def join_redacted(items: List[str], sep: str, limit: int = 500) -> str:
    """:func:`helpers.clip_joined` for free text: secrets are masked before the cut."""
    joined = sep.join(items)
    if limit <= 3 or len(joined) <= limit:
        return clip_joined(items, sep, limit)
    return f"{_masked_prefix(joined, limit - 3)}..."


# How deep a nested attribute value is followed. An OTel value is a small tree;
# the bound only stops a pathological one from recursing without end.
_MAX_VALUE_DEPTH = 16


def _redact_value_tree(value: Any, key: Optional[str], depth: int) -> Any:
    """*value* with its strings redacted; the same object when nothing changed.

    *key* is the mapping key the value sits under, if any, so a secret that is
    one only because of its key (``{"password": "…"}``) is still masked.
    """
    if isinstance(value, str):
        if key is not None and _JSON_SECRET_KEY.search(key):
            out = _redact_json_leaf(key, value)
        else:
            out = redact_content(value)
        # A redactor may hand back an equal copy: keep the original object then.
        return value if out == value else out
    if isinstance(value, (bytes, bytearray)):
        try:
            text = bytes(value).decode("utf-8")
        except UnicodeDecodeError:
            return value  # not text: nothing a text pattern could match
        out = _redact_value_tree(text, key, depth)
        return value if out == text else type(value)(out.encode("utf-8"))
    if depth >= _MAX_VALUE_DEPTH:
        return value
    if isinstance(value, (list, tuple)):
        items = [_redact_value_tree(v, key, depth + 1) for v in value]
        if all(a is b for a, b in zip(items, value)):
            return value
        return tuple(items) if isinstance(value, tuple) else items
    if isinstance(value, Mapping):
        pairs = {
            k: _redact_value_tree(v, k if isinstance(k, str) else None, depth + 1)
            for k, v in value.items()
        }
        if all(pairs[k] is v for k, v in value.items()):
            return value
        return pairs
    return value


def redact_value(value: Any) -> Any:
    """:func:`redact_content` for an OTel attribute value.

    A span attribute is a string or a flat sequence; a log attribute may also
    be bytes, a mapping, or sequences and mappings nested in each other. Every
    string in the value is redacted, text held as UTF-8 bytes included, and a
    string under a credential-shaped mapping key is redacted with its key in
    view. The value keeps its shape and types, and comes back as the same
    object when nothing was masked. Never raises.
    """
    try:
        return _redact_value_tree(value, None, 0)
    except Exception:
        return value


def redact_attributes(attrs: Optional[MutableMapping[str, Any]]) -> None:
    """Redact every value in *attrs* in place with :func:`redact_value`: a
    string, bytes, or the strings inside a sequence or mapping, however nested.
    Other value types are left alone."""
    if not attrs:
        return
    try:
        for key in list(attrs.keys()):
            value = attrs[key]
            redacted = redact_value(value)
            if redacted is not value:
                attrs[key] = redacted
    except Exception:
        pass


def redaction_source() -> str:
    """``"hermes"`` when Hermes's redactor is in use, ``"builtin"`` for the fallback, ``"off"`` when disabled."""
    if _resolve_hermes_redactor() is not None:
        return "hermes"
    return "builtin" if _fallback_enabled() else "off"


# ── Name-based masking (the settings report) ──────────────────────────────

_SECRET_NAME = re.compile(
    r"(key|secret|token|password|passwd|dsn|authorization|credential|cookie)", re.I
)
# HTTP header names that carry a credential: the generic words above plus the
# vendor spellings (``x-honeycomb-team``, ``x-api-key``, ``api-key``) and any
# ``x-…-auth``; a header is almost always an auth header in this file.
_HEADER_SECRET_NAME = re.compile(
    r"(key|secret|token|password|passwd|dsn|authorization|credential|cookie|auth|signature"
    r"|^x-[a-z0-9]+-team$)",
    re.I,
)
# Env vars whose value is a ``k=v,k2=v2`` header list (OTel SDK spelling).
_HEADER_LIST_NAME = re.compile(r"_HEADERS$", re.I)


def is_secret_name(name: str) -> bool:
    """Whether a key, field or env var name looks like it holds a credential."""
    return bool(_SECRET_NAME.search(name or ""))


def is_header_secret_name(name: str) -> bool:
    """Whether an HTTP *header* name carries a credential (wider than :func:`is_secret_name`)."""
    return bool(_HEADER_SECRET_NAME.search(name or ""))


def is_secret_value(value: Any) -> bool:
    """Bearer/Basic auth strings are secrets whatever their key is called."""
    return isinstance(value, str) and value.strip().lower().startswith(("bearer ", "basic "))


def mask_header_pairs(raw: str) -> str:
    """Mask the secret values of a ``k=v,k2=v2`` header list, pair by pair.

    ``OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer abc,x-team=blue`` →
    ``Authorization=••••••,x-team=blue``. A pair whose header name is not an
    auth name but whose value is a bearer/basic string is masked too; a pair
    without ``=`` is left as written.
    """
    out = []
    for pair in raw.split(","):
        k, sep, v = pair.partition("=")
        if sep and v.strip() and (is_header_secret_name(k.strip()) or is_secret_value(v)):
            out.append(f"{k}={REPORT_MASK}")
        else:
            out.append(pair)
    return ",".join(out)


def mask_env_value(name: str, raw: str) -> str:
    """The value of one environment variable as the report may show it."""
    if _HEADER_LIST_NAME.search(name or ""):
        return mask_header_pairs(raw)
    if is_secret_name(name) or is_secret_value(raw):
        return REPORT_MASK
    return raw
