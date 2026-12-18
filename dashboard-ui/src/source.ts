// The data source the tab reads from: the in-process local store or one of the
// configured backends, chosen per request through the API's `backend=`
// parameter (#177). One provider at the root holds the choice and the
// server's view of what is available (#287); pages read it through
// useSource(). Remembered per browser in localStorage; a pasted link's
// `source` wins.
import { React, useState, useEffect, useCallback, useContext, createContext, client } from "./sdk";

import { LOCAL, withBackend, FilterSupport, normalizeSource } from "./core/params";
import { BackendInfo, SourceStatus, Need, backendUsable, LOCAL_FILTERS, localReadable } from "./core/sources";
export { backendUsable };
export type { BackendInfo, SourceStatus, Need };
import { readNav, writeNav } from "./nav";
export { LOCAL, withBackend };
const KEY = "hermes_otel.source";

/** The source to start from: the URL's `source` (a pasted link wins), else the remembered one. */
export function readSource(search?: string): string {
  const fromUrl = readNav(search).source;
  if (fromUrl) return normalizeSource(fromUrl);
  try {
    return normalizeSource(localStorage.getItem(KEY));
  } catch {
    return LOCAL;
  }
}

export function writeSource(v: string): void {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* private mode etc. */
  }
  // Keep the URL in step so "copy link" names the source it was looking at (#268).
  writeNav({ source: v === LOCAL ? "" : v });
}

export type SourceContextValue = {
  source: string;
  setSource: (s: string) => void;
  /** The `/status` payload for the selected backend (filters, query_url, …); the same object for live. */
  status: SourceStatus | null;
  refresh: () => void;
  isLocal: boolean;
  /** Filter support of the selected source (live: everything server-side). */
  filters: FilterSupport | null;
};

const SourceContext: any = createContext ? createContext<SourceContextValue | null>(null) : null;

/** Owns the choice and the `/status` fetch for the whole tab. */
export function useSourceState(enabled = true): SourceContextValue {
  const [source, setSourceState] = useState<string>(readSource());
  const [status, setStatus] = useState<SourceStatus | null>(null);

  const refresh = useCallback(() => {
    client
      .status(source)
      .then((st: SourceStatus) => {
        setStatus(st);
        // A remembered backend that is no longer configured falls back to the
        // local store; an unreadable local store (2.0 modes) falls back to the
        // first readable backend.
        if (source !== LOCAL && !(st.available || []).some((b) => b.name === source)) {
          setSourceState(LOCAL);
          writeSource(LOCAL);
        } else if (source === LOCAL && !localReadable(st)) {
          const first = (st.available || []).find((b) => backendUsable(b, "traces"));
          if (first) {
            setSourceState(first.name);
            writeSource(first.name);
          }
        }
      })
      .catch(() => {
        setStatus({ configured: false, active: null, available: [], reason: "status unavailable" });
        if (source !== LOCAL) {
          setSourceState(LOCAL);
          writeSource(LOCAL);
        }
      });
  }, [source]);

  useEffect(() => {
    if (enabled) refresh();
  }, [refresh, enabled]);

  const setSource = useCallback((s: string) => {
    writeSource(s);
    setSourceState(s);
  }, []);

  const isLocal = source === LOCAL;
  const entry = status?.available?.find((b) => b.name === source) || null;
  const filters = isLocal ? LOCAL_FILTERS : entry?.filters || status?.filters || null;
  return { source, setSource, status, refresh, isLocal, filters };
}

export function SourceProvider({ children }: { children: any }) {
  const value = useSourceState();
  if (!SourceContext) return children;
  return React.createElement(SourceContext.Provider, { value }, children);
}

/** Shared source state from the provider, or a private one when rendered alone (tests). */
export function useSource(): SourceContextValue {
  const ctx = SourceContext && useContext ? (useContext(SourceContext) as SourceContextValue | null) : null;
  // Hooks must run unconditionally: the private state exists either way but
  // only fetches when no provider is above.
  const own = useSourceState(!ctx);
  return ctx || own;
}
