// What the Logs view adds to the shared line list: how lines are drawn and the
// actions a line offers there. The trace inspector mounts `LogLines` without a
// provider and gets the defaults (clock times, no wrap, no in-view filtering).
import * as React from "react";

import type { LogRec } from "../../core/logs-lib";

export type TimeFormat = "clock" | "date" | "ago";

export type LogLinesOptions = {
  /** Long messages wrap instead of ending in an ellipsis. */
  wrap: boolean;
  times: TimeFormat;
  /** The line the context window is centred on (unix ns as a string), drawn as current. */
  centerNs?: string;
  /** Show this session's lines in the Logs view. */
  onSessionLines?: (session: string) => void;
  /** Centre the Logs view on a line. */
  onContext?: (line: LogRec) => void;
  /** Narrow the Logs view to one structured event. */
  onEvent?: (eventName: string) => void;
};

export const LogLinesContext = React.createContext<LogLinesOptions>({ wrap: false, times: "clock" });
