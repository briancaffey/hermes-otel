// Render a Desktop view into a detached root and let its queries settle.
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

export type Mounted = { el: HTMLElement; text: () => string; settle: () => Promise<void>; unmount: () => void };

export async function mount(node: React.ReactNode): Promise<Mounted> {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root: Root = createRoot(el);
  const settle = async () => {
    for (let i = 0; i < 4; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  };
  await act(async () => root.render(node));
  await settle();
  return {
    el,
    text: () => el.textContent || "",
    settle,
    unmount: () => {
      act(() => root.unmount());
      el.remove();
    },
  };
}

/** Click the first button whose accessible name or text matches. */
export async function click(m: Mounted, name: string | RegExp): Promise<void> {
  const match = (s: string | null) => !!s && (typeof name === "string" ? s.includes(name) : name.test(s));
  const target = [...m.el.querySelectorAll("button, [role=tab], [role=menuitem]")].find((b) => match(b.getAttribute("aria-label")) || match(b.textContent));
  if (!target) throw new Error(`no button matching ${name}`);
  await act(async () => (target as HTMLElement).click());
  await m.settle();
}
