/**
 * Skirmish rules: play beyond the campaign. A run is a string of rounds, each an engagement the
 * threat director builds from every enemy type it knows at a budget that rises round by round,
 * with the campaign's refit between rounds. A loss, a withdrawal, or stopping at a refit, ends the run; the
 * best run score per difficulty is kept locally, apart from campaign progress. Pure data in and
 * out; `main.ts` drives the screens.
 */
import {
  combinationRules,
  enemyTypes,
  isCapitalShip,
  setPieceCost,
  type CombinationRuleId,
  type EnemyTypeId,
  type RosterEntry,
  type Scenario,
  type SetPiece,
  type Snapshot,
} from "../engine/index.ts";
import type { SettingStorage } from "../settings.ts";
import {
  concludeEngagement,
  freshCondition,
  type RefitReport,
  type RefitSupplies,
  type ShipCondition,
} from "./campaign.ts";
import { difficulties, skirmishTuning, type Difficulty } from "./tuning.ts";

const enemyIds = Object.keys(enemyTypes) as EnemyTypeId[];
const combinations = Object.keys(combinationRules) as CombinationRuleId[];

/** Round `round`'s threat budget, before difficulty scaling. */
const roundBudget = (round: number): number =>
  skirmishTuning.budget.first + skirmishTuning.budget.perRound * (round - 1);

const two = (n: number): string => String(n).padStart(2, "0");

/**
 * Round `round` (from 1) of a skirmish, as the threat director's scenario description. Every
 * enemy type of a paced tier goes on the roster; capital ships come as set pieces once the
 * budget can carry them; every combination rule is allowed; and phases send more waves as the budget grows. The battle itself comes from the round's seed (`roundSeed`).
 */
export function skirmishRound(round: number): Scenario {
  const t = skirmishTuning;
  const budget = roundBudget(round);
  const perWave: Partial<Record<string, number>> = t.perWave;
  const roster: RosterEntry[] = [];
  const setPieces: SetPiece[] = [];
  for (const enemy of enemyIds) {
    const type = enemyTypes[enemy];
    if (isCapitalShip(enemy)) {
      if (type.cost <= budget * t.capitalShare) {
        setPieces.push({ id: `skirmish-${enemy}`, enemy, count: 1, time: t.capitalTime });
      }
      continue;
    }
    const limit = perWave[type.tier];
    if (limit !== undefined) roster.push({ enemy, perWave: limit });
  }
  const paced = Math.max(0, budget - setPieceCost({ budget, roster, setPieces, pacing: [] }));
  const pacing = t.pacing.map((phase) =>
    phase.waves === 0
      ? phase
      : {
          ...phase,
          waves: Math.max(phase.waves, Math.round((phase.share * paced) / t.waveBudget)),
        },
  );
  return {
    id: `skirmish-${String(round)}`,
    name: `Round ${two(round)}`,
    waves: [],
    director: { budget, roster, setPieces, pacing, combinations },
  };
}

/** The engagement seed for round `round` of the run started with `seed`. */
export const roundSeed = (seed: number, round: number): number => (seed + round) >>> 0;

/** Where a skirmish run stands: its seed, the next round (from 1), the ship and the run score. */
export interface SkirmishRun {
  seed: number;
  round: number;
  condition: ShipCondition;
  /** The sum of the won and withdrawn rounds' scores. */
  score: number;
  /** Refit supplies carried over from the last refit (none if absent). */
  supplies?: number;
}

/** A new run from `seed`: round 1, a fresh ship, no score. */
export const startSkirmish = (seed: number): SkirmishRun => ({
  seed,
  round: 1,
  condition: freshCondition(),
  score: 0,
});

/**
 * Where the run goes after a finished round. A victory banks the round's score and goes on
 * through the refit (`report`, and the refit `supplies` earned, spent and carried), as in the
 * campaign. A withdrawal banks the round's score and ends the run, so jumping out every round
 * can't farm score. A defeat ends the run with the score banked before it.
 */
export function concludeRound(
  run: SkirmishRun,
  snapshot: Snapshot,
  difficulty: Difficulty,
): {
  run: SkirmishRun;
  ended: boolean;
  report: RefitReport | null;
  supplies: RefitSupplies | null;
} {
  const after = concludeEngagement(
    { next: run.round, condition: run.condition, score: run.score, supplies: run.supplies ?? 0 },
    snapshot,
    difficulty,
  );
  if (!after) return { run, ended: true, report: null, supplies: null };
  const { next, condition, score } = after.progress;
  const advanced = { ...run, round: next, condition, score, supplies: after.supplies.carried };
  if (snapshot.outcome?.result === "withdrawn") {
    return { run: advanced, ended: true, report: null, supplies: null };
  }
  return { run: advanced, ended: false, report: after.report, supplies: after.supplies };
}

export const SKIRMISH_STORAGE_KEY = "starFortress.skirmish";

export interface SkirmishRecords {
  /** The best run score on `difficulty`, or null if none is kept. */
  best(difficulty: Difficulty): number | null;
  /** Keep `score` if it beats the best on `difficulty`; true if it did (a new best). */
  record(difficulty: Difficulty, score: number): boolean;
}

/**
 * Best skirmish scores per difficulty in local storage (`{ version: 1, best: { normal: n } }`),
 * under their own key, apart from campaign progress. Missing, corrupt or blocked storage reads
 * as no best; when storage is blocked the bests hold for this visit only.
 */
export function createSkirmishRecords(
  storage: SettingStorage | undefined,
  key = SKIRMISH_STORAGE_KEY,
): SkirmishRecords {
  const best: Partial<Record<Difficulty, number>> = {};
  try {
    const data: unknown = JSON.parse(storage?.getItem(key) ?? "null");
    const saved =
      typeof data === "object" && data !== null && "best" in data ? data.best : undefined;
    if (typeof saved === "object" && saved !== null) {
      for (const level of difficulties) {
        const value = (saved as Record<string, unknown>)[level];
        if (typeof value === "number" && Number.isFinite(value)) best[level] = value;
      }
    }
  } catch {
    // Corrupt or blocked: no bests.
  }
  return {
    best: (difficulty) => best[difficulty] ?? null,
    record(difficulty, score) {
      const previous = best[difficulty];
      if (previous !== undefined && score <= previous) return false;
      best[difficulty] = score;
      try {
        storage?.setItem(key, JSON.stringify({ version: 1, best }));
      } catch {
        // Storage full or blocked: the best holds for this visit.
      }
      return true;
    },
  };
}
