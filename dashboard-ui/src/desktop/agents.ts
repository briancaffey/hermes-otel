// Which agent the page reads from. Hermes Desktop lists agents by machine
// ("This device", a remote gateway) and each agent runs its own copy of the
// plugin, with its own store and backends. By default the plugin follows the
// chat in focus, as every Desktop plugin does; the page can instead be held on
// one agent. These are the pure parts: names, keys and the grouped list.

/** One agent: a profile on a machine Desktop is connected to. */
export type AgentTarget = { connectionId: string; profile: string; targetProfile?: string };

/** A row of `host.agents()` (Desktop's union roster), as far as the picker reads it. */
export type RosterAgent = AgentTarget & {
  connectionLabel?: string;
  profileMetadata?: { display_name?: string; title?: string };
  reachable?: boolean;
};
export type RosterSource = { connectionId: string; label: string; reachable: boolean; error?: string; needsSignIn?: boolean };
export type Roster = { agents: RosterAgent[]; sources: RosterSource[] };

export const LOCAL_CONNECTION = "local";
const conn = (id: string | null | undefined) => (id && id.trim() && id !== LOCAL_CONNECTION ? id.trim() : LOCAL_CONNECTION);
const backendProfile = (a: AgentTarget) => (a.targetProfile || a.profile || "").trim() || "default";

/** Whether two targets name the same agent. */
export const sameAgent = (a: AgentTarget | null | undefined, b: AgentTarget | null | undefined) =>
  !!a && !!b && conn(a.connectionId) === conn(b.connectionId) && backendProfile(a) === backendProfile(b);

/** The key Desktop's sidebar stores a hidden agent under (`agentSidebarKey` in the app). */
export const sidebarKey = (a: AgentTarget) => JSON.stringify([conn(a.connectionId) === LOCAL_CONNECTION ? null : conn(a.connectionId), backendProfile(a)]);

/** The machine's name as the sidebar shows it. */
export const machineName = (id: string | null | undefined, label?: string) => (conn(id) === LOCAL_CONNECTION ? "This device" : label?.trim() || conn(id));

/** The agent's name as the sidebar shows it: its display name, else "Hermes" for the default profile, else the profile. */
export function agentName(a: RosterAgent | AgentTarget): string {
  const shown = (a as RosterAgent).profileMetadata?.display_name?.trim();
  if (shown) return shown;
  return backendProfile(a) === "default" ? "Hermes" : a.profile;
}

export type AgentGroup = { source: RosterSource; agents: RosterAgent[] };

/**
 * The roster as the picker lists it: one group per machine in Desktop's own
 * order, with the agents hidden from the chat list taken out into their own
 * list. A machine with no agents to show still gets its heading when it is
 * unreachable, so the reader sees why its agents are missing.
 */
export function groupAgents(roster: Roster | null | undefined, hiddenKeys: readonly string[]): { groups: AgentGroup[]; hidden: RosterAgent[] } {
  const hiddenSet = new Set(hiddenKeys);
  const agents = roster?.agents ?? [];
  const hidden = agents.filter((a) => hiddenSet.has(sidebarKey(a)));
  const shown = agents.filter((a) => !hiddenSet.has(sidebarKey(a)));
  const sources = [...(roster?.sources ?? [])];
  for (const a of agents) {
    if (!sources.some((s) => conn(s.connectionId) === conn(a.connectionId))) {
      sources.push({ connectionId: a.connectionId, label: a.connectionLabel || a.connectionId, reachable: a.reachable !== false });
    }
  }
  const groups = sources
    .map((source) => ({ source, agents: shown.filter((a) => conn(a.connectionId) === conn(source.connectionId)) }))
    .filter((g) => g.agents.length > 0 || !g.source.reachable);
  return { groups, hidden };
}

/** The roster row for a target, when Desktop still lists it. */
export const findAgent = (roster: Roster | null | undefined, t: AgentTarget | null | undefined) =>
  t ? (roster?.agents ?? []).find((a) => sameAgent(a, t)) : undefined;

/** "hermes.lan · director": a target's machine and name, with what the roster knows. */
export function describeAgent(roster: Roster | null | undefined, t: AgentTarget): string {
  const row = findAgent(roster, t);
  const source = (roster?.sources ?? []).find((s) => conn(s.connectionId) === conn(t.connectionId));
  return `${machineName(t.connectionId, source?.label || row?.connectionLabel)} · ${agentName(row ?? t)}`;
}

/** Where Desktop keeps the agents hidden from the chat list. The SDK has no door to it yet. */
const HIDDEN_KEY = "hermes.desktop.hiddenSidebarAgents.v1";

export function readHiddenKeys(): string[] {
  try {
    const stored = JSON.parse(globalThis.localStorage?.getItem(HIDDEN_KEY) || "[]");
    return Array.isArray(stored) ? stored.filter((k) => typeof k === "string") : [];
  } catch {
    return [];
  }
}
