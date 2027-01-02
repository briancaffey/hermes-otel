# Developer conveniences. `make ci` runs the same checks as
# .github/workflows/test.yml, in the same order, so a green run here is a
# green run there; CONTRIBUTING.md documents the gate.

# Headless Chrome/Chromium renders docs/catalog-banner.html to the PNG the
# plugin-catalog card shows (2:1, 1200x600). Override CHROME if autodetection
# misses your binary, SCALE for a 2x render (2400x1200, also 2:1).
CHROME ?= $(shell command -v google-chrome 2>/dev/null || command -v chromium 2>/dev/null || command -v chromium-browser 2>/dev/null || command -v chrome 2>/dev/null || ls "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" 2>/dev/null)
SCALE  ?= 1

.PHONY: banner
banner:
	@test -n "$(CHROME)" || { echo "no Chrome/Chromium found; set CHROME=/path/to/chrome"; exit 1; }
	"$(CHROME)" --headless=new --disable-gpu --hide-scrollbars \
	  --force-device-scale-factor=$(SCALE) --window-size=1200,600 \
	  --virtual-time-budget=5000 \
	  --screenshot="$(abspath docs/catalog-banner.png)" "file://$(abspath docs/catalog-banner.html)" >/dev/null 2>&1
	@python3 -c 'import struct,sys; d=open("docs/catalog-banner.png","rb").read(24); w,h=struct.unpack(">II", d[16:24]); print("docs/catalog-banner.png:", w, "x", h, "px,", len(open("docs/catalog-banner.png","rb").read())//1024, "KB"); sys.exit(0 if w==2*h else 1)'

# ── Live before/after check for refactor PRs (#410) ───────────────────
# Runs the scenario harness's cli turns through a real Hermes twice, once with BASE's
# package installed in the profile's plugin dir and once with the working
# tree's, scores every telemetry source with scenarios/check.py, and diffs the
# shape of what landed in the local store. Needs the profile (default
# `minimal`) with the plugin installed, a model it can call and the backend
# in its hermes_otel.yaml answering. ~5 min for four prompts × two sides.
BASE ?= main
PROFILE ?= minimal
.PHONY: refactor-check
refactor-check:
	uv run --extra dev python scripts/refactor_check/refactor_check.py --base $(BASE) --profile $(PROFILE)

# ── Scenario harness (#278) ────────────────────────────────────────────
# Real Hermes runs with telemetry expectations (scripts/scenarios/README.md).
# Both targets refresh the harness profile from this checkout (model from
# MODEL_FROM's config.yaml, backends from BACKENDS_FROM's hermes_otel.yaml;
# BACKENDS_FROM= for the local store only) and check every source; a source
# that is down is skipped. `make scenarios`: the quick suite (cli + resume
# turns), a few minutes. `make scenarios-full`: every mode (gateway,
# approvals, cron, kanban across two profiles; SECOND_MODEL_ARGS gives the
# second profile its own model). ONLY=id,id runs just those scenarios;
# SCENARIO_ARGS passes more flags to run.py.
SCENARIO_PROFILE ?= scenarios
SCENARIO_PROFILE_B ?= scenarios-b
MODEL_FROM ?= default
BACKENDS_FROM ?= default
SECOND_MODEL_ARGS ?=
ONLY ?=
SCENARIO_ARGS ?=
SCENARIO_TOKEN := S$(shell date +%y%m%d-%H%M%S)
SCENARIO_RUNS = $(or $(HERMES_HOME),$(HOME)/.hermes)/profiles/$(SCENARIO_PROFILE)/scenario_runs/$(SCENARIO_TOKEN)
.PHONY: scenarios scenarios-full
scenarios:
	uv run --extra dev python scripts/scenarios/setup_profile.py --profile $(SCENARIO_PROFILE) --model-from $(MODEL_FROM) $(if $(BACKENDS_FROM),--backends-from $(BACKENDS_FROM))
	-uv run --extra dev python scripts/scenarios/run.py --profile $(SCENARIO_PROFILE) --suite quick --token $(SCENARIO_TOKEN) $(if $(ONLY),--only $(ONLY)) $(SCENARIO_ARGS)
	uv run --extra dev python scripts/scenarios/check.py --manifest $(SCENARIO_RUNS)/runs.json

scenarios-full:
	uv run --extra dev python scripts/scenarios/setup_profile.py --profile $(SCENARIO_PROFILE) --model-from $(MODEL_FROM) $(if $(BACKENDS_FROM),--backends-from $(BACKENDS_FROM)) --second-profile $(SCENARIO_PROFILE_B) $(SECOND_MODEL_ARGS)
	-uv run --extra dev python scripts/scenarios/run.py --profile $(SCENARIO_PROFILE) --suite full --token $(SCENARIO_TOKEN) $(if $(ONLY),--only $(ONLY)) $(SCENARIO_ARGS)
	uv run --extra dev python scripts/scenarios/check.py --manifest $(SCENARIO_RUNS)/runs.json

# ── Parity harness against NeMo Relay (#727) ───────────────────────────
# parity/README.md. `make parity-run` builds (or refreshes) the scratch home in
# $PARITY_DIR (default .parity/) with hermes-otel and NeMo Relay both on, runs
# the scenarios through one Hermes with an NVIDIA-hosted model (the key is read
# from PARITY_ENV, the NVIDIA_API_KEY line only), and exports both sides from
# the local Phoenix (:6006) and OpenObserve (:5080) compose stacks. QUICK=1 runs
# the eight-scenario subset (a few minutes); the default is all 30 (~15 min).
# VARIANT=session (trace_scope: session) or VARIANT=chunks (stream-chunk log
# events) runs the four `variant_scenarios` in their own directory,
# .parity-<variant>/, so the [session] / [opt-in] checks are scored; pass the
# same VARIANT to parity-report (the report's name ends in -<variant>).
# VARIANT=redaction turns on Relay's pii_redaction and runs `redaction_scenarios`.
# FRESH=1 starts a new measurement token. `make parity-report` scores the live
# export, or FIXTURE=parity/fixtures/2026-12-13 for the committed recording, and
# writes parity/reports/<date>-<sha>.json and .md. STRICT=1 fails on a failed check.
PARITY_ENV ?= $(HOME)/.hermes/profiles/minimal/.env
QUICK ?=
FRESH ?=
FIXTURE ?=
STRICT ?=
VARIANT ?=
PARITY_RUN_DIR = $(or $(PARITY_DIR),$(if $(VARIANT),.parity-$(VARIANT),.parity))
.PHONY: parity parity-run parity-report parity-docs
parity-run:
	python3 parity/setup_home.py --dir "$(PARITY_RUN_DIR)" --env-file "$(PARITY_ENV)" $(if $(VARIANT),--variant $(VARIANT))
	python3 parity/run.py --dir "$(PARITY_RUN_DIR)" $(if $(VARIANT),--subset $(if $(filter redaction,$(VARIANT)),redaction_scenarios,variant_scenarios),$(if $(QUICK),--quick)) $(if $(FRESH),--fresh)
	python3 parity/export.py --dir "$(PARITY_RUN_DIR)"

parity-report:
	uv run --extra dev python -m parity.report $(if $(FIXTURE),--fixture $(FIXTURE),--exp "$(PARITY_RUN_DIR)") $(if $(STRICT),--strict)

# Regenerate the tables of website/docs/guides/nemo-relay.md from the newest
# report in parity/reports (parity/docs_tables.py; --check is in the tests).
parity-docs:
	uv run --extra dev python -m parity.docs_tables

parity: parity-run parity-report

# Translated docs pages whose English source was committed after them, and
# generated tables that differ between a page and its translation
# (scripts/i18n_status.py; STRICT=1 exits non-zero when anything is behind).
.PHONY: i18n-status
i18n-status:
	python3 scripts/i18n_status.py $(if $(STRICT),--strict)

# ── Credential-free end-to-end tier (#482) ─────────────────────────────
# tests/e2e_ci: the real `hermes` binary (on PATH, or HERMES_BIN) runs a
# one-shot turn, a tool-call turn and a resumed turn through this checkout's
# plugin against a scripted OpenAI-compatible provider and an in-process
# OTLP receiver, both on 127.0.0.1. No model, no key, no backend. The Hermes
# home it builds is kept under HERMES_E2E_HOME, so Hermes's runtime venv
# staging (about a minute) happens once; delete the directory to start cold.
# CI runs this with a pinned Hermes on every PR (test.yml, e2e-hermes) and
# weekly against hermes-agent main (e2e-hermes-main.yml).
HERMES_E2E_HOME ?= $(HOME)/.cache/hermes-otel/e2e-home
.PHONY: ci-e2e
ci-e2e:
	HERMES_E2E_HOME=$(HERMES_E2E_HOME) uv run --extra dev pytest tests/e2e_ci -m e2e_ci --tb=short -q --durations=5

# ── The CI gate, locally ───────────────────────────────────────────────
# Mirrors .github/workflows/test.yml job for job: lint (lockfile, ruff,
# black), plugin scan, tests with the 85% coverage gate and the per-module
# floors (coverage-floors.json), dashboard bundle up to date +
# tsc/eslint/prettier + vitest, docs site build, wheel build. `make ci-fast`
# skips the two npm builds when you did not touch dashboard-ui/ or website/.
#
# Not run by `make ci` (slow or environment-bound): the Python 3.10 / 3.11
# matrix (this runs the current venv's interpreter only), the suite on
# Windows (test.yml, test-windows), `make ci-floor`
# (the suite against the OpenTelemetry 1.35 floor, a fresh venv), `make
# ci-newest` (the same against the newest OpenTelemetry release), `make
# ci-e2e` (the real `hermes` binary through the plugin, below), and the
# catalog-admission workflow (installs hermes-agent main; push to main,
# weekly, or dispatch).
.PHONY: ci ci-fast ci-lint ci-scan ci-semconv ci-test ci-floor ci-newest ci-dashboard ci-docs ci-wheel
ci: ci-lint ci-scan ci-semconv ci-test ci-dashboard ci-docs ci-wheel
	@echo "✓ ci: every check that GitHub Actions runs passed locally"

ci-fast: ci-lint ci-scan ci-semconv ci-test
	@echo "✓ ci-fast: lint, scan and tests passed (dashboard/docs/wheel skipped)"

ci-lint:
	uv lock --check
	uv run --extra dev ruff check .
	uv run --extra dev black --check .

ci-scan:
	uv run --extra dev python scripts/scan_plugin_artifact.py

# The telemetry vocabulary (hermes_otel/semconv.py) generates
# dashboard-ui/src/core/semconv.generated.ts and the tables of the span attribute
# reference page; a stale file or a drifted table fails here (#404, #523).
ci-semconv:
	uv run python scripts/gen_semconv.py --check

ci-test:
	uv run --extra dev pytest --cov=hermes_otel --cov-branch --cov-report=term --cov-report=json --cov-fail-under=85 -q
	uv run python scripts/coverage_floor.py

# The declared OpenTelemetry floor, in a fresh venv (what the test-otel-floor
# job runs). Slow (~2 min); run it when touching the OTel SDK surface.
OTEL_FLOOR ?= 1.35.0
ci-floor:
	uv venv --quiet --python 3.11 .venv-floor
	uv pip install --quiet --python .venv-floor/bin/python -e ".[dev]" \
	  "opentelemetry-api==$(OTEL_FLOOR)" "opentelemetry-sdk==$(OTEL_FLOOR)" \
	  "opentelemetry-exporter-otlp-proto-http==$(OTEL_FLOOR)" \
	  "opentelemetry-exporter-otlp-proto-grpc==$(OTEL_FLOOR)"
	.venv-floor/bin/python -c 'import sys, opentelemetry.sdk.version as v; assert v.__version__ == sys.argv[1], v.__version__; print("opentelemetry-sdk", v.__version__)' "$(OTEL_FLOOR)"
	.venv-floor/bin/python -m pytest --tb=short -q

# The newest OpenTelemetry release the <2 pins allow, in a fresh venv without
# the lock (what the test-otel-newest job runs). Run it when touching the
# exporters, the logs handler or headers_helper.
ci-newest:
	uv venv --quiet --python 3.13 .venv-newest
	uv pip install --quiet --python .venv-newest/bin/python --upgrade -e ".[dev]"
	.venv-newest/bin/python scripts/otel_versions.py --not-older-than-lock
	.venv-newest/bin/python -m pytest --tb=short -q

# CI compares the committed bundle with a fresh build. Locally the bundle
# may be rebuilt but not yet committed, so compare the working tree's bundle
# with what a fresh build produces: a change means it was stale.
# The committed build output of dashboard-ui/src: the dashboard tab and the
# Hermes Desktop plugin.
UI_BUNDLES = hermes_otel/dashboard/dist/index.js hermes_otel/dashboard/dist/style.css hermes_otel/desktop/plugin.js
ci-dashboard:
	@before=$$(cat $(UI_BUNDLES) | shasum); \
	(cd dashboard-ui && npm ci --silent && npm run build --silent) || exit 1; \
	after=$$(cat $(UI_BUNDLES) | shasum); \
	if [ "$$before" != "$$after" ]; then echo "a UI bundle was stale and has been rebuilt: commit hermes_otel/dashboard/dist and hermes_otel/desktop and rerun"; exit 1; fi; \
	echo "✓ dashboard and Desktop bundles are up to date"
	cd dashboard-ui && npm run check --silent && npm test --silent

ci-docs:
	cd website && npm ci --silent && npm run build --silent

ci-wheel:
	rm -rf dist && uv build --quiet
	@listing=$$(unzip -l dist/*.whl); \
	for f in hermes_otel/plugin.yaml hermes_otel/dashboard/dist/index.js hermes_otel/desktop/plugin.js hermes_otel/skills/observability/SKILL.md hermes_otel/hooks/__init__.py hermes_otel/hooks/tools.py; do \
	  echo "$$listing" | grep -q "$$f" || { echo "missing from wheel: $$f"; exit 1; }; \
	done; echo "✓ wheel contains the plugin files"
	@unzip -p dist/*.whl '*.dist-info/entry_points.txt' | grep -A1 -x '\[hermes_agent.plugins\]' | grep -qx 'hermes_otel = hermes_otel:register' \
	  || { echo "wheel does not register hermes_otel in hermes_agent.plugins (#643)"; exit 1; }; \
	echo "✓ wheel registers the hermes_agent.plugins entry point"
