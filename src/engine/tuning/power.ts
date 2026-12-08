/** Reactor, battery, capacitor and bus tuning. Starting values from design doc §5.1. */
export const powerTuning = {
  /** Reactor output per mode, PU. */
  modeOutput: { standby: 40, nominal: 100, overdrive: 130 },
  /** How fast reactor output follows its target, PU per second. */
  outputRampRate: 30,
  /** Seconds from a restart order after a SCRAM until the reactor produces power again. */
  restartDelay: 45,

  /** Containment stress (0 to 1) change per second by mode. Positive rises, negative falls. */
  stressRate: { standby: -0.02, nominal: -0.01, overdrive: 0.015, offline: -0.05 },
  /** Above this stress a containment warning is given and random faults become possible. */
  stressThreshold: 0.6,
  /** Stress must fall this far below the threshold before another warning can be given. */
  warningHysteresis: 0.05,
  /** Fault chance per second is (stress - threshold) times this. */
  faultChancePerStress: 0.5,
  /** Stress added by each containment fault. */
  faultStressSpike: 0.08,

  /** Battery bank capacity, PU·s. */
  batteryCapacity: 200,
  /** Most PU the battery can absorb from a surplus. */
  batteryChargeRate: 25,
  /** During a brown-out, the battery must recharge to this fraction before systems come back. */
  brownOutRestoreFraction: 0.5,

  /** Lance capacitor capacity, PU·s; charged by power delivered to the lance on the bus. */
  capacitorCapacity: 240,

  /** Highest allocation a bus slider allows, PU. */
  maxAllocation: 30,
} as const;
