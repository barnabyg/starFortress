import { describe, expect, it } from "vitest";
import { createEngagement, type DomainEvent, type Engagement, type Scenario } from "./index.ts";

/** One hornet far out, flying straight in from the north-east. */
const farDrone: Scenario = {
  id: "far-drone",
  name: "Far drone",
  railMode: "manual",
  waves: [{ id: "w1", enemy: "hornet", count: 1, bearing: 45, range: 70_000, startTime: 0 }],
};

const start = (scenario: Scenario, sensorPower: number, seed = 1): Engagement => {
  const engagement = createEngagement(scenario, seed);
  // PD off so the contact lives long enough to watch.
  engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
  engagement.submit({ type: "setBusAllocation", system: "sensors", power: sensorPower });
  return engagement;
};

/** Advance in 0.5 s steps until an event of `type` appears; returns it. */
const runUntil = <T extends DomainEvent["type"]>(
  engagement: Engagement,
  type: T,
  limit = 300,
): Extract<DomainEvent, { type: T }> => {
  for (let t = 0; t < limit; t += 0.5) {
    engagement.advance(0.5);
    const found = engagement.drainEvents().find((e) => e.type === type);
    if (found) return found as Extract<DomainEvent, { type: T }>;
  }
  throw new Error(`no ${type} within ${limit} s`);
};

describe("detection", () => {
  it("more sensor power detects a wave earlier and further out", () => {
    const weak = runUntil(start(farDrone, 2), "contactDetected");
    const strong = runUntil(start(farDrone, 16), "contactDetected");

    expect(strong.time).toBeLessThan(weak.time);
    expect(strong.range).toBeGreaterThan(weak.range + 10_000);
  });

  it("damaged sensors detect later than intact ones at the same power", () => {
    const intact = runUntil(start(farDrone, 8), "contactDetected");
    const damaged = runUntil(start({ ...farDrone, sensorDamage: 0.6 }, 8), "contactDetected");

    expect(damaged.time).toBeGreaterThan(intact.time);
    expect(damaged.range).toBeLessThan(intact.range);
  });

  it("unpowered sensors still pick up a close contact passively", () => {
    const close: Scenario = {
      ...farDrone,
      waves: [{ id: "w1", enemy: "hornet", count: 1, bearing: 45, range: 10_000, startTime: 0 }],
    };
    const detected = runUntil(start(close, 0), "contactDetected", 5);
    expect(detected.range).toBeGreaterThan(9_000);
  });
});

describe("identification", () => {
  it("a contact is detected as an unknown with a size class, then identified", () => {
    const engagement = start(farDrone, 8);
    const detected = runUntil(engagement, "contactDetected");
    expect(detected).toMatchObject({ contactId: "w1-1", sizeClass: "small" });
    expect(detected).not.toHaveProperty("kind");

    const unknown = engagement.snapshot().contacts[0];
    expect(unknown).toMatchObject({ detected: true, identified: false, kind: null });
    expect(unknown?.sizeClass).toBe("small");

    const identified = runUntil(engagement, "contactIdentified", 30);
    expect(identified).toMatchObject({ contactId: "w1-1", kind: "hornet" });
    expect(identified.time).toBeGreaterThan(detected.time);
    expect(engagement.snapshot().contacts[0]).toMatchObject({ identified: true, kind: "hornet" });
  });

  it("undetected contacts reveal nothing about their type", () => {
    const engagement = start(farDrone, 8);
    engagement.advance(0.5);
    expect(engagement.snapshot().contacts[0]).toMatchObject({ detected: false, kind: null });
  });

  it("more sensor power identifies a contact sooner after detection", () => {
    const delay = (power: number): number => {
      const engagement = start(farDrone, power);
      const detected = runUntil(engagement, "contactDetected");
      return runUntil(engagement, "contactIdentified").time - detected.time;
    };
    expect(delay(12)).toBeLessThan(delay(3));
  });
});

describe("sensor mode", () => {
  const startIn = (mode: "passive" | "active", scenario = farDrone): Engagement => {
    const engagement = start(scenario, 8);
    engagement.submit({ type: "setSensorMode", mode });
    return engagement;
  };

  it("starts passive", () => {
    const engagement = start(farDrone, 8);
    engagement.advance(0.5);
    expect(engagement.snapshot().sensors.mode).toBe("passive");
  });

  it("going active detects a contact earlier and further out at the same power", () => {
    const passive = runUntil(startIn("passive"), "contactDetected");
    const active = runUntil(startIn("active"), "contactDetected");

    expect(active.time).toBeLessThan(passive.time);
    expect(active.range).toBeGreaterThan(passive.range + 10_000);
  });

  it("going active identifies a detected contact sooner at the same power", () => {
    // Close enough that both modes detect it at once, so only identification differs.
    const close: Scenario = {
      ...farDrone,
      waves: [{ id: "w1", enemy: "hornet", count: 1, bearing: 45, range: 30_000, startTime: 0 }],
    };
    const delay = (mode: "passive" | "active"): number => {
      const engagement = startIn(mode, close);
      const detected = runUntil(engagement, "contactDetected");
      return runUntil(engagement, "contactIdentified").time - detected.time;
    };
    expect(delay("active")).toBeLessThan(delay("passive"));
  });

  it("announces the switch once, and not when the mode is unchanged", () => {
    const engagement = start(farDrone, 8);
    engagement.submit({ type: "setSensorMode", mode: "passive" });
    engagement.advance(0.1);
    engagement.submit({ type: "setSensorMode", mode: "active" });
    engagement.advance(0.1);
    engagement.submit({ type: "setSensorMode", mode: "passive" });
    engagement.advance(0.1);
    const switches = engagement.drainEvents().filter((e) => e.type === "sensorModeChanged");
    expect(switches.map((e) => e.mode)).toEqual(["active", "passive"]);
  });
});
