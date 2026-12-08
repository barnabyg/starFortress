import { describe, expect, it } from "vitest";
import {
  createEngagement,
  enemyTypes,
  type DomainEvent,
  type Engagement,
  type Scenario,
} from "./index.ts";

const battleshipAt = (
  bearing: number,
  range = 24_000,
  extra: Partial<Scenario> = {},
): Scenario => ({
  id: "battleship",
  name: "Battleship",
  waves: [{ id: "b", enemy: "battleship", count: 1, bearing, range, startTime: 1, spread: 0 }],
  ...extra,
});

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

const mainGun = enemyTypes.battleship.mainGun;

/** Hull lost to main-gun shots only (the battleship's secondary batteries hit too). */
const mainGunDamage = (events: readonly DomainEvent[]): number =>
  ofType(events, "hitTaken")
    .filter((h) => h.rawDamage === mainGun.damage)
    .reduce((sum, h) => sum + h.damage, 0);

/** Advance until the first main-gun charge starts; returns its event. */
function untilCharging(engagement: Engagement) {
  for (let t = 0; t < 60; t += 0.5) {
    engagement.advance(0.5);
    const charge = ofType(engagement.drainEvents(), "mainGunCharging")[0];
    if (charge) return charge;
  }
  throw new Error("main gun never charged");
}

describe("battleships", () => {
  it("arrive with a jump: a grav-wake event naming where she came out", () => {
    const engagement = createEngagement(battleshipAt(90), 1);
    engagement.advance(0.5);
    expect(ofType(engagement.drainEvents(), "jumpArrived")).toEqual([]);
    engagement.advance(1);
    const jumps = ofType(engagement.drainEvents(), "jumpArrived");
    expect(jumps).toEqual([
      expect.objectContaining({ contactId: "b-1", kind: "battleship", sizeClass: "capital" }),
    ]);
    expect(jumps[0]?.bearing).toBeCloseTo(90, 0);
    expect(jumps[0]?.range).toBeGreaterThan(20_000);
  });

  it("fire heavy kinetics from their batteries", () => {
    const engagement = createEngagement(battleshipAt(90), 1);
    engagement.advance(30);
    const hits = ofType(engagement.drainEvents(), "hitTaken").filter(
      (h) => h.sourceKind === "battleship" && h.rawDamage < mainGun.damage,
    );
    expect(hits.length).toBeGreaterThan(3);
    expect(hits.every((h) => h.arc === "starboard")).toBe(true);
    // Kinetic rounds bleed through a half-strength shield.
    expect(hits.every((h) => h.damage > 0)).toBe(true);
  });

  it("telegraph the main gun: a visible, timed charge, then a shot on the facing arc", () => {
    const engagement = createEngagement(battleshipAt(90), 1);
    const charge = untilCharging(engagement);
    expect(charge).toEqual(
      expect.objectContaining({ contactId: "b-1", firesAt: charge.time + mainGun.chargeTime }),
    );
    const contact = engagement.snapshot().contacts.find((c) => c.id === "b-1");
    expect(contact?.mainGun).toEqual({ chargeStartedAt: charge.time, firesAt: charge.firesAt });

    engagement.advance(mainGun.chargeTime - 1);
    expect(ofType(engagement.drainEvents(), "mainGunFired")).toEqual([]);
    engagement.advance(1.5);
    const events = engagement.drainEvents();
    expect(ofType(events, "mainGunFired")).toEqual([
      expect.objectContaining({ contactId: "b-1", arc: "starboard" }),
    ]);
    const shot = ofType(events, "hitTaken").find((h) => h.rawDamage === mainGun.damage);
    expect(shot?.arc).toBe("starboard");
    expect(engagement.snapshot().contacts.find((c) => c.id === "b-1")?.mainGun).toBeUndefined();
  });

  it("presenting a strong arc during the charge takes less main-gun damage", () => {
    const run = (presentStrongArc: boolean): number => {
      const engagement = createEngagement(battleshipAt(90), 1);
      untilCharging(engagement);
      if (presentStrongArc) {
        engagement.submit({ type: "setBusAllocation", system: "shieldStarboard", power: 30 });
      }
      engagement.advance(mainGun.chargeTime + 1);
      return mainGunDamage(engagement.drainEvents());
    };
    const exposed = run(false);
    const presented = run(true);
    expect(exposed).toBeGreaterThan(0);
    expect(presented).toBeLessThan(exposed * 0.7);
  });

  it("rotating a fresh arc onto her before the shot moves where it lands", () => {
    const engagement = createEngagement(battleshipAt(90), 1);
    untilCharging(engagement);
    engagement.submit({ type: "setHeading", heading: 90 });
    engagement.advance(mainGun.chargeTime + 1);
    expect(ofType(engagement.drainEvents(), "mainGunFired")).toEqual([
      expect.objectContaining({ arc: "bow" }),
    ]);
  });

  it("evading at full thrust during the charge takes less main-gun damage on average", () => {
    const total = (evade: boolean): number => {
      let sum = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const engagement = createEngagement(battleshipAt(90), seed);
        untilCharging(engagement);
        if (evade) {
          engagement.submit({ type: "setBusAllocation", system: "drive", power: 16 });
          engagement.submit({ type: "setThrust", thrust: 1 });
        }
        engagement.advance(mainGun.chargeTime + 1);
        sum += mainGunDamage(engagement.drainEvents());
      }
      return sum;
    };
    expect(total(true)).toBeLessThan(total(false) * 0.8);
  });

  it("lanced fast enough during the charge, she never fires the main gun", () => {
    const engagement = createEngagement(battleshipAt(0, 24_000, { lanceCapacitorCharge: 240 }), 1);
    engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
    untilCharging(engagement);
    engagement.submit({ type: "setLanceChargeRate", rate: 30 });
    engagement.submit({ type: "assignWeapon", weapon: "lance", targetId: "b-1" });
    engagement.advance(mainGun.chargeTime + 1);
    const events = engagement.drainEvents();
    expect(ofType(events, "shipDestroyed")).toEqual([
      expect.objectContaining({ contactId: "b-1", weapon: "lance" }),
    ]);
    expect(ofType(events, "mainGunFired")).toEqual([]);
  });
});
