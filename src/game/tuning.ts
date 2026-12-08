/** Difficulty levels, easiest first. Tactical pause is only available on the easiest. */
export const difficulties = ["easy", "normal", "hard"] as const;
export type Difficulty = (typeof difficulties)[number];

/** Campaign tuning: difficulty and refit. Starting values; expect to tune. */
export const campaignTuning = {
  /** Enemy count multiplier per wave (capital ships excepted), rounded, at least 1. */
  enemyCount: { easy: 0.75, normal: 1, hard: 1.25 } satisfies Record<Difficulty, number>,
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
