import { afterEach, describe, expect, it, vi } from "vitest";

import { managePane, pageShown, paneRegistered, resetPane } from "../src/desktop/surfaces/pane-presence";

afterEach(() => resetPane());

describe("the Telemetry pane beside the page", () => {
  it("is registered away from the page and taken away while the page is shown", () => {
    const dispose = vi.fn();
    const register = vi.fn(() => dispose);
    managePane(register);
    expect(paneRegistered()).toBe(true);
    const leave = pageShown();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(paneRegistered()).toBe(false);
    leave();
    expect(register).toHaveBeenCalledTimes(2);
    expect(paneRegistered()).toBe(true);
  });

  it("stays away while any page instance is mounted", () => {
    const register = vi.fn(() => vi.fn());
    const leaveA = pageShown();
    managePane(register);
    expect(register).not.toHaveBeenCalled();
    const leaveB = pageShown();
    leaveA();
    expect(paneRegistered()).toBe(false);
    leaveB();
    expect(paneRegistered()).toBe(true);
  });
});
