/** Threat director tuning. */
export const directorTuning = {
  /**
   * A phase's waves are spread evenly through it, each one slot apart; a wave comes up to this
   * fraction of a slot late, so the timing isn't the same every battle.
   */
  releaseJitter: 0.3,
  /**
   * The director prefers enemy types that spend at least this fraction of a wave's budget (a
   * capped type may not), so little budget is left unspent at the end.
   */
  minimumSpend: 0.5,
} as const;
