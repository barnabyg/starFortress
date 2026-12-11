import { describe, expect, it } from "vitest";
import { createEngagement, enemyTypes, type DomainEvent, type Scenario } from "./index.ts";

/** Six hornets parked inside gun range, our weapons unpowered, the hull too big to lose. */
const hornets: Scenario = {
  id: "hornets",
  name: "Hornets",
  startingHull: 10_000,
  waves: [
    { id: "h", enemy: "hornet", count: 6, bearing: 0, range: 1_600, startTime: 0, spread: 5 },
  ],
};

const hitsTaken = (scenario: Scenario) => {
  const engagement = createEngagement(scenario, 11);
  engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
  engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
  engagement.advance(60);
  return engagement
    .drainEvents()
    .filter((e): e is Extract<DomainEvent, { type: "hitTaken" }> => e.type === "hitTaken");
};

/** One hornet shot as the enemy data has it. */
const shot = enemyTypes.hornet.attack.damage;

describe("enemy fire factors", () => {
  it("lands every shot at full damage when the scenario sets no factors", () => {
    const hits = hitsTaken(hornets);
    expect(hits.length).toBeGreaterThan(100);
    for (const hit of hits) expect(hit.rawDamage).toBe(shot);
  });

  it("makes some shots miss with a lower hit chance", () => {
    const all = hitsTaken(hornets).length;
    const some = hitsTaken({ ...hornets, enemyFire: { hitChance: 0.5, damage: 1 } }).length;
    expect(some).toBeGreaterThan(all * 0.35);
    expect(some).toBeLessThan(all * 0.65);
  });

  it("scales the damage of every hit", () => {
    const hits = hitsTaken({ ...hornets, enemyFire: { hitChance: 1, damage: 1.5 } });
    expect(hits.length).toBeGreaterThan(100);
    for (const hit of hits) expect(hit.rawDamage).toBeCloseTo(shot * 1.5, 9);
  });
});

describe("active sensors", () => {
  const hitsWith = (scenario: Scenario, mode: "passive" | "active"): number => {
    const engagement = createEngagement(scenario, 11);
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
    engagement.submit({ type: "setSensorMode", mode });
    engagement.advance(60);
    return engagement.drainEvents().filter((e) => e.type === "hitTaken").length;
  };

  it("lets more enemy shots land than passive sensors do", () => {
    const easy = { ...hornets, enemyFire: { hitChance: 0.6, damage: 1 } };
    const passive = hitsWith(easy, "passive");
    const active = hitsWith(easy, "active");
    expect(active).toBeGreaterThan(passive * 1.15);
  });

  it("lets more enemy shots through evasive thrust", () => {
    const evading = (mode: "passive" | "active"): number => {
      const engagement = createEngagement(hornets, 11);
      engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
      engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
      engagement.submit({ type: "setBusAllocation", system: "drive", power: 16 });
      engagement.submit({ type: "setThrust", thrust: 1 });
      engagement.submit({ type: "setSensorMode", mode });
      engagement.advance(60);
      return engagement.drainEvents().filter((e) => e.type === "hitTaken").length;
    };
    expect(evading("active")).toBeGreaterThan(evading("passive") * 1.15);
  });

  it("costs hull on Normal with no thrust: the same fight hurts more active than passive", () => {
    const normal = { ...hornets, enemyFire: { hitChance: 1, damage: 1 } };
    const hullLost = (mode: "passive" | "active"): number => {
      const engagement = createEngagement(normal, 11);
      engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
      engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
      engagement.submit({ type: "setSensorMode", mode });
      engagement.advance(60);
      const { integrity, max } = engagement.snapshot().hull;
      return max - integrity;
    };
    expect(hullLost("active")).toBeGreaterThan(hullLost("passive") * 1.15);
  });
});
