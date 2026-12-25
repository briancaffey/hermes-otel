// Whose telemetry the page shows. The header always names the agent. With the
// "Choose the agent on the page" setting on, the name is a menu that can hold
// the page on another agent; it is laid out as Desktop's chat list is: agents
// under their machine with their avatars, and the ones hidden from the chat
// list in their own folded section at the bottom.
import * as React from "react";
import * as sdk from "@hermes/plugin-sdk";
import { Codicon, Popover, PopoverContent, PopoverTrigger, cn, useValue } from "@hermes/plugin-sdk";

import {
  agentName,
  describeAgent,
  findAgent,
  groupAgents,
  machineName,
  readHiddenKeys,
  sameAgent,
  sidebarKey,
  type AgentTarget,
  type RosterAgent,
} from "./agents";
import { useAgents, useFocusedAgent } from "./data";
import { $agent, $prefs } from "./state";

/** The agent's avatar as the chat list draws it. A Desktop without the component gets a plain dot. */
function Avatar({ agent, size }: { agent: AgentTarget; size: number }) {
  const Orb = (sdk as any).AgentOrb as React.ComponentType<any> | undefined;
  if (!Orb) return <span className="ho-agent-dot" aria-hidden="true" />;
  return (
    <Orb
      profile={agent.targetProfile || agent.profile}
      connectionId={agent.connectionId === "local" ? null : agent.connectionId}
      size={size}
      className="ho-agent-orb"
    />
  );
}

function AgentRow({ agent, current, note, onPick }: { agent: RosterAgent; current: boolean; note?: string; onPick: () => void }) {
  const off = agent.reachable === false;
  return (
    <button type="button" role="option" aria-selected={current} disabled={off} className="ho-agent-row" onClick={onPick}>
      <Avatar agent={agent} size={18} />
      <span className="ho-agent-name">{agentName(agent)}</span>
      <span className="ho-agent-sub">{off ? "not served" : note || agent.profileMetadata?.title || ""}</span>
      {current ? <Codicon name="check" /> : null}
    </button>
  );
}

/** The header's agent label, and its menu when the setting is on. */
export function AgentPicker() {
  const roster = useAgents().data;
  const focused = useFocusedAgent();
  const enabled = useValue($prefs).agentPicker;
  const chosen = useValue($agent);
  const held = enabled ? chosen : null;
  const [open, setOpen] = React.useState(false);
  const [showHidden, setShowHidden] = React.useState(false);
  // Read when the menu opens: the chat list may have hidden or shown an agent since.
  const hiddenKeys = React.useMemo(() => readHiddenKeys(), [open]);
  const { groups, hidden } = groupAgents(roster, hiddenKeys);
  const showing = held ?? focused;
  const shown = findAgent(roster, showing) ?? showing;
  const heldHidden = !!held && hiddenKeys.includes(sidebarKey(held));

  if (!enabled) {
    return (
      <span
        className="ho-agent-chip ho-agent-chip-static"
        title="The agent of the chat in focus. Settings → Plugins → OpenTelemetry can turn this into an agent menu."
      >
        <Avatar agent={shown} size={16} />
        <span className="ho-agent-chip-name">{describeAgent(roster, showing)}</span>
      </span>
    );
  }

  const pick = (target: AgentTarget | null) => {
    $agent.set(target ? { connectionId: target.connectionId, profile: target.profile, targetProfile: target.targetProfile } : null);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn("ho-agent-chip", held && "ho-agent-chip-held")}
          aria-label={`Showing ${describeAgent(roster, showing)}, ${held ? "held on this agent" : "following the chat in focus"}. Choose an agent`}
        >
          <Avatar agent={shown} size={16} />
          <span className="ho-agent-chip-name">{describeAgent(roster, showing)}</span>
          <span className="ho-agent-chip-mode">{held ? (heldHidden ? "held · hidden" : "held") : "following chat"}</span>
          <Codicon name="chevron-down" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" variant="menu" className="ho-agent-menu">
        <div role="listbox" aria-label="Agent whose telemetry this page shows">
          <button type="button" role="option" aria-selected={!held} className="ho-agent-row" onClick={() => pick(null)}>
            <Codicon name="comment-discussion" className="ho-agent-follow-icon" />
            <span className="ho-agent-name">Follow the chat in focus</span>
            <span className="ho-agent-sub">{describeAgent(roster, focused)}</span>
            {!held ? <Codicon name="check" /> : null}
          </button>
          {groups.map(({ source, agents }) => (
            <div key={source.connectionId} className="ho-agent-group" role="group" aria-label={machineName(source.connectionId, source.label)}>
              <div className="ho-agent-group-head">
                <span className={cn("ho-state-dot", source.reachable ? "ho-state-ok" : "ho-state-idle")} aria-hidden="true" />
                <span className="ho-agent-group-name">{machineName(source.connectionId, source.label)}</span>
                <span className="ho-agent-sub">
                  {source.needsSignIn ? "sign in needed" : source.reachable ? `${agents.length} agent${agents.length === 1 ? "" : "s"}` : "unreachable"}
                </span>
              </div>
              {agents.map((a) => (
                <AgentRow key={sidebarKey(a) + a.profile} agent={a} current={sameAgent(held, a)} onPick={() => pick(a)} />
              ))}
            </div>
          ))}
          {hidden.length ? (
            <div className="ho-agent-group" role="group" aria-label="Hidden agents">
              <button
                type="button"
                className="ho-agent-group-head ho-agent-hidden-toggle"
                aria-expanded={showHidden}
                onClick={() => setShowHidden(!showHidden)}
              >
                <Codicon name="eye-closed" />
                <span className="ho-agent-group-name">Hidden agents</span>
                <span className="ho-agent-sub">{hidden.length}</span>
                <Codicon name={showHidden ? "chevron-up" : "chevron-right"} />
              </button>
              {showHidden || hidden.some((a) => sameAgent(held, a))
                ? hidden.map((a) => (
                    <AgentRow
                      key={sidebarKey(a) + a.profile}
                      agent={a}
                      current={sameAgent(held, a)}
                      note={machineName(a.connectionId, a.connectionLabel)}
                      onPick={() => pick(a)}
                    />
                  ))
                : null}
            </div>
          ) : null}
          {roster == null ? <p className="ho-agent-empty ho-muted">This Hermes Desktop does not list its agents to plugins.</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A line under the header whenever the page is held on an agent other than
 * the one whose chat is in focus, or on one Desktop no longer lists: the two
 * cases in which what is on screen is not what the reader might assume.
 */
export function AgentNotice() {
  const roster = useAgents().data;
  const focused = useFocusedAgent();
  const enabled = useValue($prefs).agentPicker;
  const held = useValue($agent);
  if (!enabled || !held || sameAgent(held, focused)) return null;
  const gone = roster != null && !findAgent(roster, held);
  return (
    <p className="ho-agent-notice" role="status">
      <Codicon name="pinned" />
      {gone ? (
        <span>
          This page is held on <strong>{describeAgent(roster, held)}</strong>, which Desktop no longer lists.
        </span>
      ) : (
        <span>
          Showing <strong>{describeAgent(roster, held)}</strong>. The chat in focus belongs to {describeAgent(roster, focused)}.
        </span>
      )}
      <button type="button" className="ho-agent-notice-action" onClick={() => $agent.set(null)}>
        Follow the chat
      </button>
    </p>
  );
}
