// The page's time range control: the usual windows by unit, a "last N" entry
// for any other length, and the wider and narrower steps beside the button.
import React, { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { rangeFor } from "../../src/core/params";
import { RangePicker, stepRange, windowStart } from "../../src/desktop/range-picker";
import { $explorer, $range, $traceFilters, setRange } from "../../src/desktop/state";
import { serve } from "../desktop-harness";
import { click, mount, type Mounted } from "./mount";

let view: Mounted | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  setRange(1);
});

async function open() {
  serve({});
  setRange(1);
  view = await mount(<RangePicker />);
}

describe("range picker", () => {
  it("names the range in force and offers the usual windows by unit", async () => {
    await open();
    expect(view!.el.querySelector(".ho-range-button")?.textContent).toBe("Last 1h");
    const groups = [...view!.el.querySelectorAll(".ho-range-group")].map((g) => g.textContent);
    expect(groups).toEqual(["Minutes5m15m30m", "Hours1h3h6h12h24h", "Days2d3d7d14d30d90d"]);
    expect(view!.el.querySelector(".ho-range-chip-on")?.textContent).toBe("1h");
    await click(view!, "14d");
    expect($range.get()).toBe(336);
    expect($traceFilters.get().lookback).toBe(336);
  });

  it("takes any length as an amount and a unit", async () => {
    await open();
    const amount = view!.el.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    const type = async (value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(amount, value);
        amount.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await type("90");
    await click(view!, "minutes");
    await click(view!, "Apply");
    expect($range.get()).toBe(1.5);
    expect(view!.el.querySelector(".ho-range-button")?.textContent).toBe("Last 1.5h");
    // Metrics gets a bucket size for a length that is not one of its listed ranges.
    expect($explorer.get().range).toMatchObject({ hours: 1.5, bucket: 60 });

    await type("0");
    expect(view!.el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    await type("400");
    await click(view!, "days");
    expect(view!.text()).toContain("Between 1 minute and 365 days");
  });

  it("steps to the next wider and narrower window", async () => {
    await open();
    await click(view!, "Wider range");
    expect($range.get()).toBe(3);
    await click(view!, "Narrower range");
    await click(view!, "Narrower range");
    expect($range.get()).toBe(0.5);
    expect(stepRange(1.5, 1)).toBe(3);
    expect(stepRange(1.5, -1)).toBe(1);
    expect(stepRange(2160, 1)).toBeNull();
  });

  it("says when the window starts", () => {
    const now = new Date(2026, 11, 25, 18, 0).getTime();
    expect(windowStart(1, now)).toBe("today 17:00");
    expect(windowStart(24, now)).toBe("yesterday 18:00");
    expect(windowStart(168, now)).toMatch(/18.*18:00/);
  });

  it("keeps a chart near a hundred points for any length", () => {
    expect(rangeFor(1)).toMatchObject({ bucket: 60 });
    expect(rangeFor(12).bucket).toBe(600);
    expect(rangeFor(2160).bucket).toBe(86400);
  });
});
