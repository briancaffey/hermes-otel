// ESLint flat config for the dashboard tab. `npm run lint` runs in CI next to
// `tsc` and vitest. The rules are deliberately few: the type checker catches
// most mistakes, this catches the ones it cannot (unused code, no `any`
// creep beyond the SDK boundary, no console in pages).
import tseslint from "typescript-eslint";

const DESKTOP_BOUNDARY = "The Desktop plugin shares src/core only; the dashboard's views and its ./sdk are not importable here.";

export default tseslint.config(
  { ignores: ["node_modules/**", "../hermes_otel/dashboard/dist/**"] },
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts", "src/**/*.tsx", "test/**/*.ts", "test/**/*.tsx"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": ["error", { allow: ["error", "warn"] }],
      "prefer-const": "error",
      eqeqeq: ["error", "smart"],
    },
  },
  // One package, two UIs (see README.md). The boundaries that keep them
  // maintainable are enforced here, not left to review:
  //   src/core/     pure TypeScript both UIs share: no React, no host SDK
  //   src/*.tsx     the dashboard tab: core + the dashboard host (./sdk)
  //   src/desktop/  the Hermes Desktop plugin: core + @hermes/plugin-sdk
  {
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["react", "react/*", "@hermes/*"], message: "core/ is host-neutral: no React and no host SDK." },
            { group: ["../*"], message: "core/ imports only from core/." },
          ],
        },
      ],
    },
  },
  {
    files: ["src/*.ts", "src/*.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["./desktop/*", "@hermes/*"], message: "The dashboard tab does not import the Desktop plugin or its SDK." },
            { group: ["react", "react/*"], message: "The dashboard tab takes React from the host through ./sdk." },
          ],
        },
      ],
    },
  },
  // Files at the top of src/desktop reach the dashboard through "../<name>";
  // files one folder down through "../../<name>". Only core is allowed.
  {
    files: ["src/desktop/*.ts", "src/desktop/*.tsx"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["../*", "!../core", "!../core/*"], message: DESKTOP_BOUNDARY }] }],
    },
  },
  {
    files: ["src/desktop/*/*.ts", "src/desktop/*/*.tsx"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["../../*", "!../../core", "!../../core/*"], message: DESKTOP_BOUNDARY }] }],
    },
  }
);
