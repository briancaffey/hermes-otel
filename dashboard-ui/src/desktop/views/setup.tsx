// Setup: the plugin's effective configuration, read-only. A list of sections
// on the left (the overview, the backends, each group of options, the config
// file, the environment) and the section on the right; in a narrow window the
// list becomes a strip above it. Every value says where it came from, and
// credentials stay masked unless "Reveal secrets" is on.
import * as React from "react";
import { SearchField, Switch, cn, useValue } from "@hermes/plugin-sdk";

import { filterFields, groupFields, reportBackends, setupProblems, setupSections, type SettingsReport } from "../../core/settings-lib";

import { useSourceInfo } from "../data";
import { BackendList } from "../setup/backends";
import { ConfigFile } from "../setup/config";
import { Environment } from "../setup/env";
import { FieldList } from "../setup/fields";
import { Overview } from "../setup/overview";
import { useSettingsReport } from "../setup/report";
import { $source } from "../state";
import { Blank, Busy, Fault, IconButton, Section, Spacer, Toolbar, useNarrow } from "../ui";

/** Sections whose content is a list of options, which the search and "changed only" narrow. */
const isFieldSection = (id: string) => id !== "file" && id !== "env";

function SectionNav({ report, current, onSelect }: { report: SettingsReport; current: string; onSelect: (id: string) => void }) {
  const narrow = useNarrow();
  const problems = setupProblems(report);
  const blocking = problems.some((p) => p.level === "bad");
  return (
    <nav className={cn("ho-setup-nav", narrow && "ho-setup-nav-strip")} aria-label="Setup sections">
      {setupSections(report).map((s) => (
        <button key={s.id} type="button" className="ho-setup-nav-item" aria-current={s.id === current ? "true" : undefined} onClick={() => onSelect(s.id)}>
          <span className="ho-setup-nav-label">{s.label}</span>
          {s.id === "overview" && problems.length ? (
            <span className={cn("ho-num", blocking ? "ho-tone-bad" : "ho-tone-warn")} aria-label={`${problems.length} problems`}>
              {problems.length}
            </span>
          ) : s.count != null ? (
            <span className="ho-num ho-muted">{s.count}</span>
          ) : null}
        </button>
      ))}
    </nav>
  );
}

function Backends({ report }: { report: SettingsReport }) {
  const info = useSourceInfo();
  const source = useValue($source);
  const backends = reportBackends(report);
  const options = report.fields.filter((f) => f.group === "Backends");
  return (
    <>
      {backends.length ? (
        <BackendList backends={backends} infos={info.backends} source={source} onUse={info.setSource} />
      ) : (
        <Blank title="No backends configured">
          Telemetry stays in the local store on this machine. Add a backends: entry to the config file to export it; single-backend environment variables, if
          any, are listed under Environment.
        </Blank>
      )}
      {options.length ? (
        <Section title="Options">
          <FieldList fields={options} />
        </Section>
      ) : null}
    </>
  );
}

/** Options that match the search (and "changed only"), grouped as the report groups them. */
function Matches({ report, query, changedOnly }: { report: SettingsReport; query: string; changedOnly: boolean }) {
  const groups = groupFields(filterFields(report.fields, { query, changedOnly }), report.groups);
  if (!groups.length) return <Blank title="No setting matches" />;
  return (
    <>
      {groups.map((g) => (
        <Section key={g.group} title={g.group} hint={String(g.fields.length)}>
          <FieldList fields={g.fields} />
        </Section>
      ))}
    </>
  );
}

function Content({
  report,
  section,
  query,
  changedOnly,
  onSection,
}: {
  report: SettingsReport;
  section: string;
  query: string;
  changedOnly: boolean;
  onSection: (id: string) => void;
}) {
  const source = useValue($source);
  if (section === "file") return <ConfigFile report={report} query={query} />;
  if (section === "env") return <Environment report={report} query={query} />;
  if (query.trim()) return <Matches report={report} query={query} changedOnly={changedOnly} />;
  if (section === "overview") return <Overview report={report} source={source} onSection={onSection} />;
  if (section === "backends") return <Backends report={report} />;
  const group = section.replace(/^group:/, "");
  const fields = filterFields(
    report.fields.filter((f) => f.group === group),
    { changedOnly }
  );
  return fields.length ? <FieldList fields={fields} /> : <Blank title="Nothing changed from the defaults here" />;
}

export function SetupView() {
  const [reveal, setReveal] = React.useState(false);
  const [section, setSection] = React.useState("overview");
  const [query, setQuery] = React.useState("");
  const [changedOnly, setChangedOnly] = React.useState(false);
  const { report, loading, fetching, error, refetch } = useSettingsReport(reveal);
  const narrow = useNarrow();

  if (loading && !report) return <Busy />;
  if (!report) return error ? <Fault error={error} onRetry={() => void refetch()} /> : <Busy />;

  const known = setupSections(report).some((s) => s.id === section);
  const current = known ? section : "overview";
  const listsOptions = current.startsWith("group:") || (isFieldSection(current) && !!query.trim());
  const placeholder = current === "file" ? "Find in the YAML" : current === "env" ? "Filter variables" : "Filter settings by name, value or description";

  return (
    <div className={cn("ho-setup", narrow && "ho-setup-narrow")}>
      <SectionNav report={report} current={current} onSelect={setSection} />
      <div className="ho-setup-main">
        <Toolbar>
          <SearchField value={query} onChange={setQuery} placeholder={placeholder} aria-label="Filter" />
          {listsOptions ? (
            <label className="ho-inline-toggle">
              <Switch size="xs" checked={changedOnly} onCheckedChange={setChangedOnly} aria-label="Changed from default only" />
              Changed only
            </label>
          ) : null}
          <Spacer />
          <label className="ho-inline-toggle">
            <Switch size="xs" checked={reveal} onCheckedChange={setReveal} aria-label="Reveal secrets" />
            Reveal secrets
          </label>
          <IconButton codicon="refresh" label="Re-read the file and environment" onClick={() => void refetch()} disabled={fetching} />
        </Toolbar>
        {error ? <Fault error={error} onRetry={() => void refetch()} /> : null}
        <div className="ho-scroll">
          <Content report={report} section={current} query={query} changedOnly={changedOnly} onSection={setSection} />
        </div>
      </div>
    </div>
  );
}
