// The top of the inspector: which trace this is and how it went, the actions
// on it, then the turn's figures (core/lib.ts `headerFacts`, the same reading
// as the dashboard's header) and, when the turn delegated, cost and tokens per
// agent.
import * as React from "react";
import { Badge, Codicon, useValue } from "@hermes/plugin-sdk";

import { agentBreakdown, fmtCostExact, fmtDurationMs, fmtInt, fmtTokens, headerFacts, type AgentBreakdown } from "../../core/lib";
import { outcomeText, turnTokensText } from "../../core/span-model";
import { traceState, traceSummaryText, type TraceDetail } from "../../core/trace-detail";

import { copyText, notify, openExternal } from "../host";
import { $fullScreen, $layout, revealSession, setLayout, showLogsFor } from "../state";
import { Facts, IconButton, Id, StateDot, useNarrow } from "../ui";

const STATE_LABEL = { running: "in progress", error: "error", ok: "ok" } as const;

const dash = <span className="ho-muted">—</span>;

function AgentTable({ b }: { b: AgentBreakdown }) {
  const num = (v: number | null, fmt: (n: number) => string | null) => (v != null ? fmt(v) : dash);
  return (
    <table className="ho-insp-table" aria-label="Cost and tokens by agent">
      <thead>
        <tr>
          <th>agent</th>
          <th>model</th>
          <th className="ho-num">tokens</th>
          <th className="ho-num">API calls</th>
          <th className="ho-num">cost</th>
        </tr>
      </thead>
      <tbody>
        {b.rows.map((r, i) => (
          <tr key={i}>
            <td className={r.error ? "ho-tone-bad" : undefined}>{r.main ? "main" : <span className="ho-mono">{r.label}</span>}</td>
            <td className="ho-mono">{r.model || dash}</td>
            <td className="ho-num">{num(r.tokens, fmtTokens)}</td>
            <td className="ho-num">{num(r.calls, fmtInt)}</td>
            <td className="ho-num">{num(r.cost, fmtCostExact)}</td>
          </tr>
        ))}
        <tr className="ho-insp-total">
          <td>whole run</td>
          <td />
          <td className="ho-num">{num(b.total.tokens, fmtTokens)}</td>
          <td className="ho-num">{num(b.total.calls, fmtInt)}</td>
          {/* An amount only when every row is priced, never a partial sum. */}
          <td className="ho-num">{num(b.total.cost, fmtCostExact)}</td>
        </tr>
      </tbody>
    </table>
  );
}

export function InspectorHeader({
  detail,
  uiLabel,
  onClose,
  onWatch,
}: {
  detail: TraceDetail;
  uiLabel: string | null;
  onClose: () => void;
  /** Put the turn in the theater; absent for a source the theater cannot read. */
  onWatch?: () => void;
}) {
  const f = React.useMemo(() => headerFacts(detail.rootAttrs, detail.named), [detail.rootAttrs, detail.named]);
  const breakdown = React.useMemo(() => agentBreakdown(detail.rootAttrs, detail.named), [detail.rootAttrs, detail.named]);
  const state = traceState(detail);
  const { turnFacts, listHidden } = useValue($layout);
  const narrow = useNarrow();
  const full = useValue($fullScreen);
  // One line of the turn while its figures are folded away: model, tokens, how it ended.
  const brief = [f.requestModel, turnTokensText(f), outcomeText(f)].filter(Boolean).join(" · ");
  const copySummary = () => {
    copyText(traceSummaryText(detail));
    notify("Trace summary copied", "success");
  };
  return (
    <header className="ho-insp-head">
      <div className="ho-insp-title-row">
        {narrow || full ? null : (
          <IconButton
            codicon={listHidden ? "layout-sidebar-left-off" : "layout-sidebar-left"}
            label={listHidden ? "Show the list" : "Hide the list"}
            onClick={() => setLayout({ listHidden: !listHidden })}
          />
        )}
        <StateDot state={state} label={STATE_LABEL[state]} />
        <h2 className="ho-insp-title">{detail.title}</h2>
        <span className={state === "error" ? "ho-tone-bad" : "ho-muted"}>{STATE_LABEL[state]}</span>
        <span className="ho-num">{fmtDurationMs(detail.durationMs)}</span>
        <Id value={detail.traceId} label="Copy trace id" />
        <span className="ho-spacer" />
        {onWatch ? <IconButton codicon="play-circle" label={detail.partial ? "Watch in the theater" : "Replay in the theater"} onClick={onWatch} /> : null}
        {detail.uiUrl ? <IconButton codicon="link-external" label={`Open in ${uiLabel || "the backend"}`} onClick={() => openExternal(detail.uiUrl!)} /> : null}
        <IconButton codicon="output" label="Show this trace's logs" onClick={() => showLogsFor({ traceId: detail.traceId })} />
        <IconButton codicon="copy" label="Copy a summary of this trace" onClick={copySummary} />
        {narrow ? null : (
          <IconButton
            codicon={full ? "screen-normal" : "screen-full"}
            label={full ? "Leave full screen (Esc)" : "Full screen"}
            active={full}
            onClick={() => $fullScreen.set(!full)}
          />
        )}
        <IconButton codicon="close" label="Close" onClick={onClose} />
      </div>
      {detail.partial ? <p className="ho-insp-notice">In progress: the root span has not finished, so the figures are provisional.</p> : null}
      {detail.truncated ? (
        <p className="ho-insp-notice">Truncated: the backend returned only the first spans{detail.spanCount ? ` of ${fmtInt(detail.spanCount)}` : ""}.</p>
      ) : null}
      <button type="button" className="ho-insp-more" aria-expanded={turnFacts} onClick={() => setLayout({ turnFacts: !turnFacts })}>
        <Codicon name={turnFacts ? "chevron-down" : "chevron-right"} />
        <span className="ho-insp-more-label">{turnFacts ? "Turn details" : "Turn details:"}</span>
        {turnFacts ? null : <span className="ho-insp-brief ho-mono">{brief || "open for the figures"}</span>}
      </button>
      {turnFacts ? (
        <Facts
          items={[
            {
              label: "model",
              value: f.requestModel ? (
                <span className="ho-mono">
                  {f.requestModel}
                  {f.responseModel ? <span className="ho-muted"> (served: {f.responseModel})</span> : null}
                </span>
              ) : null,
            },
            { label: breakdown ? "tokens (main)" : "tokens", value: turnTokensText(f) },
            {
              label: breakdown ? "cost (main)" : "cost",
              value: f.cost != null ? fmtCostExact(f.cost) : f.costUnknown ? <span className="ho-muted">no pricing data</span> : null,
            },
            { label: "tools", value: f.tools.length ? f.tools.join(", ") : null },
            { label: "images", value: f.images ? fmtInt(f.images) : null },
            { label: "outcome", value: outcomeText(f) },
            {
              label: "session",
              value: f.session ? (
                <button type="button" className="ho-link ho-mono ho-insp-session" title={String(f.session)} onClick={() => revealSession(String(f.session))}>
                  {String(f.session)}
                </button>
              ) : null,
            },
            { label: "turn", value: f.turn != null ? fmtInt(f.turn) : null },
            {
              label: "platform",
              value: f.platform ? (
                <Badge variant="muted" size="xs">
                  {f.platform}
                </Badge>
              ) : null,
            },
            { label: "service", value: detail.service && detail.service !== "hermes" ? detail.service : null },
            { label: "spans", value: detail.spanCount != null ? fmtInt(detail.spanCount) : null },
          ]}
        />
      ) : null}
      {turnFacts && breakdown ? <AgentTable b={breakdown} /> : null}
    </header>
  );
}
