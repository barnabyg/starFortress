import { describe, expect, it } from "vitest";
import { createEngagement, type Engagement, type Scenario } from "./index.ts";

/** No enemies: power behaviour only. */
const quiet: Scenario = { id: "quiet", name: "Quiet", waves: [] };

const start = (seed = 1, scenario: Scenario = quiet): Engagement =>
  createEngagement(scenario, seed);

describe("reactor", () => {
  it("starts at nominal and each mode settles at its output", () => {
    const engagement = start();
    engagement.advance(5);
    expect(engagement.snapshot().power.reactor.output).toBe(100);

    engagement.submit({ type: "setReactorMode", mode: "standby" });
    engagement.advance(10);
    expect(engagement.snapshot().power.reactor.output).toBe(40);

    engagement.submit({ type: "setReactorMode", mode: "overdrive" });
    engagement.advance(10);
    expect(engagement.snapshot().power.reactor.output).toBe(130);
  });
});

const stress = (engagement: Engagement): number =>
  engagement.snapshot().power.reactor.containmentStress;

describe("containment", () => {
  it("overdrive raises containment stress and nominal lets it fall", () => {
    const engagement = start();
    engagement.advance(10);
    expect(stress(engagement)).toBe(0);

    engagement.submit({ type: "setReactorMode", mode: "overdrive" });
    engagement.advance(20);
    const raised = stress(engagement);
    expect(raised).toBeGreaterThan(0.2);

    engagement.submit({ type: "setReactorMode", mode: "nominal" });
    engagement.advance(10);
    expect(stress(engagement)).toBeLessThan(raised);
  });

  it("warns once when stress crosses the threshold", () => {
    const engagement = start(5);
    engagement.submit({ type: "setReactorMode", mode: "overdrive" });
    engagement.advance(35);
    expect(stress(engagement)).toBeLessThan(0.6);
    expect(engagement.drainEvents()).toEqual([]);

    engagement.advance(10);
    const warnings = engagement.drainEvents().filter((e) => e.type === "containmentWarning");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.stress).toBeGreaterThanOrEqual(0.6);
  });

  it("sustained overdrive above the threshold brings containment faults", () => {
    const faultsBySeed = [1, 2, 3, 4, 5].map((seed) => {
      const engagement = start(seed);
      engagement.submit({ type: "setReactorMode", mode: "overdrive" });
      engagement.advance(60);
      return engagement.drainEvents().filter((e) => e.type === "containmentFault").length;
    });
    expect(faultsBySeed.some((n) => n > 0)).toBe(true);
  });

  it("a containment breach takes the reactor offline for good", () => {
    const engagement = start(2);
    engagement.submit({ type: "setReactorMode", mode: "overdrive" });
    engagement.advance(120);
    const types = engagement.drainEvents().map((e) => e.type);
    expect(types.filter((t) => t === "containmentBreached")).toHaveLength(1);
    expect(engagement.snapshot().power.reactor.status).toBe("breached");

    engagement.submit({ type: "setReactorMode", mode: "nominal" });
    engagement.advance(60);
    expect(engagement.snapshot().power.reactor.output).toBe(0);
  });
});

describe("SCRAM", () => {
  it("drops output to zero at once and lets stress bleed off", () => {
    const engagement = start();
    engagement.submit({ type: "setReactorMode", mode: "overdrive" });
    engagement.advance(30);
    const before = stress(engagement);
    engagement.drainEvents();

    engagement.submit({ type: "scram" });
    engagement.advance(0.05);
    expect(engagement.snapshot().power.reactor.output).toBe(0);
    expect(engagement.drainEvents().map((e) => e.type)).toContain("reactorScrammed");

    engagement.advance(5);
    expect(engagement.snapshot().power.reactor.output).toBe(0);
    expect(stress(engagement)).toBeLessThan(before);
  });

  it("a restart takes the configured delay before output returns", () => {
    const engagement = start();
    engagement.submit({ type: "scram" });
    engagement.advance(10);

    engagement.submit({ type: "setReactorMode", mode: "nominal" });
    engagement.advance(44.9);
    expect(engagement.snapshot().power.reactor.output).toBe(0);
    expect(engagement.snapshot().power.reactor.status).toBe("restarting");

    engagement.advance(0.2);
    expect(engagement.drainEvents().map((e) => e.type)).toContain("reactorRestarted");
    engagement.advance(5);
    expect(engagement.snapshot().power.reactor.output).toBe(100);
  });
});

const battery = (engagement: Engagement): number => engagement.snapshot().power.battery.charge;

describe("battery", () => {
  it("drains on a deficit and recharges from a surplus", () => {
    const engagement = start();
    // Default sliders sum to 93 PU, but the idle drive draws only its 4 PU attitude reserve.
    expect(engagement.snapshot().power.demand).toBe(89);
    expect(battery(engagement)).toBe(200);

    // Demand 89 + 15 + 24 = 128 PU against 100 PU: 28 PU/s from the battery.
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 30 });
    engagement.submit({ type: "setBusAllocation", system: "rail", power: 30 });
    engagement.advance(3);
    expect(engagement.snapshot().power.demand).toBe(128);
    expect(battery(engagement)).toBeCloseTo(200 - 28 * 3, 0);
    expect(engagement.snapshot().power.brownOut).toBe(false);

    // Demand 128 - 30 - 30 = 68 PU: a 32 PU surplus, charging at most 25 PU/s.
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
    const low = battery(engagement);
    engagement.advance(2);
    expect(battery(engagement)).toBeCloseTo(low + 25 * 2, 0);
  });

  it("slider allocations are clamped to the slider range", () => {
    const engagement = start();
    engagement.submit({ type: "setBusAllocation", system: "drive", power: 500 });
    engagement.submit({ type: "setBusAllocation", system: "sensors", power: -3 });
    engagement.advance(0.05);
    const bus = engagement.snapshot().power.bus;
    expect(bus.drive.allocation).toBe(30);
    expect(bus.sensors.allocation).toBe(0);
  });
});

describe("brown-out", () => {
  const order = [
    "pd",
    "shieldBow",
    "shieldStarboard",
    "shieldPort",
    "shieldStern",
    "sensors",
    "lifeSupport",
    "damageControl",
    "rail",
    "launchers",
    "lance",
    "drive",
    "ftl",
  ] as const;

  it("with the battery empty, sheds systems from the bottom of the priority list", () => {
    const engagement = start();
    engagement.submit({ type: "setBrownOutPriority", order: [...order] });
    // Standby gives 40 PU against 89 PU demand: the battery covers about 4 s.
    engagement.submit({ type: "setReactorMode", mode: "standby" });
    engagement.advance(3);
    expect(engagement.drainEvents()).toEqual([]);

    engagement.advance(3);
    const started = engagement.drainEvents().filter((e) => e.type === "brownOutStarted");
    // Shed from the bottom until the rest fits in 40 PU (lance draws nothing).
    const shed = [
      "drive",
      "launchers",
      "rail",
      "damageControl",
      "lifeSupport",
      "sensors",
      "shieldStern",
    ];
    expect(started).toEqual([expect.objectContaining({ systems: [...shed, "shieldPort"] })]);

    const { bus, brownOut } = engagement.snapshot().power;
    expect(brownOut).toBe(true);
    expect(bus.pd).toEqual({ allocation: 15, request: null, delivered: 15, powered: true });
    expect(bus.shieldStarboard.powered).toBe(true);
    expect(bus.shieldPort).toEqual({
      allocation: 10,
      request: null,
      delivered: 0,
      powered: false,
    });
    expect(bus.drive.powered).toBe(false);
  });

  it("ends when supply covers demand again, restoring every system", () => {
    const engagement = start();
    engagement.submit({ type: "setReactorMode", mode: "standby" });
    engagement.advance(10);
    expect(engagement.snapshot().power.brownOut).toBe(true);
    engagement.drainEvents();

    engagement.submit({ type: "setReactorMode", mode: "nominal" });
    engagement.advance(5);
    expect(engagement.drainEvents().map((e) => e.type)).toEqual(["brownOutEnded"]);
    const { bus, brownOut } = engagement.snapshot().power;
    expect(brownOut).toBe(false);
    expect(Object.values(bus).every((line) => line.powered)).toBe(true);
  });

  it("a reordered priority list changes which systems are shed", () => {
    const engagement = start();
    engagement.submit({ type: "setBrownOutPriority", order: [...order].reverse() });
    engagement.submit({ type: "setReactorMode", mode: "standby" });
    engagement.advance(10);
    const { bus } = engagement.snapshot().power;
    expect(bus.pd.powered).toBe(false);
    expect(bus.drive.powered).toBe(true);
  });

  it("ignores a priority list that is not a full ordering", () => {
    const engagement = start();
    const before = engagement.snapshot().power.priority;
    engagement.submit({ type: "setBrownOutPriority", order: ["pd", "pd"] });
    engagement.advance(0.05);
    expect(engagement.snapshot().power.priority).toEqual(before);
  });
});

describe("lance capacitors", () => {
  it("charge from the power delivered to the lance, up to capacity", () => {
    const engagement = start();
    engagement.submit({ type: "setBusAllocation", system: "lance", power: 10 });
    engagement.advance(5);
    expect(engagement.snapshot().power.capacitor.charge).toBeCloseTo(50, 0);
    engagement.advance(60);
    expect(engagement.snapshot().power.capacitor.charge).toBe(240);
  });
});

describe("replay", () => {
  it("the same seed and the same commands give an identical event log", () => {
    const play = (): Engagement => {
      const engagement = createEngagement(
        {
          id: "replay",
          name: "Replay",
          waves: [{ id: "w", enemy: "hornet", count: 4, bearing: 30, range: 40_000, startTime: 2 }],
        },
        99,
      );
      engagement.submit({ type: "setReactorMode", mode: "overdrive" });
      engagement.submit({ type: "setBusAllocation", system: "pd", power: 30 });
      engagement.advance(50);
      engagement.submit({ type: "setReactorMode", mode: "standby" });
      engagement.advance(10);
      engagement.submit({ type: "scram" });
      engagement.advance(5);
      engagement.submit({ type: "setReactorMode", mode: "nominal" });
      engagement.advance(60);
      return engagement;
    };
    const a = play();
    const b = play();
    const log = a.drainEvents();
    expect(log.map((e) => e.type)).toEqual(
      expect.arrayContaining(["containmentWarning", "brownOutStarted", "reactorScrammed"]),
    );
    expect(b.drainEvents()).toEqual(log);
    expect(b.snapshot()).toEqual(a.snapshot());
  });
});
