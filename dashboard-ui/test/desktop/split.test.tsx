// The master-detail split: the list beside an open detail can be resized from
// the line between them and put away.
import React from "react";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { $fullScreen, $layout, DEFAULT_LAYOUT } from "../../src/desktop/state";
import { Split } from "../../src/desktop/ui";
import { mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  $layout.set(DEFAULT_LAYOUT);
  $fullScreen.set(false);
});

const split = (open: boolean) => <Split open={open} list={<p>the list</p>} detail={open ? <p>the detail</p> : null} />;

describe("Split", () => {
  it("shows only the list, with no divider, until a detail opens", async () => {
    view = await mount(split(false));
    expect(view.text()).toBe("the list");
    expect(view.el.querySelector("[role=separator]")).toBeNull();
  });

  it("keeps a width set from the divider and drops it on reset", async () => {
    view = await mount(split(true));
    const bar = view.el.querySelector("[role=separator][aria-label='Resize the list']")!;
    await act(async () => void bar.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect($layout.get().listWidth).toBeGreaterThanOrEqual(220);
    expect((view.el.querySelector(".ho-split-list") as HTMLElement).style.getPropertyValue("--ho-list-w")).toBe(`${$layout.get().listWidth}px`);
    await act(async () => void bar.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect($layout.get().listWidth).toBeNull();
  });

  it("steps the list aside while the detail is full screen", async () => {
    $fullScreen.set(true);
    view = await mount(split(true));
    expect(view.text()).toBe("the detail");
    expect(view.el.querySelector("[role=separator]")).toBeNull();
  });

  it("gives the detail the whole width while the list is put away, and brings the list back when the detail closes", async () => {
    $layout.set({ ...DEFAULT_LAYOUT, listHidden: true });
    view = await mount(split(true));
    expect(view.text()).toBe("the detail");
    expect(view.el.querySelector("[role=separator]")).toBeNull();
    view.unmount();
    view = await mount(split(false));
    expect(view.text()).toBe("the list");
  });
});
