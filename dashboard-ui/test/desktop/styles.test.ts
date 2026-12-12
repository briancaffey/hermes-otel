// The Desktop stylesheet follows the app's themes only if every colour is one
// of its tokens, and Hermes Desktop does not generate Tailwind classes for a
// disk plugin, so a utility class in the Desktop sources would style nothing.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DESKTOP = join(__dirname, "../../src/desktop");

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name), ext) : ext.test(e.name) ? [join(dir, e.name)] : []
  );
}

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("Desktop styles", () => {
  it.each(files(join(DESKTOP, "styles"), /\.css$/))("%s uses theme tokens, not literal colours", (file) => {
    const css = withoutComments(readFileSync(file, "utf8"));
    const literals = css.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g) || [];
    expect(literals).toEqual([]);
  });

  it("every class the Desktop sources use is the plugin's own", () => {
    const foreign: string[] = [];
    for (const file of files(DESKTOP, /\.tsx$/)) {
      const source = readFileSync(file, "utf8");
      for (const m of source.matchAll(/className=(?:"([^"]*)"|\{cn\(([^)]*)\))/g)) {
        // Inside cn(...), a string a value is compared with (`kind === "tool" && "ho-x"`) is not a class.
        const inCn = () => [...m[2].matchAll(/(?<![=!]==\s*)"([^"]*)"/g)].map((s) => s[1]).join(" ");
        const names = (m[1] ?? inCn()).split(/\s+/).filter(Boolean);
        for (const name of names) if (/^[\w-]+$/.test(name) && !/^(ho-|codicon)/.test(name)) foreign.push(`${file.slice(DESKTOP.length + 1)}: ${name}`);
      }
    }
    expect(foreign).toEqual([]);
  });
});
