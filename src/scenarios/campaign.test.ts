import { describe, expect, it } from "vitest";
import { createEngagement, enemyTypes, type DomainEvent } from "../engine/index.ts";
import { threatDirector } from "../engine/systems/director.ts";
import { threats } from "../engine/systems/threats.ts";
import { engagementScenario, freshCondition, type Difficulty } from "../game/campaign.ts";
import { passivePlayer, competentPlayer, runFresh, runScripted } from "./balance.ts";
import { BALANCE_SEEDS } from "./balanceBands.ts";
import { campaign } from "./campaign.ts";

type WaveArrived = Extract<DomainEvent, { type: "waveArrived" }>;

const engagement = (n: number) => {
  const found = campaign[n - 1];
  if (!found) throw new Error(`No engagement ${String(n)}`);
  return found;
};

/**
 * The waves engagement `n` brings on normal with `seed`. Only the director and threats run, so
 * nothing is shot down and every wave arrives.
 */
const wavesOf = (n: number, seed: number): WaveArrived[] => {
  const scenario = engagementScenario(engagement(n).scenario, freshCondition(), "normal");
  const run = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
  run.advance(600);
  return run.drainEvents().filter((e): e is WaveArrived => e.type === "waveArrived");
};

/** Two waves from different directions released within 30 s of each other. */
const overlaps = (waves: readonly WaveArrived[]): boolean =>
  waves.some((a) =>
    waves.some((b) => a !== b && Math.abs(a.time - b.time) <= 30 && a.bearing !== b.bearing),
  );

const enemiesIn = (n: number, seed: number): Set<string> =>
  new Set(wavesOf(n, seed).map((w) => w.enemy));

describe("campaign data", () => {
  it("has five engagements run by the threat director, with rising threat budgets", () => {
    expect(campaign).toHaveLength(5);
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
    "brings overlapping waves in engagements 4 and 5, but not in the first (seed %i)",
    (seed) => {
      expect(overlaps(wavesOf(4, seed))).toBe(true);
      expect(overlaps(wavesOf(5, seed))).toBe(true);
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
    for (const n of [1, 2, 3, 4, 5]) {
      const ids = wavesOf(n, 1).map((w) => w.waveId);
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

  // The finale is the longest fight: engagements 4 and 5 outlast 2 and 3 on every band seed.
  it.each(BALANCE_SEEDS)(
    "engagements 4 and 5 last longer than 2 and 3 for the competent player (seed %i)",
    (seed) => {
      const time = (n: number) => runFresh(n, "normal", seed, competentPlayer).time;
      const short = Math.max(time(2), time(3));
      expect(time(4)).toBeGreaterThan(short);
      expect(time(5)).toBeGreaterThan(short);
    },
  );

  it("the competent player takes less damage in engagement 1 than doing nothing", () => {
    const passive = runScripted(engagement(1).scenario, 3, passivePlayer, 600);
    const reference = runScripted(engagement(1).scenario, 3, competentPlayer(), 600);
    expect(reference.snapshot.stats.damageTaken).toBeLessThan(passive.snapshot.stats.damageTaken);
  });
});
