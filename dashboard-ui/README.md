# dashboard-ui: one package, two UIs

This package builds both front ends of the hermes-otel plugin:

| UI | Host | Entry | Output (committed) |
|---|---|---|---|
| Dashboard tab | the Hermes web dashboard (`hermes dashboard`) | `src/index.tsx` | `../hermes_otel/dashboard/dist/index.js` |
| Desktop page | the Hermes Desktop app | `src/desktop/plugin.tsx` | `../hermes_otel/desktop/plugin.js` |

Both call the same plugin API (`/api/plugins/hermes_otel/`, served by `hermes_otel/dashboard/plugin_api.py`) and show the same features. They differ in look and in what the host offers, so the markup is separate and everything else is shared.

## Layout

```text
src/
  core/        host-neutral TypeScript: no React, no host SDK
  *.tsx        the dashboard tab (core + ./sdk)
  desktop/     the Desktop plugin (core + @hermes/plugin-sdk + react)
test/
  *.test.ts(x)       core logic and the dashboard tab
  desktop/           the Desktop plugin, rendered against test/desktop-sdk-shim.tsx
```

**`src/core/`** holds everything that is not markup: the API client and its routes (`api.ts`), the row and span model (`lib.ts`, `trace-detail.ts`, `span-model.ts`), filters and paging (`params.ts`), value classification (`values.ts`), and the logic of each feature (`logs-lib.ts`, `metrics-lib.ts`, `charts.ts`, `settings-lib.ts`, `sources.ts`). A rule about the data belongs here, so both UIs get it and it is tested once.

**`src/*.tsx`** is the dashboard tab. It takes React and its components from the web dashboard's SDK through `./sdk`.

**`src/desktop/`** is the Desktop plugin:

| Path | Role |
|---|---|
| `plugin.tsx` | The entry: registers the page, the navigation entry, the chat-side pane, the status-bar item, the commands and the settings page |
| `host.ts` | The only file that talks to the Desktop host: the API transport, stored preferences, navigation, clipboard, notifications |
| `state.ts` | What the page shows (view, source, filters, the open trace) and the actions that move between views |
| `data.ts` | Queries more than one view uses |
| `ui.tsx`, `rows.tsx`, `charts.tsx` | Shared building blocks |
| `page.tsx`, `views/` | The page frame and its six views |
| `inspector/`, `traces/`, `logs/`, `metrics/`, `setup/` | The parts of each view |
| `surfaces/` | What lives outside the page: the pane, the status-bar item, the settings page |
| `styles/` | The stylesheet, one file per area, inlined into the bundle |

## The rules

ESLint enforces the first three (`eslint.config.js`); tests enforce the rest.

1. `src/core/` imports nothing from React, a host SDK or either UI.
2. The dashboard tab imports from `core/` and `./sdk`, never from `desktop/`.
3. `src/desktop/` imports from `core/`, `@hermes/plugin-sdk` and `react`, never from the dashboard tab's files.
4. Desktop styles use the app's theme tokens, never a literal colour, and every class is prefixed `ho-` (`test/desktop/styles.test.ts`). Desktop does not scan a plugin with Tailwind, so utility classes would not exist.
5. The Desktop bundle is one ES module whose only imports are `@hermes/plugin-sdk`, `react` and `react/jsx-runtime` (`tests/unit/test_desktop_bundle.py`).

## Adding a feature to both UIs

1. Add the route to `hermes_otel/dashboard/plugin_api.py` and its call to `core/api.ts`.
2. Put the logic (what to ask for, how to group, label and format it) in `core/`, with a test.
3. Render it in the dashboard tab and in `desktop/`, each with its own components.

If you find yourself writing the same condition in both UIs, it belongs in `core/`.

## Commands

```bash
npm install
npm run build     # both bundles; CI fails when a committed bundle is stale
npm run watch
npm run check     # tsc, eslint, prettier
npm test          # vitest
```

`make ci-dashboard` from the repository root runs all of it.

## Trying the Desktop page

Point a Hermes home's plugin directory at this checkout (`ln -s <repo>/hermes_otel $HERMES_HOME/plugins/hermes_otel`), enable `hermes_otel` in that home, start Hermes Desktop on it, and switch the plugin on under Settings → Plugins. After `npm run build`, run **Reload desktop plugins** from the command palette. Use a scratch `HERMES_HOME`, not your own.
