/** PD cannon tuning. Starting values; expect to tune. */
export const pdTuning = {
  /** Independent PD clusters, each engaging one target at a time. */
  mounts: 4,
  /** PD engages contacts inside this range, metres. */
  range: 2_500,
  /** Damage per second one cluster deals at full power (missile hull 1.75, hornet hull 2). */
  damagePerSecond: 1,
  /** Bus power that gives full effectiveness, PU. Effectiveness scales with delivered power. */
  fullPower: 15,
  /** Effectiveness cap when over-powered (1.5 = up to 150 % at 22.5 PU). */
  maxBoost: 1.5,
  /** Rounds one cluster fires per second while engaging. */
  roundsPerSecond: 25,
  /** Heat per round fired, HU (100 rounds/s from four clusters -> 20 HU/s). */
  heatPerRound: 0.2,
  /** Magazine size, rounds, unless the scenario says otherwise. */
  ammoCapacity: 4_000,
} as const;
