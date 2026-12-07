import { describe, expect, it } from "vitest";
import {
  createEngagement,
  type DomainEvent,
  type Engagement,
  type Scenario,
  type Snapshot,
  type WaveSpec,
} from "./index.ts";

const scenario = (...waves: WaveSpec[]): Scenario => ({ id: "rail", name: "Rail", waves });

const frigates = (id: string, bearing: number, range = 25_000, count = 1): WaveSpec => ({
  id,
  enemy: "frigate",
  count,
  bearing,
  range,
  startTime: 0,
  spread: 0,
});

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

const battery = (snapshot: Snapshot, id: "railFore" | "railAft") => {
  const found = snapshot.rail.batteries.find((b) => b.id === id);
  if (!found) throw new Error(`no battery ${id}`);
  return found;
};

/** Start an engagement and let sensors pick up the opening waves. */
const started = (s: Scenario, seed = 1): Engagement => {
  const engagement = createEngagement(s, seed);
  engagement.advance(0.1);
  return engagement;
};

/** Unpowered batteries still track and report hit chance, but don't fire and kill the target. */
const holdFire = (engagement: Engagement): void => {
  engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
};

describe("rail batteries", () => {
  it("destroy an assigned frigate inside their arc, spending slugs", () => {
    const engagement = started(scenario(frigates("north", 0)));
    const slugs = battery(engagement.snapshot(), "railFore").slugs;
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "north-1" });
    engagement.advance(90);
    const events = engagement.drainEvents();

    const destroyed = ofType(events, "shipDestroyed");
    expect(destroyed).toEqual([
      expect.objectContaining({ contactId: "north-1", kind: "frigate", weapon: "rail" }),
    ]);
    const fired = ofType(events, "railFired");
    expect(fired.length).toBeGreaterThan(0);
    const spent = fired.reduce((sum, e) => sum + e.slugs, 0);
    expect(battery(engagement.snapshot(), "railFore").slugs).toBe(slugs - spent);
    // The kill frees the battery.
    expect(battery(engagement.snapshot(), "railFore").targetId).toBeNull();
  });

  it("only fire at targets inside their turret arc", () => {
    const engagement = started(scenario(frigates("astern", 180)));
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "astern-1" });
    engagement.advance(20);
    expect(ofType(engagement.drainEvents(), "railFired")).toEqual([]);
    expect(battery(engagement.snapshot(), "railFore").status).toBe("outOfArc");

    engagement.submit({ type: "assignWeapon", weapon: "railAft", targetId: "astern-1" });
    engagement.advance(20);
    expect(ofType(engagement.drainEvents(), "railFired").map((e) => e.battery)).toContain(
      "railAft",
    );
  });

  it("take time to traverse onto a target away from where they point", () => {
    // The aft battery rests pointing astern; a target abeam is 80 degrees of traverse away.
    const engagement = started(scenario(frigates("abeam", 100)));
    engagement.submit({ type: "assignWeapon", weapon: "railAft", targetId: "abeam-1" });
    engagement.advance(3);
    expect(battery(engagement.snapshot(), "railAft").status).toBe("traversing");
    expect(ofType(engagement.drainEvents(), "railFired")).toEqual([]);
    engagement.advance(10);
    expect(ofType(engagement.drainEvents(), "railFired").length).toBeGreaterThan(0);
  });

  it("stop firing when cleared", () => {
    const engagement = started(scenario(frigates("north", 0)));
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "north-1" });
    engagement.advance(5);
    engagement.submit({ type: "clearWeaponTarget", weapon: "railFore" });
    engagement.advance(0.1);
    engagement.drainEvents();
    engagement.advance(20);
    expect(ofType(engagement.drainEvents(), "railFired")).toEqual([]);
    expect(battery(engagement.snapshot(), "railFore").status).toBe("unassigned");
  });

  it("run dry when the slugs are gone", () => {
    const engagement = started({ ...scenario(frigates("north", 0)), railSlugs: 3 });
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "north-1" });
    engagement.advance(30);
    const fired = ofType(engagement.drainEvents(), "railFired");
    expect(fired.reduce((sum, e) => sum + e.slugs, 0)).toBe(3);
    expect(battery(engagement.snapshot(), "railFore").slugs).toBe(0);
    expect(battery(engagement.snapshot(), "railFore").status).toBe("empty");
  });

  it("do not fire when unpowered", () => {
    const engagement = started(scenario(frigates("north", 0)));
    engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "north-1" });
    engagement.advance(20);
    expect(ofType(engagement.drainEvents(), "railFired")).toEqual([]);
    expect(battery(engagement.snapshot(), "railFore").status).toBe("unpowered");
  });

  it("hit more often at short range", () => {
    const engagement = started(scenario(frigates("far", 0, 45_000), frigates("near", 180, 20_000)));
    holdFire(engagement);
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "far-1" });
    engagement.submit({ type: "assignWeapon", weapon: "railAft", targetId: "near-1" });
    engagement.advance(0.1);
    const far = battery(engagement.snapshot(), "railFore").hitChance;
    const near = battery(engagement.snapshot(), "railAft").hitChance;
    expect(far).toBeGreaterThan(0);
    expect(near).toBeGreaterThan(far);
  });

  it("hit a small drone less often than a frigate at the same range", () => {
    const drones: WaveSpec = { ...frigates("drones", 180, 20_000), enemy: "hornet" };
    const engagement = started(scenario(frigates("frigate", 0, 20_000), drones));
    holdFire(engagement);
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "frigate-1" });
    engagement.submit({ type: "assignWeapon", weapon: "railAft", targetId: "drones-1" });
    engagement.advance(0.1);
    const frigate = battery(engagement.snapshot(), "railFore").hitChance;
    const drone = battery(engagement.snapshot(), "railAft").hitChance;
    expect(drone).toBeGreaterThan(0);
    expect(drone).toBeLessThan(frigate);
  });

  it("heat the ship when they fire", () => {
    const heatAfter = (assign: boolean): number => {
      const engagement = started(scenario(frigates("north", 0)));
      if (assign) {
        engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "north-1" });
      }
      engagement.advance(10);
      return engagement.snapshot().heat.level;
    };
    expect(heatAfter(true)).toBeGreaterThan(heatAfter(false));
  });

  it("ignore an assignment to a contact that does not exist", () => {
    const engagement = started(scenario(frigates("north", 0)));
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "ghost" });
    engagement.advance(1);
    expect(battery(engagement.snapshot(), "railFore").targetId).toBeNull();
  });
});

describe("frigates", () => {
  const salvoTimes = (events: readonly DomainEvent[], launcherId: string): number[] => [
    ...new Set(
      ofType(events, "munitionLaunched")
        .filter((e) => e.launcherId === launcherId)
        .map((e) => e.time),
    ),
  ];

  it("launch missile salvos on a cadence until killed", () => {
    const engagement = started(scenario(frigates("north", 0)));
    engagement.advance(120);
    const salvos = salvoTimes(engagement.drainEvents(), "north-1");
    expect(salvos.length).toBeGreaterThanOrEqual(4);
    const gaps = salvos.slice(1).map((t, i) => t - (salvos[i] ?? 0));
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0] ?? 0, 5);
  });

  it("killed early produce fewer salvos than one left alone", () => {
    const run = (killIt: boolean): number => {
      const engagement = started(scenario(frigates("north", 0)), 2);
      if (killIt) {
        engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "north-1" });
      }
      engagement.advance(120);
      return salvoTimes(engagement.drainEvents(), "north-1").length;
    };
    expect(run(true)).toBeLessThan(run(false));
  });
});
