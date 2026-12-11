/** Spinal lance tuning. Starting values from design doc §5.2; expect to tune. */
export const lanceTuning = {
  /** Capacitor energy one shot takes, PU·s. The capacitors hold two shots. */
  shotEnergy: 120,
  /** Default rate the lance draws from the capacitors, PU/s: 120 PU·s in 8 s. */
  defaultChargeRate: 15,
  /** Slowest and fastest charge rate the player can choose, PU/s. */
  minChargeRate: 5,
  maxChargeRate: 30,
  /** Damage one shot deals, weapon damage units: one shot kills a cruiser (48), two a battleship (95). */
  damage: 48,
  /** Beyond this range, metres, the lance does not fire. */
  maxRange: 30_000,
  /** The bow must be within this many degrees of the target to fire. */
  axisTolerance: 2,
  /** Heat added to the sink per shot, HU. */
  heatPerShot: 150,
} as const;
