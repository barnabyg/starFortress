import type { EnemyFireFactors, HoldBackTolerance, ThreatTier } from "../engine/index.ts";

/** Difficulty levels, easiest first. Tactical pause is only available on the easiest. */
export const difficulties = ["easy", "normal", "hard"] as const;
export type Difficulty = (typeof difficulties)[number];

/** Campaign tuning: difficulty, FTL spool time and refit. Starting values; expect to tune. */
export const campaignTuning = {
  /** Enemy count multiplier per wave (capital ships excepted), rounded, at least 1. */
  enemyCount: { easy: 0.75, normal: 1, hard: 1.25 } satisfies Record<Difficulty, number>,
  /**
   * Enemy fire per difficulty: the chance each enemy hit lands, and a multiplier on the damage
   * of those that do. Applies to every enemy, capital ships included. Normal is the engine's own
   * enemy data unchanged, so seeded test scenarios play the same on it.
   */
  enemyFire: {
    easy: { hitChance: 0.8, damage: 0.75 },
    normal: { hitChance: 1, damage: 1 },
    hard: { hitChance: 1, damage: 1.25 },
  } satisfies Record<Difficulty, EnemyFireFactors>,
  /**
   * When the threat director holds back its next wave because the player is overwhelmed (hull
   * fraction, burning compartments, heat throttle; see `HoldBackTolerance`). Hard never holds.
   */
  holdBack: {
    easy: { hullBelow: 0.5, fires: 2, heatThrottle: true, maxHold: 25 },
    normal: { hullBelow: 0.3, fires: 3, heatThrottle: true, maxHold: 15 },
    hard: null,
  } satisfies Record<Difficulty, HoldBackTolerance | null>,
  /** Seconds the FTL spool takes to withdraw from an engagement (design doc §5.5: 60–120 s). */
  ftlSpoolTime: { easy: 60, normal: 90, hard: 120 } satisfies Record<Difficulty, number>,
  /**
   * Refit supplies: what the refit spends to make good hull, compartment damage, crew and
   * ammunition (DC teams are restored free). A victory earns the difficulty's `pool`; a
   * withdrawal earns `withdrawalShare` of it. Supplies left unspent carry over to the next refit,
   * up to `carryCap`. `cost` is supplies per unit: per percent of maximum hull, per percent of
   * a compartment's damage, per crew member, PD round, rail slug and missile.
   */
  refitSupplies: {
    pool: { easy: 120, normal: 100, hard: 90 } satisfies Record<Difficulty, number>,
    withdrawalShare: 0.5,
    carryCap: 50,
    cost: {
      hullPercent: 1,
      damagePercent: 0.25,
      crew: 0.5,
      pdRound: 0.01,
      slug: 0.1,
      missile: 2,
    },
    /**
     * The standard allocation makes good this share of what was lost in each category, in its
     * priority order (crew in manned systems, the PD floor, hull, compartments, then
     * ammunition), as far as the supplies go; the rest carries over.
     */
    standardShare: 0.8,
    /**
     * Share of PD magazine capacity the standard allocation restocks to before it repairs the
     * hull. Hull before ammunition alone leaves PD nearly dry by the late campaign, and a captain
     * who accepts the standard allocation must not be sent into the finale without PD.
     */
    pdFloor: 0.75,
    /**
     * How much one press of a refit screen stepper changes a line: hull and compartment repair
     * in percent, crew in members, and PD rounds, rail slugs and missiles in units.
     */
    step: { hullPercent: 1, damagePercent: 4, crew: 1, pdRounds: 100, slugs: 10, missiles: 1 },
  },
  /**
   * Compartment damage the refit leaves below this is cleared, so a room once hit can come back
   * clean instead of keeping a sliver of damage for the rest of the campaign.
   */
  refitClearsDamageBelow: 0.05,
  /**
   * Seconds of repair window after a victory: the win is locked in and damage control works on
   * until the ship jumps out (or the captain ends it).
   */
  repairWindow: 45,
};

/** Engagement score: what each part of the fight is worth. Starting values; expect to tune. */
export const scoreTuning = {
  /** Points for keeping all the hull the ship entered with; scales with the share kept. */
  hull: 1000,
  /** Points for winning; a defeat gets none. */
  victory: 500,
  /** Points for withdrawing by FTL jump: well below a victory. A withdrawal gets no speed bonus. */
  withdrawal: 150,
  /**
   * Fighting on is the reward for the risk: a victory's score before the multiplier never falls
   * below `victoryFloor`, and a withdrawal's never rises above `withdrawalCap`. Keep the cap
   * below the floor, so every withdrawal scores below every victory on the same difficulty.
   */
  victoryFloor: 500,
  withdrawalCap: 400,
  /**
   * Points per enemy craft destroyed and per munition shot down. Kept small: counts grow with
   * the engagement and the difficulty, and must not drown out how well the ship came through.
   */
  kill: 10,
  intercept: 5,
  /** Speed bonus: `timeBonus` less `timePenaltyPerSecond` per second taken, never below 0. */
  timeBonus: 600,
  timePenaltyPerSecond: 2,
  /** Points lost per PD round, rail slug and ship missile fired. */
  pdRound: 0.05,
  slug: 0.5,
  missile: 2.5,
  /** The score before this multiplier is the one rated: harder difficulties score more. */
  multiplier: { easy: 1, normal: 1.5, hard: 2 } satisfies Record<Difficulty, number>,
  /** Lowest unmultiplied score for each rating, best first. Only a victory is rated. */
  ratings: [
    { rating: "gold", min: 1750 },
    { rating: "silver", min: 1400 },
    { rating: "bronze", min: 1000 },
  ] as const,
};

/**
 * Skirmish rounds: the threat director's inputs for round `n` (from 1). Starting values;
 * expect to tune.
 */
export const skirmishTuning = {
  /** Threat budget of round 1, and what each later round adds. */
  budget: { first: 30, perRound: 20 },
  /** Most of one type in a paced wave, by threat tier. Types of other tiers aren't paced. */
  perWave: { swarm: 12, munition: 10, light: 2, medium: 1 } satisfies Partial<
    Record<ThreatTier, number>
  >,
  /**
   * Capital ships come as set pieces, one of each type whose cost is at most this share of the
   * round's budget, arriving `capitalTime` seconds in.
   */
  capitalShare: 0.5,
  capitalTime: 45,
  /**
   * Threat points a paced wave aims to spend: a phase sends at least its profile's waves, and
   * more as the budget grows, so later rounds bring more overlapping waves, not just bigger ones
   * (per-wave limits keep any one wave in check).
   */
  waveBudget: 15,
  /** Every round's pacing profile: build, spike, breathing space, bigger spike. */
  pacing: [
    { duration: 30, share: 0.25, waves: 1 },
    { duration: 30, share: 0.3, waves: 1 },
    { duration: 30, share: 0, waves: 0 },
    { duration: 40, share: 0.45, waves: 2 },
  ],
};
