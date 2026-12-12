// Small pieces the Setup view and the Settings pages share: a setting's
// description with its code and links, the origin of a value, a copyable path,
// and a link to the documentation site.
import * as React from "react";
import { CopyButton, Tip, cn } from "@hermes/plugin-sdk";

import { DOCS_BASE, SOURCE_TITLES, renderDescription, type Source } from "../../core/settings-lib";

import { openExternal } from "../host";

/** A link that opens in the browser, not inside the app. */
export function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <button type="button" className="ho-link" onClick={() => openExternal(href)}>
      {children}
    </button>
  );
}

/** A page of the documentation site, by its path ("/configuration/overview"). */
export function DocsLink({ path, children }: { path: string; children: React.ReactNode }) {
  return <ExternalLink href={DOCS_BASE + path}>{children}</ExternalLink>;
}

/** A setting's one-line description: `code` in mono, [links](/path) to the docs site. */
export function Description({ text }: { text: string }) {
  return (
    <>
      {renderDescription(text).map((tok, i) =>
        tok.t === "code" ? (
          <code key={i} className="ho-code">
            {tok.v}
          </code>
        ) : tok.t === "link" && tok.href ? (
          <ExternalLink key={i} href={tok.href}>
            {tok.v}
          </ExternalLink>
        ) : (
          <React.Fragment key={i}>{tok.v}</React.Fragment>
        )
      )}
    </>
  );
}

/** Where a value came from (file, env, default), as a small muted label. */
export function Origin({ source, children }: { source: Source | string; children?: React.ReactNode }) {
  const title = (SOURCE_TITLES as Record<string, string>)[source];
  const fromEnv = source === "env";
  const label = <span className={cn("ho-origin", fromEnv && "ho-origin-env")}>{children ?? source}</span>;
  return title ? <Tip label={title}>{label}</Tip> : label;
}

/** A raw path, endpoint or snippet in mono with a copy button. */
export function Copyable({ value, label }: { value: string; label?: string }) {
  return (
    <span className="ho-copyable">
      <span className="ho-mono">{value}</span>
      <CopyButton text={value} appearance="inline" label={label || "Copy"} />
    </span>
  );
}
