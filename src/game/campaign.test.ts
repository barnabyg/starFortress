import { describe, expect, it } from "vitest";
import { createEngagement, type Scenario } from "../engine/index.ts";
import {
  concludeEngagement,
  conditionOf,
  createCampaignStore,
  engagementScenario,
  freshCondition,
  parseCampaignSave,
  applyRefit,
  refitProblem,
  standardAllocation,
  suppliesEarned,
  type RefitAllocation,
  type Difficulty,
  type ShipCondition,
} from "./campaign.ts";

const salvoAtUs: Scenario = {
  id: "hurt",
  name: "Hurt",
  pdAmmo: 0,
  waves: [
    { id: "m", enemy: "missile", count: 6, bearing: 90, range: 3_000, startTime: 0, spread: 2 },
  ],
};

/** The refit a captain gets without choosing, on the supplies a fresh engagement earns. */
function standardRefit(
  before: ShipCondition,
  difficulty: Difficulty,
  result: "won" | "withdrawn" = "won",
) {
  const supplies = suppliesEarned(result, difficulty);
  return applyRefit(before, standardAllocation(before, supplies), supplies);
}

/** Fight a short battle that damages the ship, and return its condition afterwards. */
function battered(): ShipCondition {
  const engagement = createEngagement(salvoAtUs, 1);
  engagement.submit({ type: "assignWeapon", weapon: "railFore", targetId: "m-1" });
  engagement.advance(20);
  return conditionOf(engagement.snapshot());
}

const memoryStorage = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
};

describe("ship condition between engagements", () => {
  it("starts the campaign undamaged and fully stocked", () => {
    const fresh = freshCondition();
    expect(fresh.hull).toBe(fresh.hullMax);
    expect(fresh.pdAmmo).toBeGreaterThan(0);
    for (const c of Object.values(fresh.compartments)) expect(c.damage).toBe(0);
  });

  it("carries damage into the next engagement", () => {
    const condition = battered();
    expect(condition.hull).toBeLessThan(condition.hullMax);

    const next = createEngagement(engagementScenario(salvoAtUs, condition, "normal"), 2).snapshot();
    expect(next.hull.integrity).toBe(condition.hull);
    expect(next.pd.ammo).toBe(condition.pdAmmo);
    const lost = Object.values(next.damageControl.compartments).some((c) => c.damage > 0);
    expect(lost).toBe(true);
  });

  it("counts evacuated crew as back at their posts", () => {
    const engagement = createEngagement({ id: "evac", name: "Evac", waves: [] }, 1);
    engagement.submit({ type: "evacuateCompartment", compartment: "bridge", evacuate: true });
    engagement.advance(5);
    expect(engagement.snapshot().damageControl.compartments.bridge.evacuated).toBeGreaterThan(0);
    expect(conditionOf(engagement.snapshot()).compartments.bridge.crew).toBe(30);
  });

  it("lets a scenario's own ship state override the carried-over condition", () => {
    const scenario: Scenario = { ...salvoAtUs, startingHull: 20, pdAmmo: 0 };
    const snapshot = createEngagement(
      engagementScenario(scenario, battered(), "normal"),
      1,
    ).snapshot();
    expect(snapshot.hull).toEqual({ integrity: 20, max: 20, entered: 20 });
    expect(snapshot.pd.ammo).toBe(0);
  });

  it("refit repairs part of the damage and restocks part of the ammunition", () => {
    const fresh = freshCondition();
    const before: ShipCondition = { ...battered(), pdAmmo: 0 };
    const { condition: after, report } = standardRefit(before, "normal");

    expect(after.hull).toBeGreaterThan(before.hull);
    expect(after.hull).toBeLessThan(fresh.hullMax);
    expect(after.pdAmmo).toBeGreaterThan(0);
    expect(after.pdAmmo).toBeLessThan(fresh.pdAmmo);
    expect(report.hullRepaired).toBeCloseTo(after.hull - before.hull);
    expect(report.pdRoundsLoaded).toBe(after.pdAmmo);
  });

  it("carries the missile stock into the next engagement", () => {
    const frigate: Scenario = {
      id: "f",
      name: "F",
      waves: [{ id: "f", enemy: "frigate", count: 1, bearing: 0, range: 30_000, startTime: 0 }],
    };
    const engagement = createEngagement(frigate, 1);
    engagement.advance(0.1);
    engagement.submit({ type: "assignWeapon", weapon: "launchers", targetId: "f-1" });
    engagement.advance(5);
    const condition = conditionOf(engagement.snapshot());
    expect(condition.missiles).toBeLessThan(condition.missileCapacity);

    const next = createEngagement(engagementScenario(frigate, condition, "normal"), 2).snapshot();
    expect(next.launchers.missiles).toBe(condition.missiles);
  });

  it("the standard refit restocks more on easy than on hard after a heavy engagement", () => {
    const before: ShipCondition = { ...battered(), hull: 20, pdAmmo: 0, missiles: 0 };
    expect(standardRefit(before, "easy").condition.pdAmmo).toBeGreaterThan(
      standardRefit(before, "hard").condition.pdAmmo,
    );
  });

  it("gives campaign engagements a repair window after victory, unless the scenario sets its own", () => {
    const fresh = freshCondition();
    expect(engagementScenario(salvoAtUs, fresh, "normal").repairWindow).toBe(45);
    expect(engagementScenario({ ...salvoAtUs, repairWindow: 0 }, fresh, "hard").repairWindow).toBe(
      0,
    );
  });

  it("refit replaces some lost crew", () => {
    const before = battered();
    const crew = (c: ShipCondition) =>
      Object.values(c.compartments).reduce((sum, x) => sum + x.crew, 0);
    const after = standardRefit(before, "normal");
    expect(crew(after.condition)).toBeGreaterThanOrEqual(crew(before));
    expect(after.report.crewReplaced).toBe(crew(after.condition) - crew(before));
  });
});

describe("difficulty", () => {
  const drones: Scenario = {
    id: "d",
    name: "D",
    waves: [{ id: "w", enemy: "hornet", count: 8, bearing: 0, range: 40_000, startTime: 1 }],
  };
  const count = (s: Scenario) => s.waves[0]?.count;

  it("sends fewer enemies on easy and more on hard", () => {
    const fresh = freshCondition();
    expect(count(engagementScenario(drones, fresh, "normal"))).toBe(8);
    expect(count(engagementScenario(drones, fresh, "easy"))).toBeLessThan(8);
    expect(count(engagementScenario(drones, fresh, "hard"))).toBeGreaterThan(8);
  });

  it("makes enemy fire less accurate and weaker on easy, and deadlier on hard", () => {
    const parked: Scenario = {
      ...drones,
      waves: [{ id: "w", enemy: "hornet", count: 8, bearing: 0, range: 1_600, startTime: 0 }],
    };
    // The same eight drones at every difficulty, so only their fire differs.
    const damageTaken = (difficulty: Difficulty) => {
      const scenario = { ...engagementScenario(parked, freshCondition(), difficulty) };
      scenario.waves = parked.waves;
      scenario.startingHull = 10_000;
      const engagement = createEngagement(scenario, 5);
      engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
      engagement.advance(60);
      return engagement.snapshot().stats.damageTaken;
    };
    const easy = damageTaken("easy");
    const normal = damageTaken("normal");
    const hard = damageTaken("hard");
    expect(easy).toBeLessThan(normal * 0.8);
    expect(hard).toBeGreaterThan(normal * 1.1);
  });

  it("gives the threat director less to spend on easy and more on hard, capital ships aside", () => {
    const directed: Scenario = {
      id: "dd",
      name: "DD",
      waves: [],
      director: {
        budget: 80,
        roster: [{ enemy: "hornet", perWave: 8 }],
        setPieces: [
          { id: "bb", enemy: "battleship", count: 1, time: 10 },
          { id: "f", enemy: "frigate", count: 4, time: 5 },
        ],
        pacing: [{ duration: 30, share: 1, waves: 2 }],
      },
    };
    const at = (difficulty: Difficulty) =>
      engagementScenario(directed, freshCondition(), difficulty).director;
    // Normal: 40 battleship + 32 frigates + 8 paced.
    expect(at("normal")).toEqual(directed.director);
    const easy = at("easy");
    const hard = at("hard");
    expect(easy?.setPieces.map((p) => p.count)).toEqual([1, 3]);
    expect(hard?.setPieces.map((p) => p.count)).toEqual([1, 5]);
    // Easy: 40 + 24 + 6; hard: 40 + 40 + 10.
    expect(easy?.budget).toBe(70);
    expect(hard?.budget).toBe(90);
    expect(easy?.roster[0]?.perWave).toBe(6);
    expect(hard?.roster[0]?.perWave).toBe(10);
  });

  it("holds the next wave on normal while the ship is drowning, but never on hard", () => {
    const directed: Scenario = {
      id: "drowning",
      name: "Drowning",
      waves: [],
      director: {
        budget: 10,
        roster: [{ enemy: "hornet" }],
        setPieces: [],
        pacing: [{ duration: 10, share: 1, waves: 1 }],
      },
    };
    // A fifth of the hull left, and fires in three compartments.
    const drowning = { ...freshCondition(), hull: freshCondition().hullMax * 0.2 };
    const firstWave = (difficulty: Difficulty) => {
      const scenario = {
        ...engagementScenario(directed, drowning, difficulty),
        startingFires: { crewDeckA: 0.3, crewDeckB: 0.3, hangar: 0.3 },
      };
      const engagement = createEngagement(scenario, 1);
      engagement.advance(10);
      return engagement.drainEvents().find((e) => e.type === "waveHeld" || e.type === "waveArrived")
        ?.type;
    };
    expect(firstWave("normal")).toBe("waveHeld");
    expect(firstWave("hard")).toBe("waveArrived");
  });

  it("holds the next wave on normal while the heat sink is full and systems are throttled", () => {
    // One wave, due after the sink has had time to fill.
    const directed: Scenario = {
      id: "overheated",
      name: "Overheated",
      waves: [],
      director: {
        budget: 10,
        roster: [{ enemy: "hornet" }],
        setPieces: [],
        pacing: [
          { duration: 50, share: 0, waves: 0 },
          { duration: 10, share: 1, waves: 1 },
        ],
      },
    };
    const firstWave = (overheat: boolean) => {
      const scenario = engagementScenario(directed, freshCondition(), "normal");
      const engagement = createEngagement(
        overheat ? { ...scenario, reactorMode: "overdrive" } : scenario,
        1,
      );
      if (overheat) {
        // Overdrive, a heavy bus and retracted radiators fill the sink in under 45 s.
        engagement.submit({ type: "setBusAllocation", system: "pd", power: 30 });
        engagement.submit({ type: "setBusAllocation", system: "rail", power: 30 });
      }
      engagement.advance(60);
      expect(engagement.snapshot().heat.throttled).toBe(overheat);
      return engagement
        .drainEvents()
        .find((e) => e.type === "waveHeld" || e.type === "waveArrived");
    };
    expect(firstWave(false)?.type).toBe("waveArrived");
    const held = firstWave(true);
    expect(held?.type).toBe("waveHeld");
    expect(held?.type === "waveHeld" && held.heatThrottled).toBe(true);
    expect(held?.type === "waveHeld" && held.fires).toBeLessThan(3);
  });

  it("does not hold a wave on easy for damage carried in from earlier engagements", () => {
    const directed: Scenario = {
      id: "carried",
      name: "Carried",
      waves: [],
      director: {
        budget: 10,
        roster: [{ enemy: "hornet" }],
        setPieces: [],
        pacing: [{ duration: 10, share: 1, waves: 1 }],
      },
    };
    // Entered at 40 % of the hull's maximum, below easy's tolerance, with nothing attacking.
    const battered = { ...freshCondition(), hull: freshCondition().hullMax * 0.4 };
    const engagement = createEngagement(engagementScenario(directed, battered, "easy"), 1);
    engagement.advance(10);
    const first = engagement
      .drainEvents()
      .find((e) => e.type === "waveHeld" || e.type === "waveArrived");
    expect(first?.type).toBe("waveArrived");
  });

  it("never removes a lone capital ship", () => {
    const lone: Scenario = {
      ...drones,
      waves: [{ id: "b", enemy: "battleship", count: 1, bearing: 0, range: 36_000, startTime: 1 }],
    };
    expect(count(engagementScenario(lone, freshCondition(), "easy"))).toBe(1);
  });

  it("spools the FTL drive faster on easy and slower on hard, 60 to 120 s", () => {
    const spool = (difficulty: Difficulty, scenario: Scenario = drones) =>
      createEngagement(engagementScenario(scenario, freshCondition(), difficulty), 1).snapshot().ftl
        .spoolTime;
    expect(spool("easy")).toBe(60);
    expect(spool("normal")).toBeGreaterThan(60);
    expect(spool("normal")).toBeLessThan(120);
    expect(spool("hard")).toBe(120);
    // A test scenario's own spool time wins.
    expect(spool("hard", { ...drones, ftlSpoolTime: 5 })).toBe(5);
  });
});

describe("after an engagement", () => {
  const start = { next: 1, condition: freshCondition(), score: 1000 };

  /** Spool the FTL drive under a missile salvo, and jump out damaged. */
  function withdrawnDamaged() {
    const scenario: Scenario = {
      ...salvoAtUs,
      ftlSpoolTime: 10,
      // A wave still to come, so the salvo spending itself doesn't win the engagement.
      waves: [
        ...salvoAtUs.waves,
        { id: "later", enemy: "hornet", count: 1, bearing: 0, range: 50_000, startTime: 999 },
      ],
    };
    const engagement = createEngagement(scenario, 1);
    engagement.submit({ type: "startFtlSpool" });
    engagement.advance(60);
    return engagement.snapshot();
  }

  it("a withdrawal advances the campaign, carrying the damage into the refit and banking its score", () => {
    const snapshot = withdrawnDamaged();
    expect(snapshot.outcome?.result).toBe("withdrawn");
    expect(snapshot.hull.integrity).toBeLessThan(snapshot.hull.max);

    const after = concludeEngagement(start, snapshot, "normal");
    expect(after).not.toBeNull();
    if (!after) return;
    expect(after.progress.next).toBe(2);
    expect(after.report.hullRepaired).toBeGreaterThan(0);
    expect(after.progress.condition).toEqual(
      standardRefit(conditionOf(snapshot), "normal", "withdrawn").condition,
    );
    expect(after.progress.condition.hull).toBeLessThan(snapshot.hull.max);
    expect(after.progress.score).toBeGreaterThan(start.score);
  });

  it("a defeat does not advance the campaign", () => {
    const engagement = createEngagement({ ...salvoAtUs, startingHull: 1 }, 1);
    engagement.advance(20);
    const snapshot = engagement.snapshot();
    expect(snapshot.outcome?.result).toBe("lost");
    expect(concludeEngagement(start, snapshot, "normal")).toBeNull();
  });
});

describe("campaign progress", () => {
  it("survives a reload", () => {
    const storage = memoryStorage();
    const condition = battered();
    createCampaignStore(storage).save({ next: 2, condition, score: 4321 });

    expect(createCampaignStore(storage).load()).toEqual({ next: 2, condition, score: 4321 });
  });

  it("saves in version 2, with the campaign's running score", () => {
    const storage = memoryStorage();
    createCampaignStore(storage).save({ next: 1, condition: freshCondition(), score: 1500 });
    const text = storage.getItem("starFortress.campaign");
    expect(JSON.parse(text ?? "null")).toMatchObject({ version: 2, next: 1, score: 1500 });
    expect(parseCampaignSave(text)?.score).toBe(1500);
  });

  it("loads a version-1 save, from before the score was kept, with a score of 0", () => {
    const fresh = freshCondition();
    const v1 = JSON.stringify({ version: 1, next: 2, condition: { ...fresh, hull: 70 } });
    const loaded = parseCampaignSave(v1);
    expect(loaded?.next).toBe(2);
    expect(loaded?.condition.hull).toBe(70);
    expect(loaded?.score).toBe(0);
  });

  it("round-trips the missile stock through a save", () => {
    const storage = memoryStorage();
    const condition = { ...freshCondition(), missiles: 5 };
    createCampaignStore(storage).save({ next: 2, condition, score: 0 });
    expect(createCampaignStore(storage).load()?.condition.missiles).toBe(5);
  });

  it("loads a save from before the launchers with a full missile magazine", () => {
    const fresh = freshCondition();
    const older: Partial<ShipCondition> = { ...fresh };
    delete older.missiles;
    delete older.missileCapacity;
    for (const version of [1, 2]) {
      const text = JSON.stringify({ version, next: 2, condition: older, score: 0 });
      const loaded = parseCampaignSave(text)?.condition;
      expect(loaded?.missiles).toBe(fresh.missileCapacity);
      expect(loaded?.missileCapacity).toBe(fresh.missileCapacity);
    }
  });

  it("loads a save from before the magazine with the magazine at full crew and no damage", () => {
    const fresh = freshCondition();
    const rooms: Partial<ShipCondition["compartments"]> = {
      ...fresh.compartments,
      engineering: { damage: 0.4, crew: 10, crewMax: 22 },
    };
    delete rooms.magazine;
    for (const version of [1, 2]) {
      const condition = { ...fresh, compartments: rooms };
      const text = JSON.stringify({ version, next: 2, condition, score: 0 });
      const loaded = parseCampaignSave(text)?.condition;
      expect(loaded?.compartments.magazine).toEqual({ damage: 0, crew: 10, crewMax: 10 });
      expect(loaded?.compartments.engineering).toEqual({ damage: 0.4, crew: 10, crewMax: 22 });
      const scenario = engagementScenario(
        { id: "q", name: "Q", waves: [] },
        loaded ?? fresh,
        "normal",
      );
      const room = createEngagement(scenario, 1).snapshot().damageControl.compartments.magazine;
      expect(room).toMatchObject({ crew: 10, damage: 0, fire: 0 });
    }
  });

  it("ignores missing or corrupt saves", () => {
    const storage = memoryStorage();
    expect(createCampaignStore(storage).load()).toBeNull();
    storage.setItem("starFortress.campaign", "{not json");
    expect(createCampaignStore(storage).load()).toBeNull();
    storage.setItem("starFortress.campaign", JSON.stringify({ version: 99, next: 1 }));
    expect(createCampaignStore(storage).load()).toBeNull();
  });

  it("loads a partial version-1 save, filling what is missing from a fresh ship", () => {
    const storage = memoryStorage();
    const fresh = freshCondition();
    const someCompartments = Object.fromEntries(
      Object.entries(fresh.compartments).filter(([id]) => id !== "bridge"),
    );
    storage.setItem(
      "starFortress.campaign",
      JSON.stringify({
        version: 1,
        next: 3,
        condition: {
          hull: 60,
          pdAmmo: "lots",
          railSlugs: { railFore: 7 },
          compartments: {
            ...someCompartments,
            engineering: { damage: 0.4, crew: 10 },
            reactor: "wrecked",
          },
          dcTeams: { A: 2, B: null },
        },
      }),
    );

    const loaded = createCampaignStore(storage).load();
    expect(loaded?.next).toBe(3);
    const condition = loaded?.condition;
    expect(condition).toMatchObject({
      hull: 60,
      hullMax: fresh.hullMax,
      pdAmmo: fresh.pdAmmo,
      pdAmmoCapacity: fresh.pdAmmoCapacity,
      railSlugs: { railFore: 7, railAft: fresh.railSlugs.railAft },
      railSlugCapacity: fresh.railSlugCapacity,
      dcTeams: { A: 2, B: fresh.dcTeams.B, C: fresh.dcTeams.C },
      dcTeamSize: fresh.dcTeamSize,
    });
    expect(condition?.compartments.bridge).toEqual(fresh.compartments.bridge);
    expect(condition?.compartments.reactor).toEqual(fresh.compartments.reactor);
    expect(condition?.compartments.engineering).toEqual({
      damage: 0.4,
      crew: 10,
      crewMax: fresh.compartments.engineering.crewMax,
    });
    // A loaded condition always builds a playable scenario.
    if (condition) expect(() => engagementScenario(salvoAtUs, condition, "normal")).not.toThrow();
  });

  it("migrates older saves forward rather than discarding them", () => {
    const fresh = freshCondition();
    // A pretend version 2 that counts the next engagement from 1 instead of 0.
    const migrations = {
      1: (save: Record<string, unknown>) => ({ ...save, next: Number(save.next) + 1 }),
    };
    const v1 = JSON.stringify({ version: 1, next: 1, condition: { ...fresh, hull: 50 } });
    const migrated = parseCampaignSave(v1, { version: 2, migrations });
    expect(migrated?.next).toBe(2);
    expect(migrated?.condition.hull).toBe(50);
    // A save newer than this build can read starts afresh.
    expect(
      parseCampaignSave(JSON.stringify({ version: 3, next: 1 }), { version: 2, migrations }),
    ).toBeNull();
  });

  it("can be cleared for a new campaign", () => {
    const storage = memoryStorage();
    const store = createCampaignStore(storage);
    store.save({ next: 1, condition: freshCondition(), score: 0 });
    store.clear();
    expect(store.load()).toBeNull();
  });
});

describe("refit supplies", () => {
  const none: RefitAllocation = {
    hull: 0,
    compartments: {},
    crew: {},
    pdRounds: 0,
    railSlugs: {},
    missiles: 0,
  };
  const halfHull = (): ShipCondition => ({ ...freshCondition(), hull: 50 });

  it("an allocation repairs hull by percent of maximum and spends supplies on it", () => {
    const one = applyRefit(halfHull(), { ...none, hull: 10 }, 1000);
    const two = applyRefit(halfHull(), { ...none, hull: 20 }, 1000);
    expect(one.condition.hull).toBeCloseTo(60, 6);
    expect(two.condition.hull).toBeCloseTo(70, 6);
    expect(one.supplies).toBeLessThan(1000);
    // Twice the repair costs twice the supplies.
    expect(1000 - two.supplies).toBeCloseTo(2 * (1000 - one.supplies), 6);
    expect(two.report.hullRepaired).toBeCloseTo(20, 6);
    expect(two.report.suppliesSpent).toBeCloseTo(1000 - two.supplies, 6);
  });
  it("rejects an allocation that costs more than the supplies", () => {
    const before = halfHull();
    expect(refitProblem(before, { ...none, hull: 10 }, 0)).toMatch(/supplies/i);
    expect(() => applyRefit(before, { ...none, hull: 10 }, 0)).toThrow(RangeError);
  });

  it("rejects repairing, recrewing or restocking past the maximum, and negative amounts", () => {
    const fresh = freshCondition();
    const worn: ShipCondition = {
      ...fresh,
      hull: 90,
      pdAmmo: fresh.pdAmmoCapacity - 10,
      missiles: fresh.missileCapacity - 1,
      compartments: {
        ...fresh.compartments,
        reactor: { ...fresh.compartments.reactor, damage: 0.3, crew: 20 },
      },
    };
    const plenty = 10_000;
    const rejected: RefitAllocation[] = [
      { ...none, hull: 11 },
      { ...none, compartments: { reactor: 31 } },
      { ...none, crew: { reactor: 3 } },
      { ...none, pdRounds: 11 },
      { ...none, missiles: 2 },
      { ...none, railSlugs: { railFore: 1 } },
      { ...none, hull: -1 },
      { ...none, pdRounds: 0.5 },
    ];
    for (const allocation of rejected) {
      expect(refitProblem(worn, allocation, plenty)).not.toBeNull();
      expect(() => applyRefit(worn, allocation, plenty)).toThrow(RangeError);
    }
    // Exactly to the maximum is fine.
    const full = applyRefit(
      worn,
      {
        ...none,
        hull: 10,
        compartments: { reactor: 30 },
        crew: { reactor: 2 },
        pdRounds: 10,
        missiles: 1,
      },
      plenty,
    ).condition;
    expect(full.hull).toBeCloseTo(100, 6);
    expect(full.compartments.reactor).toMatchObject({ damage: 0, crew: 22 });
    expect(full.pdAmmo).toBe(fresh.pdAmmoCapacity);
    expect(full.missiles).toBe(fresh.missileCapacity);
  });

  it("restores DC teams to full strength free of supplies", () => {
    const fresh = freshCondition();
    const before: ShipCondition = { ...fresh, dcTeams: { ...fresh.dcTeams, A: 0, B: 1 } };
    const after = applyRefit(before, none, 0);
    expect(after.condition.dcTeams).toEqual(fresh.dcTeams);
    expect(after.supplies).toBe(0);
    expect(after.report.crewReplaced).toBe(2 * fresh.dcTeamSize - 1);
  });

  it("clears compartment damage left below 5 % and keeps heavier damage", () => {
    const fresh = freshCondition();
    const before: ShipCondition = {
      ...fresh,
      compartments: {
        ...fresh.compartments,
        engineering: { ...fresh.compartments.engineering, damage: 0.2 },
        hangar: { ...fresh.compartments.hangar, damage: 1 },
      },
    };
    const after = applyRefit(
      before,
      { ...none, compartments: { engineering: 16, hangar: 80 } },
      100,
    );
    // 0.2 less 16 % leaves 0.04, under the threshold; 1 less 80 % leaves 0.2.
    expect(after.condition.compartments.engineering.damage).toBe(0);
    expect(after.condition.compartments.hangar.damage).toBeCloseTo(0.2, 6);
    expect(after.report.compartmentsRepaired).toBe(2);
  });

  /** After a typical engagement on Normal: hull, compartments, crew and ammunition spent. */
  function typicalNormal(): ShipCondition {
    const fresh = freshCondition();
    const room = (id: keyof ShipCondition["compartments"], damage: number, crewLost: number) => ({
      ...fresh.compartments[id],
      damage,
      crew: fresh.compartments[id].crewMax - crewLost,
    });
    return {
      ...fresh,
      hull: 55,
      pdAmmo: fresh.pdAmmoCapacity - 1_400,
      railSlugs: { railFore: fresh.railSlugCapacity - 80, railAft: fresh.railSlugCapacity - 70 },
      missiles: fresh.missileCapacity - 5,
      compartments: {
        ...fresh.compartments,
        forwardBattery: room("forwardBattery", 0.3, 8),
        pdForward: room("pdForward", 0.2, 6),
        engineering: room("engineering", 0.15, 5),
        crewDeckA: room("crewDeckA", 0.1, 6),
      },
    };
  }

  it("the standard allocation restores close to 80 % of what a typical Normal engagement cost", () => {
    const before = typicalNormal();
    const supplies = suppliesEarned("won", "normal");
    const allocation = standardAllocation(before, supplies);
    const { condition: after } = applyRefit(before, allocation, supplies);
    const fresh = freshCondition();
    const restored = (was: number, now: number, max: number) => (now - was) / (max - was);
    expect(restored(before.hull, after.hull, fresh.hullMax)).toBeCloseTo(0.8, 1);
    expect(restored(before.pdAmmo, after.pdAmmo, fresh.pdAmmoCapacity)).toBeCloseTo(0.8, 1);
    expect(restored(before.missiles, after.missiles, fresh.missileCapacity)).toBeCloseTo(0.8, 1);
    expect(after.compartments.forwardBattery.damage).toBeCloseTo(0.06, 2);
    expect(after.compartments.forwardBattery.crew).toBe(
      fresh.compartments.forwardBattery.crewMax - 2,
    );
    // Deterministic.
    expect(standardAllocation(before, supplies)).toEqual(allocation);
  });

  it("the standard allocation spends on crew, then hull, then compartments, then ammunition", () => {
    const before = typicalNormal();
    const crewOnly = standardAllocation(before, 10);
    // Ten supplies replace the crew (0.8 × 25 lost, 0.5 each) and nothing else.
    expect(Object.values(crewOnly.crew).reduce((a, b) => a + b, 0)).toBe(20);
    expect(crewOnly.hull).toBe(0);
    const some = standardAllocation(before, 30);
    expect(some.hull).toBeGreaterThan(0);
    expect(some.compartments).toEqual({});
    expect(some.pdRounds + some.missiles).toBe(0);
  });

  it("the standard allocation repairs the reactor, then the magazine, before the rest", () => {
    const fresh = freshCondition();
    const room = (id: keyof ShipCondition["compartments"]) => ({
      ...fresh.compartments[id],
      damage: 0.5,
    });
    const before: ShipCondition = {
      ...fresh,
      compartments: {
        ...fresh.compartments,
        bridge: room("bridge"),
        magazine: room("magazine"),
        reactor: room("reactor"),
      },
    };
    // 40 % of the reactor's damage costs 10 at 0.25 a percent; 15 covers it and half the magazine.
    const allocation = standardAllocation(before, 15);
    expect(allocation.compartments.reactor).toBeCloseTo(40, 6);
    expect(allocation.compartments.magazine).toBeCloseTo(20, 6);
    expect(allocation.compartments.bridge).toBeUndefined();
  });

  it("the standard allocation shares short supplies across ammunition by what was used", () => {
    const fresh = freshCondition();
    const before: ShipCondition = {
      ...fresh,
      pdAmmo: 0,
      railSlugs: { railFore: 0, railAft: 0 },
      missiles: 0,
    };
    const allocation = standardAllocation(before, 20);
    const share = (loaded: number, capacity: number) => loaded / capacity;
    const pd = share(allocation.pdRounds, fresh.pdAmmoCapacity);
    const slugs = share(allocation.railSlugs.railFore ?? 0, fresh.railSlugCapacity);
    expect(pd).toBeGreaterThan(0.1);
    expect(pd).toBeLessThan(0.8);
    expect(slugs).toBeCloseTo(pd, 1);
    expect(refitProblem(before, allocation, 20)).toBeNull();
  });

  it("a victory earns more supplies than a withdrawal, and Hard less than Normal", () => {
    expect(suppliesEarned("won", "normal")).toBeGreaterThan(suppliesEarned("withdrawn", "normal"));
    expect(suppliesEarned("withdrawn", "normal")).toBeGreaterThan(0);
    expect(suppliesEarned("won", "hard")).toBeLessThan(suppliesEarned("won", "normal"));
    expect(suppliesEarned("lost", "normal")).toBe(0);
  });
});

describe("refit supplies across engagements", () => {
  /** A won engagement against two drones the PD shoots down, from `ship`'s starting state. */
  const won = (ship: Partial<Scenario> = {}) => {
    const scenario: Scenario = {
      id: "won",
      name: "Won",
      ...ship,
      waves: [
        { id: "h", enemy: "hornet", count: 2, bearing: 90, range: 6_000, startTime: 0, spread: 3 },
      ],
    };
    const engagement = createEngagement(scenario, 1);
    for (let t = 0; t < 120 && !engagement.snapshot().outcome; t += 1) engagement.advance(1);
    const snapshot = engagement.snapshot();
    expect(snapshot.outcome?.result).toBe("won");
    return snapshot;
  };

  it("carries unspent supplies over to the next refit, up to the cap", () => {
    // An easy win spends little: the rest of what was earned is carried, up to the cap.
    const first = concludeEngagement(
      { next: 0, condition: freshCondition(), score: 0 },
      won(),
      "normal",
    );
    expect(first?.supplies).toMatchObject({ brought: 0, earned: 100, carried: 50 });
    expect(first?.supplies.spent).toBeLessThan(50);
    expect(first?.progress.supplies).toBe(50);
    const second = first && concludeEngagement(first.progress, won(), "normal");
    expect(second?.supplies).toMatchObject({ brought: 50, earned: 100, carried: 50 });
  });

  it("spends carried supplies as well as those earned", () => {
    // Empty magazines and wrecked rooms: making good 80 % costs more than one victory earns.
    const snapshot = won({
      railSlugs: { railFore: 0, railAft: 0 },
      launcherMissiles: 0,
      startingCompartments: { hangar: { damage: 1 }, crewDeckB: { damage: 1 } },
    });
    const start = { next: 0, condition: freshCondition(), score: 0 };
    const earnedOnly = concludeEngagement(start, snapshot, "normal");
    const withCarried = concludeEngagement({ ...start, supplies: 40 }, snapshot, "normal");
    // Whole missiles and slugs may leave a sliver unspent.
    expect(earnedOnly?.supplies.earned).toBe(100);
    expect(earnedOnly?.supplies.spent).toBeGreaterThan(95);
    expect(withCarried?.supplies.brought).toBe(40);
    expect(withCarried?.supplies.spent).toBeGreaterThan(100);
    expect(withCarried?.progress.condition.railSlugs.railFore).toBeGreaterThan(
      earnedOnly?.progress.condition.railSlugs.railFore ?? Infinity,
    );
  });
});
