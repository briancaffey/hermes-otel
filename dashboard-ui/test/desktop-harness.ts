// Mounts the Desktop plugin's host binding for a test: `serve(routes)` answers
// the plugin's API from a table of path prefix → payload (or a function of the
// full path), the way Hermes Desktop's `ctx.rest` would.
import { bind } from "../src/desktop/host";

export type Routes = Record<string, unknown | ((path: string) => unknown)>;

export function serve(routes: Routes): { calls: string[] } {
  const calls: string[] = [];
  const store = new Map<string, unknown>();
  bind({
    rest: async (path: string) => {
      calls.push(path);
      // The longest matching prefix wins, so "/local/traces/abc" beats "/local/traces".
      const hit = Object.keys(routes)
        .filter((prefix) => path === prefix || path.startsWith(`${prefix}?`) || path.startsWith(`${prefix}/`))
        .sort((a, b) => b.length - a.length)[0];
      if (!hit) throw new Error(`404: {"detail":"no route for ${path}"}`);
      const answer = routes[hit];
      const value = typeof answer === "function" ? (answer as (p: string) => unknown)(path) : answer;
      if (value instanceof Error) throw value;
      return value;
    },
    storage: {
      get: (key: string, fallback: unknown) => (store.has(key) ? store.get(key) : fallback),
      set: (key: string, value: unknown) => void store.set(key, value),
      remove: (key: string) => void store.delete(key),
    },
    os: { openExternal: () => undefined, writeClipboard: () => undefined },
    onDispose: () => undefined,
    registerMany: () => undefined,
  });
  return { calls };
}
