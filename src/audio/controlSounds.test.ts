import { describe, expect, it } from "vitest";
import { controlSoundFor, type ControlTarget } from "./controlSounds.ts";

interface FakeElement {
  matches: string[];
  attrs?: Record<string, string>;
}

/** A stand-in for a DOM element that matches the given selectors. */
function target(...ancestors: FakeElement[]): ControlTarget {
  return {
    closest(selector) {
      const found = ancestors.find((el) => el.matches.includes(selector));
      return found ? { getAttribute: (name) => found.attrs?.[name] ?? null } : null;
    },
  };
}

const coverClosed = { matches: [".guard-cover", "button"], attrs: { "aria-pressed": "false" } };
const coverOpen = { matches: [".guard-cover", "button"], attrs: { "aria-pressed": "true" } };

describe("control sounds", () => {
  it("flips the guard cover up and down", () => {
    expect(controlSoundFor("click", target(coverClosed))).toBe("coverLift");
    expect(controlSoundFor("click", target(coverOpen))).toBe("coverClose");
  });

  it("throws a guarded switch with a heavy clunk", () => {
    expect(controlSoundFor("click", target({ matches: [".guard-switch", "button"] }))).toBe(
      "guardedThrow",
    );
  });

  it("clicks an ordinary switch, including clicks on its label text", () => {
    expect(controlSoundFor("click", target({ matches: ["button"] }))).toBe("switch");
  });

  it("ticks a slider when it is released", () => {
    const slider = target({ matches: ['input[type="range"]'] });
    expect(controlSoundFor("change", slider)).toBe("slider");
    expect(controlSoundFor("click", slider)).toBeNull();
  });

  it("is silent for anything that isn't a control", () => {
    expect(controlSoundFor("click", target({ matches: ["div"] }))).toBeNull();
  });
});
