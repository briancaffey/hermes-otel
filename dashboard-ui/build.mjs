// Dev-time build for the two hermes-otel UIs. Both are bundled from
// dashboard-ui/src and committed, because `hermes plugins install` copies the
// plugin directory as it is and nobody runs npm on a user's machine.
//
//   dashboard tab   src/index.tsx          → ../hermes_otel/dashboard/dist/index.js
//   Desktop plugin  src/desktop/plugin.tsx → ../hermes_otel/desktop/plugin.js
//
// The dashboard tab is a CLASSIC-SCRIPT IIFE (the Hermes web server injects it
// via <script>, NOT type=module — see usePlugins.ts). React and the UI
// components are taken from window.__HERMES_PLUGIN_SDK__ at runtime (each TSX
// file imports them from ./sdk), so we never bundle our own React.
//
// The Desktop plugin is ONE ES module: Hermes Desktop loads it uncompiled and
// resolves exactly three imports (@hermes/plugin-sdk, react,
// react/jsx-runtime), which therefore stay external. Its stylesheet is inlined
// as a string (Desktop does not scan a plugin with Tailwind) and injected by
// the plugin itself.
//
// Usage:  npm install && npm run build   (only contributors run this;
//         the committed bundles are what ships with the plugin.)

import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");

/** Shared by both bundles. Not minified: the committed output stays reviewable
 *  in a PR diff and a runtime error names the TSX function, without shipping a
 *  source map in the install artifact (#288, #100). */
const common = {
  bundle: true,
  platform: "browser",
  jsx: "transform",
  jsxFactory: "React.createElement",
  jsxFragment: "React.Fragment",
  minify: false,
  sourcemap: watch ? "inline" : false,
  legalComments: "none",
  logLevel: "info",
};

/** @type {import('esbuild').BuildOptions} */
const dashboard = {
  ...common,
  entryPoints: ["src/index.tsx"],
  format: "iife", // classic script — the host does not use type=module
  outfile: "../hermes_otel/dashboard/dist/index.js",
  target: ["es2019"],
  banner: {
    js: "/* hermes-otel dashboard — built from dashboard-ui/src (esbuild). Edit the TSX, not this file. */",
  },
};

/** @type {import('esbuild').BuildOptions} */
const desktop = {
  ...common,
  entryPoints: ["src/desktop/plugin.tsx"],
  format: "esm",
  outfile: "../hermes_otel/desktop/plugin.js",
  target: ["es2022"],
  external: ["@hermes/plugin-sdk", "react", "react/jsx-runtime"],
  loader: { ".css": "text" },
  banner: {
    js: "/* hermes-otel for Hermes Desktop — built from dashboard-ui/src/desktop (esbuild). Edit the TSX, not this file. */",
  },
};

if (watch) {
  for (const opts of [dashboard, desktop]) await (await esbuild.context(opts)).watch();
  console.log("watching dashboard-ui/src …");
} else {
  await esbuild.build(dashboard);
  await esbuild.build(desktop);
  console.log("built hermes_otel/dashboard/dist/index.js and hermes_otel/desktop/plugin.js");
}
