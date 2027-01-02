// A conversation as the model saw it: one block per message with its role,
// prose as markdown, tool calls with their arguments, tool results split into
// their output and the remaining fields. Which part reads how is decided in
// core/values.ts, the same rules the dashboard follows.
import * as React from "react";

import {
  SYSTEM_CLAMP_CHARS,
  fmtCount,
  imageView,
  messageText,
  messageTextView,
  roleLabel,
  toolResultView,
  type Message,
  type ToolCall,
} from "../../core/values";

import { JsonTree, TextBlock } from "./json";
import { Markdown } from "./markdown";
import { LongText } from "./text";

/** A tool's result: its output as text, then the other fields as a tree. */
export function ToolResult({ raw }: { raw: unknown }) {
  const v = toolResultView(raw);
  if (v.t === "list") return <JsonTree value={v.value} />;
  if (v.t === "fields") {
    return (
      <div className="ho-v-stack">
        {v.output != null ? <TextBlock text={v.output} /> : null}
        {v.rest ? <JsonTree value={v.rest} /> : null}
      </div>
    );
  }
  return <TextBlock text={v.text} />;
}

export function ToolCallView({ call }: { call: ToolCall }) {
  const args = call.args;
  return (
    <div className="ho-v-call">
      <div className="ho-v-call-head">
        <span className="ho-v-chip ho-mono">{call.name}</span>
        {call.id ? <span className="ho-mono ho-muted">{call.id}</span> : null}
      </div>
      {args && typeof args === "object" ? <JsonTree value={args} openDepth={2} /> : args != null ? <pre className="ho-v-pre">{String(args)}</pre> : null}
    </div>
  );
}

export function ToolCalls({ calls }: { calls: ToolCall[] }) {
  return (
    <div className="ho-v-stack">
      {calls.map((c, i) => (
        <ToolCallView key={c.id || i} call={c} />
      ))}
    </div>
  );
}

/** An image the model was sent, drawn from the bytes in the message. */
function ImagePart({ src }: { src: string }) {
  const v = imageView(src);
  const [broken, setBroken] = React.useState(false);
  return (
    <figure className="ho-v-image">
      {v.src && !broken ? <img src={v.src} alt="What the model was sent" onError={() => setBroken(true)} /> : null}
      <figcaption className="ho-muted">{broken ? "An image that cannot be drawn" : v.note}</figcaption>
    </figure>
  );
}

function MessageView({ m }: { m: Message }) {
  const role = m.role.toLowerCase();
  const text = messageText(m);
  const [open, setOpen] = React.useState(false);
  // A long system prompt would push the conversation out of view: it starts folded.
  const folded = (role === "system" || role === "developer") && !open && text.length > SYSTEM_CLAMP_CHARS;
  return (
    <div className="ho-msg" data-role={role}>
      <div className="ho-msg-head">
        <span className="ho-msg-role">{roleLabel(role)}</span>
        {m.name ? <span className="ho-mono ho-muted">{m.name}</span> : null}
        {m.toolCallId ? <span className="ho-mono ho-muted">answers {m.toolCallId}</span> : null}
        {folded ? (
          <button type="button" className="ho-link" onClick={() => setOpen(true)}>
            Show all ({fmtCount(text.length)} chars)
          </button>
        ) : null}
      </div>
      {m.parts.map((p, j) => {
        if (p.type === "text") {
          const body = folded ? `${p.text.slice(0, SYSTEM_CLAMP_CHARS)} …` : p.text;
          const view = messageTextView(role, body);
          if (view === "tool_result") return <ToolResult key={j} raw={body} />;
          return view === "markdown" ? <Markdown key={j} text={body} /> : <LongText key={j} text={body} />;
        }
        if (p.type === "tool_call") return <ToolCallView key={j} call={p} />;
        if (p.type === "image") return <ImagePart key={j} src={p.src} />;
        return (
          <div key={j} className="ho-v-stack">
            <span className="ho-v-chip">{p.label}</span>
            <JsonTree value={p.value} />
          </div>
        );
      })}
    </div>
  );
}

export function Chat({ messages }: { messages: Message[] }) {
  return (
    <div className="ho-chat">
      {messages.map((m, i) => (
        <MessageView key={i} m={m} />
      ))}
    </div>
  );
}
