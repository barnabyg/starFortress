import { describe, expect, it } from "vitest";
import {
  createEngagement,
  type DomainEvent,
  type Engagement,
  type Scenario,
  type Snapshot,
  type WaveSpec,
  enemyTypes,
  type EnemyType,
  type EnemyTypeId,
  railHitChance,
  railTuning,
} from "./index.ts";

/** Manual batteries (fire only where assigned); `auto` for the auto-targeting tests. */
const scenario = (...waves: WaveSpec[]): Scenario => ({
  id: "rail",
  name: "Rail",
  railMode: "manual",
  waves,
});
const auto = (...waves: WaveSpec[]): Scenario => ({ ...scenario(...waves), railMode: "auto" });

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
    expect(engagement.snapshot().stats.slugsFired).toBe(spent);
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
    const engagement = started(scenario(frigates("far", 0, 22_000), frigates("near", 180, 10_000)));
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

describe("rail batteries on auto", () => {
  const target = (engagement: Engagement, id: "railFore" | "railAft") =>
    battery(engagement.snapshot(), id).targetId;

  it("are not the default: a new engagement starts on manual", () => {
    const engagement = createEngagement({ id: "d", name: "Default", waves: [] }, 1);
    for (const b of engagement.snapshot().rail.batteries) expect(b.mode).toBe("manual");
  });

  it("hit their own picks less often than a target the player assigned", () => {
    const engagement = started(auto(frigates("north", 0)));
    engagement.advance(0.1);
    const own = battery(engagement.snapshot(), "railFore");
    expect(own.targetId).toBe("north-1");
    const ownChance = own.hitChance;
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "north-1" });
    engagement.advance(0.1);
    const assigned = battery(engagement.snapshot(), "railFore").hitChance;
    expect(ownChance).toBeGreaterThan(0);
    expect(ownChance).toBeCloseTo(assigned * 0.75, 2);
  });

  it("acquire and destroy a frigate with no player command", () => {
    const engagement = started(auto(frigates("north", 0)));
    expect(target(engagement, "railFore")).toBe("north-1");
    engagement.advance(90);
    expect(ofType(engagement.drainEvents(), "shipDestroyed")).toEqual([
      expect.objectContaining({ contactId: "north-1", weapon: "rail" }),
    ]);
  });

  it("pick a new target when theirs is destroyed", () => {
    const engagement = started({
      ...auto(frigates("near", 0, 10_000), frigates("far", 10, 15_000)),
      // Frigates fall back when hit, so running both down takes a while: outlast their salvos.
      startingHull: 10_000,
    });
    // Radiators out, or one battery overheats before both frigates are down.
    engagement.submit({ type: "setRadiators", extended: true });
    expect(target(engagement, "railFore")).toBe("near-1");
    engagement.advance(180);
    const events = engagement.drainEvents();
    expect(ofType(events, "shipDestroyed").map((e) => e.contactId)).toEqual(["near-1", "far-1"]);
    const fired = ofType(events, "railFired").filter((e) => e.battery === "railFore");
    expect(fired.map((e) => e.targetId)).toContain("far-1");
  });

  it("only take targets inside their arc and range", () => {
    const engagement = started(auto(frigates("astern", 180), frigates("distant", 0, 58_000)));
    holdFire(engagement);
    engagement.advance(0.1);
    expect(target(engagement, "railAft")).toBe("astern-1");
    // The only contact ahead is beyond rail range, and the astern one is outside the fore arc.
    expect(target(engagement, "railFore")).toBeNull();
    expect(battery(engagement.snapshot(), "railFore").status).toBe("unassigned");
  });

  it("drop a target that leaves their arc as the ship turns", () => {
    const engagement = started(auto(frigates("abeam", 90)));
    holdFire(engagement);
    engagement.advance(0.1);
    expect(target(engagement, "railFore")).toBe("abeam-1");
    engagement.submit({ type: "setHeading", heading: 220 });
    engagement.advance(40);
    expect(target(engagement, "railFore")).toBeNull();
    expect(target(engagement, "railAft")).toBe("abeam-1");
  });

  it.each([
    ["nearest", "drone-1"],
    ["mostDangerous", "frigate-1"],
  ] as const)("by the %s rule pick %s", (rule, expected) => {
    const drone: WaveSpec = { ...frigates("drone", 10, 5_000), enemy: "hornet" };
    const engagement = createEngagement(auto(drone, frigates("frigate", 350, 15_000)), 1);
    holdFire(engagement);
    engagement.submit({ type: "setRailRule", rule });
    engagement.advance(0.2);
    expect(engagement.snapshot().rail.rule).toBe(rule);
    expect(target(engagement, "railFore")).toBe(expected);
  });

  it("rank the most dangerous by threat tier: a cruiser before a nearer frigate", () => {
    const cruiser: WaveSpec = { ...frigates("cruiser", 350, 20_000), enemy: "cruiser" };
    const engagement = createEngagement(auto(frigates("frigate", 10, 10_000), cruiser), 1);
    holdFire(engagement);
    engagement.submit({ type: "setRailRule", rule: "mostDangerous" });
    engagement.advance(0.2);
    expect(target(engagement, "railFore")).toBe("cruiser-1");
  });

  it("spread over different targets, doubling up when there is only one", () => {
    const spread = started(auto(frigates("near", 90, 20_000), frigates("far", 100, 22_000)));
    expect(target(spread, "railFore")).toBe("near-1");
    expect(target(spread, "railAft")).toBe("far-1");

    const single = started(auto(frigates("abeam", 90)));
    expect(target(single, "railFore")).toBe("abeam-1");
    expect(target(single, "railAft")).toBe("abeam-1");
  });

  it("keep a player's assignment until that target is gone, then pick their own again", () => {
    const engagement = started({
      ...auto(frigates("near", 0, 10_000), frigates("far", 10, 15_000)),
      // Frigates fall back when hit, so running both down takes a while: outlast their salvos.
      startingHull: 10_000,
    });
    engagement.submit({ type: "setRadiators", extended: true });
    expect(target(engagement, "railFore")).toBe("near-1");
    engagement.drainEvents();
    engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "far-1" });
    engagement.advance(1);
    expect(target(engagement, "railFore")).toBe("far-1");
    engagement.advance(300);
    const events = engagement.drainEvents();
    expect(ofType(events, "shipDestroyed").map((e) => e.contactId)).toEqual(["far-1", "near-1"]);
    const targets = ofType(events, "railFired")
      .filter((e) => e.battery === "railFore")
      .map((e) => e.targetId);
    expect(targets.indexOf("near-1")).toBeGreaterThan(targets.lastIndexOf("far-1"));
  });

  it("switch to manual and stop picking targets", () => {
    const engagement = started(auto(frigates("north", 0)));
    engagement.submit({ type: "setRailMode", battery: "railFore", mode: "manual" });
    engagement.submit({ type: "clearWeaponTarget", weapon: "railFore" });
    engagement.advance(5);
    expect(battery(engagement.snapshot(), "railFore").mode).toBe("manual");
    expect(target(engagement, "railFore")).toBeNull();
  });

  it("leave munitions to PD", () => {
    const missiles: WaveSpec = { ...frigates("salvo", 0, 20_000, 4), enemy: "missile" };
    const engagement = started(auto(missiles));
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.advance(3);
    expect(target(engagement, "railFore")).toBeNull();
    expect(ofType(engagement.drainEvents(), "railFired")).toEqual([]);
  });
});

/**
 * The rails' role: the main anti-ship weapon. They must reach every warship that can reach us
 * and hit it reliably where it holds, while drones stay PD's job. A balance retune must find
 * difficulty elsewhere rather than break this.
 */
describe("rail batteries' role", () => {
  const warships = (Object.keys(enemyTypes) as EnemyTypeId[]).filter(
    (kind) => enemyTypes[kind].category === "craft" && enemyTypes[kind].tier !== "swarm",
  );

  it("reach as far as any warship's weapons", () => {
    for (const kind of warships) {
      const type: EnemyType = enemyTypes[kind];
      const weapon = "range" in type.attack ? type.attack.range : 0;
      const reach = Math.max(weapon, type.mainGun?.range ?? 0);
      expect(railTuning.maxRange, kind).toBeGreaterThanOrEqual(reach);
    }
  });

  it("hit a warship at least half the time where it holds", () => {
    for (const kind of warships) {
      expect(railHitChance(kind, enemyTypes[kind].standoffRange), kind).toBeGreaterThanOrEqual(0.5);
    }
  });

  it("can hit a drone up close, but far less reliably than a warship", () => {
    const drone = railHitChance("hornet", enemyTypes.hornet.standoffRange);
    expect(drone).toBeGreaterThanOrEqual(0.15);
    expect(drone).toBeLessThan(railHitChance("frigate", enemyTypes.hornet.standoffRange) / 3);
  });
});
