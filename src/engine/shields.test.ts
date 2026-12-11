import { describe, expect, it } from "vitest";
import {
  arcBusLine,
  arcs,
  createEngagement,
  shieldedDamage,
  type Arc,
  type DomainEvent,
  type Engagement,
  type Scenario,
  type WaveSpec,
} from "./index.ts";

const scenario = (...waves: WaveSpec[]): Scenario => ({ id: "shields", name: "Shields", waves });

/** Missiles that strike from due east: the starboard arc at heading 000. */
const salvo = (count: number, startTime = 0): WaveSpec => ({
  id: "salvo",
  enemy: "missile",
  count,
  bearing: 90,
  range: 9_000,
  startTime,
  spread: 1,
});

/** Drones that sit at standoff due west and shoot the port arc. */
const drones = (count: number): WaveSpec => ({
  id: "drones",
  enemy: "hornet",
  count,
  bearing: 270,
  range: 2_000,
  startTime: 0,
  spread: 2,
});

const setArc = (engagement: Engagement, arc: Arc, power: number): void => {
  engagement.submit({ type: "setBusAllocation", system: arcBusLine[arc], power });
};

/** No PD, so every enemy shot reaches hit resolution. Arc powers in PU. */
const engage = (s: Scenario, power: Partial<Record<Arc, number>> = {}): Engagement => {
  const engagement = createEngagement(s, 1);
  engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
  for (const [arc, pu] of Object.entries(power) as [Arc, number][]) setArc(engagement, arc, pu);
  return engagement;
};

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

const hitsTaken = (engagement: Engagement): Extract<DomainEvent, { type: "hitTaken" }>[] =>
  ofType(engagement.drainEvents(), "hitTaken");

describe("shield arcs", () => {
  it("lets a hit on an unpowered arc through in full, and blunts it on a powered one", () => {
    const bare = engage(scenario(salvo(2, 5)), { starboard: 0 });
    bare.advance(20);
    const unshielded = hitsTaken(bare);
    expect(unshielded).toHaveLength(2);
    for (const hit of unshielded) {
      expect(hit.arc).toBe("starboard");
      expect(hit.damage).toBe(hit.rawDamage);
    }

    const shielded = engage(scenario(salvo(2, 5)), { starboard: 20 });
    shielded.advance(20);
    const blunted = hitsTaken(shielded);
    expect(blunted).toHaveLength(2);
    for (const hit of blunted) {
      expect(hit.damage).toBeGreaterThan(0);
      expect(hit.damage).toBeLessThan(hit.rawDamage);
    }
  });

  it("resolves a hit against the arc facing its source, not the others", () => {
    // Every other arc at full power; the struck (starboard) arc is bare.
    const engagement = engage(scenario(salvo(1, 5)), {
      bow: 30,
      stern: 30,
      port: 30,
      starboard: 0,
    });
    engagement.advance(20);
    const [hit] = hitsTaken(engagement);
    expect(hit?.damage).toBe(hit?.rawDamage);
  });

  it("lets kinetic rounds partly bleed through even a full-strength arc", () => {
    // Hornet guns are kinetic.
    const engagement = engage(scenario(drones(2)), { port: 30 });
    engagement.advance(20);
    // The drones orbit, so only the hits on the full-strength port arc count here.
    const hits = hitsTaken(engagement).filter((hit) => hit.arc === "port");
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) {
      expect(hit.damage).toBeGreaterThan(0);
      expect(hit.damage).toBeLessThan(hit.rawDamage);
    }
  });
});

describe("shield damage by weapon type", () => {
  it("stops energy outright at full strength, blunts missiles and lets some kinetic through", () => {
    expect(shieldedDamage(10, "energy", 1)).toBe(0);
    const missile = shieldedDamage(10, "missile", 1);
    const kinetic = shieldedDamage(10, "kinetic", 1);
    expect(missile).toBeGreaterThan(0);
    expect(missile).toBeLessThan(10);
    expect(kinetic).toBeGreaterThan(missile);
    expect(kinetic).toBeLessThan(10);
  });

  it("lets everything through an arc with no strength, and less through a stronger one", () => {
    for (const type of ["energy", "kinetic", "missile"] as const) {
      expect(shieldedDamage(10, type, 0)).toBe(10);
      expect(shieldedDamage(10, type, 0.8)).toBeLessThan(shieldedDamage(10, type, 0.3));
    }
  });
});

describe("shield ramp", () => {
  const strength = (engagement: Engagement, arc: Arc): number =>
    engagement.snapshot().shields.arcs[arc].strength;

  it("ramps an arc up over a few seconds after rebalancing, not instantly", () => {
    const engagement = engage(scenario(), { port: 0, starboard: 20 });
    engagement.advance(10);
    expect(strength(engagement, "port")).toBe(0);

    setArc(engagement, "port", 20);
    engagement.advance(0.5);
    const early = strength(engagement, "port");
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(0.5);

    engagement.advance(1);
    expect(strength(engagement, "port")).toBeGreaterThan(early);
    expect(strength(engagement, "port")).toBeLessThan(1);

    engagement.advance(3);
    expect(strength(engagement, "port")).toBe(1);
  });

  it("drops every arc when the reactor is scrammed and the battery runs dry", () => {
    const engagement = createEngagement(scenario(), 1);
    engagement.submit({ type: "scram" });
    engagement.advance(30);
    for (const arc of arcs) expect(strength(engagement, arc)).toBe(0);
  });

  it("boosting an arc moves power from the other arcs, and it ramps stronger", () => {
    const engagement = engage(scenario());
    const before = engagement.snapshot();
    engagement.submit({ type: "boostShieldArc", arc: "starboard" });
    engagement.advance(5);
    const after = engagement.snapshot();
    const total = (s: typeof before): number =>
      arcs.reduce((sum, arc) => sum + s.power.bus[arcBusLine[arc]].allocation, 0);
    expect(total(after)).toBe(total(before));
    expect(after.power.bus.shieldStarboard.allocation).toBeGreaterThan(
      before.power.bus.shieldStarboard.allocation,
    );
    expect(after.power.bus.shieldPort.allocation).toBeLessThan(
      before.power.bus.shieldPort.allocation,
    );
    expect(after.shields.arcs.starboard.strength).toBeGreaterThan(
      before.shields.arcs.starboard.strength,
    );
    expect(after.shields.arcs.port.strength).toBeLessThan(before.shields.arcs.port.strength);
  });

  it("balancing shares the shield power equally", () => {
    const engagement = engage(scenario(), { bow: 30, stern: 2, port: 0, starboard: 8 });
    engagement.submit({ type: "balanceShieldArcs" });
    engagement.advance(1);
    const bus = engagement.snapshot().power.bus;
    for (const arc of arcs) expect(bus[arcBusLine[arc]].allocation).toBe(10);
  });

  it("balances in whole PU without losing any", () => {
    const engagement = engage(scenario(), { bow: 30, stern: 3, port: 0, starboard: 8 });
    engagement.submit({ type: "balanceShieldArcs" });
    engagement.advance(1);
    const bus = engagement.snapshot().power.bus;
    expect(arcs.map((arc) => bus[arcBusLine[arc]].allocation)).toEqual([11, 10, 10, 10]);
  });
});

describe("shield overload", () => {
  it("gives the arc a burst above its rating that wears off", () => {
    const engagement = engage(scenario(), { bow: 20 });
    engagement.advance(5);
    engagement.submit({ type: "overloadShieldArc", arc: "bow" });
    engagement.advance(0.1);
    expect(ofType(engagement.drainEvents(), "shieldOverloaded")).toEqual([
      expect.objectContaining({ arc: "bow" }),
    ]);
    expect(engagement.snapshot().shields.arcs.bow.strength).toBeGreaterThan(1);

    engagement.advance(10);
    expect(engagement.snapshot().shields.arcs.bow.strength).toBeLessThanOrEqual(1);
  });

  it("can burn out the generator, taking the arc down for a while", () => {
    // Overload back to back until the generator burns out.
    const engagement = engage(scenario(), { bow: 20 });
    engagement.advance(5);
    let burnedOut: Extract<DomainEvent, { type: "shieldBurnedOut" }> | undefined;
    for (let i = 0; i < 20 && !burnedOut; i += 1) {
      engagement.submit({ type: "overloadShieldArc", arc: "bow" });
      engagement.advance(6);
      burnedOut = ofType(engagement.drainEvents(), "shieldBurnedOut")[0];
    }
    expect(burnedOut).toEqual(expect.objectContaining({ arc: "bow" }));
    expect(engagement.snapshot().shields.arcs.bow.strength).toBe(0);

    // A burned-out generator can't be overloaded, and stays down even with power.
    engagement.submit({ type: "overloadShieldArc", arc: "bow" });
    engagement.advance(5);
    expect(ofType(engagement.drainEvents(), "shieldOverloaded")).toEqual([]);
    expect(engagement.snapshot().shields.arcs.bow.strength).toBe(0);

    engagement.advance(60);
    expect(ofType(engagement.drainEvents(), "shieldRestored")).toEqual([
      expect.objectContaining({ arc: "bow" }),
    ]);
    expect(engagement.snapshot().shields.arcs.bow.strength).toBe(1);
  });

  it("is the same for the same seed and commands", () => {
    const run = (): DomainEvent[] => {
      const engagement = engage(scenario(salvo(3, 4)), { starboard: 20 });
      for (let i = 0; i < 6; i += 1) {
        engagement.submit({ type: "overloadShieldArc", arc: "starboard" });
        engagement.advance(6);
      }
      return engagement.drainEvents();
    };
    expect(run()).toEqual(run());
  });
});
