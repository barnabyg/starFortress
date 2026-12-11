import { describe, expect, it } from "vitest";
import {
  createEngagement,
  type DomainEvent,
  type Engagement,
  type Scenario,
  type WaveSpec,
} from "./index.ts";

const scenario = (waves: WaveSpec[], extra: Partial<Scenario> = {}): Scenario => ({
  id: "launchers",
  name: "Launchers",
  // Keep the rails out of it: only the launchers shoot.
  railSlugs: 0,
  pdAmmo: 0,
  ...extra,
  waves,
});

const wave = (enemy: WaveSpec["enemy"], range = 30_000, count = 1): WaveSpec => ({
  id: enemy,
  enemy,
  count,
  bearing: 0,
  range,
  startTime: 0,
  spread: 0,
});

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

/** Start an engagement and let sensors pick up the opening waves. */
const started = (s: Scenario, seed = 1): Engagement => {
  const engagement = createEngagement(s, seed);
  engagement.advance(0.1);
  return engagement;
};

describe("missile launchers", () => {
  it("fire missiles at an assigned target that fly to it and destroy it", () => {
    const engagement = started(scenario([wave("frigate")]));
    const stock = engagement.snapshot().launchers.missiles;
    engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: "frigate-1" });
    engagement.advance(2);

    const launched = ofType(engagement.drainEvents(), "missilesLaunched");
    expect(launched).toEqual([expect.objectContaining({ targetId: "frigate-1" })]);
    // Our missiles are on the plot, flying out towards the frigate.
    const inFlight = engagement.snapshot().launchers.inFlight;
    expect(inFlight.length).toBeGreaterThan(0);
    expect(inFlight[0]?.position.y).toBeGreaterThan(0);

    engagement.advance(120);
    const events = engagement.drainEvents();
    expect(ofType(events, "ownMissileHit").length).toBeGreaterThan(0);
    expect(ofType(events, "shipDestroyed")).toEqual([
      expect.objectContaining({ contactId: "frigate-1", weapon: "launchers" }),
    ]);
    const snapshot = engagement.snapshot();
    const fired = snapshot.stats.missilesFired;
    expect(fired).toBeGreaterThan(0);
    expect(snapshot.launchers.missiles).toBe(stock - fired);
  });

  it("stop launching when the magazine runs dry", () => {
    const engagement = started(scenario([wave("cruiser")], { launcherMissiles: 3 }));
    engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: "cruiser-1" });
    engagement.advance(60);
    const launched = ofType(engagement.drainEvents(), "missilesLaunched");
    expect(launched.reduce((sum, e) => sum + e.count, 0)).toBe(3);
    const snapshot = engagement.snapshot();
    expect(snapshot.launchers.missiles).toBe(0);
    expect(snapshot.launchers.status).toBe("empty");
    engagement.advance(30);
    expect(ofType(engagement.drainEvents(), "missilesLaunched")).toEqual([]);
  });

  it("hold fire with no power on their bus line", () => {
    const engagement = started(scenario([wave("frigate")]));
    engagement.submit({ type: "setBusAllocation", system: "launchers", power: 0 });
    engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: "frigate-1" });
    engagement.advance(20);
    expect(ofType(engagement.drainEvents(), "missilesLaunched")).toEqual([]);
    expect(engagement.snapshot().launchers.status).toBe("unpowered");
  });

  it("draw bus power only while they have a target to engage", () => {
    const engagement = started(scenario([wave("frigate")]));
    const idle = engagement.snapshot().power;
    expect(idle.bus.launchers.delivered).toBe(0);
    engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: "frigate-1" });
    engagement.advance(1);
    const busy = engagement.snapshot().power;
    expect(busy.bus.launchers.delivered).toBe(busy.bus.launchers.allocation);
    expect(busy.demand).toBe(idle.demand + busy.bus.launchers.allocation);
  });

  it("do not launch at targets beyond their range", () => {
    const engagement = started(scenario([wave("frigate", 55_000)]));
    engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: "frigate-1" });
    engagement.advance(2);
    expect(ofType(engagement.drainEvents(), "missilesLaunched")).toEqual([]);
    expect(engagement.snapshot().launchers.status).toBe("outOfRange");
  });

  it("can miss, or lose missiles to the target's defences, against small fast craft", () => {
    const engagement = started(scenario([wave("hornet", 20_000, 6)], { launcherMissiles: 40 }), 3);
    const lost: Extract<DomainEvent, { type: "ownMissileLost" }>[] = [];
    for (let n = 1; n <= 6; n++) {
      engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: `hornet-${n}` });
      engagement.advance(20);
      lost.push(...ofType(engagement.drainEvents(), "ownMissileLost"));
    }
    expect(lost.length).toBeGreaterThan(0);
    expect(lost.every((e) => ["missed", "intercepted", "noTarget"].includes(e.reason))).toBe(true);
  });

  it("carry the scenario's missile stock", () => {
    const snapshot = createEngagement(scenario([], { launcherMissiles: 5 }), 1).snapshot();
    expect(snapshot.launchers.missiles).toBe(5);
    expect(snapshot.launchers.capacity).toBeGreaterThan(5);
  });

  it("stand down when cleared", () => {
    const engagement = started(scenario([wave("frigate")]));
    engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: "frigate-1" });
    engagement.advance(1);
    engagement.submit({ type: "clearWeaponTarget", weapon: "launchers" });
    engagement.advance(1);
    engagement.drainEvents();
    expect(engagement.snapshot().launchers.targetId).toBeNull();
    engagement.advance(20);
    expect(ofType(engagement.drainEvents(), "missilesLaunched")).toEqual([]);
  });
});
