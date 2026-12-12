"""The two shape defects in the per-call cost path.

Hermes's ``post_api_request`` usage is ``asdict(CanonicalUsage)``, so
``cache_write_by_ttl`` arrives as a tuple — ``()`` when the response named no
cache tier. Core pricing reads that field with ``dict(...)``; the plugin's int
coercion turned it into ``0`` and core raised on the int, so the whole estimate
was lost and the span carried no cost. The same hook carries no API key, and a
gateway's ``/v1/models`` price list answers only to an authenticated request, so
an endpoint that publishes its rates there priced as ``unknown``.
"""

import sys

import pytest
from helpers.config import install_config

from hermes_otel.hooks.usage import _cache_write_dict, _endpoint_api_key


class TestCacheWriteDict:
    def test_empty_tuple_is_no_tier(self):
        assert _cache_write_dict(()) == {}

    def test_real_bucket_is_preserved(self):
        assert _cache_write_dict((("1h", 4096),)) == {"1h": 4096}

    def test_dict_passes_through(self):
        assert _cache_write_dict({"1h": 4096}) == {"1h": 4096}

    @pytest.mark.parametrize("value", [0, None, "x", 3.5])
    def test_not_a_bucket_list_is_no_tier(self, value):
        """to_int on these yields 0, which is what core pricing raised on."""
        assert _cache_write_dict(value) == {}

    def test_malformed_pairs_are_no_tier(self):
        assert _cache_write_dict(("not-a-pair",)) == {}

    @pytest.mark.parametrize(
        "value", [(), (("1h", 4096),), {"1h": 4096}, 0, None, "junk", ("not-a-pair",)]
    )
    def test_result_is_what_core_pricing_reads(self, value):
        """``_cache_write_buckets`` calls ``dict(usage.cache_write_by_ttl)``. The result
        must be dict-shaped for that to work; the int the old code passed was not."""
        assert dict(_cache_write_dict(value)) == _cache_write_dict(value)


class TestEndpointApiKey:
    def test_key_env_resolves_from_the_matching_provider_entry(self, monkeypatch):
        install_config(
            monkeypatch,
            {"bifrost": {"base_url": "https://bifrost.test/v1", "key_env": "BIFROST_VK"}},
            {"BIFROST_VK": "vk-123"},
        )
        assert _endpoint_api_key("https://bifrost.test/v1") == "vk-123"

    def test_api_key_env_spelling(self, monkeypatch):
        install_config(
            monkeypatch,
            {"p": {"base_url": "https://x.test/v1", "api_key_env": "X_KEY"}},
            {"X_KEY": "k-9"},
        )
        assert _endpoint_api_key("https://x.test/v1") == "k-9"

    def test_default_port_matches_the_bare_host(self, monkeypatch):
        install_config(
            monkeypatch,
            {"p": {"base_url": "https://x.test", "key_env": "X_KEY"}},
            {"X_KEY": "k-9"},
        )
        assert _endpoint_api_key("https://x.test:443/v1") == "k-9"

    def test_a_different_origin_is_not_the_entry(self, monkeypatch):
        """http vs https are different trust boundaries, as the core treats them."""
        install_config(
            monkeypatch,
            {"p": {"base_url": "http://x.test/v1", "key_env": "X_KEY"}},
            {"X_KEY": "k-9"},
        )
        assert _endpoint_api_key("https://x.test/v1") == ""

    def test_no_base_url(self, monkeypatch):
        install_config(
            monkeypatch,
            {"p": {"base_url": "https://x.test/v1", "key_env": "X_KEY"}},
            {"X_KEY": "k-9"},
        )
        assert _endpoint_api_key("") == ""

    def test_unmatched_endpoint_is_empty(self, monkeypatch):
        install_config(
            monkeypatch,
            {"p": {"base_url": "https://y.test/v1", "key_env": "Y_KEY"}},
            {"Y_KEY": "k"},
        )
        assert _endpoint_api_key("https://x.test/v1") == ""

    def test_missing_env_var_is_empty(self, monkeypatch):
        install_config(monkeypatch, {"p": {"base_url": "https://x.test/v1", "key_env": "ABSENT"}})
        assert _endpoint_api_key("https://x.test/v1") == ""

    def test_entry_without_a_key_env_is_empty(self, monkeypatch):
        install_config(monkeypatch, {"p": {"base_url": "https://x.test/v1"}})
        assert _endpoint_api_key("https://x.test/v1") == ""

    def test_non_dict_config_is_empty(self, monkeypatch):
        install_config(monkeypatch, ["not", "a", "mapping"])
        assert _endpoint_api_key("https://x.test/v1") == ""

    def test_missing_modules_fail_open(self, monkeypatch):
        """An older Hermes build, and the test suite itself, have none of the modules."""
        monkeypatch.setitem(sys.modules, "agent.secret_scope", None)
        monkeypatch.setitem(sys.modules, "hermes_cli.config", None)
        monkeypatch.setitem(sys.modules, "utils", None)
        assert _endpoint_api_key("https://x.test/v1") == ""


class TestKeyComesFromHermes:
    """The plugin does not read a provider credential from the process environment.

    The catalog review of 1.33.4 (NousResearch/hermes-agent#167127): a plugin reads
    Hermes's provider credentials through ``agent.secret_scope.get_secret``, and in
    a gateway serving several profiles ``os.environ`` holds the launch profile's key,
    not the serving profile's.
    """

    ROW = {"p": {"base_url": "https://x.test/v1", "key_env": "X_KEY"}}

    def test_the_serving_profiles_key_wins_over_the_process_environment(self, monkeypatch):
        install_config(monkeypatch, self.ROW, env={"X_KEY": "launch"}, secrets={"X_KEY": "serving"})
        assert _endpoint_api_key("https://x.test/v1") == "serving"

    def test_a_key_only_in_the_process_environment_is_not_used(self, monkeypatch):
        install_config(monkeypatch, self.ROW, env={"X_KEY": "launch"}, secrets={})
        assert _endpoint_api_key("https://x.test/v1") == ""

    def test_an_unscoped_read_is_no_key(self, monkeypatch):
        """Core raises when multiplexing is on and no profile scope is bound."""
        install_config(monkeypatch, self.ROW, env={"X_KEY": "launch"})

        def unscoped(name, default=None):
            raise RuntimeError(f"get_secret({name!r}) called with no profile secret scope")

        monkeypatch.setattr(sys.modules["agent.secret_scope"], "get_secret", unscoped)
        assert _endpoint_api_key("https://x.test/v1") == ""

    def test_a_hermes_without_get_secret_is_no_key(self, monkeypatch):
        """No fallback to the environment on a build that predates the secret scope."""
        install_config(monkeypatch, self.ROW, env={"X_KEY": "launch"})
        monkeypatch.setitem(sys.modules, "agent.secret_scope", None)
        assert _endpoint_api_key("https://x.test/v1") == ""

    def test_the_module_reads_no_environment_and_no_private_core_name(self):
        import ast
        import inspect

        from hermes_otel.hooks import usage

        tree = ast.parse(inspect.getsource(usage))
        imported = {
            (node.module, alias.name)
            for node in ast.walk(tree)
            if isinstance(node, ast.ImportFrom)
            for alias in node.names
        } | {
            (None, alias.name)
            for node in ast.walk(tree)
            if isinstance(node, ast.Import)
            for alias in node.names
        }
        assert not any(name == "os" or module == "os" for module, name in imported)
        assert not [
            (module, name)
            for module, name in imported
            if name.startswith("_") and (module or "").split(".")[0] in ("agent", "hermes_cli")
        ]
