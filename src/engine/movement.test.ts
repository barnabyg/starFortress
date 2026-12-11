import { describe, expect, it } from "vitest";
import {
  arcOf,
  arcs,
  createEngagement,
  range,
  relativeBearing,
  type Arc,
  type Scenario,
  type Snapshot,
  type WaveSpec,
} from "./index.ts";

const alone = (wave: Omit<WaveSpec, "id" | "startTime">): Scenario => ({
  id: "movement",
  name: "Movement",
  waves: [{ id: "k", startTime: 0, spread: 0, ...wave }],
});

/** The shield arc facing a contact. */
const arcFacing = (snapshot: Snapshot, contactId: string): Arc | undefined => {
  const contact = snapshot.contacts.find((c) => c.id === contactId);
  if (!contact) return undefined;
  const ship = snapshot.ship;
  return arcOf(relativeBearing(ship.position, ship.heading, contact.position));
};

const weakestArc = (snapshot: Snapshot): Arc =>
  arcs.reduce((weakest, arc) =>
    snapshot.shields.arcs[arc].strength < snapshot.shields.arcs[weakest].strength ? arc : weakest,
  );

describe("enemy movement", () => {
  it("a cruiser flanks towards the weakest shield arc, slowly enough to answer", () => {
    const engagement = createEngagement(
      alone({ enemy: "cruiser", count: 1, bearing: 90, range: 16_000 }),
      1,
    );
    // Starboard faces the cruiser and is heavily powered; the bow is left weak.
    engagement.submit({ type: "setBusAllocation", system: "shieldStarboard", power: 30 });
    engagement.submit({ type: "setBusAllocation", system: "shieldBow", power: 4 });
    engagement.advance(10);
    let snapshot = engagement.snapshot();
    expect(arcFacing(snapshot, "k-1")).toBe("starboard");
    expect(weakestArc(snapshot)).toBe("bow");

    // Not in one jump: the player has time to answer.
    engagement.advance(20);
    expect(arcFacing(engagement.snapshot(), "k-1")).toBe("starboard");

    engagement.advance(50);
    snapshot = engagement.snapshot();
    expect(arcFacing(snapshot, "k-1")).toBe("bow");
    expect(weakestArc(snapshot)).toBe("bow");
  });

  it("a frigate falls back when hit, then closes again", () => {
    const engagement = createEngagement(
      alone({ enemy: "frigate", count: 1, bearing: 30, range: 19_000 }),
      1,
    );
    const frigateRange = (): number => {
      const { ship, contacts } = engagement.snapshot();
      const frigate = contacts.find((c) => c.id === "k-1");
      if (!frigate) throw new Error("frigate gone");
      return range(ship.position, frigate.position);
    };
    engagement.advance(10);
    expect(frigateRange()).toBeCloseTo(18_000, -1);

    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "k-1" });
    let hit = false;
    for (let t = 0; t < 60 && !hit; t += 0.1) {
      engagement.advance(0.1);
      hit = engagement.drainEvents().some((e) => e.type === "railFired" && e.hits > 0);
    }
    expect(hit).toBe(true);
    engagement.submit({ type: "clearWeaponTarget", weapon: "railFore" });
    const struck = frigateRange();

    engagement.advance(10);
    const fallenBack = frigateRange();
    expect(fallenBack).toBeGreaterThan(struck + 1_000);

    engagement.advance(40);
    expect(frigateRange()).toBeLessThan(fallenBack - 1_000);
  });

  it("drones swirl round the ship, so PD fires on them in more than one quadrant", () => {
    // One wave from dead abeam: holding still, it would stay in the starboard quadrant.
    const engagement = createEngagement(
      alone({ enemy: "hornet", count: 12, bearing: 90, range: 6_000 }),
      1,
    );
    const quadrants = new Set<Arc>();
    for (let t = 0; t < 60; t += 0.1) {
      engagement.advance(0.1);
      const snapshot = engagement.snapshot();
      if (snapshot.outcome) break;
      for (const mount of snapshot.pd.mounts) {
        if (mount.targetId === null) continue;
        const arc = arcFacing(snapshot, mount.targetId);
        if (arc) quadrants.add(arc);
      }
    }
    expect(quadrants.size).toBeGreaterThan(1);
  });
});
