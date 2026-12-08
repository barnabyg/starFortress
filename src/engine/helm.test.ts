import { describe, expect, it } from "vitest";
import { createEngagement, type Scenario } from "./index.ts";

const empty: Scenario = { id: "helm", name: "Helm", waves: [] };

describe("helm", () => {
  it("rotates the ship to an ordered heading at about 8 s per 90°", () => {
    const engagement = createEngagement(empty, 1);
    engagement.submit({ type: "setHeading", heading: 90 });
    engagement.advance(4);
    const halfway = engagement.snapshot().ship.heading;
    expect(halfway).toBeGreaterThan(40);
    expect(halfway).toBeLessThan(50);
    engagement.advance(4.2);
    expect(engagement.snapshot().ship.heading).toBeCloseTo(90, 5);
    expect(engagement.snapshot().helm.targetHeading).toBeNull();
  });

  it("turns the short way round", () => {
    const engagement = createEngagement(empty, 1);
    engagement.submit({ type: "setHeading", heading: 300 });
    engagement.advance(2);
    const heading = engagement.snapshot().ship.heading;
    expect(heading).toBeGreaterThan(300);
    expect(heading).toBeLessThan(360);
  });

  it("thrust makes enemy guns miss, at a power and heat cost", () => {
    const hornets: Scenario = {
      id: "hornets",
      name: "Hornets",
      startingHull: 10_000,
      waves: [
        { id: "h", enemy: "hornet", count: 6, bearing: 0, range: 1_600, startTime: 0, spread: 5 },
      ],
    };
    const run = (thrust: number) => {
      const engagement = createEngagement(hornets, 7);
      engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
      engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
      engagement.submit({ type: "setBusAllocation", system: "drive", power: 16 });
      engagement.submit({ type: "setThrust", thrust });
      engagement.advance(60);
      const hits = engagement.drainEvents().filter((e) => e.type === "hitTaken").length;
      return { hits, snapshot: engagement.snapshot() };
    };
    const still = run(0);
    const burning = run(1);
    expect(burning.snapshot.helm.thrust).toBe(1);
    expect(burning.hits).toBeLessThan(still.hits * 0.7);
    expect(burning.snapshot.heat.level).toBeGreaterThan(still.snapshot.heat.level);

    // Thrust is capped by the power on the drive line.
    const starved = createEngagement(empty, 1);
    starved.submit({ type: "setBusAllocation", system: "drive", power: 8 });
    starved.submit({ type: "setThrust", thrust: 1 });
    starved.advance(1);
    expect(starved.snapshot().helm.thrust).toBeCloseTo(0.5, 5);
  });

  it("does not rotate or thrust with the drive offline or unpowered", () => {
    const offline = createEngagement(empty, 1);
    offline.submit({ type: "setDriveOnline", online: false });
    offline.submit({ type: "setHeading", heading: 90 });
    offline.submit({ type: "setThrust", thrust: 1 });
    offline.advance(10);
    expect(offline.snapshot().ship.heading).toBe(0);
    expect(offline.snapshot().helm.thrust).toBe(0);
    expect(offline.snapshot().helm.status).toBe("offline");
    // The order is held and carried out once the drive is back.
    expect(offline.snapshot().helm.targetHeading).toBe(90);
    offline.submit({ type: "setDriveOnline", online: true });
    offline.advance(10);
    expect(offline.snapshot().ship.heading).toBeCloseTo(90, 5);

    const unpowered = createEngagement(empty, 1);
    unpowered.submit({ type: "setBusAllocation", system: "drive", power: 0 });
    unpowered.submit({ type: "setHeading", heading: 90 });
    unpowered.advance(10);
    expect(unpowered.snapshot().ship.heading).toBe(0);
    expect(unpowered.snapshot().helm.status).toBe("unpowered");
  });
});
