import { describe, expect, it } from "vitest";
import { createEngagement, type Engagement, type Scenario } from "./index.ts";

/** No enemies: heat behaviour only. */
const quiet: Scenario = { id: "quiet", name: "Quiet", waves: [] };

const level = (engagement: Engagement): number => engagement.snapshot().heat.level;

describe("heat sink", () => {
  it("fills with power use while the radiators are retracted", () => {
    const engagement = createEngagement(quiet, 1);
    expect(engagement.snapshot().heat.radiators.extended).toBe(false);
    engagement.advance(10);
    const after10 = level(engagement);
    expect(after10).toBeGreaterThan(0);
    expect(engagement.snapshot().heat.netRate).toBeGreaterThan(0);

    engagement.advance(10);
    expect(level(engagement)).toBeGreaterThan(after10);
  });

  it("fills faster with more power on the bus", () => {
    const light = createEngagement(quiet, 1);
    const heavy = createEngagement(quiet, 1);
    heavy.submit({ type: "setBusAllocation", system: "pd", power: 30 });
    light.advance(10);
    heavy.advance(10);
    expect(level(heavy)).toBeGreaterThan(level(light));
  });

  it("fills faster in overdrive", () => {
    const nominal = createEngagement(quiet, 1);
    const overdrive = createEngagement(quiet, 1);
    overdrive.submit({ type: "setReactorMode", mode: "overdrive" });
    nominal.advance(20);
    overdrive.advance(20);
    expect(level(overdrive)).toBeGreaterThan(level(nominal) + 100);
  });

  it("extended radiators shed heat about three times faster than retracted ones", () => {
    const engagement = createEngagement(quiet, 1);
    engagement.advance(40);
    const hot = engagement.snapshot().heat;
    // Retracted: still rising. Extended: falling.
    expect(hot.netRate).toBeGreaterThan(0);
    expect(hot.radiators.extended).toBe(false);

    engagement.submit({ type: "setRadiators", extended: true });
    engagement.advance(1);
    const extended = engagement.snapshot().heat;
    expect(extended.radiators.extended).toBe(true);
    expect(extended.dissipation).toBeCloseTo(hot.dissipation * 3, 5);
    expect(extended.netRate).toBeLessThan(0);
    engagement.advance(10);
    expect(level(engagement)).toBeLessThan(hot.level);
  });

  it("a scenario can start with the radiators extended", () => {
    const engagement = createEngagement({ ...quiet, radiatorsExtended: true }, 1);
    engagement.advance(10);
    expect(engagement.snapshot().heat.radiators.extended).toBe(true);
    expect(level(engagement)).toBe(0);
  });
});

/** Overdrive with a heavy bus and retracted radiators fills the sink in well under 45 s. */
const overheat = (): Engagement => {
  const engagement = createEngagement({ ...quiet, reactorMode: "overdrive" }, 1);
  engagement.submit({ type: "setBusAllocation", system: "pd", power: 30 });
  engagement.submit({ type: "setBusAllocation", system: "rail", power: 30 });
  engagement.advance(45);
  return engagement;
};

describe("heat critical", () => {
  it("a full heat sink throttles every system and fires heat-critical once", () => {
    const engagement = overheat();
    const heat = engagement.snapshot().heat;
    expect(heat.throttled).toBe(true);
    expect(heat.level).toBe(heat.capacity);
    const critical = engagement.drainEvents().filter((e) => e.type === "heatCritical");
    expect(critical).toHaveLength(1);

    const { bus } = engagement.snapshot().power;
    expect(bus.pd.delivered).toBeCloseTo(15, 5);
    expect(bus.rail.delivered).toBeCloseTo(15, 5);
    // Throttled to the 15 PU reference: full power-wise (a hot sink may also have started a fire).
    const snapshot = engagement.snapshot();
    expect(snapshot.pd.effectiveness).toBeCloseTo(snapshot.damageControl.performance.pd, 5);
  });

  it("systems recover once the sink cools below the throttle release level", () => {
    const engagement = overheat();
    engagement.drainEvents();
    engagement.submit({ type: "setReactorMode", mode: "nominal" });
    engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
    engagement.submit({ type: "setRadiators", extended: true });
    engagement.advance(60);
    expect(engagement.snapshot().heat.throttled).toBe(false);
    expect(engagement.snapshot().power.bus.pd.delivered).toBe(30);
    expect(engagement.drainEvents().map((e) => e.type)).toContain("heatCriticalCleared");
  });
});

describe("coolant dump", () => {
  it("empties the sink instantly and only once per engagement", () => {
    const engagement = createEngagement(quiet, 1);
    engagement.advance(30);
    expect(level(engagement)).toBeGreaterThan(0);
    expect(engagement.snapshot().heat.coolantAvailable).toBe(true);

    engagement.submit({ type: "dumpCoolant" });
    engagement.advance(0.05);
    // One tick of new heat on top of an empty sink.
    expect(level(engagement)).toBeLessThan(5);
    expect(engagement.snapshot().heat.coolantAvailable).toBe(false);
    const dumped = engagement.drainEvents().filter((e) => e.type === "coolantDumped");
    expect(dumped).toHaveLength(1);
    expect(dumped[0]?.heatDumped).toBeGreaterThan(0);

    engagement.advance(30);
    const before = level(engagement);
    engagement.submit({ type: "dumpCoolant" });
    engagement.advance(0.05);
    expect(level(engagement)).toBeGreaterThan(before);
    expect(engagement.drainEvents().filter((e) => e.type === "coolantDumped")).toEqual([]);
  });

  it("clears a heat-critical throttle", () => {
    const engagement = overheat();
    expect(engagement.snapshot().heat.throttled).toBe(true);
    engagement.submit({ type: "dumpCoolant" });
    engagement.advance(0.1);
    expect(engagement.snapshot().heat.throttled).toBe(false);
    expect(engagement.snapshot().power.bus.pd.delivered).toBe(30);
  });
});

describe("weapon heat", () => {
  const drones: Scenario = {
    id: "drones",
    name: "Drones",
    waves: [{ id: "w", enemy: "hornet", count: 6, bearing: 90, range: 4_000, startTime: 0 }],
  };

  it("PD fire adds heat", () => {
    const firing = createEngagement({ ...drones, radiatorsExtended: false }, 1);
    const idle = createEngagement(quiet, 1);
    firing.advance(3);
    idle.advance(3);
    expect(firing.snapshot().pd.mounts.some((m) => m.targetId !== null)).toBe(true);
    expect(level(firing)).toBeGreaterThan(level(idle) + 10);
  });
});

describe("radiators under fire", () => {
  /** Drones parked at standoff, PD off so they keep shooting. */
  const underFire = (extended: boolean): Engagement => {
    const engagement = createEngagement(
      {
        id: "fire",
        name: "Fire",
        radiatorsExtended: extended,
        railMode: "manual",
        startingHull: 1_000,
        waves: [{ id: "w", enemy: "hornet", count: 4, bearing: 90, range: 3_000, startTime: 0 }],
      },
      1,
    );
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.advance(60);
    return engagement;
  };

  it("enemies hit extended radiators and the damage cuts dissipation", () => {
    const engagement = underFire(true);
    const { radiators, dissipation } = engagement.snapshot().heat;
    expect(radiators.integrity).toBeLessThan(1);
    const damaged = engagement.drainEvents().filter((e) => e.type === "radiatorDamaged");
    expect(damaged.length).toBeGreaterThan(0);
    expect(damaged.at(-1)?.integrity).toBeCloseTo(radiators.integrity, 9);

    const pristine = createEngagement({ ...quiet, radiatorsExtended: true }, 1);
    pristine.advance(1);
    expect(dissipation).toBeLessThan(pristine.snapshot().heat.dissipation);
  });

  it("retracted radiators are not hit", () => {
    const engagement = underFire(false);
    expect(engagement.snapshot().heat.radiators.integrity).toBe(1);
    const events = engagement.drainEvents();
    expect(events.filter((e) => e.type === "hitTaken").length).toBeGreaterThan(30);
    expect(events.filter((e) => e.type === "radiatorDamaged")).toEqual([]);
  });
});

describe("replay", () => {
  it("same seed plus same heat commands gives an identical event log", () => {
    const run = (): Engagement => {
      const engagement = createEngagement(
        {
          id: "r",
          name: "R",
          waves: [{ id: "w", enemy: "hornet", count: 4, bearing: 90, range: 3_000, startTime: 0 }],
        },
        9,
      );
      engagement.submit({ type: "setRadiators", extended: true });
      engagement.advance(20);
      engagement.submit({ type: "dumpCoolant" });
      engagement.advance(20);
      return engagement;
    };
    const a = run();
    const b = run();
    expect(a.drainEvents()).toEqual(b.drainEvents());
    expect(a.snapshot().heat).toEqual(b.snapshot().heat);
  });
});
