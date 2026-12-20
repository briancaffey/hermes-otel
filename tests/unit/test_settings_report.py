"""The Settings tab's report: every field with its source, secrets masked,
the environment inventory, and the raw / effective YAML renderings.
"""

from __future__ import annotations

import dataclasses

import pytest

from hermes_otel import plugin_config as pc
from hermes_otel import settings_report
from hermes_otel.backend_config import BackendConfig
from hermes_otel.backend_specs import SPECS
from hermes_otel.plugin_config import FIELD_DOCS, FIELD_GROUPS, HermesOtelConfig
from hermes_otel.settings_report import (
    MASK,
    build_settings_report,
    capture_summary,
    effective_yaml,
    env_inventory,
    field_reports,
    is_secret_name,
    redact_yaml_text,
)

YAML = """\
project_name: demo
query_backend: phoenix
preview_max_chars: lots
capture_full_prompts: true
headers:
  x-team: blue
  Authorization: Bearer abc123
backends:
  - type: phoenix
    name: phx
    endpoint: http://localhost:6006/v1/traces
    metrics: false
  - type: langfuse
    endpoint: http://localhost:3000
    public_key: pk-inline
    secret_key: ${LF_SECRET}
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    user: root@example.com
    password_env: OO_PASSWORD
"""


@pytest.fixture()
def home(tmp_path, monkeypatch):
    """A HERMES_HOME with a durable config file; env overrides cleared."""
    pytest.importorskip("yaml")
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.delenv(pc.CONFIG_PATH_ENV, raising=False)
    for key in pc.field_kinds():
        monkeypatch.delenv(pc.ENV_PREFIX + key.upper(), raising=False)
    monkeypatch.setattr(pc, "DURABLE_CONFIG_PATH", tmp_path / "hermes_otel.yaml")
    monkeypatch.setattr(
        pc, "DEFAULT_CONFIG_PATH", tmp_path / "plugins" / "hermes_otel" / "config.yaml"
    )
    (tmp_path / "hermes_otel.yaml").write_text(YAML, encoding="utf-8")
    monkeypatch.setenv("LF_SECRET", "sk-expanded")
    monkeypatch.setenv("OO_PASSWORD", "pw")
    return tmp_path


class TestFieldReports:
    def test_sources_follow_loader_precedence(self, home, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_PROJECT_NAME", "from-env")
        report = build_settings_report()
        by_key = {f["key"]: f for f in report["fields"]}
        assert by_key["project_name"]["source"] == "env"
        assert by_key["project_name"]["value"] == "from-env"
        assert by_key["project_name"]["file_value"] == "demo"
        assert by_key["project_name"]["env_var"] == "HERMES_OTEL_PROJECT_NAME"
        assert by_key["capture_full_prompts"]["source"] == "file"
        assert by_key["capture_full_prompts"]["value"] is True
        assert by_key["capture_full_prompts"]["changed"] is False  # full is the default
        # content_capture was not written but the legacy key decided it.
        assert by_key["content_capture"]["value"] == "full"
        assert by_key["content_capture"]["source"] == "file"
        assert by_key["content_capture"]["derived_from"] == ["capture_full_prompts"]
        assert by_key["enabled"]["source"] == "default"
        assert by_key["enabled"]["changed"] is False
        assert by_key["backends"]["env_var"] is None  # yaml-only field
        assert report["counts"]["env"] == 1
        assert report["counts"]["file"] >= 3

    def test_content_capture_drives_the_legacy_flags_in_the_report(self, home, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_CONTENT_CAPTURE", "off")
        by_key = {f["key"]: f for f in build_settings_report()["fields"]}
        assert by_key["content_capture"]["source"] == "env"
        for key in ("capture_previews", "capture_full_prompts", "capture_full_responses"):
            assert by_key[key]["value"] is False, key
            assert by_key[key]["source"] == "env"
            assert by_key[key]["derived_from"] == ["content_capture"]

    def test_invalid_file_and_env_values_are_flagged_not_used(self, home, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_FLUSH_INTERVAL_MS", "soon")
        by_key = {f["key"]: f for f in build_settings_report()["fields"]}
        assert by_key["preview_max_chars"]["file_invalid"] is True
        assert by_key["preview_max_chars"]["value"] == HermesOtelConfig().preview_max_chars
        assert by_key["preview_max_chars"]["source"] == "default"
        assert by_key["flush_interval_ms"]["env_invalid"] is True
        assert by_key["flush_interval_ms"]["env_raw"] == "soon"
        assert by_key["flush_interval_ms"]["source"] == "default"

    def test_every_field_has_group_kind_and_description(self, home):
        groups = {g for g, _ in FIELD_GROUPS}
        for f in build_settings_report()["fields"]:
            assert f["group"] in groups, f["key"]
            assert f["kind"] in ("bool", "int", "float", "str", "list", "map", "backends")
            assert f["description"]

    def test_unknown_file_keys_are_listed_with_known_notes(self, home):
        unknown = build_settings_report()["config"]["unknown_keys"]
        assert unknown == [{"key": "query_backend", "note": pytest.approx(unknown[0]["note"])}]
        assert "Dashboard" in unknown[0]["note"]


class TestSecrets:
    @pytest.mark.parametrize(
        "name,secret",
        [
            ("secret_key", True),
            ("password", True),
            ("OTEL_UPTRACE_DSN", True),
            ("Authorization", True),
            ("project_name", False),
            ("endpoint", False),
        ],
    )
    def test_secret_names(self, name, secret):
        assert is_secret_name(name) is secret

    def test_headers_map_masks_auth_values(self, home):
        by_key = {f["key"]: f for f in build_settings_report()["fields"]}
        assert by_key["headers"]["value"] == {"x-team": "blue", "Authorization": MASK}
        assert build_settings_report(reveal=True)["fields"]
        revealed = {f["key"]: f for f in build_settings_report(reveal=True)["fields"]}
        assert revealed["headers"]["value"]["Authorization"] == "Bearer abc123"

    def test_backend_credentials_report_source_not_value(self, home, monkeypatch):
        monkeypatch.setenv("LANGFUSE_SECRET_KEY", "should-not-apply-to-phoenix")
        backends = {b["name"]: b for b in build_settings_report()["fields"][-1]["value"]}
        assert backends["phx"]["credentials"] == []
        assert backends["phx"]["signals"]["metrics"] == {
            "supported": False,
            "override": False,
            "configured": "off",
            "exported": False,
            "mode": "off",
            "readable": False,
        }
        lf = {c["field"]: c for c in backends["langfuse"]["credentials"]}
        assert lf["public_key"]["source"] == "file (inline)"
        assert lf["public_key"]["value"] == MASK
        assert lf["secret_key"]["source"] == "file, expanded from ${LF_SECRET}"
        assert lf["secret_key"]["value"] == MASK
        oo = {c["field"]: c for c in backends["openobserve"]["credentials"]}
        assert oo["user"]["value"] == "root@example.com"  # not a secret name
        assert oo["password"]["source"] == "env OO_PASSWORD"
        assert oo["password"]["value"] == MASK

    def test_reveal_shows_backend_secret_values(self, home):
        backends = {b["name"]: b for b in build_settings_report(reveal=True)["fields"][-1]["value"]}
        lf = {c["field"]: c for c in backends["langfuse"]["credentials"]}
        assert lf["secret_key"]["value"] == "sk-expanded"

    def test_raw_yaml_is_redacted_unless_revealed(self, home):
        raw = build_settings_report()["config"]["raw"]
        assert "pk-inline" not in raw
        assert f"public_key: {MASK}" in raw
        assert "secret_key: ${LF_SECRET}" in raw  # an env reference is not a secret
        assert f"Authorization: {MASK}" in raw
        assert "password_env: OO_PASSWORD" in raw  # names an env var, not a secret
        assert "x-team: blue" in raw
        assert "pk-inline" in build_settings_report(reveal=True)["config"]["raw"]

    def test_redact_keeps_comments_and_structure(self):
        text = "api_key: abc  # keep me\nname: fine\n  token: xyz\nkey_env: MY_KEY\nauth: Basic dXNlcg==\n"
        assert redact_yaml_text(text) == (
            f"api_key: {MASK}  # keep me\nname: fine\n  token: {MASK}\nkey_env: MY_KEY\nauth: Basic {MASK}\n"
        )


class TestEnvInventory:
    def test_overrides_known_and_other_vars(self, home, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_CAPTURE_LOGS", "true")
        monkeypatch.setenv("LANGSMITH_API_KEY", "ls-secret")
        monkeypatch.setenv("OTEL_SOMETHING_NEW", "x")
        env = {e["name"]: e for e in env_inventory()}
        assert env["HERMES_OTEL_CAPTURE_LOGS"] == {
            "name": "HERMES_OTEL_CAPTURE_LOGS",
            "group": "override",
            "description": FIELD_DOCS["capture_logs"],
            "set": True,
            "value": "true",
            "maps_to": "capture_logs",
        }
        assert env["HERMES_OTEL_ENABLED"]["set"] is False
        assert env["HERMES_HOME"]["set"] is True and env["HERMES_HOME"]["group"] == "plugin"
        assert env["LANGSMITH_API_KEY"]["value"] == MASK
        assert env["OTEL_SOMETHING_NEW"]["group"] == "other"
        assert (
            env_inventory(reveal=True)[
                [e["name"] for e in env_inventory()].index("LANGSMITH_API_KEY")
            ]["value"]
            == "ls-secret"
        )

    def test_otel_service_name_row_gives_its_precedence(self):
        row = {e["name"]: e for e in env_inventory()}["OTEL_SERVICE_NAME"]
        assert "resource_attributes" in row["description"]
        assert "`service_name` setting" in row["description"]

    def test_maps_and_backends_have_no_override_var(self):
        names = {e["maps_to"] for e in env_inventory() if e["group"] == "override"}
        assert "backends" not in names and "headers" not in names


class TestRenderings:
    def test_effective_yaml_names_each_source(self, home, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_PROJECT_NAME", "from-env")
        report = build_settings_report()
        text = report["effective_yaml"]
        assert "project_name: from-env  # env HERMES_OTEL_PROJECT_NAME" in text
        assert "capture_full_prompts: true  # file" in text
        assert "enabled: true  # default" in text
        assert "- type: phoenix" in text and "name: phx" in text and "metrics: false" in text
        assert "password_env: OO_PASSWORD" in text
        assert "pk-inline" not in text  # masked
        assert str(home / "hermes_otel.yaml") in text

    def test_effective_yaml_without_a_file(self, tmp_path):
        reports, _ = field_reports({})
        text = effective_yaml(reports, None)
        assert "with no config file" in text
        assert "\nbackends:" not in text.split("\n\n", 1)[1]  # unset list is omitted

    def test_config_block_reports_path_and_source(self, home):
        cfg = build_settings_report()["config"]
        assert cfg["path"] == str(home / "hermes_otel.yaml")
        assert cfg["path_source"] == "durable"
        assert cfg["exists"] is True and cfg["parse_ok"] is True
        assert cfg["mtime"] is not None

    def test_config_block_carries_the_short_fingerprint(self, home):
        # The same value the plugin logs when it builds its pipeline (#484):
        # what the loader resolves from this file and environment.
        cfg = build_settings_report()["config"]
        assert cfg["fingerprint"] == pc.load_config().fingerprint()[: pc.SHORT_FINGERPRINT_CHARS]
        assert len(cfg["fingerprint"]) == pc.SHORT_FINGERPRINT_CHARS
        assert build_settings_report(reveal=True)["config"]["fingerprint"] == cfg["fingerprint"]

    def test_missing_file_is_reported_not_an_error(self, tmp_path, monkeypatch):
        monkeypatch.setenv("HERMES_HOME", str(tmp_path))
        monkeypatch.delenv(pc.CONFIG_PATH_ENV, raising=False)
        monkeypatch.setattr(pc, "DURABLE_CONFIG_PATH", tmp_path / "hermes_otel.yaml")
        monkeypatch.setattr(pc, "DEFAULT_CONFIG_PATH", tmp_path / "nope.yaml")
        report = build_settings_report()
        assert report["config"]["path"] is None
        assert report["config"]["path_source"] == "none"
        assert report["config"]["raw"] is None
        assert report["counts"]["file"] == 0
        assert report["process"]["hermes_home"] == str(tmp_path)

    def test_explicit_env_path_is_reported_even_when_missing(self, tmp_path, monkeypatch):
        monkeypatch.setenv(pc.CONFIG_PATH_ENV, str(tmp_path / "missing.yaml"))
        cfg = build_settings_report()["config"]
        assert cfg["path_source"] == "env" and cfg["exists"] is False


class TestCaptureSummary:
    def test_modes(self):
        assert capture_summary(HermesOtelConfig())["mode"] == "full"
        assert capture_summary(HermesOtelConfig(capture_previews=False))["mode"] == "off"
        preview = capture_summary(
            HermesOtelConfig(capture_full_prompts=False, capture_full_responses=False)
        )
        assert preview["mode"] == "preview" and "1200" in preview["detail"]
        full = capture_summary(HermesOtelConfig(capture_full_responses=False))
        assert full["mode"] == "full" and full["detail"].startswith("full prompts on")
        both = capture_summary(HermesOtelConfig())
        assert "full prompts and full responses" in both["detail"]


CARDS_YAML = """\
metrics_temporality: delta
backends:
  - type: phoenix
    endpoint: http://localhost:6006/v1/traces
  - type: langfuse
    base_url: http://localhost:3000
    public_key: pk
    secret_key: sk
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    user: root@example.com
    password: pw
    metrics_temporality: cumulative
  - type: jaeger
    name: jaeger-docker
    endpoint: http://localhost:4318/v1/traces
  - type: jaeger
    name: jaeger-query
    endpoint: http://localhost:4318/v1/traces
    query_port: 16686
  - type: jaeger
    name: jaeger-proxied
    endpoint: https://jaeger.example.com/v1/traces
    metrics: true
  - type: lgtm
    endpoint: http://localhost:4318/v1/traces
    ui_url: http://localhost:3000/explore
    logs: false
  - type: signoz
    endpoint: http://localhost:4318/v1/traces
  - type: otlp
    name: collector
    endpoint: http://collector:4318/v1/traces
  - type: honeycomb
    api_key: hc
    region: eu
  - type: weave
    api_key: wb
    entity: acme
    project: agents
"""


class TestBackendCards:
    """The per-backend summary the Settings tab renders as cards."""

    @pytest.fixture()
    def cards(self, home):
        (home / "hermes_otel.yaml").write_text(CARDS_YAML, encoding="utf-8")
        report = build_settings_report()
        return {b["name"]: b for b in report["fields"][-1]["value"]}

    def test_type_support_is_separate_from_the_entry_override(self, cards):
        phx = cards["phoenix"]["signals"]
        assert phx["traces"] == {
            "supported": True,
            "override": None,
            "configured": "auto",
            "exported": True,
            "mode": "read_write",
            "readable": True,
        }
        assert phx["metrics"] == {
            "supported": False,
            "override": None,
            "configured": "auto",
            "exported": False,
            "mode": "read_only",
            "readable": True,
        }
        assert phx["logs"] == {
            "supported": False,
            "override": None,
            "configured": "auto",
            "exported": False,
            "mode": "read_only",
            "readable": True,
        }
        oo = cards["openobserve"]["signals"]
        assert oo["metrics"]["supported"] and oo["metrics"]["exported"]
        assert oo["logs"]["supported"] and oo["logs"]["exported"]
        # Forced on where the type does not accept the signal (a collector in front).
        forced = cards["jaeger-proxied"]["signals"]["metrics"]
        assert forced == {
            "supported": False,
            "override": True,
            "configured": "on",
            "exported": True,
            "mode": "read_write",
            "readable": True,
        }
        # Switched off where the type would accept it.
        off = cards["lgtm"]["signals"]["logs"]
        assert off == {
            "supported": True,
            "override": False,
            "configured": "off",
            "exported": False,
            "mode": "off",
            "readable": False,
        }

    def test_signal_report_matches_the_resolver(self, cards):
        """The card's exported flags are exactly what backends.resolve wires."""
        from hermes_otel import backends as b

        for name, bc in {
            "phoenix": BackendConfig(type="phoenix", endpoint="http://x/v1/traces"),
            "jaeger-proxied": BackendConfig(
                type="jaeger", endpoint="http://x/v1/traces", metrics=True
            ),
            "lgtm": BackendConfig(type="lgtm", endpoint="http://x/v1/traces", logs=False),
        }.items():
            rb = b.resolve(bc)
            sig = cards[name]["signals"]
            assert sig["traces"]["exported"] is rb.supports_traces
            assert sig["metrics"]["exported"] is rb.supports_metrics
            assert sig["logs"]["exported"] is rb.supports_logs

    def test_display_type_and_docs(self, cards):
        assert cards["signoz"]["display_type"] == "SigNoz"
        assert cards["signoz"]["docs_path"] == "/backends/signoz"
        assert cards["collector"]["display_type"] == "OTLP"
        assert cards["weave"]["display_type"] == "W&B Weave"
        assert all(c["known_type"] for c in cards.values())

    def test_ui_link_derived_where_the_ui_shares_the_otlp_origin(self, cards):
        assert cards["phoenix"]["ui"]["url"] == "http://localhost:6006"
        assert cards["phoenix"]["ui"]["source"] == "derived"
        assert cards["langfuse"]["ui"]["url"] == "http://localhost:3000"
        assert cards["openobserve"]["ui"]["url"] == "http://localhost:5080"

    def test_ui_link_never_guesses_a_port(self, cards):
        docker = cards["jaeger-docker"]["ui"]
        assert docker["url"] is None and "ui_url" in docker["note"]
        assert cards["jaeger-query"]["ui"]["url"] == "http://localhost:16686"
        assert cards["jaeger-proxied"]["ui"]["url"] == "https://jaeger.example.com"
        assert cards["signoz"]["ui"]["url"] is None
        assert cards["collector"]["ui"]["url"] is None

    def test_ui_link_from_the_file_wins(self, cards):
        assert cards["lgtm"]["ui"] == {
            "url": "http://localhost:3000/explore",
            "source": "file",
            "note": "ui_url from the config file",
        }

    def test_saas_ui_links(self, cards):
        assert cards["honeycomb"]["ui"]["url"] == "https://ui.eu1.honeycomb.io"
        assert cards["weave"]["ui"]["url"] == "https://wandb.ai/acme/agents/weave"

    @pytest.mark.parametrize(
        "alias, canonical",
        [(a, s.type) for s in SPECS for a in s.aliases],
    )
    @pytest.mark.parametrize(
        "endpoint", ["http://localhost:4318/v1/traces", "https://otel.example.com/v1/traces"]
    )
    def test_alias_entry_gets_its_canonical_types_ui_link(self, alias, canonical, endpoint):
        """An alias is another spelling of the same backend (#557)."""
        got = settings_report._ui_link(BackendConfig(type=alias, endpoint=endpoint), {})
        want = settings_report._ui_link(BackendConfig(type=canonical, endpoint=endpoint), {})
        assert got == want
        assert "generic OTLP collector" not in got["note"]

    def test_temporality_names_the_rule_that_set_it(self, cards):
        assert cards["signoz"]["metrics_temporality"] == {"value": "delta", "source": "type preset"}
        assert cards["openobserve"]["metrics_temporality"] == {
            "value": "cumulative",
            "source": "entry",
        }
        assert cards["collector"]["metrics_temporality"] == {
            "value": "delta",
            "source": "top-level metrics_temporality",
        }

    def test_temporality_default_without_top_level(self, home):
        (home / "hermes_otel.yaml").write_text(
            "backends:\n  - type: lgtm\n    endpoint: http://l:4318/v1/traces\n", encoding="utf-8"
        )
        (card,) = build_settings_report()["fields"][-1]["value"]
        assert card["metrics_temporality"] == {"value": "cumulative", "source": "SDK default"}

    @pytest.mark.parametrize(
        "entry, want_fields, want_credentials",
        [
            (
                BackendConfig(
                    type="victoria",
                    endpoint="http://localhost:10428",
                    metrics_endpoint="http://localhost:8428",
                    logs_endpoint="http://localhost:9428",
                ),
                {
                    "endpoint": "http://localhost:10428",
                    "metrics_endpoint": "http://localhost:8428",
                    "logs_endpoint": "http://localhost:9428",
                },
                {},
            ),
            (
                BackendConfig(
                    type="mlflow",
                    endpoint="http://localhost:5000",
                    experiment_id="7",
                    workspace="ws",
                ),
                {"endpoint": "http://localhost:5000"},
                {"experiment_id": "7", "workspace": "ws"},
            ),
            (
                BackendConfig(type="opik", workspace="acme", project="agents"),
                {},
                {"workspace": "acme", "project": "agents"},
            ),
            (
                BackendConfig(type="greptime", endpoint="http://localhost:4000", db="hermes"),
                {"endpoint": "http://localhost:4000"},
                {"db": "hermes"},
            ),
            (
                BackendConfig(
                    type="elastic", endpoint="http://localhost:8200", dataset="d", namespace="n"
                ),
                {"endpoint": "http://localhost:8200", "dataset": "d", "namespace": "n"},
                {},
            ),
        ],
        ids=["victoria", "mlflow", "opik", "greptime", "elastic"],
    )
    def test_every_configured_field_reaches_the_card_and_the_yaml(
        self, entry, want_fields, want_credentials
    ):
        """Regression for #501: the field lists are derived from the manifest and
        ``BackendConfig``, so no configured scalar is dropped from the card or
        from the effective YAML the tab offers to paste back."""
        card = settings_report._backend_summary(entry, {}, reveal=False)
        assert card["fields"] == want_fields
        assert {c["field"]: c["value"] for c in card["credentials"]} == want_credentials
        as_yaml = settings_report._backend_as_yaml(card)
        for k, v in {**want_fields, **want_credentials}.items():
            assert as_yaml[k] == v, k

    def test_field_lists_cover_every_backend_config_scalar(self):
        """Every ``BackendConfig`` field is either structured (reported under
        its own key), a credential from the manifest, a ``*_env`` pointer, or
        a plain scalar; nothing falls through."""
        names = {f.name for f in dataclasses.fields(BackendConfig)}
        covered = (
            set(settings_report._STRUCTURED_BACKEND_FIELDS)
            | set(settings_report._ALL_CREDENTIAL_FIELDS)
            | set(settings_report._PLAIN_BACKEND_FIELDS)
            | {n for n in names if n.endswith("_env")}
        )
        assert covered == names
        assert set(settings_report._ALL_CREDENTIAL_FIELDS) == {
            c.field for s in SPECS for c in s.credentials
        }

    def test_query_fields_and_effective_yaml_round_trip(self, cards, home):
        assert cards["jaeger-query"]["query_fields"] == {"query_port": 16686}
        assert cards["phoenix"]["query_fields"] == {}
        text = build_settings_report()["effective_yaml"]
        assert "query_port: 16686" in text
        assert "ui_url: http://localhost:3000/explore" in text
        assert "metrics_temporality: cumulative" in text
        assert "logs: false" in text


class TestMaskingGaps:
    """Credential masking gaps found in the dashboard review (#286)."""

    def test_otlp_header_list_is_masked_per_pair(self, monkeypatch):
        monkeypatch.setenv(
            "OTEL_EXPORTER_OTLP_HEADERS", "Authorization=Bearer abc,x-team=blue,api-key=k1"
        )
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_TRACES_HEADERS", "x-honeycomb-team=hcaik_abc")
        env = {e["name"]: e for e in env_inventory()}
        assert env["OTEL_EXPORTER_OTLP_HEADERS"]["value"] == (
            f"Authorization={MASK},x-team=blue,api-key={MASK}"
        )
        assert env["OTEL_EXPORTER_OTLP_TRACES_HEADERS"]["value"] == f"x-honeycomb-team={MASK}"
        revealed = {e["name"]: e for e in env_inventory(reveal=True)}
        assert revealed["OTEL_EXPORTER_OTLP_HEADERS"]["value"].startswith(
            "Authorization=Bearer abc"
        )

    def test_other_otel_vars_with_bearer_values_are_masked(self, monkeypatch):
        monkeypatch.setenv("OTEL_SOMETHING_NEW", "Bearer tok")
        env = {e["name"]: e for e in env_inventory()}
        assert env["OTEL_SOMETHING_NEW"]["value"] == MASK

    def test_yaml_list_item_secret_is_masked(self):
        text = "backends:\n  - secret_key: sk-on-dash-line\n    name: x\n  - public_key: pk\n"
        assert redact_yaml_text(text) == (
            f"backends:\n  - secret_key: {MASK}\n    name: x\n  - public_key: {MASK}\n"
        )

    def test_yaml_header_values_are_masked_inside_headers_block(self):
        text = (
            "headers:\n  x-honeycomb-team: hcaik_abc\n  x-team: blue\n"
            "resource_attributes:\n  team: platform\nname: fine\n"
        )
        assert redact_yaml_text(text) == (
            f"headers:\n  x-honeycomb-team: {MASK}\n  x-team: blue\n"
            "resource_attributes:\n  team: platform\nname: fine\n"
        )

    def test_yaml_block_scalar_secret_is_masked(self):
        text = "secret_key: |\n  line one\n  line two\nname: ok\n"
        assert redact_yaml_text(text) == f"secret_key: |\n  {MASK}\n  {MASK}\nname: ok\n"
        assert redact_yaml_text("api_key: >-\n  abc\n") == f"api_key: >-\n  {MASK}\n"

    def test_quoted_keys_and_env_refs_stay_correct(self):
        text = '"api_key": abc\nsecret_key_env: VAR\ntoken: ${TOK}\n'
        assert (
            redact_yaml_text(text) == f'"api_key": {MASK}\nsecret_key_env: VAR\ntoken: ${{TOK}}\n'
        )

    def test_headers_map_masks_vendor_team_header(self, home):
        (home / "hermes_otel.yaml").write_text(
            YAML + "    headers:\n      x-honeycomb-team: hcaik\n      x-team: blue\n",
            encoding="utf-8",
        )
        backends = {b["name"]: b for b in build_settings_report()["fields"][-1]["value"]}
        assert backends["openobserve"]["headers"] == {"x-honeycomb-team": MASK, "x-team": "blue"}
        revealed = {b["name"]: b for b in build_settings_report(reveal=True)["fields"][-1]["value"]}
        assert revealed["openobserve"]["headers"]["x-honeycomb-team"] == "hcaik"


class TestProfileAwareReport:
    """#286: a profile's own file is 'durable', and flat log spellings are marked."""

    def test_path_source_is_judged_against_the_home_in_force(self, tmp_path, monkeypatch):
        pytest.importorskip("yaml")
        profile = tmp_path / "profiles" / "minimal"
        profile.mkdir(parents=True)
        (profile / "hermes_otel.yaml").write_text("project_name: p\n", encoding="utf-8")
        monkeypatch.setenv("HERMES_HOME", str(profile))
        monkeypatch.delenv(pc.CONFIG_PATH_ENV, raising=False)
        # Unpinned (production): both locations follow the home in force at
        # call time, so a multiplexed gateway's second profile reads its own (#405).
        monkeypatch.setattr(pc, "DURABLE_CONFIG_PATH", None)
        monkeypatch.setattr(pc, "DEFAULT_CONFIG_PATH", None)
        from hermes_otel.settings_report import config_path_source

        assert pc.resolve_config_path_with_reason() == (profile / "hermes_otel.yaml", "durable")
        assert config_path_source(profile / "hermes_otel.yaml") == "durable"
        assert config_path_source(profile / "plugins" / "hermes_otel" / "config.yaml") == "legacy"
        assert config_path_source(tmp_path / "somewhere.yaml") == "explicit"
        other = tmp_path / "profiles" / "other"
        other.mkdir()
        monkeypatch.setenv("HERMES_HOME", str(other))
        assert pc.durable_config_path() == other / "hermes_otel.yaml"
        assert pc.resolve_config_path_with_reason() == (None, "none")

    def test_flat_log_spellings_are_listed_as_deprecated(self, home):
        (home / "hermes_otel.yaml").write_text(
            "capture_logs: true\nlog_level: INFO\nproject_name: p\n", encoding="utf-8"
        )
        rep = build_settings_report()
        assert [d["key"] for d in rep["config"]["deprecated_keys"]] == ["capture_logs", "log_level"]
        assert "logs: block" in rep["config"]["deprecated_keys"][0]["note"]
        # the block spelling is the preferred form: nothing to mark
        (home / "hermes_otel.yaml").write_text(
            "logs:\n  capture: true\n  level: INFO\nproject_name: p\n", encoding="utf-8"
        )
        rep = build_settings_report()
        assert rep["config"]["deprecated_keys"] == []
        assert rep["process"]["note"].startswith("Resolved by the dashboard process")


class TestMetricsSettingsMirrorTheLoader:
    """``load_config`` drops an unknown ``metrics_histogram`` / ``metrics_temporality``
    (the field's ``choices`` rule); the report used to show the bad value as
    applied (#413)."""

    def test_unknown_histogram_from_the_file_is_flagged_and_the_default_applies(self, home):
        (home / "hermes_otel.yaml").write_text(
            YAML + "metrics_histogram: sideways\n", encoding="utf-8"
        )
        by_key = {f["key"]: f for f in build_settings_report()["fields"]}
        entry = by_key["metrics_histogram"]
        assert entry["file_invalid"] is True and entry["source"] == "default"
        assert entry["value"] == "explicit"

    def test_env_temporality_is_normalised_or_flagged(self, home, monkeypatch):
        monkeypatch.setenv("HERMES_OTEL_METRICS_TEMPORALITY", "DELTA")
        by_key = {f["key"]: f for f in build_settings_report()["fields"]}
        assert by_key["metrics_temporality"]["value"] == "delta"
        assert by_key["metrics_temporality"]["source"] == "env"
        monkeypatch.setenv("HERMES_OTEL_METRICS_TEMPORALITY", "sometimes")
        by_key = {f["key"]: f for f in build_settings_report()["fields"]}
        entry = by_key["metrics_temporality"]
        assert entry["env_invalid"] is True and entry["source"] == "default"

    def test_sdk_env_preference_is_reported_as_the_default(self, home, monkeypatch):
        (home / "hermes_otel.yaml").write_text(
            "backends:\n  - type: lgtm\n    endpoint: http://l:4318/v1/traces\n", encoding="utf-8"
        )
        monkeypatch.setenv("OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE", "delta")
        (card,) = build_settings_report()["fields"][-1]["value"]
        assert card["metrics_temporality"] == {
            "value": "delta",
            "source": "OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE",
        }


class TestLoaderProvenance:
    """The report formats the loader's decisions instead of re-running it (#405)."""

    def test_report_imports_no_private_loader_names(self):
        import inspect

        import hermes_otel.settings_report as sr

        src = inspect.getsource(sr)
        assert "pc._" not in src and "_backends._" not in src

    def test_sources_record_file_env_invalid_and_derived(self, home, monkeypatch):
        (home / "hermes_otel.yaml").write_text(
            "project_name: demo\npreview_max_chars: lots\ncapture_previews: false\n",
            encoding="utf-8",
        )
        monkeypatch.setenv("HERMES_OTEL_SAMPLE_RATE", "0.5")
        monkeypatch.setenv("HERMES_OTEL_ROOT_SPAN_TTL_MS", "soon")
        cfg, src = pc.load_config_with_sources(warn=False)
        assert cfg == pc.load_config()
        assert src["project_name"].source == "file"
        assert src["sample_rate"].source == "env" and src["sample_rate"].env_raw == "0.5"
        assert src["root_span_ttl_ms"].env_invalid and src["root_span_ttl_ms"].source == "default"
        assert src["preview_max_chars"].file_invalid and src["preview_max_chars"].file_raw == "lots"
        assert src["content_capture"].derived_from == ("capture_previews",)
        assert src["content_capture"].source == "file" and cfg.content_capture == "off"

    def test_label_limit_shows_the_value_the_loader_applies(self, home):
        (home / "hermes_otel.yaml").write_text("metrics_label_limit: -5\n", encoding="utf-8")
        reports, cfg = field_reports({"metrics_label_limit": -5})
        row = next(r for r in reports if r["key"] == "metrics_label_limit")
        assert row["value"] == 0 == cfg.metrics_label_limit == pc.load_config().metrics_label_limit

    def test_credential_falls_back_like_the_resolver(self, home, monkeypatch):
        """A named ``<field>_env`` that is empty falls through to the vendor
        variable, in the exporter and now on the Settings card as well."""
        (home / "hermes_otel.yaml").write_text(
            "backends:\n  - type: langfuse\n    endpoint: http://localhost:3000\n"
            "    public_key: pk\n    secret_key_env: MISSING_SECRET\n",
            encoding="utf-8",
        )
        monkeypatch.delenv("MISSING_SECRET", raising=False)
        monkeypatch.setenv("LANGFUSE_SECRET_KEY", "sk-vendor")
        rep = build_settings_report()
        card = next(r for r in rep["fields"] if r["key"] == "backends")["value"][0]
        cred = next(c for c in card["credentials"] if c["field"] == "secret_key")
        assert cred["set"] is True and cred["source"] == "env LANGFUSE_SECRET_KEY"

    def test_victoria_signals_match_the_exporter(self, home):
        (home / "hermes_otel.yaml").write_text(
            "backends:\n  - type: victoria\n    endpoint: http://localhost:10428\n",
            encoding="utf-8",
        )
        rep = build_settings_report()
        card = next(r for r in rep["fields"] if r["key"] == "backends")["value"][0]
        # no metrics_endpoint / logs_endpoint: the resolver exports traces only
        assert card["signals"]["traces"]["exported"] is True
        assert card["signals"]["metrics"]["exported"] is False
        assert card["signals"]["logs"]["exported"] is False


class TestHeadersHelperCredential:
    """A ``headers_helper`` that stands in for the type's credential is shown
    as the entry's credential on the card (#600), not as no credential at all."""

    HELPER = "/usr/local/bin/mint-headers"

    @pytest.fixture(autouse=True)
    def _no_vendor_env(self, monkeypatch):
        from _helpers import clear_backend_env

        clear_backend_env(monkeypatch)

    def _card(self, **kw):
        return settings_report._backend_summary(
            BackendConfig(endpoint="http://localhost:5080", **kw), {}, reveal=False
        )

    def test_helper_only_entry_shows_the_helper_as_its_credential(self):
        card = self._card(type="openobserve", headers_helper=self.HELPER)
        assert card["credentials"] == [
            {
                "field": "credential",
                "set": True,
                "source": "minted by headers_helper (in place of user / password)",
            }
        ]
        assert card["fields"]["headers_helper"] == self.HELPER

    def test_a_project_is_not_the_credential(self):
        card = self._card(type="latitude", headers_helper=self.HELPER, project="p1")
        rows = {c["field"]: c for c in card["credentials"]}
        assert rows["project"]["value"] == "p1"
        assert rows["credential"]["source"] == "minted by headers_helper (in place of api_key)"

    def test_static_credential_set_adds_no_helper_row(self):
        card = self._card(type="openobserve", headers_helper=self.HELPER, user="u", password="p")
        assert [c["field"] for c in card["credentials"]] == ["user", "password"]

    def test_no_helper_no_row(self):
        assert self._card(type="openobserve")["credentials"] == []

    def test_type_without_credentials_gets_no_row(self):
        card = self._card(type="jaeger", headers_helper=self.HELPER)
        assert card["credentials"] == []

    @pytest.mark.parametrize(
        "backend", ["openlit", "mlflow", "opik", "elastic", "signoz", "aspire", "victoria"]
    )
    def test_an_optional_credential_is_not_claimed_for_the_helper(self, backend):
        """These types export with no credential, so a helper on the entry may
        print a tenant or routing header: the card does not say it authenticates."""
        card = self._card(type=backend, headers_helper=self.HELPER)
        assert card["credentials"] == []
        assert card["fields"]["headers_helper"] == self.HELPER

    def test_building_the_card_does_not_run_the_helper(self, monkeypatch):
        import subprocess

        def ran(*args, **kwargs):
            raise AssertionError("the Settings card ran the headers_helper")

        monkeypatch.setattr(subprocess, "run", ran)
        assert self._card(type="openobserve", headers_helper=self.HELPER)["credentials"]

    def test_the_row_stays_out_of_the_effective_yaml(self):
        card = self._card(type="openobserve", headers_helper=self.HELPER)
        as_yaml = settings_report._backend_as_yaml(card)
        assert "credential" not in as_yaml
        assert as_yaml["headers_helper"] == self.HELPER


class TestDestinationsAndAbout:
    """2.0: the local store beside the backends, and the About report."""

    @pytest.fixture
    def home(self, tmp_path, monkeypatch):
        monkeypatch.setenv("HERMES_HOME", str(tmp_path))
        monkeypatch.setenv("HERMES_OTEL_CONFIG", str(tmp_path / "hermes_otel.yaml"))
        for var in ("HERMES_OTEL_MODE", "HERMES_OTEL_RELAY_CONFIG", "HERMES_OTEL_LOCAL_STORE_PATH"):
            monkeypatch.delenv(var, raising=False)
        return tmp_path

    def test_local_store_first_then_each_backend_with_modes(self, home):
        from hermes_otel.local_store import LocalStore

        db = home / "store.db"
        store = LocalStore(db_path=str(db))
        store.add_metric("m", 1, {}, 1)
        store.flush()
        store.close()
        (home / "hermes_otel.yaml").write_text(
            f"local_store:\n  path: {db}\n"
            "backends:\n"
            "  - {type: phoenix, name: phx, endpoint: 'http://localhost:6006/v1/traces', mode: read_only}\n"
            "  - {type: jaeger, name: out, endpoint: 'http://localhost:4318/v1/traces', mode: write_only}\n",
            encoding="utf-8",
        )
        report = build_settings_report()
        dests = report["destinations"]
        assert [d["name"] for d in dests] == ["Local store", "phx", "out"]
        local = dests[0]
        assert local["mode"] == "read_write" and local["path"] == str(db)
        assert local["rows"] == {"traces": 0, "metrics": 1, "logs": 0} and local["size_bytes"] > 0
        assert dests[1]["mode"] == "read_only"
        assert dests[1]["signals"]["traces"] == {"written": False, "readable": True}
        assert dests[2]["mode"] == "write_only"
        assert dests[2]["signals"]["traces"] == {"written": True, "readable": False}
        assert report["mode"] == "read_write"

    def test_renamed_keys_are_listed_with_their_replacement(self, home):
        (home / "hermes_otel.yaml").write_text("dashboard_live: false\n", encoding="utf-8")
        deprecated = build_settings_report()["config"]["deprecated_keys"]
        assert {
            "key": "dashboard_live",
            "note": "renamed in 2.0; still takes effect unless local_store.enabled is set. "
            "Use local_store.enabled",
        } in deprecated

    def test_effective_yaml_renders_the_local_store_block(self, home):
        (home / "hermes_otel.yaml").write_text("local_store:\n  max_rows: 42\n", encoding="utf-8")
        text = build_settings_report()["effective_yaml"]
        assert "local_store:" in text and "max_rows: 42" in text
        assert "local_store_max_rows" not in text

    def test_about_reports_versions_destinations_and_links(self, home):
        from hermes_otel.settings_report import about_report

        r = about_report()
        assert r["versions"]["plugin"]
        assert r["versions"]["opentelemetry_sdk"]
        assert r["versions"]["semconv_schema_url"].startswith("https://opentelemetry.io/schemas/")
        assert r["destinations"][0]["kind"] == "local_store"
        assert (
            r["config"]["path"] == str(home / "hermes_otel.yaml") and r["config"]["exists"] is False
        )
        labels = [link["label"] for link in r["links"]]
        assert labels == [
            "Documentation",
            "GitHub repository",
            "NeMo Relay and parity",
            "Migrating to 2.0",
            "Changelog",
        ]

    def test_about_route(self, home):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        from hermes_otel.dashboard.plugin_api import router

        app = FastAPI()
        app.include_router(router)
        body = TestClient(app).get("/about").json()
        assert body["mode"] == "read_write" and body["destinations"]

    def test_about_reads_only_what_the_adapter_serves(self, home):
        """A traces-only adapter (Phoenix) is not readable for metrics and logs,
        whatever its mode says; a type with no adapter reads nothing."""
        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        from hermes_otel.dashboard.backends import clear_caches
        from hermes_otel.dashboard.plugin_api import router

        (home / "hermes_otel.yaml").write_text(
            "backends:\n"
            "  - name: px\n    type: phoenix\n    endpoint: http://localhost:6006/v1/traces\n"
            "    mode: read_only\n"
            "  - name: hc\n    type: honeycomb\n    api_key: k\n    mode: read_only\n",
            encoding="utf-8",
        )
        clear_caches()
        app = FastAPI()
        app.include_router(router)
        for route in ("/about", "/settings"):
            body = TestClient(app).get(route).json()
            dests = {d["name"]: d for d in body["destinations"] if d["kind"] == "backend"}
            px = {s: v["readable"] for s, v in dests["px"]["signals"].items()}
            assert px == {"traces": True, "metrics": False, "logs": False}, route
            assert not any(v["readable"] for v in dests["hc"]["signals"].values()), route


class TestAboutFallbacks:
    def test_versions_and_links_degrade_to_none(self, monkeypatch):
        import sys
        import types

        from hermes_otel import settings_report as sr

        monkeypatch.setattr(sr, "_dist_version", lambda name: None)
        assert sr._dist_version("x") is None
        fake = types.ModuleType("hermes_cli")
        fake.__version__ = "1.2.3"
        monkeypatch.setitem(sys.modules, "hermes_cli", fake)
        assert sr._hermes_version() == "1.2.3"
        fake.__version__ = ""
        assert sr._hermes_version() is None

    def test_missing_package_versions_are_none(self):
        from hermes_otel import settings_report as sr

        assert sr._dist_version("no-such-distribution-hermes-otel-test") is None

    def test_per_signal_mode_round_trips_into_effective_yaml(self, tmp_path, monkeypatch):
        monkeypatch.setenv("HERMES_HOME", str(tmp_path))
        monkeypatch.setenv("HERMES_OTEL_CONFIG", str(tmp_path / "hermes_otel.yaml"))
        (tmp_path / "hermes_otel.yaml").write_text(
            "backends:\n  - {type: openobserve, name: oo, endpoint: 'http://localhost:5080/api/default/v1/traces',"
            " user: u, password: p, mode: read_only, logs: 'off', metrics: false}\n",
            encoding="utf-8",
        )
        text = build_settings_report()["effective_yaml"]
        assert "mode: read_only" in text and "logs: 'off'" in text and "metrics: false" in text
        assert "logs_mode" not in text

    def test_small_helpers_cover_their_edges(self, monkeypatch):
        from hermes_otel import settings_report as sr

        assert sr._mask(None) is None and sr._mask("") == ""
        assert sr._origin(None) is None and sr._origin("no-scheme") is None
        assert sr._origin(" http://h:1/x ") == "http://h:1"
        assert sr._deprecated_keys("not a mapping") == []
        assert [d["key"] for d in sr._deprecated_keys({"capture_logs": True, 1: 2})] == [
            "capture_logs"
        ]
        assert sr.config_path_source(None) == "none"

    def test_renamed_env_var_is_listed_with_its_replacement(self, monkeypatch):
        old, new = next(iter(pc.RENAMED_ENV.items()))
        monkeypatch.setenv(old, "1")
        row = next(r for r in env_inventory() if r["name"] == old)
        assert new in row["description"] and row["set"] is True

    def test_destinations_without_reports_reads_the_config(self):
        cfg = HermesOtelConfig(
            backends=[BackendConfig(type="jaeger", endpoint="http://localhost:4318/v1/traces")]
        )
        out = settings_report.destinations(cfg)
        assert [d["type"] for d in out] == ["local_store", "jaeger"]

    def test_unset_override_is_left_out_of_the_yaml(self):
        from hermes_otel import settings_report as sr

        b = {"type": "jaeger", "signals": {"traces": {"override": None}, "logs": "off"}}
        assert sr._backend_as_yaml(b) == {"type": "jaeger", "logs": False}
