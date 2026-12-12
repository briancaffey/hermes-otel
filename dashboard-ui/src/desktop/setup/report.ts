// The plugin's effective configuration (`GET /settings`), as the Setup view
// and the Settings pages read it.
//
// Credentials come back masked unless `reveal` is asked for. A revealed report
// is never kept: it is dropped from the cache as soon as nothing shows it, and
// it is never used as the placeholder while the masked one loads.
import { useQuery } from "@hermes/plugin-sdk";

import type { SettingsReport } from "../../core/settings-lib";

import { fault, useScope } from "../data";
import { client } from "../host";

export function useSettingsReport(reveal = false) {
  const scope = useScope();
  const q = useQuery<SettingsReport>({
    queryKey: [...scope, "settings", reveal],
    queryFn: () => client.settings(reveal),
    staleTime: 30_000,
    gcTime: reveal ? 0 : undefined,
    retry: 1,
    placeholderData: (previous) => (previous && !previous.reveal ? previous : undefined),
  });
  return { report: q.data ?? null, loading: q.isLoading, fetching: q.isFetching, error: fault(q.error), refetch: q.refetch };
}
