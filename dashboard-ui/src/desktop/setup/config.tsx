// The config file: which file the plugin read and how it chose it, the keys it
// did not understand, and the YAML itself, as written or as the effective
// configuration every source adds up to (a snippet to paste back).
import * as React from "react";
import { CopyButton, SegmentedControl } from "@hermes/plugin-sdk";

import { fmtAbsTime, fmtTimeAgo } from "../../core/lib";
import { configFileWarnings, editablePath, matchingLineCount, pathSourceLabel, type SettingsReport } from "../../core/settings-lib";

import { Facts, Section } from "../ui";
import { Copyable, Description, DocsLink, Origin } from "./text";

type Mode = "file" | "effective";
const MODES = [
  { id: "file", label: "File as written" },
  { id: "effective", label: "Effective config" },
];

/** The YAML with the lines that match the search marked. */
function Yaml({ text, query }: { text: string; query: string }) {
  const q = query.trim().toLowerCase();
  return (
    <pre className="ho-yaml">
      {q
        ? text.split("\n").map((line, i) => (
            <React.Fragment key={i}>
              {line.toLowerCase().includes(q) ? <mark className="ho-mark">{line}</mark> : line}
              {"\n"}
            </React.Fragment>
          ))
        : text}
    </pre>
  );
}

function FileFacts({ report }: { report: SettingsReport }) {
  const c = report.config;
  return (
    <>
      <Facts
        items={[
          { label: "Path", value: <Copyable value={editablePath(c)} label="Copy the config file path" /> },
          { label: "Chosen by", value: <Origin source={c.path_source}>{pathSourceLabel(c.path_source)}</Origin> },
          { label: "Edited", value: c.exists && c.mtime ? <span title={fmtAbsTime(c.mtime * 1e9)}>{fmtTimeAgo(c.mtime * 1e9)}</span> : null },
        ]}
      />
      {configFileWarnings(c).map((w) => (
        <p key={w} className="ho-setup-para ho-tone-warn">
          {w}
        </p>
      ))}
      {!c.path ? (
        <p className="ho-setup-para ho-muted">
          No config file. Create <span className="ho-mono">{c.durable_path}</span> to change settings; see the{" "}
          <DocsLink path="/configuration/overview">configuration guide</DocsLink>.
        </p>
      ) : null}
      {c.unknown_keys.length ? (
        <p className="ho-setup-para ho-muted">
          Also in the file:{" "}
          {c.unknown_keys.map((u, i) => (
            <React.Fragment key={u.key}>
              {i ? ", " : ""}
              <span className="ho-mono">{u.key}</span>
              {u.note ? (
                <>
                  {" ("}
                  <Description text={u.note} />)
                </>
              ) : (
                <span className="ho-tone-warn"> (not a known setting)</span>
              )}
            </React.Fragment>
          ))}
        </p>
      ) : null}
      {c.deprecated_keys?.length ? (
        <p className="ho-setup-para ho-muted">
          <span className="ho-tone-warn">Deprecated spelling:</span> <span className="ho-mono">{c.deprecated_keys.map((u) => u.key).join(", ")}</span>. The{" "}
          <span className="ho-mono">logs:</span> block is the preferred form; see the{" "}
          <DocsLink path="/configuration/logs#configuration">logs configuration</DocsLink>.
        </p>
      ) : null}
    </>
  );
}

export function ConfigFile({ report, query }: { report: SettingsReport; query: string }) {
  const [mode, setMode] = React.useState<Mode>("file");
  const c = report.config;
  const text = mode === "file" ? c.raw || "" : report.effective_yaml;
  const matches = matchingLineCount(text, query);
  const caption =
    mode === "file"
      ? c.exists
        ? `${c.path}${report.reveal ? "" : " · secrets masked"}`
        : "no config file to show"
      : "every setting after env, file and defaults are applied; each key notes its source";
  return (
    <>
      <Section title="Config file">
        <FileFacts report={report} />
      </Section>
      <Section
        title="YAML"
        hint={query.trim() ? `${matches} line${matches === 1 ? "" : "s"} match` : undefined}
        actions={text ? <CopyButton text={text} appearance="button" label="Copy" showLabel buttonSize="xs" /> : null}
      >
        <div className="ho-setup-yaml-bar">
          <SegmentedControl options={MODES} value={mode} onChange={(id: string) => setMode(id as Mode)} sizing="content" />
          <span className="ho-muted ho-setup-caption">{caption}</span>
        </div>
        {mode === "file" && c.raw == null ? (
          <p className="ho-setup-para ho-muted">
            {c.raw_error || (
              <>
                Create <span className="ho-mono">{c.durable_path}</span>. The effective config is a starting point you can paste in.
              </>
            )}
          </p>
        ) : (
          <Yaml text={text} query={query} />
        )}
      </Section>
    </>
  );
}
