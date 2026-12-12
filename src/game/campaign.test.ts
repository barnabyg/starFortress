import { describe, expect, it } from "vitest";
import { createEngagement, type Scenario } from "../engine/index.ts";
import {
  concludeEngagement,
  conditionOf,
  createCampaignStore,
  engagementScenario,
  freshCondition,
  parseCampaignSave,
  refit,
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
    const { condition: after, report } = refit(before, "normal");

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

  it("refit restocks missiles by the difficulty's restock fraction", () => {
    const fresh = freshCondition();
    const before: ShipCondition = { ...fresh, missiles: 0 };
    // Normal restocks 80 % of what was spent, hard 40 %.
    const normal = refit(before, "normal");
    expect(normal.condition.missiles).toBe(Math.round(fresh.missileCapacity * 0.8));
    expect(normal.report.missilesLoaded).toBe(normal.condition.missiles);
    expect(refit(before, "hard").condition.missiles).toBe(Math.round(fresh.missileCapacity * 0.4));
  });

  it("refit is more generous on easy than on hard", () => {
    const before = battered();
    expect(refit(before, "easy").condition.hull).toBeGreaterThan(
      refit(before, "hard").condition.hull,
    );
  });

  it("refit clears light damage it leaves and keeps heavier damage in part", () => {
    const fresh = freshCondition();
    const before: ShipCondition = {
      ...fresh,
      compartments: {
        ...fresh.compartments,
        engineering: { ...fresh.compartments.engineering, damage: 0.2 },
        hangar: { ...fresh.compartments.hangar, damage: 1 },
      },
    };
    const { compartments } = refit(before, "normal").condition;
    // Normal repairs 80 %: 0.2 leaves 0.04, under the threshold; 1 leaves 0.2.
    expect(compartments.engineering.damage).toBe(0);
    expect(compartments.hangar.damage).toBeCloseTo(0.2, 6);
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
    const after = refit(before, "normal");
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
    expect(after.progress.condition).toEqual(refit(conditionOf(snapshot), "normal").condition);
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
