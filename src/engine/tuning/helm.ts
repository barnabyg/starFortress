/** Helm and main drive tuning. Starting values from design doc §5.5; expect to tune. */
export const helmTuning = {
  /** Attitude thrusters' turn rate at full power, degrees per second (~8 s per 90°). */
  turnRate: 90 / 8,
  /** Drive bus power that gives the full turn rate, PU. Less power turns proportionally slower. */
  attitudePower: 4,
  /** Drive bus power that allows full main-drive thrust, PU. Less caps thrust proportionally. */
  thrustPower: 16,
  /** Heat the main drive adds at full thrust, HU per second, on top of its bus power. */
  thrustHeatPerSecond: 12,
  /** Chance an evadable enemy shot misses at full thrust. */
  maxEvasion: 0.5,
  /**
   * How much evasion counts against each attack kind: guns are dodged fully, homing
   * munitions partly, beams not at all.
   */
  evasionFactor: { gun: 1, impact: 0.5, salvo: 0, beam: 0 },
  /** Heading within this many degrees of the order counts as reached. */
  headingTolerance: 0.01,
} as const;
