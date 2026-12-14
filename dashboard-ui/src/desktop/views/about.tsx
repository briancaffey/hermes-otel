// About: what is running and where telemetry goes. Versions come from the
// running process (`GET /about`), the destinations table lists the local store
// and every backend with its mode and the signals written and read, then the
// config file in use and the links. Nothing here is typed into the bundle.
import * as React from "react";
import { useQuery } from "@hermes/plugin-sdk";

import { modeText, readableText, rowsText, sizeText, versionRows, writtenText, type AboutReport, type Destination } from "../../core/about";

import { fault, useScope } from "../data";
import { client } from "../host";
import { Copyable, ExternalLink } from "../setup/text";
import { Blank, Busy, Facts, Fault, IconButton, Section, Spacer, Toolbar } from "../ui";

/** The versions, with a URL value (the schema) last and on its own row so it does not wrap in a narrow cell. */
function versionFacts(r: AboutReport) {
  const items = versionRows(r).map((v) => ({ label: v.label, value: v.value ?? "not reported", wide: !!v.value?.startsWith("http") }));
  return [...items.filter((i) => !i.wide), ...items.filter((i) => i.wide)];
}

function DestinationRow({ d }: { d: Destination }) {
  const detail = [rowsText(d), sizeText(d.size_bytes)].filter(Boolean).join(" · ");
  return (
    <tr>
      <td>
        <div>{d.name || d.type}</div>
        <div className="ho-muted">
          {d.kind === "local_store" ? "this machine" : d.name && d.name !== d.type ? d.type : ""}
          {d.origin === "relay" ? " · from NeMo Relay" : ""}
        </div>
      </td>
      <td>{d.enabled ? modeText(d.mode) : "off"}</td>
      <td>{writtenText(d)}</td>
      <td>{readableText(d)}</td>
      <td className="ho-about-path">
        {d.path ? <Copyable value={d.path} label="Copy" /> : <span className="ho-muted">none</span>}
        {detail ? <div className="ho-muted">{detail}</div> : null}
        {d.note || d.error ? <div className="ho-tone-warn">{d.note || d.error}</div> : null}
      </td>
    </tr>
  );
}

function Content({ r }: { r: AboutReport }) {
  return (
    <>
      <Section title="Versions">
        <Facts items={versionFacts(r)} />
      </Section>
      <Section title="Destinations" hint={`mode: ${modeText(r.mode)}`}>
        {r.destinations.length ? (
          <table className="ho-insp-table ho-about-table">
            <thead>
              <tr>
                <th>Destination</th>
                <th>Mode</th>
                <th>Written</th>
                <th>Read</th>
                <th>Path or endpoint</th>
              </tr>
            </thead>
            <tbody>
              {r.destinations.map((d, i) => (
                <DestinationRow key={`${d.kind}-${d.name}-${i}`} d={d} />
              ))}
            </tbody>
          </table>
        ) : (
          <Blank title="No destinations" />
        )}
      </Section>
      <Section title="Configuration">
        <Facts
          items={[
            { label: "Config file", value: r.config.path ? <Copyable value={r.config.path} label="Copy" /> : "none", wide: true },
            { label: "Found by", value: r.config.path_source },
            { label: "File exists", value: r.config.exists ? "yes" : "no" },
            { label: "Fingerprint", value: r.config.fingerprint },
            { label: "HERMES_HOME", value: r.hermes_home, wide: true },
          ]}
        />
      </Section>
      <Section title="Links">
        <ul className="ho-about-links">
          {r.links.map((l) => (
            <li key={l.url}>
              <ExternalLink href={l.url}>{l.label}</ExternalLink>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

export function AboutView() {
  const scope = useScope();
  const q = useQuery<AboutReport>({ queryKey: [...scope, "about"], queryFn: () => client.about(), staleTime: 30_000, retry: 1 });
  const error = fault(q.error);
  if (q.isLoading && !q.data) return <Busy />;
  if (!q.data) return error ? <Fault error={error} onRetry={() => void q.refetch()} /> : <Busy />;
  return (
    <div className="ho-about">
      <Toolbar>
        <Spacer />
        <IconButton codicon="refresh" label="Read again" onClick={() => void q.refetch()} disabled={q.isFetching} />
      </Toolbar>
      {error ? <Fault error={error} onRetry={() => void q.refetch()} /> : null}
      <div className="ho-scroll">
        <Content r={q.data} />
      </div>
    </div>
  );
}
