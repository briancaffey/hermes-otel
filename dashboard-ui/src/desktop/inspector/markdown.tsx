// Markdown in the inspector (a model's answer, a skill's description): the
// same parser as the dashboard (core/md.ts), drawn as elements, never HTML.
// Links open in the system browser.
import * as React from "react";

import { parseBlocks, type Block, type Inline } from "../../core/md";

import { openExternal } from "../host";

function Inlines({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        if (n.t === "text") return <React.Fragment key={i}>{n.v}</React.Fragment>;
        if (n.t === "code")
          return (
            <code key={i} className="ho-md-code">
              {n.v}
            </code>
          );
        if (n.t === "strong")
          return (
            <strong key={i}>
              <Inlines nodes={n.children} />
            </strong>
          );
        if (n.t === "em")
          return (
            <em key={i}>
              <Inlines nodes={n.children} />
            </em>
          );
        // Only web links leave the app; an in-page or relative link has nowhere to go here.
        if (!/^https?:\/\//i.test(n.href)) return <Inlines key={i} nodes={n.children} />;
        return (
          <button key={i} type="button" className="ho-link" onClick={() => openExternal(n.href)}>
            <Inlines nodes={n.children} />
          </button>
        );
      })}
    </>
  );
}

function BlockView({ b }: { b: Block }) {
  switch (b.t) {
    case "heading":
      return (
        <div className="ho-md-h" role="heading" aria-level={Math.min(6, b.level)}>
          <Inlines nodes={b.children} />
        </div>
      );
    case "paragraph":
      return (
        <p className="ho-md-p">
          <Inlines nodes={b.children} />
        </p>
      );
    case "code":
      return <pre className="ho-v-pre">{b.text}</pre>;
    case "list": {
      const items = b.items.map((it, i) => (
        <li key={i}>
          <Inlines nodes={it} />
        </li>
      ));
      return b.ordered ? <ol className="ho-md-list">{items}</ol> : <ul className="ho-md-list">{items}</ul>;
    }
    case "quote":
      return (
        <blockquote className="ho-md-quote">
          <Inlines nodes={b.children} />
        </blockquote>
      );
    case "table":
      return (
        <div className="ho-md-tablewrap">
          <table className="ho-insp-table">
            <thead>
              <tr>
                {b.header.map((c, i) => (
                  <th key={i}>
                    <Inlines nodes={c} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j}>
                      <Inlines nodes={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    default:
      return <hr className="ho-md-rule" />;
  }
}

export function Markdown({ text }: { text: string }) {
  const blocks = React.useMemo(() => parseBlocks(text || ""), [text]);
  return (
    <div className="ho-md">
      {blocks.map((b, i) => (
        <BlockView key={i} b={b} />
      ))}
    </div>
  );
}
