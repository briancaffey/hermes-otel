import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Pure helpers run in node; the page smoke tests need a DOM and a stand-in for
// each host. The dashboard reads its host from `window` (test/sdk-shim.ts sets
// it before `src/sdk.ts` loads); the Desktop plugin imports `@hermes/plugin-sdk`,
// which is aliased to test/desktop-sdk-shim.tsx.
export default defineConfig({
  resolve: {
    alias: { "@hermes/plugin-sdk": fileURLToPath(new URL("./test/desktop-sdk-shim.tsx", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./test/sdk-shim.ts"],
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
  },
  esbuild: { jsx: "transform", jsxFactory: "React.createElement", jsxFragment: "React.Fragment" },
});
