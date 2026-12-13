import { describe, expect, it } from "vitest";
import {
  compartments,
  createEngagement,
  enemyTypes,
  TICK_HZ,
  type CompartmentId,
  type DomainEvent,
  type Engagement,
  type Scenario,
  type WaveSpec,
} from "./index.ts";

/** A lone tender, with our guns manual and PD off unless a test turns them on. */
const alone = (...waves: WaveSpec[]): Scenario => ({
  id: "boarding",
  name: "Boarding",
  railMode: "manual",
  waves,
});

/** No enemies: boarders already aboard, damage control only. */
const quiet: Scenario = { id: "quiet", name: "Quiet", waves: [] };

const tender = (bearing: number, range = 6_000): WaveSpec => ({
  id: "b",
  enemy: "tender",
  count: 1,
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

const room = (engagement: Engagement, id: CompartmentId) =>
  engagement.snapshot().damageControl.compartments[id];

/** Runs with PD off so nothing stops the tender. */
function undefended(
  scenario: Scenario,
  seconds: number,
): { engagement: Engagement; events: DomainEvent[] } {
  const engagement = createEngagement(scenario, 1);
  engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
  engagement.advance(seconds);
  return { engagement, events: engagement.drainEvents() };
}

describe("boarding tenders", () => {
  it("close to contact range and attach a pod, putting boarders in the compartment nearest that arc", () => {
    const { engagement, events } = undefended(alone(tender(90)), 60);
    const attached = ofType(events, "boardingPodAttached");
    expect(attached).toEqual([
      expect.objectContaining({ contactId: "b-1", arc: "starboard", compartment: "crewDeckA" }),
    ]);
    const boarders = attached[0]?.boarders ?? 0;
    expect(boarders).toBe(enemyTypes.tender.boarders);
    expect(compartments.crewDeckA.exposure).toContain("starboard");
    // Spent on docking: it is gone from the plot, and is no kill.
    const snapshot = engagement.snapshot();
    expect(snapshot.contacts.find((c) => c.id === "b-1")).toBeUndefined();
    expect(snapshot.stats.kills).toBe(0);
    expect(ofType(events, "shipDestroyed")).toEqual([]);
  });

  it("start a docking approach once, inside their approach-call range", () => {
    const movement = enemyTypes.tender.movement;
    const { events } = undefended(alone(tender(270, movement.approachCallRange + 5_000)), 90);
    const approach = ofType(events, "dockingApproach");
    expect(approach).toEqual([expect.objectContaining({ contactId: "b-1", kind: "tender" })]);
    const docked = ofType(events, "boardingPodAttached")[0];
    expect(approach[0]?.time).toBeLessThan(docked?.time ?? 0);
    expect(approach[0]?.time).toBeGreaterThan(5_000 / enemyTypes.tender.speed - 1);
    expect(docked).toMatchObject({ arc: "port", compartment: "crewDeckB" });
  });

  it("dock astern into engineering", () => {
    const { events } = undefended(alone(tender(180)), 60);
    expect(ofType(events, "boardingPodAttached")).toEqual([
      expect.objectContaining({ arc: "stern", compartment: "engineering" }),
    ]);
  });

  it("killed on its approach puts no one aboard, and counts as a kill", () => {
    const engagement = createEngagement({ ...alone(tender(90, 30_000)), railMode: "auto" }, 1);
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.advance(120);
    const events = engagement.drainEvents();
    expect(ofType(events, "shipDestroyed")).toEqual([
      expect.objectContaining({ contactId: "b-1", kind: "tender" }),
    ]);
    expect(ofType(events, "boardingPodAttached")).toEqual([]);
    const aboard = Object.values(engagement.snapshot().damageControl.compartments).reduce(
      (sum, c) => sum + c.boarders,
      0,
    );
    expect(aboard).toBe(0);
    expect(engagement.snapshot().stats.kills).toBe(1);
  });
});

describe("boarders", () => {
  const aboard = (where: Partial<Record<CompartmentId, number>>): Scenario => ({
    ...quiet,
    startingBoarders: where,
  });

  it("kill the crew in their compartment and damage its systems", () => {
    const engagement = createEngagement(aboard({ sensors: 8 }), 1);
    engagement.advance(10);
    const sensors = room(engagement, "sensors");
    expect(sensors.crew).toBeLessThan(compartments.sensors.crew);
    expect(sensors.damage).toBeGreaterThan(0);
    expect(sensors.boarders).toBeGreaterThan(0);
    expect(ofType(engagement.drainEvents(), "crewCasualties")).toContainEqual(
      expect.objectContaining({ compartment: "sensors", cause: "boarders", team: null }),
    );
  });

  it("die to a big enough crew, are called cleared, and score as intercepts", () => {
    const engagement = createEngagement(aboard({ crewDeckA: 4 }), 1);
    engagement.advance(60);
    const deck = room(engagement, "crewDeckA");
    expect(deck.boarders).toBe(0);
    expect(deck.crew).toBeLessThan(compartments.crewDeckA.crew);
    expect(deck.crew).toBeGreaterThan(compartments.crewDeckA.crew / 2);
    expect(ofType(engagement.drainEvents(), "boardersCleared")).toEqual([
      expect.objectContaining({ compartment: "crewDeckA", by: "fighting" }),
    ]);
    expect(engagement.snapshot().stats.intercepts).toBe(4);
  });

  it("overrun a small crew left alone", () => {
    const engagement = createEngagement(aboard({ sensors: 8 }), 1);
    engagement.advance(60);
    expect(room(engagement, "sensors").crew).toBe(0);
  });

  it("fight DC teams sent to their compartment, with losses on both sides", () => {
    let teamLosses = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const engagement = createEngagement(aboard({ sensors: 8 }), seed);
      engagement.submit({ type: "moveDcTeam", team: "A", compartment: "sensors" });
      engagement.submit({ type: "moveDcTeam", team: "B", compartment: "sensors" });
      engagement.advance(20);
      const teams = engagement.snapshot().damageControl.teams;
      if (seed === 1) {
        expect(teams.filter((team) => team.status === "repelling").map((team) => team.id)).toEqual([
          "A",
          "B",
        ]);
      }
      engagement.advance(60);
      expect(room(engagement, "sensors").boarders).toBe(0);
      teamLosses += ofType(engagement.drainEvents(), "crewCasualties")
        .filter((e) => e.cause === "boarders" && e.team !== null)
        .reduce((sum, e) => sum + e.count, 0);
    }
    expect(teamLosses).toBeGreaterThan(0);
  });

  it("move on into neighbouring compartments through open doors", () => {
    const engagement = createEngagement(aboard({ engineering: 8 }), 2);
    engagement.advance(180);
    const spread = ofType(engagement.drainEvents(), "boardersSpread");
    expect(spread.length).toBeGreaterThan(0);
    const [first] = spread;
    expect(first?.from).toBe("engineering");
    expect(compartments.engineering.adjacent).toContain(first?.compartment);
    expect(first?.count).toBeGreaterThan(0);
    const total = Object.values(engagement.snapshot().damageControl.compartments).filter(
      (c) => c.boarders > 0,
    );
    expect(total.length).toBeGreaterThan(1);
  });

  it("that push on into a compartment act there from the next tick, not the tick they arrive", () => {
    // The bridge comes first in the compartment order; with its other doors sealed, boarders
    // can only spread into the sensor room, which comes after it.
    for (const seed of [1, 3, 4, 5]) {
      const engagement = createEngagement(aboard({ bridge: 8 }), seed);
      for (const next of compartments.bridge.adjacent) {
        if (next === "sensors") continue;
        engagement.submit({ type: "sealCompartment", compartment: next, sealed: true });
      }
      let spread = false;
      let before = room(engagement, "sensors");
      for (let tick = 0; tick < 300 * TICK_HZ && !spread; tick++) {
        before = room(engagement, "sensors");
        engagement.advance(1 / TICK_HZ);
        spread = ofType(engagement.drainEvents(), "boardersSpread").length > 0;
      }
      const label = `seed ${String(seed)}`;
      expect(spread, label).toBe(true);
      const sensors = room(engagement, "sensors");
      // Nothing else is at work in the sensor room (the idle ship's heat can start a fire).
      expect(before.fire, label).toBe(0);
      expect(sensors.boarders, label).toBeGreaterThan(0);
      expect(sensors.damage, label).toBe(before.damage);
      expect(sensors.boarderKillDebt, label).toBe(0);
    }
  });

  it("are held by sealed doors, their own or a neighbour's", () => {
    for (let seed = 1; seed <= 3; seed++) {
      const shut = createEngagement(aboard({ engineering: 8 }), seed);
      shut.submit({ type: "sealCompartment", compartment: "engineering", sealed: true });
      shut.advance(300);
      expect(ofType(shut.drainEvents(), "boardersSpread")).toEqual([]);

      const oneWayOut = createEngagement(aboard({ engineering: 8 }), seed);
      for (const next of compartments.engineering.adjacent) {
        if (next === "reactor") continue;
        oneWayOut.submit({ type: "sealCompartment", compartment: next, sealed: true });
      }
      oneWayOut.advance(300);
      const spread = ofType(oneWayOut.drainEvents(), "boardersSpread");
      expect(spread.length).toBeGreaterThan(0);
      for (const e of spread.filter((x) => x.from === "engineering")) {
        expect(e.compartment).toBe("reactor");
      }
    }
  });

  it("die when their compartment is vented, with the crew still inside", () => {
    const engagement = createEngagement(aboard({ hangar: 6 }), 1);
    engagement.advance(1);
    engagement.submit({ type: "ventCompartment", compartment: "hangar" });
    engagement.advance(1);
    const events = engagement.drainEvents();
    expect(ofType(events, "boardersCleared")).toEqual([
      expect.objectContaining({ compartment: "hangar", by: "vent" }),
    ]);
    expect(room(engagement, "hangar")).toMatchObject({ boarders: 0, crew: 0 });
    expect(engagement.snapshot().stats.intercepts).toBe(6);
  });

  it("die when their compartment is flooded", () => {
    const engagement = createEngagement(aboard({ engineering: 6 }), 1);
    engagement.submit({ type: "floodCompartment", compartment: "engineering" });
    engagement.advance(1);
    expect(ofType(engagement.drainEvents(), "boardersCleared")).toEqual([
      expect.objectContaining({ compartment: "engineering", by: "flood" }),
    ]);
    expect(room(engagement, "engineering")).toMatchObject({ boarders: 0, crew: 0 });
  });

  it("in the missile magazine can start a fire there, and so a cook-off", () => {
    const engagement = createEngagement(aboard({ magazine: 8 }), 1);
    engagement.advance(60);
    const events = engagement.drainEvents();
    expect(ofType(events, "fireStarted")).toContainEqual(
      expect.objectContaining({ compartment: "magazine", cause: "boarders" }),
    );
    expect(ofType(events, "cookOffStarted")).toHaveLength(1);
  });

  it("elsewhere start no fires", () => {
    const engagement = createEngagement(aboard({ hangar: 8 }), 1);
    engagement.submit({ type: "sealCompartment", compartment: "hangar", sealed: true });
    engagement.advance(120);
    expect(ofType(engagement.drainEvents(), "fireStarted")).toEqual([]);
  });
});
