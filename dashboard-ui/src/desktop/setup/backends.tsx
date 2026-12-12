// The configured backends, one flat block each: where telemetry goes, which
// signals it receives, whether the plugin's views can read it back, and the
// entry's settings with credentials masked unless the view reveals them.
import * as React from "react";
import { Badge, Button, Tip } from "@hermes/plugin-sdk";

import { SIGNALS, backendEndpoint, showTypeBadge, signalPill, type BackendSummary } from "../../core/settings-lib";
import { backendUsable, unusableReason, type BackendInfo, type Need } from "../../core/sources";

import { Copyable, DocsLink, ExternalLink, Origin } from "./text";

const PILL_VARIANT = { on: "success", forced: "warn", off: "muted", na: "outline" } as const;

/** The signals the plugin sends to the backend, each with why it is on or off. */
function Signals({ b }: { b: BackendSummary }) {
  return (
    <span className="ho-backend-signals">
      {SIGNALS.map((sig) => {
        const st = b.signals[sig];
        if (!st) return null;
        const pill = signalPill(sig, st, b.display_type);
        return (
          <Tip key={sig} label={pill.title}>
            <Badge variant={PILL_VARIANT[pill.cls]} size="xs">
              {pill.label}
            </Badge>
          </Tip>
        );
      })}
    </span>
  );
}

/** What the views can read back from the backend, and why not where they cannot. */
function ReadBack({ info }: { info: BackendInfo }) {
  if (!info.supported) return <span className="ho-muted">{unusableReason(info, "traces")}</span>;
  const needs: Need[] = ["traces", "metrics", "logs"];
  const readable = needs.filter((n) => backendUsable(info, n));
  const not = needs.filter((n) => !backendUsable(info, n));
  return (
    <span>
      {readable.join(", ")}
      {not.length ? <span className="ho-muted"> · {not.map((n) => `${n}: ${unusableReason(info, n)}`).join(" · ")}</span> : null}
    </span>
  );
}

/** The entry's settings, label beside value, each value with where it came from. */
function Details({ b }: { b: BackendSummary }) {
  const endpoint = backendEndpoint(b);
  const rows: { k: string; v: React.ReactNode }[] = [];
  for (const [k, v] of Object.entries(b.fields)) {
    // The endpoint already heads the block.
    if (!((k === "endpoint" || k === "base_url") && String(v) === endpoint)) rows.push({ k, v: <span className="ho-mono">{String(v)}</span> });
  }
  rows.push({
    k: "ui",
    v: b.ui.url ? (
      <span className="ho-kv-value">
        <ExternalLink href={b.ui.url}>{b.ui.url}</ExternalLink>
        <Origin source={b.ui.source === "file" ? "ui_url" : "derived"} />
      </span>
    ) : (
      <span className="ho-muted">{b.ui.note}</span>
    ),
  });
  if (b.signals.metrics?.exported) {
    rows.push({
      k: "temporality",
      v: (
        <span className="ho-kv-value">
          <span className="ho-mono">{b.metrics_temporality.value}</span>
          <Origin source={b.metrics_temporality.source} />
        </span>
      ),
    });
  }
  for (const [k, v] of Object.entries(b.query_fields || {})) {
    rows.push({
      k,
      v: (
        <span className="ho-kv-value">
          <span className="ho-mono">{String(v)}</span>
          <Origin source="query">query</Origin>
        </span>
      ),
    });
  }
  for (const [k, v] of Object.entries(b.headers || {})) rows.push({ k: `header ${k}`, v: <span className="ho-mono">{String(v)}</span> });
  for (const c of b.credentials) {
    rows.push({
      k: c.field,
      v: c.set ? (
        <span className="ho-kv-value">
          <span className="ho-mono">{c.value ?? "set"}</span>
          {c.source ? <Origin source={c.source} /> : null}
        </span>
      ) : (
        <span className="ho-tone-warn">{c.source || "not set"}</span>
      ),
    });
  }
  return (
    <dl className="ho-kv">
      {rows.map((r) => (
        <React.Fragment key={r.k}>
          <dt>{r.k}</dt>
          <dd>{r.v}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

export function BackendBlock({
  b,
  info,
  source,
  onUse,
  compact,
}: {
  b: BackendSummary;
  /** What /status says about it; absent until it answers or when it does not list the backend. */
  info?: BackendInfo;
  /** The data source the views read from. */
  source: string;
  onUse?: (name: string) => void;
  compact?: boolean;
}) {
  const endpoint = backendEndpoint(b);
  const queryable = !!info && backendUsable(info, "traces");
  return (
    <section className="ho-backend" aria-label={b.name}>
      <header className="ho-backend-head">
        <span className="ho-backend-name">{b.name}</span>
        {showTypeBadge(b) ? (
          <Badge variant="muted" size="xs">
            {b.display_type}
          </Badge>
        ) : null}
        {!compact && b.docs_path ? <DocsLink path={b.docs_path}>docs</DocsLink> : null}
        <span className="ho-spacer" />
        {queryable && onUse ? (
          source === b.name ? (
            <span className="ho-muted">views read from here</span>
          ) : (
            <Button variant="outline" size="xs" onClick={() => onUse(b.name)}>
              Use as source
            </Button>
          )
        ) : null}
      </header>
      <dl className="ho-kv">
        <dt>endpoint</dt>
        <dd>{endpoint ? <Copyable value={endpoint} label={`Copy the ${b.name} endpoint`} /> : <span className="ho-muted">none</span>}</dd>
        <dt>receives</dt>
        <dd>
          <Signals b={b} />
        </dd>
        {info ? (
          <>
            <dt>read back</dt>
            <dd>
              <ReadBack info={info} />
            </dd>
          </>
        ) : null}
      </dl>
      {compact ? null : <Details b={b} />}
    </section>
  );
}

export function BackendList({
  backends,
  infos,
  source,
  onUse,
  compact,
}: {
  backends: BackendSummary[];
  infos: BackendInfo[];
  source: string;
  onUse?: (name: string) => void;
  compact?: boolean;
}) {
  return (
    <div className="ho-backends">
      {backends.map((b, i) => (
        <BackendBlock key={`${b.name}-${i}`} b={b} info={infos.find((x) => x.name === b.name)} source={source} onUse={onUse} compact={compact} />
      ))}
    </div>
  );
}
