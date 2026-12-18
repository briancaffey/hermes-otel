// One selector for every tab: the local store plus each configured backend that
// can serve what the tab shows (#177); 2.0: only readable destinations, with a
// small mode badge on those that are not read_write. The host's Select ignores `disabled` and
// `title` on an option and reads only a plain-string label (sdk.ts), so an
// entry the tab cannot use is not an option; it is listed next to the
// selector with the reason instead.
import { React, Select, SelectOption, cn } from "./sdk";
import { LOCAL, SourceStatus, Need } from "./source";
import { unusableReason, readableSources, sourceLabel } from "./core/sources";
export { unusableReason };
import { IconZap, IconDatabase } from "./icons";

export function SourceSelect({
  source,
  onChange,
  status,
  need,
  className,
}: {
  source: string;
  onChange: (s: string) => void;
  status: SourceStatus | null;
  need: Need;
  className?: string;
}) {
  const { local, usable, unusable } = readableSources(status, need);
  const isLocal = source === LOCAL;
  return (
    <div className={cn("inline-flex flex-wrap items-center gap-2", className)}>
      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground" htmlFor="otel-source">
        {isLocal ? <IconZap size={12} className="otel-c-agent" /> : <IconDatabase size={12} />}
        source
      </label>
      <Select id="otel-source" value={source} onValueChange={onChange} className="otel-w-56 h-8" aria-label="source">
        {local || isLocal ? <SelectOption value={LOCAL}>{local ? "Local store" : "Local store (not readable)"}</SelectOption> : null}
        {usable.map((b) => (
          <SelectOption key={b.name} value={b.name}>
            {sourceLabel(b)}
          </SelectOption>
        ))}
      </Select>
      {unusable.length ? (
        <span className="text-[11px] text-muted-foreground" title={unusable.map((b) => `${b.name}: ${unusableReason(b, need)}`).join("\n")}>
          {unusable.length} backend{unusable.length === 1 ? "" : "s"} cannot serve this tab
        </span>
      ) : null}
    </div>
  );
}
