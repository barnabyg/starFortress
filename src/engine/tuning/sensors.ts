import type { SizeClass } from "../data/enemies.ts";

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
} as const;
