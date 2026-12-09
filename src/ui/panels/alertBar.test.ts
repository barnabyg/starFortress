import { describe, expect, it } from "vitest";
import { formatClock } from "./alertBar.ts";

describe("formatClock", () => {
  it("shows whole seconds only, rounding down", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(0.99)).toBe("00:00");
    expect(formatClock(59.9)).toBe("00:59");
    expect(formatClock(125.3)).toBe("02:05");
  });

  it("never shows a negative time", () => {
    expect(formatClock(-0.5)).toBe("00:00");
  });
});
