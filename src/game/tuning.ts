import type { EnemyFireFactors } from "../engine/index.ts";

/** Difficulty levels, easiest first. Tactical pause is only available on the easiest. */
export const difficulties = ["easy", "normal", "hard"] as const;
export type Difficulty = (typeof difficulties)[number];

/** Campaign tuning: difficulty and refit. Starting values; expect to tune. */
export const campaignTuning = {
  /** Enemy count multiplier per wave (capital ships excepted), rounded, at least 1. */
  enemyCount: { easy: 0.75, normal: 1, hard: 1.25 } satisfies Record<Difficulty, number>,
  /**
   * Enemy fire per difficulty: the chance each enemy hit lands, and a multiplier on the damage
   * of those that do. Applies to every enemy, capital ships included. Normal is the engine's own
   * enemy data unchanged, so seeded test scenarios play the same on it.
   */
  enemyFire: {
    easy: { hitChance: 0.8, damage: 0.8 },
    normal: { hitChance: 1, damage: 1 },
    hard: { hitChance: 1, damage: 1.25 },
  } satisfies Record<Difficulty, EnemyFireFactors>,
  /**
   * Refit between engagements, as fractions of what was lost: `repair` hull and compartment
   * damage, `restock` PD rounds and rail slugs, `crew` replacement crew. DC teams always return
   * to full strength.
   */
  refit: {
    easy: { repair: 0.75, restock: 0.75, crew: 0.75 },
    normal: { repair: 0.5, restock: 0.5, crew: 0.5 },
    hard: { repair: 0.3, restock: 0.35, crew: 0.3 },
  } satisfies Record<Difficulty, { repair: number; restock: number; crew: number }>,
};
