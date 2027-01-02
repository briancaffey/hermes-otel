// The plugin's stylesheet. Hermes Desktop does not scan a disk plugin for
// Tailwind classes, so the plugin brings its own CSS: one file per area,
// joined here and injected once by plugin.tsx. Every colour, font and radius
// is one of the app's theme tokens, so both shells and both colour modes work.
import base from "./base.css";
import inspector from "./inspector.css";
import lists from "./lists.css";
import logs from "./logs.css";
import metrics from "./metrics.css";
import setup from "./setup.css";
import surfaces from "./surfaces.css";
import theater from "./theater.css";

export const STYLE_ID = "hermes-otel-desktop-style";
export const CSS = [base, lists, inspector, logs, metrics, setup, surfaces, theater].join("\n");
