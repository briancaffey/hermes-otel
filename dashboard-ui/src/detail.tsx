// Trace detail pieces (#185, #283): the summary header, per-kind span
// summaries, grouped attributes, and the Spans / Logs / Raw sub-tabs.
import { React, useState, useEffect, useMemo, Badge, Button, cn } from "./sdk";
import {
  fmtDurationMs,
  fmtTokens,
  fmtCostExact,
  fmtInt,
  kindOf,
  groupAttrs,
  headerFacts,
  HeaderFacts,
  TreeSpan,
  NamedAttrs,
  KIND_COLOR,
  agentBreakdown,
  AgentBreakdown,
} from "./core/lib";
import { ValueView, Facts, StatusBadge, Chips } from "./render";
import { fmtCount } from "./core/values";
import { outcomeText, spanSummary, SUMMARY_CONTENT_KEYS, SummaryBlock, turnTokensText } from "./core/span-model";
import { navigate } from "./nav";
import { client } from "./sdk";
import { LogRec, LogRow } from "./logs";
import { MiniLabel, ErrorBanner, CopyButton, Segmented } from "./atoms";

export { CopyButton };

function Fact({ label, children }: { label: string; children: any }) {
  if (children == null || children === "" || children === false) return null;
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="truncate text-sm text-foreground">{children}</div>
    </div>
  );
}

// Cost and tokens per agent (#447): the turn's own loop and each top-level
// delegation, plus the whole run. Rendered only when the turn delegated.
export function AgentBreakdownTable({ b }: { b: AgentBreakdown }) {
  const cost = (v: number | null) => (v != null ? <span className="otel-c-cost">{fmtCostExact(v)}</span> : <span className="text-muted-foreground">—</span>);
  const num = (v: number | null, fmt: (n: number) => string | null) => (v != null ? fmt(v) : <span className="text-muted-foreground">—</span>);
  return (
    <div className="space-y-1" data-testid="agent-breakdown">
      <div
        className="text-[10px] uppercase tracking-wide text-muted-foreground"
        title="the turn's own calls, then each delegation's whole subtree (a nested orchestrator's children are inside its row)"
      >
        by agent
      </div>
      <table className="otel-md-table">
        <thead>
          <tr>
            <th>agent</th>
            <th>model</th>
            <th>tokens</th>
            <th>API calls</th>
            <th>cost</th>
          </tr>
        </thead>
        <tbody>
          {b.rows.map((r, i) => (
            <tr key={i}>
              <td className={r.error ? "otel-tone-bad" : ""}>{r.main ? "main" : <span className="font-mono">{r.label}</span>}</td>
              <td className="font-mono">{r.model || <span className="text-muted-foreground">—</span>}</td>
              <td className="tabular-nums">{num(r.tokens, fmtTokens)}</td>
              <td className="tabular-nums">{num(r.calls, fmtInt)}</td>
              <td className="tabular-nums">{cost(r.cost)}</td>
            </tr>
          ))}
          <tr>
            <td>whole run</td>
            <td />
            <td className="tabular-nums">{num(b.total.tokens, fmtTokens)}</td>
            <td className="tabular-nums">{num(b.total.calls, fmtInt)}</td>
            <td className="tabular-nums" title={b.total.cost == null ? "an amount only when every row is priced" : undefined}>
              {cost(b.total.cost)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// Header for both sources: the root span's attributes carry the turn totals,
// with the model calls as the one fallback (lib.headerFacts).
export function TraceHeader({
  title,
  traceId,
  service,
  durationMs,
  rootAttrs,
  spans,
  error,
  partial,
  truncated,
  spanCount,
  uiUrl,
  uiLabel,
  source,
  onBack,
}: {
  title: string;
  traceId: string;
  service?: string | null;
  durationMs: number;
  rootAttrs: Record<string, any>;
  spans?: NamedAttrs[];
  error?: boolean;
  partial?: boolean;
  truncated?: boolean;
  spanCount?: number | null;
  uiUrl?: string | null;
  uiLabel?: string | null;
  source: string;
  onBack: () => void;
}) {
  const f: HeaderFacts = headerFacts(rootAttrs, spans || []);
  const breakdown = useMemo(() => agentBreakdown(rootAttrs, spans || []), [rootAttrs, spans]);
  const tokens = turnTokensText(f);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-semibold uppercase tracking-tight">{title}</span>
            {error ? (
              <Badge variant="destructive" className="text-[10px]">
                error
              </Badge>
            ) : null}
            {partial ? (
              <Badge variant="secondary" className="text-[10px]" title="the root span has not finished yet; totals are provisional">
                in progress
              </Badge>
            ) : null}
            {truncated ? (
              <Badge variant="secondary" className="text-[10px]" title={`the backend returned the first spans only${spanCount ? ` of ${spanCount}` : ""}`}>
                truncated
              </Badge>
            ) : null}
            {f.platform ? (
              <Badge variant="secondary" className="text-[10px]">
                {f.platform}
              </Badge>
            ) : null}
            {f.turn != null ? (
              <Badge variant="secondary" className="text-[10px]">
                turn {f.turn}
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {service ? <span>{service}</span> : null}
            <span className="font-mono">{traceId}</span>
            <CopyButton text={traceId} label="copy id" />
            {uiUrl ? (
              <a className="otel-link" href={uiUrl} target="_blank" rel="noreferrer">
                open in {uiLabel || "backend"} ↗
              </a>
            ) : null}
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          ← Back
        </Button>
      </div>
      <div className="otel-facts-grid">
        <Fact label="duration">{fmtDurationMs(durationMs)}</Fact>
        <Fact label="model">
          {f.requestModel ? <span className="font-mono">{f.requestModel}</span> : null}
          {f.responseModel ? (
            <span className="ml-1 text-xs text-muted-foreground" title="the model named in the response, when it differs from the request">
              (served: {f.responseModel})
            </span>
          ) : null}
        </Fact>
        <Fact label={breakdown ? "tokens (main)" : "tokens"}>{tokens}</Fact>
        <Fact label={breakdown ? "cost (main)" : "cost"}>
          {f.cost != null ? <span className="otel-c-cost">{fmtCostExact(f.cost)}</span> : <span className="text-muted-foreground">no pricing data</span>}
        </Fact>
        <Fact label="tools">{f.tools.length ? f.tools.join(", ") : null}</Fact>
        <Fact label="outcome">{outcomeText(f)}</Fact>
        <Fact label="session">
          {f.session ? (
            <button
              type="button"
              className="otel-link font-mono"
              title="show this session's turns"
              onClick={() => navigate({ tab: "traces", source, view: "sessions", session: String(f.session), trace: "" })}
            >
              {f.session}
            </button>
          ) : null}
        </Fact>
      </div>
      {breakdown ? <AgentBreakdownTable b={breakdown} /> : null}
    </div>
  );
}

function Block({ label, children }: { label: string; children: any }) {
  if (children == null) return null;
  return (
    <div className="space-y-1">
      <MiniLabel>{label}</MiniLabel>
      {children}
    </div>
  );
}

/** The session link of a value that names a session. */
const sessionLink = (source: string) => (id: string) => navigate({ tab: "traces", source, view: "sessions", session: id, trace: "" });

/** One block of a span summary (core/span-model.ts), drawn with the dashboard's components. */
function SummaryBlockView({ b, source }: { b: SummaryBlock; source?: string }) {
  switch (b.t) {
    case "badges":
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {b.items.map((x, i) =>
            x.note ? (
              <span key={i} className="text-muted-foreground">
                {x.text}
              </span>
            ) : (
              <Badge key={i} variant={x.tone === "bad" ? "destructive" : "secondary"} className={cn(x.mono && "font-mono", "text-[10px]")} title={x.hint}>
                {x.text}
              </Badge>
            )
          )}
        </div>
      );
    case "facts":
      return <Facts items={b.items} />;
    case "error":
      return <ValueView attrKey={b.key} value={b.value} label={b.label} />;
    case "value":
      return <ValueView attrKey={b.key} value={b.value} label={b.label} onSessionClick={b.links && source ? sessionLink(source) : undefined} />;
    case "tools": {
      const tools = b.tools;
      return (
        <Block label={b.label}>
          <dl className="otel-attr-table otel-kv-table text-xs">
            {tools.tools.length ? (
              <>
                <dt>used</dt>
                <dd className="min-w-0 break-words">
                  <Chips items={tools.tools} mono />
                </dd>
              </>
            ) : null}
            {tools.outcomes.length ? (
              <>
                <dt>outcomes</dt>
                <dd className="flex min-w-0 flex-wrap gap-1">
                  {tools.outcomes.map((o) => (
                    <StatusBadge key={o} value={o} />
                  ))}
                </dd>
              </>
            ) : null}
            {tools.commands.map((c, i) => (
              <React.Fragment key={`c${i}`}>
                <dt>command</dt>
                <dd className="min-w-0 break-words">
                  <code className="otel-code">{c}</code>
                </dd>
              </React.Fragment>
            ))}
            {tools.targets.map((t, i) => (
              <React.Fragment key={`t${i}`}>
                <dt>target</dt>
                <dd className="min-w-0 break-words font-mono text-muted-foreground">{t}</dd>
              </React.Fragment>
            ))}
          </dl>
        </Block>
      );
    }
    case "chips":
      return (
        <Block label={b.label}>
          <Chips items={b.items} mono={b.mono} />
        </Block>
      );
  }
}

// What a person wants first for each kind of span (core/span-model.ts decides
// which facts and values, for both UIs); the attribute table stays below,
// collapsed.
export function SpanSummary({ span, source }: { span: TreeSpan; source?: string }) {
  const { blocks } = spanSummary(span);
  return (
    <div className="space-y-2">
      {blocks.map((b, i) => (
        <SummaryBlockView key={i} b={b} source={source} />
      ))}
    </div>
  );
}

export function AttrGroups({ attrs, source }: { attrs: Record<string, any>; source?: string }) {
  const groups = groupAttrs(attrs || {});
  if (!groups.length) return <div className="text-xs text-muted-foreground">(no attributes)</div>;
  const onSession = source ? sessionLink(source) : undefined;
  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={g.prefix}>
          <MiniLabel>{g.prefix}</MiniLabel>
          <dl className="otel-attr-table text-xs">
            {g.entries.map((e) => (
              <React.Fragment key={e.key}>
                <dt className="text-muted-foreground" title={e.aliases.length ? `also: ${e.aliases.join(", ")}` : ""}>
                  {e.key}
                  {e.aliases.length ? <span className="ml-1 text-[10px] text-muted-foreground/60">+{e.aliases.length}</span> : null}
                </dt>
                <dd className="min-w-0 break-words text-foreground">
                  {SUMMARY_CONTENT_KEYS.has(e.key) ? (
                    <details className="otel-details">
                      <summary className="cursor-pointer text-[11px] text-muted-foreground">{fmtCount(String(e.value).length)} chars</summary>
                      <div className="mt-1">
                        <ValueView attrKey={e.key} value={e.value} />
                      </div>
                    </details>
                  ) : (
                    <ValueView attrKey={e.key} value={e.value} onSessionClick={onSession} />
                  )}
                </dd>
              </React.Fragment>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

// Spans | Logs | Raw under a trace. The Logs sub-tab asks for the trace's own
// window (plus a margin) instead of a year (#283), and its rows carry the same
// actions as the Logs tab.
export function TraceTabs({
  traceId,
  source,
  logsAvailable,
  spans,
  raw,
  windowNs,
}: {
  traceId: string;
  source: string;
  logsAvailable: boolean;
  spans: any;
  raw: any;
  windowNs?: [number, number];
}) {
  const [tab, setTab] = useState<"spans" | "logs" | "raw">("spans");
  const [logs, setLogs] = useState<LogRec[] | null>(null);
  const [openLog, setOpenLog] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (tab !== "logs" || logs !== null) return;
    client
      .traceLogs(source, traceId, windowNs)
      .then(setLogs)
      .catch((e: unknown) => {
        setError(e);
        setLogs([]);
      });
  }, [tab, logs, source, traceId, windowNs]);
  const rawText = useMemo(() => (tab === "raw" ? JSON.stringify(raw, null, 2) : ""), [raw, tab]);
  const actions = {
    onTrace: () => undefined,
    onSession: (id: string) => navigate({ tab: "logs", source, session: id, trace: "", lookback: "168" }),
    onEvent: (name: string) => navigate({ tab: "logs", source, trace: traceId, session: "", event: name, events: "1", lookback: "720" }),
    onContext: (l: LogRec) => navigate({ tab: "logs", source, trace: "", session: "", center: String(l.time_unix_nano || ""), lookback: "720" }),
  };
  return (
    <div className="space-y-3">
      <Segmented
        value={tab}
        onChange={setTab}
        label="trace detail view"
        options={[{ id: "spans", label: "Spans" }, ...(logsAvailable ? [{ id: "logs" as const, label: "Logs" }] : []), { id: "raw", label: "Raw" }]}
      />
      {tab === "spans" ? spans : null}
      {tab === "logs" ? (
        error ? (
          <ErrorBanner error={error} prefix="Logs" />
        ) : logs === null ? (
          <div className="text-xs text-muted-foreground">Loading…</div>
        ) : logs.length === 0 ? (
          <div className="border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">No log lines carry this trace id.</div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {logs.length} line{logs.length === 1 ? "" : "s"} carry this trace id · click a line for its attributes
              </span>
              <button
                type="button"
                className="otel-link"
                title="open the Logs tab filtered to this trace"
                onClick={() => navigate({ tab: "logs", source, trace: traceId, session: "", lookback: "720" })}
              >
                open in Logs tab →
              </button>
            </div>
            <div className="otel-card-bg overflow-hidden border border-border font-mono text-xs">
              {logs.map((l, i) => {
                const k = String(l.seq ?? i);
                return <LogRow key={k} l={l} absolute expanded={openLog === k} onToggle={() => setOpenLog(openLog === k ? null : k)} actions={actions} />;
              })}
            </div>
          </div>
        )
      ) : null}
      {tab === "raw" ? (
        <div className="space-y-1">
          <div className="flex justify-end">
            <CopyButton text={rawText} label="copy JSON" />
          </div>
          <pre className="otel-pre otel-raw">{rawText}</pre>
        </div>
      ) : null}
    </div>
  );
}

export const kindColor = (name: string, attrs?: Record<string, any>) => KIND_COLOR[kindOf(name, attrs)];
export const toneClass = (bad: boolean) => cn(bad ? "otel-tone-bad" : "");
