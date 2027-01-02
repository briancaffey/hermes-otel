// Stands in for `@hermes/plugin-sdk` under vitest (vitest.config.ts aliases
// the module to this file). Hermes Desktop provides the real one at runtime;
// here each UI-kit component is the plain element it wraps, stores are a
// minimal atom, and `useQuery` runs the query function once per key.
//
// Tests drive the plugin's routes by setting `rest` (see desktop-harness.ts).
import * as React from "react";

type Listener<T> = (value: T) => void;

export function atom<T>(initial: T) {
  let value = initial;
  const listeners = new Set<Listener<T>>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      listeners.forEach((l) => l(value));
    },
    listen(l: Listener<T>) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    subscribe(l: Listener<T>) {
      l(value);
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export function computed<T>(stores: any, fn: (...values: any[]) => T) {
  const list = Array.isArray(stores) ? stores : [stores];
  const read = () => fn(...list.map((s: any) => s.get()));
  return {
    get: read,
    listen: (l: Listener<T>) => {
      const stops = list.map((s: any) => s.listen(() => l(read())));
      return () => stops.forEach((stop: () => void) => stop());
    },
    subscribe(l: Listener<T>) {
      l(read());
      return this.listen(l);
    },
  };
}

export function useValue<T>(store: { get(): T; listen(l: Listener<T>): () => void }): T {
  return React.useSyncExternalStore(
    (notify) => store.listen(() => notify()),
    () => store.get()
  );
}

// ── queries ────────────────────────────────────────────────────────────────

const refetchers = new Set<() => void>();
export const queryClient = {
  async invalidateQueries() {
    refetchers.forEach((r) => r());
  },
};

export function useQuery<T>(options: {
  queryKey: readonly unknown[];
  queryFn: () => Promise<T>;
  enabled?: boolean;
  placeholderData?: (previous: T | undefined) => T | undefined;
}) {
  const key = JSON.stringify(options.queryKey);
  const enabled = options.enabled !== false;
  const [state, setState] = React.useState<{ key: string; data: T | undefined; error: unknown; done: boolean }>({
    key,
    data: undefined,
    error: null,
    done: false,
  });
  const fn = React.useRef(options.queryFn);
  fn.current = options.queryFn;
  const run = React.useCallback(() => {
    if (!enabled) return Promise.resolve();
    return fn.current().then(
      (data) => setState({ key, data, error: null, done: true }),
      (error) => setState((s) => ({ key, data: s.key === key ? s.data : undefined, error, done: true }))
    );
  }, [key, enabled]);
  React.useEffect(() => {
    void run();
    refetchers.add(run);
    return () => {
      refetchers.delete(run);
    };
  }, [run]);
  const current = state.key === key;
  const data = current ? state.data : options.placeholderData ? options.placeholderData(state.data) : undefined;
  const loading = enabled && !(current && state.done);
  return {
    data,
    error: current ? state.error : null,
    isLoading: loading && data === undefined,
    isFetching: loading,
    isError: current && !!state.error,
    refetch: run,
    dataUpdatedAt: 0,
  };
}

// ── host ───────────────────────────────────────────────────────────────────

export const host: any = {
  navigate: (_path: string) => undefined,
  notify: (_input: unknown) => undefined,
  // Tests assign `host.agents` a roster; absent, the picker says Desktop lists none.
  agents: undefined as undefined | (() => Promise<unknown>),
  state: {
    connectionId: atom<string | null>(null),
    profile: atom<string | null>("default"),
    focusedStoredSessionId: atom<string | null>(null),
    viewport: { narrow: atom(false) },
  },
};

export const ROUTES_AREA = "routes";
export const SIDEBAR_NAV_AREA = "sidebar.nav";
export const PANES_AREA = "panes";
export const TRANSCRIPT_DIRECTIVE_AREA = "transcript.directives";
export const PALETTE_AREA = "palette";
export const KEYBINDS_AREA = "keybinds";
export const STATUSBAR_AREAS = { left: "statusBar.left", right: "statusBar.right" };

export const cn = (...classes: any[]) => classes.filter(Boolean).join(" ");
export const compactNumber = (n: number) => String(n);
export const pluginSettingsHref = (id: string, page?: string) => `/settings?tab=plugins&plugin=${id}${page ? `&ppage=${page}` : ""}`;
export const usePortalShell = () => false;

// ── UI kit: each component as the element it wraps ─────────────────────────

/** Props the real components take that a DOM element does not. */
const KIT_ONLY = [
  "variant",
  "size",
  "appearance",
  "sizing",
  "asChild",
  "loading",
  "buttonVariant",
  "buttonSize",
  "showLabel",
  "tone",
  "spinning",
  "hoverable",
  "side",
  "align",
];

function plain(tag: string, extra?: Record<string, unknown>) {
  return function Kit(props: any) {
    const rest: any = { ...extra };
    for (const k of Object.keys(props)) if (!KIT_ONLY.includes(k)) rest[k] = props[k];
    return React.createElement(tag, rest);
  };
}

export const Button = plain("button", { type: "button" });
export const Badge = plain("span");
export const Kbd = plain("kbd");
export const ListRow = ({ title, description, action, below }: any) => (
  <div>
    <div>{title}</div>
    {description ? <div>{description}</div> : null}
    {action}
    {below}
  </div>
);
export const ToggleRow = ({ label, description, checked, onChange, disabled }: any) => (
  <label>
    <input type="checkbox" role="switch" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    {label}
    {description ? <span>{description}</span> : null}
  </label>
);
export const KbdGroup = ({ keys }: any) => <kbd>{(keys || []).join("+")}</kbd>;
/** The agent avatar: the profile it was asked to draw, for the tests to read. */
export const AgentOrb = ({ profile, connectionId }: any) => (
  <span className="agent-orb" data-profile={profile} data-connection={connectionId ?? "local"} aria-hidden="true" />
);
export const Codicon = ({ name, className }: any) => <i className={cn("codicon", `codicon-${name}`, className)} aria-hidden="true" />;
export const Loader = ({ label }: any) => <div role="status" aria-label={label || "Loading"} />;
export const EmptyState = ({ title, description, action }: any) => (
  <div>
    <div>{title}</div>
    {description ? <div>{description}</div> : null}
    {action}
  </div>
);
export const ErrorState = ({ title, description, children }: any) => (
  <div role="alert">
    <h2>{title}</h2>
    {description ? <div>{description}</div> : null}
    {children}
  </div>
);
export const CopyButton = ({ label }: any) => <button type="button" aria-label={label || "Copy"} />;
export const Tip = ({ children }: any) => children;
export const Input = ({ size: _size, prefix: _prefix, suffix: _suffix, containerClassName: _c, ...rest }: any) => <input {...rest} />;
export const SearchField = ({ value, onChange, placeholder, "aria-label": label }: any) => (
  <input type="search" value={value} placeholder={placeholder} aria-label={label || placeholder} onChange={(e) => onChange(e.target.value)} />
);
export const Switch = ({ checked, onCheckedChange, disabled, "aria-label": label }: any) => (
  <input type="checkbox" role="switch" checked={!!checked} disabled={disabled} aria-label={label} onChange={(e) => onCheckedChange?.(e.target.checked)} />
);
export const SegmentedControl = ({ options, value, onChange }: any) => (
  <div role="radiogroup">
    {options.map((o: any) => (
      <button key={o.id} type="button" role="radio" aria-checked={o.id === value} onClick={() => onChange(o.id)}>
        {o.label}
      </button>
    ))}
  </div>
);

// Select: a native <select> built from the SelectItem children.
const SelectContext = React.createContext<{ value?: string; onValueChange?: (v: string) => void; label?: string }>({});
export const Select = ({ value, onValueChange, children }: any) => <SelectContext.Provider value={{ value, onValueChange }}>{children}</SelectContext.Provider>;
export const SelectTrigger = () => null;
export const SelectValue = () => null;
export const SelectContent = ({ children }: any) => {
  const ctx = React.useContext(SelectContext);
  return (
    <select value={ctx.value} onChange={(e) => ctx.onValueChange?.(e.target.value)}>
      {children}
    </select>
  );
};
export const SelectItem = ({ value, children, disabled }: any) => (
  <option value={value} disabled={disabled}>
    {children}
  </option>
);

// The content is always rendered, so a test reads a menu without opening it; a
// controlled popover still hears its trigger, for code that loads on open.
const PopoverControl = React.createContext<{ open?: boolean; onOpenChange?: (open: boolean) => void }>({});
export const Popover = ({ children, open, onOpenChange }: any) => <PopoverControl.Provider value={{ open, onOpenChange }}>{children}</PopoverControl.Provider>;
export const PopoverTrigger = ({ children }: any) => {
  const control = React.useContext(PopoverControl);
  if (!control.onOpenChange || !React.isValidElement(children)) return <>{children}</>;
  const child = children as React.ReactElement<any>;
  return React.cloneElement(child, {
    onClick: (e: unknown) => {
      child.props.onClick?.(e);
      control.onOpenChange?.(!control.open);
    },
  });
};
export const PopoverContent = plain("div");
export const DropdownMenu = ({ children }: any) => <>{children}</>;
export const DropdownMenuTrigger = ({ children }: any) => <>{children}</>;
export const DropdownMenuContent = plain("div", { role: "menu" });
export const DropdownMenuItem = ({ onSelect, children, disabled }: any) => (
  <button type="button" role="menuitem" disabled={disabled} onClick={() => onSelect?.()}>
    {children}
  </button>
);
export const DropdownMenuSeparator = () => <hr />;
export const icons: Record<string, any> = new Proxy({}, { get: () => () => null });
