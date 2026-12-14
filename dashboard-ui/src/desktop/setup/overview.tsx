// The setup in one glance: whether the plugin runs and where its telemetry
// goes, the problems first with what to do about each, and where to change
// what this view shows.
import * as React from "react";
import { Button } from "@hermes/plugin-sdk";

import { fmtAbsTime, fmtInt, fmtTimeAgo } from "../../core/lib";
import { LOCAL } from "../../core/params";
import { editablePath, pathSourceLabel, setupProblems, setupSummary, type SettingsReport, type SetupProblem } from "../../core/settings-lib";

import { Facts, Section, StateDot, Stat } from "../ui";
import { Copyable, DocsLink, Origin } from "./text";

function Health({ report }: { report: SettingsReport }) {
  const s = setupSummary(report);
  const blocking = setupProblems(report).filter((p) => p.level === "bad").length;
  let state: "ok" | "error" | "idle" = "ok";
  let text: string;
  if (s.enabled === false) {
    state = "error";
    text = "Switched off: no hooks run and nothing is exported";
  } else if (blocking) {
    state = "error";
    text = `${blocking} problem${blocking === 1 ? "" : "s"} stop${blocking === 1 ? "s" : ""} telemetry from arriving`;
  } else if (s.exporting.length) {
    text = `Exporting to ${s.exporting.map((b) => b.name).join(", ")}`;
  } else if (s.liveStore) {
    text = "No backend: telemetry stays in the local store on this machine";
  } else {
    state = "idle";
    text = "No backend and the local store is off: telemetry goes nowhere";
  }
  return (
    <div className="ho-setup-health">
      <StateDot state={state} />
      <span>{text}</span>
    </div>
  );
}

function Problem({ p }: { p: SetupProblem }) {
  return (
    <li className="ho-problem">
      <span
        className={p.level === "bad" ? "ho-state-dot ho-state-error" : "ho-state-dot ho-dot-warn"}
        role="img"
        aria-label={p.level === "bad" ? "blocking" : "warning"}
      />
      <div className="ho-problem-body">
        <div className={p.level === "bad" ? "ho-tone-bad" : "ho-tone-warn"}>{p.title}</div>
        {p.fix ? <div className="ho-muted">{p.fix}</div> : null}
      </div>
    </li>
  );
}

export function Overview({
  report,
  source,
  onSection,
}: {
  report: SettingsReport;
  /** The data source the views read from. */
  source: string;
  onSection: (id: string) => void;
}) {
  const s = setupSummary(report);
  const problems = setupProblems(report);
  const c = report.config;
  const onOff = (v: boolean | null) => (v == null ? null : v ? "on" : "off");
  return (
    <>
      <Section>
        <Health report={report} />
      </Section>
      {problems.length ? (
        <Section title="Problems" hint={fmtInt(problems.length)}>
          <ul className="ho-problems">
            {problems.map((p) => (
              <Problem key={p.id} p={p} />
            ))}
          </ul>
        </Section>
      ) : null}
      <Section
        title="At a glance"
        actions={
          <Button variant="ghost" size="xs" onClick={() => onSection("backends")}>
            Backends
          </Button>
        }
      >
        <Facts
          items={[
            { label: "Plugin", value: report.process.plugin_version ? `hermes-otel ${report.process.plugin_version}` : null },
            { label: "Enabled", value: onOff(s.enabled) },
            { label: "Backends", value: s.backends.length ? s.backends.map((b) => b.name).join(", ") : "none" },
            { label: "Views read from", value: source === LOCAL ? "Local store" : source },
            { label: "Local store", value: onOff(s.liveStore) },
            { label: "Content", value: s.capture ? `${s.capture.mode}: ${s.capture.detail}` : null },
            { label: "Sample rate", value: s.sampleRate != null ? String(s.sampleRate) : null },
            { label: "Config fingerprint", value: c.fingerprint ? <span className="ho-mono">{c.fingerprint}</span> : null },
            { label: "Resolved", value: <span title={fmtAbsTime(report.resolved_at * 1e9)}>{fmtTimeAgo(report.resolved_at * 1e9)}</span> },
          ]}
        />
      </Section>
      <Section title="Values">
        <div className="ho-stats">
          <Stat label="Settings" value={fmtInt(report.fields.length)} sub={`${fmtInt(report.counts.changed)} changed from default`} />
          <Stat label="From file" value={fmtInt(report.counts.file)} sub={c.exists ? "in the config file" : "no file"} />
          <Stat label="From env" value={fmtInt(report.counts.env)} sub="HERMES_OTEL_* variables" />
          <Stat label="Defaults" value={fmtInt(report.counts.default)} />
        </div>
        <div className="ho-setup-precedence">
          Precedence: <Origin source="env" /> over <Origin source="file" /> over <Origin source="default" />
        </div>
      </Section>
      <Section title="Where to change it">
        <p className="ho-setup-para">This view is read-only. The plugin reads its settings from</p>
        <div className="ho-setup-path">
          <Copyable value={editablePath(c)} label="Copy the config file path" />
          <Origin source={c.path_source}>{pathSourceLabel(c.path_source)}</Origin>
        </div>
        <p className="ho-setup-para">
          Edit that file, or use Settings → Plugins → OpenTelemetry → Agent settings for the form Hermes generates. See the{" "}
          <DocsLink path="/configuration/overview">configuration guide</DocsLink>.
        </p>
        <p className="ho-setup-para ho-muted">{report.process.note}</p>
      </Section>
    </>
  );
}
