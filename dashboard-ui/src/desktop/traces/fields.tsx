// The pieces of the trace search's controls: a text field that searches
// after a pause instead of on every key, and a labelled field that says how
// the selected source treats it (filtered after the fact, or ignored).
import * as React from "react";
import { Input, Tip, cn } from "@hermes/plugin-sdk";

import type { fieldSupport } from "../../core/params";

export type Support = ReturnType<typeof fieldSupport>;

const SUPPORT_NOTE: Partial<Record<Support, string>> = {
  client: "Applied after the backend answers, so a page can come back short.",
  none: "This source ignores this field.",
};

export const ignored = (support: Support) => support === "none";

/**
 * A text field's own copy of its value: typing does not search on every key.
 * The value is handed on after a pause, on Enter, or when the field loses focus.
 */
export function useDraft(value: string, commit: (v: string) => void, delay = 400) {
  const [draft, setDraft] = React.useState(value);
  const [seen, setSeen] = React.useState(value);
  // A change from outside (a chip removed, Clear) replaces what was typed.
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const commitRef = React.useRef(commit);
  commitRef.current = commit;
  React.useEffect(() => {
    if (draft === value) return;
    const t = setTimeout(() => commitRef.current(draft), delay);
    return () => clearTimeout(t);
  }, [draft, value, delay]);
  const flush = () => {
    if (draft !== value) commit(draft);
  };
  return { draft, setDraft, flush };
}

/** A label over a control, with the source's support for the field beside it. */
export function Field({ label, support, children }: { label: string; support: Support; children: React.ReactNode }) {
  return (
    <label className={cn("ho-tf-field", ignored(support) && "ho-tf-off")}>
      <span className="ho-tf-label">
        {label}
        {support === "client" ? <span className="ho-tf-note">after fetch</span> : support === "none" ? <span className="ho-tf-note">ignored</span> : null}
      </span>
      {children}
    </label>
  );
}

export function TextField({
  value,
  onCommit,
  placeholder,
  label,
  type = "text",
  disabled,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder: string;
  label: string;
  type?: string;
  disabled?: boolean;
}) {
  const { draft, setDraft, flush } = useDraft(value, onCommit);
  return (
    <Input
      size="xs"
      type={type}
      min={type === "number" ? 0 : undefined}
      value={draft}
      placeholder={placeholder}
      aria-label={label}
      disabled={disabled}
      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (e.key === "Enter") flush();
      }}
      onBlur={flush}
    />
  );
}

/** Wraps a control in a tip naming how the source treats the field, when that is worth saying. */
export function SupportTip({ support, children }: { support: Support; children: React.ReactElement }) {
  return <Tip label={SUPPORT_NOTE[support]}>{children}</Tip>;
}
