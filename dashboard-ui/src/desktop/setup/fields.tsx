// The plugin's general options, one row per setting: its key and the variable
// that overrides it, what it does, its effective value, where that value came
// from, and why when it is not what the file says.
import * as React from "react";
import { cn } from "@hermes/plugin-sdk";

import { defaultHint, displayValue, sourceNote, type SettingField } from "../../core/settings-lib";

import { Description, Origin } from "./text";

function Value({ f }: { f: SettingField }) {
  if (f.value == null) return <span className="ho-muted">unset</span>;
  if (f.kind === "map") {
    const entries = Object.entries(f.value as Record<string, unknown>);
    if (!entries.length) return <span className="ho-muted">empty</span>;
    return (
      <span className="ho-field-map">
        {entries.map(([k, v]) => (
          <span key={k} className="ho-mono">
            <span className="ho-muted">{k}:</span> {String(v)}
          </span>
        ))}
      </span>
    );
  }
  if (f.kind !== "bool") return <span className="ho-mono">{displayValue(f)}</span>;
  return <span className={f.value ? "ho-field-on" : undefined}>{displayValue(f)}</span>;
}

export function FieldRow({ f }: { f: SettingField }) {
  const note = sourceNote(f);
  const hint = defaultHint(f);
  const flagged = f.env_invalid || f.file_invalid;
  return (
    <div className="ho-field" id={`ho-field-${f.key}`}>
      <div className="ho-field-name">
        <span className="ho-mono ho-field-key">{f.key}</span>
        <span className="ho-field-env">{f.env_var ? <span className="ho-mono">{f.env_var}</span> : "yaml only"}</span>
        <div className="ho-field-desc">
          <Description text={f.description} />
        </div>
      </div>
      <div className="ho-field-value">
        <div className="ho-field-line">
          <Value f={f} />
          <Origin source={f.source} />
        </div>
        {hint ? <div className="ho-field-note">{hint}</div> : null}
        {note ? <div className={cn("ho-field-note", flagged && "ho-tone-warn")}>{note}</div> : null}
      </div>
    </div>
  );
}

export function FieldList({ fields }: { fields: SettingField[] }) {
  return (
    <div className="ho-fields">
      {fields.map((f) => (
        <FieldRow key={f.key} f={f} />
      ))}
    </div>
  );
}
