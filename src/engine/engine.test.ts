import { describe, expect, it } from "vitest";
import { createEngagement, enemyTypes, range, type Engagement, type Scenario } from "./index.ts";
import type { System } from "./system.ts";
import { threats } from "./systems/threats.ts";

const droneWave: Scenario = {
  id: "test-drones",
  name: "Test drones",
  // Rails on manual so they do not shoot the drones these tests watch.
  railMode: "manual",
  waves: [{ id: "w1", enemy: "hornet", count: 3, bearing: 90, range: 30_000, startTime: 5 }],
};

describe("waves and contacts", () => {
  it("a wave arrives at its start time and its contacts are detected", () => {
    const engagement = createEngagement(droneWave, 1);

    engagement.advance(4.9);
    expect(engagement.drainEvents().filter((e) => e.type === "waveArrived")).toEqual([]);

    engagement.advance(0.2);
    const events = engagement.drainEvents();
    expect(events.filter((e) => e.type === "waveArrived")).toEqual([
      expect.objectContaining({ type: "waveArrived", waveId: "w1", enemy: "hornet", count: 3 }),
    ]);
    const detected = events.filter((e) => e.type === "contactDetected");
    expect(detected).toHaveLength(3);
    for (const event of detected) {
      expect(event.bearing).toBeGreaterThan(80);
      expect(event.bearing).toBeLessThan(100);
      expect(event.range).toBeGreaterThan(25_000);
      expect(event.range).toBeLessThan(35_000);
    }
    expect(engagement.snapshot().contacts).toHaveLength(3);
  });

  it("a wave's contacts start with the type's hull, or the wave's own when it sets one", () => {
    const hulls: number[] = [];
    const probe: System = {
      id: "probe",
      tick: ({ world }) => {
        hulls.splice(0, hulls.length, ...world.contacts.map((c) => c.hull));
      },
    };
    const scenario: Scenario = {
      id: "hulls",
      name: "Hulls",
      waves: [
        { id: "a", enemy: "frigate", count: 1, bearing: 0, range: 20_000, startTime: 0 },
        { id: "b", enemy: "frigate", count: 1, bearing: 90, range: 20_000, startTime: 0, hull: 5 },
      ],
    };
    createEngagement(scenario, 1, { systems: [threats, probe] }).advance(0.1);
    expect(hulls).toEqual([enemyTypes.frigate.hull, 5]);
  });
});

const contactRange = (engagement: Engagement, id: string): number => {
  const contact = engagement.snapshot().contacts.find((c) => c.id === id);
  if (!contact) throw new Error(`no contact ${id}`);
  return range({ x: 0, y: 0 }, contact.position);
};

describe("drone movement", () => {
  it("drones close on the ship at their speed and hold at standoff range", () => {
    const engagement = createEngagement(droneWave, 1);
    // PD off, or it shoots them down before they reach standoff.
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.advance(5);
    const start = contactRange(engagement, "w1-1");

    engagement.advance(10);
    expect(start - contactRange(engagement, "w1-1")).toBeCloseTo(enemyTypes.hornet.speed * 10, 0);

    engagement.advance(600);
    expect(contactRange(engagement, "w1-1")).toBeCloseTo(enemyTypes.hornet.standoffRange, 0);
  });

  it("a contact beyond sensor range is detected only once it closes", () => {
    const farWave: Scenario = {
      id: "far",
      name: "Far",
      waves: [{ id: "far", enemy: "hornet", count: 1, bearing: 200, range: 75_000, startTime: 0 }],
    };
    const engagement = createEngagement(farWave, 7);
    engagement.advance(1);
    expect(engagement.drainEvents().map((e) => e.type)).toEqual(["waveArrived"]);
    expect(engagement.snapshot().contacts[0]?.detected).toBe(false);

    engagement.advance(120);
    const detected = engagement.drainEvents().filter((e) => e.type === "contactDetected");
    expect(detected).toHaveLength(1);
    expect(detected[0]?.range).toBeLessThanOrEqual(60_000);
    expect(engagement.snapshot().contacts[0]?.detected).toBe(true);
  });
});

describe("alert condition", () => {
  it("goes from green to yellow on first detection and red when a threat closes", () => {
    const engagement = createEngagement(droneWave, 3);
    expect(engagement.snapshot().alert).toBe("green");

    engagement.advance(5);
    expect(engagement.snapshot().alert).toBe("yellow");

    engagement.advance(60);
    expect(engagement.snapshot().alert).toBe("red");
    expect(
      engagement
        .drainEvents()
        .filter((e) => e.type === "alertChanged")
        .map((e) => e.condition),
    ).toEqual(["yellow", "red"]);
  });
});

describe("determinism and time", () => {
  const run = (seed: number, slices: number[], scale = 1): Engagement => {
    const engagement = createEngagement(droneWave, seed);
    engagement.setTimeScale(scale);
    for (const seconds of slices) engagement.advance(seconds);
    return engagement;
  };

  it("the same seed gives an identical event log and world however time is sliced", () => {
    const a = run(42, Array<number>(600).fill(1 / 60));
    const b = run(42, [3, 7]);
    expect(a.drainEvents()).toEqual(b.drainEvents());
    expect(a.snapshot()).toEqual(b.snapshot());
  });

  it("a different seed places the wave differently", () => {
    expect(run(1, [10]).snapshot().contacts).not.toEqual(run(2, [10]).snapshot().contacts);
  });

  it("time scaling slows the clock without changing outcomes", () => {
    const slow = run(42, Array<number>(100).fill(1), 0.1);
    expect(slow.snapshot().time).toBeCloseTo(10, 6);

    const normal = run(42, [10]);
    expect(slow.drainEvents()).toEqual(normal.drainEvents());
    expect(slow.snapshot()).toEqual(normal.snapshot());
  });

  it("a time scale of zero pauses the engagement", () => {
    expect(run(42, [60], 0).snapshot().time).toBe(0);
  });

  it("snapshots are immutable and detached from the running world", () => {
    const engagement = run(42, [6]);
    const snapshot = engagement.snapshot();
    expect(Object.isFrozen(snapshot.contacts[0]?.position)).toBe(true);
    engagement.advance(5);
    expect(snapshot.time).toBe(6);
  });
});

describe("player view", () => {
  const oneDrone: Scenario = {
    id: "view",
    name: "View",
    waves: [{ id: "w", enemy: "hornet", count: 1, bearing: 0, range: 5_000, startTime: 0 }],
  };

  it("without systems that hide anything, every contact is identified with its size class", () => {
    const engagement = createEngagement(oneDrone, 1, { systems: [threats] });
    engagement.advance(0.1);
    expect(engagement.snapshot().contacts[0]).toMatchObject({
      kind: "hornet",
      identified: true,
      sizeClass: "small",
    });
  });

  it("systems shape the snapshot through their view hook, on a copy of the world", () => {
    const veil: System = {
      id: "veil",
      tick: () => undefined,
      view: (view) => {
        for (const contact of view.contacts) {
          contact.kind = null;
          contact.identified = false;
        }
      },
    };
    const engagement = createEngagement(oneDrone, 1, { systems: [threats, veil] });
    engagement.advance(0.1);
    expect(engagement.snapshot().contacts[0]).toMatchObject({ kind: null, identified: false });
    engagement.advance(0.1);
    expect(engagement.snapshot().contacts[0]?.kind).toBeNull();
  });
});
