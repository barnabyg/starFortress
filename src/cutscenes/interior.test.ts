import { Texture } from "three";
import { describe, expect, it } from "vitest";
import { breachPoint, buildInterior, hullHitState, IMPACT_AT, LIGHTS_OUT_AT } from "./interior.ts";
import { seeded, triangleCount } from "./models.ts";

const DURATION = 4.5;

describe("hull-hit interior", () => {
  it("is calm until the round strikes: lights on, no shake, no emergency lamps", () => {
    const before = hullHitState(IMPACT_AT - 0.01, DURATION);
    expect(before).toMatchObject({ stripLights: 1, emergency: 0, shake: 0, turn: 0 });
    expect(before.sinceImpact).toBeLessThan(0);
  });

  it("jolts the camera hardest at impact, then settles", () => {
    const at = hullHitState(IMPACT_AT, DURATION).shake;
    const later = hullHitState(0.9, DURATION).shake;
    expect(at).toBeGreaterThan(0.1);
    expect(later).toBeLessThan(at / 10);
  });

  it("loses the strip lights to red emergency lighting and swings towards the breach", () => {
    const after = hullHitState(LIGHTS_OUT_AT + 0.05, DURATION);
    expect(after.stripLights).toBe(0);
    expect(after.emergency).toBeGreaterThan(0);
    expect(hullHitState(1, DURATION).turn).toBeGreaterThan(0.4);
  });

  it("tears open the wall on the side that was hit", () => {
    expect(breachPoint("port").position.x).toBeLessThan(0);
    expect(breachPoint("starboard").position.x).toBeGreaterThan(0);
    expect(breachPoint("bow").normal.y).toBe(-1);
  });

  it("stays within a triangle budget for integrated graphics", () => {
    const { root } = buildInterior("port", new Texture(), seeded(1));
    expect(triangleCount(root)).toBeLessThan(2_500);
  });
});
