import { describe, expect, it } from "vitest";
import type { BusLine, ShieldArc } from "../engine/index.ts";
import { arcStatus } from "./shieldStatus.ts";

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
