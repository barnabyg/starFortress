import { describe, expect, it } from "vitest";
import { bearing, createEngagement, type DomainEvent, type Scenario } from "./index.ts";

const cruiserAt = (bearing: number, extra: Partial<Scenario> = {}): Scenario => ({
  id: "cruiser",
  name: "Cruiser",
  waves: [{ id: "k", enemy: "cruiser", count: 1, bearing, range: 16_000, startTime: 0, spread: 0 }],
  ...extra,
});

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

describe("cruisers", () => {
  it("beam the arc facing them continuously, draining it and hurting the hull", () => {
    const engagement = createEngagement(cruiserAt(90), 1);
    engagement.advance(10);
    const { arcs } = engagement.snapshot().shields;
    expect(arcs.starboard.strength).toBeLessThan(0.05);
    expect(arcs.bow.strength).toBeCloseTo(0.5, 5);
    expect(arcs.port.strength).toBeCloseTo(0.5, 5);
    const hits = ofType(engagement.drainEvents(), "hitTaken");
    expect(hits.length).toBeGreaterThan(5);
    expect(hits.every((h) => h.arc === "starboard")).toBe(true);
    expect(engagement.snapshot().hull.integrity).toBeLessThan(95);
  });

  it("a strongly powered arc holds the beam better", () => {
    const run = (power: number) => {
      const engagement = createEngagement(cruiserAt(90), 1);
      engagement.submit({ type: "setBusAllocation", system: "shieldStarboard", power });
      engagement.advance(30);
      return engagement.snapshot();
    };
    const weak = run(10);
    const strong = run(30);
    expect(strong.shields.arcs.starboard.strength).toBeGreaterThan(0.5);
    expect(strong.hull.integrity).toBeGreaterThan(weak.hull.integrity);
  });

  it("drain a different arc once the ship rotates", () => {
    const engagement = createEngagement(cruiserAt(90), 1);
    engagement.advance(5);
    expect(engagement.snapshot().shields.arcs.starboard.strength).toBeLessThan(0.05);
    engagement.submit({ type: "setHeading", heading: 90 });
    engagement.advance(15);
    const { arcs } = engagement.snapshot().shields;
    expect(arcs.bow.strength).toBeLessThan(0.05);
    // Recovering (its generator room may have taken some damage from the beam).
    expect(arcs.starboard.strength).toBeGreaterThan(0.3);
    const recent = ofType(engagement.drainEvents(), "hitTaken").slice(-3);
    expect(recent.map((h) => h.arc)).toEqual(["bow", "bow", "bow"]);
  });

  it("can be killed by rotating onto it and firing the lance", () => {
    const engagement = createEngagement(cruiserAt(120, { lanceCapacitorCharge: 240 }), 1);
    engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
    engagement.advance(0.5);
    engagement.submit({ type: "assignWeapon", weapon: "lance", targetId: "k-1" });
    engagement.advance(5);
    expect(engagement.snapshot().lance.status).toBe("offAxis");
    expect(ofType(engagement.drainEvents(), "lanceFired")).toEqual([]);

    engagement.submit({ type: "setHeading", heading: 120 });
    engagement.advance(15);
    const events = engagement.drainEvents();
    // The lance fires as soon as the bow is within tolerance of the cruiser (which slides
    // round towards a weaker arc as the ship turns); the kill ends the engagement.
    const [kill] = ofType(events, "shipDestroyed");
    const killBearing = kill ? bearing({ x: 0, y: 0 }, kill.position) : Number.NaN;
    expect(Math.abs(engagement.snapshot().ship.heading - killBearing)).toBeLessThan(2.5);
    expect(ofType(events, "lanceFired")).toEqual([
      expect.objectContaining({ targetId: "k-1", destroyed: true }),
    ]);
    expect(ofType(events, "shipDestroyed")).toEqual([
      expect.objectContaining({ contactId: "k-1", kind: "cruiser", weapon: "lance" }),
    ]);
    expect(engagement.snapshot().contacts).toEqual([]);
  });
});
