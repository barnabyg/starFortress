import type { SizeClass } from "../data/enemies.ts";
import type { SensorMode } from "../systems/sensors.ts";

/** Sensor tuning. Starting values; expect to tune. */
export const sensorTuning = {
  /** Bus power that gives full effectiveness, PU (the default allocation). */
  fullPower: 8,
  /** Effectiveness cap when over-powered (1.5 = up to 150 % at 12 PU). */
  maxBoost: 1.5,
  /** Detection range of a medium contact at full effectiveness, metres. */
  detectionRange: 60_000,
  /**
   * Fraction of the full-effectiveness detection range that passive sensing still gives with
   * no power at all (or wrecked sensors).
   */
  passiveFloor: 0.3,
  /** Seconds to identify a medium contact at full effectiveness at the edge of detection. */
  identifyTime: 4,
  /** Identification rate never drops below this fraction of full, so close contacts resolve. */
  identifyFloor: 0.1,
  /** Closer contacts identify faster, up to this many times the edge-of-detection rate. */
  maxClosenessBonus: 4,
  /** Bigger signatures are seen further out and identified faster. */
  sizeSignature: { small: 0.8, medium: 1, large: 1.25, capital: 1.5 } satisfies Record<
    SizeClass,
    number
  >,
  /**
   * Per sensor mode: multipliers on detection range and identification rate, the share of
   * every enemy miss chance (difficulty misses, evasion) that survives, a multiplier on enemy
   * hit damage, and the share of every jamming effect (phantoms, PD and identification
   * penalties) that gets through. Passive is the baseline; active sees further, resolves faster
   * and burns through jamming, but lights the ship up for enemy gunners: more of their shots
   * land, and the ones that land hit harder.
   */
  mode: {
    passive: { range: 1, identify: 1, enemyMiss: 1, enemyDamage: 1, jamming: 1 },
    active: { range: 1.5, identify: 2, enemyMiss: 0.5, enemyDamage: 1.25, jamming: 0.5 },
  } satisfies Record<
    SensorMode,
    { range: number; identify: number; enemyMiss: number; enemyDamage: number; jamming: number }
  >,
  /** Seconds to identify a phantom contact as false at full effectiveness (passive, unjammed). */
  phantomIdentifyTime: 8,
  /** Seconds a phantom stays on the plot, marked false, after it is identified. */
  falseContactLinger: 3,
  /** Phantoms appear within this many degrees of a real contact's bearing. */
  phantomBearingScatter: 8,
  /** Phantoms appear within this fraction of a real contact's range (0.15 = ±15 %). */
  phantomRangeScatter: 0.15,
} as const;
