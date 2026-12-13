import { describe, expect, it } from "vitest";
import {
  createEngagement,
  enemyTypes,
  type DomainEvent,
  type Engagement,
  type Scenario,
} from "./index.ts";

const launch = enemyTypes.carrier.launch;

const carrierAt = (bearing: number, range = 30_000, extra: Partial<Scenario> = {}): Scenario => ({
  id: "carrier",
  name: "Carrier",
  waves: [{ id: "c", enemy: "carrier", count: 1, bearing, range, startTime: 1, spread: 0 }],
  ...extra,
});

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

/** Run `seconds` and return every event. Weapons stay cold so nothing is killed by accident. */
function run(engagement: Engagement, seconds: number): DomainEvent[] {
  const events: DomainEvent[] = [];
  for (let t = 0; t < seconds; t += 1) {
    engagement.advance(1);
    events.push(...engagement.drainEvents());
  }
  return events;
}

/** An engagement with every weapon unpowered, so only what the test arms can kill. */
function quiet(scenario: Scenario, seed = 1): Engagement {
  const engagement = createEngagement(scenario, seed);
  for (const system of ["rail", "pd", "lance", "launchers"] as const) {
    engagement.submit({ type: "setBusAllocation", system, power: 0 });
  }
  return engagement;
}

/** The carrier's launched craft still alive (by ID: sensors may not have identified them yet). */
const fighters = (engagement: Engagement) =>
  engagement.snapshot().contacts.filter((c) => /-l\d+-\d+$/.test(c.id));

describe("carriers", () => {
  it("are heavy capital ships that jump in and hold beyond their escorts' standoff", () => {
    expect(enemyTypes.carrier.tier).toBe("heavy");
    expect(enemyTypes.carrier.arrival).toBe("jump");
    const escorts = Object.values(enemyTypes).filter(
      (t) => t.category === "craft" && t !== enemyTypes.carrier,
    );
    for (const escort of escorts) {
      expect(enemyTypes.carrier.standoffRange).toBeGreaterThan(escort.standoffRange);
    }

    const engagement = quiet(carrierAt(90, 36_000, { startingHull: 10_000 }));
    const events = run(engagement, 2);
    expect(ofType(events, "jumpArrived")).toEqual([
      expect.objectContaining({ contactId: "c-1", kind: "carrier", sizeClass: "capital" }),
    ]);
    run(engagement, 300);
    const carrier = engagement.snapshot().contacts.find((c) => c.id === "c-1");
    const ship = engagement.snapshot().ship.position;
    if (!carrier) throw new Error("carrier gone");
    const distance = Math.hypot(carrier.position.x - ship.x, carrier.position.y - ship.y);
    expect(distance).toBeCloseTo(enemyTypes.carrier.standoffRange, -3);
  });

  it("launch fighters from where the carrier is, a wave every launch interval", () => {
    const engagement = quiet(carrierAt(90));
    const events = run(engagement, 1 + launch.firstLaunchDelay + launch.interval + 1);
    const launches = ofType(events, "craftLaunched");
    expect(launches).toHaveLength(2);
    expect(launches[0]).toEqual(
      expect.objectContaining({ carrierId: "c-1", kind: "carrier", craft: "fighter" }),
    );
    expect(launches.map((l) => l.craftIds.length)).toEqual([launch.count, launch.count]);
    expect((launches[1]?.time ?? 0) - (launches[0]?.time ?? 0)).toBeCloseTo(launch.interval, 0);

    // The latest wave (launched about a second ago) is still beside the carrier, not out at
    // the fighter's spawn range from the ship.
    const latest = launches[1];
    if (!latest) throw new Error("no second launch");
    const out = fighters(engagement);
    expect(out).toHaveLength(launch.count * 2);
    for (const id of latest.craftIds) {
      const fighter = out.find((f) => f.id === id);
      if (!fighter) throw new Error(`no fighter ${id}`);
      const fromCarrier = Math.hypot(
        fighter.position.x - latest.position.x,
        fighter.position.y - latest.position.y,
      );
      expect(fromCarrier).toBeLessThan(2_000);
    }
  });

  it("stop launching at their capacity", () => {
    const engagement = quiet(carrierAt(90, 30_000, { startingHull: 10_000 }));
    const waves = Math.ceil(launch.capacity / launch.count) + 2;
    const events = run(engagement, 1 + launch.firstLaunchDelay + launch.interval * waves);
    const launched = ofType(events, "craftLaunched").flatMap((l) => l.craftIds);
    expect(launched).toHaveLength(launch.capacity);
    expect(new Set(launched).size).toBe(launch.capacity);
  });

  it("stop launching when the carrier is destroyed; fighters already out stay and fight", () => {
    const engagement = quiet(
      carrierAt(0, 26_000, { lanceCapacitorCharge: 240, startingHull: 1_000 }),
    );
    run(engagement, 1 + launch.firstLaunchDelay + 1);
    expect(fighters(engagement)).toHaveLength(launch.count);

    engagement.submit({ type: "setBusAllocation", system: "lance", power: 20 });
    engagement.submit({ type: "setLanceChargeRate", rate: 30 });
    engagement.submit({ type: "assignWeapon", weapon: "lance", targetId: "c-1" });
    const killed = run(engagement, 12);
    expect(ofType(killed, "shipDestroyed")).toEqual([
      expect.objectContaining({ contactId: "c-1", kind: "carrier", weapon: "lance" }),
    ]);

    const after = run(engagement, launch.interval * 3);
    expect(ofType(after, "craftLaunched")).toEqual([]);
    expect(fighters(engagement)).toHaveLength(launch.count);
    expect(ofType(after, "hitTaken").some((h) => h.sourceKind === "fighter")).toBe(true);
  });

  it("die to at most two lance hits", () => {
    const engagement = quiet(carrierAt(0, 26_000, { lanceCapacitorCharge: 240 }));
    run(engagement, 2);
    engagement.submit({ type: "setBusAllocation", system: "lance", power: 20 });
    engagement.submit({ type: "setLanceChargeRate", rate: 30 });
    engagement.submit({ type: "assignWeapon", weapon: "lance", targetId: "c-1" });
    const events = run(engagement, 12);
    const shots = ofType(events, "lanceFired").filter((s) => s.targetId === "c-1");
    expect(shots.length).toBeLessThanOrEqual(2);
    expect(shots.at(-1)).toEqual(expect.objectContaining({ destroyed: true }));
  });

  it("launch the same fighters for the same seed", () => {
    const launches = (seed: number) => {
      const engagement = quiet(carrierAt(90), seed);
      run(engagement, 1 + launch.firstLaunchDelay + launch.interval + 1);
      return fighters(engagement).map((f) => ({ id: f.id, position: f.position }));
    };
    expect(launches(3)).toEqual(launches(3));
    expect(launches(3)).not.toEqual(launches(4));
  });

  it("are not paid for twice: launched fighters come out of the carrier, not the budget", () => {
    const engagement = quiet({
      id: "carrier-director",
      name: "Carrier",
      waves: [],
      director: {
        budget: enemyTypes.carrier.cost,
        roster: [],
        setPieces: [{ id: "cv", enemy: "carrier", count: 1, time: 1, range: 30_000 }],
        pacing: [],
      },
    });
    run(engagement, 1 + launch.firstLaunchDelay + launch.interval + 1);
    expect(fighters(engagement).length).toBeGreaterThan(0);
    expect(engagement.snapshot().threatDirector.spent).toBe(enemyTypes.carrier.cost);
    expect(engagement.snapshot().threatDirector.sent).toEqual({ carrier: 1 });
  });
});

describe("fighters", () => {
  it("are a swarm-tier PD target that PD shoots down, each a kill", () => {
    expect(enemyTypes.fighter.tier).toBe("swarm");
    expect(enemyTypes.fighter.movement.kind).toBe("orbit");
    expect(enemyTypes.fighter.attack.kind).toBe("gun");
    const engagement = createEngagement(
      {
        id: "fighters",
        name: "Fighters",
        waves: [{ id: "f", enemy: "fighter", count: 3, bearing: 90, range: 8_000, startTime: 0 }],
      },
      1,
    );
    const events = run(engagement, 90);
    const kills = ofType(events, "shipDestroyed").filter((e) => e.kind === "fighter");
    expect(kills.length).toBeGreaterThan(0);
    expect(kills.some((e) => e.weapon === "pd")).toBe(true);
    expect(engagement.snapshot().stats.kills).toBe(kills.length);
  });
});
