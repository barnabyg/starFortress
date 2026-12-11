import { describe, expect, it } from "vitest";
import {
  createEngagement,
  ftlTuning,
  type DomainEvent,
  type Engagement,
  type Scenario,
} from "./index.ts";

/** No enemies: the spool runs undisturbed. A short spool keeps the tests quick. */
const quiet: Scenario = { id: "ftl", name: "FTL", waves: [], ftlSpoolTime: 20 };

const types = (events: readonly DomainEvent[]): string[] => events.map((e) => e.type);

/** Free power for the spool so the bus never browns out. */
const makeRoom = (engagement: Engagement): void => {
  engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
  engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
};

describe("FTL drive", () => {
  it("draws its large constant power only while spooling", () => {
    const engagement = createEngagement(quiet, 1);
    engagement.advance(1);
    const idle = engagement.snapshot();
    expect(idle.ftl.status).toBe("idle");
    expect(idle.power.bus.ftl.delivered).toBe(0);

    engagement.submit({ type: "startFtlSpool" });
    engagement.advance(1);
    const spooling = engagement.snapshot();
    expect(spooling.ftl.status).toBe("spooling");
    expect(spooling.power.bus.ftl.delivered).toBe(ftlTuning.spoolPower);
    expect(spooling.power.demand).toBe(idle.power.demand + ftlTuning.spoolPower);
    expect(spooling.ftl.progress).toBeGreaterThan(0);
  });

  it("makes no progress without power on its bus line", () => {
    const engagement = createEngagement(quiet, 1);
    engagement.submit({ type: "setBusAllocation", system: "ftl", power: 0 });
    engagement.submit({ type: "startFtlSpool" });
    engagement.advance(5);
    expect(engagement.snapshot().ftl.status).toBe("spooling");
    expect(engagement.snapshot().ftl.progress).toBe(0);
  });

  it("completing the spool ends the engagement as a withdrawal", () => {
    const engagement = createEngagement({ ...quiet, ftlSpoolTime: 30 }, 1);
    makeRoom(engagement);
    engagement.submit({ type: "startFtlSpool" });
    engagement.advance(15.5);
    const events = types(engagement.drainEvents());
    expect(events).toContain("ftlSpoolStarted");
    expect(events).toContain("ftlSpoolHalfway");
    expect(events).not.toContain("ftlJumped");
    expect(engagement.snapshot().outcome).toBeNull();

    engagement.advance(15);
    const later = types(engagement.drainEvents());
    expect(later).toContain("ftlSpoolFinalSeconds");
    expect(later).toContain("ftlJumped");
    expect(later).toContain("engagementWithdrawn");
    const outcome = engagement.snapshot().outcome;
    expect(outcome?.result).toBe("withdrawn");
    expect(outcome?.time).toBeCloseTo(30, 0);
  });

  it("cancelling stops the spool and loses its progress", () => {
    const engagement = createEngagement(quiet, 1);
    makeRoom(engagement);
    engagement.submit({ type: "startFtlSpool" });
    engagement.advance(8);
    engagement.submit({ type: "cancelFtlSpool" });
    engagement.advance(1);
    const snapshot = engagement.snapshot();
    expect(snapshot.ftl.status).toBe("idle");
    expect(snapshot.ftl.progress).toBe(0);
    expect(snapshot.power.bus.ftl.delivered).toBe(0);
    expect(types(engagement.drainEvents())).toContain("ftlSpoolCancelled");

    engagement.advance(30);
    expect(engagement.snapshot().outcome).toBeNull();
  });

  it("a heavy hit sets the spool back; a light one does not", () => {
    /** Shields down and PD silent: missiles (heavy) or drones (light) strike the bow. */
    const underFire = (enemy: "missile" | "hornet"): Scenario => ({
      id: "ftl-hit",
      name: "FTL hit",
      ftlSpoolTime: 20,
      startingHull: 10_000,
      waves: [
        { id: "w", enemy, count: 1, bearing: 0, range: 2_500, startTime: 6, spread: 0 },
        // Still to come, so killing the first wave doesn't win the engagement.
        { id: "later", enemy, count: 1, bearing: 0, range: 50_000, startTime: 999 },
      ],
    });
    const spoolUnder = (enemy: "missile" | "hornet") => {
      const engagement = createEngagement(underFire(enemy), 3);
      makeRoom(engagement);
      for (const system of ["shieldBow", "shieldStarboard", "shieldPort", "shieldStern"] as const) {
        engagement.submit({ type: "setBusAllocation", system, power: 0 });
      }
      engagement.submit({ type: "startFtlSpool" });
      engagement.advance(12);
      const events = engagement.drainEvents();
      const hits = events.filter(
        (e): e is Extract<DomainEvent, { type: "hitTaken" }> => e.type === "hitTaken",
      );
      return { events: types(events), hits, progress: engagement.snapshot().ftl.progress };
    };

    const heavy = spoolUnder("missile");
    expect(heavy.hits.some((h) => h.damage >= ftlTuning.heavyHitDamage)).toBe(true);
    expect(heavy.events).toContain("ftlSpoolSetBack");

    const light = spoolUnder("hornet");
    expect(light.hits.length).toBeGreaterThan(0);
    expect(light.hits.every((h) => h.damage < ftlTuning.heavyHitDamage)).toBe(true);
    expect(light.events).not.toContain("ftlSpoolSetBack");
    expect(light.progress).toBeCloseTo(12, 1);
    // One heavy hit costs a tuned share of the 20 s spool.
    expect(heavy.progress).toBeCloseTo(12 - ftlTuning.heavyHitSetback * 20, 1);
  });
});
