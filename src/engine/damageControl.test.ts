import { describe, expect, it } from "vitest";
import {
  compartmentIds,
  compartments,
  createEngagement,
  damageControlTuning,
  type DomainEvent,
  type Engagement,
  type Scenario,
} from "./index.ts";

/** No enemies: damage control only. */
const quiet: Scenario = { id: "quiet", name: "Quiet", waves: [] };

const engineFire = (intensity: number): Scenario => ({
  ...quiet,
  startingFires: { engineering: intensity },
});

const ofType = <K extends DomainEvent["type"]>(events: DomainEvent[], type: K) =>
  events.filter((e): e is Extract<DomainEvent, { type: K }> => e.type === type);

const room = (engagement: Engagement, id: (typeof compartmentIds)[number]) =>
  engagement.snapshot().damageControl.compartments[id];

describe("compartments", () => {
  it("are about sixteen, joined both ways, with ~480 crew aboard", () => {
    expect(compartmentIds.length).toBe(16);
    for (const id of compartmentIds) {
      for (const next of compartments[id].adjacent) {
        expect(compartments[next].adjacent).toContain(id);
      }
    }
    const crew = createEngagement(quiet, 1).snapshot().crew;
    expect(crew.total).toBe(480);
    expect(crew.effectiveness).toBe(1);
  });

  it("hits that get through strike a compartment on that side and damage its systems", () => {
    const salvo: Scenario = {
      ...quiet,
      startingHull: 1_000,
      waves: [
        { id: "w", enemy: "missile", count: 6, bearing: 90, range: 9_000, startTime: 0, spread: 2 },
      ],
    };
    const engagement = createEngagement(salvo, 3);
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.advance(15);
    const hits = ofType(engagement.drainEvents(), "hitTaken");
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) {
      expect(hit.arc).toBe("starboard");
      expect(hit.compartment).toBeDefined();
      if (hit.compartment) expect(compartments[hit.compartment].exposure).toContain("starboard");
    }
    const struck = new Set(hits.map((hit) => hit.compartment));
    const snapshot = engagement.snapshot();
    for (const id of struck) {
      if (id) expect(snapshot.damageControl.compartments[id].damage).toBeGreaterThan(0);
    }
    expect(snapshot.crew.total).toBeLessThan(480);
  });

  it("a damaged compartment degrades the systems in it", () => {
    const engagement = createEngagement(engineFire(1), 1);
    engagement.advance(60);
    const snapshot = engagement.snapshot();
    expect(snapshot.damageControl.compartments.engineering.damage).toBeGreaterThan(0);
    expect(snapshot.damageControl.performance.drive).toBeLessThan(1);
    expect(snapshot.damageControl.performance.lance).toBe(1);
  });
});

describe("fire", () => {
  it("left alone, grows, spreads to neighbours, wrecks systems and kills crew", () => {
    const engagement = createEngagement(engineFire(0.5), 1);
    engagement.advance(150);
    const events = engagement.drainEvents();
    expect(room(engagement, "engineering").fire).toBeGreaterThan(0.9);
    const spread = ofType(events, "fireSpread");
    expect(spread.length).toBeGreaterThan(0);
    expect(spread[0]?.from).toBe("engineering");
    expect(compartments.engineering.adjacent).toContain(spread[0]?.compartment);
    expect(room(engagement, "engineering").damage).toBeGreaterThan(0.2);
    const deaths = ofType(events, "crewCasualties").filter((e) => e.cause === "fire");
    expect(deaths.length).toBeGreaterThan(0);
    expect(engagement.snapshot().crew.total).toBeLessThan(480);
  });

  it("does not spread out of a sealed compartment", () => {
    const engagement = createEngagement(engineFire(0.5), 1);
    engagement.submit({ type: "sealCompartment", compartment: "engineering", sealed: true });
    engagement.advance(150);
    expect(ofType(engagement.drainEvents(), "fireSpread")).toEqual([]);
  });

  it("starts on its own when the heat sink runs hot, but not when it is cool", () => {
    // Nominal reactor, a full bus and retracted radiators: the sink fills in about 80 s.
    const hot = createEngagement(quiet, 1);
    hot.submit({ type: "setBusAllocation", system: "pd", power: 25 });
    const cool = createEngagement({ ...quiet, radiatorsExtended: true }, 1);
    hot.advance(240);
    cool.advance(240);
    const hotFires = ofType(hot.drainEvents(), "fireStarted");
    expect(hotFires.length).toBeGreaterThan(0);
    expect(hotFires.every((e) => e.cause === "heat")).toBe(true);
    expect(ofType(cool.drainEvents(), "fireStarted")).toEqual([]);
  });
});

describe("DC teams", () => {
  it("walk to a fire, put it out over time, then repair the damage", () => {
    const engagement = createEngagement(engineFire(0.4), 1);
    // Team B waits on crew deck A: deck A -> life support -> reactor -> engineering.
    engagement.submit({ type: "moveDcTeam", team: "B", compartment: "engineering" });
    engagement.advance(0.05);
    const dispatched = ofType(engagement.drainEvents(), "dcTeamDispatched");
    expect(dispatched).toEqual([
      expect.objectContaining({ team: "B", compartment: "engineering", eta: 12 }),
    ]);
    expect(engagement.snapshot().damageControl.teams[1]?.status).toBe("moving");

    engagement.advance(11);
    expect(engagement.snapshot().damageControl.teams[1]?.location).toBe("crewDeckA");
    engagement.advance(1);
    expect(ofType(engagement.drainEvents(), "dcTeamArrived")).toEqual([
      expect.objectContaining({ team: "B", compartment: "engineering" }),
    ]);
    expect(engagement.snapshot().damageControl.teams[1]?.status).toBe("firefighting");

    let out: DomainEvent[] = [];
    for (let s = 0; s < 60 && out.length === 0; s += 0.5) {
      engagement.advance(0.5);
      out = ofType(engagement.drainEvents(), "fireExtinguished");
    }
    expect(out).toEqual([expect.objectContaining({ compartment: "engineering", by: "team" })]);
    expect(room(engagement, "engineering").fire).toBe(0);
    expect(engagement.snapshot().damageControl.teams[1]?.status).toBe("repairing");
    const damaged = room(engagement, "engineering").damage;
    expect(damaged).toBeGreaterThan(0);

    engagement.advance(120);
    expect(room(engagement, "engineering").damage).toBe(0);
    expect(ofType(engagement.drainEvents(), "compartmentRepaired")).toHaveLength(1);
    expect(engagement.snapshot().damageControl.teams[1]?.status).toBe("idle");
  });

  it("can take casualties fighting a big fire", () => {
    const lost = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => {
      const engagement = createEngagement(engineFire(1), seed);
      engagement.submit({ type: "setBusAllocation", system: "damageControl", power: 0 });
      engagement.submit({ type: "moveDcTeam", team: "B", compartment: "engineering" });
      engagement.advance(60);
      return ofType(engagement.drainEvents(), "crewCasualties").filter((e) => e.team === "B")
        .length;
    });
    expect(lost.some((count) => count > 0)).toBe(true);
  });

  it("cannot enter a sealed compartment", () => {
    const engagement = createEngagement(engineFire(0.4), 1);
    engagement.submit({ type: "sealCompartment", compartment: "engineering", sealed: true });
    engagement.submit({ type: "moveDcTeam", team: "B", compartment: "engineering" });
    engagement.advance(1);
    expect(ofType(engagement.drainEvents(), "dcTeamDispatched")).toEqual([]);
  });
});

describe("venting", () => {
  it("is refused while the compartment's systems are running", () => {
    const engagement = createEngagement(engineFire(0.5), 1);
    engagement.submit({ type: "ventCompartment", compartment: "engineering" });
    engagement.advance(1);
    expect(ofType(engagement.drainEvents(), "ventRefused")).toEqual([
      expect.objectContaining({ compartment: "engineering", running: ["drive"] }),
    ]);
    expect(room(engagement, "engineering").vented).toBe(false);
    expect(room(engagement, "engineering").fire).toBeGreaterThan(0);
  });

  it("with the drive shut down, kills the crew inside and puts the fire out", () => {
    const engagement = createEngagement(engineFire(0.5), 1);
    const crewInside = room(engagement, "engineering").crew;
    engagement.submit({ type: "setBusAllocation", system: "drive", power: 0 });
    engagement.submit({ type: "ventCompartment", compartment: "engineering" });
    engagement.advance(1);
    const events = engagement.drainEvents();
    expect(ofType(events, "compartmentVented")).toEqual([
      expect.objectContaining({ compartment: "engineering", crewKilled: crewInside }),
    ]);
    expect(ofType(events, "fireExtinguished")).toEqual([
      expect.objectContaining({ compartment: "engineering", by: "vent" }),
    ]);
    expect(ofType(events, "crewCasualties")).toEqual([
      expect.objectContaining({ compartment: "engineering", count: crewInside, cause: "vent" }),
    ]);
    const snapshot = engagement.snapshot();
    expect(snapshot.damageControl.compartments.engineering).toMatchObject({
      crew: 0,
      fire: 0,
      vented: true,
    });
    expect(snapshot.crew.total).toBe(480 - crewInside);
    expect(snapshot.damageControl.performance.drive).toBe(0);

    // Reopening the doors repressurises it; the dead stay dead.
    engagement.submit({ type: "sealCompartment", compartment: "engineering", sealed: false });
    engagement.advance(1);
    expect(room(engagement, "engineering").vented).toBe(false);
    expect(room(engagement, "engineering").crew).toBe(0);
  });

  it("taking the drive off line counts as shutting it down", () => {
    const engagement = createEngagement(engineFire(0.5), 1);
    engagement.submit({ type: "setDriveOnline", online: false });
    engagement.submit({ type: "ventCompartment", compartment: "engineering" });
    engagement.advance(1);
    expect(engagement.snapshot().power.bus.drive.allocation).toBeGreaterThan(0);
    expect(ofType(engagement.drainEvents(), "compartmentVented")).toHaveLength(1);
  });

  it("kills only the crew still inside: evacuated crew survive", () => {
    const engagement = createEngagement(engineFire(0.2), 1);
    const crewInside = room(engagement, "engineering").crew;
    engagement.submit({ type: "evacuateCompartment", compartment: "engineering", evacuate: true });
    engagement.advance(damageControlTuning.evacuationTime / 2);
    const halfway = room(engagement, "engineering");
    expect(halfway.crew).toBeGreaterThan(0);
    expect(halfway.crew).toBeLessThan(crewInside);
    expect(halfway.crew + halfway.evacuated).toBe(crewInside);
    expect(engagement.snapshot().crew.total).toBe(480);

    engagement.submit({ type: "setDriveOnline", online: false });
    engagement.submit({ type: "ventCompartment", compartment: "engineering" });
    engagement.advance(0.05);
    const [vented] = ofType(engagement.drainEvents(), "compartmentVented");
    expect(vented?.crewKilled).toBe(halfway.crew);
    expect(room(engagement, "engineering").evacuated).toBe(halfway.evacuated);
    expect(engagement.snapshot().crew.total).toBe(480 - halfway.crew);
  });

  it("a fully evacuated compartment vents with no one killed, and its crew can go back", () => {
    const engagement = createEngagement(engineFire(0.2), 1);
    const crewInside = room(engagement, "engineering").crew;
    engagement.submit({ type: "evacuateCompartment", compartment: "engineering", evacuate: true });
    engagement.advance(damageControlTuning.evacuationTime + 0.5);
    expect(room(engagement, "engineering")).toMatchObject({ crew: 0, evacuated: crewInside });
    expect(ofType(engagement.drainEvents(), "compartmentEvacuated")).toEqual([
      expect.objectContaining({ compartment: "engineering" }),
    ]);
    // Nobody inside: the drive's compartment no longer performs.
    expect(engagement.snapshot().damageControl.performance.drive).toBeLessThan(1);

    engagement.submit({ type: "setDriveOnline", online: false });
    engagement.submit({ type: "ventCompartment", compartment: "engineering" });
    engagement.advance(0.05);
    expect(ofType(engagement.drainEvents(), "compartmentVented")).toEqual([
      expect.objectContaining({ crewKilled: 0 }),
    ]);

    // Crew don't return to a vented compartment, but do once it is repressurised.
    engagement.submit({ type: "evacuateCompartment", compartment: "engineering", evacuate: false });
    engagement.advance(damageControlTuning.evacuationTime + 0.5);
    expect(room(engagement, "engineering").crew).toBe(0);
    engagement.submit({ type: "sealCompartment", compartment: "engineering", sealed: false });
    engagement.advance(damageControlTuning.evacuationTime + 0.5);
    expect(room(engagement, "engineering")).toMatchObject({ crew: crewInside, evacuated: 0 });
  });

  it("the reactor room needs a SCRAM first", () => {
    const engagement = createEngagement(quiet, 1);
    engagement.submit({ type: "ventCompartment", compartment: "reactor" });
    engagement.advance(0.05);
    expect(ofType(engagement.drainEvents(), "ventRefused")).toHaveLength(1);
    engagement.submit({ type: "scram" });
    engagement.submit({ type: "ventCompartment", compartment: "reactor" });
    engagement.advance(0.05);
    expect(ofType(engagement.drainEvents(), "compartmentVented")).toHaveLength(1);
  });
});

/** Radiators out so the heat sink never throttles life support. */
const cool: Scenario = { ...quiet, radiatorsExtended: true };

describe("life support and crew", () => {
  it("throttling life support frees power but slowly lowers crew effectiveness", () => {
    const engagement = createEngagement(cool, 1);
    const demand = engagement.snapshot().power.demand;
    engagement.submit({ type: "setBusAllocation", system: "lifeSupport", power: 0 });
    engagement.advance(10);
    expect(engagement.snapshot().power.demand).toBe(demand - 8);
    const early = engagement.snapshot().crew.effectiveness;
    expect(early).toBeLessThan(1);
    expect(early).toBeGreaterThan(0.9);

    engagement.advance(110);
    const later = engagement.snapshot().crew.effectiveness;
    expect(later).toBeLessThan(0.6);
    expect(later).toBeGreaterThan(0);
    expect(engagement.snapshot().damageControl.performance.pd).toBeLessThan(1);
    expect(engagement.snapshot().outcome).toBeNull();

    // Restoring it brings the air back.
    engagement.submit({ type: "setBusAllocation", system: "lifeSupport", power: 8 });
    engagement.advance(60);
    expect(engagement.snapshot().crew.effectiveness).toBeGreaterThan(later);
  });

  it("crew effectiveness reaching zero loses the engagement", () => {
    const engagement = createEngagement(cool, 1);
    engagement.submit({ type: "setBusAllocation", system: "lifeSupport", power: 0 });
    engagement.advance(600);
    const snapshot = engagement.snapshot();
    expect(snapshot.crew.effectiveness).toBe(0);
    expect(snapshot.outcome).toMatchObject({ result: "lost", cause: "crewLost" });
    expect(snapshot.time).toBeGreaterThan(180);
  });
});

describe("replay", () => {
  it("same seed and same damage-control commands give an identical event log", () => {
    const run = (): DomainEvent[] => {
      const engagement = createEngagement(engineFire(0.6), 7);
      engagement.submit({ type: "moveDcTeam", team: "C", compartment: "engineering" });
      engagement.advance(40);
      engagement.submit({ type: "sealCompartment", compartment: "reactor", sealed: true });
      engagement.advance(80);
      return engagement.drainEvents();
    };
    expect(run()).toEqual(run());
  });
});
