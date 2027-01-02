// The plugin's one door to Hermes Desktop: the context `register(ctx)` is
// handed, kept here so every other file talks to the host through named
// functions instead of passing `ctx` around.
//
//   client       the plugin's API routes (core/api.ts) over `ctx.rest`
//   persisted()  an atom that survives restarts (`ctx.storage`)
//   openExternal / copyText / notify
import { atom, host, type Atom } from "@hermes/plugin-sdk";

import { createClient, queryString, type ApiParams } from "../core/api";

import type { AgentTarget, Roster } from "./agents";

export const PLUGIN_ID = "hermes_otel";
/** The page's route in the app (`host.navigate(ROUTE)`). */
export const ROUTE = "/otel";

let ctx: any = null;
/** The agent the page is held on, or null to follow the chat in focus (state.ts sets it). */
let held: AgentTarget | null = null;
export function holdAgent(target: AgentTarget | null): void {
  held = target;
}

/** Desktop's roster of agents across every machine it is connected to; null on a Desktop that has none. */
export function listAgents(): Promise<Roster | null> {
  return host.agents ? Promise.resolve(host.agents()) : Promise.resolve(null);
}
const persistedAtoms: { key: string; store: Atom<any>; fallback: any }[] = [];

/** Called once from `register(ctx)`: adopts the context and loads the stored preferences. */
export function bind(context: any): void {
  ctx = context;
  for (const p of persistedAtoms) {
    p.store.set(read(p.key, p.fallback));
    const stop = p.store.listen((value) => ctx?.storage?.set(p.key, value));
    ctx.onDispose?.(stop);
  }
  ctx.onDispose?.(() => {
    ctx = null;
  });
}

function read<T>(key: string, fallback: T): T {
  try {
    const stored = ctx?.storage?.get(key, fallback);
    // A stored object is merged over the fallback so a new field gets its default.
    if (fallback && typeof fallback === "object" && !Array.isArray(fallback)) return { ...fallback, ...(stored || {}) };
    return stored ?? fallback;
  } catch {
    return fallback;
  }
}

/** An atom kept in the plugin's own storage namespace. Holds `fallback` until `bind` runs. */
export function persisted<T>(key: string, fallback: T): Atom<T> {
  const store = atom<T>(fallback);
  persistedAtoms.push({ key, store, fallback });
  return store;
}

// Electron wraps a failed request in its IPC error text; without the wrapper
// the message is "<status>: <body>", which core/errors.ts already reads.
const IPC_PREFIX = /^Error invoking remote method '[^']+': Error: /;

function unwrap(e: unknown): Error {
  const raw = e instanceof Error ? e.message : String((e as any)?.message ?? e ?? "");
  const err: any = new Error(raw.replace(IPC_PREFIX, ""));
  if (typeof (e as any)?.status === "number") {
    err.status = (e as any).status;
    err.body = (e as any).body;
  }
  return err;
}

/**
 * GET one of the plugin's routes on a named agent. `ctx.rest` always goes to
 * the agent of the chat in focus, so any other agent is reached through the
 * app's own request bridge, which takes a route.
 */
export function apiOf(agent: AgentTarget, path: string, params?: ApiParams): Promise<any> {
  const bridge = (globalThis as any).hermesDesktop?.api;
  if (!bridge) return Promise.reject(new Error("This Hermes Desktop cannot read another agent's plugin. Follow the chat in focus instead."));
  return Promise.resolve(
    bridge({ path: `/api/plugins/${PLUGIN_ID}${path}${queryString(params)}`, profile: agent.profile, connectionId: agent.connectionId })
  ).catch((e: unknown) => {
    throw unwrap(e);
  });
}

/** GET one of the plugin's routes (`/api/plugins/hermes_otel/<path>` on the active profile's backend). */
export function api(path: string, params?: ApiParams): Promise<any> {
  if (!ctx) return Promise.reject(new Error("The OpenTelemetry plugin is not loaded"));
  if (held) return apiOf(held, path, params);
  return ctx.rest(`${path}${queryString(params)}`).catch((e: unknown) => {
    throw unwrap(e);
  });
}

export const client = createClient(api);

export function openExternal(url: string): void {
  ctx?.os?.openExternal?.(url);
}

export function copyText(text: string): void {
  ctx?.os?.writeClipboard?.(text);
}

export function notify(message: string, kind: "info" | "success" | "error" = "info"): void {
  host.notify?.({ kind, message });
}

/** The chat-side pane, as the app names it: `<plugin id>:<pane id>`. */
export const PANE_ID = "session";

/** Bring the chat-side pane on screen. Older desktops have no such call; there the pane opens from the layout menu. */
export function showPane(): void {
  host.revealPane?.(`${PLUGIN_ID}:${PANE_ID}`);
}

/** Open the plugin's page. */
export function openPage(): void {
  host.navigate(ROUTE);
}
