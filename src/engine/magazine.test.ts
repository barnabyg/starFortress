import { describe, expect, it } from "vitest";
import {
  compartments,
  createEngagement,
  damageControlTuning,
  type DomainEvent,
  type Engagement,
  type Scenario,
} from "./index.ts";

/** No enemies: damage control only. */
const quiet: Scenario = { id: "quiet", name: "Quiet", waves: [] };

/** A fire in the missile magazine, burning from the start. */
const magazineFire: Scenario = { ...quiet, startingFires: { magazine: 0.3 } };

const ofType = <K extends DomainEvent["type"]>(events: DomainEvent[], type: K) =>
  events.filter((e): e is Extract<DomainEvent, { type: K }> => e.type === type);

const magazine = (engagement: Engagement) =>
  engagement.snapshot().damageControl.compartments.magazine;

describe("the missile magazine", () => {
  it("is a compartment beside the forward battery", () => {
    expect(compartments.magazine.adjacent).toContain("forwardBattery");
    expect(compartments.forwardBattery.adjacent).toContain("magazine");
    expect(magazine(createEngagement(quiet, 1)).cookOff).toBeNull();
  });

  it("can be struck by enemy fire on the bow, rarely, and the fire set off a cook-off", () => {
    // Missile salvos onto the bow with PD off and a deep hull, so plenty of hits land there.
    const salvos: Scenario = {
      ...quiet,
      startingHull: 10_000,
      hullMax: 10_000,
      waves: [0, 20, 40].map((startTime, i) => ({
        id: `m${String(i)}`,
        enemy: "missile" as const,
        count: 12,
        bearing: 0,
        range: 8_000,
        startTime,
      })),
    };
    let bowHits = 0;
    let magazineHits = 0;
    let cookOff = false;
    for (let seed = 1; seed <= 12; seed++) {
      const engagement = createEngagement(salvos, seed);
      engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
      engagement.advance(90);
      const events = engagement.drainEvents();
      const hits = ofType(events, "hitTaken").filter((hit) => hit.arc === "bow");
      bowHits += hits.length;
      magazineHits += hits.filter((hit) => hit.compartment === "magazine").length;
      const lit = ofType(events, "fireStarted").some(
        (fire) => fire.compartment === "magazine" && fire.cause === "hit",
      );
      if (lit && ofType(events, "cookOffStarted").length > 0) cookOff = true;
    }
    expect(magazineHits).toBeGreaterThan(0);
    // Armoured deep in the hull: struck far less often than an even share of the bow's hits.
    const bowCompartments = Object.values(compartments).filter((c) => c.exposure.includes("bow"));
    expect(magazineHits / bowHits).toBeLessThan(1 / bowCompartments.length / 2);
    expect(cookOff).toBe(true);
  });
});

describe("cook-off", () => {
  it("a fire in the magazine starts the countdown, which runs while it burns", () => {
    const engagement = createEngagement(magazineFire, 1);
    engagement.advance(1);
    const started = ofType(engagement.drainEvents(), "cookOffStarted");
    expect(started).toEqual([
      expect.objectContaining({
        compartment: "magazine",
        seconds: damageControlTuning.cookOffSeconds,
      }),
    ]);
    const left = magazine(engagement).cookOff ?? 0;
    expect(left).toBeGreaterThan(damageControlTuning.cookOffSeconds - 1.01);
    expect(left).toBeLessThan(damageControlTuning.cookOffSeconds - 0.89);
    engagement.advance(10);
    expect(magazine(engagement).cookOff).toBeCloseTo(left - 10, 5);
  });

  it("a scenario can start a burning magazine with less time on the countdown", () => {
    const engagement = createEngagement({ ...magazineFire, cookOffLeft: 6 }, 1);
    engagement.advance(0.1);
    expect(ofType(engagement.drainEvents(), "cookOffStarted")).toEqual([
      expect.objectContaining({ seconds: 6 }),
    ]);
    engagement.advance(6);
    expect(ofType(engagement.drainEvents(), "magazineDetonated")).toHaveLength(1);
  });

  it("a fire elsewhere starts no countdown", () => {
    const engagement = createEngagement({ ...quiet, startingFires: { engineering: 0.3 } }, 1);
    engagement.advance(5);
    expect(ofType(engagement.drainEvents(), "cookOffStarted")).toEqual([]);
    expect(magazine(engagement).cookOff).toBeNull();
  });

  it("a DC team putting the fire out stops the countdown", () => {
    const engagement = createEngagement(magazineFire, 1);
    engagement.submit({ type: "moveDcTeam", team: "A", compartment: "magazine" });
    engagement.advance(damageControlTuning.cookOffSeconds - 5);
    const events = engagement.drainEvents();
    expect(ofType(events, "fireExtinguished")).toContainEqual(
      expect.objectContaining({ compartment: "magazine", by: "team" }),
    );
    expect(ofType(events, "cookOffStopped")).toHaveLength(1);
    expect(magazine(engagement).cookOff).toBeNull();
    engagement.advance(30);
    expect(engagement.snapshot().outcome).toBeNull();
  });

  it("calls the final seconds, then, left unchecked, detonates and loses the ship", () => {
    const engagement = createEngagement(magazineFire, 1);
    engagement.advance(damageControlTuning.cookOffSeconds + 1);
    const events = engagement.drainEvents();
    expect(ofType(events, "cookOffCountdown").map((e) => e.seconds)).toEqual([
      ...damageControlTuning.cookOffCallouts,
    ]);
    expect(ofType(events, "magazineDetonated")).toEqual([
      expect.objectContaining({ compartment: "magazine" }),
    ]);
    expect(ofType(events, "engagementLost")).toEqual([
      expect.objectContaining({ cause: "magazineDetonation" }),
    ]);
    const outcome = engagement.snapshot().outcome;
    expect(outcome?.result === "lost" && outcome.cause).toBe("magazineDetonation");
    expect(outcome?.time).toBeCloseTo(damageControlTuning.cookOffSeconds, 0);
  });
});

describe("flooding or venting the magazine", () => {
  /** A target for the launchers, in range and closing slowly. */
  const withTarget: Scenario = {
    ...magazineFire,
    waves: [{ id: "w", enemy: "frigate", count: 1, bearing: 0, range: 30_000, startTime: 0 }],
  };

  it("flooding puts the fire out and stops the countdown, at the cost of missiles and crew", () => {
    const engagement = createEngagement(withTarget, 1);
    engagement.advance(2);
    engagement.drainEvents();
    const stocked = engagement.snapshot().launchers.missiles;
    engagement.submit({ type: "floodCompartment", compartment: "magazine" });
    engagement.advance(0.1);
    const events = engagement.drainEvents();
    expect(ofType(events, "fireExtinguished")).toEqual([
      expect.objectContaining({ compartment: "magazine", by: "flood" }),
    ]);
    expect(ofType(events, "cookOffStopped")).toHaveLength(1);
    expect(ofType(events, "compartmentFlooded")).toEqual([
      expect.objectContaining({ compartment: "magazine", crewKilled: compartments.magazine.crew }),
    ]);
    const lost = Math.ceil(stocked * damageControlTuning.magazineSpoilage);
    expect(ofType(events, "missilesSpoiled")).toEqual([
      expect.objectContaining({ compartment: "magazine", count: lost }),
    ]);
    const snapshot = engagement.snapshot();
    expect(snapshot.launchers.missiles).toBe(stocked - lost);
    expect(snapshot.damageControl.compartments.magazine).toMatchObject({
      crew: 0,
      fire: 0,
      flooded: true,
      sealed: true,
      cookOff: null,
    });
    engagement.advance(damageControlTuning.cookOffSeconds);
    expect(engagement.snapshot().outcome).toBeNull();
  });

  it("takes the launchers offline until the compartment is cleared", () => {
    const engagement = createEngagement(withTarget, 1);
    engagement.submit({ type: "floodCompartment", compartment: "magazine" });
    engagement.advance(1);
    const contact = engagement.snapshot().contacts[0];
    if (!contact) throw new Error("no target");
    engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: contact.id });
    engagement.advance(20);
    expect(engagement.snapshot().launchers.status).toBe("offline");
    expect(ofType(engagement.drainEvents(), "missilesLaunched")).toEqual([]);

    // Opening the doors clears the gas; the launchers come back.
    engagement.submit({ type: "sealCompartment", compartment: "magazine", sealed: false });
    engagement.advance(20);
    expect(engagement.snapshot().damageControl.compartments.magazine.flooded).toBe(false);
    expect(ofType(engagement.drainEvents(), "missilesLaunched").length).toBeGreaterThan(0);
  });

  it("venting it spoils missiles too, and keeps the launchers offline until repressurised", () => {
    const engagement = createEngagement(withTarget, 1);
    engagement.advance(1);
    const stocked = engagement.snapshot().launchers.missiles;
    engagement.submit({ type: "ventCompartment", compartment: "magazine" });
    engagement.advance(0.1);
    const events = engagement.drainEvents();
    expect(ofType(events, "fireExtinguished")).toEqual([
      expect.objectContaining({ compartment: "magazine", by: "vent" }),
    ]);
    const lost = Math.ceil(stocked * damageControlTuning.magazineSpoilage);
    expect(engagement.snapshot().launchers.missiles).toBe(stocked - lost);
    const contact = engagement.snapshot().contacts[0];
    if (!contact) throw new Error("no target");
    engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: contact.id });
    engagement.advance(1);
    expect(engagement.snapshot().launchers.status).toBe("offline");
  });
});

describe("flooding", () => {
  it("works on any compartment without shutting its systems down, killing only crew inside", () => {
    const engagement = createEngagement({ ...quiet, startingFires: { engineering: 0.5 } }, 1);
    engagement.submit({ type: "evacuateCompartment", compartment: "engineering", evacuate: true });
    engagement.advance(5);
    const inside = engagement.snapshot().damageControl.compartments.engineering.crew;
    expect(inside).toBeGreaterThan(0);
    engagement.drainEvents();
    engagement.submit({ type: "floodCompartment", compartment: "engineering" });
    engagement.advance(0.1);
    const events = engagement.drainEvents();
    expect(ofType(events, "compartmentFlooded")).toEqual([
      expect.objectContaining({ compartment: "engineering", crewKilled: inside }),
    ]);
    expect(ofType(events, "crewCasualties")).toContainEqual(
      expect.objectContaining({ compartment: "engineering", count: inside, cause: "gas" }),
    );
    expect(ofType(events, "missilesSpoiled")).toEqual([]);
    const snapshot = engagement.snapshot();
    expect(snapshot.damageControl.compartments.engineering).toMatchObject({ crew: 0, fire: 0 });
    // The system there is offline until the gas is cleared.
    expect(snapshot.damageControl.performance.drive).toBe(0);
    engagement.submit({ type: "sealCompartment", compartment: "engineering", sealed: false });
    engagement.advance(0.1);
    expect(engagement.snapshot().damageControl.performance.drive).toBeGreaterThan(0);
  });
});
