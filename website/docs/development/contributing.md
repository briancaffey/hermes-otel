---
sidebar_position: 1
title: "Contributing"
description: "How to clone, set up, run tests, and open a PR against hermes-otel."
---

# Contributing

## Ground rules

- One change per pull request.
- New behaviour, bug fixes and new backends need tests.
- A new config option needs its docs in the same pull request.

## Local setup

The project uses [`uv`](https://github.com/astral-sh/uv). The tests do not need a Hermes install.

```bash
git clone git@github.com:briancaffey/hermes-otel.git
cd hermes-otel

uv run --extra dev pytest                      # unit + integration (no Docker, no network)
uv run --extra dev ruff check .                # lint
uv run --extra dev black --check .             # format check (black . to apply)
uv run --extra dev pytest --cov=hermes_otel --cov-report=term-missing
```

To run the plugin inside Hermes, install it in editable mode:

```bash
~/git/hermes-agent/venv/bin/pip install -e .
```

## Repository layout

```text
hermes_otel/        the install artifact: modules, plugin.yaml, skill, dashboard, Desktop page
tests/              unit / integration / e2e_ci / e2e / smoke, plus golden/ and helpers/
website/            Docusaurus docs site
docker-compose/     example backend stacks
scripts/            development and CI tools
```

`hermes plugins install briancaffey/hermes-otel/hermes_otel` installs only `hermes_otel/`. Two rules follow:

- **Runtime code belongs in `hermes_otel/`.** A module at the repository root imports in the tests but is missing on a user's machine. `tests/unit/test_install_artifact.py` fails if that happens.
- **Hermes security-scans the plugin's files before it installs them.** A `critical` finding blocks the install, and `--force` cannot override it. Run the same scanner before you push:

```bash
python scripts/scan_plugin_artifact.py
```

## Code style

- [black](https://black.readthedocs.io), `line-length = 100` (`pyproject.toml`). CI fails on unformatted code.
- [ruff](https://docs.astral.sh/ruff/) with rules `E`, `F`, `W`, `I`.
- Type hints are welcome. CI runs no type checker.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/). `release-please` builds the version and the changelog from them ([Releasing](/development/releasing)).

```text
feat(backends): add honeycomb as a first-class backend type
fix(hooks): avoid duplicate span on synthesized continuation turn
docs(config): document HERMES_OTEL_SAMPLE_RATE env var
```

A breaking change has `!` after the type and a `BREAKING CHANGE:` footer:

```text
feat(config)!: rename root_span_ttl_ms to session_ttl_ms

BREAKING CHANGE: root_span_ttl_ms is now session_ttl_ms.
```

## Pull-request checklist

- `make ci` passes. It runs what GitHub Actions runs; [Testing](/development/testing#ci-behavior) lists the jobs. `make ci-fast` skips the two npm builds when you did not touch `dashboard-ui/` or `website/`.
- Tests prove the change.
- `README.md` and `website/docs/` describe any change a user can see.
- No secrets in the diff. `config.yaml` is gitignored; document with `config.yaml.example`.

The [PR workflow](/development/pr-workflow) page has the full recipe.

The site also has a Simplified Chinese locale: translations live in `website/i18n/zh-Hans/docusaurus-plugin-content-docs/current/` with the same paths as `website/docs/`, and a page with no translation falls back to English. When you change an English page that has a translation, update the translation in the same PR or say in the PR that it is behind. `make i18n-status` lists translated pages whose English source was committed after them, and generated tables (`[//]: # (generated:…)` blocks) that differ between a page and its translation; copy those blocks over unchanged. `make i18n-status STRICT=1` exits non-zero when anything is behind. Every translated heading keeps the English anchor (`## 标题 {#english-id}`), so links work in both locales.

## Adding a new backend

The full checklist is in [CONTRIBUTING.md](https://github.com/briancaffey/hermes-otel/blob/main/CONTRIBUTING.md#adding-a-new-backend). In short:

1. Add a `BackendSpec` in `hermes_otel/backend_specs.py`. A plain OTLP type needs nothing else. Add `_resolve_<type>(bc, spec)` in `hermes_otel/backends.py` only for special URL or header rules.
2. Run `uv run --extra dev python scripts/gen_config_docs.py --write` to regenerate the type list and the env-var reference.
3. Add `tests/unit/test_backends_<type>.py` (env-var precedence, headers). Re-record the resolution snapshot: `UPDATE_GOLDEN=1 uv run --extra dev pytest tests/unit/test_golden_resolution.py`.
4. Add a `docker-compose/<type>/` folder (compose file + README; see `docker-compose/README.md`) if the backend runs locally.
5. Add `website/docs/backends/<type>.md` (same structure as `phoenix.md`) and list it in `website/sidebars.ts`.
6. Add an entry under `backends:` in `config.yaml.example`.
7. Update the backend table in `website/docs/backends/overview.md` and the list in `README.md`.

## Reporting bugs

Include:

- Python version and OS.
- The hermes-otel version (`version:` in `~/.hermes/plugins/hermes_otel/plugin.yaml`), and the commit SHA for a source install.
- The backends you configured.
- A minimal repro: a unit test, or a snippet that calls the hook.
- The [debug log](/development/debug-logging) for missing or wrong spans.

File issues at [github.com/briancaffey/hermes-otel/issues](https://github.com/briancaffey/hermes-otel/issues).

## License

Contributions are licensed under the Apache License 2.0 (`LICENSE`).
