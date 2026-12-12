// One log record in full, opened inline under its line: exact time, ids,
// where it was written and how it was tied to its turn, the whole message,
// its attributes grouped by namespace, and the stack trace of an exception.
import * as React from "react";
import { Button, CopyButton, Tip } from "@hermes/plugin-sdk";

import { fmtAbsTime } from "../../core/lib";
import { attributionHint, codeLocation, groupLogAttributes, isRichLogValue, type LogRec } from "../../core/logs-lib";

import { revealSession } from "../state";
import { Id } from "../ui";
import { LogLinesContext } from "./options";

function showValue(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function Attributes({ attrs }: { attrs: Record<string, unknown> }) {
  const { groups } = groupLogAttributes(attrs, { resource: true });
  if (!groups.length) return <div className="ho-muted">No attributes on this record.</div>;
  return (
    <div className="ho-log-groups">
      {groups.map((g) => (
        <section key={g.label} className="ho-log-group">
          <h3 className="ho-log-group-title">{g.label}</h3>
          <dl className="ho-log-kv">
            {g.entries.map(([k, v]) => (
              <div key={k} className="ho-log-kv-row">
                <dt>{k}</dt>
                <dd>{isRichLogValue(k, v) ? <pre className="ho-log-pre">{showValue(v)}</pre> : showValue(v)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

export function LineDetail({ line, onOpenTrace }: { line: LogRec; onOpenTrace?: (traceId: string) => void }) {
  const options = React.useContext(LogLinesContext);
  const attrs = (line.attributes || {}) as Record<string, unknown>;
  const { stacktrace } = groupLogAttributes(attrs);
  const where = codeLocation(attrs);
  const hint = attributionHint(attrs);
  const ns = line.time_unix_nano || 0;
  const session = line.session_id ? String(line.session_id) : "";
  const traceId = line.trace_id ? String(line.trace_id) : "";
  return (
    <div className="ho-log-detail">
      <dl className="ho-log-facts">
        {ns ? (
          <div>
            <dt>Time</dt>
            <dd>
              {fmtAbsTime(ns)} <span className="ho-mono ho-muted">{String(ns)} ns</span>
            </dd>
          </div>
        ) : null}
        {line.logger ? (
          <div>
            <dt>Logger</dt>
            <dd className="ho-mono">{line.logger}</dd>
          </div>
        ) : null}
        {line.event_name ? (
          <div>
            <dt>Event</dt>
            <dd className="ho-mono">{line.event_name}</dd>
          </div>
        ) : null}
        {line.severity_number != null ? (
          <div>
            <dt>Severity</dt>
            <dd className="ho-num">{line.severity_number}</dd>
          </div>
        ) : null}
        {where ? (
          <div>
            <dt>Written at</dt>
            <dd className="ho-mono">{where}</dd>
          </div>
        ) : null}
        {hint ? (
          <div>
            <dt>Attributed by</dt>
            <dd>
              <Tip label={hint.title}>
                <span>{hint.text}</span>
              </Tip>
            </dd>
          </div>
        ) : null}
        {session ? (
          <div>
            <dt>Session</dt>
            <dd>
              <Id value={session} chars={16} label="Copy session id" />
            </dd>
          </div>
        ) : null}
        {traceId ? (
          <div>
            <dt>Trace</dt>
            <dd>
              <Id value={traceId} chars={16} label="Copy trace id" />
            </dd>
          </div>
        ) : null}
        {line.span_id ? (
          <div>
            <dt>Span</dt>
            <dd>
              <Id value={String(line.span_id)} chars={16} label="Copy span id" />
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="ho-log-actions">
        {traceId && onOpenTrace ? (
          <Button variant="secondary" size="xs" onClick={() => onOpenTrace(traceId)}>
            Open trace
          </Button>
        ) : null}
        {session ? (
          <Button variant="secondary" size="xs" onClick={() => revealSession(session)}>
            Open session
          </Button>
        ) : null}
        {session && options.onSessionLines ? (
          <Button variant="ghost" size="xs" onClick={() => options.onSessionLines?.(session)}>
            Lines of this session
          </Button>
        ) : null}
        {ns && options.onContext ? (
          <Button variant="ghost" size="xs" onClick={() => options.onContext?.(line)}>
            Lines around this one
          </Button>
        ) : null}
        {line.event_name && options.onEvent ? (
          <Button variant="ghost" size="xs" onClick={() => options.onEvent?.(String(line.event_name))}>
            Only this event
          </Button>
        ) : null}
        <span className="ho-spacer" />
        {line.body ? <CopyButton text={line.body} appearance="button" buttonSize="xs" label="Copy message" showLabel /> : null}
        <CopyButton text={JSON.stringify(line, null, 2)} appearance="button" buttonSize="xs" label="Copy JSON" showLabel />
      </div>
      {line.body ? <pre className="ho-log-pre ho-log-body">{line.body}</pre> : null}
      <Attributes attrs={attrs} />
      {stacktrace ? <pre className="ho-log-pre ho-log-stack">{stacktrace}</pre> : null}
    </div>
  );
}
