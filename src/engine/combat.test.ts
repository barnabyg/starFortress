import { describe, expect, it } from "vitest";
import {
  createEngagement,
  type DomainEvent,
  type Engagement,
  type Scenario,
  type WaveSpec,
} from "./index.ts";

// Rails on manual: these tests are about enemies and PD, not rail auto-fire.
const scenario = (...waves: WaveSpec[]): Scenario => ({
  id: "combat",
  name: "Combat",
  railMode: "manual",
  waves,
});

const salvo = (count: number, range = 20_000, startTime = 0): WaveSpec => ({
  id: "salvo",
  enemy: "missile",
  count,
  bearing: 90,
  range,
  startTime,
  spread: 2,
});

/** Take PD off the bus so nothing is shot down. */
const withoutPd = (engagement: Engagement): Engagement => {
  engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
  return engagement;
};

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

const drones = (count: number, range = 2_500, startTime = 0, bearing = 270): WaveSpec => ({
  id: "drones",
  enemy: "hornet",
  count,
  bearing,
  range,
  startTime,
  spread: 4,
});

describe("point defence", () => {
  it("shoots down a salvo, reporting how far from the hull each missile died", () => {
    const engagement = createEngagement(scenario(salvo(4)), 1);
    const ammo = engagement.snapshot().pd.ammo;
    engagement.advance(30);
    const events = engagement.drainEvents();

    const intercepts = ofType(events, "munitionIntercepted");
    expect(intercepts).toHaveLength(4);
    for (const intercept of intercepts) {
      expect(intercept.weapon).toBe("pd");
      expect(intercept.distanceFromHull).toBeGreaterThan(0);
      expect(intercept.distanceFromHull).toBeLessThanOrEqual(5_000);
    }
    expect(ofType(events, "hitTaken")).toEqual([]);
    expect(engagement.snapshot().pd.ammo).toBeLessThan(ammo);
    expect(engagement.snapshot().stats.intercepts).toBe(4);
  });

  it("destroys drones, reporting each as a ship destroyed", () => {
    const engagement = createEngagement(scenario(drones(3)), 1);
    engagement.advance(30);
    const destroyed = ofType(engagement.drainEvents(), "shipDestroyed");
    expect(destroyed.map((e) => e.contactId).sort()).toEqual(["drones-1", "drones-2", "drones-3"]);
    expect(engagement.snapshot().stats.kills).toBe(3);
  });

  /** Drones arrive at their standoff just as a salvo comes into PD range behind them. */
  const mixed = scenario(drones(12, 2_500, 15), salvo(4, 30_000, 0));
  const hitsWithRule = (rule: "nearest" | "missilesFirst"): number => {
    const engagement = createEngagement(mixed, 3);
    // Boosted PD: one cluster on its own kills a missile only above default power.
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 22 });
    engagement.submit({ type: "setPdRule", rule });
    engagement.advance(22);
    return ofType(engagement.drainEvents(), "hitTaken").filter((h) => h.sourceKind === "missile")
      .length;
  };

  it('"missiles first" stops a salvo that "nearest" lets through when drones are closer', () => {
    expect(hitsWithRule("missilesFirst")).toBe(0);
    expect(hitsWithRule("nearest")).toBeGreaterThan(0);
  });

  it("is less effective when underpowered", () => {
    const interceptRange = (pdPower: number): number => {
      const engagement = createEngagement(scenario(salvo(6)), 1);
      engagement.submit({ type: "setBusAllocation", system: "pd", power: pdPower });
      engagement.advance(30);
      const events = engagement.drainEvents();
      return ofType(events, "munitionIntercepted").reduce((sum, e) => sum + e.distanceFromHull, 0);
    };
    // Weaker PD kills the same missiles later, closer to the hull (or not at all).
    expect(interceptRange(5)).toBeLessThan(interceptRange(15));
  });

  it("stops firing when it runs out of ammunition", () => {
    const engagement = createEngagement({ ...scenario(salvo(6)), pdAmmo: 10 }, 1);
    engagement.advance(30);
    const events = engagement.drainEvents();
    expect(engagement.snapshot().pd.ammo).toBe(0);
    expect(ofType(events, "hitTaken").length).toBeGreaterThan(0);
  });
});

describe("engagement outcome", () => {
  it("is won once every wave has arrived and every threat is destroyed", () => {
    const engagement = createEngagement(scenario(drones(2), salvo(2, 20_000, 10)), 1);
    engagement.advance(9);
    expect(engagement.snapshot().contacts).toEqual([]);
    expect(engagement.snapshot().outcome).toBeNull();

    engagement.advance(60);
    const won = ofType(engagement.drainEvents(), "engagementWon");
    expect(won).toHaveLength(1);
    expect(won[0]?.stats).toEqual(
      expect.objectContaining({ kills: 2, intercepts: 2, damageTaken: 0, slugsFired: 0 }),
    );
    expect(engagement.snapshot().outcome).toEqual(
      expect.objectContaining({ result: "won", time: won[0]?.time, hullKept: 1 }),
    );
  });

  it("records the hull kept and the ammunition used", () => {
    // Too few PD rounds to stop every missile: some get through.
    const engagement = createEngagement(
      { ...scenario(salvo(6)), startingHull: 80, hullMax: 100, pdAmmo: 40 },
      1,
    );
    engagement.advance(60);
    const { outcome, hull } = engagement.snapshot();
    if (outcome?.result !== "won") throw new Error("expected a win");
    expect(outcome.stats.pdRoundsFired).toBeCloseTo(40, 6);
    expect(outcome.stats.slugsFired).toBe(0);
    // Hull kept is measured against the hull the ship entered with, not its maximum.
    expect(hull.integrity).toBeLessThan(80);
    expect(outcome.hullKept).toBeCloseTo(hull.integrity / 80, 6);
  });

  it("is lost when hull integrity reaches zero, and the battle stops there", () => {
    const engagement = withoutPd(createEngagement({ ...scenario(salvo(6)), startingHull: 10 }, 1));
    engagement.advance(60);
    const events = engagement.drainEvents();
    const lost = ofType(events, "engagementLost");
    expect(lost).toEqual([expect.objectContaining({ cause: "hullDestroyed" })]);
    expect(engagement.snapshot().hull.integrity).toBe(0);
    expect(events.at(-1)?.type).toBe("engagementLost");

    const time = engagement.snapshot().time;
    engagement.advance(10);
    expect(engagement.snapshot().time).toBe(time);
    expect(engagement.drainEvents()).toEqual([]);
  });

  it("is lost on a reactor containment breach", () => {
    const engagement = createEngagement(scenario(drones(1, 50_000)), 2);
    engagement.submit({ type: "setReactorMode", mode: "overdrive" });
    engagement.advance(120);
    const types = engagement.drainEvents().map((e) => e.type);
    expect(types.slice(-2)).toEqual(["containmentBreached", "engagementLost"]);
    expect(engagement.snapshot().outcome).toEqual(
      expect.objectContaining({ result: "lost", cause: "containmentBreach" }),
    );
  });
});

describe("hornet drones", () => {
  it("close in from their side and keep pecking at the hull", () => {
    const engagement = withoutPd(createEngagement(scenario(drones(4)), 1));
    engagement.advance(30);
    const hits = ofType(engagement.drainEvents(), "hitTaken");
    // Four drones firing every couple of seconds for most of 30 s.
    expect(hits.length).toBeGreaterThan(30);
    expect(new Set(hits.map((h) => h.sourceKind))).toEqual(new Set(["hornet"]));
    // They arrive to port; once engaging they orbit, so later hits come from other arcs too.
    expect(hits[0]?.arc).toBe("port");
    expect(engagement.snapshot().hull.integrity).toBeLessThan(100 - 30);
  });
});

describe("missile salvos", () => {
  it("are launched, home on the ship and hit the hull", () => {
    const engagement = withoutPd(createEngagement(scenario(salvo(3)), 1));
    engagement.advance(1);
    const launched = ofType(engagement.drainEvents(), "munitionLaunched");
    expect(launched).toHaveLength(3);
    expect(engagement.snapshot().hull.integrity).toBe(100);

    engagement.advance(30);
    const hits = ofType(engagement.drainEvents(), "hitTaken");
    expect(hits).toHaveLength(3);
    expect(hits.map((h) => h.sourceKind)).toEqual(["missile", "missile", "missile"]);
    for (const hit of hits) {
      expect(hit.arc).toBe("starboard");
      expect(hit.damage).toBeGreaterThan(0);
    }
    const total = hits.reduce((sum, h) => sum + h.damage, 0);
    expect(engagement.snapshot().hull.integrity).toBeCloseTo(100 - total, 6);
    expect(engagement.snapshot().contacts).toEqual([]);
  });
});
