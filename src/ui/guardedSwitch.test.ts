import { describe, expect, it } from "vitest";
import { canThrow, initialGuardState, nextGuardState, type GuardAction } from "./guardedSwitch.ts";

const run = (...actions: GuardAction[]) => actions.reduce(nextGuardState, initialGuardState);

describe("guarded switch cover", () => {
  it("starts closed and cannot be thrown until the cover is lifted", () => {
    expect(canThrow(initialGuardState)).toBe(false);
    expect(canThrow(run("toggleCover"))).toBe(true);
  });

  it("reset closes a lifted cover without throwing", () => {
    const state = run("toggleCover", "reset");
    expect(state).toEqual({ lifted: false, available: true });
    expect(canThrow(state)).toBe(false);
  });

  it("reset leaves a closed or disabled switch as it is", () => {
    expect(run("reset")).toBe(initialGuardState);
    const disabled = run("disable");
    expect(nextGuardState(disabled, "reset")).toBe(disabled);
  });

  it("throwing closes the cover", () => {
    expect(run("toggleCover", "throw").lifted).toBe(false);
  });

  it("disabling closes the cover and keeps it shut until enabled", () => {
    const disabled = run("toggleCover", "disable");
    expect(disabled).toEqual({ lifted: false, available: false });
    expect(nextGuardState(disabled, "toggleCover")).toBe(disabled);
    expect(canThrow(run("disable", "enable", "toggleCover"))).toBe(true);
  });
});
