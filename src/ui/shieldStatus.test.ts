import { describe, expect, it } from "vitest";
import type { BusLine, ShieldArc } from "../engine/index.ts";
import { arcPowerOffsets, arcStatus, formatPowerOffset } from "./shieldStatus.ts";

const arc = (over: Partial<ShieldArc> = {}): ShieldArc => ({
  strength: 0.8,
  target: 0.8,
  overloadUntil: null,
  burnedOutUntil: null,
  generatorStress: 0,
  charge: 0.8,
  drain: 0,
  ...over,
});
const powered: BusLine = { allocation: 16, request: null, delivered: 16, powered: true };

describe("arc status line", () => {
  it("shows strength, and whether the generator is still ramping", () => {
    expect(arcStatus("starboard", arc(), powered, 10)).toEqual({
      text: "STBD · 80%",
      tone: "strong",
    });
    expect(arcStatus("port", arc({ strength: 0.2, target: 0.8 }), powered, 10)).toEqual({
      text: "PORT · 20% ▲",
      tone: "weak",
    });
  });

  it("calls out an enemy beam draining the arc", () => {
    const drained = arc({ strength: 0.1, target: 0, drain: 12 });
    expect(arcStatus("starboard", drained, powered, 10)).toEqual({
      text: "STBD · 10% ▼ · BEAM",
      tone: "weak",
    });
  });

  it("calls out overload, burn-out and loss of power", () => {
    expect(arcStatus("bow", arc({ strength: 1.5, overloadUntil: 12.2 }), powered, 10).text).toBe(
      "BOW · OVERLOAD · 3s",
    );
    expect(arcStatus("bow", arc({ strength: 0, burnedOutUntil: 40 }), powered, 10)).toEqual({
      text: "BOW · BURNED OUT · 30s",
      tone: "down",
    });
    const shed: BusLine = { allocation: 10, request: null, delivered: 0, powered: false };
    expect(arcStatus("stern", arc({ strength: 0.3, target: 0 }), shed, 10)).toEqual({
      text: "STERN · UNPOWERED",
      tone: "down",
    });
  });
});

describe("arc power offsets", () => {
  const bus = (bow: number, starboard: number, stern: number, port: number) =>
    ({
      shieldBow: { allocation: bow },
      shieldStarboard: { allocation: starboard },
      shieldStern: { allocation: stern },
      shieldPort: { allocation: port },
    }) as unknown as Parameters<typeof arcPowerOffsets>[0];

  it("is zero on every arc when the power is shared evenly", () => {
    expect(arcPowerOffsets(bus(10, 10, 10, 10))).toEqual({
      bow: 0,
      starboard: 0,
      stern: 0,
      port: 0,
    });
  });

  it("counts a whole-PU remainder on the bow as balanced, like the button does", () => {
    expect(Object.values(arcPowerOffsets(bus(11, 10, 10, 10)))).toEqual([0, 0, 0, 0]);
  });

  it("shows how far a boosted arc is above its even share", () => {
    expect(arcPowerOffsets(bus(22, 6, 6, 6))).toEqual({
      bow: 12,
      starboard: -4,
      stern: -4,
      port: -4,
    });
  });

  it("formats offsets with a sign, and nothing when even", () => {
    expect(formatPowerOffset(12)).toBe("+12");
    expect(formatPowerOffset(-4)).toBe("−4");
    expect(formatPowerOffset(0)).toBe("");
  });
});
