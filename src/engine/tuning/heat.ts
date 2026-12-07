/** Heat sink, radiators and coolant tuning. Starting values from design doc §5.2. */
export const heatTuning = {
  /** Heat sink capacity, HU. */
  capacity: 4_000,
  /** HU per PU·s delivered on the bus: every PU consumed becomes heat. */
  heatPerPu: 1,
  /** Overdrive waste heat, HU/s, is (output above nominal, PU)² times this. 30 PU over -> 45 HU/s. */
  overdriveHeatPerExcessSquared: 0.05,

  /** Heat shed by intact retracted radiators, HU/s. Below the default bus load, so heat builds. */
  retractedDissipation: 50,
  /** Extended radiators shed this many times more. */
  extendedMultiplier: 3,

  /** Chance an enemy hit strikes the radiators while they are extended / retracted. */
  radiatorHitChance: { extended: 0.35, retracted: 0 },
  /** Radiator integrity (0 to 1) lost per point of hit damage. Hornet shot 1, missile 8. */
  radiatorDamagePerDamage: 0.04,

  /** While the sink is full, bus power delivered is scaled by this. */
  throttleFactor: 0.5,
  /** The throttle lifts once the sink cools below this fraction of capacity. */
  throttleReleaseFraction: 0.85,
} as const;
