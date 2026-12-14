import { describe, expect, it } from "vitest";
import { createEngagement, enemyTypes, type DomainEvent } from "../engine/index.ts";
import { threatDirector } from "../engine/systems/director.ts";
import { threats } from "../engine/systems/threats.ts";
import {
  difficulties,
  engagementScenario,
  freshCondition,
  parseCampaignSave,
  type Difficulty,
} from "../game/campaign.ts";
import {
  carelessPlayer,
  competentPlayer,
  passivePlayer,
  runFresh,
  runScripted,
} from "./balance.ts";
import { BALANCE_SEEDS, SIMULATION_TIMEOUT_MS } from "./balanceBands.ts";
import { campaign } from "./campaign.ts";

type WaveArrived = Extract<DomainEvent, { type: "waveArrived" }>;

const engagement = (n: number) => {
  const found = campaign[n - 1];
  if (!found) throw new Error(`No engagement ${String(n)}`);
  return found;
};

/**
 * The waves the threat director sends in engagement `n` on normal with `seed` (not the craft a
 * carrier launches, which are part of its cost). Only the director and threats run, so nothing
 * is shot down and every wave arrives.
 */
const wavesOf = (n: number, seed: number): WaveArrived[] => {
  const scenario = engagementScenario(engagement(n).scenario, freshCondition(), "normal");
  const run = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
  run.advance(600);
  const events = run.drainEvents();
  const launched = new Set(events.flatMap((e) => (e.type === "craftLaunched" ? [e.waveId] : [])));
  return events.filter(
    (e): e is WaveArrived => e.type === "waveArrived" && !launched.has(e.waveId),
  );
};

/** Two waves from different directions released within 30 s of each other. */
const overlaps = (waves: readonly WaveArrived[]): boolean =>
  waves.some((a) =>
    waves.some((b) => a !== b && Math.abs(a.time - b.time) <= 30 && a.bearing !== b.bearing),
  );

const enemiesIn = (n: number, seed: number): Set<string> =>
  new Set(wavesOf(n, seed).map((w) => w.enemy));

describe("campaign data", () => {
  it("has engagements run by the threat director, with rising threat budgets", () => {
    const budgets = campaign.map((e) => e.scenario.director?.budget ?? 0);
    for (let i = 1; i < budgets.length; i++) {
      expect(budgets[i]).toBeGreaterThan(budgets[i - 1] ?? Infinity);
    }
    for (const e of campaign) {
      expect(e.scenario.director).toBeDefined();
      expect(e.scenario.waves).toEqual([]);
    }
  });

  it.each(BALANCE_SEEDS)("spends most of each budget and never more (seed %i)", (seed) => {
    campaign.forEach((e, i) => {
      const spent = wavesOf(i + 1, seed).reduce(
        (sum, w) => sum + enemyTypes[w.enemy].cost * w.count,
        0,
      );
      expect(spent).toBeLessThanOrEqual(e.scenario.director?.budget ?? 0);
      expect(spent).toBeGreaterThan((e.scenario.director?.budget ?? 0) * 0.85);
    });
  });

  it.each(BALANCE_SEEDS)(
    "teaches drones, then salvos and a frigate, then a cruiser, then a battleship (seed %i)",
    (seed) => {
      expect([...enemiesIn(1, seed)]).toEqual(["hornet"]);
      expect(enemiesIn(2, seed)).toEqual(new Set(["hornet", "missile", "frigate"]));
      expect(enemiesIn(3, seed).has("cruiser")).toBe(true);
      expect(enemiesIn(5, seed).has("battleship")).toBe(true);
      for (const n of [1, 2, 3, 4]) expect(enemiesIn(n, seed).has("battleship")).toBe(false);
    },
  );

  it.each(BALANCE_SEEDS)(
    "brings in the carrier in engagement 6, behind escorts, and never before (seed %i)",
    (seed) => {
      const waves = wavesOf(6, seed);
      const carrier = waves.find((w) => w.enemy === "carrier");
      expect(carrier?.count).toBe(1);
      const escortedBefore = waves.some(
        (w) => w.enemy !== "carrier" && w.time < (carrier?.time ?? 0),
      );
      expect(escortedBefore).toBe(true);
      for (const n of [1, 2, 3, 4, 5]) expect(enemiesIn(n, seed).has("carrier")).toBe(false);
    },
  );

  it.each(BALANCE_SEEDS)(
    "brings in the boarding tender in engagement 7, beside known threats, and never before (seed %i)",
    (seed) => {
      const waves = wavesOf(7, seed);
      const tenders = waves.filter((w) => w.enemy === "tender");
      expect(tenders.length).toBeGreaterThan(0);
      const known = new Set(waves.filter((w) => w.enemy !== "tender").map((w) => w.enemy));
      expect(known.size).toBeGreaterThanOrEqual(2);
      // Every tender comes while another threat is arriving from another direction.
      for (const tender of tenders) {
        const others = waves.filter((w) => w.enemy !== "tender");
        expect(others.some((w) => overlaps([tender, w]))).toBe(true);
      }
      for (const n of [1, 2, 3, 4, 5, 6]) expect(enemiesIn(n, seed).has("tender")).toBe(false);
    },
  );

  it.each(BALANCE_SEEDS)(
    "brings the carrier, the boarding tender and known threats together in engagement 8, three or more at once (seed %i)",
    (seed) => {
      const waves = wavesOf(8, seed);
      const kinds = new Set(waves.map((w) => w.enemy));
      expect(kinds.has("carrier")).toBe(true);
      expect(kinds.has("tender")).toBe(true);
      expect(kinds.has("destroyer")).toBe(true);
      // Three or more threats at once: different kinds arriving within a minute of each other.
      const atOnce = Math.max(
        ...waves.map(
          (a) =>
            new Set(waves.filter((b) => Math.abs(a.time - b.time) <= 60).map((b) => b.enemy)).size,
        ),
      );
      expect(atOnce).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(BALANCE_SEEDS)(
    "sends the screened carrier in engagement 8 on every difficulty (seed %i)",
    (seed) => {
      for (const difficulty of difficulties) {
        const scenario = engagementScenario(engagement(8).scenario, freshCondition(), difficulty);
        const run = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
        run.advance(600);
        const sent = run.drainEvents().filter((e) => e.type === "combinationSent");
        expect(
          sent.map((e) => e.rule),
          difficulty,
        ).toContain("screenedCarrier");
      }
    },
  );

  it("lets engagement 8 board during a fire, and no earlier engagement use the new rules", () => {
    expect(engagement(8).scenario.director?.combinations).toContain("boardingDuringFire");
    expect(engagement(8).scenario.director?.combinations).toContain("screenedCarrier");
    for (const e of campaign.slice(0, 7)) {
      const rules = e.scenario.director?.combinations ?? [];
      expect(rules).not.toContain("boardingDuringFire");
      expect(rules).not.toContain("screenedCarrier");
    }
  });

  it("ends the campaign with engagement 8", () => {
    expect(campaign).toHaveLength(8);
    expect(campaign.at(-1)?.scenario.name).toBe("Engagement 08");
  });

  it.each([6, 7, 8])("paces engagement %i as build, spike, breathing space, bigger spike", (n) => {
    const pacing = engagement(n).scenario.director?.pacing ?? [];
    const breathers = pacing.flatMap((p, i) => (p.waves === 0 ? [i] : []));
    expect(breathers.length).toBeGreaterThan(0);
    const before = pacing.slice(0, breathers[0]).filter((p) => p.waves > 0);
    const after = pacing.slice((breathers.at(-1) ?? 0) + 1).filter((p) => p.waves > 0);
    expect(before.length).toBeGreaterThanOrEqual(2);
    const lastSpike = after.at(-1);
    expect(lastSpike?.share).toBeGreaterThan(Math.max(...before.map((p) => p.share)));
  });

  it("follows engagement 5 with engagement 6 for a saved campaign", () => {
    const saved = parseCampaignSave(
      JSON.stringify({ version: 2, next: 5, condition: freshCondition(), score: 1000 }),
    );
    expect(saved?.next).toBe(5);
    expect(campaign[saved?.next ?? -1]?.scenario.name).toBe("Engagement 06");
  });

  it("follows engagement 7 with engagement 8 for a saved campaign", () => {
    const saved = parseCampaignSave(
      JSON.stringify({ version: 2, next: 7, condition: freshCondition(), score: 1000 }),
    );
    expect(campaign[saved?.next ?? -1]?.scenario.name).toBe("Engagement 08");
  });

  it("follows engagement 6 with engagement 7 for a saved campaign", () => {
    const saved = parseCampaignSave(
      JSON.stringify({ version: 2, next: 6, condition: freshCondition(), score: 1000 }),
    );
    expect(saved?.next).toBe(6);
    expect(campaign[saved?.next ?? -1]?.scenario.name).toBe("Engagement 07");
  });

  it.each(BALANCE_SEEDS)(
    "brings overlapping waves in engagements 4 to 8, but not in the first (seed %i)",
    (seed) => {
      expect(overlaps(wavesOf(4, seed))).toBe(true);
      expect(overlaps(wavesOf(5, seed))).toBe(true);
      expect(overlaps(wavesOf(6, seed))).toBe(true);
      expect(overlaps(wavesOf(7, seed))).toBe(true);
      expect(overlaps(wavesOf(8, seed))).toBe(true);
      expect(overlaps(wavesOf(1, seed))).toBe(false);
    },
  );

  it.each(BALANCE_SEEDS)(
    "sends the cruiser crossfire combination in engagement 5 (seed %i)",
    (seed) => {
      const scenario = engagementScenario(engagement(5).scenario, freshCondition(), "normal");
      const run = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
      run.advance(600);
      const sent = run.drainEvents().filter((e) => e.type === "combinationSent");
      expect(sent.map((e) => e.rule)).toEqual(["cruiserCrossfire"]);
    },
  );

  it.each(BALANCE_SEEDS)(
    "sends a jammer with a missile salvo in engagement 4 on every difficulty, sized for it (seed %i)",
    (seed) => {
      const salvo = (difficulty: Difficulty): number => {
        const scenario = engagementScenario(engagement(4).scenario, freshCondition(), difficulty);
        const run = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
        run.advance(600);
        const events = run.drainEvents();
        const sent = events.filter((e) => e.type === "combinationSent");
        expect(
          sent.map((e) => e.rule),
          difficulty,
        ).toEqual(["jammerSalvo"]);
        const at = sent[0]?.time;
        const together = events.filter(
          (e): e is WaveArrived => e.type === "waveArrived" && e.time === at,
        );
        expect(
          together.map((w) => [w.enemy, w.count]),
          difficulty,
        ).toContainEqual(["jammer", 1]);
        return together.find((w) => w.enemy === "missile")?.count ?? 0;
      };
      // Normal sends the rule as written: a jammer and eight missiles.
      expect(salvo("normal")).toBe(8);
      expect(salvo("easy")).toBeLessThan(8);
      expect(salvo("hard")).toBeGreaterThan(8);
    },
  );

  it.each(BALANCE_SEEDS)(
    "never sends two cruisers within a minute of each other in engagement 5 (seed %i)",
    (seed) => {
      for (const difficulty of ["easy", "normal", "hard"] as Difficulty[]) {
        const scenario = engagementScenario(engagement(5).scenario, freshCondition(), difficulty);
        const run = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
        run.advance(600);
        const cruisers = run
          .drainEvents()
          .filter((e): e is WaveArrived => e.type === "waveArrived" && e.enemy === "cruiser")
          .map((w) => w.time);
        for (let i = 1; i < cruisers.length; i++) {
          expect((cruisers[i] ?? 0) - (cruisers[i - 1] ?? 0), difficulty).toBeGreaterThan(60);
        }
      }
    },
  );

  it("starts engagement 4 with a fire below decks", () => {
    expect(Object.keys(engagement(4).scenario.startingFires ?? {})).not.toHaveLength(0);
  });

  it("uses unique wave ids", () => {
    for (const n of campaign.keys()) {
      const ids = wavesOf(n + 1, 1).map((w) => w.waveId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe("balance", () => {
  // Hands off with the rails on manual (the default): only PD's automation fights.
  it.each([1, 2])("a passive player loses engagement 3 within four minutes (seed %i)", (seed) => {
    const { outcome } = runScripted(engagement(3).scenario, seed, passivePlayer, 240);
    expect(outcome?.result).toBe("lost");
  });

  // Auto rails (hitting less often than assigned ones) clear engagement 2's frigates on their
  // own, but not engagement 3's cruiser in time; 4 still needs a captain.
  it.each([1, 3])("a passive player with auto rails loses engagement 3 (seed %i)", (seed) => {
    const scenario = { ...engagement(3).scenario, railMode: "auto" as const };
    const { outcome } = runScripted(scenario, seed, passivePlayer, 300);
    expect(outcome?.result).toBe("lost");
  });

  it.each([1, 2])("a passive player with auto rails loses engagement 4 (seed %i)", (seed) => {
    const scenario = { ...engagement(4).scenario, railMode: "auto" as const };
    const { outcome } = runScripted(scenario, seed, passivePlayer, 300);
    expect(outcome?.result).toBe("lost");
  });

  it.each([1, 2, 3])("the competent player wins engagement 1 (seed %i)", (seed) => {
    const { outcome } = runScripted(engagement(1).scenario, seed, competentPlayer(), 600);
    expect(outcome?.result).toBe("won");
  });

  // Later fights run longer: engagements 4 and 5 outlast 2 and 3 on every band seed, 6 lasts
  // at least as long as 4, 7 longer than 6 and 8 longer than 7, within the 3–12 minute
  // engagement.
  it.each(BALANCE_SEEDS)(
    "later engagements last longer than 2 and 3 for the competent player (seed %i)",
    (seed) => {
      // Seven full engagements: play each once, and give the test the simulation timeout.
      const times = new Map<number, number>();
      const time = (n: number): number => {
        const known = times.get(n);
        if (known !== undefined) return known;
        const t = runFresh(n, "normal", seed, competentPlayer).time;
        times.set(n, t);
        return t;
      };
      const short = Math.max(time(2), time(3));
      expect(time(4)).toBeGreaterThan(short);
      expect(time(5)).toBeGreaterThan(short);
      expect(time(6)).toBeGreaterThan(Math.max(short, 180));
      expect(time(6)).toBeLessThan(720);
      expect(time(7)).toBeGreaterThan(time(6));
      expect(time(7)).toBeLessThan(720);
      expect(time(8)).toBeGreaterThan(time(7));
      expect(time(8)).toBeLessThan(720);
    },
    SIMULATION_TIMEOUT_MS,
  );

  it("the competent captain turns the lance onto a carrier", () => {
    const scenario = {
      id: "carrier-only",
      name: "Carrier",
      startingHull: 10_000,
      waves: [
        { id: "c", enemy: "carrier" as const, count: 1, bearing: 120, range: 30_000, startTime: 1 },
      ],
    };
    const engagement = createEngagement(scenario, 1);
    const player = competentPlayer();
    const lanced: string[] = [];
    for (let t = 0; t < 240 && !engagement.snapshot().outcome; t++) {
      for (const command of player(engagement.snapshot())) engagement.submit(command);
      engagement.advance(1);
      for (const e of engagement.drainEvents())
        if (e.type === "lanceFired") lanced.push(e.targetId);
    }
    expect(lanced).toContain("c-1");
  });

  it("the competent captain sends DC teams to boarders and fires, after a magazine cooking off", () => {
    const scenario = {
      id: "boarded",
      name: "Boarded",
      startingHull: 10_000,
      waves: [],
      startingFires: { magazine: 0.3 },
      startingBoarders: { engineering: 4, hangar: 3 },
    };
    const run = createEngagement(scenario, 1);
    run.advance(1);
    const moves = competentPlayer()(run.snapshot()).flatMap((c) =>
      c.type === "moveDcTeam" ? [[c.team, c.compartment]] : [],
    );
    expect(moves[0]?.[1]).toBe("magazine");
    expect(moves.map((m) => m[1]).sort()).toEqual(["engineering", "hangar", "magazine"]);
    const careless = carelessPlayer()(run.snapshot()).filter((c) => c.type === "moveDcTeam");
    expect(careless).toEqual([]);
  });

  it("the competent player takes less damage in engagement 1 than doing nothing", () => {
    const passive = runScripted(engagement(1).scenario, 3, passivePlayer, 600);
    const reference = runScripted(engagement(1).scenario, 3, competentPlayer(), 600);
    expect(reference.snapshot.stats.damageTaken).toBeLessThan(passive.snapshot.stats.damageTaken);
  });
});
