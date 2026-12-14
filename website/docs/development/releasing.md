---
sidebar_position: 3
title: "Releasing"
description: "The release-please flow: commits on main drive version bumps and changelog entries."
---

# Releasing

hermes-otel releases with [release-please](https://github.com/googleapis/release-please):

1. Conventional commits are merged to `main`.
2. The `release-please` workflow opens or updates a Release PR. It bumps the version and updates `CHANGELOG.md`.
3. Merging the Release PR cuts a GitHub release and pushes a tag.
4. The same workflow renders the plugin-catalog entry. A sha-bump PR upstream then makes the release installable from the catalog ([below](#after-the-release-bump-the-plugin-catalog-pin)).

## Conventional Commits → version bumps

| Commit prefix | Bump |
|---|---|
| `fix:`, `perf:`, `docs:`, `deps:`, `revert:` | Patch (1.8.0 → 1.8.1) |
| `feat:` | Minor (1.8.0 → 1.9.0) |
| `feat!:` or `BREAKING CHANGE:` in the body | Major (1.8.0 → 2.0.0) |
| `refactor:`, `chore:`, `ci:`, `test:`, `build:`, `style:` | None, and no Release PR |

A docs-only merge cuts a patch release. The hidden types are left out of the changelog and the bump. So a `refactor:` that users can observe (a new span attribute, a metric label) ships only with the next visible commit. Use a `fix:` or `feat:` title for such a change, or add a `Release-As: X.Y.Z` footer.

## The Release PR

The Release PR is titled like `chore(main): release hermes-otel 1.32.1`. It updates:

- the `version` in `pyproject.toml` (release type `python`);
- the `version` in `hermes_otel/plugin.yaml` (the number `hermes plugins list` shows);
- the `version` in `hermes_otel/dashboard/manifest.json`, and the package's entry in `uv.lock`;
- `CHANGELOG.md`, with the commit subjects grouped by type;
- `.release-please-manifest.json`.

To change the changelog wording, edit the Release PR before you merge it.

## Configuration

- `release-please-config.json`: release type, tag format, and the `extra-files` list.
- `.release-please-manifest.json`: the current version.

```json
// release-please-config.json
{
  "packages": {
    ".": {
      "release-type": "python",
      "package-name": "hermes-otel",
      "include-v-in-tag": true,
      "extra-files": [
        { "type": "yaml", "path": "hermes_otel/plugin.yaml", "jsonpath": "$.version" },
        { "type": "json", "path": "hermes_otel/dashboard/manifest.json", "jsonpath": "$.version" },
        { "type": "toml", "path": "uv.lock", "jsonpath": "$.package[?(@.name=='hermes-otel')].version" }
      ]
    }
  }
}
```

Tags and GitHub releases are named `hermes-otel-vX.Y.Z`.

## The workflow

`.github/workflows/release-please.yml` runs on every push to `main`:

1. `googleapis/release-please-action` opens or updates the Release PR, or cuts the release when the Release PR was just merged.
2. While a Release PR is open, the workflow merges `main` into its branch and runs `uv lock`. release-please rebases the branch only when the release notes change; this step keeps the PR's checks current after a `ci:`, `test:` or `chore:` commit.
3. After a release, it renders the plugin-catalog entry, uploads it to the release as `hermes_otel.yaml`, and prints it in the job summary.

The workflow uses the `GH_PAT` secret (a personal access token with `contents: write` and `pull-requests: write`), not `GITHUB_TOKEN`. A push made with `GITHUB_TOKEN` does not trigger CI, so the Release PR would go unchecked.

## After the release: bump the plugin-catalog pin

hermes-otel is listed in the [Hermes plugin catalog](https://github.com/NousResearch/hermes-agent/tree/main/plugin-catalog) as `hermes_otel`. The catalog pins an exact commit. Users of `hermes plugins install hermes_otel` see a release only after a **sha-bump PR** updates `sha` and `version` in `plugin-catalog/hermes_otel.yaml` upstream:

1. Download `hermes_otel.yaml` from the GitHub release, or copy it from the job summary. `scripts/render_catalog_entry.py` renders it from the released `plugin.yaml`, so `sha`, `version`, `provides_hooks` and `requires_hermes` match the tag. By hand:

   ```bash
   python scripts/render_catalog_entry.py --sha "$(git rev-parse hermes-otel-vX.Y.Z)" --version X.Y.Z
   ```

2. In a fork of `NousResearch/hermes-agent`, replace `plugin-catalog/hermes_otel.yaml` with that file. Open a PR titled `plugin-catalog: bump hermes_otel to X.Y.Z`. Upstream CI clones this repository at the pinned sha and runs `hermes plugins validate --install-deps`. This repository's `Catalog admission` workflow (`.github/workflows/catalog-admission.yml`) runs the same gates on every push to `main`, weekly and on demand.
3. Keep the PR body short: the release notes link and what a reviewer must know (new hooks, new dependencies, new env vars).

Skip the bump only when nothing in `hermes_otel/` changed.

## PyPI

hermes-otel is not published to PyPI.

## Manual release

Use this only when the action is broken:

```bash
# Bump the version in pyproject.toml, hermes_otel/plugin.yaml, hermes_otel/dashboard/manifest.json
# and .release-please-manifest.json, run `uv lock`, then update CHANGELOG.md
git commit -am "chore(main): release hermes-otel X.Y.Z"
git tag hermes-otel-vX.Y.Z
git push origin main --tags
gh release create hermes-otel-vX.Y.Z --notes-from-tag
python scripts/render_catalog_entry.py --sha "$(git rev-parse HEAD)" --version X.Y.Z -o hermes_otel.yaml
gh release upload hermes-otel-vX.Y.Z hermes_otel.yaml
```

## Version alignment

`pyproject.toml` is the source of truth. `hermes_otel/plugin.yaml` and `.release-please-manifest.json` follow it, and `tests/unit/test_install_artifact.py` fails if they drift. Let release-please change them.
