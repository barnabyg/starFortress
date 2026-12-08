import { describe, expect, it } from "vitest";
import { createEngagement, type Scenario } from "../engine/index.ts";
import {
  conditionOf,
  createCampaignStore,
  engagementScenario,
  freshCondition,
  refit,
  type ShipCondition,
} from "./campaign.ts";

const salvoAtUs: Scenario = {
  id: "hurt",
  name: "Hurt",
  pdAmmo: 0,
  waves: [
    { id: "m", enemy: "missile", count: 6, bearing: 90, range: 3_000, startTime: 0, spread: 2 },
  ],
};

/** Fight a short battle that damages the ship, and return its condition afterwards. */
function battered(): ShipCondition {
  const engagement = createEngagement(salvoAtUs, 1);
  engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "m-1" });
  engagement.advance(20);
  return conditionOf(engagement.snapshot());
}

const memoryStorage = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
};

describe("ship condition between engagements", () => {
  it("starts the campaign undamaged and fully stocked", () => {
    const fresh = freshCondition();
    expect(fresh.hull).toBe(fresh.hullMax);
    expect(fresh.pdAmmo).toBeGreaterThan(0);
    for (const c of Object.values(fresh.compartments)) expect(c.damage).toBe(0);
  });

  it("carries damage into the next engagement", () => {
    const condition = battered();
    expect(condition.hull).toBeLessThan(condition.hullMax);

    const next = createEngagement(engagementScenario(salvoAtUs, condition, "normal"), 2).snapshot();
    expect(next.hull.integrity).toBe(condition.hull);
    expect(next.pd.ammo).toBe(condition.pdAmmo);
    const lost = Object.values(next.damageControl.compartments).some((c) => c.damage > 0);
    expect(lost).toBe(true);
  });

  it("counts evacuated crew as back at their posts", () => {
    const engagement = createEngagement({ id: "evac", name: "Evac", waves: [] }, 1);
    engagement.submit({ type: "evacuateCompartment", compartment: "bridge", evacuate: true });
    engagement.advance(5);
    expect(engagement.snapshot().damageControl.compartments.bridge.evacuated).toBeGreaterThan(0);
    expect(conditionOf(engagement.snapshot()).compartments.bridge.crew).toBe(30);
  });

  it("lets a scenario's own ship state override the carried-over condition", () => {
    const scenario: Scenario = { ...salvoAtUs, startingHull: 20, pdAmmo: 0 };
    const snapshot = createEngagement(
      engagementScenario(scenario, battered(), "normal"),
      1,
    ).snapshot();
    expect(snapshot.hull).toEqual({ integrity: 20, max: 20 });
    expect(snapshot.pd.ammo).toBe(0);
  });

  it("refit repairs part of the damage and restocks part of the ammunition", () => {
    const fresh = freshCondition();
    const before: ShipCondition = { ...battered(), pdAmmo: 0 };
    const { condition: after, report } = refit(before, "normal");

    expect(after.hull).toBeGreaterThan(before.hull);
    expect(after.hull).toBeLessThan(fresh.hullMax);
    expect(after.pdAmmo).toBeGreaterThan(0);
    expect(after.pdAmmo).toBeLessThan(fresh.pdAmmo);
    expect(report.hullRepaired).toBeCloseTo(after.hull - before.hull);
    expect(report.pdRoundsLoaded).toBe(after.pdAmmo);
  });

  it("refit is more generous on easy than on hard", () => {
    const before = battered();
    expect(refit(before, "easy").condition.hull).toBeGreaterThan(
      refit(before, "hard").condition.hull,
    );
  });

  it("refit replaces some lost crew", () => {
    const before = battered();
    const crew = (c: ShipCondition) =>
      Object.values(c.compartments).reduce((sum, x) => sum + x.crew, 0);
    const after = refit(before, "normal");
    expect(crew(after.condition)).toBeGreaterThanOrEqual(crew(before));
    expect(after.report.crewReplaced).toBe(crew(after.condition) - crew(before));
  });
});

describe("difficulty", () => {
  const drones: Scenario = {
    id: "d",
    name: "D",
    waves: [{ id: "w", enemy: "hornet", count: 8, bearing: 0, range: 40_000, startTime: 1 }],
  };
  const count = (s: Scenario) => s.waves[0]?.count;

  it("sends fewer enemies on easy and more on hard", () => {
    const fresh = freshCondition();
    expect(count(engagementScenario(drones, fresh, "normal"))).toBe(8);
    expect(count(engagementScenario(drones, fresh, "easy"))).toBeLessThan(8);
    expect(count(engagementScenario(drones, fresh, "hard"))).toBeGreaterThan(8);
  });

  it("never removes a lone capital ship", () => {
    const lone: Scenario = {
      ...drones,
      waves: [{ id: "b", enemy: "battleship", count: 1, bearing: 0, range: 36_000, startTime: 1 }],
    };
    expect(count(engagementScenario(lone, freshCondition(), "easy"))).toBe(1);
  });
});

describe("campaign progress", () => {
  it("survives a reload", () => {
    const storage = memoryStorage();
    const condition = battered();
    createCampaignStore(storage).save({ next: 2, condition });

    expect(createCampaignStore(storage).load()).toEqual({ next: 2, condition });
  });

  it("ignores missing or corrupt saves", () => {
    const storage = memoryStorage();
    expect(createCampaignStore(storage).load()).toBeNull();
    storage.setItem("starFortress.campaign", "{not json");
    expect(createCampaignStore(storage).load()).toBeNull();
    storage.setItem("starFortress.campaign", JSON.stringify({ version: 99, next: 1 }));
    expect(createCampaignStore(storage).load()).toBeNull();
  });

  it("can be cleared for a new campaign", () => {
    const storage = memoryStorage();
    const store = createCampaignStore(storage);
    store.save({ next: 1, condition: freshCondition() });
    store.clear();
    expect(store.load()).toBeNull();
  });
});
