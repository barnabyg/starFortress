import { describe, expect, it } from "vitest";
import {
  arcOf,
  createEngagement,
  enemyTypes,
  type DomainEvent,
  type Scenario,
  type ThreatDirectorSpec,
} from "./index.ts";
import { systems } from "./systems/index.ts";
import { threatDirector } from "./systems/director.ts";
import { hull } from "./systems/hull.ts";
import { threats } from "./systems/threats.ts";

type WaveArrived = Extract<DomainEvent, { type: "waveArrived" }>;

const director = (spec: Partial<ThreatDirectorSpec> = {}): Scenario => ({
  id: "directed",
  name: "Directed",
  waves: [],
  director: {
    budget: 60,
    roster: [{ enemy: "hornet" }, { enemy: "missile" }, { enemy: "frigate", cap: 2 }],
    setPieces: [],
    pacing: [
      { duration: 30, share: 0.25, waves: 1 },
      { duration: 30, share: 0.75, waves: 2 },
    ],
    ...spec,
  },
});

/**
 * Every wave the director (and timed waves) release in `seconds`. Only the director and threat
 * systems run, so nothing is shot down and the ship can't be lost before the end.
 */
function wavesOf(scenario: Scenario, seed: number, seconds = 200): WaveArrived[] {
  const engagement = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
  engagement.advance(seconds);
  return engagement.drainEvents().filter((e): e is WaveArrived => e.type === "waveArrived");
}

const spend = (waves: readonly WaveArrived[]): number =>
  waves.reduce((sum, w) => sum + enemyTypes[w.enemy].cost * w.count, 0);

describe("threat director", () => {
  it("spends most of its budget and never more", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const total = spend(wavesOf(director(), seed));
      expect(total).toBeLessThanOrEqual(60);
      expect(total).toBeGreaterThan(60 * 0.8);
    }
  });

  it("follows the pacing profile: each phase's waves inside it, spending about its share", () => {
    const scenario = director({
      budget: 40,
      roster: [{ enemy: "hornet" }],
      pacing: [
        { duration: 20, share: 0.25, waves: 1 },
        { duration: 40, share: 0, waves: 0 },
        { duration: 20, share: 0.75, waves: 3 },
      ],
    });
    for (const seed of [1, 2, 3]) {
      const waves = wavesOf(scenario, seed);
      const build = waves.filter((w) => w.time < 20);
      const breather = waves.filter((w) => w.time >= 20 && w.time < 60);
      const spike = waves.filter((w) => w.time >= 60 && w.time < 80);
      expect(build).toHaveLength(1);
      expect(breather).toHaveLength(0);
      expect(spike).toHaveLength(3);
      expect(waves).toHaveLength(4);
      expect(spend(build)).toBe(10);
      expect(spend(spike)).toBe(30);
    }
  });

  it("releases set pieces at their times, paid for out of the budget", () => {
    const scenario = director({
      budget: 70,
      roster: [{ enemy: "hornet" }],
      setPieces: [{ id: "bb", enemy: "battleship", count: 1, time: 25, bearing: 10 }],
      pacing: [{ duration: 40, share: 1, waves: 2 }],
    });
    const waves = wavesOf(scenario, 1);
    const capital = waves.filter((w) => w.enemy === "battleship");
    expect(capital).toHaveLength(1);
    expect(capital[0]?.time).toBeCloseTo(25, 1);
    expect(capital[0]?.bearing).toBe(10);
    expect(capital[0]?.waveId).toBe("bb");
    // The other 30 points go on hornets.
    expect(spend(waves.filter((w) => w.enemy === "hornet"))).toBe(30);
  });

  it("leaves the other waves alone when a set piece's bearing is pinned", () => {
    const withPiece = (bearing?: number) =>
      director({
        setPieces: [
          {
            id: "c",
            enemy: "cruiser",
            count: 1,
            time: 5,
            ...(bearing === undefined ? {} : { bearing }),
          },
        ],
      });
    const others = (scenario: Scenario) => wavesOf(scenario, 3).filter((w) => w.waveId !== "c");
    expect(others(withPiece(123))).toEqual(others(withPiece()));
  });

  it("keeps to the roster and its caps", () => {
    const scenario = director({
      budget: 100,
      roster: [{ enemy: "frigate", cap: 3 }, { enemy: "hornet" }],
      pacing: [{ duration: 60, share: 1, waves: 6 }],
    });
    for (const seed of [1, 2, 3, 4]) {
      const waves = wavesOf(scenario, seed);
      for (const w of waves) expect(["frigate", "hornet"]).toContain(w.enemy);
      const frigates = waves.filter((w) => w.enemy === "frigate");
      expect(frigates.reduce((n, w) => n + w.count, 0)).toBeLessThanOrEqual(3);
    }
  });

  it("sends no more of a type in one wave than its roster entry allows", () => {
    const scenario = director({
      budget: 40,
      roster: [{ enemy: "missile", perWave: 6 }],
      pacing: [{ duration: 60, share: 1, waves: 2 }],
    });
    const waves = wavesOf(scenario, 1);
    expect(waves.map((w) => w.count)).toEqual([6, 6]);
  });

  it("mixes the roster: no type twice running while another would do", () => {
    const scenario = director({
      budget: 60,
      roster: [{ enemy: "hornet", weight: 5 }, { enemy: "missile" }],
      pacing: [{ duration: 60, share: 1, waves: 6 }],
    });
    for (const seed of [1, 2, 3, 4]) {
      const kinds = wavesOf(scenario, seed).map((w) => w.enemy);
      expect(kinds).toHaveLength(6);
      kinds.slice(1).forEach((kind, i) => {
        expect(kind).not.toBe(kinds[i]);
      });
    }
  });

  it("gives the same waves for the same seed, and different bearings for different seeds", () => {
    const strip = (w: WaveArrived) => ({ ...w });
    expect(wavesOf(director(), 7).map(strip)).toEqual(wavesOf(director(), 7).map(strip));
    const bearings = (seed: number) => wavesOf(director(), seed).map((w) => w.bearing);
    expect(bearings(1)).not.toEqual(bearings(2));
  });

  it("releases timed waves alongside the director's", () => {
    const scenario: Scenario = {
      ...director({ pacing: [{ duration: 10, share: 1, waves: 1 }] }),
      waves: [
        { id: "timed", enemy: "hornet", count: 3, bearing: 90, range: 40_000, startTime: 50 },
      ],
    };
    const waves = wavesOf(scenario, 1);
    const timed = waves.find((w) => w.waveId === "timed");
    expect(timed?.time).toBeCloseTo(50, 1);
    expect(waves.length).toBeGreaterThan(1);
  });

  it("is not won before the director has released its last wave", () => {
    // Missiles, which PD stops well short of the hull, so the ship is safe in the lull.
    const scenario = director({
      budget: 4,
      roster: [{ enemy: "missile" }],
      pacing: [
        { duration: 5, share: 0.5, waves: 1 },
        { duration: 200, share: 0, waves: 0 },
        { duration: 5, share: 0.5, waves: 1 },
      ],
    });
    const engagement = createEngagement(scenario, 1, { systems });
    engagement.advance(200);
    expect(engagement.snapshot().outcome).toBeNull();
    expect(engagement.snapshot().contacts).toHaveLength(0);
    engagement.advance(200);
    const events = engagement.drainEvents();
    const won = events.find((e) => e.type === "engagementWon");
    const lastWave = events.filter((e) => e.type === "waveArrived").at(-1);
    expect(lastWave?.time).toBeGreaterThan(200);
    expect(won?.time).toBeGreaterThan(lastWave?.time ?? Infinity);
  });
});

describe("threat director hold-back", () => {
  const holdBack = { hullBelow: 0.5, fires: 2, heatThrottle: true, maxHold: 20 };
  /** One wave due early on, with the ship at `startingHull` of 100. */
  const drowning = (startingHull: number, withHoldBack = true): Scenario => ({
    ...director({
      budget: 10,
      roster: [{ enemy: "hornet" }],
      pacing: [{ duration: 10, share: 1, waves: 1 }],
    }),
    startingHull,
    hullMax: 100,
    ...(withHoldBack && { holdBack }),
  });
  const run = (scenario: Scenario) => {
    const engagement = createEngagement(scenario, 1, { systems: [hull, threatDirector, threats] });
    engagement.advance(60);
    return engagement.drainEvents();
  };
  const arrivalTime = (events: readonly DomainEvent[]) =>
    events.find((e) => e.type === "waveArrived" && e.waveId !== "hit")?.time ?? Infinity;

  /**
   * The ship enters at 20 of 100 and a missile salvo, with PD off, takes it below half of what
   * it entered with before the director's one wave falls due after 20 s.
   */
  const hitHard = (withHoldBack = true): DomainEvent[] => {
    const scenario: Scenario = {
      ...director({
        budget: 10,
        roster: [{ enemy: "hornet" }],
        pacing: [
          { duration: 20, share: 0, waves: 0 },
          { duration: 10, share: 1, waves: 1 },
        ],
      }),
      waves: [{ id: "hit", enemy: "missile", count: 6, bearing: 0, range: 2_000, startTime: 0 }],
      startingHull: 20,
      hullMax: 100,
      ...(withHoldBack && { holdBack }),
    };
    const engagement = createEngagement(scenario, 1, { systems });
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.advance(60);
    return engagement.drainEvents();
  };

  it("holds the next wave while the hull is below tolerance, then releases it after the longest hold", () => {
    const due = arrivalTime(hitHard(false));
    expect(due).toBeGreaterThan(20);
    expect(due).toBeLessThan(30);
    const events = hitHard();
    const held = events.find((e) => e.type === "waveHeld");
    const released = events.find((e) => e.type === "heldWaveReleased");
    expect(held?.type === "waveHeld" && held.hullFraction).toBeLessThan(0.5);
    expect(held?.time).toBeCloseTo(due, 1);
    expect(released?.time).toBeCloseTo(due + 20, 1);
    expect(arrivalTime(events)).toBeCloseTo(due + 20, 1);
    expect(released?.type === "heldWaveReleased" && released.heldFor).toBeCloseTo(20, 1);
  });

  it("does not hold a wave for damage the ship carried into the engagement", () => {
    const events = run(drowning(12));
    expect(events.some((e) => e.type === "waveHeld")).toBe(false);
    expect(arrivalTime(events)).toBeCloseTo(arrivalTime(run(drowning(12, false))), 5);
  });

  it("does not hold a wave while the ship is within tolerance", () => {
    const events = run(drowning(80));
    expect(events.some((e) => e.type === "waveHeld")).toBe(false);
    expect(arrivalTime(events)).toBeCloseTo(arrivalTime(run(drowning(80, false))), 5);
  });

  it("counts burning compartments and a throttled heat sink as drowning", () => {
    const burning: Scenario = {
      ...drowning(100),
      startingFires: { crewDeckA: 0.5, crewDeckB: 0.5 },
    };
    const engagement = createEngagement(burning, 1, { systems });
    engagement.advance(15);
    expect(engagement.drainEvents().some((e) => e.type === "waveHeld")).toBe(true);
  });

  it("counts boarded compartments alongside burning ones, each compartment once", () => {
    const held = (scenario: Scenario): boolean => {
      const engagement = createEngagement(scenario, 1, { systems });
      // Doors shut, so the boarders stay put.
      engagement.submit({ type: "sealCompartment", compartment: "hangar", sealed: true });
      engagement.advance(15);
      return engagement.drainEvents().some((e) => e.type === "waveHeld");
    };
    expect(
      held({
        ...drowning(100),
        startingFires: { crewDeckB: 0.5 },
        startingBoarders: { hangar: 20 },
      }),
    ).toBe(true);
    expect(
      held({ ...drowning(100), startingFires: { hangar: 0.5 }, startingBoarders: { hangar: 20 } }),
    ).toBe(false);
  });
});

describe("threat director combination rules", () => {
  const combined = (pacing: ThreatDirectorSpec["pacing"]) =>
    director({
      budget: 60,
      roster: [{ enemy: "hornet" }],
      combinations: ["cruiserCrossfire"],
      pacing,
    });

  it("sends a cruiser with a missile salvo on the opposite arc, together", () => {
    const scenario = combined([
      { duration: 20, share: 0.3, waves: 1 },
      { duration: 20, share: 0.7, waves: 1 },
    ]);
    for (const seed of [1, 2, 3, 4]) {
      const waves = wavesOf(scenario, seed);
      const cruiser = waves.find((w) => w.enemy === "cruiser");
      const salvo = waves.find((w) => w.enemy === "missile");
      expect(cruiser).toBeDefined();
      expect(salvo).toBeDefined();
      if (!cruiser || !salvo) return;
      expect(salvo.time).toBe(cruiser.time);
      expect(cruiser.time).toBeGreaterThanOrEqual(20);
      const opposite = { bow: "stern", stern: "bow", port: "starboard", starboard: "port" };
      // The ship starts heading 000, so compass bearings are ship-relative.
      expect(arcOf(salvo.bearing)).toBe(opposite[arcOf(cruiser.bearing)]);
      expect(spend(waves)).toBeLessThanOrEqual(60);
    }
  });

  it("does not use a combination before its earliest phase", () => {
    const scenario = combined([{ duration: 20, share: 1, waves: 2 }]);
    const waves = wavesOf(scenario, 1);
    expect(waves.some((w) => w.enemy === "cruiser" || w.enemy === "missile")).toBe(false);
  });

  it("does not use a combination the budget can't pay for", () => {
    const scenario = {
      ...combined([
        { duration: 20, share: 0.5, waves: 1 },
        { duration: 20, share: 0.5, waves: 1 },
      ]),
    };
    if (scenario.director) scenario.director = { ...scenario.director, budget: 30 };
    const waves = wavesOf(scenario, 1);
    expect(waves.some((w) => w.enemy === "cruiser")).toBe(false);
  });

  it("gives the same battle for the same seed", () => {
    const scenario = combined([
      { duration: 20, share: 0.3, waves: 1 },
      { duration: 20, share: 0.7, waves: 2 },
    ]);
    expect(wavesOf(scenario, 9)).toEqual(wavesOf(scenario, 9));
  });
});

describe("threat director: jammer then a missile salvo", () => {
  const scenario = director({
    budget: 60,
    roster: [{ enemy: "hornet" }],
    combinations: ["jammerSalvo"],
    pacing: [
      { duration: 20, share: 0.3, waves: 1 },
      { duration: 20, share: 0.7, waves: 1 },
    ],
  });

  it("sends a jammer already jamming us with a missile salvo, together", () => {
    for (const seed of [1, 2, 3, 4]) {
      const engagement = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
      engagement.advance(200);
      const events = engagement.drainEvents();
      expect(events.filter((e) => e.type === "combinationSent").map((e) => e.rule)).toEqual([
        "jammerSalvo",
      ]);
      const waves = events.filter((e): e is WaveArrived => e.type === "waveArrived");
      const jammer = waves.find((w) => w.enemy === "jammer");
      const salvo = waves.find((w) => w.enemy === "missile");
      expect(jammer).toBeDefined();
      expect(salvo).toBeDefined();
      if (!jammer || !salvo) return;
      expect(salvo.time).toBe(jammer.time);
      expect(jammer.range).toBeLessThan(enemyTypes.jammer.jamming.range);
      expect(spend(waves)).toBeLessThanOrEqual(60);
    }
  });
});

describe("threat director: boarding during a fire", () => {
  const scenario = (fires: Scenario["startingFires"]): Scenario => ({
    ...director({
      budget: 100,
      roster: [{ enemy: "hornet" }],
      combinations: ["boardingDuringFire"],
      // Its earliest phase is the third.
      pacing: [
        { duration: 15, share: 0.2, waves: 1 },
        { duration: 15, share: 0.2, waves: 1 },
        { duration: 20, share: 0.6, waves: 1 },
      ],
    }),
    ...(fires && { startingFires: fires }),
  });
  const run = (s: Scenario, seed: number): DomainEvent[] => {
    // The whole ship runs, so the fires burn; nothing fights them.
    const engagement = createEngagement(s, seed, { systems });
    engagement.advance(60);
    return engagement.drainEvents();
  };

  it("sends a boarding tender on the bearing facing the burning compartment", () => {
    for (const [compartment, arc] of [
      // Away from the DC teams' stations on the crew decks, so the fires keep burning.
      ["engineering", "stern"],
      ["shieldGenPort", "port"],
    ] as const) {
      for (const seed of [1, 2, 3]) {
        const events = run(scenario({ [compartment]: 0.4 }), seed);
        expect(events.filter((e) => e.type === "combinationSent").map((e) => e.rule)).toEqual([
          "boardingDuringFire",
        ]);
        const tenders = events
          .filter((e): e is WaveArrived => e.type === "waveArrived")
          .filter((w) => w.enemy === "tender");
        expect(tenders.length).toBeGreaterThan(0);
        // The ship starts heading 000, so compass bearings are ship-relative.
        for (const tender of tenders) expect(arcOf(tender.bearing)).toBe(arc);
      }
    }
  });

  it("sends it as soon as a fire breaks out, between waves, keeping its cost in hand till then", () => {
    // A wave early in each phase, the third (the rule's earliest) running on long after its
    // wave. A missile salvo with PD off sets the ship burning after that wave, before the last.
    const late: Scenario = {
      ...director({
        budget: 100,
        roster: [{ enemy: "hornet" }],
        combinations: ["boardingDuringFire"],
        pacing: [
          { duration: 10, share: 0.2, waves: 1 },
          { duration: 10, share: 0.2, waves: 1 },
          { duration: 100, share: 0.4, waves: 1 },
          { duration: 100, share: 0.2, waves: 1 },
        ],
      }),
      waves: [
        { id: "hit", enemy: "missile", count: 20, bearing: 180, range: 6_000, startTime: 60 },
      ],
    };
    let checked = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const engagement = createEngagement(late, seed, { systems });
      engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
      engagement.advance(200);
      const events = engagement.drainEvents();
      const fire = events.find((e) => e.type === "fireStarted");
      if (!fire) continue;
      checked += 1;
      const sent = events.find((e) => e.type === "combinationSent");
      expect(sent?.type === "combinationSent" && sent.rule).toBe("boardingDuringFire");
      expect(sent?.time).toBeGreaterThan(60);
      expect(sent?.time).toBeLessThan(fire.time + 1);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("does not send it while nothing burns", () => {
    for (const seed of [1, 2, 3]) {
      const events = run(scenario(undefined), seed);
      expect(events.some((e) => e.type === "combinationSent")).toBe(false);
      // Its cost, kept in hand for a fire, goes on the last wave instead.
      const waves = events.filter((e): e is WaveArrived => e.type === "waveArrived");
      expect(spend(waves)).toBeGreaterThan(100 * 0.8);
      expect(events.some((e) => e.type === "waveArrived" && e.enemy === "tender")).toBe(false);
    }
  });
});

describe("threat director: screened carrier", () => {
  const scenario = director({
    budget: 120,
    roster: [{ enemy: "hornet" }],
    combinations: ["screenedCarrier"],
    pacing: [
      { duration: 20, share: 0.2, waves: 1 },
      { duration: 20, share: 0.8, waves: 1 },
    ],
  });

  it("sends a carrier with destroyers making attack runs, together", () => {
    for (const seed of [1, 2, 3, 4]) {
      const events = (() => {
        const engagement = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
        engagement.advance(200);
        return engagement.drainEvents();
      })();
      expect(events.filter((e) => e.type === "combinationSent").map((e) => e.rule)).toEqual([
        "screenedCarrier",
      ]);
      const waves = events.filter((e): e is WaveArrived => e.type === "waveArrived");
      const carrier = waves.find((w) => w.enemy === "carrier");
      const destroyers = waves.filter((w) => w.enemy === "destroyer");
      expect(carrier?.count).toBe(1);
      expect(destroyers.reduce((n, w) => n + w.count, 0)).toBeGreaterThanOrEqual(2);
      for (const d of destroyers) expect(d.time).toBe(carrier?.time);
      // The screen comes in inside its run range, so the runs start straight away.
      for (const d of destroyers)
        expect(d.range).toBeLessThan(enemyTypes.destroyer.movement.runRange);
      // Her fighters are part of her cost.
      expect(spend(waves.filter((w) => w.enemy !== "fighter"))).toBeLessThanOrEqual(120);
    }
  });

  it("keeps the carrier whole when the screen is scaled for difficulty", () => {
    const scaled: Scenario = {
      ...scenario,
      ...(scenario.director && {
        director: { ...scenario.director, combinationScale: 0.5 },
      }),
    };
    const engagement = createEngagement(scaled, 1, { systems: [threatDirector, threats] });
    engagement.advance(200);
    const waves = engagement
      .drainEvents()
      .filter((e): e is WaveArrived => e.type === "waveArrived");
    expect(waves.find((w) => w.enemy === "carrier")?.count).toBe(1);
    expect(waves.filter((w) => w.enemy === "destroyer").reduce((n, w) => n + w.count, 0)).toBe(1);
  });
});
