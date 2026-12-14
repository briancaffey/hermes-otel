---
sidebar_position: 2
title: "PR workflow"
description: "The recipe for turning an issue into a green, documented pull request; also a Claude Code skill."
---

# PR workflow

The same recipe is in a Claude Code skill, [`.claude/skills/hermes-otel-pr/SKILL.md`](https://github.com/briancaffey/hermes-otel/blob/main/.claude/skills/hermes-otel-pr/SKILL.md). Claude Code loads it when you ask it to work on an issue or a pull request in this repository.

## The recipe

1. **Branch** from an up-to-date `main` (`feat/…`, `fix/…`, `docs/…`).
2. **Implement** with the plugin's conventions:
   - A new hook goes in `provides_hooks` in `plugin.yaml` and in `hooks.HOOKS`, the `(hook name, callback)` table that `register()` loops over.
   - Handlers in `hooks/` accept `**kwargs` and **fail open**: check `tracer.is_enabled` and never raise into the agent loop.
   - Emit both attribute conventions: OpenInference and `gen_ai.*`.
   - Keep pure logic in plain functions so it is testable without a tracer.
   - A real failure is `ERROR`. A benign or unknown outcome stays `OK`.
3. **Test** with the in-memory fixtures (`inmemory_otel_setup`, `two_exporter_pipeline`, `inmemory_otel_with_metrics`). Do not depend on wall-clock time ([Testing](/development/testing)).
4. **Run the CI checks locally:**
   ```bash
   make ci        # every job of .github/workflows/test.yml, in order
   make ci-fast   # lint, scan, vocabulary check and tests; skips the npm builds
   ```
   Use `make ci-fast` only when you did not touch `dashboard-ui/` or `website/`. [Testing](/development/testing#ci-behavior) says what `make ci` does not run.
5. **Update the docs in the same pull request.** They are part of the acceptance criteria: the pages under `website/docs/` and `README.md`.
6. **For telemetry changes, check a real backend.** Capture the trace before and after the change.
7. **Open the pull request.** Start the body with `Closes #<issue>`. Use a conventional-commit title so [release-please](/development/releasing) picks the version. Check that CI is green (`gh pr checks <n>`).

The [skill file](https://github.com/briancaffey/hermes-otel/blob/main/.claude/skills/hermes-otel-pr/SKILL.md) has the detailed version.
