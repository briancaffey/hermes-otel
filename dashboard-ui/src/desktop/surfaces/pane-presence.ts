// The Telemetry pane is about the chat beside it, so it has no place next to
// the plugin's own page: there it could only say "No turns yet". While the
// page is mounted the pane is unregistered; it comes back when the page goes.
// The app's layout keeps the pane's spot, so registering it again re-adopts
// it where the user left it.

type Register = () => (() => void) | void;

let register: Register | null = null;
let dispose: (() => void) | null = null;
let pages = 0;

/** Start managing the pane: `reg` registers it and returns its disposer. */
export function managePane(reg: Register): void {
  register = reg;
  dispose = pages > 0 ? null : reg() || null;
}

/** The page mounted: take the pane away. Returns the page's unmount. */
export function pageShown(): () => void {
  pages += 1;
  dispose?.();
  dispose = null;
  return () => {
    pages = Math.max(0, pages - 1);
    if (pages === 0 && register && !dispose) dispose = register() || null;
  };
}

/** Whether the pane is registered now (tests). */
export function paneRegistered(): boolean {
  return dispose != null;
}

/** Forget everything (plugin unload, tests). */
export function resetPane(): void {
  dispose?.();
  register = null;
  dispose = null;
  pages = 0;
}
