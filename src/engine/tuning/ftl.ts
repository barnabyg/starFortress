/** FTL drive tuning. Starting values from design doc §5.5; expect to tune. */
export const ftlTuning = {
  /** Seconds of full-power spooling to jump, unless the scenario sets its own (by difficulty). */
  spoolTime: 90,
  /** FTL bus power drawn while spooling, PU. Less power spools proportionally slower. */
  spoolPower: 30,
  /** A hit of at least this much hull damage (after shields) is heavy. */
  heavyHitDamage: 4,
  /** Share of the whole spool time a heavy hit takes off the spool. */
  heavyHitSetback: 0.2,
  /** Helm calls the final countdown with this many seconds of spooling left. */
  finalSeconds: 10,
} as const;
