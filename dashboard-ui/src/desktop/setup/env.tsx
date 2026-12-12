// The environment variables the plugin reads, as the process that answered
// sees them: grouped, with the setting each one sets and the values the
// plugin rejected.
import * as React from "react";
import { Switch } from "@hermes/plugin-sdk";

import { envCounts, groupEnv, invalidEnvNotes, type SettingsReport } from "../../core/settings-lib";

import { Blank, Section } from "../ui";
import { Description } from "./text";

export function Environment({ report, query }: { report: SettingsReport; query: string }) {
  const [showUnset, setShowUnset] = React.useState(false);
  const counts = envCounts(report.env);
  const groups = groupEnv(report.env, showUnset, query);
  const invalid = invalidEnvNotes(report.fields);
  return (
    <>
      {(report.env_notices ?? []).map((n) => (
        <p key={n} className="ho-setup-para ho-tone-warn" role="status">
          {n}
        </p>
      ))}
      <div className="ho-setup-env-bar">
        <span className="ho-muted">
          {counts.set} set of {counts.known} the plugin reads, as seen by the process that answered (pid {report.process.pid}); the gateway may differ
        </span>
        <span className="ho-spacer" />
        <label className="ho-inline-toggle">
          <Switch size="xs" checked={showUnset} onCheckedChange={setShowUnset} aria-label="Show unset variables" />
          Show unset variables
        </label>
      </div>
      {groups.length === 0 ? (
        <Blank title={query.trim() ? "No variable matches" : "No plugin environment variables set"}>
          {query.trim() ? null : "Every setting comes from the file or its default. Show unset variables to see every variable the plugin would read."}
        </Blank>
      ) : null}
      {groups.map((g) => (
        <Section key={g.group} title={g.label} hint={String(g.entries.length)}>
          <div className="ho-fields">
            {g.entries.map((e) => (
              <div key={e.name} className="ho-field">
                <div className="ho-field-name">
                  <span className="ho-mono ho-field-key">{e.name}</span>
                  {e.maps_to ? (
                    <span className="ho-field-env">
                      sets <span className="ho-mono">{e.maps_to}</span>
                    </span>
                  ) : null}
                  <div className="ho-field-desc">
                    <Description text={e.description} />
                  </div>
                </div>
                <div className="ho-field-value">
                  {e.set ? <span className="ho-mono">{e.value}</span> : <span className="ho-muted">unset</span>}
                  {invalid[e.name] ? <div className="ho-field-note ho-tone-warn">{invalid[e.name]}</div> : null}
                </div>
              </div>
            ))}
          </div>
        </Section>
      ))}
    </>
  );
}
