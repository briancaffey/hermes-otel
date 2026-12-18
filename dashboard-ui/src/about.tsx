// About tab (2.0): versions read from the running process, the active mode,
// every destination with what it writes and reads, the config file and the
// links. The same `GET /about` and core/about.ts helpers as the Desktop view.
import { React, useState, useEffect, Card, CardHeader, CardContent } from "./sdk";
import { client } from "./sdk";
import { ErrorBanner } from "./atoms";
import { modeText, readableText, rowsText, sizeText, versionRows, writtenText, type AboutReport } from "./core/about";

export function AboutPage() {
  const [r, setR] = useState<AboutReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    client
      .about()
      .then((x: AboutReport) => setR(x))
      .catch((e: unknown) => setError(e));
  }, []);
  if (error) return <ErrorBanner error={error} prefix="About" />;
  if (!r) return <div className="text-sm text-muted-foreground">Loading…</div>;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="text-sm font-medium">Versions</CardHeader>
        <CardContent>
          <table className="text-sm">
            <tbody>
              {versionRows(r).map((v) => (
                <tr key={v.label}>
                  <td className="pr-4 text-muted-foreground">{v.label}</td>
                  <td className="font-mono">{v.value ?? "not reported"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="text-sm font-medium">Destinations (mode: {modeText(r.mode)})</CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="pr-4">Destination</th>
                <th className="pr-4">Mode</th>
                <th className="pr-4">Written</th>
                <th className="pr-4">Read</th>
                <th>Path or endpoint</th>
              </tr>
            </thead>
            <tbody>
              {r.destinations.map((d, i) => (
                <tr key={i}>
                  <td className="pr-4">
                    {d.name || d.type}
                    <div className="text-xs text-muted-foreground">
                      {d.kind === "local_store" ? "this machine" : d.type}
                      {d.origin === "relay" ? " · from NeMo Relay" : ""}
                    </div>
                  </td>
                  <td className="pr-4">{d.enabled ? modeText(d.mode) : "off"}</td>
                  <td className="pr-4">{writtenText(d)}</td>
                  <td className="pr-4">{readableText(d)}</td>
                  <td className="font-mono text-xs">
                    {d.path || "none"}
                    {[rowsText(d), sizeText(d.size_bytes)].filter(Boolean).length ? (
                      <div className="text-muted-foreground">{[rowsText(d), sizeText(d.size_bytes)].filter(Boolean).join(" · ")}</div>
                    ) : null}
                    {d.note || d.error ? <div className="otel-level-warn">{d.note || d.error}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="text-sm font-medium">Configuration</CardHeader>
        <CardContent>
          <div className="text-sm">
            Config file: <span className="font-mono">{r.config.path || "none"}</span> ({r.config.path_source}
            {r.config.exists ? "" : ", missing"}), fingerprint <span className="font-mono">{r.config.fingerprint}</span>
          </div>
          <ul className="mt-2 text-sm">
            {r.links.map((l) => (
              <li key={l.url}>
                <a className="otel-link" href={l.url} target="_blank" rel="noreferrer">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
