import type { DamageType } from "../data/enemies.ts";

/** Shield arc tuning. Starting values from design doc §5.3. */
export const shieldTuning = {
  /** Bus power (PU) at which an arc reaches its rated strength (1.0 = 100 %). */
  ratedPower: 20,
  /** Strength gained per second while ramping up: 0 to rated in about 3 s. */
  rampUpRate: 1 / 3,
  /** Strength lost per second when power is cut or reduced. */
  rampDownRate: 0.5,
  /**
   * Fraction of a hit stopped per unit of arc strength, by damage type. The stopped fraction is
   * `min(1, strength × factor)`: energy is stopped outright at full strength, missile warheads
   * are blunted, kinetic rounds partly bleed through to the hull, torpedoes pierce furthest.
   */
  blockPerStrength: {
    energy: 1,
    missile: 0.7,
    kinetic: 0.6,
    torpedo: 0.4,
  } satisfies Record<DamageType, number>,

  /** Extra strength an overload adds at once, on top of the arc's normal strength. */
  overloadBonus: 0.5,
  /** Seconds an overload burst lasts. */
  overloadDuration: 5,
  /** Generator stress (0 to 1) added by each overload. */
  overloadStress: 0.35,
  /** Generator stress shed per second. */
  stressDecayRate: 0.01,
  /** Seconds a burned-out generator stays offline before it is back on line. */
  burnoutDuration: 40,

  /** PU moved into an arc from each of the other arcs by one boost (Shift+1–4). */
  boostStep: 2,
} as const;
